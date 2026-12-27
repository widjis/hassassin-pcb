/** 3D models and the STEP file of the board (docs/09, K13). */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { kicadModelPath, kicadPcb, modelsOf, partPlacement, type DocNode } from '@hassassin/core';
import { meshStep, type StepMesh } from '@hassassin/fab';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { boardStepFile, ensureGeometry, KicadSystemLibrary, Library, openProject, runTool, saveProject, storeModelOps, type Project, type ToolContext } from '../src/index.ts';
import { findKicadDirs, nodeLibFs } from '../src/nodeLib.ts';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));
const dir = mkdtempSync(join(tmpdir(), 'k13-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A wedge 4 × 2 × 1 mm off the origin, so that every turn and mirror shows. `unit` scales its numbers. */
const wedge = (unit = '(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))', k = 1) => {
  const P: number[][] = [[1, 0, 0], [5, 0, 0], [5, 2, 0], [1, 2, 0], [1, 0, 1], [1, 2, 1]];
  const F = [[0, 3, 2, 1], [0, 1, 4], [3, 5, 2], [0, 4, 5, 3], [1, 2, 5, 4]];
  const out = P.map((p, i) => `#${i + 1}=CARTESIAN_POINT('',(${p.map((x) => (x * k).toFixed(6)).join(',')}));`);
  let id = 20;
  const faces: number[] = [];
  for (const f of F) {
    const [a, b, c] = [P[f[0]!]!, P[f[1]!]!, P[f[2]!]!];
    const [u, v] = [b.map((x, i) => x - a[i]!), c.map((x, i) => x - a[i]!)];
    const z = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    out.push(`#${id}=POLY_LOOP('',(${f.map((i) => `#${i + 1}`).join(',')}));`, `#${id + 1}=FACE_OUTER_BOUND('',#${id},.T.);`, `#${id + 2}=DIRECTION('',(${z.map((x) => x.toFixed(6)).join(',')}));`, `#${id + 3}=DIRECTION('',(${u.map((x) => x.toFixed(6)).join(',')}));`,
      `#${id + 4}=AXIS2_PLACEMENT_3D('',#${f[0]! + 1},#${id + 2},#${id + 3});`, `#${id + 5}=PLANE('',#${id + 4});`, `#${id + 6}=FACE_SURFACE('',(#${id + 1}),#${id + 5},.T.);`);
    faces.push(id + 6);
    id += 7;
  }
  return `ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('it''s; a #1 /* name','',(''),(''),'','','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN'));\nENDSEC;\nDATA;\n${out.join('\n')}
#100=CLOSED_SHELL('',(${faces.map((f) => `#${f}`).join(',')})); #101=FACETED_BREP('',#100); /* a comment; with #1 */
#102=${unit}; #103=(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNIT_ASSIGNED_CONTEXT((#102))REPRESENTATION_CONTEXT('',''));
#104=SHAPE_REPRESENTATION('',(#101),#103);
#105=APPLICATION_CONTEXT('x'); #106=PRODUCT_CONTEXT('',#105,'mechanical'); #107=PRODUCT('it''s #1','','',(#106)); #108=PRODUCT_DEFINITION_FORMATION('','',#107);
#109=PRODUCT_DEFINITION_CONTEXT('',#105,'design'); #110=PRODUCT_DEFINITION('','',#108,#109); #111=PRODUCT_DEFINITION_SHAPE('','',#110); #112=SHAPE_DEFINITION_REPRESENTATION(#111,#104);
ENDSEC;\nEND-ISO-10303-21;\n`;
};
const part = (ref: string, x: number, y: number, rot: number, side: 'F' | 'B', model: string) => `(footprint "Lib:Part" (layer "${side}.Cu") (uuid "00000000-0000-0000-0000-0000000000${ref}") (at ${x} ${y} ${rot}) (property "Reference" "U${ref}" (at 0 0) (layer "${side}.SilkS"))
  (pad "1" thru_hole circle (at 0 0 ${rot}) (size 1.6 1.6) (drill 0.9) (layers "*.Cu" "*.Mask")) ${model})`;
const board = (parts: string) => `(kicad_pcb (version 20241229) (generator "t") (general (thickness 1.6)) (paper "A4")
  (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user) (7 "B.SilkS" user) (1 "F.Mask" user) (3 "B.Mask" user) (25 "Edge.Cuts" user)) (setup) (net 0 "") ${parts}
  (gr_rect (start 0 0) (end 40 30) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts"))
  (gr_circle (center 35 25) (end 38 25) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts")))`;
const open = (text: string, name = 'b.kicad_pcb') => openProject([{ name, text }]);
const volume = (m: StepMesh) => {
  let v = 0;
  for (const { positions: p } of m.parts) for (let i = 0; i < p.length; i += 9) v += p[i]! * (p[i + 4]! * p[i + 8]! - p[i + 5]! * p[i + 7]!) - p[i + 1]! * (p[i + 3]! * p[i + 8]! - p[i + 5]! * p[i + 6]!) + p[i + 2]! * (p[i + 3]! * p[i + 7]! - p[i + 4]! * p[i + 6]!);
  return v / 6;
};
const close = (a: readonly number[], b: readonly number[], d = 0.01) => a.forEach((x, i) => expect(Math.abs(x - b[i]!), `${a.map((v) => v.toFixed(3))} against ${b}`).toBeLessThan(d));
const el = (p: Project, ref: string) => [...p.doc.nodes.values()].find((n): n is DocNode => n.type === 'element' && n.name === ref)!;
const step = (p: Project, lib = new Library([]), boxes = true) => boardStepFile(p.doc, p.engine, ['F.Cu', 'B.Cu'], lib, { name: 'b', boxes, time: '2026-01-01T00:00:00' });
async function own(p: Project, refs: string[], more: object = {}) {
  const { file, ops } = await storeModelOps('my wedge.step', wedge());
  p.history.apply('model', [...ops, ...refs.map((r) => ({ op: 'setData' as const, uid: el(p, r).uid, key: 'models', value: [{ file, ...more }] }))]);
}

describe('STEP models (K13)', () => {
  it('reads a solid with its size, in mm and inches, whatever its texts hold', () => {
    const m = meshStep(wedge());
    expect(m.skipped).toBe(0);
    close(m.min, [1, 0, 0]);
    close(m.max, [5, 2, 1]);
    expect(volume(m)).toBeCloseTo(4, 3);
    const inch = meshStep(wedge("(CONVERSION_BASED_UNIT('INCH',#102)LENGTH_UNIT()NAMED_UNIT(*))", 1 / 25.4));
    close(inch.max, [5, 2, 1]);
    expect(() => meshStep('solid x')).toThrow(/not a STEP file/);
  });

  it('keeps the links of a KiCad board, there and back', () => {
    const link = '(model "${KICAD8_3DMODEL_DIR}/A.3dshapes/B.wrl" (offset (xyz 1 2 3)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 90)))';
    const p = open(board(part('1', 10, 10, 0, 'F', link) + part('2', 20, 10, 0, 'F', '')));
    expect(modelsOf(el(p, 'U1'))).toEqual({ guessed: false, models: [{ file: '${KICAD8_3DMODEL_DIR}/A.3dshapes/B.wrl', offset: [1, 2, 3], rotate: [0, 0, 90] }] });
    expect(kicadModelPath('${KICAD8_3DMODEL_DIR}/A.3dshapes/B.wrl')).toBe('A.3dshapes/B.step');
    expect(kicadModelPath('${KICAD8_3DMODEL_DIR}/../../etc/passwd')).toBeNull();
    const text = kicadPcb(p.doc, p.engine, { project: 'b', layers: ['F.Cu', 'B.Cu'] }).files[0]!.text;
    expect(text.match(/\(model /g)).toHaveLength(1);
    const again = open(text);
    expect(modelsOf(el(again, 'U1')).models).toEqual(modelsOf(el(p, 'U1')).models);
    expect(el(open(saveProject(p), 'b.hpcb'), 'U1').data?.models).toEqual(el(p, 'U1').data?.models);
  });

  it('writes the board and places parts on both sides', async () => {
    const p = open(board(part('1', 10, 10, 0, 'F', '') + part('2', 20, 20, 90, 'F', '') + part('3', 10, 20, 0, 'B', '')));
    await own(p, ['U1', 'U2', 'U3']);
    const r = await step(p);
    expect(r).toMatchObject({ withModel: ['U1', 'U2', 'U3'], asBox: [], warnings: [] });
    const m = meshStep(r.text);
    expect(m.skipped).toBe(0);
    expect(m.parts.map((x) => x.color)).toContainEqual([0.12, 0.42, 0.23]);
    close(m.min, [0, -30, -2.6]);
    close(m.max, [40, 0, 1]);
    // Board less the round cut-out (drawn as a polygon) and three drills, and three wedges.
    expect(Math.abs(volume(m) - ((1200 - Math.PI * 9 - 3 * Math.PI * 0.45 ** 2) * 1.6 + 12))).toBeLessThan(0.4);
    // The file itself is in there once, however many parts use it.
    expect(r.text.match(/FACETED_BREP/g)).toHaveLength(1);
    close(partPlacement(p.engine, el(p, 'U3'), 1.6)!, [1, 0, 0, 10, 0, -1, 0, -20, 0, 0, -1, -1.6], 1e-9);
  });

  it('shows a part without a model as a box, or leaves it out', async () => {
    const p = open(board(part('1', 10, 10, 0, 'F', '')));
    expect((await step(p)).asBox).toEqual(['U1']);
    const r = await step(p, undefined, false);
    expect(r.leftOut).toEqual(['U1']);
    close(meshStep(r.text).max, [40, 0, 0]);
    const none = open(board('').replace(/\(gr_rect.*\n/, ''));
    none.history.apply('x', [...none.doc.nodes.values()].filter((n) => n.type === 'circle').map((n) => ({ op: 'remove' as const, uid: n.uid })));
    await expect(step(none)).rejects.toThrow(/no closed outline/);
  });

  it('tools: choose a model, write the file, undo', async () => {
    const files = new Map<string, Uint8Array | string>();
    const ctx = { library: new Library([]), writeFile: async (n: string, d: Uint8Array | string) => void files.set(n, d) } as unknown as ToolContext;
    const p = open(board(part('1', 10, 10, 0, 'F', '')));
    await expect(runTool(p, 'set_part_model', { ref: 'U1', file: 'project:no.step' }, ctx)).rejects.toThrow(/No 3D model/);
    await own(p, []);
    expect(await runTool(p, 'set_part_model', { ref: 'U1', file: 'project:my_wedge.step', offset: [0, 0, 1] }, ctx)).toEqual({ ref: 'U1', models: [{ file: 'project:my_wedge.step', offset: [0, 0, 1] }] });
    expect(await runTool(p, 'export_step', { out: 'a.step' }, ctx)).toMatchObject({ with_model: 1, as_box: [] });
    close(meshStep(new TextDecoder().decode(files.get('a.step') as Uint8Array)).max, [40, 0, 2]);
    p.history.undo();
    expect(modelsOf(el(p, 'U1')).guessed).toBe(true);
    await expect(storeModelOps('x.wrl', '#VRML')).rejects.toThrow(/Only STEP/);
  });

  const cli = '/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli';
  const dirs = findKicadDirs();
  const models = dirs ? join(dirs.footprints, '..', '3dmodels') : '';
  it.skipIf(!existsSync(cli) || !existsSync(models))('stands where KiCad puts it, and a CAD kernel reads the file', async () => {
    const link = (more: string) => `(model "\${KICAD9_3DMODEL_DIR}/Connector_JST.3dshapes/JST_XH_S3B-XH-A_1x03_P2.50mm_Horizontal.step" ${more})`;
    const turned = '(offset (xyz 1 2 3)) (scale (xyz 1 1 1)) (rotate (xyz 20 35 50))';
    const plain = '(offset (xyz 0 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 0))';
    const text = board(part('1', 8, 8, 30, 'F', link(plain)) + part('2', 25, 10, 0, 'F', link(turned)) + part('3', 10, 22, -60, 'B', link(turned)));
    writeFileSync(join(dir, 'a.kicad_pcb'), text);
    const lib = new Library([new KicadSystemLibrary({ fs: nodeLibFs, symbolsDir: dirs!.symbols, footprintsDir: dirs!.footprints, modelsDir: models })]);
    const r = await step(open(text), lib);
    expect(r.withModel).toHaveLength(3);
    writeFileSync(join(dir, 'ours.step'), r.text);
    writeFileSync(join(dir, 'b.kicad_pcb'), board(part('1', 0, 0, 0, 'F', `(model "${join(dir, 'ours.step')}" ${plain})`)));
    const run = (...a: string[]) => execFileSync(cli, ['pcb', 'export', ...a], { stdio: 'pipe' });
    run('step', '--user-origin', '0x0mm', '-f', '-o', join(dir, 'kicad.step'), join(dir, 'a.kicad_pcb'));
    run('stl', '--user-origin', '0x0mm', '--no-board-body', '-f', '-o', join(dir, 'ours.stl'), join(dir, 'b.kicad_pcb'));
    const [us, them] = [meshStep(r.text), meshStep(readFileSync(join(dir, 'kicad.step'), 'utf8'))];
    // Across the board both agree; KiCad counts z from the underside of a board without its copper.
    close([...us.min.slice(0, 2), ...us.max.slice(0, 2)], [...them.min.slice(0, 2), ...them.max.slice(0, 2)], 0.03);
    expect(Math.abs(us.max[2] - us.min[2] - (them.max[2] - them.min[2]))).toBeLessThan(0.15);
    // Our file through OpenCascade, in KiCad: the same outer size as we read ourselves.
    const b = readFileSync(join(dir, 'ours.stl'));
    const [lo, hi] = [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]];
    const pts = b.subarray(0, 5).toString() === 'solid' && b.length !== 84 + 50 * b.readUInt32LE(80)
      ? [...b.toString().matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map((m) => m.slice(1, 4).map(Number))
      : Array.from({ length: b.readUInt32LE(80) * 3 }, (_, i) => [0, 1, 2].map((k) => b.readFloatLE(84 + 50 * Math.floor(i / 3) + 12 + 12 * (i % 3) + 4 * k)));
    for (const v of pts) v.forEach((x, k) => ((lo[k] = Math.min(lo[k]!, x)), (hi[k] = Math.max(hi[k]!, x))));
    expect(pts.length).toBeGreaterThan(100);
    close(hi.map((x, k) => x - lo[k]!), us.max.map((x, k) => x - us.min[k]!), 0.03);
  }, 60_000);
});
