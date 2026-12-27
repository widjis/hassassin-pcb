/**
 * Board editing helpers (docs/05-pcb-improvements.md, P5): flipping a part to the other side, locking,
 * the layout grid, and aligning / spreading parts.
 */
import type { Op } from './commands.ts';
import type { AlignMode } from './arrange.ts';
import { groupOf } from './groups.ts';
import { componentExtent } from './autoplace.ts';
import type { Doc, DocNode, RuleDecl, RuleValue, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';

const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);

/** F.* ↔ B.* (copper, silkscreen, mask, paste, courtyard, fabrication, adhesive). */
export function otherSide(layer: string): string {
  if (layer.startsWith('F.')) return `B.${layer.slice(2)}`;
  if (layer.startsWith('B.')) return `F.${layer.slice(2)}`;
  return layer;
}

const mirrorY = (p: Vec2): Vec2 => ({ x: p.x, y: p.y === 0 ? 0 : -p.y });
const negate = (a: number) => (a === 0 ? 0 : Math.round(((((-a) % 360) + 360) % 360) * 1e6) / 1e6);

/**
 * A rule of a part's pad, graphic or text as it is on the other side of the board (its own value when it does
 * not change). As in KiCad's files, the footprint is mirrored top to bottom: x stays, y changes its sign. A
 * text is written mirrored left to right, so it is turned half round as well.
 */
export function mirrorRuleToOtherSide(name: string, value: RuleValue, type?: DocNode['type']): RuleValue {
  if (['position', 'start', 'end', 'mid', 'center'].includes(name) && vec(value)) return mirrorY(value as Vec2);
  if (name === 'points' && Array.isArray(value)) return (value as Vec2[]).map(mirrorY);
  if (name === 'rotation' && typeof value === 'number') return negate(type === 'text' ? value - 180 : value);
  if (name === 'layer' && typeof value === 'string') return otherSide(value);
  if (name === 'layers' && Array.isArray(value)) return (value as string[]).map(otherSide);
  return value;
}

/**
 * Flip a part to the other side of the board as KiCad does: seen from the top, it is mirrored left to right
 * where it stands. Its pads, graphics and texts are mirrored top to bottom about its origin and moved to the
 * other side's layers (F.Cu ↔ B.Cu, F.SilkS ↔ B.SilkS …), and a rotation r becomes 180° − r; together that is
 * the mirror image. The rotation is then the one placement machines and 3D models count from.
 */
export function flipPartOps(doc: Doc, engine: StyleEngine, uid: string): Op[] {
  const el = doc.nodes.get(uid);
  if (el?.type !== 'element' || el.props.locked) return [];
  const ops: Op[] = [];
  const set = (n: DocNode, name: string, value: RuleValue) => ops.push({ op: 'setRule', uid: n.uid, name, decl: { name, value } as RuleDecl });
  const side = String(engine.get(uid, 'side')?.value ?? 'top');
  set(el, 'side', side === 'bottom' ? 'top' : 'bottom');
  set(el, 'rotation', negate(Number(engine.get(uid, 'rotation')?.value ?? 0) - 180));
  const walk = (n: DocNode) => {
    for (const c of n.children) {
      const k = doc.nodes.get(c);
      if (!k) continue;
      for (const r of k.rules) {
        const to = mirrorRuleToOtherSide(r.name, r.value, k.type);
        if (to !== r.value) set(k, r.name, to);
      }
      walk(k);
    }
  };
  walk(el);
  return ops;
}

/**
 * Parts flipped by versions before 0.5 were mirrored left to right, with a rotation that was 180° off the one
 * KiCad, placement machines and 3D models use. Seen by comparing the pads with the footprint; such a part gets
 * the usual form and stays exactly where it is. Returns how many there were.
 */
export function mendOldFlips(doc: Doc, footprint: (name: string) => { pads: { number: string; at: Vec2 }[] } | null): number {
  let mended = 0;
  const known = new Map<string, ReturnType<typeof footprint>>();
  const half = (r: RuleDecl, type: DocNode['type']): RuleDecl => {
    const back = (p: Vec2): Vec2 => ({ x: p.x === 0 ? 0 : -p.x, y: p.y === 0 ? 0 : -p.y });
    if (['position', 'start', 'end', 'mid', 'center'].includes(r.name) && vec(r.value)) return { ...r, value: back(r.value as Vec2) };
    // The outline of a pad is in the pad's own frame, which turns with it.
    if (r.name === 'points' && type !== 'pad' && Array.isArray(r.value)) return { ...r, value: (r.value as Vec2[]).map(back) };
    if (r.name === 'rotation' && typeof r.value === 'number') return { ...r, value: (((r.value + 180) % 360) + 360) % 360 };
    return r;
  };
  for (const el of doc.nodes.values()) {
    if (el.type !== 'element' || el.rules.find((r) => r.name === 'side')?.value !== 'bottom') continue;
    const name = String(el.props.Footprint ?? '');
    if (!known.has(name)) known.set(name, name ? footprint(name) : null);
    const fp = known.get(name);
    if (!fp) continue;
    const pads = el.children.map((c) => doc.nodes.get(c)).filter((n): n is DocNode => n?.type === 'pad');
    const fits = (f: (p: Vec2) => Vec2) => pads.length > 0 && pads.every((n) => {
      const at = vec(n.rules.find((r) => r.name === 'position')?.value);
      return !!at && fp.pads.some((p) => p.number === String(n.props.number ?? n.name) && Math.hypot(f(p.at).x - at.x, f(p.at).y - at.y) < 0.002);
    });
    if (fits(mirrorY) || !fits((p) => ({ x: -p.x, y: p.y }))) continue;
    mended++;
    el.rules = el.rules.some((r) => r.name === 'rotation') ? el.rules.map((r) => (r.name === 'rotation' ? half(r, el.type) : r)) : [...el.rules, { name: 'rotation', value: 180 }];
    const walk = (n: DocNode) => n.children.forEach((c) => {
      const k = doc.nodes.get(c);
      if (!k) return;
      const turned = k.rules.map((r) => half(r, k.type));
      k.rules = (k.type === 'pad' || k.type === 'text') && !turned.some((r) => r.name === 'rotation') ? [...turned, { name: 'rotation', value: 180 }] : turned;
      walk(k);
    });
    walk(el);
  }
  return mended;
}

/** Lock or unlock board items (parts, traces, vias, pours, graphics): locked items are not moved by
 *  dragging, rotating, the autoplacer or a shove. */
export function lockOps(doc: Doc, uids: Iterable<string>, locked: boolean): Op[] {
  const ops: Op[] = [];
  for (const u of uids) {
    const n = doc.nodes.get(u);
    if (!n || !['element', 'trace', 'via', 'fill', 'zone', 'line', 'arc', 'circle', 'polygon', 'rectangle', 'text', 'dimension', 'image'].includes(n.type)) continue;
    if (!!n.props.locked === locked) continue;
    ops.push({ op: 'setProp', uid: u, key: 'locked', value: locked ? true : null });
  }
  return ops;
}

/** Grid steps offered for the layout (mm): metric and inch steps. */
export const LAYOUT_GRIDS: { label: string; mm: number }[] = [
  { label: '0.05 mm', mm: 0.05 },
  { label: '0.1 mm', mm: 0.1 },
  { label: '0.25 mm', mm: 0.25 },
  { label: '0.5 mm', mm: 0.5 },
  { label: '1 mm', mm: 1 },
  { label: '5 mil', mm: 0.127 },
  { label: '10 mil', mm: 0.254 },
  { label: '25 mil', mm: 0.635 },
  { label: '50 mil', mm: 1.27 },
  { label: '100 mil', mm: 2.54 },
];

/** The layout grid of the project (the root's `gridSpacing`, default 0.5 mm). */
export function layoutGrid(doc: Doc, engine: StyleEngine): number {
  const v = engine.get(doc.rootId, 'gridSpacing')?.value;
  return typeof v === 'number' && v > 0 ? v : 0.5;
}

export function setLayoutGridOp(doc: Doc, mm: number): Op {
  return { op: 'setRule', uid: doc.rootId, name: 'gridSpacing', decl: { name: 'gridSpacing', value: mm } };
}

/**
 * Where each part goes to align or spread a selection of parts by their outlines (pads and courtyard), as
 * the schematic's Align (S8): to the left / right / top / bottom edge, the centre line, or evenly spread.
 */
export function alignPartsMoves(doc: Doc, engine: StyleEngine, copper: string[], uids: string[], mode: AlignMode): { uid: string; to: Vec2 }[] {
  const parts = uids.map((u) => doc.nodes.get(u)).filter((n): n is DocNode => n?.type === 'element' && !n.props.locked && !groupOf(doc, n));
  if (parts.length < 2) return [];
  const info = parts.map((n) => {
    const pos = vec(engine.get(n.uid, 'position')?.value) ?? { x: 0, y: 0 };
    const e = componentExtent(doc, engine, n, copper);
    return { n, pos, box: { minX: pos.x + e.minX, minY: pos.y + e.minY, maxX: pos.x + e.maxX, maxY: pos.y + e.maxY } };
  });
  const minX = Math.min(...info.map((i) => i.box.minX));
  const maxX = Math.max(...info.map((i) => i.box.maxX));
  const minY = Math.min(...info.map((i) => i.box.minY));
  const maxY = Math.max(...info.map((i) => i.box.maxY));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
  const out: { uid: string; to: Vec2 }[] = [];
  const shift = (i: (typeof info)[number], dx: number, dy: number) => (dx || dy) && out.push({ uid: i.n.uid, to: { x: r4(i.pos.x + dx), y: r4(i.pos.y + dy) } });
  if (mode === 'distributeX' || mode === 'distributeY') {
    const h = mode === 'distributeX';
    const s = info.slice().sort((a, b) => (h ? a.box.minX - b.box.minX : a.box.minY - b.box.minY));
    if (s.length < 3) return [];
    const total = s.reduce((t, i) => t + (h ? i.box.maxX - i.box.minX : i.box.maxY - i.box.minY), 0);
    const gap = ((h ? maxX - minX : maxY - minY) - total) / (s.length - 1);
    let at = h ? minX : minY;
    for (const i of s) {
      const lo = h ? i.box.minX : i.box.minY;
      if (h) shift(i, at - lo, 0);
      else shift(i, 0, at - lo);
      at += (h ? i.box.maxX - i.box.minX : i.box.maxY - i.box.minY) + gap;
    }
    return out;
  }
  for (const i of info) {
    if (mode === 'left') shift(i, minX - i.box.minX, 0);
    else if (mode === 'right') shift(i, maxX - i.box.maxX, 0);
    else if (mode === 'top') shift(i, 0, minY - i.box.minY);
    else if (mode === 'bottom') shift(i, 0, maxY - i.box.maxY);
    else if (mode === 'centerX') shift(i, cx - (i.box.minX + i.box.maxX) / 2, 0);
    else if (mode === 'centerY') shift(i, 0, cy - (i.box.minY + i.box.maxY) / 2);
  }
  return out;
}
