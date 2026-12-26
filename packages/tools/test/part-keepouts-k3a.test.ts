/**
 * Keep-out areas inside footprints (docs/09-kicad-basics.md, K3a): the antenna area of a radio module is read
 * from a KiCad board or library, moves, turns and flips with its part, and holds for traces, vias, pours and
 * other parts, but not for the part itself.
 */
import { existsSync, readFileSync } from 'node:fs';
import { NativeClipperLibRequestedFormat, loadNativeClipperLibInstanceAsync } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { elementOf, footprintNodes, importReport, isBoardMovable, keepoutAreas, kicadPcb, planAutoplace, pointInPolygon, polygonsOverlap, runDrc, type Vec2 } from '@hassassin/core';
import { parseKicadFootprint } from '@hassassin/kicad-import';
import { ensureGeometry, openProject, runTool, type Project } from '@hassassin/tools';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));

const ALLOW = (s: string) => `(keepout (tracks ${s}) (vias ${s}) (pads ${s}) (copperpour ${s}) (footprints ${s}))`;
const poly = (p: number[][]) => `(polygon (pts ${p.map(([x, y]) => `(xy ${x} ${y})`).join(' ')}))`;
/** A module at (20, 20), turned 90°. KiCad writes the area of a part on a board in board coordinates. */
const AREA = [[14, 16], [18, 16], [18, 24], [14, 24]];
const board = (extra = '', area = AREA) => `(kicad_pcb (version 20241229) (generator "test") (general (thickness 1.6))
  (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user) (31 "F.CrtYd" user) (25 "Edge.Cuts" user))
  (net 0 "") (net 1 "A") (net 2 "GND")
  (gr_rect (start 0 0) (end 60 40) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts") (uuid "e"))
  (footprint "RF:MOD" (layer "F.Cu") (uuid "mod") (at 20 20 90)
    (property "Reference" "U1" (at 0 0 90) (layer "F.SilkS") (uuid "r") (effects (font (size 1 1) (thickness 0.15))))
    (fp_rect (start -4 -6) (end 4 3) (stroke (width 0.05) (type solid)) (fill no) (layer "F.CrtYd") (uuid "cy"))
    (pad "1" smd rect (at 0 2 90) (size 1 1) (layers "F.Cu") (net 1 "A") (uuid "p1"))
    (zone (net 0) (net_name "") (layers "F.Cu" "B.Cu") (uuid "ko") (hatch full 0.5) (connect_pads (clearance 0)) (min_thickness 0.25) ${ALLOW('not_allowed')} (fill (thermal_gap 0.5) (thermal_bridge_width 0.5)) ${poly(area)}))
  ${extra})`;
const open = (extra = '') => openProject([{ name: 't.kicad_pcb', text: board(extra) }]);
const areas = (p: Project) => keepoutAreas(p.doc, p.engine, p.copper);
const r3 = (p: Vec2[]) => p.map((q) => [+q.x.toFixed(3) || 0, +q.y.toFixed(3) || 0]);
const hits = (p: Project) => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.kind === 'keepout');
const TRACE = '(segment (start 16 5) (end 16 35) (width 0.25) (layer "F.Cu") (net 2) (uuid "t"))';
const R = (x: number, y: number) => `(footprint "R" (layer "F.Cu") (uuid "res") (at ${x} ${y}) (property "Reference" "R1" (at 0 0) (layer "F.SilkS") (uuid "rr") (effects (font (size 1 1)))) (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net 1 "A") (uuid "rp")))`;

describe('K3a: keep-out areas inside footprints', () => {
  it('reads the area where KiCad has it, in the frame of its part', () => {
    const p = open();
    expect(areas(p)).toHaveLength(1);
    expect(r3(areas(p)[0]!.poly)).toEqual(AREA);
    expect([...areas(p)[0]!.forbid].sort()).toEqual(['parts', 'pours', 'traces', 'vias']);
    const z = p.doc.nodes.get('ko')!;
    expect(elementOf(p.doc, z)?.name).toBe('U1');
    expect(isBoardMovable(p.doc, z)).toBe(false);
    expect(importReport(p.doc)).toBeUndefined();
  });

  it('DRC reports a trace, a via and another part in it, and leaves its own part alone', () => {
    expect(hits(open())).toEqual([]);
    const v = hits(open(`${TRACE} (via (at 15 20) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 2) (uuid "v")) ${R(16, 18)}`));
    expect(v.map((x) => x.uids[0]).sort()).toEqual(['res', 't', 'v']);
    expect(v[0]!.message).toMatch(/keep-out area of U1, which forbids/);
  });

  it('moves, turns and flips with its part, and undo brings it back', async () => {
    const p = open();
    await runTool(p, 'move_part', { ref: 'U1', x: 30, y: 25 });
    expect(r3(areas(p)[0]!.poly)).toEqual(AREA.map(([x, y]) => [x! + 10, y! + 5]));
    await runTool(p, 'undo', {});
    await runTool(p, 'move_part', { ref: 'U1', x: 20, y: 20, rotation: 0 });
    expect(r3(areas(p)[0]!.poly)).toEqual([[24, 14], [24, 18], [16, 18], [16, 14]]);
    await runTool(p, 'undo', {});
    const before = r3(areas(p)[0]!.poly);
    await runTool(p, 'flip_part', { refs: ['U1'] });
    // Mirrored left to right about the part's origin, as its pads are.
    expect(r3(areas(p)[0]!.poly)).toEqual(AREA.map(([x, y]) => [40 - x!, y]));
    await runTool(p, 'flip_part', { refs: ['U1'] });
    expect(r3(areas(p)[0]!.poly)).toEqual(before);
  });

  it('a pour stays out of it, on both layers', async () => {
    const p = open('(footprint "H" (layer "F.Cu") (uuid "h") (at 50 20) (property "Reference" "J1" (at 0 0) (layer "F.SilkS") (uuid "hr") (effects (font (size 1 1)))) (pad "1" thru_hole circle (at 0 0) (size 2 2) (drill 1) (layers "*.Cu") (net 2 "GND") (uuid "hp")))');
    await runTool(p, 'add_pour', { net: 'GND', layers: 'F.Cu B.Cu' });
    expect(hits(p)).toEqual([]);
    const fill = [...p.doc.nodes.values()].find((n) => n.type === 'fill')!;
    expect(Object.values(fill.data!.fills as Record<string, unknown[]>).every((l) => l.length > 0)).toBe(true);
    // Cut along the area, with nothing in it.
    const inArea = (x: number, y: number) => pointInPolygon({ x, y }, areas(p)[0]!.poly);
    const corners = Object.values(fill.data!.fills as Record<string, Vec2[][][]>).flat(3);
    expect(corners.some((q) => inArea(q.x, q.y))).toBe(false);
    expect(corners.some((q) => Math.abs(q.x - 14) < 1 && q.y > 15 && q.y < 25)).toBe(true);
  });

  it('goes back to KiCad in its footprint, where it was, and is read again the same', () => {
    const p = open();
    const text = kicadPcb(p.doc, p.engine, { project: 't', layers: p.layers.map((l) => l.name) }).files[0]!.text;
    expect(text).toMatch(/\n {4}\(zone /);
    expect(text).not.toMatch(/\n {2}\(zone /);
    const q = openProject([{ name: 't.kicad_pcb', text }]);
    expect(r3(areas(q)[0]!.poly)).toEqual(AREA);
    expect(areas(q)[0]!.forbid).toEqual(areas(p)[0]!.forbid);
  });

  it('comes with a part placed from a KiCad library, for any number of layers', () => {
    const fp = parseKicadFootprint(`(footprint "MOD" (layer "F.Cu") (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu"))
      (zone (layers "F.Cu" "B.Cu" ${Array.from({ length: 30 }, (_, i) => `"In${i + 1}.Cu"`).join(' ')}) ${ALLOW('not_allowed')} (fill) ${poly([[-4, -6], [4, -6], [4, -2], [-4, -2]])})
      (zone (layer "F.CrtYd") ${ALLOW('allowed')} (fill) ${poly([[0, 0], [1, 0], [1, 1]])}))`);
    expect(fp.keepouts).toEqual([{ layers: ['*'], points: [{ x: -4, y: -6 }, { x: 4, y: -6 }, { x: 4, y: -2 }, { x: -4, y: -2 }], forbid: ['traces', 'vias', 'pours', 'parts'], padsForbidden: true }, { layers: ['F.CrtYd'], points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], forbid: [] }]);
    const zone = footprintNodes(fp, { ref: 'U9' }).find((n) => n.type === 'zone')!;
    expect(zone.rules.find((r) => r.name === 'layers')!.value).toEqual(['*']);
  });

  it.skipIf(!existsSync('/Applications/KiCad/KiCad.app/Contents/SharedSupport/footprints/RF_Module.pretty'))('reads the areas of every radio module in the installed library', () => {
    const dir = '/Applications/KiCad/KiCad.app/Contents/SharedSupport/footprints/RF_Module.pretty';
    const fp = parseKicadFootprint(readFileSync(`${dir}/ESP-12E.kicad_mod`, 'utf8'));
    expect(fp.keepouts?.[0]?.layers).toEqual(['*']);
    expect(fp.keepouts?.[0]?.forbid).toContain('traces');
  });

  it('the autoplacer keeps parts out of it, whether the module stays or moves too', () => {
    const p = open(R(100, 100));
    const at = (r: ReturnType<typeof planAutoplace>, ref: string) => r.report.placed.find((x) => x.ref === ref)!;
    const stay = planAutoplace(p.doc, p.engine, p.copper, { refs: ['R1'] });
    const a = at(stay, 'R1').at;
    expect(polygonsOverlap([{ x: a.x - 0.5, y: a.y - 0.5 }, { x: a.x + 0.5, y: a.y - 0.5 }, { x: a.x + 0.5, y: a.y + 0.5 }, { x: a.x - 0.5, y: a.y + 0.5 }], areas(p)[0]!.poly)).toBe(false);
    // A module that is on the board is not moved because of its own area.
    expect(planAutoplace(p.doc, p.engine, p.copper).report.placed.map((x) => x.ref)).toEqual(['R1']);
    const both = planAutoplace(p.doc, p.engine, p.copper, { all: true });
    expect(both.report.failed).toEqual([]);
    p.history.apply('place', both.ops);
    expect(hits(p)).toEqual([]);
  });

  it('autoroute goes round it', async () => {
    const p = openProject([{ name: 't.kicad_pcb', text: board(`${R(16, 10)} ${R(16, 30).replace(/"res"/, '"res2"').replace('"R1"', '"R2"').replace('"rp"', '"rp2"').replace('"rr"', '"rr2"')}`).replace('(net 1 "A") (uuid "p1")', '(uuid "p1")') }]);
    await runTool(p, 'autoroute', {});
    const d = runDrc(p.doc, p.engine, p.copper).violations.filter((v) => ['keepout', 'unrouted'].includes(v.kind));
    expect(d).toEqual([]);
  });
});
