/** Routes an agent is working out reach the others while it routes, and the board only at the end. */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newUid, toFile, type RouteSnapshot } from '@hassassin/core';
import { cleanPreview } from '@hassassin/sync';
import { fixtureMcu, ROUTE_FIXTURES, runTool, type ToolContext } from '@hassassin/tools';
import { loadGeometry } from '../../cli/src/io.ts';
import { liveRouting, openLive, runLive } from '../../cli/src/live.ts';
import { startServer } from '../src/server.ts';

let srv: Awaited<ReturnType<typeof startServer>>;
beforeAll(async () => {
  await loadGeometry();
  srv = await startServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), 'hroute-')) });
});
afterAll(() => srv.close());

async function room() {
  const board = await ROUTE_FIXTURES['reversed-bus']();
  const r = await fetch(`http://127.0.0.1:${srv.port}/api/projects`, { method: 'POST', body: JSON.stringify({ name: 'Live', doc: toFile(board.doc) }) });
  const j = (await r.json()) as { id: string; tokens: { edit: string; view: string } };
  const join = (name: string, token = j.tokens.edit) => openLive({ ws: `ws://127.0.0.1:${srv.port}/ws`, id: j.id, token }, { id: name, name });
  return { join, view: j.tokens.view };
}
const traces = (p: { doc: { nodes: Map<string, { type: string }> } }) => [...p.doc.nodes.values()].filter((n) => n.type === 'trace').length;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('routing by an agent, seen live', { timeout: 60_000 }, () => {
  it('the others see the routes before they are on the board, and the preview ends after them', async () => {
    const { join, view } = await room();
    const [agent, person] = [await join('Agent'), await join('Person', view)];
    const before = traces(person.project);
    const seen: { shapes: number | null; onBoard: number; by: string }[] = [];
    person.client.on('preview', (r) => seen.push({ shapes: r.snap && r.snap.traces.length, onBoard: traces(person.project), by: r.by }));
    let ticks = 0;
    const clock = setInterval(() => ticks++, 10);
    const r = (await runLive(agent, () => runTool(agent.project, 'autoroute', {}, liveRouting(agent)), true)) as { routed: number; failed: unknown[] };
    clearInterval(clock);
    await wait(200);
    expect(r.failed).toEqual([]);
    expect(seen.length).toBeGreaterThan(1);
    expect(seen[0]).toMatchObject({ onBoard: before, by: 'Agent' });
    expect(seen.some((s) => (s.shapes ?? 0) > 0 && s.onBoard === before)).toBe(true);
    expect(seen.at(-1)!.shapes).toBeNull();
    expect(seen.at(-1)!.onBoard).toBeGreaterThan(before);
    // Whoever holds the connection kept running meanwhile.
    expect(ticks).toBeGreaterThan(3);
    agent.client.close();
    person.client.close();
  });

  it('resistors into rows: each finished group reaches the others, worked out in a thread', async () => {
    const board = await fixtureMcu();
    await runTool(board, 'autoroute', {});
    const res = await fetch(`http://127.0.0.1:${srv.port}/api/projects`, { method: 'POST', body: JSON.stringify({ name: 'Rows', doc: toFile(board.doc) }) });
    const j = (await res.json()) as { id: string; tokens: { edit: string; view: string } };
    const join = (name: string, token: string) => openLive({ ws: `ws://127.0.0.1:${srv.port}/ws`, id: j.id, token }, { id: name, name });
    const [agent, person] = [await join('Agent', j.tokens.edit), await join('Person', j.tokens.view)];
    const r = (await runLive(agent, () => runTool(agent.project, 'arrange_rows', { reroute: true }, liveRouting(agent)), true)) as { moved: string[] };
    await wait(200);
    expect(r.moved.length).toBeGreaterThan(0);
    const at = (p: typeof agent.project, ref: string) => p.engine.get([...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!.uid, 'position')!.value;
    for (const ref of r.moved) {
      expect(at(person.project, ref)).toEqual(at(agent.project, ref));
      expect(at(person.project, ref)).not.toEqual(at(board, ref));
    }
    agent.client.close();
    person.client.close();
  });

  it('a board changed meanwhile: the plan is checked against the board as it is then', async () => {
    const { join } = await room();
    const agent = await join('Agent');
    const p = agent.project;
    const ctx: Pick<ToolContext, 'route'> = {
      route: async (...a) => {
        const plan = await liveRouting(agent).route!(...a);
        // Someone lays a trace of another net right across what was planned.
        const t = plan.ops.find((o) => o.op === 'add' && o.tree.nodes[0]?.type === 'trace');
        const parent = t && 'parent' in t ? t.parent : undefined;
        const other = [...p.doc.nodes.values()].find((n) => n.type === 'net' && n.uid !== parent)!;
        if (t?.op !== 'add') throw new Error('no trace planned');
        const copy = structuredClone(t);
        copy.parent = other.uid;
        copy.tree.nodes[0]!.uid = newUid('t');
        p.history.apply('By hand', [copy]);
        p.engine.recompute();
        return plan;
      },
    };
    const r = (await runLive(agent, () => runTool(p, 'autoroute', {}, ctx), true)) as { removedByDrc: number };
    expect(r.removedByDrc).toBeGreaterThan(0);
    agent.client.close();
  });

  it('can be stopped, and then nothing changes', async () => {
    const { join } = await room();
    const agent = await join('Agent');
    const stop = new AbortController();
    const before = traces(agent.project);
    const run = runLive(agent, () => runTool(agent.project, 'autoroute', {}, liveRouting(agent, () => stop.signal)), true);
    stop.abort();
    await expect(run).rejects.toThrow(/Stopped/);
    expect(traces(agent.project)).toBe(before);
    agent.client.close();
  });

  it('passes on only what a preview holds', () => {
    const dirty = { traces: [{ layer: 'F.Cu', a: { x: 1.00049, y: 0 }, b: { x: 2, y: 0 }, w: 0.2, more: 'x' }, { layer: 'F.Cu', a: { x: 'no' }, b: {}, w: 1 }], vias: [{ at: { x: 1, y: 1 }, d: 0.6 }, null], extra: 1 };
    expect(cleanPreview(dirty)).toEqual({ traces: [{ layer: 'F.Cu', a: { x: 1, y: 0 }, b: { x: 2, y: 0 }, w: 0.2 }], vias: [{ at: { x: 1, y: 1 }, d: 0.6 }] } satisfies RouteSnapshot);
    expect(cleanPreview({ traces: 'x' })).toBeNull();
    expect(cleanPreview(null)).toBeNull();
  });
});
