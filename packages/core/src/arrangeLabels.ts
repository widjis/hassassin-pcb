/**
 * Arranging the references of all parts together (docs/10-agent-eyes.md). Every part gets a list of places on
 * its four sides, lying or standing; places under a part, on a pad, over other silkscreen or off the board are
 * out, and so is one where the label could be taken for a neighbour's. The rest is weighed: clearly beside its own
 * part, lying rather than standing, not over a via's hole, and like its neighbours in a row. Parts with the fewest
 * places go first, a label may push another one out, and rounds of improvement follow. What finds no honest place
 * beside its part goes to free room near by, with a thin line to the part; so does a line to a label that stands a
 * little off. What has no room for that either is hidden and named, never put where it misleads.
 */
import type { Op } from './commands.ts';
import { boardOutline, collectCopper } from './copper.ts';
import { newUid } from './model.ts';
import { silkItems } from './drcChecks.ts';
import { frameOf, toLocal } from './frames.ts';
import { distToSegment, pointInPolygon, segSegDist, type BBox } from './geom.ts';
import { bodyBox, boxDistance, labelOwners, leaderOf, ownership, referenceText } from './labels.ts';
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
  placed: { ref: string; at: Vec2; size: number; standing: boolean; line?: boolean }[];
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
/** From this distance (mm) a thin line leads from the label to its part; this far it may stand with one. */
const LINE_FROM = 0.6;
const LINE_REACH = 4;
/** Longest line (mm): a longer one is not followed by the eye. */
const LINE_MAX = 3;
const LINE_WIDTH = 0.12;

type Side = 0 | 1 | 2 | 3; // above, below, left, right
interface Place { at: Vec2; box: BBox; side: Side; standing: boolean; size: number; cost: number; via: boolean; line?: [Vec2, Vec2] }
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
  const [outline, ...cutouts] = boardOutline(doc, engine).loops;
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
  const mine = new Set(labels.flatMap((l) => [l.t.uid, leaderOf(doc, l.el)?.uid ?? '']));
  const silk = silkItems(doc, engine).filter((s) => !mine.has(s.uid));
  const vias = [...doc.nodes.values()].filter((n) => n.type === 'via').map((n) => ({ at: engine.get(n.uid, 'position')?.value as Vec2, r: (Number(engine.get(n.uid, 'viaHole')?.value ?? 0.3) || 0.3) / 2 })).filter((v) => v.at);
  const holes = pads.filter((s) => s.layer === '__npth').map((s) => s.box);
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4;

  /** What is near a part, and whether a box or a line may be there. */
  const surroundings = (l: Label, reach: number) => {
    const far = (b: BBox) => boxDistance(b, l.own) > reach;
    const bodies = parts.filter((p) => p.back === l.back && !far(p.box));
    const layer = l.back ? copper[copper.length - 1] : copper[0];
    const metal = [...pads.filter((s) => s.layer === layer && !far(s.box)).map((s) => s.box), ...holes.filter((b) => !far(b))];
    const lines = silk.filter((s) => s.layer.startsWith('B.') === l.back && !far(s.box)).map((s) => ({ ...s, words: doc.nodes.get(s.uid)?.type === 'text' ? text(doc.nodes.get(s.uid)!) : undefined }));
    const onBoard = (box: BBox) =>
      [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }].every((q) => pointInPolygon(q, outline)) && !outline.some((q, i) => crosses(box, q, outline[(i + 1) % outline.length]!, TO_EDGE)) &&
      !cutouts.some((l) => pointInPolygon({ x: box.minX, y: box.minY }, l) || l.some((q, i) => crosses(box, q, l[(i + 1) % l.length]!, TO_EDGE)));
    const drawn = (box: BBox) => lines.some((o) => (o.words ? meet(box, o.box, o.words.length > 1 ? TO_TEXT : TO_SIGN) : meet(box, o.box, TO_SILK) && (o.areas.length > 0 || o.edges.some(([p, q, r]) => crosses(box, p, q, r + TO_SILK)))));
    return {
      bodies,
      free: (box: BBox) => onBoard(box) && !bodies.some((p) => meet(box, p.box, TO_PART)) && !metal.some((o) => meet(box, o, TO_PART)) && !drawn(box),
      /** A straight line that touches nothing but its own part's edge. */
      clear: (p: Vec2, q: Vec2) =>
        !bodies.some((o) => crosses(o.el === l.el ? { minX: o.box.minX + 0.03, minY: o.box.minY + 0.03, maxX: o.box.maxX - 0.03, maxY: o.box.maxY - 0.03 } : o.box, p, q, o.el === l.el ? 0 : 0.08)) &&
        !metal.some((o) => crosses(o, p, q, 0.15)) &&
        !lines.some((o) => (o.words || o.areas.length ? crosses(o.box, p, q, 0.15) : doc.nodes.get(o.uid)?.parent !== l.el.uid && o.edges.some(([c, d, r]) => segSegDist(p, q, c, d) < r + 0.15))),
    };
  };
  const shape = (l: Label, h: number, standing: boolean) => {
    const pts = textStrokes(l.ref, { pos: { x: 0, y: 0 }, size: h, rot: standing ? 90 : 0, justify: 'center', mirror: l.back, upright: true }).flat();
    const w = l.stroke(h) / 2;
    const b = { minX: Math.min(...pts.map((q) => q.x)) - w, minY: Math.min(...pts.map((q) => q.y)) - w, maxX: Math.max(...pts.map((q) => q.x)) + w, maxY: Math.max(...pts.map((q) => q.y)) + w };
    return { hx: (b.maxX - b.minX) / 2, hy: (b.maxY - b.minY) / 2, ox: (b.maxX + b.minX) / 2, oy: (b.maxY + b.minY) / 2 };
  };
  const overVia = (box: BBox) => vias.some((v) => boxDistance(box, { minX: v.at.x, maxX: v.at.x, minY: v.at.y, maxY: v.at.y }) < v.r);

  for (const l of labels) {
    const { bodies, free } = surroundings(l, 6);
    const mid = { x: (l.own.minX + l.own.maxX) / 2, y: (l.own.minY + l.own.maxY) / 2 };
    const half = { x: (l.own.maxX - l.own.minX) / 2, y: (l.own.maxY - l.own.minY) / 2 };
    for (const [k, h] of sizes.entries()) {
      // A smaller size only where the better ones have nothing to offer.
      if (k && l.places.length > 3) break;
      for (const standing of [false, true]) {
        const { hx, hy, ox, oy } = shape(l, h, standing);
        for (const side of [0, 1, 2, 3] as Side[]) for (let gap = TO_PART + 0.02; gap <= REACH; gap += gap < 0.5 ? 0.1 : 0.2) for (let s = -7; s <= 7; s++) {
          // Centred on the part, flush with one of its ends (±7), or anywhere between, which looks untidy.
          const flush = side < 2 ? half.x - hx : half.y - hy;
          if (Math.abs(s) > 6 && Math.abs(flush) < 0.1) continue;
          const along = side < 2 ? half.x + hx * 0.6 : half.y + hy * 0.6;
          const off = Math.abs(s) === 7 ? Math.sign(s) * flush : (s / 6) * along;
          const untidy = s === 0 ? 0 : Math.abs(s) === 7 ? 1.2 : 2.2 + Math.abs(s) / 4;
          const c = side < 2 ? { x: mid.x + off, y: side === 0 ? l.own.minY - gap - hy : l.own.maxY + gap + hy } : { x: side === 2 ? l.own.minX - gap - hx : l.own.maxX + gap + hx, y: mid.y + off };
          const box = { minX: c.x - hx, minY: c.y - hy, maxX: c.x + hx, maxY: c.y + hy };
          if (!free(box)) continue;
          const { margin } = ownership(box, l.own, l.ref, bodies);
          if (margin < CLEAR) continue;
          // Beside any other part it must not be nearer to that one, whatever its kind.
          const d = boxDistance(box, l.own);
          const lead = Math.min(Infinity, ...bodies.map((p) => (p.el === l.el ? Infinity : boxDistance(box, p.box) - d)));
          if (lead < 0.1) continue;
          // Its middle beyond the end of its part, it hangs under the next one.
          const past = side < 2 ? Math.abs(c.x - mid.x) - half.x : Math.abs(c.y - mid.y) - half.y;
          if (past > 0.4 && lead < 0.3) continue;
          const via = overVia(box);
          const cost = k * 5 + gap * 3 + untidy + (standing ? 2 : 0) + [0, 0.2, 0.5, 0.5][side]! + (via ? 0.8 : 0) + Math.max(0, 0.5 - margin) * 4 + Math.max(0, 0.3 - lead) * 4 + Math.max(0, past) * 10;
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
    const inLine = Math.abs(a.own.minX + a.own.maxX - b.own.minX - b.own.maxX) < 1.2 || Math.abs(a.own.minY + a.own.maxY - b.own.minY - b.own.maxY) < 1.2;
    a.mates.push({ j, row: same && inLine && boxDistance(a.own, b.own) < 2.5 });
  }));
  const at: (Place | null)[] = labels.map(() => null);
  const clash = (p: Place, q: Place) => meet(p.box, q.box, TO_TEXT);
  const match = (p: Place, q: Place) => (p.side === q.side ? 0 : 1.5) + (p.standing === q.standing ? 0 : 1) + (p.size === q.size ? 0 : 0.5);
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

  // One still without a place: others move over for it, up to three deep.
  const fit = (i: number, depth: number, fixed: Set<number>): boolean => {
    for (const p of labels[i]!.places) {
      const hit = labels[i]!.mates.filter((m) => at[m.j] && clash(p, at[m.j]!)).map((m) => m.j);
      if (hit.length && (!depth || hit.length > 2 || hit.some((j) => fixed.has(j)))) continue;
      const was = at.slice();
      for (const j of hit) at[j] = null;
      at[i] = p;
      const held = new Set([...fixed, i]);
      if (hit.every((j) => fit(j, depth - 1, held) && held.add(j))) return true;
      was.forEach((q, j) => (at[j] = q));
    }
    return false;
  };
  labels.forEach((_, i) => at[i] || fit(i, 3, new Set()));

  // Labels beside each other on nearly the same line go on one line: what is off by a hair looks like a mistake.
  for (let round = 0; round < 3; round++) labels.forEach((l, i) => {
    const p = at[i];
    if (!p) return;
    const axis = p.side < 2 ? 'y' : 'x', [lo, hi] = axis === 'y' ? (['minY', 'maxY'] as const) : (['minX', 'maxX'] as const);
    // On the left of the parts the right ends line up, on their right the left ends.
    const edge = (b: BBox) => (p.side === 2 ? b[hi] : p.side === 3 ? b[lo] : (b[lo] + b[hi]) / 2);
    const row = l.mates.filter((m) => at[m.j] && at[m.j]!.side === p.side && at[m.j]!.standing === p.standing && boxDistance(at[m.j]!.box, p.box) < 3 && Math.abs(edge(at[m.j]!.box) - edge(p.box)) < 0.4).map((m) => edge(at[m.j]!.box));
    if (!row.length) return;
    // Outward, so that none comes too near its part.
    const all = [...row, edge(p.box)], to = p.side === 0 || p.side === 2 ? Math.min(...all) : Math.max(...all), d = to - edge(p.box);
    if (Math.abs(d) < 1e-6) return;
    const box = { ...p.box, [lo]: p.box[lo] + d, [hi]: p.box[hi] + d };
    const { free, bodies } = surroundings(l, 4);
    if (!free(box) || l.mates.some((m) => at[m.j] && meet(box, at[m.j]!.box, TO_TEXT)) || ownership(box, l.own, l.ref, bodies).margin < CLEAR || bodies.some((b) => b.el !== l.el && boxDistance(box, b.box) < boxDistance(box, l.own) + 0.1)) return;
    at[i] = { ...p, box, at: { ...p.at, [axis]: p.at[axis] + d }, via: overVia(box) };
  });

  // Lines: to labels a little off, and to those that find room only further away.
  const lines: { i: number; line: [Vec2, Vec2] }[] = [];
  const others = (i: number) => labels[i]!.mates.concat(labels.flatMap((o, j) => (j !== i && o.back === labels[i]!.back && !labels[i]!.mates.some((m) => m.j === j) ? [{ j, row: false }] : [])));
  /** The shortest free line from the edge of the part to the label. */
  const lineTo = (i: number, box: BBox, clear: (p: Vec2, q: Vec2) => boolean, least = 0.4): [Vec2, Vec2] | undefined => {
    const o = labels[i]!.own;
    const near = others(i).flatMap((m) => (at[m.j] ? [at[m.j]!.box] : []));
    const ends: Vec2[] = [];
    for (const k of [0.5, 0.25, 0.75, 0, 1]) ends.push({ x: o.minX + k * (o.maxX - o.minX), y: o.minY }, { x: o.minX + k * (o.maxX - o.minX), y: o.maxY }, { x: o.minX, y: o.minY + k * (o.maxY - o.minY) }, { x: o.maxX, y: o.minY + k * (o.maxY - o.minY) });
    const starts: Vec2[] = [];
    const cx = (box.minX + box.maxX) / 2, cy = (box.minY + box.maxY) / 2;
    starts.push({ x: cx, y: box.minY - 0.2 }, { x: cx, y: box.maxY + 0.2 }, { x: box.minX - 0.2, y: cy }, { x: box.maxX + 0.2, y: cy });
    return starts
      .flatMap((p) => ends.map((q): [Vec2, Vec2] => [p, q]))
      .map((s) => ({ s, d: Math.hypot(s[0].x - s[1].x, s[0].y - s[1].y) }))
      .filter((s) => s.d > least)
      .sort((a, b) => a.d - b.d)
      .find(({ s: [p, q] }) => !crosses(box, p, q, 0.05) && clear(p, q) && !near.some((b) => crosses(b, p, q, 0.12)) && !lines.some((x) => labels[x.i]!.back === labels[i]!.back && segSegDist(p, q, x.line[0], x.line[1]) < 0.3))?.s;
  };
  const missesLines = (i: number, box: BBox) => !lines.some((x) => labels[x.i]!.back === labels[i]!.back && crosses(box, x.line[0], x.line[1], 0.15));
  labels.forEach((l, i) => {
    const p = at[i];
    if (!p || boxDistance(p.box, l.own) < LINE_FROM) return;
    const line = lineTo(i, p.box, surroundings(l, 3).clear);
    if (line) (at[i] = { ...p, line }), lines.push({ i, line });
  });
  const goOut = (i: number): boolean => {
    const l = labels[i]!;
    // A text of its own on the board goes along with its part only when it is near.
    const reach = l.t.parent === l.el.uid ? LINE_REACH : 2.5;
    const { bodies, free, clear } = surroundings(l, reach + 3);
    const taken = others(i).flatMap((m) => (at[m.j] ? [at[m.j]!.box] : []));
    const tries: Place[] = [];
    for (const [k, h] of sizes.entries()) for (const standing of [false, true]) {
      const { hx, hy, ox, oy } = shape(l, h, standing);
      for (let x = l.own.minX - reach - hx; x <= l.own.maxX + reach + hx; x += 0.2) for (let y = l.own.minY - reach - hy; y <= l.own.maxY + reach + hy; y += 0.2) {
        const box = { minX: x - hx, minY: y - hy, maxX: x + hx, maxY: y + hy };
        const d = boxDistance(box, l.own);
        if (d < 0.9 || d > reach || taken.some((o) => meet(box, o, TO_TEXT)) || !missesLines(i, box) || !free(box)) continue;
        // Next to another part of its kind the line is not enough.
        if (ownership(box, l.own, l.ref, bodies).margin + d < 0.6) continue;
        const via = overVia(box);
        // Away from other parts, as the line must tell the owner and nothing else should seem to.
        const next = Math.min(1, ...bodies.map((p) => (p.el === l.el ? 1 : boxDistance(box, p.box))));
        tries.push({ at: { x: x - ox, y: y - oy }, box, side: 0, standing, size: h, via, cost: d + k * 0.8 + (standing ? 0.6 : 0) + (via ? 1.5 : 0) + (1 - next) * 1.5 });
      }
    }
    for (const p of tries.sort((a, b) => a.cost - b.cost)) {
      // A short stroke beside the letters would read as one of them.
      const line = lineTo(i, p.box, clear, 0.8);
      if (!line || Math.hypot(line[0].x - line[1].x, line[0].y - line[1].y) > LINE_MAX) continue;
      at[i] = { ...p, line };
      lines.push({ i, line });
      return true;
    }
    return false;
  };
  // The names a person looks for first.
  for (const i of labels.map((_, k) => k).filter((k) => !at[k]).sort((a, b) => Number(minor[a]) - Number(minor[b]))) {
    if (goOut(i)) continue;
    // A neighbour whose label can go out instead makes room.
    for (const p of labels[i]!.places) {
      const hit = others(i).filter((m) => at[m.j] && clash(p, at[m.j]!));
      const j = hit[0]?.j;
      if (hit.length !== 1 || j === undefined || at[j]!.line || !missesLines(i, p.box)) continue;
      const was = at[j]!;
      (at[i] = p), (at[j] = null);
      if (goOut(j)) break;
      (at[i] = null), (at[j] = was);
    }
  }

  const set = (uid: string, name: string, value: RuleDecl['value']) => {
    if (JSON.stringify(engine.get(uid, name)?.value) !== JSON.stringify(value)) out.ops.push({ op: 'setRule', uid, name, decl: { name, value } });
  };
  labels.forEach((l, i) => {
    const p = at[i];
    const had = leaderOf(doc, l.el);
    const f0 = frameOf(doc, engine, had ?? referenceText(doc, engine, l.el) ?? l.t);
    const ends = p?.line?.map((q) => toLocal(f0, q)).map((q) => ({ x: r4(q.x), y: r4(q.y) }));
    const layer = l.back ? 'B.SilkS' : 'F.SilkS';
    if (had && ends) {
      set(had.uid, 'start', ends[0]!);
      set(had.uid, 'end', ends[1]!);
      set(had.uid, 'layer', layer);
    } else if (had) out.ops.push({ op: 'remove', uid: had.uid });
    else if (ends) {
      const uid = newUid('ld');
      const rules: RuleDecl[] = [{ name: 'start', value: ends[0]! }, { name: 'end', value: ends[1]! }, { name: 'layer', value: layer }, { name: 'strokeWidth', value: LINE_WIDTH }];
      out.ops.push({ op: 'add', parent: l.el.uid, index: l.el.children.length, tree: { nodes: [{ uid, type: 'line', name: '', props: { leader: true }, rules, parent: l.el.uid, children: [] }] } });
    }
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
    out.placed.push({ ref: l.ref, at: { x: r4(p.at.x), y: r4(p.at.y) }, size: p.size, standing: p.standing, ...(p.line ? { line: true } : {}) });
    if (p.via) out.onVia.push(l.ref);
  });
  return out;
}
