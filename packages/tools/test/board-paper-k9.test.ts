/** K9 (docs/09-kicad-basics.md): the board on paper. */
import { readFileSync } from 'node:fs';
import { NativeClipperLibRequestedFormat, loadNativeClipperLibInstanceAsync } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { boardPages, boardPdf, boardSvgs, drillTools, collectCopper, layerArt, type Vec2 } from '@hassassin/core';
import { buildFab } from '@hassassin/fab';
import { ensureGeometry, fixtureMcu, newProject, openProject, runTool, type Project } from '@hassassin/tools';

const names = (p: Project) => p.layers.map((l) => l.name);
const solar = () => openProject([{ name: 'solar.kicad_pcb', text: readFileSync(new URL('../../../apps/web/public/samples/solar.kicad_pcb', import.meta.url), 'utf8') }]);
beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));

const PT = 72 / 25.4;

/** The pages of a PDF as drawn: every path in page millimetres (Y down), with its line width and operator. */
function readPdf(pdf: Uint8Array): { size: Vec2; paths: { pts: Vec2[]; width: number; op: string }[] }[] {
  const text = Array.from(pdf, (b) => String.fromCharCode(b)).join('');
  const boxes = [...text.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
  return [...text.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m, i) => {
    const box = boxes[i]!;
    let k = 1;
    let off = { x: 0, y: 0 };
    let flip = 1;
    const paths: { pts: Vec2[]; width: number; op: string }[] = [];
    for (const line of m[1]!.split('\n')) {
      const cm = /^([\d.-]+) 0 0 ([\d.-]+) ([\d.-]+) ([\d.-]+) cm/.exec(line);
      if (cm) {
        [k, flip, off] = [Number(cm[1]), Number(cm[2]), { x: Number(cm[3]), y: Number(cm[4]) }];
        continue;
      }
      if (line.startsWith('BT')) continue;
      const pts = [...line.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml](?= |$)/g)].map((q) => ({ x: (Number(q[1]) * k + off.x) / PT, y: (box.y - (Number(q[2]) * flip + off.y)) / PT }));
      const w = / ([\d.]+) w /.exec(line);
      paths.push({ pts, width: w ? (Number(w[1]) * k) / PT : 0, op: line.split(' ').at(-1)! });
    }
    return { size: { x: box.x / PT, y: box.y / PT }, paths };
  });
}
const span = (pts: Vec2[], k: 'x' | 'y') => Math.max(...pts.map((p) => p[k])) - Math.min(...pts.map((p) => p[k]));

describe('K9: the board on paper', () => {
  it('a 1:1 PDF measures right: 100 mm in the file are 100 mm', async () => {
    const p = newProject('ruler');
    await runTool(p, 'set_board_outline', { width: 100, height: 80 });
    const [page] = readPdf(boardPdf(p.doc, p.engine, names(p), { layers: ['Edge.Cuts'], scale: 1 }));
    expect(page!.size.x).toBeCloseTo(297, 2);
    expect(page!.size.y).toBeCloseTo(210, 2);
    const board = page!.paths.filter((q) => q.op === 'S' && q.width < 0.11 && q.width > 0.04);
    const all = board.flatMap((q) => q.pts);
    expect(Math.abs(span(all, 'x') - 100)).toBeLessThan(0.01);
    expect(Math.abs(span(all, 'y') - 80)).toBeLessThan(0.01);
    // The check length in the margin is 50 mm.
    expect(page!.paths.some((q) => q.pts.length === 4 && Math.abs(span(q.pts, 'x') - 50) < 0.01)).toBe(true);
  });

  it('draws what the Gerbers hold, layer by layer, and drills where the drill file does', () => {
    const p = solar();
    const layers = ['F.Cu', 'B.Cu', 'F.SilkS', 'F.Mask', 'Edge.Cuts'];
    const pages = readPdf(boardPdf(p.doc, p.engine, names(p), { layers, scale: 1, frame: false, outline: false, mirror: 'none', drillMap: true }));
    // Without a title block the drill list has a page of its own.
    expect(pages).toHaveLength(7);
    const fab = buildFab(p.doc, p.engine, names(p), 'x');
    const gerber = (l: string) => {
      const g = fab.files.find((f) => f.name === `x-${l.replace('.', '_')}.gbr`)!.data;
      const pts = [...g.matchAll(/X(-?\d+)Y(-?\d+)D0([123])\*/g)].map((m) => ({ x: Number(m[1]) / 1e6, y: -Number(m[2]) / 1e6, d: m[3]! }));
      return { pts: pts.filter((q) => q.d !== '3'), flashes: pts.filter((q) => q.d === '3') };
    };
    // One shift from board to page, the same for every page.
    const edge = gerber('Edge.Cuts').pts;
    const drawn = pages[4]!.paths.flatMap((q) => q.pts);
    const shift = { x: Math.min(...drawn.map((q) => q.x)) - Math.min(...edge.map((q) => q.x)), y: Math.min(...drawn.map((q) => q.y)) - Math.min(...edge.map((q) => q.y)) };
    const key = (q: Vec2) => `${Math.round(q.x * 20)},${Math.round(q.y * 20)}`;
    const near = (q: Vec2) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => `${Math.round(q.x * 20) + i},${Math.round(q.y * 20) + j}`));
    layers.forEach((l, i) => {
      const g = gerber(l);
      const page = pages[i]!.paths;
      const onPage = new Set(page.flatMap((q) => q.pts).map(key));
      expect(g.pts.length, l).toBeGreaterThan(3);
      const missing = g.pts.filter((q) => !near({ x: q.x + shift.x, y: q.y + shift.y }).some((x) => onPage.has(x)));
      expect(missing, l).toEqual([]);
    });
    // Every hole of the drill files is on the map: its outline is centred there.
    const centres = new Set(pages[5]!.paths.filter((q) => q.pts.length === 32).map((q) => key({ x: q.pts.reduce((s, r) => s + r.x, 0) / 32, y: q.pts.reduce((s, r) => s + r.y, 0) / 32 })));
    const drills = fab.files.filter((f) => f.kind === 'drill').flatMap((f) => [...f.data.matchAll(/^X(-?[\d.]+)Y(-?[\d.]+)$/gm)]).map((m) => ({ x: Number(m[1]) + shift.x, y: -Number(m[2]) + shift.y }));
    expect(drills.length).toBeGreaterThan(20);
    for (const d of drills) expect(near(d).some((x) => centres.has(x))).toBe(true);
    // The list counts what the drill files count.
    const tools = drillTools(collectCopper(p.doc, p.engine, p.copper));
    const counted = fab.files.filter((f) => f.kind === 'drill').reduce((n, f) => n + [...f.data.matchAll(/^X.*Y.*$/gm)].length, 0);
    expect(tools.reduce((n, t) => n + t.holes + t.slots, 0)).toBe(counted);
  });

  it('turns pages of bottom layers, keeps holes of pours open, and overlays pages exactly', async () => {
    const p = solar();
    await runTool(p, 'refill_pours', {});
    const at = (mirror: 'bottom' | 'none') => boardPages(p.doc, p.engine, names(p), { layers: ['B.Cu', 'F.Cu'], scale: 1, frame: false, outline: false, mirror });
    const [turned, front] = at('bottom');
    const [plain, front2] = at('none');
    const first = (d: typeof turned) => d!.prims.find((q) => q.k === 'path')! as { pts: Vec2[] };
    expect(first(turned).pts[0]!.x + first(plain).pts[0]!.x).toBeCloseTo(297, 6);
    expect(first(turned).pts[0]!.y).toBeCloseTo(first(plain).pts[0]!.y, 9);
    expect(front!.prims).toEqual(front2!.prims);
    const holed = layerArt(p.doc, p.engine, collectCopper(p.doc, p.engine, p.copper), 'F.Cu', p.copper).filter((a) => a.k === 'region' && a.rings.length > 1);
    expect(holed.length).toBeGreaterThan(0);
    expect(front!.prims.filter((q) => q.k === 'path' && q.holes?.length)).toHaveLength(holed.length);
    expect(boardSvgs(p.doc, p.engine, names(p), { layers: ['F.Cu'] })[0]!.svg).toContain('fill-rule="evenodd"');
  });

  it('combined, black, paper and scale; a readable message when it cannot be done', async () => {
    const p = await fixtureMcu();
    const one = boardPages(p.doc, p.engine, names(p), { layers: ['F.Cu', 'B.Cu', 'F.SilkS'], combine: true, mono: true });
    expect(one.map((d) => d.name)).toEqual(['F.Cu + B.Cu + F.SilkS']);
    const inks = new Set(one[0]!.prims.flatMap((q) => (q.k === 'text' ? [q.color] : [q.stroke, q.fill])).filter(Boolean));
    for (const c of inks) expect(['#000000', '#ffffff', '#d9d9d9', '#555555']).toContain(c);
    expect(() => boardPages(p.doc, p.engine, names(p), { layers: ['Top'] })).toThrow(/No layer "Top"/);
    expect(() => boardPages(p.doc, p.engine, names(p), { layers: [] })).toThrow(/at least one layer/);
    expect(() => boardPages(p.doc, p.engine, names(p), { layers: ['F.Cu'], scale: 1, paper: 'B5' })).toThrow(/B5/);
    expect(() => boardPages(p.doc, p.engine, names(p), { layers: ['F.Cu'], scale: 20, paper: 'A4' })).toThrow(/does not fit on A4/);
    expect(boardPages(p.doc, p.engine, names(p), { layers: ['F.Cu'], scale: 6 })[0]!.page.x).toBeGreaterThan(297);
  });

  it('the tool writes PDF, SVG and ZIP; drawings on copper are named in the fabrication notes', async () => {
    const p = solar();
    const files = new Map<string, Uint8Array | string>();
    const ctx = { writeFile: (path: string, data: Uint8Array | string) => void files.set(path, data) };
    const r = (await runTool(p, 'export_board', { out: 'b.pdf', scale: '1', drill_map: true }, ctx)) as { pages: string[] };
    expect(r.pages.slice(0, 2)).toEqual(['F.Cu', 'B.Cu']);
    expect(r.pages).toContain('Drill map');
    expect(readPdf(files.get('b.pdf') as Uint8Array)).toHaveLength(r.pages.length);
    expect(((await runTool(p, 'export_board', { out: 'b.zip', layers: ['F.Cu', 'B.Cu'] }, ctx)) as { files: string[] }).files).toHaveLength(2);
    await runTool(p, 'export_board', { out: 'b.svg', layers: 'F.Cu,F.SilkS', combine: true }, ctx);
    expect(String(files.get('b.svg'))).toContain('<svg');
    await expect(runTool(p, 'export_board', { out: 'b.png' }, ctx)).rejects.toThrow(/\.pdf, \.svg or \.zip/);
    expect(buildFab(p.doc, p.engine, names(p), 'x').notes.some((n) => /drawings and texts on copper/.test(n))).toBe(false);
    const t = [...p.doc.nodes.values()].find((n) => n.type === 'text' && p.engine.get(n.uid, 'visible')?.value !== false)!;
    p.history.apply('t', [{ op: 'setRule', uid: t.uid, name: 'layer', decl: { name: 'layer', value: 'F.Cu' } }]);
    expect(buildFab(p.doc, p.engine, names(p), 'x').notes[0]).toMatch(/copper layers \(F\.Cu: 1\)/);
  });
});
