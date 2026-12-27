import { describe, expect, it } from 'vitest';
import { computeRatsnest, easeOf, planAutoroute, runDrc, stageClasses, stageName, type RouteStage } from '@hassassin/core';
import { ROUTE_FIXTURES, runTool } from '@hassassin/tools';

const mcu = () => ROUTE_FIXTURES.mcu!();

describe('routing in stages (P8h)', { timeout: 60_000 }, () => {
  it('knows ground, supplies and plain signals apart, and a net with priority is critical', async () => {
    const p = await mcu();
    const lines = computeRatsnest(p.doc, p.engine, p.copper).lines;
    const cls = stageClasses(p.doc, p.engine, p.copper, lines);
    expect(cls.size).toBe(lines.length);
    expect(new Set(cls.values())).toContain('ground');
    expect(new Set(cls.values())).toContain('signal');
    const plain = lines.find((l) => cls.get(l) === 'signal')!;
    const net = [...p.doc.nodes.values()].find((n) => n.type === 'net' && n.name === plain.net)!;
    p.history.apply('priority', [{ op: 'setRule', uid: net.uid, name: 'autoPlacePriority', decl: { name: 'autoPlacePriority', value: 5 } }]);
    p.engine.recompute();
    expect(stageClasses(p.doc, p.engine, p.copper, lines).get(plain)).toBe('critical');
  });

  it('judges a route by its vias and its detour', () => {
    const l = { net: 'A', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } };
    expect(easeOf(l, { length: 10.4, vias: 0 })).toBe('short');
    expect(easeOf(l, { length: 10.4, vias: 1 })).toBe('medium');
    expect(easeOf(l, { length: 30, vias: 0 })).toBe('long');
  });

  it('goes through the stages in order and leaves no connection open', async () => {
    const p = await mcu();
    const seen: RouteStage[] = [];
    const { report } = planAutoroute(p.doc, p.engine, p.copper, { onProgress: (q) => q.stage && seen[seen.length - 1] !== q.stage && seen.push(q.stage) });
    expect(report.failed.filter((f) => f.reason !== 'left to the pour')).toEqual([]);
    const order: RouteStage[] = ['critical', 'power', 'short', 'medium', 'long', 'ground'];
    const once = seen.slice(0, seen.findIndex((s, i) => i > 0 && order.indexOf(s) < order.indexOf(seen[i - 1]!)) + 1 || undefined);
    expect(once.map((s) => order.indexOf(s))).toEqual([...once.map((s) => order.indexOf(s))].sort((a, b) => a - b));
    expect(stageName('power')).toBe('stage 2 of 6, power');
  });

  it('stops after the stage asked for and goes on from there', async () => {
    const p = await mcu();
    const total = computeRatsnest(p.doc, p.engine, p.copper).lines.length;
    const first = (await runTool(p, 'autoroute', { until: 'power' })) as { routed: number; reasons: Record<string, number>; stages: Record<string, number> };
    expect(first.routed).toBeGreaterThan(0);
    expect(first.reasons['later stage']).toBe(total - first.routed);
    expect(first.stages.short).toBeUndefined();
    const kept = [...p.doc.nodes.values()].filter((n) => n.type === 'trace').map((n) => n.uid);
    await runTool(p, 'autoroute', {});
    expect(kept.every((u) => p.doc.nodes.has(u))).toBe(true);
    // The traces of the first run are fixed for the second, which can leave a few pins behind them.
    expect(computeRatsnest(p.doc, p.engine, p.copper).lines.length).toBeLessThanOrEqual(3);
    expect(runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.severity === 'error' && v.kind !== 'unrouted')).toEqual([]);
  });
});
