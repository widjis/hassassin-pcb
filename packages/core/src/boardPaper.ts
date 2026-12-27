/**
 * The board on paper (docs/09-kicad-basics.md, K9): chosen layers as PDF or SVG pages, 1:1 or scaled, with a
 * title block and a drill map. A page is a display list in page millimetres; the writers are those of the
 * schematic (`drawingsToPdf`, `drawingToSvg`), the shapes those of the Gerbers (`layerArt`).
 */
import { collectHoles, layerArt, type ArtItem, type DrillHit } from './boardArt.ts';
import { boardOutline, collectCopper, type CopperShape } from './copper.ts';
import { boxValid, emptyBox, growBox, place, type BBox } from './geom.ts';
import type { Doc, Vec2 } from './model.ts';
import { allSheets } from './schematic.ts';
import { drawingsToPdf, drawingToSvg, titleBlockGraphics, type Prim, type SheetDrawing } from './schematicExport.ts';
import { FRAME_MARGIN, FRAME_SIZES, sheetFrame, TITLE_BLOCK, type SheetFrame } from './sheetFrame.ts';
import type { StyleEngine } from './style.ts';

export interface BoardPaperOptions {
  /** Layers to print, e.g. ["F.Cu", "F.SilkS"]. */
  layers: string[];
  /** All layers on one page instead of a page each. */
  combine?: boolean;
  /** Scale on paper: 1 is 1:1, 2 is twice as large; "fit" (default) fills the page. */
  scale?: number | 'fit';
  /** A4 … A0 (landscape), or "auto" (default): the smallest on which the board fits at the scale; A4 for "fit". */
  paper?: string;
  /** Seen from below: "bottom" (default) turns the pages that show only bottom layers, "all" every page. */
  mirror?: 'bottom' | 'all' | 'none';
  /** Black on white instead of a colour per layer. */
  mono?: boolean;
  /** Border and title block (default true). */
  frame?: boolean;
  /** The board outline on every page (default true). */
  outline?: boolean;
  /** A page with every hole marked by size, and the list of drills. */
  drillMap?: boolean;
  /** For the title block when the project has no name of its own. */
  project?: string;
}

/** Layers a print starts with: copper, silkscreen and the outline. */
export const defaultPaperLayers = (layerNames: string[]): string[] => layerNames.filter((l) => /\.Cu$|\.SilkS$/.test(l));

/** Colours on white paper; silkscreen is dark because white would not show. */
function inkOf(layer: string): string {
  const fixed: Record<string, string> = {
    'F.Cu': '#b5452c', 'B.Cu': '#2b63ae', 'F.SilkS': '#26262c', 'B.SilkS': '#6b4a8c', 'F.Mask': '#8a3a78', 'B.Mask': '#2f7f86',
    'F.Paste': '#8f8f98', 'B.Paste': '#7c8a9c', 'F.Fab': '#7d7440', 'B.Fab': '#4c7a5d', 'F.CrtYd': '#a0569c', 'B.CrtYd': '#4a8f9a', 'Edge.Cuts': '#111111',
  };
  const inner = ['#4f8a3a', '#a9822a', '#7c4fa3', '#2f8f7a', '#a14a68', '#5d6fae'];
  const i = /^In(\d+)\.Cu$/.exec(layer);
  return i ? inner[(Number(i[1]) - 1) % inner.length]! : (fixed[layer] ?? '#55555c');
}

/** The colour mixed with white, `a` of it left. */
const tint = (hex: string, a: number) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * a + 255 * (1 - a)).toString(16).padStart(2, '0')).join('')}`;

const growArt = (b: BBox, items: ArtItem[]) => {
  for (const a of items) {
    if (a.k === 'flash') growBox(b, a.c.x, a.c.y, a.d / 2);
    else for (const p of a.k === 'stroke' ? a.pts : a.rings[0]!) growBox(b, p.x, p.y, a.k === 'stroke' ? a.width / 2 : 0);
  }
};

const rect = (r: BBox): Vec2[] => [{ x: r.minX, y: r.minY }, { x: r.maxX, y: r.minY }, { x: r.maxX, y: r.maxY }, { x: r.minX, y: r.maxY }];

/** The outline of a hole: a circle, or a slot of its two sizes. */
function holeRing(h: DrillHit): Vec2[] {
  const r = Math.min(h.size.x, h.size.y) / 2;
  const half = Math.max(h.size.x, h.size.y) / 2 - r;
  const flat = h.size.x >= h.size.y;
  return Array.from({ length: 32 }, (_, i) => {
    const t = ((i + 0.5) / 32) * 2 * Math.PI;
    const p = { x: Math.cos(t) * r, y: Math.sin(t) * r };
    if (flat) p.x += Math.sign(p.x) * half;
    else p.y += Math.sign(p.y) * half;
    return place(p, h.c, h.rot);
  });
}

export interface DrillTool {
  /** Hole width (mm); a slot is milled with a bit of its smaller size. */
  d: number;
  plated: boolean;
  holes: number;
  slots: number;
  hits: DrillHit[];
}

/** Holes by size, plated first, small to large: the rows of the drill list. */
export function drillTools(shapes: CopperShape[]): DrillTool[] {
  const { plated, unplated } = collectHoles(shapes);
  const out: DrillTool[] = [];
  for (const [list, isPlated] of [[plated, true], [unplated, false]] as const) {
    const by = new Map<string, DrillTool>();
    for (const h of list) {
      const key = Math.min(h.size.x, h.size.y).toFixed(3);
      const t = by.get(key) ?? { d: Number(key), plated: isPlated, holes: 0, slots: 0, hits: [] };
      by.set(key, t);
      if (Math.abs(h.size.x - h.size.y) < 1e-6) t.holes++;
      else t.slots++;
      t.hits.push(h);
    }
    out.push(...[...by.values()].sort((a, b) => a.d - b.d));
  }
  return out;
}

/** Marks of the drill map: eight shapes, then the same in a ring, then the same in a box. */
function drillMark(i: number, c: Vec2, r: number): { pts: Vec2[]; closed: boolean }[] {
  const at = (x: number, y: number) => ({ x: c.x + x * r, y: c.y + y * r });
  const poly = (n: number, turn: number, k = 1) => ({ closed: true, pts: Array.from({ length: n }, (_, j) => at(k * Math.cos(turn + (j / n) * 2 * Math.PI), k * Math.sin(turn + (j / n) * 2 * Math.PI))) });
  const line = (...q: [number, number][]) => ({ closed: false, pts: q.map(([x, y]) => at(x, y)) });
  const plus = [line([-1, 0], [1, 0]), line([0, -1], [0, 1])];
  const cross = [line([-0.75, -0.75], [0.75, 0.75]), line([-0.75, 0.75], [0.75, -0.75])];
  const base = [plus, cross, [poly(4, Math.PI / 4)], [poly(4, 0)], [poly(3, -Math.PI / 2)], [poly(3, Math.PI / 2)], [...plus, ...cross], [poly(6, 0), line([-1, 0], [1, 0])]][i % 8]!;
  const round = Math.floor(i / 8) % 3;
  return round === 1 ? [...base, poly(24, 0, 1.25)] : round === 2 ? [...base, poly(4, Math.PI / 4, 1.7)] : base;
}

const ROW = 3.4;
const COL = 62;

/** The pages of a print. Throws with a readable message when the choice cannot be printed. */
export function boardPages(doc: Doc, engine: StyleEngine, layerNames: string[], opts: BoardPaperOptions): SheetDrawing[] {
  const copper = layerNames.filter((l) => l.endsWith('.Cu'));
  const layers = [...new Set(opts.layers)];
  const unknown = layers.filter((l) => !layerNames.includes(l));
  if (unknown.length) throw new Error(`No layer ${unknown.map((l) => `"${l}"`).join(', ')}. Layers: ${layerNames.join(', ')}`);
  if (!layers.length && !opts.drillMap) throw new Error('Choose at least one layer, or the drill map.');
  const fit = opts.scale === undefined || opts.scale === 'fit';
  if (!fit && !((opts.scale as number) > 0 && (opts.scale as number) <= 100)) throw new Error('The scale must be "fit" or a number above 0, e.g. 1 for 1:1.');
  const frame = opts.frame !== false;
  const shapes = collectCopper(doc, engine, copper);
  const art = new Map(layers.map((l) => [l, layerArt(doc, engine, shapes, l, copper)]));
  const edge = layerNames.includes('Edge.Cuts') ? layerArt(doc, engine, shapes, 'Edge.Cuts', copper) : [];
  const holes = collectHoles(shapes);

  // One box for every page, so that pages laid over each other line up.
  const box = emptyBox();
  for (const l of boardOutline(doc, engine).loops) for (const p of l) growBox(box, p.x, p.y);
  growArt(box, opts.outline === false ? [] : edge);
  for (const a of art.values()) growArt(box, a);
  if (opts.drillMap) for (const h of [...holes.plated, ...holes.unplated]) growBox(box, h.c.x, h.c.y, Math.max(h.size.x, h.size.y) / 2);
  if (!boxValid(box)) throw new Error('There is nothing on the chosen layers.');
  const bw = Math.max(box.maxX - box.minX, 0.1);
  const bh = Math.max(box.maxY - box.minY, 0.1);
  const mid = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };

  // The room for the board: inside the border, above the title block.
  const roomOf = (size: string) => {
    const pg = FRAME_SIZES[size];
    if (!pg) throw new Error(`Paper "${size}" is not known; use auto, ${Object.keys(FRAME_SIZES).join(', ')}.`);
    const m = frame ? FRAME_MARGIN + 3 : 5;
    return { minX: m, minY: m, maxX: pg.x - m, maxY: pg.y - m - (frame ? TITLE_BLOCK.y : 0) };
  };
  const fits = (size: string, s: number) => {
    const r = roomOf(size);
    return bw * s <= r.maxX - r.minX + 1e-6 && bh * s <= r.maxY - r.minY + 1e-6;
  };
  const wanted = opts.paper && opts.paper !== 'auto' ? opts.paper : null;
  let size = wanted ?? 'A4';
  let scale: number;
  if (fit) {
    const r = roomOf(size);
    scale = Math.min((r.maxX - r.minX) / bw, (r.maxY - r.minY) / bh);
  } else {
    scale = opts.scale as number;
    if (!wanted) size = Object.keys(FRAME_SIZES).find((k) => fits(k, scale)) ?? 'A0';
    if (!fits(size, scale)) {
      const bigger = Object.keys(FRAME_SIZES).find((k) => fits(k, scale));
      throw new Error(`The board (${bw.toFixed(1)} × ${bh.toFixed(1)} mm) does not fit on ${size} at ${scaleText(scale)}; ${bigger ? `use ${bigger}, ` : ''}a smaller scale or "fit".`);
    }
  }
  const page = FRAME_SIZES[size]!;
  const room = roomOf(size);
  const centre = { x: (room.minX + room.maxX) / 2, y: (room.minY + room.maxY) / 2 };

  interface Plan {
    title: string;
    layers: string[];
    drill?: boolean;
  }
  const plans: Plan[] = opts.combine ? (layers.length ? [{ title: layers.join(' + '), layers }] : []) : layers.map((l) => ({ title: l, layers: [l] }));
  const tools = opts.drillMap ? drillTools(shapes) : [];
  const mirrored = (p: Plan) => {
    if (opts.mirror === 'all') return true;
    if (opts.mirror === 'none') return false;
    const real = p.layers.filter((l) => l !== 'Edge.Cuts');
    return real.length > 0 && real.every((l) => l.startsWith('B.'));
  };
  // The drill list stands left of the title block; a long one gets a page of its own.
  const strip = { x: FRAME_MARGIN + 3, y: page.y - FRAME_MARGIN - TITLE_BLOCK.y + 1, w: page.x - 2 * FRAME_MARGIN - TITLE_BLOCK.x - 6 };
  const inStrip = frame ? Math.floor(strip.w / COL) * Math.floor((TITLE_BLOCK.y - 7) / ROW - 1) : 0;
  const listApart = tools.length > inStrip;
  if (opts.drillMap) plans.push({ title: 'Drill map', layers: [], drill: true });
  const listCols = Math.max(1, Math.floor((page.x - 2 * FRAME_MARGIN - 6) / COL));
  const listRows = Math.floor((room.maxY - room.minY) / ROW) - 1;
  const listPages = opts.drillMap && listApart ? Math.ceil(tools.length / (listCols * listRows)) : 0;
  const total = plans.length + listPages;

  const base = titleFields(doc);
  if (!base.project && opts.project) base.project = shorten(opts.project, 90);
  const ink = (l: string) => (opts.mono ? '#000000' : inkOf(l));

  const pageOf = (title: string, no: number, prims: Prim[], extra: string[], ruler: boolean): SheetDrawing => {
    if (frame) {
      const inner = { minX: FRAME_MARGIN, minY: FRAME_MARGIN, maxX: page.x - FRAME_MARGIN, maxY: page.y - FRAME_MARGIN };
      const titleBlock = { minX: inner.maxX - TITLE_BLOCK.x, minY: inner.maxY - TITLE_BLOCK.y, maxX: inner.maxX, maxY: inner.maxY };
      const f: SheetFrame = { size, paper: { minX: 0, minY: 0, maxX: page.x, maxY: page.y }, inner, titleBlock, fields: { ...base, title: shorten([title, ...extra].join(' · '), 58), sheet: `${no} / ${total}` } };
      const g = titleBlockGraphics(f);
      prims.push({ k: 'path', pts: rect(inner), closed: true, w: 0.35, stroke: '#000000' }, { k: 'path', pts: rect(titleBlock), closed: true, w: 0.35, stroke: '#000000' });
      for (const [a, b] of g.lines) prims.push({ k: 'path', pts: [a, b], w: 0.18, stroke: '#000000' });
      for (const t of g.texts) prims.push({ k: 'text', text: t.text, at: t.at, size: t.kind === 'title' ? Math.min(t.size, (TITLE_BLOCK.x - 3) / Math.max(1, t.text.length * 0.6)) : t.size, color: t.kind === 'label' ? '#555555' : '#000000', align: 'left', base: 'top' });
      // A length to check a print with: printers like to "fit" a page.
      if (ruler && !fit) {
        const x = strip.x;
        const y = inner.maxY - 3;
        prims.push({ k: 'path', pts: [{ x, y: y - 1.5 }, { x, y }, { x: x + 50, y }, { x: x + 50, y: y - 1.5 }], w: 0.18, stroke: '#000000' });
        prims.push({ k: 'text', text: '50 mm on paper', at: { x: x + 52, y: y + 0.6 }, size: 2, color: '#000000', align: 'left', base: 'bottom' });
      }
    }
    return { name: title, view: { minX: 0, minY: 0, maxX: page.x, maxY: page.y }, page, bg: '#ffffff', prims };
  };

  const pages = plans.map((p, i) => {
    const flip = mirrored(p);
    const T = (q: Vec2): Vec2 => ({ x: centre.x + (q.x - mid.x) * scale * (flip ? -1 : 1), y: centre.y + (q.y - mid.y) * scale });
    const prims: Prim[] = [];
    const put = (items: ArtItem[], color: string) => {
      for (const a of items) {
        if (a.k === 'flash') prims.push({ k: 'circle', c: T(a.c), r: (a.d / 2) * scale, w: 0, stroke: null, fill: color });
        else if (a.k === 'stroke') prims.push({ k: 'path', pts: a.pts.map(T), ...(a.closed ? { closed: true } : {}), w: a.width * scale, stroke: color });
        else prims.push({ k: 'path', pts: a.rings[0]!.map(T), ...(a.rings.length > 1 ? { holes: a.rings.slice(1).map((r) => r.map(T)) } : {}), closed: true, w: 0, stroke: null, fill: color });
      }
    };
    // Bottom to top as seen; on a page of several layers pours are pale and lie under everything.
    const rank = (l: string) => (copper.includes(l) ? copper.length - copper.indexOf(l) : /\.(Mask|Paste)$/.test(l) ? 50 : 100);
    const order = [...p.layers].sort((a, b) => (flip ? -1 : 1) * (rank(a) - rank(b)) || p.layers.indexOf(a) - p.layers.indexOf(b));
    if (order.length > 1) {
      for (const l of order) put(art.get(l)!.filter((a) => a.k === 'region' && a.pour), opts.mono ? '#d9d9d9' : tint(ink(l), 0.3));
      for (const l of order) put(art.get(l)!.filter((a) => !(a.k === 'region' && a.pour)), ink(l));
    } else for (const l of order) put(art.get(l)!, ink(l));
    if (order.some((l) => copper.includes(l))) for (const h of [...holes.plated, ...holes.unplated]) prims.push({ k: 'path', pts: holeRing(h).map(T), closed: true, w: 0, stroke: null, fill: '#ffffff' });
    if (opts.outline !== false && !p.layers.includes('Edge.Cuts')) put(edge, '#000000');
    if (p.drill) {
      tools.forEach((t, k) => {
        for (const h of t.hits) {
          prims.push({ k: 'path', pts: holeRing(h).map(T), closed: true, w: 0.1, stroke: '#888888' });
          for (const m of drillMark(k, T(h.c), Math.min(2, Math.max(0.8, (t.d / 2) * scale)))) prims.push({ k: 'path', pts: m.pts, ...(m.closed ? { closed: true } : {}), w: 0.13, stroke: '#000000' });
        }
      });
      if (!listApart) drillList(prims, tools, 0, strip.x, strip.y, Math.floor((TITLE_BLOCK.y - 7) / ROW - 1));
    }
    return pageOf(p.title, i + 1, prims, [scaleText(scale), ...(flip ? ['mirrored'] : [])], true);
  });
  for (let i = 0; i < listPages; i++) {
    const prims: Prim[] = [];
    const n = listCols * listRows;
    drillList(prims, tools.slice(i * n, (i + 1) * n), i * n, room.minX, room.minY, listRows);
    pages.push(pageOf('Drill list', plans.length + i + 1, prims, [], false));
  }
  return pages;
}

/** Rows of mark, size, kind and count, in columns. */
function drillList(prims: Prim[], tools: DrillTool[], first: number, x: number, y: number, rows: number): void {
  const text = (t: string, tx: number, ty: number, color = '#000000') => prims.push({ k: 'text', text: t, at: { x: tx, y: ty }, size: 2, color, align: 'left', base: 'middle' });
  tools.forEach((t, i) => {
    const cx = x + Math.floor(i / rows) * COL;
    const row = i % rows;
    if (!row) for (const [t2, dx] of [['Drill', 5], ['Holes', 20], ['Slots', 30], ['Kind', 40]] as const) text(t2, cx + dx, y + ROW / 2, '#555555');
    const cy = y + ROW * (row + 1.5);
    for (const m of drillMark(first + i, { x: cx + 2, y: cy }, 0.9)) prims.push({ k: 'path', pts: m.pts, ...(m.closed ? { closed: true } : {}), w: 0.13, stroke: '#000000' });
    text(`${Number(t.d.toFixed(3))} mm`, cx + 5, cy);
    text(String(t.holes), cx + 20, cy);
    text(String(t.slots), cx + 30, cy);
    text(t.plated ? 'plated' : 'not plated', cx + 40, cy);
  });
}

const shorten = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

/** "1:1", "2:1" (twice as large), "1:2" (half). */
export const scaleText = (s: number) => (s >= 1 ? `${Number(s.toFixed(2))}:1` : `1:${Number((1 / s).toFixed(2))}`);

/** Title block fields shared with the schematic: those of its first framed sheet, or the project's name. */
function titleFields(doc: Doc): Omit<SheetFrame['fields'], 'title' | 'sheet'> {
  for (const s of allSheets(doc)) {
    const f = sheetFrame(doc, s);
    if (f) return { project: f.fields.project, revision: f.fields.revision, date: f.fields.date, author: f.fields.author };
  }
  return { project: typeof doc.meta.projectName === 'string' ? doc.meta.projectName : '', revision: '1', date: '', author: '' };
}

export function boardPdf(doc: Doc, engine: StyleEngine, layerNames: string[], opts: BoardPaperOptions & { title?: string }): Uint8Array {
  return drawingsToPdf(boardPages(doc, engine, layerNames, opts), { title: opts.title ?? 'Board' });
}

export function boardSvgs(doc: Doc, engine: StyleEngine, layerNames: string[], opts: BoardPaperOptions): { page: string; svg: string }[] {
  return boardPages(doc, engine, layerNames, opts).map((d) => ({ page: d.name, svg: drawingToSvg(d) }));
}
