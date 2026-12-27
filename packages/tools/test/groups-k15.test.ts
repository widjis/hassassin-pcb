/** Groups and arrays (docs/09, K15). */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { alignPartsMoves, freeToMove, groupMembers, importReport, kicadPcb, topGroup, withGroups, type DocNode, type Vec2 } from '@hassassin/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ensureGeometry, openProject, runTool, saveProject, type Project } from '../src/index.ts';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));
const dir = mkdtempSync(join(tmpdir(), 'k15-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const U = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const part = (ref: string, x: number, y: number, id: number, net = 'A') => `(footprint "L:H" (layer "F.Cu") (uuid "${U(id)}") (at ${x} ${y}) (property "Reference" "${ref}" (at 0 0 0) (layer "F.SilkS") (uuid "${U(id + 1)}") (effects (font (size 1 1) (thickness 0.15))))
  (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu") (net ${net === 'A' ? 1 : 2} "${net}") (uuid "${U(id + 2)}")))`;
const BOARD = (extra = '') => `(kicad_pcb (version 20241229) (generator "test") (general (thickness 1.6)) (paper "A4")
 (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user) (25 "Edge.Cuts" user) (35 "F.Fab" user)) (setup (pad_to_mask_clearance 0)) (net 0 "") (net 1 "A") (net 2 "B")
 (gr_rect (start 100 100) (end 180 160) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts") (uuid "${U(99)}"))
 ${part('R1', 110, 110, 100)} ${part('R2', 116, 110, 110)} ${part('R3', 140, 130, 120, 'B')}
 (segment (start 110 110) (end 116 110) (width 0.25) (layer "F.Cu") (net 1) (uuid "${U(200)}"))
 (via (at 113 114) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1) (uuid "${U(201)}"))
 (gr_text "BLOCK" (at 113 106 0) (layer "F.SilkS") (uuid "${U(202)}") (effects (font (size 1 1) (thickness 0.15))))
 ${extra})`;
const GROUPS = `(group "inner" (uuid "${U(300)}") (members "${U(100)}" "${U(110)}" "${U(200)}")) (group "outer" (uuid "${U(301)}") (members "${U(300)}" "${U(202)}"))`;
const open = (text = BOARD()) => openProject([{ name: 't.kicad_pcb', text }]);
const pos = (p: Project, uid: string, rule = 'position') => p.engine.get(uid, rule)!.value as Vec2;
const part$ = (p: Project, ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
const groups = (p: Project): DocNode[] => [...p.doc.nodes.values()].filter((n) => n.type === 'group');
const asText = (p: Project) => kicadPcb(p.doc, p.engine, { project: 't', layers: p.layers.map((l) => l.name) }).files.find((f) => f.name.endsWith('_pcb'))!.text;
/** Every place in a block relative to its first part. */
const shape = (p: Project) => {
  const o = pos(p, U(100));
  return [pos(p, U(110)), pos(p, U(200), 'start'), pos(p, U(200), 'end'), pos(p, U(201)), pos(p, U(202))].map((q) => [+(q.x - o.x).toFixed(5), +(q.y - o.y).toFixed(5)]);
};
const BLOCK = ['R1', 'R2', U(200), U(201), U(202)];

describe('K15: groups', () => {
  it('a grouped block keeps its shape on moving, asked for by any of its items', async () => {
    const p = open();
    const before = shape(p);
    const g = (await runTool(p, 'group', { targets: BLOCK, name: 'block' })) as { items: number };
    expect(g.items).toBe(5);
    await runTool(p, 'move_items', { targets: ['R2'], dx: 12.34, dy: -3 });
    expect(pos(p, U(100))).toEqual({ x: 122.34, y: 107 });
    expect(shape(p)).toEqual(before);
    p.history.undo();
    expect(pos(p, U(100))).toEqual({ x: 110, y: 110 });
    await runTool(p, 'move_items', { targets: ['block'], rotation: 90 });
    // Counter-clockwise on screen: what lay to the right lies above.
    expect(shape(p)[0]).toEqual([0, -6]);
    expect(shape(p)[3]).toEqual([4, -3]);
  });

  it('a locked item holds its whole group; align and the autoplacer leave groups alone', async () => {
    const p = open();
    await runTool(p, 'group', { targets: ['R1', 'R2'] });
    await runTool(p, 'lock', { targets: ['R2'] });
    expect(freeToMove(p.doc, withGroups(p.doc, [U(100), U(120)]))).toEqual([U(120)]);
    await expect(runTool(p, 'move_items', { targets: ['R1'], dx: 1 })).rejects.toThrow(/R2/);
    expect(alignPartsMoves(p.doc, p.engine, p.copper, [U(100), U(110), U(120)], 'top')).toEqual([]);
    await runTool(p, 'lock', { targets: ['R2'], locked: false });
    await runTool(p, 'auto_place', { all: true });
    expect([pos(p, U(100)), pos(p, U(110))]).toEqual([{ x: 110, y: 110 }, { x: 116, y: 110 }]);
  });

  it('groups lie in groups, come apart one level at a time, and go with their last item', async () => {
    const p = open(BOARD(GROUPS));
    expect(topGroup(p.doc, U(100))!.name).toBe('outer');
    expect(groupMembers(p.doc, U(301)).sort()).toEqual([U(100), U(110), U(200), U(202)].sort());
    await runTool(p, 'ungroup', { targets: ['R1'] });
    expect(groups(p).map((g) => g.name)).toEqual(['inner']);
    expect(topGroup(p.doc, U(202))).toBeUndefined();
    p.history.undo();
    await runTool(p, 'delete', { target: U(202) });
    expect(groups(p)).toHaveLength(2);
    for (const t of ['R1', 'R2', U(200)]) await runTool(p, 'delete', { target: t });
    expect(groups(p)).toHaveLength(0);
    p.history.undo();
    expect(groups(p)).toHaveLength(2);
    await expect(runTool(p, 'group', { targets: ['R3'] })).rejects.toThrow(/two items/);
  });

  it('survive KiCad → Hassassin → KiCad and the project file', () => {
    const p = open(BOARD(GROUPS));
    expect(importReport(p.doc)).toBeUndefined();
    const tree = (q: Project) => groups(q).map((g) => [g.name, groupMembers(q.doc, g.uid).length, topGroup(q.doc, g.uid)!.name]).sort();
    expect(tree(p)).toEqual([['inner', 3, 'outer'], ['outer', 4, 'outer']]);
    expect(tree(open(asText(p)))).toEqual(tree(p));
    expect(tree(openProject([{ name: 'p.hpcb', text: saveProject(p) }]))).toEqual(tree(p));
    // A group of things that were not read is reported.
    expect(importReport(open(BOARD(`(group "x" (uuid "${U(302)}") (members "${U(888)}"))`)).doc)!.items.map((i) => i.what)).toEqual(['group']);
  });
});

describe('K15: arrays', () => {
  it('a 5 × 4 array has the exact pitch, new references and one undo step', async () => {
    const p = open();
    const r = (await runTool(p, 'array', { targets: ['R3'], columns: 5, rows: 4, dx: 2.54, dy: 3.175 })) as { copies: number; parts: string[] };
    expect(r.copies).toBe(19);
    expect(new Set(r.parts).size).toBe(19);
    const at = [part$(p, 'R3'), ...r.parts.map((n) => part$(p, n))].map((n) => pos(p, n.uid));
    at.forEach((q, i) => {
      expect(Math.abs(q.x - (140 + (i % 5) * 2.54))).toBeLessThan(1e-6);
      expect(Math.abs(q.y - (130 + Math.floor(i / 5) * 3.175))).toBeLessThan(1e-6);
    });
    p.history.undo();
    expect([...p.doc.nodes.values()].filter((n) => n.type === 'element')).toHaveLength(3);
  });

  it('a via array keeps its net; copies of a group are groups of their own', async () => {
    const p = open();
    const v = (await runTool(p, 'array', { targets: [U(201)], columns: 3, dx: -1.5 })) as { uids: string[] };
    expect(v.uids.map((u) => [pos(p, u).x, p.doc.nodes.get(p.doc.nodes.get(u)!.parent!)!.name])).toEqual([[111.5, 'A'], [110, 'A']]);
    await runTool(p, 'group', { targets: ['R1', 'R2', U(202)], name: 'b' });
    await runTool(p, 'array', { targets: ['b'], rows: 3, dy: 10 });
    expect(groups(p).map((g) => groupMembers(p.doc, g.uid).length)).toEqual([3, 3, 3]);
    const all = groups(p).flatMap((g) => groupMembers(p.doc, g.uid));
    expect(new Set(all).size).toBe(9);
  });

  it('round a circle every copy has the same distance, and turns or stays upright', async () => {
    const p = open();
    const c = { x: 140, y: 120 };
    const rot = (n: DocNode) => Number(p.engine.get(n.uid, 'rotation')?.value ?? 0);
    const r = (await runTool(p, 'array', { targets: ['R3'], count: 8, center_x: c.x, center_y: c.y })) as { parts: string[] };
    const made = r.parts.map((n) => part$(p, n));
    for (const n of made) expect(Math.abs(Math.hypot(pos(p, n.uid).x - c.x, pos(p, n.uid).y - c.y) - 10)).toBeLessThan(1e-5);
    expect(made.map(rot)).toEqual([45, 90, 135, 180, 225, 270, 315]);
    // From below, counter-clockwise on screen goes to the right.
    expect(pos(p, made[1]!.uid)).toEqual({ x: 150, y: 120 });
    p.history.undo();
    const q = (await runTool(p, 'array', { targets: ['R3'], count: 3, center_x: c.x, center_y: c.y, angle: 90, turn: false })) as { parts: string[] };
    expect(q.parts.map((n) => rot(part$(p, n)))).toEqual([0, 0]);
    expect(pos(p, part$(p, q.parts[1]!).uid)).toEqual({ x: 150, y: 120 });
    await expect(runTool(p, 'array', { targets: ['R3'], columns: 3 })).rejects.toThrow(/dx/);
  });
});

const CLI = ['/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli', '/usr/bin/kicad-cli'].find((f) => existsSync(f));
describe.skipIf(!CLI)('K15 against KiCad itself', () => {
  it('KiCad reads the groups we write and writes them again with every member', () => {
    const p = open(BOARD(GROUPS));
    const f = join(dir, 'g.kicad_pcb');
    writeFileSync(f, asText(p));
    execFileSync(CLI!, ['pcb', 'upgrade', '--force', f], { stdio: 'pipe' });
    const text = readFileSync(f, 'utf8');
    expect(text).toContain('(generator "pcbnew")');
    const q = open(text);
    expect(groups(q).map((g) => [g.name, groupMembers(q.doc, g.uid).length]).sort()).toEqual([['inner', 3], ['outer', 4]]);
  }, 60_000);
});
