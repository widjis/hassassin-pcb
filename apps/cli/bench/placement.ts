/**
 * Do the eyes help? (docs/10-agent-eyes.md, E5.) An agent places the same cleared board with and without the
 * measures, rules and reasons (E3, E3a, E4), and with pictures too (E6); the board is then routed by the
 * autorouter the same way each time, and measured.
 *
 *   node apps/cli/bench/placement.ts run <board> --setup without|with|pictures [--runs 3] [--first 1] --out <dir> [--agent codex|auto]
 *   node apps/cli/bench/placement.ts reference <board> --out <dir>      the placement of the board as it came
 *   node apps/cli/bench/placement.ts again <dir> --out <dir2> [--only <text>]        route and measure the placements of earlier runs again (no agent)
 *   node apps/cli/bench/placement.ts table <dir> [--json]               all runs, also the bad ones
 *
 * `--agent codex` uses the subscription Codex is signed in to: agree the number of runs with its owner first.
 * `--agent auto` uses none: it calls auto_place through the same connection, to try the benchmark itself.
 * Boards are read only; every run works on its own cleared copy in the folder of --out.
 */
import { spawn } from 'node:child_process';
import { appendFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { computeRatsnest, isBroken, partInfos, placementReport, reasonStates, runDrc, setReasonsOp, type Op } from '@hassassin/core';
import { measureAutoroute, openProject, runTool, saveProject, type Project } from '@hassassin/tools';
import { cliBin, cliEnv } from '../../server/src/cliAgents.ts';
import { loadGeometry } from '../src/io.ts';
import { readBoard } from './boards.ts';

export type Setup = 'without' | 'with' | 'pictures';
const SETUPS: Setup[] = ['without', 'with', 'pictures'];
const HERE = fileURLToPath(import.meta.url);
const MCP_BIN = join(HERE, '..', '..', 'bin', 'hassassin.mjs');

/** The eyes that are being tried, and what no setup has: routing (done afterwards, the same for all) and the review. */
const EYES = ['placement_report', 'placement_rules', 'set_placement_limit', 'list_reasons', 'set_reason', 'remove_reason'];
const NEVER = ['autoroute', 'review_design', 'post_findings'];
const EYE_FIELDS = new Set(['placement', 'reasonsBroken', 'reasonsKeptAgain']);
export const hiddenTools = (s: Setup): Set<string> => new Set([...NEVER, ...(s === 'pictures' ? [] : ['view_board']), ...(s === 'without' ? EYES : [])]);

const TASK = `Place the parts of this board. All parts now stand outside, below the board, except the mounting holes.
Look at the parts and the nets first. Then put every part inside the outline, so that the board works well, can be made and can be routed: no parts on each other, none over the edge. Leave the mounting holes, the outline, the schematic, the nets, the pours and the texts as they are. Each part stays on the side it is on.
Do not route: an autorouter does that afterwards. Nobody answers questions during this work; decide yourself. Stop when you are content with the placement, and say in two sentences what you did.`;

// ---------------------------------------------------------------- the connection: the MCP server, less what a setup must not see

const without = (text: string, hidden: Set<string>, measures: boolean) =>
  text.split(/(?<=[.;!?])\s+/).filter((s) => ![...hidden].some((t) => s.includes(t)) && !(measures && /\bmeasures?\b|\breasons?\b/i.test(s))).join(' ');
export function strip(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(strip);
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !EYE_FIELDS.has(k)).map(([k, x]) => [k, strip(x)]));
}
export function filterMessage(m: Record<string, any>, setup: Setup): Record<string, any> {
  const hidden = hiddenTools(setup);
  const blind = setup === 'without';
  const r = m.result;
  if (typeof r?.instructions === 'string') r.instructions = without(r.instructions, hidden, blind);
  if (Array.isArray(r?.tools)) r.tools = r.tools.filter((t: { name: string }) => !hidden.has(t.name)).map((t: { description: string }) => ({ ...t, description: without(t.description, hidden, blind) }));
  if (blind && Array.isArray(r?.content)) {
    if (r.structuredContent) r.structuredContent = strip(r.structuredContent);
    r.content = r.content.map((c: { type: string; text?: string }) => {
      if (c.type !== 'text') return c;
      try {
        return { ...c, text: JSON.stringify(strip(JSON.parse(c.text!)), null, 2) };
      } catch {
        return c;
      }
    });
  }
  return m;
}
/** Stands between the agent and the server; counts nothing, changes only what `filterMessage` says. */
function serveFiltered(setup: Setup): void {
  const hidden = hiddenTools(setup);
  const child = spawn(process.execPath, [MCP_BIN, 'mcp'], { stdio: ['pipe', 'pipe', 'inherit'], env: process.env });
  createInterface({ input: process.stdin }).on('line', (l) => {
    const m = JSON.parse(l);
    if (m.method === 'tools/call' && hidden.has(m.params?.name)) return process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: `Unknown tool ${m.params.name}` }], isError: true } })}\n`);
    child.stdin.write(`${l}\n`);
  }).on('close', () => child.stdin.end());
  createInterface({ input: child.stdout }).on('line', (l) => process.stdout.write(`${JSON.stringify(filterMessage(JSON.parse(l), setup))}\n`));
  child.on('close', (c) => process.exit(c ?? 0));
}

// ---------------------------------------------------------------- the board

const fixed = (p: Project) => new Set(partInfos(p.doc).filter((x) => x.kind === 'mounting-hole').map((x) => x.uid));
/** All copper but ground pours, and the reasons, taken off: they would tell where the parts stood. */
function bare(p: Project): void {
  const ops: Op[] = [];
  for (const n of p.doc.nodes.values()) {
    const net = p.doc.nodes.get(n.parent ?? '')?.name ?? '';
    if (n.type === 'trace' || n.type === 'via' || (n.type === 'fill' && !/(^|\/)[ADPS]?GND$/i.test(net))) ops.push({ op: 'remove', uid: n.uid });
    if (n.type === 'element' && n.data?.reasons) ops.push(setReasonsOp(n, []));
  }
  if (ops.length) p.history.apply('Clear', ops);
  p.engine.recompute();
}
/** Every part but the mounting holes in rows below the board, in the order of their references, unturned; the holes locked. */
export function clearBoard(p: Project): number {
  bare(p);
  const keep = fixed(p);
  const pts = [...p.doc.nodes.values()].filter((n) => n.type === 'element').map((n) => p.engine.get(n.uid, 'position')!.value as { x: number; y: number });
  const x0 = Math.min(...pts.map((q) => q.x)), y0 = Math.max(...pts.map((q) => q.y)) + 40;
  const parts = [...p.doc.nodes.values()].filter((n) => n.type === 'element' && !keep.has(n.uid)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  // Locked: auto_place with all=true would move them too.
  if (keep.size) p.history.apply('Lock', [...keep].map((uid): Op => ({ op: 'setProp', uid, key: 'locked', value: true })));
  p.history.apply('Clear', parts.flatMap((n, i): Op[] => [
    { op: 'setRule', uid: n.uid, name: 'position', decl: { name: 'position', value: { x: Math.round(x0) + (i % 10) * 25, y: Math.round(y0) + Math.floor(i / 10) * 25 } } },
    { op: 'setRule', uid: n.uid, name: 'rotation', decl: { name: 'rotation', value: 0 } },
  ]));
  p.engine.recompute();
  return parts.length;
}
/** What must be as it was: another netlist or another part is no placement. */
const identity = (p: Project) => JSON.stringify([...p.doc.nodes.values()].filter((n) => n.type === 'pad').map((n) => `${p.doc.nodes.get(n.parent ?? '')?.name}.${n.name}=${String(n.props.net ?? '')}`).sort());
const places = (p: Project, uids: Set<string>) => JSON.stringify([...uids].sort().map((u) => [u, p.engine.get(u, 'position')?.value]));

export async function measure(p: Project) {
  bare(p);
  await runTool(p, 'refill_pours', {});
  const drc = runDrc(p.doc, p.engine, p.copper).violations;
  const outside = drc.filter((v) => /outside/i.test(v.kind) || /outside the board/i.test(v.message)).length;
  const overlaps = drc.filter((v) => /courtyard/i.test(v.kind)).length;
  const errors = drc.filter((v) => v.severity === 'error' && v.kind !== 'unrouted').length;
  const report = placementReport(p.doc, p.engine, p.copper);
  const judged = report.measurements.filter((m) => m.verdict);
  const over: Record<string, number> = {};
  for (const m of judged) if (!m.verdict!.ok) over[m.measure] = (over[m.measure] ?? 0) + 1;
  const ratsnest = Math.round(computeRatsnest(p.doc, p.engine, p.copper).lines.reduce((s, l) => s + Math.hypot(l.a.x - l.b.x, l.a.y - l.b.y), 0));
  const route = await measureAutoroute(p);
  return { outside, overlaps, placementErrors: errors, judged: judged.length, overLimit: Object.values(over).reduce((a, b) => a + b, 0), over, measures: report.measurements.map((m) => ({ measure: m.measure, what: m.what, value: m.value, ok: m.verdict?.ok })), reasonsBroken: reasonStates(p.doc, p.engine, p.copper).filter(isBroken).length, ratsnest, connections: route.connections, routed: route.routed, unroutedAfter: route.unroutedAfter, vias: route.vias, length: route.length, drcErrors: route.drcErrors, drcByKind: route.drcByKind };
}

// ---------------------------------------------------------------- the agents

interface Work { steps: number; tools: Record<string, number>; tokens?: { input: number; cached: number; output: number }; seconds: number; ended: string; otherCommands: string[]; said: string; refused?: number; model?: string }

function codex(setup: Setup, file: string, dir: string, log: string, minutes: number, model: string, effort: string): Promise<Work> {
  const t = JSON.stringify;
  const server = `{command=${t(process.execPath)},args=[${[HERE, '--proxy', setup].map((x) => t(x)).join(',')}],env={HASSASSIN_PROJECT=${t(file)}},tool_timeout_sec=300,default_tools_approval_mode="approve"}`;
  // Without the owner's own settings: their other tool servers would be within reach, and `mcp_servers` only adds to them. No shell, account apps or web either.
  // The tools of this one server may write, on the run's own copy; everything else stays refused.
  const args = ['exec', '--json', '--skip-git-repo-check', '--ignore-user-config', '--ephemeral', ...['apps', 'plugins', 'shell_tool', 'unified_exec', 'multi_agent', 'goals'].flatMap((x) => ['--disable', x]), '-c', 'web_search="disabled"', '-m', model, '-c', `model_reasoning_effort=${t(effort)}`, ...(process.env.BENCH_CODEX_ARGS ? (JSON.parse(process.env.BENCH_CODEX_ARGS) as string[]) : []), '-c', 'sandbox_mode="read-only"', '-c', 'approval_policy="never"', '-c', `mcp_servers={hassassin=${server}}`, `You work through the "hassassin" tools only; they are bound to the project. Do not run shell commands and do not read files.\n\n${TASK}`];
  return new Promise((done) => {
    const w: Work = { steps: 0, tools: {}, seconds: 0, ended: 'stopped without an answer', otherCommands: [], said: '', model: `${model}, ${effort}` };
    const t0 = Date.now();
    const child = spawn(cliBin('codex'), args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: cliEnv(), detached: true });
    const timer = setTimeout(() => {
      w.ended = `stopped after ${minutes} minutes`;
      if (child.pid) process.kill(-child.pid, 'SIGTERM');
    }, minutes * 60000);
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    createInterface({ input: child.stdout }).on('line', (l) => {
      if (!l.startsWith('{')) return;
      const e = JSON.parse(l);
      // Pictures are not kept in the log.
      void appendFile(log, `${l.replace(/"data":"[A-Za-z0-9+/=]{200,}"/g, '"data":"(picture)"')}\n`);
      const it = e.item;
      if (e.type === 'item.completed' && it?.type === 'mcp_tool_call' && it.server !== 'hassassin') w.otherCommands.push(`${it.server}: ${it.tool}`);
      else if (e.type === 'item.completed' && it?.type === 'mcp_tool_call') (w.steps++, /requires approval/.test(String(it.error?.message)) && (w.refused = (w.refused ?? 0) + 1), (w.tools[it.tool] = (w.tools[it.tool] ?? 0) + 1));
      else if (e.type === 'item.completed' && it?.type === 'command_execution') w.otherCommands.push(String(it.command));
      else if (e.type === 'item.completed' && it?.type === 'agent_message') w.said = String(it.text);
      else if (e.type === 'turn.completed') (w.ended = 'done', (w.tokens = { input: e.usage?.input_tokens ?? 0, cached: e.usage?.cached_input_tokens ?? 0, output: e.usage?.output_tokens ?? 0 }));
      else if (e.type === 'turn.failed' || e.type === 'error') w.ended = `failed: ${String(e.error?.message ?? e.message)}`;
    });
    child.on('error', (e) => (err += e.message));
    child.on('close', () => {
      clearTimeout(timer);
      if (w.ended.startsWith('stopped without')) w.ended += `: ${err.trim().split('\n').at(-1) ?? ''}`;
      done({ ...w, seconds: Math.round((Date.now() - t0) / 1000) });
    });
  });
}

/** No model: auto_place over the same connection. */
async function auto(setup: Setup, file: string): Promise<Work> {
  const t0 = Date.now();
  const child = spawn(process.execPath, [HERE, '--proxy', setup], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, HASSASSIN_PROJECT: file } });
  const waiting = new Map<number, (r: any) => void>();
  createInterface({ input: child.stdout }).on('line', (l) => {
    const m = JSON.parse(l);
    waiting.get(m.id)?.(m.result ?? m.error);
  });
  let id = 0;
  const ask = (method: string, params: unknown) => new Promise<any>((ok) => (waiting.set(++id, ok), child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)));
  const hello = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'bench', version: '1' } });
  const { tools } = await ask('tools/list', {});
  const placed = await ask('tools/call', { name: 'auto_place', arguments: { all: true } });
  const eyes = await ask('tools/call', { name: 'placement_report', arguments: {} });
  child.stdin.end();
  const text = String(placed.content?.[0]?.text ?? '');
  return { steps: 2, tools: { auto_place: 1, placement_report: 1 }, seconds: Math.round((Date.now() - t0) / 1000), ended: placed.isError ? `failed: ${text}` : 'done', otherCommands: [], said: `${tools.length} tools; measures in the answer: ${/"placement"/.test(text)}; report: ${eyes.isError ? 'refused' : 'given'}; named in the instructions: ${[...EYES, 'view_board'].filter((x) => hello.instructions.includes(x)).join(', ') || 'none'}; in descriptions: ${[...EYES, 'view_board'].filter((x) => tools.some((q: any) => q.name !== x && q.description.includes(x))).join(', ') || 'none'}` };
}

// ---------------------------------------------------------------- the runs

const load = async (f: string) => openProject([{ name: basename(f), text: await readFile(f, 'utf8') }]);
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === '--proxy') return serveFiltered(args[1] as Setup);
  const opt = (k: string, d?: string) => (args.includes(`--${k}`) ? args[args.indexOf(`--${k}`) + 1] : d);
  const [what, target] = args;
  if (what === 'table' && target) {
    const rows = await Promise.all((await readdir(target)).filter((f) => f.endsWith('.result.json')).sort().map(async (f) => JSON.parse(await readFile(join(target, f), 'utf8'))));
    if (args.includes('--json')) return console.log(JSON.stringify(rows, null, 1));
    console.log('| Board | Setup | Run | Ended | Over limit | Outside / on each other | Routed | Vias | Copper mm | DRC errors | Steps | Tokens in (cached) / out | Minutes |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const { board, setup, run, valid, work: w, figures: f } of rows)
      console.log(`| ${board} | ${setup} | ${run} | ${w?.ended ?? '–'}${valid === false ? (w?.refused ? ', **not valid: writes refused**' : ', **changed the design**') : ''}${w?.otherCommands?.length ? ', **ran commands**' : ''} | ${f.overLimit} of ${f.judged} | ${f.outside} / ${f.overlaps} | ${f.connections - f.unroutedAfter}/${f.connections} | ${f.vias} | ${Math.round(f.length)} | ${f.drcErrors} | ${w?.steps ?? '–'} | ${w?.tokens ? `${w.tokens.input} (${w.tokens.cached}) / ${w.tokens.output}` : '–'} | ${w ? (w.seconds / 60).toFixed(1) : '–'} |`);
    return;
  }
  const out = opt('out');
  if (what === 'again' && target && out) {
    await loadGeometry();
    await mkdir(out, { recursive: true });
    for (const f of (await readdir(target)).filter((x) => x.endsWith('.result.json') && x.includes(opt('only', '')!)).sort()) {
      const was = JSON.parse(await readFile(join(target, f), 'utf8'));
      if (!was.run) continue; // the board as it came: `reference`
      const base = f.replace(/\.result\.json$/, '');
      const placed = await load(join(target, `${base}.work`, 'board.hpcb'));
      const figures = await measure(placed);
      await writeFile(join(out, `${base}.routed.hpcb`), saveProject(placed));
      await writeFile(join(out, f), JSON.stringify({ ...was, figures }, null, 1));
      console.log(base, JSON.stringify({ ...figures, measures: undefined }));
    }
    return;
  }
  if (!target || !out || !['run', 'reference'].includes(what ?? '')) throw new Error('See the head of apps/cli/bench/placement.ts.');
  await loadGeometry();
  await mkdir(out, { recursive: true });
  const { name, project } = await readBoard(target);
  const board = opt('name', name.replace(/\.(hpcb|kicad_pcb)$/i, ''))!;
  if (what === 'reference') {
    const figures = await measure(project);
    await writeFile(join(out, `${board}.0-as-it-came.result.json`), JSON.stringify({ board, setup: 'as it came', run: 0, figures }, null, 1));
    return console.log(board, 'as it came', JSON.stringify({ ...figures, measures: undefined }));
  }
  const setup = opt('setup') as Setup;
  if (!SETUPS.includes(setup)) throw new Error(`--setup is one of ${SETUPS.join(', ')}`);
  const agent = opt('agent', 'auto');
  clearBoard(project);
  const was = identity(project), holes = fixed(project), stood = places(project, holes);
  for (let run = Number(opt('first', '1')), last = run + Number(opt('runs', '1')); run < last; run++) {
    const base = `${board}.${setup}.${run}`;
    // The agent works in an empty folder of its own; the name of its file says nothing.
    const dir = resolve(out, `${base}.work`);
    await mkdir(dir, { recursive: true });
    const file = join(dir, 'board.hpcb');
    await writeFile(file, saveProject(project));
    const log = join(out, `${base}.log.jsonl`);
    await writeFile(log, '');
    const work = agent === 'codex' ? await codex(setup, file, dir, log, Number(opt('minutes', '30')), opt('model', 'gpt-6.3-astra')!, opt('effort', 'low')!) : await auto(setup, file);
    const placed = await load(file);
    const valid = !work.refused && identity(placed) === was && places(placed, holes) === stood;
    const figures = await measure(placed);
    await writeFile(join(out, `${base}.routed.hpcb`), saveProject(placed));
    await writeFile(join(out, `${base}.result.json`), JSON.stringify({ board, setup, run, agent, valid, work, figures }, null, 1));
    console.log(base, valid ? '' : 'NOT VALID', JSON.stringify({ work, figures: { ...figures, measures: undefined } }));
  }
}
if (process.argv[1] && resolve(process.argv[1]) === HERE) await main();
