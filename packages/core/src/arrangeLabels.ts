/**
 * Arranging the references of all parts together (docs/10-agent-eyes.md). Every part gets a list of places on
 * its four sides, lying or standing; places under a part, on a pad, over other silkscreen or off the board are
 * out, and so is one where the label could be taken for a neighbour's. The rest is weighed: clearly beside its own
 * part, lying rather than standing, not over a via's hole, and like its neighbours in a row. Parts with the fewest
 * places go first, a label may push another one out, and rounds of improvement follow. What finds no honest place
 * is hidden and named, never put where it misleads.
 */
import type { Op } from './commands.ts';
import { boardOutline, collectCopper } from './copper.ts';
import { silkItems } from './drcChecks.ts';
import { frameOf, toLocal } from './frames.ts';
import { distToSegment, pointInPolygon, type BBox } from './geom.ts';
import { bodyBox, boxDistance, labelOwners, ownership, referenceText } from './labels.ts';
import type { Doc, DocNode, RuleDecl, Vec2 } from './model.ts';
import { textStrokes } from './strokeFont.ts';
import type { StyleEngine } from './style.ts';

export interface ArrangeOptions {
  /** Only these parts; the labels of the others stay where they are. */
  refs?: string[];
  /** Height of the letters (mm), and the smallest that may be used where that finds no room. */
  size?: number;
  minSize?: number;
}

export interface ArrangeResult {
  ops: Op[];
  placed: { ref: string; at: Vec2; size: number; standing: boolean }[];
  /** Hidden, because no place would say clearly whose label it is. */
  noRoom: string[];
  /** Placed over the hole of a via: the letters are cut there. */
  onVia: string[];
}

/** Mounting holes and fiducials are found without a label. */
const UNNAMED = /^(H|MH|FID|LOGO)\d*$/i;
/** Room (mm) round a label: to a part, to other silkscreen, to the board edge. */
const TO_PART = 0.1;
const TO_SILK = 0.12;
/** Between two texts, so that they do not read as one word, and to a lone sign (+, -). */
const TO_TEXT = 0.18;
const TO_SIGN = 0.7;
const TO_EDGE = 0.3;
/** A label is this much nearer to its own part than to another of the same kind, or it is not placed. */
const CLEAR = 0.15;
/** How far from its part (mm) a label may stand. */
const REACH = 1.2;

type Side = 0 | 1 | 2 | 3; // above, below, left, right
interface Place { at: Vec2; box: BBox; side: Side; standing: boolean; size: number; cost: number; via: boolean }
interface Label { ref: string; el: DocNode; t: DocNode; back: boolean; own: BBox; stroke: (size: number) => number; places: Place[]; mates: { j: number; row: boolean }[] }

const meet = (a: BBox, b: BBox, gap: number) => a.minX - gap < b.maxX && b.minX < a.maxX + gap && a.minY - gap < b.maxY && b.minY < a.maxY + gap;
const crosses = (b: BBox, p: Vec2, q: Vec2, r: number) => {
  if (Math.max(p.x, q.x) + r <= b.minX || Math.min(p.x, q.x) - r >= b.maxX || Math.max(p.y, q.y) + r <= b.minY || Math.min(p.y, q.y) - r >= b.maxY) return false;
  const c = [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }];
  const inside = (o: Vec2) => o.x > b.minX && o.x < b.maxX && o.y > b.minY && o.y < b.maxY;
  if (inside(p) || inside(q) || c.some((o) => distToSegment(o, p, q) < r)) return true;
  const side = (o: Vec2) => Math.sign((q.x - p.x) * (o.y - p.y) - (q.y - p.y) * (o.x - p.x));
  return new Set(c.map(side)).size > 1;
};

export function arrangeLabels(doc: Doc, engine: StyleEngine, copper: string[], opts: ArrangeOptions = {}): ArrangeResult {
  const out: ArrangeResult = { ops: [], placed: [], noRoom: [], onVia: [] };
  const outline = boardOutline(doc, engine).loops[0];
  if (!outline) return out;
  const size = opts.size ?? 0.8;
  const least = Math.min(size, opts.minSize ?? 0.7);
  const sizes = [size];
  for (let s = size - 0.1; s > least - 1e-6; s -= 0.1) sizes.push(Math.round(s * 100) / 100);
  if (sizes[sizes.length - 1]! > least + 1e-6) sizes.push(least);

  const elements = [...doc.nodes.values()].filter((n) => n.type === 'element' && engine.get(n.uid, 'enabled')?.value !== false && n.children.some((c) => doc.nodes.get(c)?.type === 'pad'));
  const text = (t: DocNode) => String(engine.get(t.uid, 'text')?.value ?? t.name);
  const layerOf = (u: string) => String(engine.get(u, 'layer')?.value ?? '');
  // A text on the board that is just the reference of a part is that part's label; the one in its footprint stays hidden.
  const loose = new Map<string, DocNode>();
  const named = new Set<string>();
  for (const [uid, el] of labelOwners(doc, engine)) {
    const words = text(doc.nodes.get(uid)!).split(/\s+/);
    if (words.length === 1 && words[0] === el.name) loose.set(el.uid, doc.nodes.get(uid)!);
    // "JP1 OPEN" says the reference already.
    else if (words.includes(el.name)) named.add(el.uid);
  }
  const pads = collectCopper(doc, engine, copper).filter((s) => s.kind === 'pad');
  const sideOf = (el: DocNode): boolean => {
    const t = referenceText(doc, engine, el);
    if (t) return layerOf(t.uid).startsWith('B.');
    const on = new Set(pads.filter((s) => doc.nodes.get(s.uid)?.parent === el.uid).map((s) => s.layer));
    return on.has(copper[copper.length - 1]!) && !on.has(copper[0]!);
  };
  const parts = elements.map((el) => ({ el, ref: el.name, back: sideOf(el), box: bodyBox(doc, engine, el, copper) }));
  const asked = opts.refs?.length ? new Set(opts.refs) : null;
  const labels: Label[] = [];
  for (const p of parts) {
    if (UNNAMED.test(p.ref) || (asked && !asked.has(p.ref))) continue;
    const t = loose.get(p.el.uid) ?? referenceText(doc, engine, p.el);
    if (!t || t.props.locked) continue;
    if (named.has(p.el.uid) && !loose.has(p.el.uid)) {
      if (engine.get(t.uid, 'visible')?.value !== false) out.ops.push({ op: 'setRule', uid: t.uid, name: 'visible', decl: { name: 'visible', value: false } });
      continue;
    }
    const w = Number(engine.get(t.uid, 'strokeWidth')?.value ?? 0) || 0;
    labels.push({ ref: p.ref, el: p.el, t, back: layerOf(t.uid).startsWith('B.'), own: p.box, stroke: (h) => (w > 0 && w <= h * 0.2 ? w : Math.max(0.1, Math.round(h * 15) / 100)), places: [], mates: [] });
  }
  const mine = new Set(labels.map((l) => l.t.uid));
  const silk = silkItems(doc, engine).filter((s) => !mine.has(s.uid));
  const vias = [...doc.nodes.values()].filter((n) => n.type === 'via').map((n) => ({ at: engine.get(n.uid, 'position')?.value as Vec2, r: (Number(engine.get(n.uid, 'viaHole')?.value ?? 0.3) || 0.3) / 2 })).filter((v) => v.at);
  const holes = pads.filter((s) => s.layer === '__npth').map((s) => s.box);
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

  for (const l of labels) {
    const reach = 6;
    const far = (b: BBox) => boxDistance(b, l.own) > reach;
    const bodies = parts.filter((p) => p.back === l.back && !far(p.box));
    const layer = l.back ? copper[copper.length - 1] : copper[0];
    const inWay = [...bodies.map((p) => p.box), ...pads.filter((s) => s.layer === layer && !far(s.box)).map((s) => s.box), ...holes.filter((b) => !far(b))];
    const lines = silk.filter((s) => s.layer.startsWith('B.') === l.back && !far(s.box)).map((s) => ({ ...s, words: doc.nodes.get(s.uid)?.type === 'text' ? text(doc.nodes.get(s.uid)!) : undefined }));
    const mid = { x: (l.own.minX + l.own.maxX) / 2, y: (l.own.minY + l.own.maxY) / 2 };
    const half = { x: (l.own.maxX - l.own.minX) / 2, y: (l.own.maxY - l.own.minY) / 2 };
    for (const [k, h] of sizes.entries()) {
      // A smaller size only where the better ones have nothing to offer.
      if (k && l.places.length > 3) break;
      for (const standing of [false, true]) {
        const pts = textStrokes(l.ref, { pos: { x: 0, y: 0 }, size: h, rot: standing ? 90 : 0, justify: 'center', mirror: l.back, upright: true }).flat();
        const w = l.stroke(h) / 2;
        const b0 = { minX: Math.min(...pts.map((q) => q.x)) - w, minY: Math.min(...pts.map((q) => q.y)) - w, maxX: Math.max(...pts.map((q) => q.x)) + w, maxY: Math.max(...pts.map((q) => q.y)) + w };
        const hx = (b0.maxX - b0.minX) / 2, hy = (b0.maxY - b0.minY) / 2, ox = (b0.maxX + b0.minX) / 2, oy = (b0.maxY + b0.minY) / 2;
        for (const side of [0, 1, 2, 3] as Side[]) for (let gap = TO_PART + 0.02; gap <= REACH; gap += gap < 0.5 ? 0.1 : 0.2) for (let s = -6; s <= 6; s++) {
          const along = side < 2 ? half.x + hx * 0.6 : half.y + hy * 0.6;
          const c = side < 2 ? { x: mid.x + (s / 6) * along, y: side === 0 ? l.own.minY - gap - hy : l.own.maxY + gap + hy } : { x: side === 2 ? l.own.minX - gap - hx : l.own.maxX + gap + hx, y: mid.y + (s / 6) * along };
          const box = { minX: c.x - hx, minY: c.y - hy, maxX: c.x + hx, maxY: c.y + hy };
          const corners = [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }];
          if (!corners.every((q) => pointInPolygon(q, outline)) || outline.some((q, i) => crosses(box, q, outline[(i + 1) % outline.length]!, TO_EDGE))) continue;
          if (inWay.some((o) => meet(box, o, TO_PART))) continue;
          const { margin } = ownership(box, l.own, l.ref, bodies);
          if (margin < CLEAR) continue;
          // Beside any other part it must not be nearer to that one, whatever its kind.
          const d = boxDistance(box, l.own);
          const lead = Math.min(Infinity, ...bodies.map((p) => (p.el === l.el ? Infinity : boxDistance(box, p.box) - d)));
          if (lead < 0.1) continue;
          // Its middle beyond the end of its part, it hangs under the next one.
          const past = side < 2 ? Math.abs(c.x - mid.x) - half.x : Math.abs(c.y - mid.y) - half.y;
          if (past > 0.4 && lead < 0.3) continue;
          if (lines.some((o) => o.words ? meet(box, o.box, o.words.length > 1 ? TO_TEXT : TO_SIGN) : meet(box, o.box, TO_SILK) && (o.areas.length > 0 || o.edges.some(([p, q, r]) => crosses(box, p, q, r + TO_SILK))))) continue;
          const via = vias.some((v) => boxDistance(box, { minX: v.at.x, maxX: v.at.x, minY: v.at.y, maxY: v.at.y }) < v.r);
          const cost = k * 5 + gap * 3 + (Math.abs(s) / 6) * 0.8 + (standing ? 1.2 : 0) + [0, 0.2, 0.5, 0.5][side]! + (via ? 3 : 0) + Math.max(0, 0.6 - margin) * 6 + Math.max(0, 0.3 - lead) * 6 + Math.max(0, past) * 10;
          l.places.push({ at: { x: c.x - ox, y: c.y - oy }, box, side, standing, size: h, cost, via });
        }
      }
    }
    l.places.sort((a, b) => a.cost - b.cost);
  }

  // Neighbours: labels that can get in each other's way, and parts of one size in a row, whose labels should match.
  labels.forEach((a, i) => labels.forEach((b, j) => {
    if (i === j || a.back !== b.back || boxDistance(a.own, b.own) > 8) return;
    const [aw, ah, bw, bh] = [a.own.maxX - a.own.minX, a.own.maxY - a.own.minY, b.own.maxX - b.own.minX, b.own.maxY - b.own.minY];
    const same = Math.abs(aw - bw) < 0.3 && Math.abs(ah - bh) < 0.3;
    const inLine = Math.abs(a.own.minX - b.own.minX) < 0.3 || Math.abs(a.own.minY - b.own.minY) < 0.3;
    a.mates.push({ j, row: same && inLine && boxDistance(a.own, b.own) < 2 });
  }));
  const at: (Place | null)[] = labels.map(() => null);
  const clash = (p: Place, q: Place) => meet(p.box, q.box, TO_TEXT);
  const match = (p: Place, q: Place) => (p.side === q.side ? 0 : 0.8) + (p.standing === q.standing ? 0 : 0.8) + (p.size === q.size ? 0 : 0.3);
  const price = (i: number, p: Place) => {
    let c = p.cost;
    for (const m of labels[i]!.mates) if (m.row && at[m.j]) c += match(p, at[m.j]!);
    return c;
  };
  // First places: the most constrained first; a label may push others out, dearer each time it happens to them.
  const pushed = labels.map(() => 0);
  // In a fight for the last place a resistor or capacitor gives way: a fuse, connector or chip is looked for by name.
  const minor = labels.map((l) => /^[RC]\d/i.test(l.ref));
  const queue = labels.map((_, i) => i).filter((i) => labels[i]!.places.length).sort((a, b) => labels[a]!.places.length - labels[b]!.places.length);
  for (let n = 0; queue.length && n < labels.length * 60; n++) {
    const i = queue.shift()!;
    let best: { p: Place; out: number[]; c: number } | null = null;
    for (const p of labels[i]!.places) {
      if (best && p.cost >= best.c) break;
      const hit = labels[i]!.mates.filter((m) => at[m.j] && clash(p, at[m.j]!)).map((m) => m.j);
      if (minor[i] && hit.some((j) => !minor[j])) continue;
      const c = price(i, p) + hit.reduce((s, j) => s + 6 + 3 * pushed[j]!, 0);
      if (!best || c < best.c) best = { p, out: hit, c };
    }
    if (!best) continue;
    for (const j of best.out) (at[j] = null), pushed[j]!++, queue.push(j);
    at[i] = best.p;
  }
  // Improvement: each label in turn takes the best place that is free now.
  for (let round = 0; round < 12; round++) {
    let changed = false;
    labels.forEach((l, i) => {
      const now = at[i] ? price(i, at[i]!) : Infinity;
      let best = { p: at[i]!, c: now };
      for (const p of l.places) {
        if (p.cost >= best.c) break;
        if (p === at[i] || l.mates.some((m) => at[m.j] && clash(p, at[m.j]!))) continue;
        const c = price(i, p);
        if (c < best.c - 1e-6) best = { p, c };
      }
      if (best.p && best.p !== at[i]) (at[i] = best.p), (changed = true);
    });
    if (!changed) break;
  }

  const set = (uid: string, name: string, value: RuleDecl['value']) => {
    if (JSON.stringify(engine.get(uid, name)?.value) !== JSON.stringify(value)) out.ops.push({ op: 'setRule', uid, name, decl: { name, value } });
  };
  labels.forEach((l, i) => {
    const p = at[i];
    if (!p) {
      out.noRoom.push(l.ref);
      set(l.t.uid, 'visible', false);
      return;
    }
    const f = frameOf(doc, engine, l.t);
    const q = toLocal(f, p.at);
    const rot = (((p.standing ? 90 : 0) - f.rot) % 360 + 360) % 360;
    set(l.t.uid, 'visible', true);
    set(l.t.uid, 'position', { x: r4(q.x), y: r4(q.y) });
    set(l.t.uid, 'rotation', r4(rot));
    set(l.t.uid, 'fontSize', p.size);
    set(l.t.uid, 'strokeWidth', l.stroke(p.size));
    if ((engine.get(l.t.uid, 'justify')?.value ?? 'center') !== 'center') set(l.t.uid, 'justify', 'center');
    out.placed.push({ ref: l.ref, at: { x: r4(p.at.x), y: r4(p.at.y) }, size: p.size, standing: p.standing });
    if (p.via) out.onVia.push(l.ref);
  });
  return out;
}
