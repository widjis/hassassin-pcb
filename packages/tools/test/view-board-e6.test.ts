/** The picture of the board (docs/10, E6): parts and marks at the right pixels, and handed over as an image. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fromBase64, setReasonsOp, sheetContentBox, allSheets, type DocNode, type Pixels, type Vec2 } from '@hassassin/core';
import { AgentSession, decodePng, encodePng, ensureGeometry, openProject, Raster, runTool, splitPicture, type AgentEvent, type AgentParams, type ModelCall, type Project } from '../src/index.ts';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));
const DIR = join(import.meta.dirname, '../../../apps/web/public/samples');
let p: Project;
beforeEach(() => {
  p = openProject([{ name: 'solar.kicad_pcb', text: readFileSync(join(DIR, 'solar.kicad_pcb'), 'utf8') }, ...readdirSync(join(DIR, 'solar-sch')).filter((f) => f.endsWith('.kicad_sch')).map((f) => ({ name: f, text: readFileSync(join(DIR, 'solar-sch', f), 'utf8') }))]);
});
interface View { area: { x0: number; y0: number; x1: number; y1: number }; pixelsPerMm: number; size: { width: number; height: number }; parts: { ref: string; box: number[] }[]; marks: { mark: number; kind: string; text: string; at: Vec2; pixel: Vec2 }[]; note?: string; sheets?: string[]; view: string }
const look = async (a: Record<string, unknown> = {}) => {
  const { rest, picture } = splitPicture(await runTool(p, 'view_board', a));
  const px = await decodePng(fromBase64(picture!.data));
  const v = rest as View;
  expect({ width: px.w, height: px.h }).toEqual(v.size);
  // The ruler takes 46 pixels on the left and 22 above.
  const k = (v.size.width - 54) / (v.area.x1 - v.area.x0);
  const at = (q: Vec2, below = false) => pixel(px, Math.floor(46 + (below ? v.area.x1 - q.x : q.x - v.area.x0) * k), Math.floor(22 + (q.y - v.area.y0) * k));
  return { v, px, at };
};
const pixel = (px: Pixels, x: number, y: number) => [...px.data.subarray((y * px.w + x) * 4, (y * px.w + x) * 4 + 3)];
const near = (a: number[], hex: string, tol = 6) => a.every((c, i) => Math.abs(c - parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)) <= tol);
const part = (ref: string): DocNode => [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;

describe('rasteriser', () => {
  it('covers what the shape covers, with holes, and once where shapes overlap', () => {
    const r = new Raster(20, 20, '#000000');
    const sq = (a: number, b: number) => [{ x: a, y: a }, { x: b, y: a }, { x: b, y: b }, { x: a, y: b }];
    r.area([sq(2, 12), sq(5, 8)]).area([sq(10, 14)]).paint('#ff0000', 0.5);
    const at = (x: number, y: number) => r.data[(y * 20 + x) * 3];
    expect([at(3, 3), at(6, 6), at(11, 11), at(13, 13), at(15, 15)]).toEqual([128, 0, 128, 128, 0]);
    // Half a pixel is half the colour; what lies outside does no harm.
    const h = new Raster(4, 4, '#000000').area([[{ x: -5, y: -5 }, { x: 1.5, y: -5 }, { x: 1.5, y: 9 }, { x: -5, y: 9 }]]).paint('#ffffff');
    expect([h.data[0], h.data[3], h.data[6]]).toEqual([255, 128, 0]);
    let sum = 0;
    const d = new Raster(40, 40, '#000000').disc({ x: 20, y: 20 }, 10).paint('#ffffff');
    for (let i = 0; i < d.data.length; i += 3) sum += d.data[i]! / 255;
    expect(Math.abs(sum - Math.PI * 100)).toBeLessThan(3);
  });
  it('writes PNG files that read back the same', async () => {
    const rgb = Uint8Array.from({ length: 7 * 5 * 3 }, (_, i) => (i * 37) % 256);
    const back = await decodePng(await encodePng(7, 5, rgb));
    expect([...back.data].filter((_, i) => i % 4 !== 3)).toEqual([...rgb]);
  });
});

describe('view_board (E6)', () => {
  it('has pads, holes and the outline where they are', async () => {
    const { v, at } = await look({ references: false, layers: ['F.Cu', 'B.Cu', 'Edge.Cuts'] });
    expect(v.area).toEqual({ x0: 98, y0: 98, x1: 152, y1: 142 });
    const l1 = part('L1');
    const c = p.engine.get(l1.uid, 'position')!.value as Vec2;
    const pad = p.engine.get(l1.children.find((u) => p.doc.nodes.get(u)!.type === 'pad')!, 'position')!.value as Vec2;
    expect(near(at({ x: c.x + pad.x, y: c.y + pad.y }), '#ffb454')).toBe(true);
    expect(near(at(p.engine.get(part('H1').uid, 'position')!.value as Vec2), '#05070a')).toBe(true);
    expect(near(at({ x: 99, y: 120 }), '#0d1117')).toBe(true);
    expect(v.parts).toHaveLength(54);
  });

  it('comes closer to parts, shows an area, and mirrors from below', async () => {
    const u1 = await look({ refs: ['U1'], around: 2 });
    expect(u1.v.pixelsPerMm).toBeGreaterThan(80);
    expect(u1.v.parts.map((x) => x.ref)).toContain('U1');
    const a = await look({ area: [100, 100, 120, 110], width: 500 });
    expect(a.v.size.width).toBe(500);
    const below = await look({ from_below: true, references: false, layers: ['B.Cu'] });
    const j1 = part('J1');
    const o = p.engine.get(j1.uid, 'position')!.value as Vec2;
    expect(near(below.at(o, true), '#05070a')).toBe(true);
    await expect(look({ layers: ['F.Copper'] })).rejects.toThrow(/No layer F.Copper/);
    await expect(look({ area: [1, 2, 3] })).rejects.toThrow(/area is/);
  });

  it('marks errors, comments and broken reasons, and says what each number is', async () => {
    await runTool(p, 'add_comment', { targets: ['R9'], text: 'Is this the right value?' });
    p.history.apply('Reason', [setReasonsOp(part('C20'), [{ id: 'w', text: 'Beside U2', source: 'owner', measure: 'distance', to: part('U2').uid, limit: 1 }])]);
    const at = p.engine.get(part('R10').uid, 'position')!.value as Vec2;
    await runTool(p, 'move_part', { ref: 'R9', x: at.x, y: at.y });
    const { v, px } = await look();
    const kinds = new Set(v.marks.map((m) => m.kind));
    expect(kinds).toEqual(new Set(['check', 'comment', 'reason']));
    expect(v.marks.find((m) => m.kind === 'comment')!.text).toMatch(/right value/);
    expect(v.marks.find((m) => m.kind === 'reason')!.text).toMatch(/C20: Beside U2, 2.67 mm \(at most 1 mm\)/);
    const hex: Record<string, string> = { check: '#ff4d4f', comment: '#2f81f7', reason: '#f0883e' };
    // Below the number inside the disc.
    for (const m of v.marks.slice(-3)) expect(near(pixel(px, m.pixel.x, m.pixel.y + 7), hex[m.kind]!), m.text).toBe(true);
    expect((await look({ marks: false })).v.marks).toBeUndefined();
  });

  it('draws a schematic sheet, whole or round a part', async () => {
    const all = await look({ what: 'schematic' });
    expect(all.v.sheets).toHaveLength(3);
    // The boxes of the sub-sheets are in the picture up to their right edge.
    const root = allSheets(p.doc)[0]!;
    expect(all.v.area.x1).toBeGreaterThan(sheetContentBox(p.doc, p.engine, root)!.maxX);
    expect(all.v.area.x1).toBeGreaterThan(230);
    const u2 = await look({ what: 'schematic', refs: ['U2'] });
    expect(u2.v.view).toMatch(/Host and charge inhibit/);
    expect(u2.v.parts.map((x) => x.ref)).toContain('U2');
    const b = u2.v.parts.find((x) => x.ref === 'U2')!.box;
    expect(near(u2.at({ x: (b[0]! + b[2]!) / 2, y: (b[1]! + b[3]!) / 2 }), '#fff8dc')).toBe(true);
  });

  it('who cannot take pictures gets the measures, and is told so', async () => {
    const r = (await runTool(p, 'view_board', {}, { pictures: false })) as { note: string; measures: unknown[]; picture?: unknown };
    expect(r.note).toMatch(/cannot take pictures/);
    expect(r.measures.length).toBeGreaterThan(5);
    expect(r.picture).toBeUndefined();
  });

  it('the agent over the API gets an image, the user interface the words', async () => {
    const calls: AgentParams[] = [];
    const model: ModelCall = async (params) => {
      calls.push(structuredClone(params));
      const content = calls.length === 1 ? [{ type: 'tool_use', id: 't1', name: 'view_board', input: { width: 400 } }] : [{ type: 'text', text: 'ok', citations: null }];
      return { id: 'm', type: 'message', role: 'assistant', model: 'x', content, stop_reason: calls.length === 1 ? 'tool_use' : 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } as never;
    };
    const ev: AgentEvent[] = [];
    await new AgentSession({ model, runTool: (n, a) => runTool(p, n, a) }).send('look', (e) => ev.push(e));
    const result = (calls[1]!.messages.at(-1)!.content as { type: string; content: { type: string; source?: { media_type: string; data: string }; text?: string }[] }[]).find((b) => b.type === 'tool_result')!;
    expect(result.content.map((c) => c.type)).toEqual(['image', 'text']);
    expect(result.content[0]!.source!.media_type).toBe('image/png');
    expect(result.content[1]!.text).not.toContain(result.content[0]!.source!.data.slice(0, 40));
    expect(JSON.stringify(ev)).not.toContain(result.content[0]!.source!.data.slice(0, 40));
  });
});
