/** Update from the library (docs/09, K16), and the bottom side as KiCad counts it. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { changePads, fpKey, fromFile, genericFootprint, kicadPcb, padGeom, toFile, verificationOps, type DocFile, type FootprintSpec, type Op, type Vec2 } from '@hassassin/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { kicadSystemLibrary } from '../src/nodeLib.ts';
import { ensureGeometry, Library, newProject, openProject, runTool, type Project } from '../src/index.ts';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));
const dir = mkdtempSync(join(tmpdir(), 'k16-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const el = (p: Project, ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
const kids = (p: Project, ref: string, type = 'pad') => el(p, ref).children.map((c) => p.doc.nodes.get(c)!).filter((n) => n.type === type);
const rule = (n: { rules: { name: string; value: unknown }[] }, name: string) => n.rules.find((r) => r.name === name)?.value;
const sizes = (p: Project, ref: string) => kids(p, ref).map((n) => (rule(n, 'size') as Vec2).x);
const places = (p: Project, ref: string) => kids(p, ref).map((n) => { const g = padGeom(p.doc, p.engine, n, p.copper)!; return [String(n.props.number), +g.center.x.toFixed(4), +g.center.y.toFixed(4)]; });
const sys = kicadSystemLibrary();
type Differ = { differ: { ref: string; changes: string[] }[]; notInLibrary?: string[] };
const BASE: FootprintSpec = { ...genericFootprint('chip-0805')!, name: 'land', source: 'project' };

async function board(): Promise<Project> {
  const p = newProject('k16');
  p.history.apply('fp', [{ op: 'setMeta', key: fpKey('land'), value: BASE }] as Op[]);
  for (let i = 0; i < 3; i++) await runTool(p, 'place_part', { part: 'resistor', x: 50 + i * 20, y: 50, footprint: 'land', value: '1k' }).catch(async () => runTool(p, 'add_part', { kind: 'resistor', x: 50 + i * 20, y: 50, footprint: 'land', value: '1k' }));
  await runTool(p, 'connect_pins', { from: 'R1.2', to: 'R2.1' });
  await runTool(p, 'assign_footprint', { ref: 'R1', footprint: 'land' });
  for (const r of ['R2', 'R3']) await runTool(p, 'assign_footprint', { ref: r, footprint: 'land' });
  for (const [i, r] of ['R1', 'R2', 'R3'].entries()) await runTool(p, 'move_part', { ref: r, x: 20 + i * 10, y: 20 });
  return p;
}
const wider = (p: Project) => p.history.apply('lib', [{ op: 'setMeta', key: fpKey('land'), value: changePads(p.doc.meta[fpKey('land')] as FootprintSpec, ['p0'], { w: 1.6 }) }] as Op[]);

describe('K16: update from the library', () => {
  it('a changed pad size reaches the chosen parts only; traces, nets and marks stay; one undo step', async () => {
    const p = await board();
    await runTool(p, 'route', { from: 'R1.2', to: 'R2.1' });
    expect(((await runTool(p, 'compare_library', {})) as Differ).differ).toEqual([]);
    const was = sizes(p, 'R1');
    wider(p);
    await runTool(p, 'lock', { targets: ['R2'] });
    const { differ } = (await runTool(p, 'compare_library', {})) as Differ;
    expect(differ.map((d) => d.ref)).toEqual(['R1', 'R2', 'R3']);
    expect(differ[0]!.changes).toEqual([expect.stringMatching(/^pad 1: size .* → 1\.6 × /)]);

    const traces = () => [...p.doc.nodes.values()].filter((n) => n.type === 'trace').map((n) => JSON.stringify(n));
    const [t, nets, uids, head] = [traces(), kids(p, 'R2').map((n) => n.props.net), kids(p, 'R2').map((n) => n.uid), structuredClone(el(p, 'R2'))];
    expect(t.length).toBeGreaterThan(0);
    expect(await runTool(p, 'update_from_library', { refs: ['R2'] })).toEqual({ updated: ['R2'] });
    expect([sizes(p, 'R1'), sizes(p, 'R2'), sizes(p, 'R3')]).toEqual([was, [1.6, was[1]], was]);
    expect(traces()).toEqual(t);
    expect([kids(p, 'R2').map((n) => n.props.net), kids(p, 'R2').map((n) => n.uid)]).toEqual([nets, uids]);
    expect([el(p, 'R2').rules, el(p, 'R2').props]).toEqual([head.rules, head.props]);
    expect(((await runTool(p, 'compare_library', {})) as Differ).differ.map((d) => d.ref)).toEqual(['R1', 'R3']);
    p.history.undo();
    expect(sizes(p, 'R2')).toEqual(was);
    expect(await runTool(p, 'update_from_library', { refs: ['R1'] })).toEqual({ updated: ['R1'] });
  });

  it('a moved reference and a model chosen by hand are neither differences nor lost', async () => {
    const p = await board();
    const ref = kids(p, 'R1', 'text').find((n) => rule(n, 'text') === 'R1')!;
    p.history.apply('x', [
      { op: 'setRule', uid: ref.uid, name: 'position', decl: { name: 'position', value: { x: 4, y: 4 } } },
      { op: 'setData', uid: el(p, 'R1').uid, key: 'models', value: [{ file: 'project:own.step' }] },
    ] as Op[]);
    expect(((await runTool(p, 'compare_library', {})) as Differ).differ).toEqual([]);
    p.history.apply('lib', [{ op: 'setMeta', key: fpKey('land'), value: { ...changePads(BASE, ['p0'], { w: 1.6 }), models: [{ file: '${KICAD9_3DMODEL_DIR}/a/b.step' }] } }] as Op[]);
    await runTool(p, 'update_from_library', { refs: ['R1'] });
    expect(sizes(p, 'R1')[0]).toBe(1.6);
    expect(rule(p.doc.nodes.get(ref.uid)!, 'position')).toEqual({ x: 4, y: 4 });
    expect(el(p, 'R1').data!.models).toEqual([{ file: 'project:own.step' }]);
  });

  it('a verified part whose pads change is proposed again', async () => {
    const p = await board();
    await runTool(p, 'set_part_info', { ref: 'R1', mpn: 'RC-1' });
    p.history.apply('ok', verificationOps(p.doc, 'RC-1', 'verified by Ana on 2026-12-01'));
    wider(p);
    expect(await runTool(p, 'update_from_library', { refs: ['R1'] })).toEqual({ updated: ['R1'], backToProposed: ['RC-1'] });
    expect(el(p, 'R1').props.Verification).toBe('proposed');
  });

  it.skipIf(!sys)('parts of a board made with KiCad match the installed library, top and bottom', async () => {
    const p = openProject([{ name: 's.kicad_pcb', text: readFileSync(new URL('../../../apps/web/public/samples/solar.kicad_pcb', import.meta.url), 'utf8') }]);
    const library = new Library([sys!]);
    const r = (await runTool(p, 'compare_library', {}, { library })) as Differ & { compared: number };
    expect(r.compared).toBe(54);
    // The holes have no library name: they are compared with the generic one.
    expect(r.differ.map((d) => d.ref).sort()).toEqual(['H1', 'H2', 'H3', 'H4']);
  });
});

describe('K16: parts on the bottom are counted as KiCad does', () => {
  it('a flip is the mirror image where it stands, and a rebuilt part stays in place', async () => {
    const p = await board();
    await runTool(p, 'move_part', { ref: 'R3', x: 40, y: 20, rotation: 30 });
    const before = places(p, 'R3');
    await runTool(p, 'flip_part', { refs: ['R3'] });
    const after = places(p, 'R3');
    expect(after).toEqual(before.map(([n, x, y]) => [n, +(80 - (x as number)).toFixed(4), y]));
    expect(rule(el(p, 'R3'), 'rotation')).toBe(150);
    wider(p);
    await runTool(p, 'update_from_library', { refs: ['R3'] });
    expect(places(p, 'R3')).toEqual(after);
    expect(sizes(p, 'R3')[0]).toBe(1.6);
  });

  it('a project with parts flipped by an older version is mended on opening, nothing moves', async () => {
    const p = await board();
    await runTool(p, 'move_part', { ref: 'R3', x: 40, y: 20, rotation: 30 });
    await runTool(p, 'flip_part', { refs: ['R3'] });
    const want = places(p, 'R3');
    // As it was stored before: mirrored left to right, the rotation half a turn off.
    const file = JSON.parse(JSON.stringify(toFile(p.doc))) as DocFile;
    const r3 = file.nodes.find((n) => n.uid === el(p, 'R3').uid)!;
    for (const n of file.nodes.filter((x) => x === r3 || x.parent === r3.uid)) for (const r of n.rules) {
      if (n !== r3 && ['position', 'start', 'end', 'mid', 'center'].includes(r.name)) r.value = { x: -(r.value as Vec2).x, y: -(r.value as Vec2).y };
      if (n !== r3 && r.name === 'points') r.value = (r.value as Vec2[]).map((q) => ({ x: -q.x, y: -q.y }));
      if (r.name === 'rotation') r.value = ((r.value as number) + 180) % 360;
    }
    const q = openProject([{ name: 'o.hpcb', text: JSON.stringify(file) }]);
    expect(rule(el(q, 'R3'), 'rotation')).toBe(150);
    expect(places(q, 'R3')).toEqual(want);
    expect(kids(q, 'R3').map((n) => rule(n, 'position'))).toEqual(kids(p, 'R3').map((n) => rule(n, 'position')));
    // Once is enough.
    expect(places(openProject([{ name: 'o.hpcb', text: JSON.stringify(toFile(fromFile(toFile(q.doc)))) }]), 'R3')).toEqual(want);
  });

  const CLI = ['/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli', '/usr/bin/kicad-cli'].find((f) => existsSync(f));
  it.skipIf(!CLI || !sys)('KiCad finds a part flipped here equal to its library', async () => {
    const library = new Library([sys!]);
    const p = newProject('kc');
    await runTool(p, 'add_part', { kind: 'resistor', x: 50, y: 50, value: '1k' });
    await runTool(p, 'assign_footprint', { ref: 'R1', footprint: 'Package_TO_SOT_SMD:SOT-23' }, { library });
    await runTool(p, 'move_part', { ref: 'R1', x: 40, y: 20, rotation: 30 });
    await runTool(p, 'flip_part', { refs: ['R1'] });
    const f = join(dir, 'b.kicad_pcb');
    writeFileSync(f, kicadPcb(p.doc, p.engine, { project: 'b', layers: p.layers.map((l) => l.name) }).files.find((x) => x.name.endsWith('_pcb'))!.text);
    execFileSync(CLI!, ['pcb', 'drc', '--format', 'json', '-o', join(dir, 'd.json'), f], { stdio: 'pipe' });
    const d = JSON.parse(readFileSync(join(dir, 'd.json'), 'utf8')) as { violations: { type: string; description: string }[] };
    expect(d.violations.filter((v) => /lib_footprint/.test(v.type)).map((v) => v.description)).toEqual([]);
    // The placement file says the same angle as KiCad's.
    execFileSync(CLI!, ['pcb', 'export', 'pos', '--format', 'csv', '--units', 'mm', '-o', join(dir, 'p.csv'), f], { stdio: 'pipe' });
    const row = readFileSync(join(dir, 'p.csv'), 'utf8').split('\n').find((l) => l.includes('R1'))!.replace(/"/g, '').split(',');
    expect(((Number(row[5]) % 360) + 360) % 360).toBe(rule(el(p, 'R1'), 'rotation'));
  }, 60_000);
});
