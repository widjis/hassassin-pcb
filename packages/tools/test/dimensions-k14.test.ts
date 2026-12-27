/** Dimensions, pictures and DXF (docs/09, K14). */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { boardOutline, copyBoardItems, dimensionAt, dimensionLayout, importReport, kicadPcb, pasteBoardOps, pictureData, type DocNode, type Vec2 } from '@hassassin/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodePng, ensureGeometry, openProject, parseDxf, runTool, saveProject, type Project } from '../src/index.ts';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));
const dir = mkdtempSync(join(tmpdir(), 'k14-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const crc = (b: Buffer) => {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
};
/** An RGB PNG at 10 pixels per mm. */
function png(w: number, h: number, dark: (x: number, y: number) => boolean): Buffer {
  const chunk = (t: string, d: Buffer) => {
    const body = Buffer.concat([Buffer.from(t), d]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(d.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const raw = Buffer.alloc(h * (1 + w * 3), 255);
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0;
    for (let x = 0; x < w; x++) if (dark(x, y)) raw.fill(0, y * (1 + w * 3) + 1 + x * 3, y * (1 + w * 3) + 4 + x * 3);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const phys = Buffer.alloc(9);
  phys.writeUInt32BE(10000, 0);
  phys.writeUInt32BE(10000, 4);
  phys[8] = 1;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('pHYs', phys), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** A ring: 40 pixels across with a hole of 20, in a 60 × 50 picture. */
const RING = png(60, 50, (x, y) => {
  const r = Math.hypot(x + 0.5 - 30, y + 0.5 - 25);
  return r < 20 && r > 10;
});

const BOARD = (body: string) => `(kicad_pcb (version 20241229) (generator "test") (general (thickness 1.6)) (paper "A4")
 (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user) (7 "B.SilkS" user) (1 "F.Mask" user) (3 "B.Mask" user) (17 "Dwgs.User" user) (25 "Edge.Cuts" user) (35 "F.Fab" user)) (setup (pad_to_mask_clearance 0)) (net 0 "") (net 1 "A")
 (gr_rect (start 100 100) (end 140 130) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts") (uuid "00000000-0000-0000-0000-000000000099"))
 ${[['H1', 105, 105], ['H2', 135, 125]].map(([n, x, y], i) => `(footprint "L:H" (layer "F.Cu") (uuid "00000000-0000-0000-0000-00000000010${i}") (at ${x} ${y}) (property "Reference" "${n}" (at 0 0 0) (layer "F.SilkS") (uuid "00000000-0000-0000-0000-00000000020${i}") (effects (font (size 1 1) (thickness 0.15))))
   (pad "1" thru_hole circle (at 0 0) (size 3 3) (drill 2) (layers "*.Cu" "*.Mask") (net 1 "A") (uuid "00000000-0000-0000-0000-00000000030${i}")))`).join('\n')}
 ${body})`;
const DIM = (type: string, pts: string, extra: string, u: string, style = '(text_position_mode 0)', text = 'x') => `(dimension (type ${type}) (layer "Dwgs.User") (uuid "00000000-0000-0000-0000-0000000000${u}") (pts ${pts}) ${extra}
 (format (prefix "") (suffix "") (units 2) (units_format 1) (precision 2)) (style (thickness 0.15) (arrow_length 1.27) ${style} ${/radial|leader/.test(type) ? '' : '(extension_height 0.58642)'} (extension_offset 0.5) (keep_text_aligned yes))
 (gr_text "${text}" (at 120 95 0) (layer "Dwgs.User") (uuid "00000000-0000-0000-0000-0000000001${u}") (effects (font (size 1 1) (thickness 0.15)))))`;
const FILE = BOARD(`${DIM('aligned', '(xy 105 105) (xy 135 125)', '(height -5)', '11')} ${DIM('orthogonal', '(xy 100 100) (xy 140 130)', '(height -6) (orientation 0)', '12')} ${DIM('orthogonal', '(xy 100 100) (xy 140 130)', '(height -6) (orientation 1)', '13')}
 (image (at 120 115) (layer "Dwgs.User") (scale 2) (uuid "00000000-0000-0000-0000-000000000020") (data "${RING.toString('base64')}"))`);

const open = (text = FILE) => openProject([{ name: 't.kicad_pcb', text }]);
const nodes = (p: Project, type: string): DocNode[] => [...p.doc.nodes.values()].filter((n) => n.type === type);
const layout = (p: Project, uid: string) => dimensionLayout(p.doc, p.engine, p.doc.nodes.get(uid)!)!;
const asText = (p: Project) => kicadPcb(p.doc, p.engine, { project: 't', layers: p.layers.map((l) => l.name) }).files.find((f) => f.name.endsWith('.kicad_pcb'))!.text;
type Dim = { uid: string; text: string; mm: number; follows: (string | null)[]; from: Vec2; to: Vec2 };
const add = async (p: Project, a: Record<string, unknown>) => (await runTool(p, 'add_dimension', a)) as Dim;
const near = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-4;

describe('K14: dimensions', () => {
  it('survive KiCad → Hassassin → KiCad with their place, look and value', () => {
    const p = open();
    expect(importReport(p.doc)).toBeUndefined();
    const before = nodes(p, 'dimension').map((n) => layout(p, n.uid));
    expect(before.map((d) => d.text).sort()).toEqual(['30.00 mm', '36.06 mm', '40.00 mm']);
    const q = open(asText(p));
    const after = nodes(q, 'dimension').map((n) => layout(q, n.uid));
    expect(after.map((d) => d.text).sort()).toEqual(before.map((d) => d.text).sort());
    for (const d of before) {
      const e = after.find((x) => x.text === d.text)!;
      expect(e.lines.length).toBe(d.lines.length);
      d.lines.forEach((l, i) => l.forEach((pt, k) => expect(near(pt, e.lines[i]![k]!)).toBe(true)));
    }
    // The project file keeps them too.
    const r = openProject([{ name: 'p.hpcb', text: saveProject(p) }]);
    expect(nodes(r, 'dimension').map((n) => layout(r, n.uid).text).sort()).toEqual(before.map((d) => d.text).sort());
  });

  it('follow the pads they measure, and stay where they are when a pad goes', async () => {
    const p = open(BOARD(''));
    const d = await add(p, { from: 'H1.1', to: 'H2.1', kind: 'horizontal' });
    expect(d).toMatchObject({ text: '30 mm', mm: 30, follows: ['H1.1', 'H2.1'] });
    await runTool(p, 'move_part', { ref: 'H2', x: 130, y: 120 });
    expect(layout(p, d.uid).text).toBe('25 mm');
    await runTool(p, 'delete', { target: 'H2' });
    expect(layout(p, d.uid)).toMatchObject({ text: '25 mm', b: { x: 130, y: 120 } });
    p.history.undo();
    await runTool(p, 'move_part', { ref: 'H2', x: 125, y: 120 });
    expect(layout(p, d.uid).text).toBe('20 mm');
  });

  it('of the whole board follow a new outline', async () => {
    const p = open(BOARD(''));
    const { dimensions } = (await runTool(p, 'add_dimension', { board: true })) as { dimensions: Dim[] };
    expect(dimensions.map((d) => d.text)).toEqual(['40 mm', '30 mm']);
    await runTool(p, 'set_board_outline', { x: 95, y: 98, width: 55, height: 35 });
    expect(dimensions.map((d) => layout(p, d.uid).text)).toEqual(['55 mm', '35 mm']);
    p.history.undo();
    expect(dimensions.map((d) => layout(p, d.uid).text)).toEqual(['40 mm', '30 mm']);
  });

  it('take units, digits, words round them and a text of their own', async () => {
    const p = open(BOARD(''));
    const d = await add(p, { from: '100 100', to: '125.4 100', units: 'in', precision: 3, prefix: '~' });
    expect(d.text).toBe('~1 in');
    const set = async (a: Record<string, unknown>) => ((await runTool(p, 'set_dimension', { uid: d.uid, ...a })) as Dim).text;
    expect(await set({ units: 'mil' })).toBe('~1000 mils');
    expect(await set({ text: 'see note' })).toContain('see note');
    expect(await set({ text: '', units: 'mm', prefix: '', suffix: ' max', to: 'board:right', from: 'board:left' })).toMatch(/^40 mm max$/);
    await expect(runTool(p, 'add_dimension', { from: 'U9.1', to: '1 1' })).rejects.toThrow();
  });

  it('a third click beside the two points measures up and down, above them sideways, between them along', () => {
    const [a, b] = [{ x: 0, y: 0 }, { x: 10, y: 6 }];
    expect(dimensionAt(a, b, { x: 15, y: 3 })).toMatchObject({ kind: 'orthogonal', vertical: true, height: 15 });
    expect(dimensionAt(a, b, { x: 5, y: -4 })).toMatchObject({ kind: 'orthogonal', vertical: false, height: -4 });
    expect(dimensionAt(a, b, { x: 5, y: 4 }).kind).toBe('aligned');
  });

  it('a copy with its parts follows the copies, a copy alone nothing', async () => {
    const p = open(BOARD(''));
    const d = await add(p, { from: 'H1.1', to: 'H2.1' });
    const parts = nodes(p, 'element').map((n) => n.uid);
    const paste = (uids: string[]) => {
      const clip = copyBoardItems(p.doc, p.engine, p.copper, uids)!;
      const r = pasteBoardOps(p.doc, p.engine, p.copper, clip, { x: clip.anchor.x + 50, y: clip.anchor.y });
      p.history.apply('Paste', r.ops);
      return r.uids.find((u) => p.doc.nodes.get(u)!.type === 'dimension')!;
    };
    const both = paste([...parts, d.uid]);
    expect(near(layout(p, both).a, { x: 155, y: 105 })).toBe(true);
    const ids = Object.values(p.doc.nodes.get(both)!.data!.anchors as Record<string, { uid: string }>).map((a) => a.uid);
    expect(ids).toHaveLength(2);
    expect(ids.some((u) => nodes(p, 'element').filter((e) => parts.includes(e.uid)).some((e) => e.children.includes(u)))).toBe(false);
    const alone = paste([d.uid]);
    expect(p.doc.nodes.get(alone)!.data?.anchors).toBeUndefined();
    expect(near(layout(p, alone).a, { x: 155, y: 105 })).toBe(true);
  });
});

describe('K14: pictures', () => {
  it('a kept picture survives KiCad → Hassassin → KiCad byte for byte', () => {
    const p = open();
    const q = open(asText(p));
    const [n] = nodes(q, 'image');
    expect(Buffer.from(pictureData(n!)!.image, 'base64').equals(RING)).toBe(true);
    expect(n!.props.scale).toBe(2);
    expect(q.engine.get(n!.uid, 'position')?.value).toEqual({ x: 120, y: 115 });
  });

  it('becomes silkscreen of the asked size, with its hole open', async () => {
    const px = await decodePng(new Uint8Array(RING));
    expect([px.w, px.h]).toEqual([60, 50]);
    const p = open(BOARD(''));
    const r = (await runTool(p, 'add_picture', { data: RING.toString('base64'), width: 12, x: 120, y: 115 })) as { shapes: number; width: number; height: number; group: string };
    expect(r).toMatchObject({ shapes: 1, width: 12, height: 10 });
    const made = nodes(p, 'polygon').filter((n) => n.props.group === r.group);
    const pts = p.engine.get(made[0]!.uid, 'points')!.value as Vec2[];
    // 12 mm for 60 pixels: the ring is 8 mm across with a hole of 4.
    const w = Math.max(...pts.map((q) => q.x)) - Math.min(...pts.map((q) => q.x));
    expect(Math.abs(w - 8)).toBeLessThan(0.1);
    const area = pts.reduce((s, q, i) => s + q.x * pts[(i + 1) % pts.length]!.y - pts[(i + 1) % pts.length]!.x * q.y, 0) / 2;
    expect(Math.abs(Math.abs(area) - Math.PI * (16 - 4))).toBeLessThan(0.8);
    p.history.undo();
    expect(nodes(p, 'polygon').filter((n) => n.props.group)).toHaveLength(0);
  });

  it('is mirrored on the bottom, and refused on copper', async () => {
    const half = png(40, 20, (x) => x < 10).toString('base64');
    const p = open(BOARD(''));
    await runTool(p, 'add_picture', { data: half, width: 8, x: 120, y: 115, layer: 'B.SilkS' });
    const pts = p.engine.get(nodes(p, 'polygon').find((n) => n.props.group)!.uid, 'points')!.value as Vec2[];
    expect(Math.min(...pts.map((q) => q.x))).toBeGreaterThan(120);
    await expect(runTool(p, 'add_picture', { data: half, layer: 'F.Cu' })).rejects.toThrow(/F.Cu/);
    await expect(runTool(p, 'add_picture', { data: 'AAAA' })).rejects.toThrow(/PNG or JPEG/);
  });
});

/** A DXF: 60 × 40 with rounded corners of 5, a round and a slotted hole; ends 0.01 apart in one corner. */
const dxf = (unit: number | null, k = 1, gap = 0.01) => {
  const e = (t: string, codes: [number, string | number][], layer = 'OUTLINE') => `0\n${t}\n8\n${layer}\n${codes.map(([c, v]) => `${c}\n${typeof v === 'number' ? v * (c >= 50 && c < 60 ? 1 : k) : v}`).join('\n')}\n`;
  const line = (x1: number, y1: number, x2: number, y2: number) => e('LINE', [[10, x1], [20, y1], [11, x2], [21, y2]]);
  const arc = (x: number, y: number, r: number, a: number, b: number) => e('ARC', [[10, x], [20, y], [40, r], [50, a], [51, b]]);
  return `${unit === null ? '' : `0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n${unit}\n0\nENDSEC\n`}0\nSECTION\n2\nENTITIES\n${line(5, 0, 55 - gap, 0)}${arc(55, 5, 5, 270, 360)}${line(60, 5, 60, 35)}${arc(55, 35, 5, 0, 90)}${line(55, 40, 5, 40)}${arc(5, 35, 5, 90, 180)}${line(0, 35, 0, 5)}${arc(5, 5, 5, 180, 270)}${e('CIRCLE', [[10, 15], [20, 20], [40, 3]])}${e('TEXT', [[10, 1], [20, 1], [1, 'note']], 'NOTES')}0\nENDSEC\n0\nEOF\n`;
};
const outlineBox = (p: Project) => {
  const l = boardOutline(p.doc, p.engine).loops[0]!;
  const [xs, ys] = [l.map((q) => q.x), l.map((q) => q.y)];
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
};

describe('K14: a board outline from DXF', () => {
  it.each([[4, 1], [1, 1 / 25.4], [5, 0.1], [null, 1]] as const)('has the size of its drawing (unit %s)', async (unit, k) => {
    const p = open(BOARD(''));
    const r = (await runTool(p, 'import_dxf', { dxf: dxf(unit, k) })) as Record<string, unknown>;
    expect(r).toMatchObject({ outline: { width: 60, height: 40, x: 100, y: 100 }, cutouts: 1, partsOutside: 0 });
    const b = outlineBox(p);
    for (const [v, want] of [[b.x, 100], [b.y, 100], [b.w, 60], [b.h, 40]] as const) expect(Math.abs(v - want)).toBeLessThan(1e-3);
    const o = boardOutline(p.doc, p.engine);
    expect(o.loops).toHaveLength(2);
    // The hole is 15 from the left and, DXF counting upwards, in the middle.
    const c = o.loops[1]!;
    expect(Math.abs((Math.min(...c.map((q) => q.x)) + Math.max(...c.map((q) => q.x))) / 2 - 115)).toBeLessThan(0.01);
  });

  it('read again replaces its own cut-outs, keeps others, and is one undo step', async () => {
    const p = open(BOARD(''));
    await runTool(p, 'add_cutout', { x: 125, y: 115, diameter: 3 });
    await runTool(p, 'import_dxf', { dxf: dxf(4) });
    expect(boardOutline(p.doc, p.engine).loops).toHaveLength(3);
    await runTool(p, 'import_dxf', { dxf: dxf(4) });
    expect(boardOutline(p.doc, p.engine).loops).toHaveLength(3);
    p.history.undo();
    p.history.undo();
    expect(outlineBox(p)).toMatchObject({ w: 40, h: 30 });
    expect(boardOutline(p.doc, p.engine).loops).toHaveLength(2);
  });

  it('says where an outline is open, and leaves the board as it was', async () => {
    const p = open(BOARD(''));
    await expect(runTool(p, 'import_dxf', { dxf: dxf(4, 1, 0.4) })).rejects.toThrow(/not closed.*54\.6, 0/s);
    expect(outlineBox(p)).toMatchObject({ w: 40, h: 30 });
    await expect(runTool(p, 'import_dxf', { dxf: dxf(4), layers: 'NOPE' })).rejects.toThrow(/OUTLINE/);
    expect(() => parseDxf('not a dxf')).toThrow();
  });

  it('on another layer it is a drawing and the outline stays', async () => {
    const p = open(BOARD(''));
    const r = (await runTool(p, 'import_dxf', { dxf: dxf(4), layer: 'F.SilkS', x: 100, y: 100 })) as Record<string, unknown>;
    expect(r).toMatchObject({ layer: 'F.SilkS', shapes: 9, width: 60, height: 40 });
    expect(outlineBox(p)).toMatchObject({ w: 40, h: 30 });
  });
});

const CLI = ['/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli', '/usr/bin/kicad-cli'].find((f) => existsSync(f));
describe.skipIf(!CLI)('K14 against KiCad itself', () => {
  it('KiCad opens the written file and draws the dimensions where we do', async () => {
    const p = open(BOARD(''));
    await runTool(p, 'add_dimension', { board: true });
    await runTool(p, 'add_dimension', { from: 'H1.1', to: 'H2.1', offset: 6 });
    await runTool(p, 'add_dimension', { from: 'H1.1', to: '112 100', kind: 'leader', text: 'NOTE' });
    await runTool(p, 'add_picture', { data: RING.toString('base64'), as: 'reference', width: 9 });
    const f = join(dir, 'a.kicad_pcb');
    writeFileSync(f, asText(p));
    execFileSync(CLI!, ['pcb', 'export', 'gerbers', '--layers', 'Dwgs.User', '--no-x2', '-o', dir, f], { stdio: 'pipe' });
    const g = readFileSync(join(dir, 'a-User_Drawings.gbr'), 'utf8');
    const scale = 10 ** Number(/%FSLAX\d(\d)/.exec(g)![1]);
    const drawn = [...g.matchAll(/X(-?\d+)Y(-?\d+)D0[12]/g)].map((m) => ({ x: Number(m[1]) / scale, y: -Number(m[2]) / scale }));
    expect(drawn.length).toBeGreaterThan(40);
    // Ends of every one of our lines are ends of KiCad's; the leader's last line ends at the box of its text, and letters differ in width.
    for (const n of nodes(p, 'dimension'))
      for (const l of layout(p, n.uid).lines) for (const q of [l[0]!, l[l.length - 1]!]) expect(Math.min(...drawn.map((d) => Math.hypot(d.x - q.x, d.y - q.y))), `${layout(p, n.uid).text} ${q.x},${q.y}`).toBeLessThan(n.props.kind === 'leader' && l.length === 2 && q === l[1] && Math.abs(l[0]!.y - l[1]!.y) < 1e-6 ? 0.35 : 0.02);
  }, 60_000);
});
