/**
 * Resistors in rows (docs/10-agent-eyes.md). A capacitor stands where its pin wants it; a resistor may stand a few
 * millimetres off, so its place can be chosen for order. What each one is for is read from the nets: pull-ups of one
 * supply, the two halves of a divider, a gate resistor with its pull-down. Those form a group, turned the same way,
 * at one pitch, on one line, as near to the pins they serve as free room allows and off the way of power and switching
 * traces. A single resistor lines up with a
 * neighbour. Traces are not looked at: nets of moved parts have to be routed again.
 */
import type { Op } from './commands.ts';
import { boardOutline, collectCopper } from './copper.ts';
import { distToSegment, pointInPolygon, type BBox } from './geom.ts';
import { keepoutAreas } from './keepout.ts';
import { bodyBox } from './labels.ts';
import type { Doc, DocNode, Vec2 } from './model.ts';
import { padGeom } from './frames.ts';
import { groundNets, partInfos, supplyNets } from './partKind.ts';
import type { StyleEngine } from './style.ts';

export type RowRole = 'divider' | 'pull-up' | 'pull-down' | 'gate' | 'series' | 'single';
export interface PartRow {
  refs: string[];
  role: RowRole;
  /** The net they share, and the pins they serve ("U1.16"). */
  net: string;
  serves: string[];
  /** Total distance (mm) from their pads to what they connect to, before and after. */
  before: number;
  after: number;
  at: Vec2;
  upright: boolean;
  /** Stands on traces that carry current or switch: those would have to give way. */
  onPower: boolean;
}
export interface RowsOptions {
  refs?: string[];
  /** Also parts with traces on their pads (default: those stay). Their nets have to be routed again. */
  routed?: boolean;
  /** Room (mm) between two parts of a row, and to other parts. */
  gap?: number;
  /** Most parts in one row (default 4). */
  longest?: number;
  /** Price (mm of distance) of standing on a signal trace that is laid already (default 1). */
  onTrace?: number;
  /** Price of each mm a row lies from where its parts stand now (default 0.05); 1 or more on a routed board. */
  stay?: number;
  /** Price of a row that is on no line with a part nearby (default 1.2). */
  line?: number;
  /** Middles of rows that were tried before: another place, 0.8 mm away or turned otherwise. */
  not?: { at: Vec2; upright: boolean }[];
}
export interface RowsResult {
  ops: Op[];
  rows: PartRow[];
  moved: string[];
  /** Nets whose traces no longer end on the pads of moved parts. */
  nets: string[];
  /** Resistors that found no better place and stay, and those that stay because they are routed. */
  kept: string[];
  routed: string[];
  /** What belongs together, whether it moved or not. */
  groups: string[][];
}

interface Part { el: DocNode; ref: string; at: Vec2; rot: number; back: boolean; box: BBox; pads: { net: string; name: string; at: Vec2 }[]; size: string }

const turn = (p: Vec2, deg: number): Vec2 => {
  const a = (deg * Math.PI) / 180, c = Math.round(Math.cos(a) * 1e9) / 1e9, s = Math.round(Math.sin(a) * 1e9) / 1e9;
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};
const mid = (b: BBox): Vec2 => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });
const meets = (a: BBox, b: BBox, gap: number) => a.minX - gap < b.maxX - 1e-6 && b.minX < a.maxX + gap - 1e-6 && a.minY - gap < b.maxY - 1e-6 && b.minY < a.maxY + gap - 1e-6;

/** Whether a segment passes through a box. */
const hits = (b: BBox, p: Vec2, q: Vec2): boolean => {
  let t0 = 0, t1 = 1;
  for (const [o, d, lo, hi] of [[p.x, q.x - p.x, b.minX, b.maxX], [p.y, q.y - p.y, b.minY, b.maxY]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return false;
      continue;
    }
    const [a, z] = [(lo - o) / d, (hi - o) / d].sort((u, v) => u - v) as [number, number];
    t0 = Math.max(t0, a), t1 = Math.min(t1, z);
  }
  return t0 <= t1;
};

export function arrangeRows(doc: Doc, engine: StyleEngine, copper: string[], opts: RowsOptions = {}): RowsResult {
  const out: RowsResult = { ops: [], rows: [], moved: [], nets: [], kept: [], routed: [], groups: [] };
  const [outline, ...loops] = boardOutline(doc, engine).loops;
  const cutouts = loops.map((l) => ({ l, minX: Math.min(...l.map((q) => q.x)), minY: Math.min(...l.map((q) => q.y)), maxX: Math.max(...l.map((q) => q.x)), maxY: Math.max(...l.map((q) => q.y)) }));
  if (!outline) return out;
  const gap = opts.gap ?? 0.15;
  const parts: Part[] = [];
  for (const el of doc.nodes.values()) {
    if (el.type !== 'element' || engine.get(el.uid, 'enabled')?.value === false) continue;
    const pads = el.children.map((c) => doc.nodes.get(c)!).filter((n) => n?.type === 'pad').flatMap((n) => {
      const g = padGeom(doc, engine, n, copper);
      if (!g) return [];
      const xs = g.outline.map((p) => p.x), ys = g.outline.map((p) => p.y);
      return [{ net: String(n.props.net ?? ''), name: String(n.props.number ?? n.name), at: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 } }];
    });
    const at = engine.get(el.uid, 'position')?.value as Vec2 | undefined;
    if (!at || !pads.length) continue;
    const box = bodyBox(doc, engine, el, copper);
    const rot = Number(engine.get(el.uid, 'rotation')?.value ?? 0) || 0;
    const wh = [box.maxX - box.minX, box.maxY - box.minY].map((v) => v.toFixed(1)).sort();
    parts.push({ el, ref: el.name, at, rot, back: String(engine.get(el.uid, 'side')?.value ?? 'top') === 'bottom', box, pads, size: wh.join('x') });
  }
  const pinsOf = new Map<string, { p: Part; name: string; at: Vec2 }[]>();
  for (const p of parts) for (const q of p.pads) if (q.net) (pinsOf.get(q.net) ?? pinsOf.set(q.net, []).get(q.net)!).push({ p, name: `${p.ref}.${q.name}`, at: q.at });

  const ground = groundNets(doc), supply = supplyNets(partInfos(doc), ground);
  const asked = opts.refs?.length ? new Set(opts.refs) : null;
  const square = (r: number) => Math.abs(r / 90 - Math.round(r / 90)) < 1e-6;
  const shapes = collectCopper(doc, engine, copper);
  const ends = shapes.filter((s) => s.kind === 'trace' || s.kind === 'via');
  const padsOf = (p: Part) => shapes.filter((s) => s.kind === 'pad' && doc.nodes.get(s.uid)?.parent === p.el.uid);
  const onTraces = (p: Part) => padsOf(p).some((q) => ends.some((s) => s.layer === q.layer && s.net === q.net && s.edges.some((e) => hits(q.box, e[0], e[1]))));
  let free = parts.filter((p) => /^R\d/i.test(p.ref) && p.pads.length === 2 && p.pads[0]!.net !== p.pads[1]!.net && square(p.rot) && !p.el.props.locked && (!asked || asked.has(p.ref)));
  if (!opts.routed) {
    out.routed = free.filter(onTraces).map((p) => p.ref);
    free = free.filter((p) => !out.routed.includes(p.ref));
  }
  if (!free.length) return out;

  // ---- What belongs together
  const group = new Map<Part, Part[]>(free.map((p) => [p, [p]]));
  const join = (a: Part, b: Part, max: number) => {
    const ga = group.get(a)!, gb = group.get(b)!;
    if (ga === gb || a.back !== b.back || a.size !== b.size || ga.length + gb.length > max) return;
    const all = [...ga, ...gb];
    for (const p of all) group.set(p, all);
  };
  const shared = (test: (net: string) => boolean, max: number) => {
    for (const net of pinsOf.keys()) {
      if (!net || !test(net)) continue;
      const rs = free.filter((p) => p.pads.some((q) => q.net === net));
      // Those that serve the same chip belong together.
      for (const a of rs) for (const b of rs) if (a !== b && chips(a).some((c) => chips(b).includes(c))) join(a, b, max);
    }
  };
  const chips = (p: Part): Part[] => [...new Set(p.pads.flatMap((q) => (ground.has(q.net) ? [] : (pinsOf.get(q.net) ?? []).map((x) => x.p))))].filter((x) => x.pads.length > 2 && x !== p);
  // A signal two of them share is a divider or a gate; a supply they share makes them pull-ups.
  shared((n) => !ground.has(n) && !supply.has(n) && free.filter((p) => p.pads.some((q) => q.net === n)).length === 2, 2);
  shared((n) => supply.has(n), opts.longest ?? 4);

  const roleOf = (g: Part[]): { role: RowRole; net: string } => {
    const count = new Map<string, number>();
    for (const p of g) for (const q of p.pads) if (!ground.has(q.net)) count.set(q.net, (count.get(q.net) ?? 0) + 1);
    const [net] = [...count].sort((a, b) => b[1] - a[1] || Number(supply.has(b[0])) - Number(supply.has(a[0])))[0] ?? [''];
    const low = g.some((p) => p.pads.some((q) => ground.has(q.net)));
    if (g.length === 1) {
      const p = g[0]!;
      return { role: low ? 'pull-down' : p.pads.some((q) => supply.has(q.net)) ? 'pull-up' : 'series', net: p.pads.find((q) => !ground.has(q.net) && !supply.has(q.net))?.net ?? net };
    }
    if (supply.has(net)) return { role: 'pull-up', net };
    if (!low) return { role: 'series', net };
    return { role: g.every((p) => p.pads.some((q) => supply.has(q.net) || ground.has(q.net) || /BAT|VIN|VBUS/i.test(q.net))) ? 'divider' : 'gate', net };
  };

  // ---- Room
  const holes = shapes.filter((s) => s.kind === 'pad');
  // Copper that is laid already: a part on it means routing that again, and what carries current or switches has the
  // first right to its way (the nets of an inductor, and of a capacitor that does not go to ground).
  const first = new Set<string>();
  for (const p of parts) if (/^L\d/i.test(p.ref) || (/^C\d/i.test(p.ref) && p.pads.length === 2 && !p.pads.some((q) => ground.has(q.net)))) for (const q of p.pads) first.add(q.net);
  const laid = shapes.filter((s) => s.kind === 'trace' || s.kind === 'via').map((s) => ({ s, dear: first.has(String(s.net)) || (s.kind === 'trace' && s.edges.some((e) => (e[2] ?? 0) >= 0.19)) }));
  const inTheWay = (put: Iterable<{ p: Part; box: BBox }>, own: Set<string>, side: string): number => {
    let c = 0;
    for (const { box } of put) for (const { s, dear } of laid) if (s.layer === side && !own.has(String(s.net)) && meets(box, s.box, -0.1) && s.edges.some((e) => hits(box, e[0], e[1]))) c += dear ? 25 : opts.onTrace ?? 1;
    return c;
  };
  const keepouts = keepoutAreas(doc, engine, copper).filter((k) => k.forbid.has('parts'));
  const taken = new Map<Part, BBox>(parts.map((p) => [p, p.box]));
  const legal = (b: BBox, self: Set<Part>, back: boolean, side: string) => {
    const c = [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }];
    if (!c.every((q) => pointInPolygon(q, outline) && outline.every((o, i) => distToSegment(q, o, outline[(i + 1) % outline.length]!) > 0.3))) return false;
    const wide = { minX: b.minX - 0.4, minY: b.minY - 0.4, maxX: b.maxX + 0.4, maxY: b.maxY + 0.4 };
    if (cutouts.some(({ l, ...c }) => wide.minX < c.maxX && wide.maxX > c.minX && wide.minY < c.maxY && wide.maxY > c.minY && (pointInPolygon(mid(b), l) || l.some((o, i) => hits(wide, o, l[(i + 1) % l.length]!))))) return false;
    for (const [p, o] of taken) if (!self.has(p) && p.back === back && meets(b, o, gap)) return false;
    // Pins of parts on the other side come through here.
    for (const h of holes) if ((h.layer === side || h.layer === '__npth') && meets(b, h.box, 0.2)) {
      const owner = doc.nodes.get(h.uid)?.parent;
      if (![...self].some((p) => p.el.uid === owner) && parts.find((p) => p.el.uid === owner)?.back !== back) return false;
    }
    return !keepouts.some((k) => c.some((q) => pointInPolygon(q, k.poly)) || k.poly.some((q) => q.x > b.minX && q.x < b.maxX && q.y > b.minY && q.y < b.maxY));
  };

  const groups = [...new Set(group.values())].sort((a, b) => b.length - a.length || a[0]!.ref.localeCompare(b[0]!.ref, 'en', { numeric: true }));
  out.groups = groups.map((g) => g.map((p) => p.ref));
  const now = new Map<Part, { at: Vec2; rot: number }>(parts.map((p) => [p, { at: p.at, rot: p.rot }]));
  const waiting = new Set(free);
  const pinAt = (x: { p: Part; at: Vec2 }): Vec2 => {
    const n = now.get(x.p)!, o = turn({ x: x.at.x - x.p.at.x, y: x.at.y - x.p.at.y }, -(n.rot - x.p.rot));
    return { x: n.at.x + o.x, y: n.at.y + o.y };
  };
  /** From the pads of a part to the nearest pin of each net; a net shared inside the group counts once. */
  const reach = (g: Part[], where: (p: Part) => { at: Vec2; rot: number }): number => {
    let sum = 0;
    const seen = new Map<string, number>();
    for (const p of g) for (const q of p.pads) {
      if (!q.net || ground.has(q.net)) continue;
      const w = where(p), o = turn({ x: q.at.x - p.at.x, y: q.at.y - p.at.y }, -(w.rot - p.rot));
      const from = { x: w.at.x + o.x, y: w.at.y + o.y };
      const pins = pinsOf.get(q.net)!.filter((x) => !g.includes(x.p) && (!waiting.has(x.p) || x.p === p));
      if (!pins.length) continue;
      const d = Math.min(...pins.map((x) => (({ x: a, y: b }) => Math.hypot(a - from.x, b - from.y))(pinAt(x))));
      const mates = g.filter((x) => x.pads.some((k) => k.net === q.net)).length;
      if (mates > 1) seen.set(q.net, Math.min(seen.get(q.net) ?? Infinity, d));
      // A pin of a chip is worth more than the supply, which is near everywhere.
      else sum += d * (supply.has(q.net) ? 0.4 : 1);
    }
    for (const [net, d] of seen) sum += d * (supply.has(net) ? 0.4 : 1);
    return sum;
  };

  for (const g of groups) {
    const self = new Set(g);
    const { role, net } = roleOf(g);
    // Nets that are routed again anyway.
    const mine = new Set([...free.flatMap((p) => p.pads.map((q) => q.net))].filter((n) => !ground.has(n)));
    const back = g[0]!.back, side = back ? copper[copper.length - 1]! : copper[0]!;
    const before = reach(g, (p) => ({ at: p.at, rot: p.rot }));
    const centre = { x: g.reduce((s, p) => s + mid(p.box).x, 0) / g.length, y: g.reduce((s, p) => s + mid(p.box).y, 0) / g.length };
    // Lines that parts nearby already stand on.
    const near = parts.filter((p) => !self.has(p) && !waiting.has(p) && p.back === back && p.pads.length === 2).map((p) => mid(taken.get(p)!));
    let best: { cost: number; at: Vec2; upright: boolean; put: Map<Part, { at: Vec2; rot: number; box: BBox }> } | null = null;
    for (const rot of [0, 90, 180, 270]) {
      const turned = g.map((p) => {
        // Turned so that the shared net lies on the same end of every part.
        const own = p.pads.findIndex((q) => q.net === net), first = g.length > 1 ? own : 0;
        const a = p.pads[first < 0 ? 0 : first]!, b = p.pads[first < 0 ? 1 : 1 - first]!;
        const dir = Math.round((Math.atan2(b.at.y - a.at.y, b.at.x - a.at.x) * 180) / Math.PI / 90) * 90;
        const by = (((rot - dir) % 360) + 360) % 360;
        const c = [{ x: p.box.minX, y: p.box.minY }, { x: p.box.maxX, y: p.box.maxY }].map((q) => turn({ x: q.x - p.at.x, y: q.y - p.at.y }, by));
        const rel: BBox = { minX: Math.min(c[0]!.x, c[1]!.x), minY: Math.min(c[0]!.y, c[1]!.y), maxX: Math.max(c[0]!.x, c[1]!.x), maxY: Math.max(c[0]!.y, c[1]!.y) };
        return { p, rel, rot: (((p.rot - by) % 360) + 360) % 360 };
      });
      const upright = rot % 180 !== 0;
      const size = upright ? turned[0]!.rel.maxX - turned[0]!.rel.minX : turned[0]!.rel.maxY - turned[0]!.rel.minY;
      const pitch = Math.ceil((size + gap) * 20 - 1e-6) / 20;
      const span = pitch * (g.length - 1);
      const step = 0.25, R = 9;
      const xs = new Set<number>(), ys = new Set<number>();
      for (let d = -R; d <= R; d += step) xs.add(Math.round((centre.x + d) / step) * step), ys.add(Math.round((centre.y + d) / step) * step);
      for (const q of near) if (Math.hypot(q.x - centre.x, q.y - centre.y) < R) xs.add(q.x), ys.add(q.y);
      for (const x of xs) for (const y of ys) {
        if (opts.not?.some((o) => o.upright === upright && Math.hypot(o.at.x - x, o.at.y - y) < 0.8)) continue;
        const spots = turned.map((_, k) => (upright ? { x: x - span / 2 + k * pitch, y } : { x, y: y - span / 2 + k * pitch }));
        const boxAt = (s: (typeof turned)[number], c: Vec2): { at: Vec2; box: BBox } => {
          const m = mid(s.rel), at = { x: c.x - m.x, y: c.y - m.y };
          return { at, box: { minX: at.x + s.rel.minX, minY: at.y + s.rel.minY, maxX: at.x + s.rel.maxX, maxY: at.y + s.rel.maxY } };
        };
        if (!spots.every((c, k) => legal(boxAt(turned[k]!, c).box, self, back, side))) continue;
        // Order along the row as their pins lie, so that their traces do not cross.
        const goal = (s: (typeof turned)[number]) => {
          const q = s.p.pads.find((v) => v.net !== net && !ground.has(v.net)) ?? s.p.pads[0]!;
          const pin = pinsOf.get(q.net)!.filter((v) => !self.has(v.p)).map(pinAt).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
          return pin ? (upright ? pin.x : pin.y) : 0;
        };
        const order = [...turned].sort((a, b) => goal(a) - goal(b));
        const put = new Map(order.map((s, k) => [s.p, { ...boxAt(s, spots[k]!), rot: s.rot }]));
        const lined = near.some((q) => Math.hypot(q.x - x, q.y - y) < 7 && ((upright || g.length === 1) && Math.abs(q.y - y) < 1e-6 || (!upright || g.length === 1) && Math.abs(q.x - x) < 1e-6));
        let cost = reach(g, (p) => put.get(p)!) + (lined ? 0 : opts.line ?? 1.2) + (opts.stay ?? 0.05) * Math.hypot(x - centre.x, y - centre.y);
        if (best && cost >= best.cost - 1e-6) continue;
        cost += inTheWay([...put].map(([p, w]) => ({ p, box: w.box })), mine, side);
        if (!best || cost < best.cost - 1e-6) best = { cost, put, at: { x, y }, upright };
      }
    }
    for (const p of g) waiting.delete(p);
    // Order is not worth much longer connections.
    if (!best || reach(g, (p) => best!.put.get(p)!) > before * 1.25 + 2) {
      out.kept.push(...g.map((p) => p.ref));
      continue;
    }
    for (const [p, w] of best.put) now.set(p, w), taken.set(p, w.box);
    const onPower = [...best.put.values()].some((w) => laid.some(({ s, dear }) => dear && s.layer === side && !mine.has(String(s.net)) && meets(w.box, s.box, -0.1) && s.edges.some((e) => hits(w.box, e[0], e[1]))));
    out.rows.push({ at: best.at, upright: best.upright, onPower, refs: [...best.put.keys()].map((p) => p.ref), role, net, serves: [...new Set(g.flatMap((p) => p.pads.filter((q) => !ground.has(q.net) && !supply.has(q.net)).flatMap((q) => pinsOf.get(q.net)!.filter((x) => x.p.pads.length > 2).map((x) => x.name))))], before: Math.round(before * 100) / 100, after: Math.round(reach(g, (p) => now.get(p)!) * 100) / 100 });
  }
  const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
  const nets = new Set<string>();
  for (const p of free) {
    const w = now.get(p)!;
    const still = Math.hypot(w.at.x - p.at.x, w.at.y - p.at.y) < 1e-3;
    if (still && w.rot === p.rot) continue;
    if (!still) out.ops.push({ op: 'setRule', uid: p.el.uid, name: 'position', decl: { name: 'position', value: { x: r4(w.at.x), y: r4(w.at.y) } } });
    if (w.rot !== p.rot) out.ops.push({ op: 'setRule', uid: p.el.uid, name: 'rotation', decl: { name: 'rotation', value: r4(w.rot) } });
    out.moved.push(p.ref);
    for (const q of p.pads) nets.add(q.net);
  }
  out.nets = [...nets].filter(Boolean);
  return out;
}
