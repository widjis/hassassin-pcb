import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arrangeRows, labelBox, leaderOf, runDrc } from '@hassassin/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { openProject, runTool, type Project } from '../src/index.ts';

const SOLAR = readFileSync(join(import.meta.dirname, '../../../apps/web/public/samples/solar.kicad_pcb'), 'utf8');
let p: Project;
const el = (ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
const pos = (ref: string) => p.engine.get(el(ref).uid, 'position')!.value as { x: number; y: number };
const parts = (re: RegExp) => [...p.doc.nodes.values()].filter((n) => n.type === 'element' && re.test(n.name)).map((n) => n.name);
const bare = () => {
  p.history.apply('bare', [...p.doc.nodes.values()].filter((n) => n.type === 'trace' || n.type === 'via').map((n) => ({ op: 'remove' as const, uid: n.uid })));
  p.engine.recompute();
};
type Rows = { rows: { refs: string[]; role: string; serves: string[]; before: number; after: number }[]; moved: string[]; stayBecauseRouted?: string[] };

describe('arrange_rows: resistors in rows by function', { timeout: 30_000 }, () => {
  beforeEach(() => {
    p = openProject([{ name: 'solar.kicad_pcb', text: SOLAR }]);
  });

  it('leaves routed parts alone unless asked', async () => {
    const r = (await runTool(p, 'arrange_rows', {})) as Rows;
    expect(r.moved).toEqual([]);
    expect(r.stayBecauseRouted!.length).toBeGreaterThan(5);
  });

  it('groups by nets, one pitch on one line, without overlaps, and moves no capacitor', async () => {
    bare();
    const caps = parts(/^C\d/).map((c) => [c, pos(c)]);
    const overlaps = () => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.kind === 'courtyardOverlap').length;
    const before = overlaps();
    const r = (await runTool(p, 'arrange_rows', {})) as Rows;
    const rows = r.rows.filter((x) => x.refs.length > 1);
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const at = row.refs.map(pos);
      const same = (k: 'x' | 'y') => at.every((q) => Math.abs(q[k] - at[0]![k]) < 1e-3);
      expect([row.refs, same('x') || same('y')]).toEqual([row.refs, true]);
      const along = same('x') ? at.map((q) => q.y) : at.map((q) => q.x);
      const steps = along.slice(1).map((v, i) => Math.abs(v - along[i]!));
      for (const s of steps) expect(s).toBeCloseTo(steps[0]!, 2);
      expect(row.after).toBeLessThanOrEqual(row.before * 1.25 + 2.01);
    }
    expect(overlaps()).toBeLessThanOrEqual(before);
    expect(parts(/^C\d/).map((c) => [c, pos(c)])).toEqual(caps);
    await runTool(p, 'undo', {});
  });

  it('puts no resistor and no label on a cut-out', async () => {
    bare();
    const free = (await runTool(p, 'arrange_rows', {})) as Rows;
    const row = free.rows.find((x) => x.refs.length > 1)!;
    const c = pos(row.refs[0]!);
    await runTool(p, 'undo', {});
    await runTool(p, 'add_cutout', { x: c.x, y: c.y, diameter: 2 });
    p.engine.recompute();
    const r = (await runTool(p, 'arrange_rows', {})) as Rows;
    for (const ref of r.moved) expect(Math.hypot(pos(ref).x - c.x, pos(ref).y - c.y)).toBeGreaterThan(1.4);
    await runTool(p, 'arrange_labels', {});
    let seen = 0;
    for (const n of p.doc.nodes.values()) {
      const b = n.type === 'text' && String(p.engine.get(n.uid, 'layer')?.value).endsWith('SilkS') && p.doc.nodes.get(n.parent!)?.name === n.name ? labelBox(p.doc, p.engine, n) : null;
      if (b && p.engine.get(n.uid, 'visible')?.value === true && ++seen) expect([n.name, Math.hypot(Math.max(b.minX - c.x, 0, c.x - b.maxX), Math.max(b.minY - c.y, 0, c.y - b.maxY)) > 1]).toEqual([n.name, true]);
    }
    expect(seen).toBeGreaterThan(20);
  });

  it('gives another place for one tried before', () => {
    bare();
    const a = arrangeRows(p.doc, p.engine, p.copper, { refs: ['R12', 'R13'] }).rows[0];
    expect(a?.refs.length).toBe(2);
    const b = arrangeRows(p.doc, p.engine, p.copper, { refs: ['R12', 'R13'], not: [a!] }).rows[0];
    if (b) expect(b.upright !== a!.upright || Math.hypot(b.at.x - a!.at.x, b.at.y - a!.at.y) >= 0.8).toBe(true);
  });

  it('a label that stands off has a line to its part, which goes when the label is near again', async () => {
    const r = (await runTool(p, 'arrange_labels', { size: 1.3, min_size: 1.3 })) as { withLine: string[] };
    expect(r.withLine.length).toBeGreaterThan(0);
    const ref = r.withLine[0]!;
    expect(leaderOf(p.doc, el(ref))).toBeDefined();
    expect(((await runTool(p, 'arrange_labels', { size: 1.3, min_size: 1.3 })) as { withLine: string[] }).withLine).toEqual(r.withLine);
    const s = (await runTool(p, 'arrange_labels', { size: 0.5, min_size: 0.5 })) as { withLine: string[] };
    for (const x of r.withLine) expect([x, !!leaderOf(p.doc, el(x))]).toEqual([x, s.withLine.includes(x)]);
  });
});
