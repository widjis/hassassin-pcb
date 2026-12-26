/**
 * K6 (docs/09-kicad-basics.md): cut-outs inside the board. Pours, the autorouter, the interactive router, the
 * autoplacer and DRC keep away from them; they are in the outline Gerber and the KiCad export; a new outline
 * keeps them; one that is not wholly inside the board, or meets another, is a DRC error.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NativeClipperLibRequestedFormat, loadNativeClipperLibInstanceAsync } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { boardOutline, collectCopper, inArea, kicadPcb, pointFree, routeWorld, runDrc, segSegDist, type Vec2, type ViolationKind } from '@hassassin/core';
import { buildFab } from '@hassassin/fab';
import { ensureGeometry, newProject, openProject, runTool, type Project } from '@hassassin/tools';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));

/** A 60 × 40 board at (0, 0) with J1 left and J2 right, two nets between them. */
async function board(): Promise<Project> {
  const p = newProject('cut');
  await runTool(p, 'add_part', { kind: 'connector', pins: 2, x: 0, y: 0, package: 'header-1x02-p2.54' });
  await runTool(p, 'add_part', { kind: 'connector', pins: 2, x: 40, y: 0, package: 'header-1x02-p2.54' });
  for (const [net, k] of [['SIG', 1], ['GND', 2]] as const) for (const j of ['J1', 'J2']) await runTool(p, 'add_label', { pin: `${j}.${k}`, name: net, global: true });
  await runTool(p, 'update_pcb', {});
  await runTool(p, 'set_board_outline', { x: 0, y: 0, width: 60, height: 40 });
  await runTool(p, 'move_part', { ref: 'J1', x: 8, y: 20 });
  await runTool(p, 'move_part', { ref: 'J2', x: 52, y: 20 });
  return p;
}
const SLOT = { x: 25, y: 8, width: 8, height: 24 };
const loops = (p: Project) => boardOutline(p.doc, p.engine).loops;
const drc = (p: Project, kind?: ViolationKind) => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => (kind ? v.kind === kind : v.severity === 'error'));
const add = (p: Project, a: Record<string, unknown>) => runTool(p, 'add_cutout', a) as Promise<{ uid: string; violations: string[] }>;
/** Least distance from copper to the cut-out loops. */
const gap = (p: Project) => {
  let d = Infinity;
  for (const l of loops(p).slice(1))
    for (const s of collectCopper(p.doc, p.engine, p.copper)) for (const [a, b, r] of s.edges) for (let i = 0; i < l.length; i++) d = Math.min(d, segSegDist(a, b, l[i]!, l[(i + 1) % l.length]!) - r);
  return d;
};

describe('K6: cut-outs in the board', () => {
  it('a rectangle, a circle and a polygon become loops inside the outline, each one undo step', async () => {
    const p = await board();
    await add(p, { ...SLOT, corner_radius: 1 });
    await add(p, { x: 15, y: 8, diameter: 5 });
    await add(p, { points: '40 5, 46 5, 43 10' });
    const [outer, ...cuts] = loops(p);
    expect(outer).toHaveLength(4);
    expect(cuts).toHaveLength(3);
    expect(drc(p, 'cutout')).toEqual([]);
    expect(await runTool(p, 'get_board_outline', {})).toMatchObject({ width: 60, height: 40, cutouts: [{ x: 25, y: 8, width: 8, height: 24 }, { x: 12.5, y: 5.5, width: 5, height: 5 }, { x: 40, y: 5, width: 6, height: 5 }] });
    await runTool(p, 'undo', {});
    expect(loops(p)).toHaveLength(3);
    await expect(add(p, { x: 1, y: 1 })).rejects.toThrow(/diameter/);
    await expect(add(p, { x: 1, y: 1, diameter: 0 })).rejects.toThrow(/0\.2/);
  });

  it('a new outline keeps the cut-outs, also one that is larger than the new board', async () => {
    const p = await board();
    await add(p, SLOT);
    expect(await runTool(p, 'set_board_outline', { x: 0, y: 0, width: 70, height: 45 })).toMatchObject({ cutoutsKept: 1, violations: [] });
    expect(loops(p).map((l) => l.length)).toEqual([4, 4]);
    expect(drc(p, 'cutout')).toEqual([]);
    await runTool(p, 'set_board_outline', { x: 0, y: 0, width: 12, height: 12 });
    expect(Math.max(...loops(p)[0]!.map((q) => q.x))).toBe(12);
    expect(drc(p, 'cutout').map((v) => v.message)).toEqual([expect.stringMatching(/outside the board/)]);
  });

  it('a cut-out outside the board, across its edge or across another one is an error', async () => {
    const at = async (...cuts: Record<string, unknown>[]) => {
      const p = await board();
      let last: { violations: string[] } = { violations: [] };
      for (const c of cuts) last = await add(p, c);
      expect(last.violations).toEqual(drc(p, 'cutout').map((v) => v.message));
      return drc(p, 'cutout').map((v) => `${v.severity} ${v.message}`);
    };
    expect(await at({ x: 70, y: 5, diameter: 4 })).toEqual([expect.stringMatching(/^error .*outside the board/)]);
    expect(await at({ x: 55, y: 2, width: 10, height: 5 })).toEqual([expect.stringMatching(/^error .*crosses the board edge/)]);
    expect(await at({ x: 20, y: 5, width: 6, height: 6 }, { x: 24, y: 8, width: 6, height: 6 })).toEqual([expect.stringMatching(/^error .*crosses another cut-out/)]);
    expect(await at({ x: 20, y: 5, width: 10, height: 10 }, { x: 25, y: 10, diameter: 2 })).toEqual([expect.stringMatching(/^error .*inside another cut-out/)]);
    expect(await at({ x: 20, y: 5, width: 5, height: 5 }, { x: 28, y: 5, width: 5, height: 5 })).toEqual([]);
  });

  it('pours leave the cut-out and its clearance free, and fill it again when it goes', async () => {
    const p = await board();
    await runTool(p, 'set_rule', { target: 'net#"GND"', rule: 'pourLayers', value: 'F.Cu B.Cu' });
    await runTool(p, 'refill_pours', {});
    const covered = (q: Vec2) => collectCopper(p.doc, p.engine, p.copper).some((s) => s.kind === 'fill' && inArea(q, s.areas[0]!));
    expect(covered({ x: 29, y: 20 })).toBe(true);
    const { uid } = await add(p, SLOT);
    expect(covered({ x: 29, y: 20 })).toBe(false);
    expect(gap(p)).toBeGreaterThanOrEqual(0.3 - 1e-3);
    expect(drc(p, 'outsideBoard')).toEqual([]);
    await runTool(p, 'delete', { target: uid });
    expect(covered({ x: 29, y: 20 })).toBe(true);
  });

  it('DRC reports copper in a cut-out, and a pour that still covers one', async () => {
    const p = await board();
    await runTool(p, 'route', { from: 'J1.1', to: 'J2.1', layer: 'F.Cu', points: [{ x: 29, y: 20 }] }).catch(() => undefined);
    const net = [...p.doc.nodes.values()].find((n) => n.type === 'net' && n.name === 'SIG')!;
    p.history.apply('t', [{ op: 'add', parent: net.uid, index: 0, tree: { nodes: [{ uid: 'inside', type: 'via', name: '', props: {}, rules: [{ name: 'position', value: { x: 40, y: 10 } }, { name: 'layers', value: ['F.Cu', 'B.Cu'] }], parent: net.uid, children: [] }] } }]);
    expect(drc(p, 'outsideBoard')).toEqual([]);
    await add(p, { x: 40, y: 10, diameter: 8 });
    expect(drc(p, 'outsideBoard').flatMap((v) => v.uids)).toContain('inside');
    expect(drc(p, 'outsideBoard')[0]!.message).toMatch(/in a cut-out/);
    // A pour filled before the cut-out was there.
    const q = await board();
    await runTool(q, 'set_rule', { target: 'net#"GND"', rule: 'pourLayers', value: 'B.Cu' });
    await runTool(q, 'refill_pours', {});
    const fill = [...q.doc.nodes.values()].find((n) => n.type === 'fill')!;
    const old = structuredClone(fill.data!.fills);
    await add(q, SLOT);
    q.history.apply('t', [{ op: 'setData', uid: fill.uid, key: 'fills', value: old }]);
    expect(drc(q, 'outsideBoard').map((v) => v.message)).toEqual([expect.stringMatching(/covers a cut-out/)]);
  });

  it('the autorouter goes round it, the interactive router has no way in, the autoplacer puts nothing on it', async () => {
    const p = await board();
    await add(p, SLOT);
    const r = (await runTool(p, 'autoroute', {})) as { failed: unknown[] };
    expect(r.failed).toEqual([]);
    expect(gap(p)).toBeGreaterThanOrEqual(0.3 - 1e-6);
    expect(drc(p)).toEqual([]);
    expect(pointFree(routeWorld(p.doc, p.engine, p.copper, 'SIG'), 'F.Cu', { x: 29, y: 20 })).toBe(false);

    const q = newProject('place');
    for (let i = 0; i < 6; i++) await runTool(q, 'add_part', { kind: 'resistor', x: i * 10, y: 0, package: 'chip-1206' });
    await runTool(q, 'update_pcb', {});
    await runTool(q, 'set_board_outline', { x: 0, y: 0, width: 20, height: 20 });
    await add(q, { x: 6, y: 6, width: 8, height: 8 });
    await runTool(q, 'auto_place', { all: true });
    const pads = collectCopper(q.doc, q.engine, q.copper).filter((s) => s.kind === 'pad');
    expect(pads.length).toBeGreaterThanOrEqual(12);
    expect(gap(q)).toBeGreaterThan(0.3);
    expect(drc(q, 'outsideBoard')).toEqual([]);
    expect(drc(q, 'partOutsideBoard')).toEqual([]);
  });

  it('is in the outline Gerber', async () => {
    const p = await board();
    const profile = () => buildFab(p.doc, p.engine, p.layers.map((l) => l.name), 't').files.find((f) => f.data.includes('Profile,NP'))!.data;
    const strokes = (s: string) => (s.match(/D02\*/g) ?? []).length;
    const before = strokes(profile());
    await add(p, SLOT);
    await add(p, { x: 15, y: 8, diameter: 5 });
    expect(strokes(profile())).toBe(before + 2);
  });
});

const KICAD_CLI = ['/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli', '/usr/bin/kicad-cli', '/usr/local/bin/kicad-cli'].find((x) => existsSync(x));
describe.runIf(!!KICAD_CLI)('K6 against KiCad (kicad-cli)', { timeout: 60_000 }, () => {
  const kicad = (p: Project) => {
    const dir = mkdtempSync(join(tmpdir(), 'hk6-'));
    try {
      const r = kicadPcb(p.doc, p.engine, { project: 'cut', layers: p.layers.map((l) => l.name) });
      for (const f of r.files) writeFileSync(join(dir, f.name), f.text);
      execFileSync(KICAD_CLI!, ['pcb', 'drc', '--severity-error', '--format', 'json', '-o', join(dir, 'drc.json'), join(dir, r.board)], { stdio: 'ignore' });
      const d = JSON.parse(readFileSync(join(dir, 'drc.json'), 'utf8')) as { violations: { type: string }[]; unconnected_items: unknown[] };
      return { errors: d.violations.map((v) => v.type), open: d.unconnected_items.length, board: readFileSync(join(dir, r.board), 'utf8') };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  it('a routed and poured board with cut-outs has no errors there either, and comes back with them', async () => {
    const p = await board();
    await runTool(p, 'set_rule', { target: 'net#"GND"', rule: 'pourLayers', value: 'B.Cu' });
    await add(p, { ...SLOT, corner_radius: 1 });
    await add(p, { x: 15, y: 8, diameter: 5 });
    await runTool(p, 'autoroute', {});
    await runTool(p, 'refill_pours', {});
    const k = kicad(p);
    expect(k).toMatchObject({ errors: [], open: 0 });
    expect(loops(openProject([{ name: 'cut.kicad_pcb', text: k.board }]))).toHaveLength(3);
  });
});
