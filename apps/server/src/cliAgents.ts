/**
 * In-app agent backed by a coding-agent CLI the user is signed in to (Claude Code or
 * Codex), so it runs on the user's own subscription instead of API credits.
 *
 * The CLI is started for each message with the Hassassin MCP server bound to the shared
 * project (HASSASSIN_PROJECT = an edit or view link) and without the user's own tools: built-in
 * tools off (Claude); the user's config left out, no shell or account apps, and a read-only sandbox
 * in an empty folder (Codex). Its JSON event stream is translated into the same AgentEvents the
 * Agent tab already shows.
 *
 * Meant for a server on the user's own machine: a subscription is personal, so a server
 * shared with other people should use the API backend instead.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENT_SYSTEM, parseQuestions, type AgentEvent, type AgentMode, type AgentTask } from '@hassassin/tools';
import { pluginToolName, type ActivePlugin } from './plugins.ts';

export type CliId = 'claude' | 'codex';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..', '..', '..');
const MCP_BIN = join(ROOT, 'apps', 'cli', 'bin', 'hassassin.mjs');

/** The CLI binary installed with the project (apps/server/node_modules/.bin), else the one on PATH. */
export function cliBin(id: CliId): string {
  const local = join(here, '..', 'node_modules', '.bin', id);
  return existsSync(local) ? local : id;
}

export const CLI_LABEL: Record<CliId, string> = { claude: 'Claude Code (Claude subscription)', codex: 'Codex (ChatGPT subscription)' };

/** Environment for the CLIs: subscription sign-in only, never this server's API keys. */
export function cliEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.OPENAI_API_KEY;
  return env;
}

function run(cmd: string, args: string[], timeoutMs = 15000): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    let out = '';
    let child: ChildProcess;
    try {
      child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], env: cliEnv() });
    } catch {
      return resolve({ code: -1, out: '' });
    }
    const t = setTimeout(() => child.kill(), timeoutMs);
    child.stdout?.on('data', (d) => (out += d));
    child.stderr?.on('data', (d) => (out += d));
    child.on('error', () => (clearTimeout(t), resolve({ code: -1, out })));
    child.on('close', (code) => (clearTimeout(t), resolve({ code, out })));
  });
}

export interface CliStatus {
  id: CliId;
  label: string;
  installed: boolean;
  loggedIn: boolean;
  detail: string;
}

export async function cliStatus(id: CliId): Promise<CliStatus> {
  const bin = cliBin(id);
  const base = { id, label: CLI_LABEL[id] };
  if (id === 'claude') {
    const r = await run(bin, ['auth', 'status']);
    if (r.code === -1) return { ...base, installed: false, loggedIn: false, detail: 'not installed' };
    try {
      const j = JSON.parse(r.out.slice(r.out.indexOf('{')));
      return { ...base, installed: true, loggedIn: !!j.loggedIn, detail: j.loggedIn ? `signed in (${j.subscriptionType ?? j.authMethod ?? 'account'})` : 'not signed in' };
    } catch {
      return { ...base, installed: true, loggedIn: false, detail: 'status unknown' };
    }
  }
  const r = await run(bin, ['login', 'status']);
  if (r.code === -1) return { ...base, installed: false, loggedIn: false, detail: 'not installed' };
  const ok = r.code === 0 && /logged in/i.test(r.out);
  return { ...base, installed: true, loggedIn: ok, detail: ok ? r.out.trim().split('\n').pop()! : 'not signed in' };
}

/** A sign-in started from the browser: the CLI opens the provider's page; output is relayed. */
export class LoginJob {
  id: CliId;
  lines: string[] = [];
  done = false;
  ok = false;
  private child: ChildProcess;

  constructor(id: CliId) {
    this.id = id;
    const args = id === 'claude' ? ['auth', 'login', '--claudeai'] : ['login'];
    this.child = spawn(cliBin(id), args, { stdio: ['pipe', 'pipe', 'pipe'], env: cliEnv() });
    const take = (d: Buffer) => {
      for (const l of String(d).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split(/\r?\n/)) if (l.trim()) this.lines.push(l.trim());
      if (this.lines.length > 200) this.lines.splice(0, this.lines.length - 200);
    };
    this.child.stdout?.on('data', take);
    this.child.stderr?.on('data', take);
    this.child.on('error', (e) => (this.lines.push(String(e.message)), (this.done = true)));
    this.child.on('close', (code) => ((this.done = true), (this.ok = code === 0)));
    setTimeout(() => !this.done && this.child.kill(), 10 * 60 * 1000).unref?.();
  }

  /** Send a line (e.g. a code the sign-in page shows) to the CLI. */
  write(line: string): void {
    this.child.stdin?.write(`${line}\n`);
  }

  cancel(): void {
    this.child.kill();
  }

  get urls(): string[] {
    return [...new Set(this.lines.flatMap((l) => l.match(/https?:\/\/\S+/g) ?? []))];
  }
}

/**
 * What is kept of the user's own Codex config, which is otherwise left out (see `args`): the model they
 * chose, its effort and speed, and where their sign-in is stored (without it a sign-in in the system's
 * keychain is not found).
 */
const CODEX_KEPT = ['model', 'model_reasoning_effort', 'service_tier', 'cli_auth_credentials_store'];

/** The kept settings of a config.toml as `-c` values: plain strings at its top level, before the first table. */
export function codexKept(toml: string): string[] {
  const kept = new Map<string, string>();
  // Multi-line strings (instructions …) may hold lines that look like settings or tables.
  for (const line of toml.replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, '""').split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) break;
    const m = /^\s*(\w+)\s*=\s*("(?:[^"\\]|\\.)*"|'[^']*')\s*(?:#.*)?$/.exec(line);
    if (m && CODEX_KEPT.includes(m[1]!)) kept.set(m[1]!, `${m[1]}=${m[2]}`);
  }
  return [...kept.values()];
}

function codexUserSettings(): string[] {
  try {
    return codexKept(readFileSync(join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml'), 'utf8'));
  } catch {
    return []; // no config: Codex's defaults
  }
}

/** Codex's own tools that reach outside the project (or look at this machine's files), off for the agent. */
const CODEX_OFF = ['apps', 'plugins', 'shell_tool', 'unified_exec', 'view_image', 'image_generation', 'computer_use', 'browser_use', 'goals'];

const READ_ONLY_HINT = 'This conversation is in Ask mode: you can read the project but not change it. If the user asks for a change, describe it and tell them to switch the Agent tab to Agent mode.';

function systemPrompt(mode: AgentMode, note = ''): string {
  return `${AGENT_SYSTEM}\n\nYou work through the "hassassin" tools; they are already bound to the project the user has open, so never pass a project argument. Publish the checklist of every piece of work with hassassin update_tasks and keep it current; ask the user decisions with hassassin ask_user.${mode === 'ask' ? `\n\n${READ_ONLY_HINT}` : ''}${note ? `\n\n${note}` : ''}`;
}

/** Tool names as the Agent tab shows them: Hassassin's bare, a plugin's as "<plugin>.<tool>". */
const toolName = (n: string) => {
  if (n.startsWith('mcp__hassassin__')) return n.slice('mcp__hassassin__'.length);
  // The backend's own web search, switched on for the web plugin (A2): shown and logged as part of it.
  if (n === 'WebSearch') return pluginToolName('web', 'search');
  const m = /^mcp__([a-z][a-z0-9-]*)__(.+)$/.exec(n);
  return m ? pluginToolName(m[1]!, m[2]!) : n;
};

/** One conversation with a CLI agent (each message is one CLI run, resuming the previous one). */
export class CliAgentSession {
  readonly cli: CliId;
  mode: AgentMode = 'agent';
  tasks: AgentTask[] = [];
  private link: string;
  private viewLink: string;
  private workDir: string;
  private sessionId: string | null = null;
  private child: ChildProcess | null = null;
  private agentName: string;
  /** Plugins of the next message (set by the server before each send) and the note about them. */
  plugins: ActivePlugin[] = [];
  pluginNote = '';

  private bin: string;

  constructor(opts: { cli: CliId; editLink: string; viewLink: string; workDir: string; agentName: string; bin?: string }) {
    this.cli = opts.cli;
    this.bin = opts.bin ?? cliBin(opts.cli);
    this.link = opts.editLink;
    this.viewLink = opts.viewLink;
    this.workDir = opts.workDir;
    this.agentName = opts.agentName;
  }

  get running(): boolean {
    return !!this.child;
  }

  /** Whether a plugin of this message asks for the backend's own web search (A2). */
  private get webSearch(): boolean {
    return this.plugins.some((p) => p.manifest.backendWebSearch);
  }

  private mcpEnv(): Record<string, string> {
    return {
      HASSASSIN_PROJECT: this.mode === 'agent' ? this.link : this.viewLink,
      ...(this.mode === 'ask' ? { HASSASSIN_MCP_READONLY: '1' } : {}),
      HASSASSIN_AGENT_NAME: this.agentName,
    };
  }

  private args(prompt: string): string[] {
    const env = this.mcpEnv();
    if (this.cli === 'claude') {
      const servers: Record<string, unknown> = { hassassin: { command: process.execPath, args: [MCP_BIN, 'mcp'], env } };
      for (const p of this.plugins) servers[p.manifest.id] = { command: p.command, args: p.args, env: p.env };
      return [
        '-p', prompt,
        '--output-format', 'stream-json', '--verbose',
        '--mcp-config', JSON.stringify({ mcpServers: servers }), '--strict-mcp-config',
        // Built-in tools stay off; only web search, while a plugin asks for it.
        '--tools', this.webSearch ? 'WebSearch' : '',
        '--allowedTools', ['mcp__hassassin', ...this.plugins.map((p) => `mcp__${p.manifest.id}`), ...(this.webSearch ? ['WebSearch'] : [])].join(','),
        '--permission-mode', 'dontAsk',
        '--append-system-prompt', systemPrompt(this.mode, this.pluginNote),
        ...(this.sessionId ? ['--resume', this.sessionId] : []),
      ];
    }
    const toml = (s: string) => JSON.stringify(s);
    const envOf = (e: Record<string, string>) => `{${Object.entries(e).map(([k, v]) => `${k}=${toml(v)}`).join(',')}}`;
    const server = (command: string, args: string[], e: Record<string, string>, approval: string) => `{command=${toml(command)},args=[${args.map(toml).join(',')}],env=${envOf(e)},${approval}}`;
    // Nobody can answer Codex's approval question here, so with approval_policy "never" it refuses every
    // tool not marked read-only, unless its server is approved. What may be done is decided by Hassassin:
    // - Agent mode: approved; the MCP server and the project's own gates still judge every call.
    // - Ask mode: not approved, on top of the MCP server's own read-only mode. Only the checklist and the
    //   questions, which change nothing in the project, are let through by name.
    // - Plugins: approved. The owner installed them and the project switched them on, they never get a link
    //   to the project, and Ask mode is only given those with permission `read` (PluginHost.active). Most
    //   do not mark their tools, so Codex would refuse them all.
    const approve = 'default_tools_approval_mode="approve"';
    const own = this.mode === 'agent' ? approve : 'tools={update_tasks={approval_mode="approve"},ask_user={approval_mode="approve"}}';
    const plugins = this.plugins.map((p) => `${JSON.stringify(p.manifest.id)}=${server(p.command, p.args, p.env, approve)}`);
    // Required: Codex waits for it; otherwise a slow start leaves the agent without the Hassassin tools.
    const servers = `mcp_servers={hassassin=${server(process.execPath, [MCP_BIN, 'mcp'], env, `required=true,${own}`)}${plugins.map((x) => `,${x}`).join('')}}`;
    const common = [
      '--json', '--skip-git-repo-check',
      // `mcp_servers` adds to the user's own servers instead of replacing them, so their config is left out
      // and only their model and sign-in settings are handed back.
      '--ignore-user-config', ...codexUserSettings().flatMap((x) => ['-c', x]),
      // As settings, not --disable: a Codex that does not know one of them ignores it instead of stopping.
      ...CODEX_OFF.flatMap((f) => ['-c', `features.${f}=false`]),
      // No subagents (newer models get them whatever features.multi_agent says).
      '-c', 'agents.enabled=false',
      // Web search only while a plugin asks for it. As a setting: `codex --search exec` takes the flag but
      // ignores it (0.167), which leaves the search on cached pages.
      '-c', `web_search="${this.webSearch ? 'live' : 'disabled'}"`,
      // Sandbox through a config override: `codex exec resume` has no -s / --sandbox flag.
      '-c', 'sandbox_mode="read-only"', '-c', 'approval_policy="never"', '-c', servers,
    ];
    // Codex has no separate system prompt flag here: the instructions lead the first message,
    // and the mode is restated on each later one.
    // The plugins may change between messages, so their note goes with every message.
    const note = this.pluginNote ? `<context>\n${this.pluginNote}\n</context>\n\n` : '';
    const text = this.sessionId ? `${this.mode === 'ask' ? `(${READ_ONLY_HINT})\n\n` : '(Agent mode: you may change the project.)\n\n'}${note}${prompt}` : `<instructions>\n${systemPrompt(this.mode)}\n</instructions>\n\n${note}${prompt}`;
    return this.sessionId ? ['exec', 'resume', ...common, this.sessionId, text] : ['exec', ...common, text];
  }

  async send(prompt: string, emit: (e: AgentEvent) => void, signal?: AbortSignal): Promise<void> {
    if (this.child) throw new Error('The agent is still working on the previous message.');
    await mkdir(this.workDir, { recursive: true });
    // Run on the signed-in subscription, not on API keys this server may have.
    // Its own process group: the installed `claude` / `codex` commands are launchers that start the real
    // program as a child, so Stop has to end the whole group, not only the launcher.
    const child = spawn(this.bin, this.args(prompt), { cwd: this.workDir, stdio: ['ignore', 'pipe', 'pipe'], env: cliEnv(), detached: true });
    this.child = child;
    const stop = () => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
    };
    signal?.addEventListener('abort', stop);
    const errLines: string[] = [];
    const names = new Map<string, string>();
    let buf = '';
    let finished = false;

    const onEvent = (e: Record<string, unknown>) => {
      if (this.cli === 'claude') {
        if (e.type === 'system' && typeof e.session_id === 'string') this.sessionId = e.session_id;
        const msg = e.message as { content?: Record<string, unknown>[] } | undefined;
        if (e.type === 'assistant') {
          for (const b of msg?.content ?? []) {
            if (b.type === 'text' && typeof b.text === 'string') emit({ type: 'text', text: b.text });
            else if (b.type === 'tool_use') this.tool(String(b.id), String(b.name), b.input, emit, names);
          }
        } else if (e.type === 'user') {
          for (const b of msg?.content ?? []) if (b.type === 'tool_result') this.result(String(b.tool_use_id), !b.is_error, b.content, emit, names);
        } else if (e.type === 'result') {
          finished = true;
          const u = e.usage as { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number } | undefined;
          if (u) emit({ type: 'usage', input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0 });
          if (e.is_error) emit({ type: 'error', message: String(e.result ?? e.subtype ?? 'The agent stopped with an error.') });
          else emit({ type: 'done', reason: String(e.subtype ?? 'end_turn') });
        }
        return;
      }
      // Codex
      if (e.type === 'thread.started' && typeof e.thread_id === 'string') this.sessionId = e.thread_id;
      const item = e.item as Record<string, unknown> | undefined;
      if (item?.type === 'mcp_tool_call') {
        const server = typeof item.server === 'string' ? item.server : 'hassassin';
        const tool = server === 'hassassin' ? String(item.tool) : `mcp__${server}__${String(item.tool)}`;
        if (e.type === 'item.started') this.tool(String(item.id), tool, item.arguments, emit, names);
        else if (e.type === 'item.completed') {
          const r = item.result as { content?: { text?: string }[] } | null;
          this.result(String(item.id), !item.error && item.status !== 'failed', item.error ? String((item.error as { message?: string }).message ?? item.error) : r?.content?.map((c) => c.text ?? '').join('') ?? '', emit, names);
        }
      } else if (item?.type === 'web_search') {
        // Codex's own web search (A2), shown and logged as part of the web plugin.
        if (e.type === 'item.started') this.tool(String(item.id), 'WebSearch', { query: item.query }, emit, names);
        else if (e.type === 'item.completed') this.result(String(item.id), item.status !== 'failed', typeof item.query === 'string' ? `searched: ${item.query}` : 'searched', emit, names);
      } else if (item?.type === 'agent_message' && e.type === 'item.completed' && typeof item.text === 'string') emit({ type: 'text', text: `${item.text}\n` });
      else if (item?.type === 'reasoning' && e.type === 'item.completed' && typeof item.text === 'string' && item.text.trim()) emit({ type: 'note', text: item.text.trim() });
      else if (item?.type === 'error' && typeof item.message === 'string') errLines.push(item.message);
      else if (e.type === 'turn.completed') {
        finished = true;
        const u = e.usage as { input_tokens?: number; output_tokens?: number; cached_input_tokens?: number } | undefined;
        if (u) emit({ type: 'usage', input: (u.input_tokens ?? 0) - (u.cached_input_tokens ?? 0), output: u.output_tokens ?? 0, cacheRead: u.cached_input_tokens ?? 0 });
        emit({ type: 'done', reason: 'end_turn' });
      } else if (e.type === 'turn.failed' || e.type === 'error') {
        finished = true;
        emit({ type: 'error', message: String((e.error as { message?: string } | undefined)?.message ?? e.message ?? 'The agent stopped with an error.') });
      }
    };

    child.stdout?.on('data', (d) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line.startsWith('{')) continue;
        try {
          onEvent(JSON.parse(line));
        } catch {
          /* not an event line */
        }
      }
    });
    child.stderr?.on('data', (d) => {
      for (const l of String(d).split('\n')) if (l.trim() && !/rmcp::transport|Reading additional input/.test(l)) errLines.push(l.trim());
      if (errLines.length > 30) errLines.splice(0, errLines.length - 30);
    });
    const code: number | null = await new Promise((r) => {
      child.on('error', (e) => (errLines.push(e.message), r(-1)));
      child.on('close', (c) => r(c));
    });
    signal?.removeEventListener('abort', stop);
    this.child = null;
    if (signal?.aborted) return emit({ type: 'done', reason: 'stopped' });
    if (!finished) {
      const hint = errLines.slice(-3).join(' · ');
      emit({ type: 'error', message: code === 0 ? 'The agent finished without an answer.' : `${CLI_LABEL[this.cli]} stopped (exit ${code})${hint ? `: ${hint}` : ''}. Is it signed in?` });
    }
  }

  private tool(id: string, name: string, input: unknown, emit: (e: AgentEvent) => void, names: Map<string, string>) {
    const n = toolName(name);
    names.set(id, n);
    if (n === 'update_tasks') {
      const list = (input as { tasks?: AgentTask[] } | undefined)?.tasks;
      if (Array.isArray(list)) {
        this.tasks = list.map((t) => ({ title: String(t.title), status: (['todo', 'doing', 'done', 'blocked'].includes(t.status) ? t.status : 'todo') as AgentTask['status'], ...(t.stage ? { stage: String(t.stage) } : {}) }));
        emit({ type: 'tasks', tasks: this.tasks });
      }
    }
    if (n === 'ask_user') {
      try {
        emit({ type: 'question', id, questions: parseQuestions(input) });
      } catch {
        /* a malformed call: the MCP server tells the agent */
      }
    }
    emit({ type: 'tool', id, name: n, input });
  }

  private result(id: string, ok: boolean, content: unknown, emit: (e: AgentEvent) => void, names: Map<string, string>) {
    const text = typeof content === 'string' ? content : Array.isArray(content) ? content.map((c) => (c as { text?: string }).text ?? '').join('') : JSON.stringify(content ?? '');
    let pretty = text;
    try {
      pretty = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      /* not JSON */
    }
    emit({ type: 'tool_result', id, name: names.get(id) ?? '', ok, summary: ok ? summarize(text) : text.slice(0, 200), detail: pretty.length > 6000 ? `${pretty.slice(0, 6000)}…` : pretty });
  }
}

function summarize(text: string): string {
  try {
    const v = JSON.parse(text);
    if (Array.isArray(v)) return `${v.length} result(s)`;
    if (v && typeof v === 'object') {
      if ('errors' in v) return `${v.errors} error(s)${'warnings' in v ? `, ${v.warnings} warning(s)` : ''}`;
      if (typeof v.ref === 'string') return v.ref;
      if (typeof v.total === 'number') return `${v.total} match(es)`;
    }
  } catch {
    /* plain text */
  }
  return 'ok';
}
