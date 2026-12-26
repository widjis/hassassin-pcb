/**
 * K5 (docs/09-kicad-basics.md): the number of copper layers is chosen for a new project and changed later. The
 * layer list, the stackup, plated holes and the areas that apply to every layer follow in one undo step; a layer
 * with copper on it cannot be taken away.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeClipperLibRequestedFormat, loadNativeClipperLibInstanceAsync } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { collectCopper, copperNames, copperStackOf, defaultStackup, kicadPcb, runDrc, stackupOf, type Stackup } from '@hassassin/core';
import { buildFab } from '@hassassin/fab';
import { ensureGeometry, fixtureMcu, newProject, openProject, runTool, saveProject, type Project } from '@hassassin/tools';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));

const FOUR = ['F.Cu', 'In1.Cu', 'In2.Cu', 'B.Cu'];
const drc = (p: Project) => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.severity === 'error');
/** The saved project without its time of saving. */
const body = (p: Project) => ({ ...JSON.parse(saveProject(p)), savedAt: '' });
const steps = (p: Project) => (p.history as unknown as { undoStack: unknown[] }).undoStack.length;

/** A two-layer board: J1 (two plated holes) with nets A and GND, a keep-out on every layer and one on the top. */
async function small(copper = 2): Promise<Project> {
  const p = newProject('small', copper);
  await runTool(p, 'add_part', { kind: 'connector', pins: 2, x: 0, y: 0, package: 'header-1x02-p2.54' });
  await runTool(p, 'add_part', { kind: 'connector', pins: 2, x: 40, y: 0, package: 'header-1x02-p2.54' });
  await runTool(p, 'connect_pins', { from: 'J1.1', to: 'J2.1' });
  await runTool(p, 'connect_pins', { from: 'J1.2', to: 'J2.2' });
  await runTool(p, 'update_pcb', {});
  await runTool(p, 'set_board_outline', { x: 0, y: 0, width: 40, height: 20 });
  await runTool(p, 'move_part', { ref: 'J1', x: 8, y: 8 });
  await runTool(p, 'move_part', { ref: 'J2', x: 30, y: 8 });
  return p;
}
const padLayers = (p: Project) => [...new Set(collectCopper(p.doc, p.engine, p.copper).filter((s) => s.kind === 'pad').map((s) => s.layer))];

describe('K5: the number of copper layers', () => {
  it('a new project has the layers asked for, in stack order, with a stackup of the same layers', () => {
    expect(newProject('a').copper).toEqual(['F.Cu', 'B.Cu']);
    for (const n of [2, 4, 6, 8]) {
      const p = newProject('a', n);
      expect(p.copper).toEqual(copperNames(n));
      expect(copperStackOf(stackupOf(p.doc, p.copper))).toEqual(p.copper);
      expect(stackupOf(p.doc, p.copper).thickness).toBeCloseTo(1.6, 2);
      expect(openProject([{ name: 'a.hpcb', text: saveProject(p) }]).copper).toEqual(p.copper);
    }
    expect(() => newProject('a', 3)).toThrow(/2, 4, 6 or 8/);
    for (const t of [0.4, 0.8]) for (const l of defaultStackup(copperNames(8), t).layers) expect(l.thickness).toBeGreaterThan(0);
  });

  it('two to four in one undo step: layers, stackup and plated holes', async () => {
    const p = await small();
    await runTool(p, 'set_stackup', { thickness: 1.2 });
    const before = body(p);
    const n = steps(p);
    expect(await runTool(p, 'set_stackup', { copper_layers: 4 })).toMatchObject({ copperLayers: FOUR, added: ['In1.Cu', 'In2.Cu'] });
    expect(p.copper).toEqual(FOUR);
    expect((p.doc.meta.layers as { index: number }[]).map((l) => l.index)).toEqual(p.layers.map((_, i) => i));
    expect(copperStackOf(p.doc.meta.stackup as Stackup)).toEqual(FOUR);
    expect((p.doc.meta.stackup as Stackup).thickness).toBeCloseTo(1.2, 2);
    expect(padLayers(p).sort()).toEqual([...FOUR].sort());
    expect(steps(p)).toBe(n + 1);
    await runTool(p, 'undo', {});
    expect(p.copper).toEqual(['F.Cu', 'B.Cu']);
    expect(body(p)).toEqual(before);
    await runTool(p, 'redo', {});
    expect(p.copper).toEqual(FOUR);
  });

  it('four back to two takes the inner layers off the plated holes again', async () => {
    const p = await small();
    const pads = JSON.stringify([...p.doc.nodes.values()].filter((n) => n.type === 'pad').map((n) => n.rules));
    await runTool(p, 'set_stackup', { copper_layers: 4 });
    expect(await runTool(p, 'set_stackup', { copper_layers: 2 })).toMatchObject({ removed: ['In1.Cu', 'In2.Cu'] });
    expect(JSON.stringify([...p.doc.nodes.values()].filter((n) => n.type === 'pad').map((n) => n.rules))).toBe(pads);
  });

  it('refuses to take away a layer that holds copper, and says what is on it', async () => {
    const p = await small(6);
    const net = [...p.doc.nodes.values()].find((n) => n.type === 'net' && n.name !== '(no net)')!.name;
    await runTool(p, 'route', { from: 'J1.1', to: 'J2.1', layer: 'In3.Cu' });
    await runTool(p, 'set_rule', { target: `net#"${net}"`, rule: 'pourLayers', value: 'In4.Cu' });
    await runTool(p, 'refill_pours', {});
    const before = body(p);
    await expect(runTool(p, 'set_stackup', { copper_layers: 4 })).rejects.toThrow(/In3\.Cu: \d+ traces? \(.+\); In4\.Cu: .*pour/);
    expect(body(p)).toEqual(before);
    await runTool(p, 'set_stackup', { copper_layers: 8 });
    expect(p.copper).toHaveLength(8);
  });

  it('refuses for a blind via that ends on the layer; a through via that lists every layer is kept', () => {
    const board = (via: string) => `(kicad_pcb (version 20241229) (generator "test") (general (thickness 1.6))
      (layers (0 "F.Cu" signal) (4 "In1.Cu" signal) (6 "In2.Cu" signal) (2 "B.Cu" signal) (25 "Edge.Cuts" user))
      (net 0 "") (net 1 "A")
      (gr_rect (start 0 0) (end 30 20) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts") (uuid "e")) ${via})`;
    const open = (v: string) => openProject([{ name: 't.kicad_pcb', text: board(v) }]);
    const two = (p: Project) => runTool(p, 'set_stackup', { copper_layers: 2 });
    return Promise.all([
      expect(two(open('(via blind (at 5 5) (size 0.6) (drill 0.3) (layers "F.Cu" "In1.Cu") (net 1) (uuid "v"))'))).rejects.toThrow(/In1\.Cu: 1 via \(A\)/),
      (async () => {
        const p = open('(via (at 5 5) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1) (uuid "v"))');
p.history.apply('t', [{ op: 'setRule', uid: 'v', name: 'layers', decl: { name: 'layers', value: FOUR } }]);
        await two(p);
        expect(collectCopper(p.doc, p.engine, p.copper).filter((s) => s.kind === 'via').map((s) => s.layer).sort()).toEqual(['B.Cu', 'F.Cu']);
      })(),
    ]);
  });

  it('a keep-out on every layer stays on every layer; one on the top stays on the top', async () => {
    const p = await small();
    await runTool(p, 'add_keepout', { points: '14 2, 18 2, 18 6', layers: ['F.Cu', 'B.Cu'], name: 'all' });
    await runTool(p, 'add_keepout', { points: '14 2, 18 2, 18 6', layers: ['F.Cu'], name: 'top' });
    const of = (name: string) => p.engine.get([...p.doc.nodes.values()].find((n) => n.type === 'zone' && n.name === name)!.uid, 'layers')?.value;
    await runTool(p, 'set_stackup', { copper_layers: 4 });
    expect(of('all')).toEqual(FOUR);
    expect(of('top')).toEqual(['F.Cu']);
  });

  it('a net poured on every layer is poured on the new ones too, in the same undo step', async () => {
    const p = await small();
    const net = String([...p.doc.nodes.values()].find((n) => n.type === 'pad')!.props.net);
    await runTool(p, 'set_rule', { target: `net#"${net}"`, rule: 'pourLayers', value: '*' });
    await runTool(p, 'refill_pours', {});
    const poured = () => [...new Set(collectCopper(p.doc, p.engine, p.copper).filter((s) => s.kind === 'fill').map((s) => s.layer))].sort();
    const n = steps(p);
    await runTool(p, 'set_stackup', { copper_layers: 4 });
    expect(poured()).toEqual([...FOUR].sort());
    expect(steps(p)).toBe(n + 1);
    await runTool(p, 'set_stackup', { copper_layers: 2 });
    expect(poured()).toEqual(['B.Cu', 'F.Cu']);
  });

  it('set_stackup with a full list changes the layers of the board to match, or is refused', async () => {
    const p = await small();
    const st = defaultStackup(FOUR, 1);
    await runTool(p, 'set_stackup', { layers: st.layers });
    expect(p.copper).toEqual(FOUR);
    expect(copperStackOf(p.doc.meta.stackup as Stackup)).toEqual(p.copper);
    await expect(runTool(p, 'set_stackup', { layers: st.layers.filter((l) => l.name !== 'B.Cu') })).rejects.toThrow(/F\.Cu.*B\.Cu/);
    await expect(runTool(p, 'set_stackup', { copper_layers: 5 })).rejects.toThrow(/2, 4, 6 or 8/);
    expect(p.copper).toEqual(FOUR);
  });

  it('copper that is thicker than usual on the outside stays so', async () => {
    const p = await small();
    const st = defaultStackup(['F.Cu', 'B.Cu'], 1.6);
    await runTool(p, 'set_stackup', { layers: st.layers.map((l) => (l.kind === 'copper' ? { ...l, thickness: 0.07, material: '2 oz copper' } : l)) });
    await runTool(p, 'set_stackup', { copper_layers: 4 });
    const cu = (p.doc.meta.stackup as Stackup).layers.filter((l) => l.kind === 'copper');
    expect(cu.map((l) => l.thickness)).toEqual([0.07, 0.0175, 0.0175, 0.07]);
  });
});

const KICAD_CLI = ['/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli', '/usr/bin/kicad-cli', '/usr/local/bin/kicad-cli'].find((x) => existsSync(x));

describe('K5: a four-layer board', { timeout: 120_000 }, () => {
  it('is routed with GND and power planes inside, without DRC errors; Gerbers and KiCad agree', async () => {
    const p = await fixtureMcu(4);
    expect(p.copper).toEqual(FOUR);
    await runTool(p, 'set_rule', { target: 'net#"GND"', rule: 'pourLayers', value: 'In1.Cu' });
    await runTool(p, 'set_rule', { target: 'net#"VCC"', rule: 'pourLayers', value: 'In2.Cu' });
    // Routed first and poured after, as the autoroute tool says. With the planes filled beforehand the router
    // leaves one or two connections of this dense board open (noted in docs/09, K5).
    await runTool(p, 'autoroute', { layers: ['F.Cu', 'B.Cu'] });
    await runTool(p, 'refill_pours', {});
    expect(drc(p).map((v) => v.message)).toEqual([]);

    const fab = buildFab(p.doc, p.engine, p.layers.map((l) => l.name), 'mcu');
    const cu = fab.files.map((f) => ({ name: f.name, fn: /TF\.FileFunction,(Copper,[^*]+)\*/.exec(f.data)?.[1], polys: (f.data.match(/G36\*/g) ?? []).length })).filter((f) => f.fn);
    expect(cu.map((f) => f.fn)).toEqual(['Copper,L1,Top', 'Copper,L2,Inr', 'Copper,L3,Inr', 'Copper,L4,Bot']);
    expect(cu[1]!.polys).toBeGreaterThan(0);
    expect(cu[2]!.polys).toBeGreaterThan(0);

    if (!KICAD_CLI) return;
    const dir = mkdtempSync(join(tmpdir(), 'hk5-'));
    try {
      const r = kicadPcb(p.doc, p.engine, { project: 'mcu', layers: p.layers.map((l) => l.name) });
      for (const f of r.files) writeFileSync(join(dir, f.name), f.text);
      execFileSync(KICAD_CLI, ['pcb', 'drc', '--severity-error', '--format', 'json', '-o', join(dir, 'drc.json'), join(dir, r.board)], { stdio: 'ignore' });
      const d = JSON.parse(readFileSync(join(dir, 'drc.json'), 'utf8')) as { violations: { type: string; description: string }[]; unconnected_items: unknown[] };
      expect(d.violations.map((v) => `${v.type}: ${v.description}`)).toEqual([]);
      expect(d.unconnected_items).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
