/**
 * Editing a footprint by hand (docs/09-kicad-basics.md, K8): the operations behind the footprint editor, as
 * pure functions on a `FootprintSpec` (each returns a changed copy, so an editor keeps its undo as a list of
 * specs), the checks of the drawing, reading a footprint back from a part on the board, and the ops that save
 * it: into the project, onto the placed copies the user chose, with verified parts back to "proposed".
 *
 * Coordinates are footprint-local millimetres, y down, seen from the top. Values are kept on 1 µm.
 */
import type { ModelRef } from './models3d.ts';
import type { Op } from './commands.ts';
import { mirrorRuleToOtherSide } from './boardEdit.ts';
import { footprintNodes, type FootprintSpec, type FpGraphic, type FpKeepout, type FpPad, type PadKind, type PadShape } from './footprints.ts';
import { arcPoints, boxValid, circleFrom3, distToSegment, emptyBox, growBox, padOutline, place, pointInPolygon, segSegDist, type BBox } from './geom.ts';
import { KEEPOUT_KINDS, type KeepoutKind } from './keepout.ts';
import type { Doc, DocNode, RuleValue, Vec2 } from './model.ts';
import { fpKey, projectParts } from './parts.ts';
import { partStatusOf, verificationOps } from './partStatus.ts';
import { textStrokes } from './strokeFont.ts';
import type { StyleEngine } from './style.ts';

/** One thing in a footprint: pad, graphic (lines, texts …) or keep-out, by its place in the list. */
export type FpItem = `${'p' | 'g' | 'k'}${number}`;

const um = (n: number) => {
  const r = Math.round(n * 1000) / 1000;
  return r === 0 ? 0 : r;
};
const um2 = (p: Vec2): Vec2 => ({ x: um(p.x), y: um(p.y) });
const turn360 = (a: number) => um(((a % 360) + 360) % 360);
const kindOf = (id: FpItem) => id[0] as 'p' | 'g' | 'k';
const indexOf = (id: FpItem) => Number(id.slice(1));

export function footprintItems(fp: FootprintSpec): FpItem[] {
  return [...fp.pads.map((_, i) => `p${i}` as FpItem), ...fp.graphics.map((_, i) => `g${i}` as FpItem), ...(fp.keepouts ?? []).map((_, i) => `k${i}` as FpItem)];
}

const padAt = (fp: FootprintSpec, id: FpItem) => (kindOf(id) === 'p' ? fp.pads[indexOf(id)] : undefined);
const graphicAt = (fp: FootprintSpec, id: FpItem) => (kindOf(id) === 'g' ? fp.graphics[indexOf(id)] : undefined);
const keepoutAt = (fp: FootprintSpec, id: FpItem) => (kindOf(id) === 'k' ? fp.keepouts?.[indexOf(id)] : undefined);

/** Width and height of a pad's hole, or null. */
export function padHole(p: FpPad): Vec2 | null {
  if (p.drill === undefined) return null;
  const d = typeof p.drill === 'number' ? { x: p.drill, y: p.drill } : p.drill;
  return d.x > 0 && d.y > 0 ? d : null;
}

/** A pad's copper outline in footprint coordinates. */
export function fpPadOutline(p: FpPad): Vec2[] {
  const ring = p.shape === 'custom' && p.points && p.points.length >= 3 ? p.points : padOutline(p.shape, p.size, p.cornerRatio ?? 0.25);
  return ring.map((q) => place(q, p.at, p.rot ?? 0));
}

/** The outline of a pad's hole (a slot has round ends) in footprint coordinates. */
export function fpHoleOutline(p: FpPad): Vec2[] | null {
  const d = padHole(p);
  return d && padOutline('oval', d, 0).map((q) => place(q, p.at, p.rot ?? 0));
}

/** A graphic as centre lines, whether they close, and the pen's width. */
export function graphicPath(g: FpGraphic, ref = 'REF**', value = 'VALUE'): { lines: Vec2[][]; closed: boolean; w: number } {
  switch (g.kind) {
    case 'line':
      return { lines: [[g.a, g.b]], closed: false, w: g.w };
    case 'rect':
      return { lines: [[g.a, { x: g.b.x, y: g.a.y }, g.b, { x: g.a.x, y: g.b.y }]], closed: true, w: g.w };
    case 'circle':
      return { lines: [Array.from({ length: 48 }, (_, i) => ({ x: g.c.x + Math.cos((i / 24) * Math.PI) * g.r, y: g.c.y + Math.sin((i / 24) * Math.PI) * g.r }))], closed: true, w: g.w };
    case 'arc':
      return { lines: [arcPoints(g.s, g.m, g.e)], closed: false, w: g.w };
    case 'poly':
      return { lines: [g.pts], closed: true, w: g.w };
    case 'text':
      return { lines: textStrokes(footprintText(g.text, ref, value), { pos: g.at, size: g.size, rot: g.rot ?? 0, mirror: g.layer.startsWith('B.'), upright: true }), closed: false, w: g.size * 0.15 };
  }
}

/** The text as drawn: `%R` is the part's reference, `%V` its value. */
export const footprintText = (text: string, ref: string, value: string) => text.replace(/%R|\$\{REFERENCE\}|REF\*\*/g, ref).replace(/%V|\$\{VALUE\}/g, value);

const segmentsOf = (path: { lines: Vec2[][]; closed: boolean }): [Vec2, Vec2][] =>
  path.lines.flatMap((l) => {
    const out: [Vec2, Vec2][] = [];
    for (let i = 0; i + 1 < l.length; i++) out.push([l[i]!, l[i + 1]!]);
    if (path.closed && l.length > 2) out.push([l.at(-1)!, l[0]!]);
    if (l.length === 1) out.push([l[0]!, l[0]!]);
    return out;
  });

const boxOf = (pts: Vec2[], pad = 0): BBox => {
  const b = emptyBox();
  for (const p of pts) growBox(b, p.x, p.y, pad);
  return b;
};

/** Extent of one item, pen width included. */
export function footprintItemBox(fp: FootprintSpec, id: FpItem): BBox {
  const p = padAt(fp, id);
  if (p) return boxOf([...fpPadOutline(p), ...(fpHoleOutline(p) ?? [])]);
  const g = graphicAt(fp, id);
  if (g) {
    const path = graphicPath(g);
    const b = boxOf(path.lines.flat(), path.w / 2);
    if (g.kind === 'text' && !boxValid(b)) growBox(b, g.at.x, g.at.y, g.size / 2);
    return b;
  }
  return boxOf(keepoutAt(fp, id)?.points ?? []);
}

/** The items under a point, the smallest first; `tol` is how far beside a line still counts. */
export function footprintItemsAt(fp: FootprintSpec, at: Vec2, tol: number, visible: (id: FpItem) => boolean = () => true): FpItem[] {
  const hits: { id: FpItem; area: number }[] = [];
  for (const id of footprintItems(fp)) {
    if (!visible(id)) continue;
    const b = footprintItemBox(fp, id);
    if (at.x < b.minX - tol || at.x > b.maxX + tol || at.y < b.minY - tol || at.y > b.maxY + tol) continue;
    const p = padAt(fp, id);
    const g = graphicAt(fp, id);
    let hit: boolean;
    if (p) hit = pointInPolygon(at, fpPadOutline(p)) || pointInPolygon(at, fpHoleOutline(p) ?? []);
    else if (g?.kind === 'text') hit = true;
    else {
      const path = g ? graphicPath(g) : { lines: [keepoutAt(fp, id)!.points], closed: true, w: 0 };
      hit = segmentsOf(path).some(([a, c]) => distToSegment(at, a, c) <= path.w / 2 + tol) || (!!g && 'fill' in g && !!g.fill && pointInPolygon(at, path.lines[0]!));
    }
    if (hit) hits.push({ id, area: (b.maxX - b.minX) * (b.maxY - b.minY) });
  }
  return hits.sort((a, b) => a.area - b.area).map((x) => x.id);
}

/** The items that lie completely inside a box. */
export function footprintItemsIn(fp: FootprintSpec, box: BBox, visible: (id: FpItem) => boolean = () => true): FpItem[] {
  return footprintItems(fp).filter((id) => {
    if (!visible(id)) return false;
    const b = footprintItemBox(fp, id);
    return boxValid(b) && b.minX >= box.minX && b.minY >= box.minY && b.maxX <= box.maxX && b.maxY <= box.maxY;
  });
}

// ------------------------------------------------------------------ changing

function mapItems(fp: FootprintSpec, ids: Iterable<FpItem>, f: { pad?: (p: FpPad) => FpPad; graphic?: (g: FpGraphic) => FpGraphic; keepout?: (k: FpKeepout) => FpKeepout }): FootprintSpec {
  const set = new Set(ids);
  return {
    ...fp,
    pads: fp.pads.map((p, i) => (f.pad && set.has(`p${i}`) ? f.pad(p) : p)),
    graphics: fp.graphics.map((g, i) => (f.graphic && set.has(`g${i}`) ? f.graphic(g) : g)),
    ...(fp.keepouts ? { keepouts: fp.keepouts.map((k, i) => (f.keepout && set.has(`k${i}`) ? f.keepout(k) : k)) } : {}),
  };
}

function mapPoints(g: FpGraphic, f: (p: Vec2) => Vec2): FpGraphic {
  switch (g.kind) {
    case 'line':
      return { ...g, a: f(g.a), b: f(g.b) };
    case 'rect':
      return { ...g, a: f(g.a), b: f(g.b) };
    case 'circle':
      return { ...g, c: f(g.c) };
    case 'arc':
      return { ...g, s: f(g.s), m: f(g.m), e: f(g.e) };
    case 'poly':
      return { ...g, pts: g.pts.map(f) };
    case 'text':
      return { ...g, at: f(g.at) };
  }
}

export function moveFootprintItems(fp: FootprintSpec, ids: Iterable<FpItem>, d: Vec2): FootprintSpec {
  const f = (p: Vec2) => um2({ x: p.x + d.x, y: p.y + d.y });
  return mapItems(fp, ids, { pad: (p) => ({ ...p, at: f(p.at) }), graphic: (g) => mapPoints(g, f), keepout: (k) => ({ ...k, points: k.points.map(f) }) });
}

/** Turn items about a point; positive is counter-clockwise on screen. */
export function rotateFootprintItems(fp: FootprintSpec, ids: Iterable<FpItem>, deg: number, about: Vec2): FootprintSpec {
  const f = (p: Vec2) => um2(place({ x: p.x - about.x, y: p.y - about.y }, about, deg));
  return mapItems(fp, ids, {
    pad: (p) => ({ ...p, at: f(p.at), rot: turn360((p.rot ?? 0) + deg) }),
    graphic: (g) => {
      // A rectangle stays one only while its sides are upright.
      if (g.kind === 'rect' && deg % 90 !== 0) return { kind: 'poly', layer: g.layer, w: g.w, pts: graphicPath(g).lines[0]!.map(f), ...(g.fill ? { fill: true } : {}) };
      const m = mapPoints(g, f);
      return m.kind === 'text' ? { ...m, rot: turn360((m.rot ?? 0) + deg) } : m;
    },
    keepout: (k) => ({ ...k, points: k.points.map(f) }),
  });
}

export function removeFootprintItems(fp: FootprintSpec, ids: Iterable<FpItem>): FootprintSpec {
  const set = new Set(ids);
  const keepouts = (fp.keepouts ?? []).filter((_, i) => !set.has(`k${i}`));
  const out: FootprintSpec = { ...fp, pads: fp.pads.filter((_, i) => !set.has(`p${i}`)), graphics: fp.graphics.filter((_, i) => !set.has(`g${i}`)) };
  if (keepouts.length) out.keepouts = keepouts;
  else delete out.keepouts;
  return out;
}

export interface FpClip {
  pads: FpPad[];
  graphics: FpGraphic[];
  keepouts: FpKeepout[];
}

export function copyFootprintItems(fp: FootprintSpec, ids: Iterable<FpItem>): FpClip {
  const set = new Set(ids);
  return structuredClone({ pads: fp.pads.filter((_, i) => set.has(`p${i}`)), graphics: fp.graphics.filter((_, i) => set.has(`g${i}`)), keepouts: (fp.keepouts ?? []).filter((_, i) => set.has(`k${i}`)) });
}

/** Add items; returns the changed footprint and the ids of what was added. */
export function addFootprintItems(fp: FootprintSpec, clip: Partial<FpClip>): { fp: FootprintSpec; ids: FpItem[] } {
  const c = structuredClone({ pads: clip.pads ?? [], graphics: clip.graphics ?? [], keepouts: clip.keepouts ?? [] });
  const ids = [
    ...c.pads.map((_, i) => `p${fp.pads.length + i}` as FpItem),
    ...c.graphics.map((_, i) => `g${fp.graphics.length + i}` as FpItem),
    ...c.keepouts.map((_, i) => `k${(fp.keepouts?.length ?? 0) + i}` as FpItem),
  ];
  const keepouts = [...(fp.keepouts ?? []), ...c.keepouts];
  return { fp: { ...fp, pads: [...fp.pads, ...c.pads], graphics: [...fp.graphics, ...c.graphics], ...(keepouts.length ? { keepouts } : {}) }, ids };
}

/** "7" + 1 → "8", "B8" − 1 → "B7"; a name without a number stays as it is. */
export function stepPadNumber(number: string, by: number): string {
  const m = /^(.*?)(\d+)$/.exec(number);
  return m ? `${m[1]}${Math.max(0, Number(m[2]) + by)}` : number;
}

/** The number for the next pad: one after the last pad's, or the first free one above it. */
export function nextPadNumber(fp: FootprintSpec): string {
  const used = new Set(fp.pads.map((p) => p.number));
  const last = [...fp.pads].reverse().find((p) => /\d$/.test(p.number))?.number;
  let n = last ?? '0';
  do n = stepPadNumber(n, 1);
  while (used.has(n));
  return n;
}

/**
 * Repeat items `count` times more, each `step` further; the copies' pad numbers go on by `numberStep`
 * (0 keeps them). Returns the ids of the copies.
 */
export function repeatFootprintItems(fp: FootprintSpec, ids: Iterable<FpItem>, o: { count: number; step: Vec2; numberStep: number }): { fp: FootprintSpec; ids: FpItem[] } {
  const src = copyFootprintItems(fp, ids);
  let out = fp;
  const added: FpItem[] = [];
  for (let k = 1; k <= Math.min(500, Math.max(0, Math.floor(o.count))); k++) {
    const r = addFootprintItems(out, { ...src, pads: src.pads.map((p) => ({ ...p, number: p.number ? stepPadNumber(p.number, o.numberStep * k) : '' })) });
    out = moveFootprintItems(r.fp, r.ids, { x: o.step.x * k, y: o.step.y * k });
    added.push(...r.ids);
  }
  return { fp: out, ids: added };
}

/** Make `at` the footprint's origin (the point a part is placed and turned by). */
export const setFootprintOrigin = (fp: FootprintSpec, at: Vec2): FootprintSpec => moveFootprintItems(fp, footprintItems(fp), { x: -at.x, y: -at.y });

/** The middle of the numbered pads (of everything when there are none). */
export function footprintCentre(fp: FootprintSpec): Vec2 {
  const all = footprintItems(fp);
  const pads = all.filter((id) => padAt(fp, id)?.number);
  const b = emptyBox();
  for (const id of pads.length ? pads : all) {
    const c = footprintItemBox(fp, id);
    if (boxValid(c)) (growBox(b, c.minX, c.minY), growBox(b, c.maxX, c.maxY));
  }
  return boxValid(b) ? um2({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }) : { x: 0, y: 0 };
}

/** Points of one item that can be dragged to reshape it. */
export function footprintHandles(fp: FootprintSpec, id: FpItem): Vec2[] {
  const p = padAt(fp, id);
  if (p) return p.shape === 'custom' ? [] : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => place({ x: (x! * p.size.x) / 2, y: (y! * p.size.y) / 2 }, p.at, p.rot ?? 0));
  const g = graphicAt(fp, id);
  switch (g?.kind) {
    case 'line':
      return [g.a, g.b];
    case 'rect':
      return graphicPath(g).lines[0]!;
    case 'circle':
      return [{ x: g.c.x + g.r, y: g.c.y }];
    case 'arc':
      return [g.s, g.m, g.e];
    case 'poly':
      return g.pts;
    case 'text':
      return [];
  }
  return keepoutAt(fp, id)?.points ?? [];
}

/** Drag handle `k` of an item to a point. A pad keeps its centre, so it stays symmetric. */
export function moveFootprintHandle(fp: FootprintSpec, id: FpItem, k: number, to: Vec2): FootprintSpec {
  const t = um2(to);
  const swap = (pts: Vec2[]) => pts.map((p, i) => (i === k ? t : p));
  return mapItems(fp, [id], {
    pad: (p) => {
      const d = place({ x: t.x - p.at.x, y: t.y - p.at.y }, { x: 0, y: 0 }, -(p.rot ?? 0));
      let size = { x: Math.max(0.05, um(Math.abs(d.x) * 2)), y: Math.max(0.05, um(Math.abs(d.y) * 2)) };
      if (p.shape === 'circle') size = { x: Math.max(size.x, size.y), y: Math.max(size.x, size.y) };
      return { ...p, size };
    },
    graphic: (g) => {
      if (g.kind === 'line') return k === 0 ? { ...g, a: t } : { ...g, b: t };
      if (g.kind === 'circle') return { ...g, r: Math.max(0.01, um(Math.hypot(t.x - g.c.x, t.y - g.c.y))) };
      if (g.kind === 'arc') return k === 0 ? { ...g, s: t } : k === 1 ? { ...g, m: t } : { ...g, e: t };
      if (g.kind === 'poly') return { ...g, pts: swap(g.pts) };
      if (g.kind === 'rect') {
        // The opposite corner stays.
        const o = graphicPath(g).lines[0]![(k + 2) % 4]!;
        return { ...g, a: { x: Math.min(o.x, t.x), y: Math.min(o.y, t.y) }, b: { x: Math.max(o.x, t.x), y: Math.max(o.y, t.y) } };
      }
      return g;
    },
    keepout: (z) => ({ ...z, points: swap(z.points) }),
  });
}

export const PAD_LAYERS: Record<PadKind, string[]> = {
  smd: ['F.Cu', 'F.Paste', 'F.Mask'],
  edge: ['F.Cu', 'F.Mask'],
  through: ['*.Cu', '*.Mask'],
  npth: ['*.Cu', '*.Mask'],
};

/** What a pad can be changed to; a field left out stays. */
export interface PadChange {
  number?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rot?: number;
  shape?: PadShape;
  type?: PadKind;
  /** Hole; `null` removes it. A different height makes a slot. */
  drill?: number | Vec2 | null;
  cornerRatio?: number;
  /** Null takes the pad's own margin away: it follows the board again. */
  maskMargin?: number | null;
  pasteMargin?: number | null;
  pasteRatio?: number | null;
  layers?: string[];
  signal?: string | null;
}

/** Change pads and keep them consistent (a round pad has one diameter, an SMD pad no hole, a slot two sizes). */
export function changePads(fp: FootprintSpec, ids: Iterable<FpItem>, c: PadChange): FootprintSpec {
  return mapItems(fp, ids, {
    pad: (p) => {
      const n: FpPad = { ...p, at: um2({ x: c.x ?? p.at.x, y: c.y ?? p.at.y }), size: { x: um(c.w ?? p.size.x), y: um(c.h ?? p.size.y) } };
      if (c.number !== undefined) n.number = c.number.trim();
      if (c.rot !== undefined) n.rot = turn360(c.rot);
      if (c.shape) n.shape = c.shape;
      if (c.layers) n.layers = [...c.layers];
      if (c.signal !== undefined) {
        if (c.signal) n.signal = c.signal;
        else delete n.signal;
      }
      for (const k of ['maskMargin', 'pasteMargin', 'pasteRatio'] as const) {
        if (c[k] === null) delete n[k];
        else if (c[k] !== undefined) n[k] = c[k]!;
      }
      if (c.drill === null) delete n.drill;
      else if (c.drill !== undefined) n.drill = typeof c.drill === 'number' ? um(c.drill) : c.drill.x === c.drill.y ? um(c.drill.x) : um2(c.drill);
      if (c.type && c.type !== p.type) {
        n.type = c.type;
        if (!c.layers) n.layers = [...PAD_LAYERS[c.type]];
        if (c.type === 'smd') delete n.drill;
        else if (n.drill === undefined && c.type !== 'edge') n.drill = um(Math.min(n.size.x, n.size.y) * (c.type === 'npth' ? 1 : 0.6));
        if (c.type === 'npth') n.number = c.number?.trim() ?? '';
      }
      if (n.shape === 'circle' && n.size.x !== n.size.y) {
        const d = c.h !== undefined && c.w === undefined ? n.size.y : c.w !== undefined ? n.size.x : Math.max(n.size.x, n.size.y);
        n.size = { x: d, y: d };
      }
      if (n.shape === 'roundrect') n.cornerRatio = Math.min(0.5, Math.max(0, c.cornerRatio ?? p.cornerRatio ?? 0.25));
      else delete n.cornerRatio;
      if (n.shape !== 'custom') delete n.points;
      return n;
    },
  });
}

/** Change graphics and texts (layer, pen, text …); fields that do not fit an item's kind are ignored. */
export function changeGraphics(fp: FootprintSpec, ids: Iterable<FpItem>, c: { layer?: string; w?: number; fill?: boolean; text?: string; size?: number; rot?: number; x?: number; y?: number; r?: number; hidden?: boolean }): FootprintSpec {
  return mapItems(fp, ids, {
    graphic: (g) => {
      const n = { ...g, layer: c.layer ?? g.layer } as FpGraphic;
      if (n.kind === 'text') {
        if (c.text !== undefined) n.text = c.text;
        if (c.size !== undefined) n.size = um(c.size);
        if (c.rot !== undefined) n.rot = turn360(c.rot);
        n.at = um2({ x: c.x ?? n.at.x, y: c.y ?? n.at.y });
        if (c.hidden === true) n.hidden = true;
        else if (c.hidden === false) delete n.hidden;
        return n;
      }
      if (c.w !== undefined) n.w = um(c.w);
      if (n.kind === 'circle') {
        n.c = um2({ x: c.x ?? n.c.x, y: c.y ?? n.c.y });
        if (c.r !== undefined) n.r = um(c.r);
      }
      if (c.fill !== undefined && (n.kind === 'rect' || n.kind === 'circle' || n.kind === 'poly')) {
        if (c.fill) n.fill = true;
        else delete n.fill;
      }
      return n;
    },
  });
}

/** Number pads in the order given: first, first + step, … */
export function renumberPads(fp: FootprintSpec, ids: FpItem[], first: string, step = 1): FootprintSpec {
  const names = new Map(ids.filter((id) => padAt(fp, id)).map((id, i) => [indexOf(id), stepPadNumber(first, step * i)]));
  return { ...fp, pads: fp.pads.map((p, i) => (names.has(i) ? { ...p, number: names.get(i)! } : p)) };
}

/** An empty footprint: only the reference and the value text. */
export const emptyFootprint = (name: string): FootprintSpec => ({
  name,
  pads: [],
  graphics: [
    { kind: 'text', layer: 'F.SilkS', at: { x: 0, y: -2 }, text: '%R', size: 1 },
    { kind: 'text', layer: 'F.Fab', at: { x: 0, y: 2 }, text: '%V', size: 1, hidden: true },
  ],
  source: 'project',
});

/** Whether two footprints draw the same thing (where they came from does not count). */
export function sameFootprint(a: FootprintSpec, b: FootprintSpec): boolean {
  const key = (f: FootprintSpec) => JSON.stringify([f.pads.map((p) => [p.number, p.at.x, p.at.y, p.rot ?? 0, p.size.x, p.size.y, p.shape, p.type, p.layers, padHole(p) ? [padHole(p)!.x, padHole(p)!.y] : null, p.shape === 'roundrect' ? (p.cornerRatio ?? 0.25) : null, p.points ?? null, p.signal ?? null, p.maskMargin ?? null, p.pasteMargin ?? null, p.pasteRatio ?? null]), f.graphics, f.keepouts ?? []]);
  return key(a) === key(b);
}

// ------------------------------------------------------------------ checks

export interface FootprintIssue {
  severity: 'error' | 'warning';
  message: string;
  items: FpItem[];
}

const label = (p: FpPad) => (p.number ? `pad ${p.number}` : p.type === 'npth' ? `the hole at ${p.at.x}, ${p.at.y}` : `the pad without a number at ${p.at.x}, ${p.at.y}`);
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const ringsGap = (a: Vec2[], b: Vec2[]): number => {
  if (a.some((p) => pointInPolygon(p, b)) || b.some((p) => pointInPolygon(p, a))) return 0;
  let best = Infinity;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) best = Math.min(best, segSegDist(a[i]!, a[(i + 1) % a.length]!, b[j]!, b[(j + 1) % b.length]!));
  return best;
};
const sidesOf = (p: FpPad) => {
  const has = (s: 'F' | 'B') => p.layers.some((l) => l === `${s}.Cu` || l === '*.Cu' || l === 'F&B.Cu');
  return { f: has('F') || p.type === 'npth', b: has('B') || p.type === 'npth' };
};

/** What is wrong or missing in a footprint, errors first. Errors make a footprint that cannot be made. */
export function footprintIssues(fp: FootprintSpec): FootprintIssue[] {
  const out: FootprintIssue[] = [];
  const add = (severity: FootprintIssue['severity'], message: string, ...items: FpItem[]) => out.push({ severity, message, items });
  if (!fp.pads.length) add('error', 'There are no pads');
  const rings = fp.pads.map(fpPadOutline);
  const boxes = rings.map((r) => boxOf(r));
  fp.pads.forEach((p, i) => {
    const id = `p${i}` as FpItem;
    const hole = padHole(p);
    if (!(p.size.x > 0 && p.size.y > 0)) return add('error', `${cap(label(p))} has no size`, id);
    if (p.type === 'smd' && hole) add('error', `${cap(label(p))} is an SMD pad with a hole`, id);
    if ((p.type === 'through' || p.type === 'npth') && !hole) add('error', `${cap(label(p))} needs a hole`, id);
    if (p.type === 'through' && hole && p.shape !== 'custom') {
      const ring = Math.min(p.size.x - hole.x, p.size.y - hole.y) / 2;
      if (ring <= 0) add('error', `The hole of ${label(p)} is as large as its copper`, id);
      else if (ring < 0.1 - 1e-9) add('warning', `${cap(label(p))} has only ${um(ring)} mm of copper around its hole`, id);
    }
    if (!p.number && p.type !== 'npth') add('warning', `${cap(label(p))} cannot be connected`, id);
  });
  for (let i = 0; i < fp.pads.length; i++)
    for (let j = i + 1; j < fp.pads.length; j++) {
      const a = fp.pads[i]!;
      const b = fp.pads[j]!;
      const A = boxes[i]!;
      const B = boxes[j]!;
      if (A.minX > B.maxX || B.minX > A.maxX || A.minY > B.maxY || B.minY > A.maxY) continue;
      if (a.number === b.number && a.number) continue;
      const sa = sidesOf(a);
      const sb = sidesOf(b);
      if (!((sa.f && sb.f) || (sa.b && sb.b)) || ringsGap(rings[i]!, rings[j]!) > 1e-6) continue;
      const mech = a.type === 'npth' || b.type === 'npth';
      add(mech ? 'error' : 'warning', mech ? `${cap(label(a))} and ${label(b)} overlap` : `${cap(label(a))} and ${label(b)} overlap: right only when both are on the same net`, `p${i}`, `p${j}`);
    }
  const court = fp.graphics.filter((g) => g.layer.endsWith('.CrtYd'));
  if (!court.length) add('warning', 'There is no courtyard, so parts can be placed over this one');
  else if (fp.pads.length) {
    const cb = boxOf(court.flatMap((g) => graphicPath(g).lines.flat()));
    const outside = fp.pads.flatMap((_, i) => (boxes[i]!.minX < cb.minX - 1e-6 || boxes[i]!.maxX > cb.maxX + 1e-6 || boxes[i]!.minY < cb.minY - 1e-6 || boxes[i]!.maxY > cb.maxY + 1e-6 ? [`p${i}` as FpItem] : []));
    if (outside.length) add('warning', `${outside.length === 1 ? cap(label(padAt(fp, outside[0]!)!)) + ' reaches' : `${outside.length} pads reach`} out of the courtyard`, ...outside);
  }
  if (!fp.graphics.some((g) => g.kind === 'text' && g.layer.endsWith('.SilkS') && !g.hidden && /%R|\$\{REFERENCE\}|REF\*\*/.test(g.text))) add('warning', 'The reference (%R) is not on the silkscreen');
  fp.graphics.forEach((g, i) => {
    if (!g.layer.endsWith('.SilkS') || (g.kind === 'text' && g.hidden)) return;
    const path = graphicPath(g);
    const segs = segmentsOf(path);
    const b = footprintItemBox(fp, `g${i}`);
    const side = g.layer[0] === 'B' ? 'b' : 'f';
    const over = fp.pads.flatMap((p, k) => {
      const B = boxes[k]!;
      if (!sidesOf(p)[side] || b.minX > B.maxX || B.minX > b.maxX || b.minY > B.maxY || B.minY > b.maxY) return [];
      const ring = rings[k]!;
      const hit = segs.some(([s, e]) => pointInPolygon(s, ring) || ring.some((q, n) => segSegDist(s, e, q, ring[(n + 1) % ring.length]!) < path.w / 2 - 1e-6)) || ('fill' in g && !!g.fill && pointInPolygon(p.at, path.lines[0]!));
      return hit ? [`p${k}` as FpItem] : [];
    });
    if (over.length) add('warning', `Silkscreen runs over ${over.length === 1 ? label(padAt(fp, over[0]!)!) : `${over.length} pads`}`, `g${i}`, ...over);
    if (g.kind === 'arc' && !circleFrom3(g.s, g.m, g.e)) add('warning', 'An arc is a straight line', `g${i}`);
  });
  return out.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning'));
}

// ------------------------------------------------------------------ board ↔ footprint

const base = (s: string) => s.split(':').pop() ?? s;
const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);

/** The copies of a footprint on the board, by reference. */
export function placedCopies(doc: Doc, name: string): { uid: string; ref: string; side: 'top' | 'bottom'; locked: boolean }[] {
  const out: ReturnType<typeof placedCopies> = [];
  if (!name) return out;
  for (const n of doc.nodes.values())
    if (n.type === 'element' && !n.props.placeholder && base(String(n.props.Footprint ?? '')) === base(name)) out.push({ uid: n.uid, ref: n.name, side: n.rules.find((r) => r.name === 'side')?.value === 'bottom' ? 'bottom' : 'top', locked: !!n.props.locked });
  return out.sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }));
}

/**
 * The footprint of a part as it lies on the board, for parts whose footprint is not in the project's list
 * (boards from KiCad). A part on the bottom is turned back to the top side.
 */
export function footprintFromElement(doc: Doc, engine: StyleEngine, uid: string, copper: string[]): FootprintSpec | null {
  const el = doc.nodes.get(uid);
  if (el?.type !== 'element') return null;
  const bottom = String(engine.get(uid, 'side')?.value ?? 'top') === 'bottom';
  const value = String(el.props.Value ?? '');
  const fp: FootprintSpec = { name: String(el.props.Footprint ?? '') || `${el.name || 'part'}-footprint`, pads: [], graphics: [], source: 'project' };
  const keepouts: FpKeepout[] = [];
  const collapse = (layers: string[]) => {
    const set = new Set(layers);
    const out: string[] = [];
    if (copper.length > 1 && copper.every((c) => set.has(c))) (out.push('*.Cu'), copper.forEach((c) => set.delete(c)));
    for (const k of ['Paste', 'Mask']) if (set.has(`F.${k}`) && set.has(`B.${k}`)) (out.push(`*.${k}`), set.delete(`F.${k}`), set.delete(`B.${k}`));
    return [...[...set].filter((l) => !out.includes(l)), ...out];
  };
  const walk = (parent: DocNode) => {
    for (const c of parent.children) {
      const n = doc.nodes.get(c);
      if (!n) continue;
      const get = (name: string): RuleValue | undefined => {
        const own = n.rules.find((r) => r.name === name);
        const v = own ? own.value : engine.get(n.uid, name)?.value;
        return bottom && v !== undefined ? mirrorRuleToOtherSide(name, v as RuleValue, n.type) : (v as RuleValue | undefined);
      };
      const at = (name: string) => um2(vec(get(name)) ?? { x: 0, y: 0 });
      const num = (name: string, d: number) => (typeof get(name) === 'number' ? um(get(name) as number) : d);
      const pts = () => ((get('points') as Vec2[] | undefined) ?? []).map(um2);
      const layer = String(get('layer') ?? 'F.SilkS');
      const fill = get('filled') === true ? { fill: true } : {};
      const w = num('strokeWidth', 0.12);
      if (n.type === 'pad') {
        const shape = String(get('padShape') ?? 'rect') as PadShape;
        const hole = get('holeSize');
        const rot = num('rotation', 0);
        fp.pads.push({
          number: String(n.props.number ?? n.name ?? ''),
          at: at('position'),
          ...(rot ? { rot } : {}),
          size: at('size'),
          shape,
          type: String(get('padType') ?? 'smd') as PadKind,
          layers: collapse((get('layers') as string[] | undefined) ?? ['F.Cu']),
          ...(hole !== undefined && hole !== 0 ? { drill: typeof hole === 'number' ? um(hole) : um2(hole as Vec2) } : {}),
          ...(shape === 'roundrect' ? { cornerRatio: num('cornerRatio', 0.25) } : {}),
          ...(shape === 'custom' ? { points: pts() } : {}),
          // Only the pad's own: what it has from its part or the board is not the footprint's.
          ...Object.fromEntries((['maskMargin', 'pasteMargin', 'pasteRatio'] as const).flatMap((k) => (n.rules.some((r) => r.name === k) ? [[k, num(k, 0)]] : []))),
          ...(typeof n.props.signal === 'string' ? { signal: n.props.signal } : {}),
        });
      } else if (n.type === 'line' && n.props.leader === true) continue; // The board's line to the reference, not the footprint's.
      else if (n.type === 'line') fp.graphics.push({ kind: 'line', layer, w, a: at('start'), b: at('end') });
      else if (n.type === 'arc') fp.graphics.push({ kind: 'arc', layer, w, s: at('start'), m: at('mid'), e: at('end') });
      else if (n.type === 'circle') fp.graphics.push({ kind: 'circle', layer, w, c: at('center'), r: num('radius', 0.1), ...fill });
      else if (n.type === 'polygon' || n.type === 'rectangle') {
        const p = pts();
        const b = boxOf(p);
        const upright = n.type === 'rectangle' && p.length === 4 && p.every((q) => (q.x === b.minX || q.x === b.maxX) && (q.y === b.minY || q.y === b.maxY));
        if (upright) fp.graphics.push({ kind: 'rect', layer, w, a: { x: b.minX, y: b.minY }, b: { x: b.maxX, y: b.maxY }, ...fill });
        else if (p.length >= 2) fp.graphics.push({ kind: 'poly', layer, w, pts: p, ...fill });
      } else if (n.type === 'text') {
        const raw = String(get('text') ?? n.name ?? '');
        const rot = num('rotation', 0);
        fp.graphics.push({ kind: 'text', layer, at: at('position'), text: raw === el.name ? '%R' : raw && raw === value ? '%V' : raw, size: num('fontSize', 1), ...(rot ? { rot } : {}), ...(get('visible') === false ? { hidden: true } : {}) });
      } else if (n.type === 'zone') {
        const forbid = get('keepoutOf');
        keepouts.push({ layers: collapse((get('layers') as string[] | undefined) ?? []), points: pts(), forbid: (Array.isArray(forbid) ? (forbid as string[]) : KEEPOUT_KINDS).filter((k): k is KeepoutKind => (KEEPOUT_KINDS as readonly string[]).includes(k)), ...(n.props.padsForbidden === true ? { padsForbidden: true } : {}), ...(n.name ? { name: n.name } : {}) });
      }
      walk(n);
    }
  };
  walk(el);
  if (keepouts.length) fp.keepouts = keepouts;
  if (Array.isArray(el.data?.models)) fp.models = el.data.models as ModelRef[];
  return fp;
}

/** Rules a footprint writes itself; any other rule on a pad or a text was set on the board and is kept. */
const FOOTPRINT_RULES = new Set(['position', 'rotation', 'size', 'padShape', 'padType', 'layers', 'layer', 'cornerRatio', 'holeSize', 'points', 'text', 'fontSize', 'visible', 'maskMargin', 'pasteMargin', 'pasteRatio']);

/**
 * Rebuild one placed copy from the footprint: its uid, position, rotation, side, properties and lock stay,
 * and so do the nets (by pad number), rules set on single pads, and a reference text moved on the board.
 * `before` is the footprint the copy was made from; `netOf` names the net of a pad number the copy lacked.
 */
export function rebuildPlacedOps(doc: Doc, engine: StyleEngine, uid: string, fp: FootprintSpec, o: { copper: string[]; before?: FootprintSpec | null; /** Reference and value stay where and as they are on this board. */ keepTexts?: boolean; netOf?: (ref: string, pad: string) => string | null }): Op[] {
  const el = doc.nodes.get(uid);
  if (el?.type !== 'element' || !el.parent) return [];
  const bottom = String(engine.get(uid, 'side')?.value ?? 'top') === 'bottom';
  const old = el.children.map((c) => doc.nodes.get(c)).filter((n): n is DocNode => !!n);
  const oldPads = old.filter((n) => n.type === 'pad');
  const nets = new Map<string, string | null>();
  for (const p of oldPads) {
    const number = String(p.props.number ?? p.name ?? '');
    if (!nets.get(number)) nets.set(number, typeof p.props.net === 'string' ? p.props.net : null);
  }
  const value = el.props.Value === undefined ? undefined : String(el.props.Value);
  const nodes = footprintNodes(fp, { uid, ref: el.name, ...(value !== undefined ? { value } : {}), copper: o.copper, netOf: (n) => (nets.has(n) ? nets.get(n)! : (o.netOf?.(el.name, n) ?? null)) });
  if (bottom) for (const n of nodes.slice(1)) n.rules = n.rules.map((r) => ({ ...r, value: mirrorRuleToOtherSide(r.name, r.value, n.type) }));

  const posOf = (n: DocNode) => vec(n.rules.find((r) => r.name === 'position')?.value) ?? { x: 0, y: 0 };
  const near = (n: DocNode, list: DocNode[]) => list.map((m) => ({ m, d: Math.hypot(posOf(m).x - posOf(n).x, posOf(m).y - posOf(n).y) })).sort((a, b) => a.d - b.d)[0]?.m;
  // Boards from KiCad keep ${REFERENCE} as it is written there.
  const textOf = (n: DocNode) => footprintText(String(n.rules.find((r) => r.name === 'text')?.value ?? n.name), el.name, value ?? '');
  const taken = new Set<DocNode>();
  for (const n of nodes.slice(1)) {
    if (n.type !== 'pad' && n.type !== 'text') continue;
    const was = near(n, old.filter((m) => m.type === n.type && !taken.has(m) && (n.type === 'pad' ? String(m.props.number ?? m.name) === n.props.number : textOf(m) === textOf(n))));
    if (!was) continue;
    taken.add(was);
    n.uid = was.uid;
    n.rules.push(...was.rules.filter((r) => !FOOTPRINT_RULES.has(r.name) && !n.rules.some((x) => x.name === r.name)));
    if (n.type === 'pad') {
      const { net: _n, number: _i, signal: _s, ...extra } = was.props;
      n.props = { ...extra, ...n.props };
      // A signal class set on the board's pad is not in the footprint it was made from.
      if (_s !== undefined && n.props.signal === undefined && !o.before?.pads.some((p) => p.number === n.props.number && p.signal === _s)) n.props.signal = _s;
    } else {
      if (o.keepTexts && [el.name, value].includes(textOf(was))) {
        n.rules = [...was.rules];
        n.name = was.name;
        continue;
      }
      // A text moved on this board stays where it was put.
      const from = o.before?.graphics.find((g) => g.kind === 'text' && footprintText(g.text, el.name, value ?? '') === textOf(was) && g.layer === (bottom ? mirrorRuleToOtherSide('layer', layerOf(was)) : layerOf(was)));
      if (from?.kind === 'text') {
        const p = bottom ? (mirrorRuleToOtherSide('position', from.at) as Vec2) : from.at;
        const q = posOf(was);
        if (Math.hypot(p.x - q.x, p.y - q.y) > 0.002) for (const name of ['position', 'rotation', 'fontSize', 'visible']) {
          const r = was.rules.find((x) => x.name === name);
          n.rules = n.rules.filter((x) => x.name !== name);
          if (r) n.rules.push(r);
        }
      }
    }
  }
  // The line to a reference that stands off belongs to this board.
  nodes.push(...old.filter((n) => n.type === 'line' && n.props.leader === true).map((n) => structuredClone(n)));
  const root = nodes[0]!;
  root.children = nodes.slice(1).map((n) => n.uid);
  root.name = el.name;
  root.rules = el.rules;
  // A stand-in for a footprint that was not known is a real part from now on.
  const { placeholder: _ph, ...props } = el.props;
  root.props = { ...props, Footprint: fp.name };
  if (el.data) root.data = el.data;
  const index = doc.nodes.get(el.parent)?.children.indexOf(uid) ?? 0;
  return [{ op: 'remove', uid }, { op: 'add', parent: el.parent, index, tree: { nodes } }];
}

const layerOf = (n: DocNode) => String(n.rules.find((r) => r.name === 'layer')?.value ?? '');

export interface SaveFootprintOptions {
  copper: string[];
  /** Placed parts (element uids) that take the new drawing; the others stay as they are. */
  copies?: string[];
  /** A part that gets this footprint in the schematic. */
  ref?: string;
  /** The footprint the editing began from. */
  before?: FootprintSpec | null;
  /** Net of a pad that the copy did not have yet (from the schematic). */
  netOf?: (ref: string, pad: string) => string | null;
}

/**
 * Save a footprint into the project (one undo step): the footprint, the chosen placed copies, the name on
 * the symbols of parts that change to it, and every verified part that uses it back to "proposed" (A10):
 * someone has to look at the new pads. `proposed` lists those part numbers.
 */
export function saveFootprintOps(doc: Doc, engine: StyleEngine, fp: FootprintSpec, o: SaveFootprintOptions): { ops: Op[]; proposed: string[]; refs: string[] } {
  const ops: Op[] = [];
  const stored = doc.meta[fpKey(fp.name)] as FootprintSpec | undefined;
  if (JSON.stringify(stored) !== JSON.stringify(fp)) ops.push({ op: 'setMeta', key: fpKey(fp.name), value: fp });
  const refs: string[] = [];
  const rename = new Set<string>(o.ref ? [o.ref] : []);
  for (const uid of o.copies ?? []) {
    const el = doc.nodes.get(uid);
    if (el?.type !== 'element') continue;
    ops.push(...rebuildPlacedOps(doc, engine, uid, fp, o));
    refs.push(el.name);
    if (base(String(el.props.Footprint ?? '')) !== base(fp.name)) rename.add(el.name);
  }
  for (const n of doc.nodes.values()) if (n.type === 'symbol' && !n.props.power && rename.has(String(n.props.ref ?? n.name)) && n.props.Footprint !== fp.name) ops.push({ op: 'setProp', uid: n.uid, key: 'Footprint', value: fp.name });

  const proposed: string[] = [];
  const old = stored ?? o.before;
  const changed = !old || !sameFootprint(old, fp);
  const mpns = new Map<string, boolean>();
  const note = (props: Record<string, unknown>, ref: string) => {
    const mpn = String(props.MPN ?? props['Manufacturer Part Number'] ?? '').trim();
    if (!mpn) return;
    const takes = rename.has(ref) && base(String(props.Footprint ?? '')) !== base(fp.name);
    if (takes || (changed && base(String(props.Footprint ?? '')) === base(fp.name))) mpns.set(mpn, (mpns.get(mpn) ?? false) || partStatusOf(props).status === 'verified');
  };
  for (const n of doc.nodes.values()) if ((n.type === 'symbol' || n.type === 'element') && !n.props.power) note(n.props, String(n.type === 'symbol' ? (n.props.ref ?? n.name) : n.name));
  for (const p of projectParts(doc)) note({ ...p.properties, Footprint: p.footprint ?? '' }, '');
  for (const [mpn, verified] of mpns) {
    const key = `partData:${mpn.toUpperCase()}`;
    const rec = doc.meta[key] as { state?: string } | undefined;
    if (rec?.state === 'verified') ops.push({ op: 'setMeta', key, value: { ...rec, state: 'proposed' } });
    if (verified) ops.push(...verificationOps(doc, mpn, 'proposed'));
    if (verified || rec?.state === 'verified') proposed.push(mpn);
  }
  return { ops, proposed: proposed.sort(), refs };
}
