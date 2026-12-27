/** 3D models made from datasheet sizes (create_part_model), for parts no library has a model of. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { generateFootprint, genericFootprint, kicadPcb, type FootprintSpec } from '@hassassin/core';
import { meshStep, partModelStep, type PartModelSpec, type StepMesh } from '@hassassin/fab';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureGeometry, Library, newProject, readModel, runTool, type Project } from '../src/index.ts';
import { kicadSystemLibrary } from '../src/nodeLib.ts';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));
const dir = mkdtempSync(join(tmpdir(), 'pm-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Enclosed by the triangles; negative when faces look inwards. */
const volume = (m: StepMesh) => {
  let v = 0;
  for (const { positions: p } of m.parts) for (let i = 0; i < p.length; i += 9) v += p[i]! * (p[i + 4]! * p[i + 8]! - p[i + 5]! * p[i + 7]!) - p[i + 1]! * (p[i + 3]! * p[i + 8]! - p[i + 5]! * p[i + 6]!) + p[i + 2]! * (p[i + 3]! * p[i + 7]! - p[i + 4]! * p[i + 6]!);
  return v / 6;
};
const none: FootprintSpec = { name: 'n', pads: [], graphics: [], source: 'project' };
const make = (s: Partial<PartModelSpec>, fp: FootprintSpec) => {
  const r = partModelStep({ name: 'X', source: 'test p. 1', ...s }, fp);
  const mesh = meshStep(r.text);
  expect(mesh.skipped).toBe(0);
  return { ...r, mesh };
};
const soic = () => generateFootprint({ family: 'two-row', name: 'so8', pins: 8, pitch: 1.27, leads: { span: 6, length: 0.7, width: 0.41 }, body: { w: 3.9, h: 4.9 } });
const SOIC: Partial<PartModelSpec> = { body: { w: 3.9, d: 4.9, h: 1.75, standoff: 0.15 }, leads: { kind: 'gullwing', span: 6, length: 0.7, width: 0.41, thickness: 0.2 } };

describe('solids are closed, look outwards and have the size asked for', () => {
  it('box, cylinders along every axis and a prism', () => {
    const v = (solids: PartModelSpec['solids']) => make({ solids }, none);
    const box = v([{ shape: 'box', x: 1, y: 2, z: 0.5, w: 2, d: 3, h: 4 }]);
    expect(volume(box.mesh)).toBeCloseTo(24, 4);
    // y runs down in the footprint and up in the model.
    expect([box.mesh.min, box.mesh.max].flat().map((x) => +x.toFixed(4))).toEqual([0, -3.5, 0.5, 2, -0.5, 4.5]);
    for (const axis of ['x', 'y', 'z'] as const) {
      const c = v([{ shape: 'cylinder', axis, x: 3, y: 1, z: 1, diameter: 2, h: 6 }]);
      expect(volume(c.mesh) / (Math.PI * 6)).toBeGreaterThan(0.97);
      expect(volume(c.mesh) / (Math.PI * 6)).toBeLessThanOrEqual(1.0001);
      expect(c.size).toEqual(axis === 'x' ? [6, 2, 2] : axis === 'y' ? [2, 6, 2] : [2, 2, 6]);
      expect(c.mesh.min[2]).toBeCloseTo(1, 3);
    }
    expect(volume(v([{ shape: 'prism', points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }], h: 2 }]).mesh)).toBeCloseTo(12, 4);
  });

  it('every kind of lead: count, size over all, material', () => {
    const so = make(SOIC, soic());
    expect([so.leads, so.problems, so.assumed]).toEqual([8, [], []]);
    expect(so.size).toEqual([6, 4.9, 1.76]);
    // The body alone, and leads on top of it.
    expect(volume(so.mesh)).toBeGreaterThan(3.9 * 4.9 * 1.6);
    const qfn = make({ body: { w: 4, d: 4, h: 0.9, standoff: 0.05 }, leads: { kind: 'nolead', length: 0.4, width: 0.25 } }, generateFootprint({ family: 'four-side', name: 'q', pins: 24, pitch: 0.5, leads: { span: 4, length: 0.4, width: 0.25, type: 'nolead' }, body: { w: 4, h: 4 }, ep: { w: 2.6, h: 2.6 } }));
    expect([qfn.leads, qfn.problems, qfn.size]).toEqual([24, [], [4, 4, 0.91]]);
    expect(qfn.assumed).toEqual(["exposed pad 2.6 × 2.6 mm, as the footprint's"]);
    expect(volume(qfn.mesh)).toBeCloseTo(4 * 4 * 0.85 + 0.05 * (24 * 0.4 * 0.25 + 2.6 * 2.6), 1);
    const chip = make({ body: { w: 2, d: 1.25, h: 0.8 }, leads: { kind: 'chip', length: 0.4 } }, genericFootprint('chip-0805')!);
    expect([chip.leads, chip.problems, chip.size]).toEqual([2, [], [2, 1.25, 0.8]]);
    const bga = make({ body: { w: 5, d: 5, h: 1, standoff: 0.3 }, leads: { kind: 'ball', width: 0.4 } }, generateFootprint({ family: 'grid', name: 'b', rows: 4, cols: 4, pitch: 0.8, ball: 0.35 }));
    expect([bga.leads, bga.problems, bga.size]).toEqual([16, [], [5, 5, 1.01]]);
    const dip = make({ body: { w: 6.35, d: 9.8, h: 4.5, standoff: 0.5 }, leads: { kind: 'pin', width: 0.5, thickness: 0.25, below: 3.2 } }, generateFootprint({ family: 'two-row', name: 'd', pins: 8, pitch: 2.54, rowSpacing: 7.62, drill: 0.8, padDiameter: 1.6, body: { w: 6.35, h: 9.8 } }));
    expect([dip.leads, dip.problems]).toEqual([8, []]);
    expect(dip.mesh.min[2]).toBeCloseTo(-3.2, 3);
    expect(dip.size[0]).toBeCloseTo(7.87, 3);
  });

  it('says when a size does not go with the footprint, what is missing, and what it assumed', () => {
    expect(make({ ...SOIC, leads: { ...SOIC.leads!, span: 10.3 } }, soic()).problems[0]).toMatch(/pad 1: the foot runs from 4\.45 to 5\.15 mm/);
    expect(make({ body: { w: 3.9, d: 4.9, h: 1.75 }, leads: { kind: 'gullwing', span: 6, length: 0.7, width: 0.41 } }, soic()).assumed).toEqual(['body.standoff 0.1 mm', 'leads.thickness 0.15 mm']);
    expect(() => make({ body: { w: 3.9, d: 4.9, h: 1.75 }, leads: { kind: 'gullwing', length: 0.7, width: 0.41 } }, soic())).toThrow(/span.*package drawing/);
    expect(() => make({ ...SOIC, source: ' ' }, soic())).toThrow(/The source is needed/);
    expect(() => make({ body: { w: 1, d: 1, h: Number.NaN } }, none)).toThrow(/body\.h/);
  });
});

describe('the tool', () => {
  const part = async (): Promise<Project> => {
    const p = newProject('m');
    await runTool(p, 'set_board_outline', { width: 40, height: 30 });
    await runTool(p, 'create_footprint', { family: 'two-row', name: 'so8', pins: 8, pitch: 1.27, leads: { span: 6, length: 0.7, width: 0.41 }, body: { w: 3.9, h: 4.9 } });
    await runTool(p, 'add_part', { kind: 'resistor', x: 50, y: 50, value: 'IC9' });
    await runTool(p, 'assign_footprint', { ref: 'R1', footprint: 'so8' });
    await runTool(p, 'move_part', { ref: 'R1', x: 120, y: 115 });
    return p;
  };
  const args = { ref: 'R1', source: 'IC9 datasheet p. 12', name: 'IC9', ...SOIC };

  it('keeps the model and its sizes in the project, shows it on the part, in one undo step', async () => {
    const p = await part();
    const r = (await runTool(p, 'create_part_model', args)) as { file: string; size: number[]; leads: number };
    expect([r.file, r.size, r.leads]).toEqual(['project:IC9.step', [6, 4.9, 1.76], 8]);
    const text = (await readModel(p.doc, new Library(), 'project:IC9.step'))!;
    expect(text).toContain('made from the sizes in IC9 datasheet p. 12');
    expect((p.doc.meta['modelSpec:IC9.step'] as PartModelSpec).leads!.span).toBe(6);
    await expect(runTool(p, 'create_part_model', args)).rejects.toThrow(/has a 3D model already/);
    await runTool(p, 'create_part_model', { ...args, replace: true });
    p.history.undo();
    p.history.undo();
    expect(Object.keys(p.doc.meta).filter((k) => /^model/.test(k))).toEqual([]);
  });

  const sys = kicadSystemLibrary();
  it.skipIf(!sys)('is refused when KiCad has the model; ours of a SOIC-8 is as large as KiCad\'s', async () => {
    const p = await part();
    const library = new Library([sys!]);
    await runTool(p, 'assign_footprint', { ref: 'R1', footprint: 'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm' }, { library });
    await expect(runTool(p, 'create_part_model', args, { library })).rejects.toThrow(/SOIC-8_3\.9x4\.9mm_P1\.27mm\.step/);
    const theirs = meshStep((await library.getModel('Package_SO.3dshapes/SOIC-8_3.9x4.9mm_P1.27mm.step'))!);
    const ours = make(SOIC, soic()).mesh;
    for (const i of [0, 1, 2]) expect(Math.abs(ours.max[i]! - theirs.max[i]!) + Math.abs(ours.min[i]! - theirs.min[i]!)).toBeLessThan(0.35);
  });

  const CLI = ['/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli', '/usr/bin/kicad-cli'].find((f) => existsSync(f));
  it.skipIf(!CLI)('KiCad reads the model and puts it into its own STEP file', async () => {
    const p = await part();
    await runTool(p, 'create_part_model', { ...args, solids: [{ shape: 'cylinder', axis: 'y', z: 2, diameter: 1, h: 3, colour: 'red' }] });
    const model = join(dir, 'IC9.step');
    writeFileSync(model, (await readModel(p.doc, new Library(), 'project:IC9.step'))!);
    const f = join(dir, 'b.kicad_pcb');
    const text = kicadPcb(p.doc, p.engine, { project: 'b', layers: p.layers.map((l) => l.name) }).files.find((x) => x.name.endsWith('_pcb'))!.text;
    writeFileSync(f, text.replace(/\n  \)\n/, `\n    (model "${model}" (offset (xyz 0 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 0)))\n  )\n`));
    expect(readFileSync(f, 'utf8')).toContain(model);
    const out = join(dir, 'k.step');
    const log = execFileSync(CLI!, ['pcb', 'export', 'step', '--force', '-o', out, f], { stdio: 'pipe' }).toString();
    expect(log).not.toMatch(/could not|cannot|error/i);
    // KiCad's kernel read the solids: over all they are as high as ours (board 1.6 mm below).
    const m = meshStep(readFileSync(out, 'utf8'));
    expect(m.max[2] - m.min[2]).toBeGreaterThan(3);
    expect(m.parts.some((x) => x.color[0] > 0.5 && x.color[1] < 0.3)).toBe(true);
  }, 60_000);
});
