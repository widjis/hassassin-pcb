/**
 * A picture of the board or of a schematic sheet for an agent (docs/10-agent-eyes.md, E6), drawn without a
 * browser from the display lists that also make the Gerbers and the PDFs. It has a ruler in the coordinates the
 * tools use, and numbered marks whose meaning comes back as text, so what is seen can be named.
 */
import {
  allSheets, boardOutline, collectCopper, collectHoles, CommentView, commentThreads, componentExtent, computeRatsnest, displayRef, emptyBox, exportSheets, growBox, isBroken, layerArt, place, reasonFigures,
  reasonStates, runDrc, runErc, sheetDrawing, sheetPath, symbolFrame, symToSheet, textStrokes, boxValid, toBase64, type ArtItem, type BBox, type DocNode, type SheetDrawing, type Vec2,
} from '@hassassin/core';
import { encodePng } from './png.ts';
import type { Project } from './project.ts';
import { Raster } from './raster.ts';

/** What agents take without making it smaller themselves. */
export const MAX_PICTURE = 1568;
const LEFT = 46, TOP = 22, RIGHT = 8, BOTTOM = 8;
const COLOUR = {
  back: '#0d1117', board: '#17231c', edge: '#f2d14b', ruler: '#8b949e', grid: '#30363d', rats: '#e6edf3', label: '#ffffff', shade: '#0d1117',
  top: '#d0553d', topPad: '#ffb454', bottom: '#3f7fd6', bottomPad: '#8fc1ff', silk: '#e8e8e8', silkBack: '#b7a1e0', other: '#7ccf8a', hole: '#05070a', holeRing: '#6e7681',
  inner: ['#5aa845', '#c9a02d', '#9a63c4', '#36ab95', '#c45c81', '#7488d0'],
  check: '#ff4d4f', comment: '#2f81f7', reason: '#f0883e',
};

export interface Picture { mimeType: 'image/png'; data: string }
/** A tool's answer, and the picture in it apart: a picture is not text. */
export function splitPicture(out: unknown): { rest: unknown; picture?: Picture } {
  const p = (out as { picture?: Picture } | null)?.picture;
  if (!p || p.mimeType !== 'image/png' || typeof p.data !== 'string') return { rest: out };
  const { picture, ...rest } = out as { picture: Picture };
  return { rest, picture };
}

export interface ViewOptions {
  sheet?: string;
  refs?: DocNode[];
  /** Room round the parts, mm. */
  around?: number;
  area?: { x0: number; y0: number; x1: number; y1: number };
  layers?: string[];
  below?: boolean;
  ratsnest?: boolean;
  references?: boolean;
  marks?: boolean;
  width?: number;
}
interface Mark { kind: 'check' | 'comment' | 'reason'; text: string; at: Vec2 }

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The ground of a picture: pixels, the place of the area in them, ruler and texts. */
class Sheet {
  readonly k: number;
  readonly pic: Raster;
  private box: BBox;
  private flip: boolean;
  constructor(box: BBox, size: number, back: string, flip = false) {
    const bw = Math.max(box.maxX - box.minX, 0.1), bh = Math.max(box.maxY - box.minY, 0.1);
    this.k = Math.min((size - LEFT - RIGHT) / bw, (size - TOP - BOTTOM) / bh);
    this.box = box;
    this.flip = flip;
    this.pic = new Raster(Math.round(bw * this.k) + LEFT + RIGHT, Math.round(bh * this.k) + TOP + BOTTOM, back);
  }
  at = (p: Vec2): Vec2 => ({ x: LEFT + (this.flip ? this.box.maxX - p.x : p.x - this.box.minX) * this.k, y: TOP + (p.y - this.box.minY) * this.k });
  inside = (p: Vec2) => p.x >= this.box.minX && p.x <= this.box.maxX && p.y >= this.box.minY && p.y <= this.box.maxY;
  art(items: ArtItem[]): Raster {
    for (const a of items) {
      if (a.k === 'region') this.pic.area(a.rings.map((r) => r.map(this.at)));
      else if (a.k === 'flash') this.pic.disc(this.at(a.c), Math.max(0.7, (a.d / 2) * this.k));
      else this.pic.line(a.pts.map(this.at), a.width * this.k, a.closed);
    }
    return this.pic;
  }
  /** Words in the picture itself, `size` pixels high, on a dark line round them. */
  text(t: string, at: Vec2, size: number, colour: string, justify: 'left' | 'center' | 'right' = 'center', shade: string | null = null): void {
    const strokes = textStrokes(t, { pos: at, size, rot: 0, justify });
    if (shade) {
      for (const s of strokes) this.pic.line(s, size * 0.16 + 3);
      this.pic.paint(shade, 0.85);
    }
    for (const s of strokes) this.pic.line(s, Math.max(1.2, size * 0.16));
    this.pic.paint(colour);
  }
  ruler(colour: string, grid: string): number {
    const { pic, box, k } = this;
    // The margin hides what reached over the edge of the area.
    for (const [x, y, w, h] of [[0, 0, pic.w, TOP], [0, 0, LEFT, pic.h], [pic.w - RIGHT, 0, RIGHT, pic.h], [0, pic.h - BOTTOM, pic.w, BOTTOM]] as const) pic.area([[{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]]);
    pic.paint(grid);
    const step = [0.5, 1, 2, 5, 10, 20, 50, 100, 200].find((s) => s * k >= 70) ?? 500;
    const digits = step < 1 ? 1 : 0;
    for (let v = Math.ceil(box.minX / step) * step; v <= box.maxX + 1e-9; v += step) {
      const x = this.at({ x: v, y: 0 }).x;
      pic.line([{ x, y: TOP - 5 }, { x, y: TOP }], 1).paint(colour);
      if (x > LEFT + 8 && x < pic.w - 16) this.text(v.toFixed(digits), { x, y: 9 }, 9, colour);
    }
    for (let v = Math.ceil(box.minY / step) * step; v <= box.maxY + 1e-9; v += step) {
      const y = this.at({ x: 0, y: v }).y;
      pic.line([{ x: LEFT - 5, y }, { x: LEFT, y }], 1).paint(colour);
      if (y > TOP + 6 && y < pic.h - 6) this.text(v.toFixed(digits), { x: LEFT - 8, y }, 9, colour, 'right');
    }
    return step;
  }
  /** Numbered marks; the list says what each number is. */
  marks(list: Mark[]) {
    const seen = list.filter((m) => this.inside(m.at));
    const shown = seen.slice(0, 40);
    // Each mark at its place, or on the nearest free spot round it with a line to where it belongs.
    const placed: Vec2[] = [];
    const free = (q: Vec2) => q.x > LEFT + 11 && q.x < this.pic.w - 19 && q.y > TOP + 11 && q.y < this.pic.h - 19 && !placed.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 21);
    for (const m of shown) {
      const p = this.at(m.at);
      let q = p;
      for (let ring = 1; !free(q) && ring < 12; ring++) for (let a = 0; a < ring * 6 && !free(q); a++) q = { x: p.x + Math.cos((a / (ring * 6)) * 2 * Math.PI) * ring * 22, y: p.y + Math.sin((a / (ring * 6)) * 2 * Math.PI) * ring * 22 };
      placed.push(q);
      if (q !== p) this.pic.line([p, q], 1.5).paint(COLOUR[m.kind]);
    }
    const out = shown.map((m, i) => {
      const q = placed[i]!;
      this.pic.disc(q, 11).paint('#ffffff');
      this.pic.disc(q, 9.5).paint(COLOUR[m.kind]);
      this.text(String(i + 1), q, i > 8 ? 7 : 9, '#ffffff');
      return { mark: i + 1, kind: m.kind, text: m.text, at: { x: r2(m.at.x), y: r2(m.at.y) }, pixel: { x: Math.round(q.x), y: Math.round(q.y) } };
    });
    return { marks: out, ...(seen.length > shown.length ? { marksLeftOut: seen.length - shown.length } : {}) };
  }
  async done(extra: Record<string, unknown>) {
    const { pic, box, k } = this;
    return {
      ...extra,
      area: { x0: r2(box.minX), y0: r2(box.minY), x1: r2(box.maxX), y1: r2(box.maxY) }, pixelsPerMm: r2(k), size: { width: pic.w, height: pic.h },
      picture: { mimeType: 'image/png', data: toBase64(await encodePng(pic.w, pic.h, pic.data)) } satisfies Picture,
    };
  }
}

const grown = (b: BBox, by: number): BBox => ({ minX: b.minX - by, minY: b.minY - by, maxX: b.maxX + by, maxY: b.maxY + by });
const boxOf = (a: NonNullable<ViewOptions['area']>): BBox => ({ minX: Math.min(a.x0, a.x1), minY: Math.min(a.y0, a.y1), maxX: Math.max(a.x0, a.x1), maxY: Math.max(a.y0, a.y1) });
const sizeOf = (o: ViewOptions) => Math.min(MAX_PICTURE, Math.max(300, Math.round(o.width ?? 1200)));

const threadsAt = (p: Project, space: 'layout' | 'schematic', sheet?: string): Mark[] => {
  const view = new CommentView(p.doc, p.engine, p.copper);
  return commentThreads(p.doc).flatMap((t, i) => (t.props.resolved ? [] : view.state(t).places.filter((x) => x.space === space && (!sheet || x.sheet === sheet)).map((x): Mark => ({ kind: 'comment', text: `comment ${i + 1}: ${String(t.props.text ?? '').slice(0, 160)}`, at: x }))));
};

export async function viewBoard(p: Project, o: ViewOptions) {
  const { doc, engine, copper } = p;
  const extents = [...doc.nodes.values()].filter((n) => n.type === 'element').flatMap((el) => {
    const at = engine.get(el.uid, 'position')?.value as Vec2 | undefined;
    if (!at) return [];
    const e = componentExtent(doc, engine, el, copper);
    return [{ el, back: engine.get(el.uid, 'side')?.value === 'bottom', box: { minX: at.x + e.minX, minY: at.y + e.minY, maxX: at.x + e.maxX, maxY: at.y + e.maxY } }];
  });
  const shapes = collectCopper(doc, engine, copper);
  const outline = boardOutline(doc, engine);
  let box = emptyBox();
  if (o.area) box = boxOf(o.area);
  else {
    const chosen = o.refs?.length ? extents.filter((e) => o.refs!.includes(e.el)) : extents;
    for (const e of chosen) (growBox(box, e.box.minX, e.box.minY), growBox(box, e.box.maxX, e.box.maxY));
    if (!o.refs?.length) for (const l of outline.loops) for (const q of l) growBox(box, q.x, q.y);
    if (!boxValid(box)) throw new Error('There is nothing on the board to show yet.');
    box = grown(box, o.refs?.length ? (o.around ?? 5) : 2);
  }
  const s = new Sheet(box, sizeOf(o), COLOUR.back, o.below);
  if (outline.loops.length) s.art([{ k: 'region', rings: outline.loops }]).paint(COLOUR.board);

  const near = o.below ? 'B' : 'F';
  const layers = o.layers ?? [...copper, `${near}.SilkS`, 'Edge.Cuts'];
  // Far side first, what the eye is on last.
  const depth = (l: string) => (l === 'Edge.Cuts' ? 90 : copper.includes(l) ? (o.below ? copper.indexOf(l) : copper.length - copper.indexOf(l)) : l.startsWith(`${near}.`) ? 60 : 40);
  const colourOf = (l: string) => {
    if (l === 'Edge.Cuts') return COLOUR.edge;
    if (l === copper[0]) return COLOUR.top;
    if (l === copper[copper.length - 1]) return COLOUR.bottom;
    if (copper.includes(l)) return COLOUR.inner[(copper.indexOf(l) - 1) % COLOUR.inner.length]!;
    return l === 'F.SilkS' ? COLOUR.silk : l === 'B.SilkS' ? COLOUR.silkBack : COLOUR.other;
  };
  for (const l of [...layers].sort((a, b) => depth(a) - depth(b))) {
    const art = layerArt(doc, engine, shapes, l, copper);
    const c = colourOf(l);
    s.art(art.filter((a) => a.k === 'region' && a.pour)).paint(c, 0.3);
    s.art(art.filter((a) => !(a.k === 'region' && a.pour))).paint(c, copper.includes(l) && !l.startsWith(near) ? 0.7 : 1);
    if (l === copper[0] || l === copper[copper.length - 1]) s.art(shapes.filter((x) => x.layer === l && x.kind === 'pad').flatMap((x): ArtItem[] => x.areas.map((a) => ({ k: 'region', rings: [a[0]!] })))).paint(l === copper[0] ? COLOUR.topPad : COLOUR.bottomPad, l.startsWith(near) ? 1 : 0.7);
  }
  if (layers.some((l) => copper.includes(l))) {
    const { plated, unplated } = collectHoles(shapes);
    const hole = (h: (typeof plated)[number]): ArtItem => {
      const d = Math.min(h.size.x, h.size.y);
      const along = { x: (h.size.x - d) / 2, y: (h.size.y - d) / 2 };
      return d === Math.max(h.size.x, h.size.y) ? { k: 'flash', c: h.c, d } : { k: 'stroke', pts: [place({ x: -along.x, y: -along.y }, h.c, h.rot), place(along, h.c, h.rot)], width: d };
    };
    s.art([...plated, ...unplated].map(hole).map((a) => (a.k === 'flash' ? { ...a, d: a.d + 2 / s.k } : a.k === 'stroke' ? { ...a, width: a.width + 2 / s.k } : a))).paint(COLOUR.holeRing);
    s.art([...plated, ...unplated].map(hole)).paint(COLOUR.hole);
  }
  const rats = computeRatsnest(doc, engine, copper).lines;
  if (o.ratsnest !== false) for (const l of rats) s.pic.line([s.at(l.a), s.at(l.b)], 1);
  s.pic.paint(COLOUR.rats, 0.8);

  // Names of the parts: at the middle, else beside the part, and left out rather than on top of another.
  const taken: BBox[] = [];
  const unnamed: string[] = [];
  const inView = extents.filter((e) => e.box.maxX >= box.minX && e.box.minX <= box.maxX && e.box.maxY >= box.minY && e.box.minY <= box.maxY);
  if (o.references !== false)
    for (const e of [...inView].sort((a, b) => Number(a.back) - Number(b.back) || (b.box.maxX - b.box.minX) * (b.box.maxY - b.box.minY) - (a.box.maxX - a.box.minX) * (a.box.maxY - a.box.minY))) {
      const a = s.at({ x: e.box.minX, y: e.box.minY }), b = s.at({ x: e.box.maxX, y: e.box.maxY });
      const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const h = 10, w = e.el.name.length * h;
      const side = Math.abs(b.x - a.x) / 2 + w / 2 + 2;
      const spots = [c, { x: c.x, y: a.y - 8 }, { x: c.x, y: b.y + 8 }, { x: c.x + side, y: c.y }, { x: c.x - side, y: c.y }];
      const spot = spots.map((q) => ({ q, b: { minX: q.x - w / 2, maxX: q.x + w / 2, minY: q.y - h / 2 - 2, maxY: q.y + h / 2 + 2 } })).find(({ b: r }) => r.minX > LEFT && r.maxX < s.pic.w - RIGHT && r.minY > TOP && r.maxY < s.pic.h - BOTTOM && !taken.some((t) => t.minX < r.maxX && t.maxX > r.minX && t.minY < r.maxY && t.maxY > r.minY));
      if (!spot) unnamed.push(e.el.name);
      else {
        taken.push(spot.b);
        s.text(e.el.name, spot.q, h, e.back ? COLOUR.bottomPad : COLOUR.label, 'center', COLOUR.shade);
      }
    }
  const step = s.ruler(COLOUR.ruler, COLOUR.back);
  let marked = {};
  if (o.marks !== false) {
    const checks = runDrc(doc, engine, copper).violations.filter((v) => v.severity === 'error' && v.kind !== 'unrouted');
    marked = s.marks([
      ...checks.map((v): Mark => ({ kind: 'check', text: v.message, at: v.at })),
      ...reasonStates(doc, engine, copper).filter(isBroken).flatMap((r): Mark[] => {
        const at = engine.get(r.el.uid, 'position')?.value as Vec2 | undefined;
        return at ? [{ kind: 'reason', text: `${r.el.name}: ${r.reason.text}, ${reasonFigures(r)}`, at }] : [];
      }),
      ...threadsAt(p, 'layout'),
    ]);
  }
  return s.done({
    view: o.below ? 'board seen from below (x runs right to left)' : 'board seen from above', layers, rulerStep: `${step} mm`, unrouted: rats.length,
    parts: inView.slice(0, 120).map((e) => ({ ref: e.el.name, side: e.back ? 'bottom' : 'top', box: [e.box.minX, e.box.minY, e.box.maxX, e.box.maxY].map(r2) })),
    ...(unnamed.length && o.references !== false ? { nameNotDrawn: unnamed } : {}), ...marked,
    colours: 'top copper red with orange pads, bottom copper blue with light blue pads, pours faint, outline yellow, silkscreen white, missing connections thin white lines; marks: red check, blue comment, orange reason that no longer holds',
  });
}

export async function viewSheet(p: Project, o: ViewOptions) {
  const { doc, engine } = p;
  const found = o.sheet ? exportSheets(doc, o.sheet) : allSheets(doc);
  const symbols = [...doc.nodes.values()].filter((n) => n.type === 'symbol');
  const refs = new Set((o.refs ?? []).map((r) => r.name));
  const up = (n: DocNode) => {
    for (let q: DocNode | undefined = n; q; q = q.parent ? doc.nodes.get(q.parent) : undefined) if (q.type === 'sheet') return q;
    return undefined;
  };
  const chosen = symbols.filter((n) => refs.has(String(n.props.ref ?? n.name)));
  const sheet = found[0];
  if (!sheet) throw new Error('The project has no schematic.');
  const d: SheetDrawing = sheetDrawing(doc, engine, sheet, { theme: 'light' });
  const pinBox = (n: DocNode) => {
    const b = emptyBox();
    const f = symbolFrame(engine, n.uid);
    growBox(b, f.origin.x, f.origin.y);
    for (const u of n.children) {
      const v = engine.get(u, 'position')?.value as Vec2 | undefined;
      if (v && doc.nodes.get(u)?.type === 'pin') {
        const q = symToSheet(f, v);
        growBox(b, q.x, q.y);
      }
    }
    return b;
  };
  let box: BBox = d.view;
  if (o.area) box = boxOf(o.area);
  else if (refs.size) {
    const here = chosen.filter((n) => up(n) === sheet);
    if (!here.length) throw new Error(`${[...refs].join(', ')} is not on sheet ${sheetPath(doc, sheet)}.`);
    box = emptyBox();
    for (const n of here) {
      const b = pinBox(n);
      (growBox(box, b.minX, b.minY), growBox(box, b.maxX, b.maxY));
    }
    box = grown(box, o.around ?? 12);
  }
  const s = new Sheet(box, sizeOf(o), d.bg);
  const { pic } = s;
  for (const q of d.prims) {
    if (q.k === 'path') {
      const pts = q.pts.map(s.at);
      if (q.fill && (q.closed || q.holes)) pic.area([pts, ...(q.holes ?? []).map((r) => r.map(s.at))]).paint(q.fill);
      if (!q.stroke || !(q.w > 0) || q.holes?.length) continue;
      if (q.dash) {
        const loop = q.closed ? [...pts, pts[0]!] : pts;
        const on = Math.max(3, q.dash[0]! * s.k), off = Math.max(3, (q.dash[1] ?? q.dash[0]!) * s.k);
        for (let i = 0; i + 1 < loop.length; i++) {
          const a = loop[i]!, b = loop[i + 1]!, l = Math.hypot(b.x - a.x, b.y - a.y);
          for (let t = 0; t < l; t += on + off) {
            const e = Math.min(l, t + on);
            pic.line([{ x: a.x + ((b.x - a.x) * t) / l, y: a.y + ((b.y - a.y) * t) / l }, { x: a.x + ((b.x - a.x) * e) / l, y: a.y + ((b.y - a.y) * e) / l }], q.w * s.k);
          }
        }
      } else pic.line(pts, q.w * s.k, q.closed);
      pic.paint(q.stroke);
    } else if (q.k === 'circle') {
      const c = s.at(q.c);
      if (q.fill) pic.disc(c, q.r * s.k).paint(q.fill);
      const n = Math.max(12, Math.ceil(q.r * s.k * 2));
      if (q.stroke && q.w > 0) pic.line(Array.from({ length: n }, (_, i) => ({ x: c.x + Math.cos((i / n) * 2 * Math.PI) * q.r * s.k, y: c.y + Math.sin((i / n) * 2 * Math.PI) * q.r * s.k })), q.w * s.k, true).paint(q.stroke);
    } else {
      // Capitals are 0.6 em high here, so that a character is as wide as in the exports.
      const cap = q.size * 0.6 * s.k, c = s.at(q.at);
      s.text(q.text, { x: c.x, y: c.y + (q.base === 'top' ? cap * 0.8 : q.base === 'bottom' ? -cap * 0.8 : 0) }, cap, q.color, q.align);
    }
  }
  const step = s.ruler('#57606a', '#eaeef2');
  let marked = {};
  if (o.marks !== false) marked = s.marks([...runErc(doc, engine).violations.filter((v) => v.severity === 'error' && v.sheet === sheet.uid).map((v): Mark => ({ kind: 'check', text: v.message, at: v.at })), ...threadsAt(p, 'schematic', sheet.uid)]);
  const cap = 1.27 * 0.6 * s.k;
  return s.done({
    view: `schematic sheet ${sheetPath(doc, sheet)}`, rulerStep: `${step} mm`,
    ...(allSheets(doc).length > 1 ? { sheets: allSheets(doc).map((x) => sheetPath(doc, x)) } : {}),
    parts: symbols.filter((n) => !n.props.power && up(n) === sheet).flatMap((n) => {
      const b = pinBox(n);
      return b.maxX >= box.minX && b.minX <= box.maxX && b.maxY >= box.minY && b.minY <= box.maxY ? [{ ref: displayRef(doc, n), box: [b.minX, b.minY, b.maxX, b.maxY].map(r2) }] : [];
    }).slice(0, 120),
    ...(cap < 6 ? { note: 'Small texts cannot be read at this scale: give refs or an area to come closer.' } : {}), ...marked,
  });
}
