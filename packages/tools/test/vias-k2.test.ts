/**
 * K2 (docs/09-kicad-basics.md): a via that does not go through the whole board cannot be made from the files
 * written here, so the fabrication export refuses the board, DRC reports the via, the import warns, and one
 * action turns such vias into through vias.
 */
import { NativeClipperLibRequestedFormat, loadNativeClipperLibInstanceAsync } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { kicadPcb, nonThroughVias, runDrc } from '@hassassin/core';
import { buildFab } from '@hassassin/fab';
import { ensureGeometry, openProject, runTool, type Project } from '@hassassin/tools';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));

/** A four-layer board of net A with one through via, and the vias given. B runs on the bottom under (10, 5). */
const board = (vias: string) => `(kicad_pcb (version 20241229) (generator "test") (general (thickness 1.6))
  (layers (0 "F.Cu" signal) (4 "In1.Cu" signal) (6 "In2.Cu" signal) (2 "B.Cu" signal) (1 "F.Mask" user) (3 "B.Mask" user) (25 "Edge.Cuts" user))
  (net 0 "") (net 1 "A") (net 2 "B")
  (gr_rect (start 0 0) (end 30 20) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts") (uuid "e"))
  (segment (start 5 5) (end 10 5) (width 0.25) (layer "F.Cu") (net 1) (uuid "t1"))
  (segment (start 8 5) (end 12 5) (width 0.25) (layer "B.Cu") (net 2) (uuid "t2"))
  (via (at 5 5) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1) (uuid "ok"))
  ${vias})`;
const BLIND = '(via blind (at 10 5) (size 0.6) (drill 0.3) (layers "F.Cu" "In1.Cu") (net 1) (uuid "v1"))';
const ALL = `${BLIND}
  (via buried (at 15 5) (size 0.6) (drill 0.3) (layers "In1.Cu" "In2.Cu") (net 1) (uuid "v2"))
  (via micro (at 20 5) (size 0.4) (drill 0.2) (layers "B.Cu" "In2.Cu") (net 1) (uuid "v3"))
  (via (at 25 5) (size 0.6) (drill 0.3) (layers "F.Cu" "In2.Cu") (net 1) (uuid "v4"))`;
const open = (vias: string) => openProject([{ name: 't.kicad_pcb', text: board(vias) }]);
const list = (p: Project) => nonThroughVias(p.doc, p.engine, p.copper);
const drc = (p: Project, kind: string) => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.kind === kind);
const fab = (p: Project) => buildFab(p.doc, p.engine, p.layers.map((l) => l.name), 't');
const drills = (p: Project) => fab(p).files.find((f) => f.name === 't-PTH.drl')!.data.split('\n').filter((l) => l.startsWith('X'));

describe('K2: vias that do not go through the board', () => {
  it('finds them by their kind and by their layers', () => {
    expect(list(open(ALL)).map((v) => [v.uid, v.kind, v.from, v.to, v.net])).toEqual([
      ['v1', 'blind', 'F.Cu', 'In1.Cu', 'A'],
      ['v2', 'buried', 'In1.Cu', 'In2.Cu', 'A'],
      ['v3', 'micro', 'In2.Cu', 'B.Cu', 'A'],
      ['v4', 'blind', 'F.Cu', 'In2.Cu', 'A'],
    ]);
    expect(list(open(''))).toEqual([]);
  });

  it('the fabrication export refuses the board, naming each via, and the tool writes no file', async () => {
    const p = open(BLIND);
    expect(() => fab(p)).toThrow(/1 via does not go through the whole board.*F\.Cu–In1\.Cu at 10, 5/s);
    let written = 0;
    await expect(runTool(p, 'export_fab', { out: 'x.zip' }, { writeFile: async () => void written++ })).rejects.toThrow(/convert_vias/);
    expect(written).toBe(0);
    expect(drills(open(''))).toEqual(['X5.000Y-5.000']);
  });

  it('DRC reports each as an error that cannot be waived away', async () => {
    const p = open(ALL);
    expect(drc(p, 'viaNotThrough').map((v) => [v.severity, v.uids[0]])).toEqual([['error', 'v1'], ['error', 'v2'], ['error', 'v3'], ['error', 'v4']]);
    await expect(runTool(p, 'waive_violation', { id: 'viaNotThrough:v1', reason: 'fine' })).rejects.toThrow(/convert_vias/);
    p.doc.meta.drcWaivers = { 'viaNotThrough:v1': { reason: 'old', at: '' } };
    expect(drc(p, 'viaNotThrough')).toHaveLength(4);
  });

  it('opening the board warns about them', () => {
    expect(open(ALL).importWarnings?.join()).toMatch(/4 vias do not go through the whole board/);
    expect(open('').importWarnings ?? []).toEqual([]);
  });

  it('made through in one undo step; DRC then shows what the longer hole hits', async () => {
    const p = open(BLIND);
    expect(drc(p, 'short')).toEqual([]);
    expect(await runTool(p, 'convert_vias', {})).toMatchObject({ converted: 1 });
    expect(list(p)).toEqual([]);
    expect(drc(p, 'viaNotThrough')).toEqual([]);
    expect(drc(p, 'short').map((v) => [v.layer, [...v.uids].sort()])).toEqual([['B.Cu', ['t2', 'v1']]]);
    expect(drills(p)).toEqual(['X5.000Y-5.000', 'X10.000Y-5.000']);
    await runTool(p, 'undo', {});
    expect(list(p)).toHaveLength(1);
  });

  it('a filled pour gives way to the converted via in the same step', async () => {
    const p = open(BLIND.replace('(at 10 5)', '(at 10 12)'));
    await runTool(p, 'add_pour', { net: 'B', layers: 'B.Cu', x: 2, y: 8, width: 20, height: 8 });
    await runTool(p, 'convert_vias', { targets: ['v1'] });
    expect(drc(p, 'short')).toEqual([]);
    expect(drc(p, 'clearance')).toEqual([]);
    await runTool(p, 'undo', {});
    expect(list(p)).toHaveLength(1);
    await expect(runTool(p, 'convert_vias', { targets: ['ok'] })).rejects.toThrow(/go through/);
  });

  it('they go back to KiCad as they were', () => {
    const p = open(ALL);
    const text = kicadPcb(p.doc, p.engine, { project: 't', layers: p.layers.map((l) => l.name) }).files[0]!.text;
    expect(list(openProject([{ name: 't.kicad_pcb', text }])).map((v) => [v.from, v.to])).toEqual(list(p).map((v) => [v.from, v.to]));
  });
});
