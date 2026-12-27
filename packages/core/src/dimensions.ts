/**
 * Dimensions on the board (docs/09-kicad-basics.md, K14): what a dimension measures, the points it is tied
 * to, and the lines and text it is drawn with. The canvas, the Gerbers, the board on paper and the KiCad
 * file all take the geometry from here.
 *
 * A dimension node keeps its two points as the rules `start` and `end`. A point can also be tied to a pad,
 * a via or a corner (`data.anchors`): then it follows that object, and the rule is only what remains when
 * the object is gone. Everything else is in its props (see `DimensionProps`).
 */
import type { Op } from './commands.ts';
import { boardOutline } from './copper.ts';
import { frameOf, padGeom, toWorld } from './frames.ts';
import { place } from './geom.ts';
import { newUid, type Doc, type DocNode, type PropValue, type RuleDecl, type Vec2 } from './model.ts';
import { textStrokes } from './strokeFont.ts';
import type { StyleEngine } from './style.ts';

/** `aligned`: along the line between the points; `orthogonal`: only its horizontal or vertical part. */
export type DimensionKind = 'aligned' | 'orthogonal' | 'radial' | 'leader' | 'center';
export const DIMENSION_KINDS: DimensionKind[] = ['aligned', 'orthogonal', 'radial', 'leader', 'center'];

export interface DimensionProps {
  kind: DimensionKind;
  /** Distance of the dimension line from the first point (mm); its sign says to which side. */
  height: number;
  /** Orthogonal: measures the vertical distance. */
  vertical?: boolean;
  /** Radial: length of the line outside the circle, before the bend to the text. */
  leader?: number;
  units: 'mm' | 'in' | 'mil' | 'auto';
  /** After the number: nothing, " mm" or " (mm)". */
  unitText: 'none' | 'plain' | 'brackets';
  /** Digits after the point; 6 to 9 are KiCad's "as many as the unit needs". */
  precision: number;
  trimZeros?: boolean;
  prefix?: string;
  suffix?: string;
  /** Text in place of the measured value. */
  override?: string;
  arrow: number;
  /** Arrows from outside, pointing inwards. */
  arrowsIn?: boolean;
  /** How far the extension lines go past the dimension line, and how far they start from the points. */
  extPast: number;
  extGap: number;
  textMode: 'above' | 'inline' | 'manual';
  /** Leader: a frame round the text. */
  frame?: 'none' | 'rectangle' | 'circle' | 'rounded';
  /** Text away from its usual place (manual), from the middle of the line; for radial and leader from the end point. */
  textDx?: number;
  textDy?: number;
  /** A text that is not turned with the line has its own angle. */
  textAngle?: number;
}

export const DIMENSION_DEFAULTS: DimensionProps = { kind: 'aligned', height: 0, units: 'mm', unitText: 'plain', precision: 2, trimZeros: true, arrow: 1.27, extPast: 0.6, extGap: 0.5, textMode: 'above' };

/** What a point of a dimension is tied to. */
export interface DimensionAnchor {
  uid: string;
  /** A pad found again by its part's reference and number when its uid is gone (a changed footprint). */
  ref?: string;
  pad?: string;
  /** From the centre of a pad, via or part, turned with it. */
  at?: Vec2;
  /** A point rule of a drawing (`start`, `end`, `mid`, `center`), or a corner of its `points`. */
  key?: string;
  i?: number;
}
export type DimensionAnchors = { start?: DimensionAnchor; end?: DimensionAnchor };

const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);
const r6 = (v: number) => Math.round(v * 1e6) / 1e6 || 0;
const r4 = (p: Vec2): Vec2 => ({ x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4 });

export const dimensionProps = (n: DocNode): DimensionProps => ({ ...DIMENSION_DEFAULTS, ...(n.props as Partial<DimensionProps>) });
export const dimensionAnchors = (n: DocNode): DimensionAnchors => (n.data?.anchors as DimensionAnchors | undefined) ?? {};

/** Where an anchor is now; undefined when what it was tied to is gone. */
export function anchorPoint(doc: Doc, engine: StyleEngine, a: DimensionAnchor): Vec2 | undefined {
  let n = doc.nodes.get(a.uid);
  if (!n && a.ref && a.pad !== undefined) {
    const el = [...doc.nodes.values()].find((x) => x.type === 'element' && x.name === a.ref);
    n = el?.children.map((c) => doc.nodes.get(c)).find((c) => c?.type === 'pad' && String(c.props.number ?? c.name) === a.pad);
  }
  if (!n) return undefined;
  if (a.key || a.i !== undefined) {
    const p = a.key ? vec(engine.get(n.uid, a.key)?.value) : (engine.get(n.uid, 'points')?.value as Vec2[] | undefined)?.[a.i!];
    return p && toWorld(frameOf(doc, engine, n), p);
  }
  if (n.type === 'pad') {
    const g = padGeom(doc, engine, n, []);
    return g ? (a.at ? place(a.at, g.center, g.rot) : g.center) : undefined;
  }
  const at = vec(engine.get(n.uid, 'position')?.value);
  return at && (a.at ? place(a.at, at, Number(engine.get(n.uid, 'rotation')?.value ?? 0) || 0) : at);
}

/** The two points a dimension measures between, as they are now. */
export function dimensionPoints(doc: Doc, engine: StyleEngine, n: DocNode): { a: Vec2; b: Vec2 } | undefined {
  const an = dimensionAnchors(n);
  const a = (an.start && anchorPoint(doc, engine, an.start)) ?? vec(engine.get(n.uid, 'start')?.value);
  const b = (an.end && anchorPoint(doc, engine, an.end)) ?? vec(engine.get(n.uid, 'end')?.value);
  return a && b ? { a, b } : undefined;
}

/** What a dimension measures, in mm. */
export function dimensionLength(p: DimensionProps, a: Vec2, b: Vec2): number {
  if (p.kind === 'orthogonal') return p.vertical ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x);
  return Math.hypot(b.x - a.x, b.y - a.y);
}

const UNIT = { mm: 1, in: 25.4, mil: 0.0254 };

/** The text of a dimension that measures `mm`. */
export function dimensionText(p: DimensionProps, mm: number, projectUnit = 'mm'): string {
  if (p.kind === 'center') return '';
  if (p.override !== undefined && p.override !== '') return `${p.prefix ?? ''}${p.override}${p.suffix ?? ''}`;
  const unit = p.units === 'auto' ? (projectUnit === 'in' || projectUnit === 'mil' ? projectUnit : 'mm') : p.units;
  const digits = p.precision < 6 ? p.precision : unit === 'mm' ? p.precision - 5 : unit === 'in' ? p.precision - 4 : Math.max(0, p.precision - 7);
  let v = (mm / UNIT[unit]).toFixed(Math.max(0, Math.min(9, digits)));
  if (p.trimZeros && v.includes('.')) v = v.replace(/\.?0+$/, '');
  const name = unit === 'mil' ? 'mils' : unit;
  return `${p.prefix ?? ''}${v}${p.unitText === 'plain' ? ` ${name}` : p.unitText === 'brackets' ? ` (${name})` : ''}${p.suffix ?? ''}`;
}

export interface DimensionLayout {
  layer: string;
  /** Line width, for the lines and the text. */
  width: number;
  size: number;
  props: DimensionProps;
  /** The points measured between. */
  a: Vec2;
  b: Vec2;
  /** Ends of the dimension line. */
  la: Vec2;
  lb: Vec2;
  length: number;
  text: string;
  textAt: Vec2;
  textRot: number;
  lines: Vec2[][];
  textLines: Vec2[][];
}

const add = (p: Vec2, d: Vec2, k: number): Vec2 => ({ x: p.x + d.x * k, y: p.y + d.y * k });
const unitOf = (a: Vec2, b: Vec2): Vec2 => {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  return l > 1e-9 ? { x: (b.x - a.x) / l, y: (b.y - a.y) / l } : { x: 1, y: 0 };
};
/** Half the opening of an arrow head. */
const ARROW = (27.5 * Math.PI) / 180;
const barbs = (tip: Vec2, dir: Vec2, len: number): Vec2[][] =>
  [ARROW, -ARROW].map((t) => [tip, { x: tip.x + len * (dir.x * Math.cos(t) - dir.y * Math.sin(t)), y: tip.y + len * (dir.x * Math.sin(t) + dir.y * Math.cos(t)) }]);

/** A text along `d` that reads from below or from the right. */
function readable(d: Vec2): number {
  let r = (Math.atan2(-d.y, d.x) * 180) / Math.PI;
  if (r > 90 + 1e-6) r -= 180;
  if (r <= -90 + 1e-6) r += 180;
  return r6(r);
}

/** Lines and text of a dimension; null when it is hidden or has no points. */
export function dimensionLayout(doc: Doc, engine: StyleEngine, n: DocNode): DimensionLayout | null {
  if (n.type !== 'dimension' || engine.get(n.uid, 'visible')?.value === false || engine.get(n.uid, 'enabled')?.value === false) return null;
  const pt = dimensionPoints(doc, engine, n);
  if (!pt) return null;
  const layer = String(engine.get(n.uid, 'layer')?.value ?? 'Dwgs.User');
  const unit = String(engine.get(doc.rootId, 'displayUnit')?.value ?? 'mm');
  return layoutDimension({ props: dimensionProps(n), ...pt, layer, size: Number(engine.get(n.uid, 'fontSize')?.value ?? 1) || 1, width: Number(engine.get(n.uid, 'strokeWidth')?.value ?? 0.15) || 0.15, unit });
}

export function layoutDimension(o: { props: DimensionProps; a: Vec2; b: Vec2; layer: string; size: number; width: number; unit?: string }): DimensionLayout {
  const { props: p, a, b, layer, size, width } = o;
  const length = dimensionLength(p, a, b);
  const text = dimensionText(p, length, o.unit);
  const lines: Vec2[][] = [];
  const glyphs = (at: Vec2, rot: number) => (text ? textStrokes(text, { pos: at, size, rot, mirror: layer.startsWith('B.') }) : []);
  const done = (la: Vec2, lb: Vec2, textAt: Vec2, textRot: number, textLines: Vec2[][]): DimensionLayout => ({ layer, width, size, props: p, a, b, la, lb, length, text, textAt, textRot, lines, textLines });
  const off = { x: p.textDx ?? 0, y: p.textDy ?? 0 };

  if (p.kind === 'center') {
    const d = { x: b.x - a.x, y: b.y - a.y };
    lines.push([add(a, d, -1), add(a, d, 1)], [add(a, { x: -d.y, y: d.x }, -1), add(a, { x: -d.y, y: d.x }, 1)]);
    return done(a, b, a, 0, []);
  }

  if (p.kind === 'leader' || p.kind === 'radial') {
    const d = unitOf(a, b);
    // A leader's arrow is at its first point; a radius has a cross in the centre and its arrow on the circle.
    const knee = p.kind === 'leader' ? b : add(b, d, p.leader ?? 3);
    const textAt = add(p.kind === 'leader' ? b : knee, off, 1);
    const rot = p.textAngle ?? 0;
    const textLines = glyphs(textAt, rot);
    if (p.kind === 'leader') {
      const from = add(a, d, Math.min(p.extGap, Math.hypot(b.x - a.x, b.y - a.y)));
      lines.push([from, b], ...barbs(from, d, p.arrow));
    } else {
      const c = p.arrow;
      lines.push([{ x: a.x - c, y: a.y }, { x: a.x + c, y: a.y }], [{ x: a.x, y: a.y - c }, { x: a.x, y: a.y + c }], [b, knee], ...barbs(b, d, p.arrow));
    }
    if (textLines.length) {
      const pts = textLines.flat();
      const gap = size * 0.6 + width;
      const x0 = Math.min(...pts.map((q) => q.x)) - gap, x1 = Math.max(...pts.map((q) => q.x)) + gap;
      const y0 = Math.min(...pts.map((q) => q.y)) - gap, y1 = Math.max(...pts.map((q) => q.y)) + gap;
      const c = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
      const inside = knee.x > x0 && knee.x < x1 && knee.y > y0 && knee.y < y1;
      const round = p.frame === 'circle' ? Math.hypot(x1 - x0, y1 - y0) / 2 : 0;
      // From the bend to the edge of the text.
      const u = unitOf(knee, c);
      const reach = Math.hypot(c.x - knee.x, c.y - knee.y) - (round || Math.min(Math.abs(u.x) > 1e-9 ? (x1 - x0) / 2 / Math.abs(u.x) : Infinity, Math.abs(u.y) > 1e-9 ? (y1 - y0) / 2 / Math.abs(u.y) : Infinity));
      if (!inside && reach > 1e-6) lines.push([knee, add(knee, u, reach)]);
      if (p.kind === 'leader' && p.frame === 'circle') lines.push(Array.from({ length: 49 }, (_, i) => ({ x: c.x + round * Math.cos((i * Math.PI) / 24), y: c.y + round * Math.sin((i * Math.PI) / 24) })));
      else if (p.kind === 'leader' && (p.frame === 'rectangle' || p.frame === 'rounded')) {
        const r = p.frame === 'rounded' ? Math.min(gap, (y1 - y0) / 2) : 0;
        const corner = (cx: number, cy: number, from: number) => (r ? Array.from({ length: 7 }, (_, i) => ({ x: cx + r * Math.cos(from + (i * Math.PI) / 12), y: cy + r * Math.sin(from + (i * Math.PI) / 12) })) : [{ x: cx, y: cy }]);
        const ring = [...corner(x1 - r, y1 - r, 0), ...corner(x0 + r, y1 - r, Math.PI / 2), ...corner(x0 + r, y0 + r, Math.PI), ...corner(x1 - r, y0 + r, -Math.PI / 2)];
        lines.push([...ring, ring[0]!]);
      }
    }
    return done(p.kind === 'leader' ? a : b, knee, textAt, rot, textLines);
  }

  // Aligned and orthogonal: extension lines, the dimension line with its arrows, and the text.
  let la: Vec2;
  let lb: Vec2;
  if (p.kind === 'orthogonal') {
    if (p.vertical) (la = { x: a.x + p.height, y: a.y }), (lb = { x: a.x + p.height, y: b.y });
    else (la = { x: a.x, y: a.y + p.height }), (lb = { x: b.x, y: a.y + p.height });
  } else {
    const d = unitOf(a, b);
    const nrm = { x: -d.y, y: d.x };
    la = add(a, nrm, p.height);
    lb = add(b, nrm, p.height);
  }
  for (const [from, to] of [[a, la], [b, lb]] as const) {
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    if (len < 1e-6) continue;
    const d = unitOf(from, to);
    if (len + p.extPast > p.extGap) lines.push([add(from, d, p.extGap), add(to, d, p.extPast)]);
  }
  // A line of no length still has a direction, so that its text stands the right way.
  const d = length > 1e-9 ? unitOf(la, lb) : p.kind === 'orthogonal' && p.vertical ? { x: 0, y: -1 } : { x: 1, y: 0 };
  const mid = { x: (la.x + lb.x) / 2, y: (la.y + lb.y) / 2 };
  const along = readable(d);
  const rot = p.textAngle ?? along;
  const up = place({ x: 0, y: -1 }, { x: 0, y: 0 }, along);
  const textAt = p.textMode === 'manual' ? add(mid, off, 1) : p.textMode === 'inline' ? mid : add(mid, up, size / 2 + 0.5 + width);
  const textLines = glyphs(textAt, rot);
  const reach = p.textMode === 'inline' && textLines.length ? Math.max(...textLines.flat().map((q) => Math.abs((q.x - mid.x) * d.x + (q.y - mid.y) * d.y))) + size * 0.6 + width : 0;
  if (reach) {
    if (length / 2 > reach) lines.push([la, add(mid, d, -reach)], [add(mid, d, reach), lb]);
  } else lines.push([la, lb]);
  const back = { x: -d.x, y: -d.y };
  if (p.arrowsIn) lines.push([la, add(la, back, p.arrow * 2)], [lb, add(lb, d, p.arrow * 2)], ...barbs(la, back, p.arrow), ...barbs(lb, d, p.arrow));
  else lines.push(...barbs(la, d, p.arrow), ...barbs(lb, back, p.arrow));
  return done(la, lb, textAt, rot, textLines);
}

/** The height that puts the dimension line through `at`. */
export function heightThrough(p: Pick<DimensionProps, 'kind' | 'vertical'>, a: Vec2, b: Vec2, at: Vec2): number {
  if (p.kind === 'orthogonal') return r6(p.vertical ? at.x - a.x : at.y - a.y);
  const d = unitOf(a, b);
  return r6((at.x - a.x) * -d.y + (at.y - a.y) * d.x);
}

/**
 * Which dimension a third click at `at` means: beside the box of the two points it measures their vertical
 * distance, above or below it the horizontal one; `aligned` always follows the line between them.
 */
export function dimensionAt(a: Vec2, b: Vec2, at: Vec2, aligned = false): Pick<DimensionProps, 'kind' | 'vertical' | 'height'> {
  const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
  const outX = Math.max(x0 - at.x, at.x - x1, 0);
  const outY = Math.max(y0 - at.y, at.y - y1, 0);
  const straight = x1 - x0 < 1e-6 || y1 - y0 < 1e-6;
  if (aligned || straight || (!outX && !outY)) return { kind: 'aligned', height: heightThrough({ kind: 'aligned' }, a, b, at) };
  const vertical = outX > outY;
  return { kind: 'orthogonal', vertical, height: heightThrough({ kind: 'orthogonal', vertical }, a, b, at) };
}

export interface DimensionSnap {
  at: Vec2;
  what: 'centre' | 'corner' | 'edge' | 'free';
  anchor?: DimensionAnchor;
}

/** What a dimension point near `p` ties to: pad and via centres, corners and ends of drawings, then pad edges. */
export function dimensionSnap(doc: Doc, engine: StyleEngine, copper: string[], p: Vec2, tol: number, layerOn: (layer: string) => boolean = () => true): DimensionSnap {
  let best: (DimensionSnap & { d: number }) | undefined;
  const take = (at: Vec2, what: DimensionSnap['what'], anchor: () => DimensionAnchor, worse = 0) => {
    const d = Math.hypot(at.x - p.x, at.y - p.y);
    if (d <= tol && (!best || d + worse < best.d)) best = { at, what, anchor: anchor(), d: d + worse };
  };
  for (const n of doc.nodes.values()) {
    if (n.type === 'pad') {
      const g = padGeom(doc, engine, n, copper);
      if (!g || !(g.layers.some(layerOn) || g.hole)) continue;
      const el = n.parent ? doc.nodes.get(n.parent) : undefined;
      const id = { uid: n.uid, ...(el?.name ? { ref: el.name, pad: String(n.props.number ?? n.name) } : {}) };
      take(g.center, 'centre', () => id);
      const local = (q: Vec2) => {
        const l = place({ x: q.x - g.center.x, y: q.y - g.center.y }, { x: 0, y: 0 }, -g.rot);
        return { ...id, at: { x: r6(l.x), y: r6(l.y) } };
      };
      g.outline.forEach((s, i) => {
        const t = g.outline[(i + 1) % g.outline.length]!;
        const l2 = (t.x - s.x) ** 2 + (t.y - s.y) ** 2;
        const k = l2 ? Math.max(0, Math.min(1, ((p.x - s.x) * (t.x - s.x) + (p.y - s.y) * (t.y - s.y)) / l2)) : 0;
        const q = { x: s.x + k * (t.x - s.x), y: s.y + k * (t.y - s.y) };
        take(q, 'edge', () => local(q), tol);
      });
    } else if (n.type === 'via') {
      const at = vec(engine.get(n.uid, 'position')?.value);
      if (at) take(at, 'centre', () => ({ uid: n.uid }));
    } else if (['line', 'arc', 'circle', 'polygon', 'rectangle'].includes(n.type)) {
      if (!layerOn(String(engine.get(n.uid, 'layer')?.value ?? '')) || engine.get(n.uid, 'visible')?.value === false) continue;
      const f = frameOf(doc, engine, n);
      for (const key of n.type === 'circle' ? ['center'] : n.type === 'arc' ? ['start', 'mid', 'end'] : ['start', 'end']) {
        const q = vec(engine.get(n.uid, key)?.value);
        if (q) take(toWorld(f, q), key === 'center' ? 'centre' : 'corner', () => ({ uid: n.uid, key }), tol * 0.25);
      }
      const pts = n.type === 'polygon' || n.type === 'rectangle' ? engine.get(n.uid, 'points')?.value : undefined;
      if (Array.isArray(pts)) (pts as Vec2[]).forEach((q, i) => take(toWorld(f, q), 'corner', () => ({ uid: n.uid, i }), tol * 0.25));
    }
  }
  if (!best) return { at: p, what: 'free' };
  return { at: best.at, what: best.what, ...(best.anchor ? { anchor: best.anchor } : {}) };
}

/** The corner of the board furthest to one side, tied to the outline. */
export function boardSideAnchor(doc: Doc, engine: StyleEngine, side: 'left' | 'right' | 'top' | 'bottom'): DimensionSnap | undefined {
  const o = boardOutline(doc, engine);
  const loop = o.loops[0];
  if (!loop?.length) return undefined;
  const k = side === 'left' || side === 'right' ? 'x' : 'y';
  const s = side === 'left' || side === 'top' ? 1 : -1;
  const edge = s * Math.min(...loop.map((q) => s * q[k]));
  // Of the corners on that side the one nearest the top left, so two sides share a corner where they can.
  const on = loop.filter((q) => Math.abs(q[k] - edge) < 1e-6).sort((p, q) => p.x + p.y - q.x - q.y);
  const at = on[0]!;
  const own = new Set(o.uids[0]);
  for (const uid of own) {
    const hit = drawnPoint(doc, engine, uid, at);
    if (hit) return { at, what: 'corner', anchor: hit };
  }
  return { at, what: 'corner' };
}

/** The end or corner of a drawing that lies at `at`. */
function drawnPoint(doc: Doc, engine: StyleEngine, uid: string, at: Vec2, tol = 1e-3): DimensionAnchor | undefined {
  const n = doc.nodes.get(uid);
  if (!n) return undefined;
  const f = frameOf(doc, engine, n);
  const same = (q: Vec2) => Math.hypot(q.x - at.x, q.y - at.y) <= tol;
  for (const key of ['start', 'end', 'mid', 'center']) {
    const q = vec(engine.get(uid, key)?.value);
    if (q && same(toWorld(f, q))) return { uid, key };
  }
  const pts = engine.get(uid, 'points')?.value;
  const i = Array.isArray(pts) ? (pts as Vec2[]).findIndex((q) => same(toWorld(f, q))) : -1;
  return i >= 0 ? { uid, i } : undefined;
}

/** The node of a new dimension. */
export function dimensionNode(parent: string, a: DimensionSnap, b: DimensionSnap, props: Partial<DimensionProps>, look: { layer?: string; size?: number; width?: number; uid?: string; locked?: boolean } = {}): DocNode {
  const anchors: DimensionAnchors = { ...(a.anchor ? { start: a.anchor } : {}), ...(b.anchor ? { end: b.anchor } : {}) };
  const all = { ...DIMENSION_DEFAULTS, ...props } as unknown as Record<string, PropValue | undefined>;
  const rules: RuleDecl[] = [{ name: 'start', value: a.at }, { name: 'end', value: b.at }, { name: 'layer', value: look.layer ?? 'Dwgs.User' }, { name: 'fontSize', value: look.size ?? 1 }, { name: 'strokeWidth', value: look.width ?? 0.15 }];
  return {
    uid: look.uid ?? newUid('dim'),
    type: 'dimension',
    name: '',
    props: { ...(Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as Record<string, PropValue>), ...(look.locked ? { locked: true } : {}) },
    rules,
    parent,
    children: [],
    ...(Object.keys(anchors).length ? { data: { anchors } } : {}),
  };
}

/**
 * Dimensions tied to objects that are about to go: they stay where they are now. `moved` can name where a
 * point goes instead (a new board outline), with what it ties to.
 */
export function releaseAnchorsOps(doc: Doc, engine: StyleEngine, gone: Iterable<string>, moved?: (at: Vec2) => { at: Vec2; anchor?: DimensionAnchor } | undefined): Op[] {
  const all = new Set<string>();
  const walk = (u: string) => {
    if (all.has(u)) return;
    all.add(u);
    doc.nodes.get(u)?.children.forEach(walk);
  };
  for (const u of gone) walk(u);
  const ops: Op[] = [];
  for (const n of doc.nodes.values()) {
    if (n.type !== 'dimension' || all.has(n.uid)) continue;
    const an = dimensionAnchors(n);
    const hit = (['start', 'end'] as const).filter((k) => an[k] && all.has(an[k]!.uid));
    if (!hit.length) continue;
    const pts = dimensionPoints(doc, engine, n);
    if (!pts) continue;
    const next: DimensionAnchors = { ...an };
    for (const k of hit) {
      const at = k === 'start' ? pts.a : pts.b;
      const to = moved?.(at);
      ops.push({ op: 'setRule', uid: n.uid, name: k, decl: { name: k, value: r4(to?.at ?? at) } });
      if (to?.anchor) next[k] = to.anchor;
      else delete next[k];
    }
    ops.push({ op: 'setData', uid: n.uid, key: 'anchors', value: Object.keys(next).length ? next : null });
  }
  return ops;
}

/** Corners and ends of drawn nodes, with what ties to them. */
export function nodeCorners(nodes: DocNode[]): { p: Vec2; anchor: DimensionAnchor }[] {
  return nodes.flatMap((n) =>
    n.rules.flatMap((r): { p: Vec2; anchor: DimensionAnchor }[] => {
      if ((r.name === 'start' || r.name === 'end') && vec(r.value)) return [{ p: r.value as Vec2, anchor: { uid: n.uid, key: r.name } }];
      return r.name === 'points' && Array.isArray(r.value) ? (r.value as Vec2[]).map((p, i) => ({ p, anchor: { uid: n.uid, i } })) : [];
    }),
  );
}

/** Where the points of the old outline go on a new one: sides to sides, so a dimension of the whole board stays one. */
export function outlineMove(old: Vec2[], next: { p: Vec2; anchor: DimensionAnchor }[]): (at: Vec2) => { at: Vec2; anchor?: DimensionAnchor } | undefined {
  const box = (l: Vec2[]) => ({ x0: Math.min(...l.map((p) => p.x)), x1: Math.max(...l.map((p) => p.x)), y0: Math.min(...l.map((p) => p.y)), y1: Math.max(...l.map((p) => p.y)) });
  if (!old.length || !next.length) return () => undefined;
  const o = box(old);
  const n = box(next.map((c) => c.p));
  const eq = (a: number, b: number) => Math.abs(a - b) < 1e-3;
  return (at) => {
    const x = eq(at.x, o.x0) ? n.x0 : eq(at.x, o.x1) ? n.x1 : undefined;
    const y = eq(at.y, o.y0) ? n.y0 : eq(at.y, o.y1) ? n.y1 : undefined;
    if (x === undefined && y === undefined) return undefined;
    // A corner on the same sides; of several, the nearest to where the point was.
    const want = { x: x ?? at.x, y: y ?? at.y };
    const on = next.filter(({ p }) => (x === undefined || eq(p.x, x)) && (y === undefined || eq(p.y, y)));
    const pool = on.length ? on : next.filter(({ p }) => (x !== undefined && eq(p.x, x)) || (y !== undefined && eq(p.y, y)));
    pool.sort((a, b) => Math.hypot(a.p.x - want.x, a.p.y - want.y) - Math.hypot(b.p.x - want.x, b.p.y - want.y));
    const c = pool[0];
    return c && { at: c.p, anchor: c.anchor };
  };
}

/** The dimensions whose points are tied to something (they are drawn anew when anything moves). */
export function anchoredDimensions(doc: Doc): string[] {
  const out: string[] = [];
  for (const n of doc.nodes.values()) if (n.type === 'dimension' && n.data?.anchors) out.push(n.uid);
  return out;
}

/** A dimension turned by `deg` with the rest of a selection: its points are turned by the caller. */
export function turnDimensionOps(n: DocNode, deg: number): Op[] {
  const p = dimensionProps(n);
  const ops: Op[] = [];
  const set = (key: string, value: PropValue) => ops.push({ op: 'setProp', uid: n.uid, key, value });
  const q = ((Math.round(deg / 90) % 4) + 4) % 4;
  if (p.kind === 'orthogonal' && q) {
    const h = place(p.vertical ? { x: p.height, y: 0 } : { x: 0, y: p.height }, { x: 0, y: 0 }, q * 90);
    const vertical = q % 2 ? !p.vertical : !!p.vertical;
    set('vertical', vertical);
    set('height', r6(vertical ? h.x : h.y));
  }
  if (p.textDx || p.textDy) {
    const t = place({ x: p.textDx ?? 0, y: p.textDy ?? 0 }, { x: 0, y: 0 }, deg);
    set('textDx', r6(t.x));
    set('textDy', r6(t.y));
  }
  return ops;
}
