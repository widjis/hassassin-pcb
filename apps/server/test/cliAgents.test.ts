import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentEvent } from '@hassassin/tools';
import { CliAgentSession, codexKept } from '../src/cliAgents.ts';
import type { ActivePlugin } from '../src/plugins.ts';

const fx = (n: string) => join(import.meta.dirname, 'fixtures', n);
const mk = (cli: 'claude' | 'codex') => new CliAgentSession({ cli, editLink: 'http://127.0.0.1:1/?p=a&t=edit', viewLink: 'http://127.0.0.1:1/?p=a&t=view', workDir: mkdtempSync(join(tmpdir(), 'hcli-agent-')), agentName: 'AI', bin: fx(`fake-${cli}.mjs`) });

describe('Codex arguments', () => {
  afterEach(() => vi.unstubAllEnvs());
  const argsOf = (s: CliAgentSession) => (s as unknown as { args(p: string): string[] }).args('hi');
  const session = (config?: string) => {
    const home = mkdtempSync(join(tmpdir(), 'hcli-codex-home-'));
    if (config !== undefined) writeFileSync(join(home, 'config.toml'), config);
    vi.stubEnv('CODEX_HOME', home);
    return mk('codex');
  };
  /** One server's part of the mcp_servers value. */
  const serverOf = (args: string[], name: string) => new RegExp(`[{,]${name}=(\\{command=.*?env=\\{.*?\\},[^{}]*(?:\\{(?:[^{}]|\\{[^{}]*\\})*\\})?\\})`).exec(args.find((a) => a.startsWith('mcp_servers='))!)?.[1] ?? '';
  const approveAll = 'default_tools_approval_mode="approve"';
  const plugin: ActivePlugin = { manifest: { id: 'echo', name: 'Echo', version: '1.0.0', publisher: 'tests', permission: 'read', hosts: [], command: 'echo' }, command: 'echo-plugin', args: [], env: { A: '1' }, tools: [] };

  it('approves the Hassassin tools in Agent mode only; Ask mode lets just the checklist and questions through', () => {
    const s = session();
    const agent = serverOf(argsOf(s), 'hassassin');
    expect(agent).toContain(approveAll);
    expect(agent).not.toContain('HASSASSIN_MCP_READONLY');
    s.mode = 'ask';
    const ask = serverOf(argsOf(s), 'hassassin');
    expect(ask).toContain('HASSASSIN_MCP_READONLY="1"');
    expect(ask).not.toContain(approveAll);
    for (const x of [agent, ask]) expect(x).toContain('required=true'); // Codex waits for it to start
    expect(ask).toContain('tools={update_tasks={approval_mode="approve"},ask_user={approval_mode="approve"}}');
    // Everything else stays refused in both modes.
    for (const mode of ['agent', 'ask'] as const) {
      s.mode = mode;
      expect(argsOf(s)).toEqual(expect.arrayContaining(['approval_policy="never"', 'sandbox_mode="read-only"']));
    }
  });

  it('approves the plugins it is given, in both modes', () => {
    const s = session();
    s.plugins = [plugin];
    for (const mode of ['agent', 'ask'] as const) {
      s.mode = mode;
      expect(serverOf(argsOf(s), '"echo"')).toBe(`{command="echo-plugin",args=[],env={A="1"},${approveAll}}`);
    }
    expect(serverOf(argsOf(s), 'hassassin')).not.toContain(approveAll);
  });

  it("leaves the user's own servers, apps and shell out, and keeps their model and effort", async () => {
    const s = session('model = "gpt-x"\nmodel_reasoning_effort = "high"\nnotify = ["x"]\n\n[mcp_servers.mine]\ncommand = "mine"\n');
    const check = (a: string[]) => {
      expect(a).toEqual(expect.arrayContaining(['--ignore-user-config', 'model="gpt-x"', 'model_reasoning_effort="high"', 'web_search="disabled"', 'agents.enabled=false']));
      for (const f of ['apps', 'plugins', 'shell_tool', 'unified_exec']) expect(a).toContain(`features.${f}=false`);
      expect(a.join(' ')).not.toMatch(/mine|notify/);
    };
    const first = argsOf(s);
    expect(first[0]).toBe('exec');
    check(first);
    // The next message resumes the thread with the same limits.
    await s.send('one', () => {});
    const next = argsOf(s);
    expect(next.slice(0, 2)).toEqual(['exec', 'resume']);
    expect(next.at(-2)).toBe('th-1');
    check(next);
    expect(next).not.toContain('--ephemeral');
  });

  it('reads only plain top-level settings of the config', () => {
    expect(codexKept('model = "a" # mine\r\n  service_tier=\'priority\'\ncli_auth_credentials_store = "keyring"\nmodel_provider = "other"\n')).toEqual(['model="a"', "service_tier='priority'", 'cli_auth_credentials_store="keyring"']);
    expect(codexKept('developer_instructions = """\nmodel = "no"\n[x]\n"""\nmodel = "yes"\n[profiles.p]\nmodel = "other"\n')).toEqual(['model="yes"']);
    expect(codexKept('')).toEqual([]);
    expect(argsOf(session())).not.toContain('model="a"');
  });
});

describe('CLI agent backends', () => {
  it('translates Claude Code stream-json into agent events and resumes the session', async () => {
    const s = mk('claude');
    const ev: AgentEvent[] = [];
    await s.send('check', (e) => ev.push(e));
    expect(ev.filter((e) => e.type === 'text').map((e) => (e as { text: string }).text)).toEqual(['Checking.', 'Two ERC errors.']);
    expect(ev.find((e) => e.type === 'tasks')).toMatchObject({ tasks: [{ title: 'Look', status: 'doing' }] });
    expect(ev.filter((e) => e.type === 'tool_result')).toMatchObject([{ name: 'update_tasks', ok: true }, { name: 'run_erc', ok: true, summary: '2 error(s), 0 warning(s)' }]);
    expect(ev.at(-1)).toEqual({ type: 'done', reason: 'success' });
    const again: AgentEvent[] = [];
    await s.send('again', (e) => again.push(e));
    expect(again.find((e) => e.type === 'text')).toMatchObject({ text: 'Again.' });
  });

  it('translates Codex exec JSON, honours Ask mode, and resumes the thread', async () => {
    const s = mk('codex');
    s.mode = 'ask';
    const ev: AgentEvent[] = [];
    await s.send('parts?', (e) => ev.push(e));
    expect(ev.some((e) => e.type === 'text' && e.text.includes('agent mode'))).toBe(false); // MCP server got the read-only flag
    expect(ev.find((e) => e.type === 'tool_result')).toMatchObject({ name: 'list_parts', ok: true, summary: '1 result(s)' });
    expect(ev.find((e) => e.type === 'usage')).toEqual({ type: 'usage', input: 40, output: 7, cacheRead: 60 });
    expect(ev.at(-1)).toEqual({ type: 'done', reason: 'end_turn' });
    const again: AgentEvent[] = [];
    await s.send('more', (e) => again.push(e));
    expect(again.find((e) => e.type === 'text')).toMatchObject({ text: 'resumed\n' });
  });

  it('Stop ends the whole CLI, also the program its launcher started', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hcli-stop-'));
    process.env.FAKE_CHILD_PID = join(dir, 'child.pid');
    const s = new CliAgentSession({ cli: 'claude', editLink: 'http://127.0.0.1:1/?p=a&t=edit', viewLink: 'http://127.0.0.1:1/?p=a&t=view', workDir: dir, agentName: 'AI', bin: fx('fake-claude-slow.mjs') });
    const abort = new AbortController();
    const ev: AgentEvent[] = [];
    const run = s.send('work', (e) => ev.push(e), abort.signal);
    for (let i = 0; i < 50 && !existsSync(process.env.FAKE_CHILD_PID); i++) await new Promise((r) => setTimeout(r, 100));
    const pid = Number(readFileSync(process.env.FAKE_CHILD_PID, 'utf8'));
    abort.abort();
    await run;
    expect(ev.at(-1)).toEqual({ type: 'done', reason: 'stopped' });
    await new Promise((r) => setTimeout(r, 300));
    const alive = (() => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    })();
    expect(alive).toBe(false);
    delete process.env.FAKE_CHILD_PID;
  });
});
