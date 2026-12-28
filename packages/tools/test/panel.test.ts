/** A panel for fabrication: several boards in one piece, with V-cuts or tabs, rails, fiducials and tooling holes. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanPanel, collectCopper, fitPanel, isOuter, panelOf, planPanel, pointInPolygon, toIAreas, union, type PanelPlan, type Vec2 } from '@hassassin/core';
import { buildFab } from '@hassassin/fab';
import { beforeEach, describe, expect, it } from 'vitest';
import { openProject, runTool, saveProject, type Project } from '../src/index.ts';

const SOLAR = readFileSync(join(import.meta.dirname, '../../../apps/web/public/samples/solar.kicad_pcb'), 'utf8');
let p: Project;
beforeEach(() => {
  p = openProject([{ name: 'solar.kicad_pcb', text: SOLAR }]);
});
const plan = (s: Parameters<typeof cleanPanel>[0]) => planPanel(p.doc, p.engine, p.copper, cleanPanel(s));
const fab = (o?: Parameters<typeof buildFab>[4]) => new Map(buildFab(p.doc, p.engine, p.layers.map((l) => l.name), 'b', o).files.map((f) => [f.name, f.data]));
const flashes = (t: string) => (t.match(/D03\*/g) ?? []).length;
const hits = (t: string) => t.split('\n').filter((l) => /^X/.test(l)).length;
const inside = (q: PanelPlan, c: Vec2) => q.rings.filter((r) => pointInPolygon(c, r)).length % 2 === 1;

describe('panel', { timeout: 30_000 }, () => {
  it('tabs: one piece, slots of the gap between the boards, bites clear of copper', () => {
    const q = plan({ cols: 3, rows: 2, method: 'tabs', rails: 'topBottom', railWidth: 7, gap: 2 });
    expect([q.width, q.height]).toEqual([3 * 50 + 2 * 2, 2 * 40 + 3 * 2 + 2 * 7]);
    expect(q.places).toHaveLength(6);
    expect(q.places[0]).toEqual({ x: 0, y: 0 });
    expect(union(toIAreas([q.rings[0]!])).filter(isOuter)).toHaveLength(1);
    for (const r of q.rings.slice(1)) for (const c of r) expect(pointInPolygon({ x: c.x * 0.9999 + (q.box.minX + q.width / 2) * 0.0001, y: c.y * 0.9999 + (q.box.minY + q.height / 2) * 0.0001 }, q.rings[0]!)).toBe(true);
    // Every board is there, and the middle of a slot crossing is not.
    for (const d of q.places) expect(inside(q, { x: q.box.minX + 25 + d.x, y: q.box.minY + 9 + 20 + d.y })).toBe(true);
    expect(inside(q, { x: q.box.minX + 51, y: q.box.minY + 9 + 41 })).toBe(false);
    expect(q.bites.length).toBeGreaterThan(q.tabs);
    const pads = collectCopper(p.doc, p.engine, p.copper).filter((s) => s.kind !== 'fill');
    let near = Infinity;
    for (const b of q.bites) for (const d of q.places) for (const s of pads) {
      const c = { x: b.c.x - d.x, y: b.c.y - d.y };
      near = Math.min(near, Math.hypot(Math.max(s.box.minX - c.x, 0, c.x - s.box.maxX), Math.max(s.box.minY - c.y, 0, c.y - s.box.maxY)));
    }
    expect(near).toBeGreaterThan(0.4);
  });

  it('V-cut: boards touch, straight cuts from edge to edge; not for a round corner', async () => {
    const q = plan({ cols: 2, rows: 3, method: 'vcut', rails: 'all', railWidth: 5 });
    expect([q.width, q.height]).toEqual([2 * 50 + 10, 3 * 40 + 10]);
    expect(q.vcuts).toHaveLength(3 + 4);
    for (const [a, b] of q.vcuts) expect(Math.max(Math.abs(a.x - b.x) / q.width, Math.abs(a.y - b.y) / q.height)).toBeCloseTo(1, 6);
    expect(q.bites).toEqual([]);
    await runTool(p, 'set_board_outline', { x: 100, y: 100, width: 60, height: 50, corner_radius: 3 });
    p.engine.recompute();
    expect(() => plan({ method: 'vcut' })).toThrow(/use tabs/);
  });

  it('three fiducials and four holes on the rails, none without rails', () => {
    const q = plan({ rails: 'leftRight' });
    expect([q.fiducials.length, q.tooling.length]).toEqual([3, 4]);
    for (const c of [...q.fiducials, ...q.tooling.map((t) => t.c)]) expect(Math.min(c.x - q.box.minX, q.box.maxX - c.x)).toBeCloseTo(3.5, 6);
    const none = plan({ rails: 'none' });
    expect([none.fiducials.length, none.tooling.length]).toEqual([0, 0]);
    expect(none.notes.join()).toMatch(/Without rails/);
  });

  it('the files hold every copy, and without a panel they are as before', async () => {
    const one = fab();
    await runTool(p, 'set_panel', { cols: 2, rows: 2, method: 'vcut' });
    const four = fab();
    expect(hits(four.get('b-PTH.drl')!)).toBe(4 * hits(one.get('b-PTH.drl')!));
    expect(hits(four.get('b-NPTH.drl')!)).toBe(4 * hits(one.get('b-NPTH.drl') ?? '') + 4);
    expect(flashes(four.get('b-F_Cu.gbr')!)).toBe(4 * flashes(one.get('b-F_Cu.gbr')!) + 3);
    expect(four.get('b-V_Cut.gbr')).toMatch(/%TF\.FileFunction,Vcut\*%/);
    const rows = four.get('b-placement-panel.csv')!.trim().split('\n').slice(1), single = four.get('b-placement.csv')!.trim().split('\n').slice(1);
    expect(rows).toHaveLength(4 * single.length);
    expect(new Set(rows.map((r) => r.split(',')[0])).size).toBe(rows.length);
    expect(four.get('b-placement.csv')).toBe(one.get('b-placement.csv'));
    expect(four.get('b-BOM.csv')).toBe(one.get('b-BOM.csv'));
    expect(four.get('README.txt')).toMatch(/Panel of 4 boards/);
    const again = fab({ panel: null });
    expect([...again.keys()]).toEqual([...one.keys()]);
    expect(again.get('b-Edge_Cuts.gbr')).toBe(one.get('b-Edge_Cuts.gbr'));
  });

  it('slots end round, or square when asked; tabs and bites by hand', async () => {
    const o = { cols: 2, rows: 1, rails: 'none', gap: 2 } as const;
    const near = (q: PanelPlan) => {
      // Just outside a tab, beside the edge of the board: a round end leaves the corner solid.
      const xs = q.box.minX + 50;
      const rows = q.bites.filter((b) => Math.abs(b.c.x - xs) < 0.01).map((b) => b.c.y).sort((a, b) => a - b);
      const top = rows[0]!;
      return { rows, at: (dx: number, dy: number) => inside(q, { x: xs + dx, y: top + dy }) };
    };
    const round = near(plan({ ...o, tabWidth: 3, tabCount: 1 })), square = near(plan({ ...o, tabWidth: 3, tabCount: 1, slots: 'square' }));
    expect(round.rows).toHaveLength(Math.floor((3 + 2 - 0.5) / 0.8) + 1);
    expect(square.rows).toHaveLength(Math.floor((3 - 0.5) / 0.8) + 1);
    // At the board the tab is wide, in the middle of the slot narrow.
    expect([round.at(0.05, 0.2), round.at(1, 0.2), round.at(1, 1)]).toEqual([true, false, true]);
    expect([square.at(0.05, 0), square.at(1, 0)]).toEqual([true, true]);
    expect(plan({ ...o, tabCount: 3, tabWidth: 2 }).tabs).toBe(3);
    expect(plan({ ...o, tabCount: 12 }).notes.join()).toMatch(/Only \d+ of 12 tabs between right and left edge/);
    const b = plan({ ...o, biteSize: 0.6, bitePitch: 1 }).bites;
    expect(b[0]!.size.x).toBe(0.6);
    expect(Math.hypot(b[1]!.c.x - b[0]!.c.x, b[1]!.c.y - b[0]!.c.y)).toBeCloseTo(1, 6);
    expect(() => plan({ biteSize: 0.8, bitePitch: 0.8 })).toThrow(/at least 1 mm/);
    const r = (await runTool(p, 'set_panel', { slots: 'square', tab_width: 4, tab_count: 1 })) as { panel: object };
    expect(r.panel).toMatchObject({ slots: 'square', tabWidth: 4, tabCount: 1, biteSize: 0.5 });
    expect(((await runTool(p, 'set_panel', { tab_width: 0 })) as { panel: object }).panel).toMatchObject({ tabWidth: 0, tabCount: 1 });
  });

  it('is kept with the project, can be changed in part, undone and switched off', async () => {
    const r = (await runTool(p, 'set_panel', { cols: 4, rows: 1 })) as { boards: number; panel: { rails: string } };
    expect(r.boards).toBe(4);
    await runTool(p, 'set_panel', { rows: 2 });
    expect(panelOf(openProject([{ name: 'b.hpcb', text: saveProject(p) }]).doc)).toMatchObject({ cols: 4, rows: 2, method: 'tabs' });
    await runTool(p, 'undo', {});
    expect(panelOf(p.doc)).toMatchObject({ cols: 4, rows: 1 });
    await runTool(p, 'set_panel', { off: true });
    expect(panelOf(p.doc)).toBeNull();
    await expect(runTool(p, 'set_panel', { cols: 2.5 })).rejects.toThrow(/whole number/);
    await expect(runTool(p, 'set_panel', { gap: 0.5 })).rejects.toThrow(/gap must be/);
  });

  it('copper to the edge: says where no tab fits, and picks rails that hold the board', async () => {
    // A trace along the bottom edge leaves the left and right side only.
    const net = [...p.doc.nodes.values()].find((n) => n.type === 'net')!;
    const q = plan({ cols: 1, rows: 1, rails: 'none' });
    const y = q.box.maxY - 0.2;
    p.history.apply('t', [{ op: 'add', parent: net.uid, index: 0, tree: { nodes: [{ uid: 'edge1', type: 'trace', name: '', parent: net.uid, children: [], props: {}, rules: [
      { name: 'start', value: { x: q.box.minX + 1, y } }, { name: 'end', value: { x: q.box.maxX - 1, y } }, { name: 'traceWidth', value: 0.2 }, { name: 'layer', value: 'F.Cu' }] }] } } as never]);
    p.engine.recompute();
    expect(() => plan({ cols: 2, rows: 1, rails: 'topBottom' })).toThrow(/bottom edge/);
    expect(fitPanel(p.doc, p.engine, p.copper, { cols: 2, rows: 1 }).rails).toBe('leftRight');
  });
});
