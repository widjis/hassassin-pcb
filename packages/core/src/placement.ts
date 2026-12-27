/**
 * How good a placement is, in numbers (docs/10-agent-eyes.md, E3). Every measure has a definition (MEASURES, the
 * same words as in the document), a value, and the objects it was taken from. Nothing here is a verdict: that
 * needs a target, which comes from the project, a datasheet or the rulebook and says so.
 *
 * Distances between copper are between the edges of the pads as seen from the top, whichever side they are on;
 * a value over both sides says so. A part's body is the box round its pads and courtyard.
 */
import type { Doc, DocNode, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';
import { componentExtent, schematicBlocks } from './autoplace.ts';
import { boardOutline } from './copper.ts';
import { padGeom } from './frames.ts';
import { distToSegment, pointInPolygon, segSegDist } from './geom.ts';
import { BOOT_PIN, FEEDBACK_PIN, groundNets, isElectrolytic, isSupplyPin, OSC_PIN, partInfos, supplyNets, SWITCH_PIN, farads, type PartInfo, type PartPin } from './partKind.ts';
import { netSignals } from './signal.ts';

export type MeasureId =
  | 'decoupling' | 'bootstrap' | 'hot-loop' | 'crystal' | 'crystal-load' | 'feedback' | 'sensitive' | 'heat' | 'connector-edge' | 'connector-facing' | 'net-length' | 'pair-mismatch' | 'room' | 'block-gap' | 'board-fill' | 'esd' | 'esd-share' | 'gate' | 'shunt' | 'board-stress' | 'antenna-edge' | 'turn';

export interface MeasureDef {
  title: string;
  unit: 'mm' | 'mm²' | '°' | '%';
  better: 'lower' | 'higher';
  definition: string;
}
export const MEASURES: Record<MeasureId, MeasureDef> = {
  decoupling: { title: 'Decoupling distance', unit: 'mm', better: 'lower', definition: 'For an integrated circuit and one of its supply nets: from each supply pin to the nearest pad on that net of a ceramic capacitor to ground, edge to edge; the largest of its pins. Capacitors up to 1 µF count first; larger ones when there is none, and always for regulators and chargers.' },
  bootstrap: { title: 'Bootstrap distance', unit: 'mm', better: 'lower', definition: 'From the bootstrap pin of a converter to its bootstrap capacitor, edge to edge.' },
  'hot-loop': { title: 'Switching loop', unit: 'mm²', better: 'lower', definition: 'Area of the smallest convex outline round the pads of the loop whose current is switched: the supply and ground pads of the converter and of its capacitor, and of the diode where one does the switching. The capacitor that gives the smallest area counts.' },
  crystal: { title: 'Crystal distance', unit: 'mm', better: 'lower', definition: 'From each pad of a crystal to the oscillator pin on the same net, edge to edge; the larger one.' },
  'crystal-load': { title: 'Load capacitor distance', unit: 'mm', better: 'lower', definition: 'From a load capacitor to the crystal pad on the same net, edge to edge.' },
  feedback: { title: 'Feedback distance', unit: 'mm', better: 'lower', definition: 'From the feedback pin of a regulator to the farthest resistor pad on its feedback net, edge to edge.' },
  sensitive: { title: 'Sensitive net to switching', unit: 'mm', better: 'higher', definition: 'From the pads of a feedback, sensitive, clock-input or analog net to the nearest pad of a switching net or the body of an inductor on one, edge to edge. Pads of one part are not compared with each other.' },
  heat: { title: 'Heat to sensitive part', unit: 'mm', better: 'higher', definition: 'From a part with a stated loss (property PowerLoss, in watt) to a sensor or an electrolytic capacitor, body to body.' },
  'connector-edge': { title: 'Connector to board edge', unit: 'mm', better: 'lower', definition: 'From the body of a connector to the nearest point of the board outline; 0 when it reaches or passes it.' },
  'connector-facing': { title: 'Connector facing', unit: '°', better: 'lower', definition: 'Angle between the way a connector opens and the way out to its nearest board edge. The opening is the side its body reaches past its pads, or its property Faces (degrees, counter-clockwise from the right, before the part is turned). Not measured for connectors that open upwards.' },
  'net-length': { title: 'Length of a critical net', unit: 'mm', better: 'lower', definition: 'Shortest tree of straight lines through the pad centres of a differential pair, clock, high-speed, switching or high-current net.' },
  'pair-mismatch': { title: 'Pair mismatch', unit: 'mm', better: 'lower', definition: 'Difference between those lengths of the two nets of a differential pair.' },
  room: { title: 'Room round a fine-pitch part', unit: 'mm', better: 'higher', definition: 'For a part with pads 0.65 mm apart or closer (centre to centre): from its body to the nearest other body on the same side.' },
  'block-gap': { title: 'Gap between blocks', unit: 'mm', better: 'higher', definition: 'Between two blocks of the schematic (group boxes, or sheets): the smallest distance between a body of the one and a body of the other on the same side.' },
  esd: { title: 'Protection to connector', unit: 'mm', better: 'lower', definition: 'From an ESD or surge protection part to the nearest connector pad on a net it protects, edge to edge; also through a fuse, a bead or a resistor in between.' },
  'esd-share': { title: 'Protection: connector against chip', unit: '%', better: 'lower', definition: 'That distance as a share of the distance from the protection part to the nearest chip pad on the same net. Over 100 % the chip is nearer to the protection part than the connector is.' },
  gate: { title: 'Gate driver to transistor', unit: 'mm', better: 'lower', definition: 'From the output of a gate driver to the gate it drives, edge to edge, directly or through one resistor in between.' },
  shunt: { title: 'Shunt to its amplifier', unit: 'mm', better: 'lower', definition: 'From a current shunt to the nearest sense pin of a chip, edge to edge, directly or through one resistor in between.' },
  'board-stress': { title: 'Ceramic capacitor to edge or hole', unit: 'mm', better: 'higher', definition: 'From the body of a ceramic capacitor to the nearest board edge or mounting hole, where the board bends most.' },
  'antenna-edge': { title: 'Radio module to board edge', unit: 'mm', better: 'lower', definition: 'From the body of an antenna or radio module to the nearest point of the board outline; 0 when it reaches or passes it. Which end holds the antenna is not known to the program.' },
  turn: { title: 'A better turn of a small part', unit: 'mm', better: 'lower', definition: 'For a part with two pads: how much shorter its connections would be if it were turned on the spot, in straight lines from each pad to the nearest pad of another part on its net (nets with a pour left out). Listed from 1 mm on, and only when the turned part has room there.' },
  'board-fill': { title: 'Board fill', unit: '%', better: 'lower', definition: 'Area of the bodies on one side as a share of the board area.' },
};

export interface MeasureObject {
  uid: string;
  name: string;
}
export interface Measurement {
  /** Stays the same while the design does: `decoupling:<uid>:+3V3`. */
  key: string;
  measure: MeasureId;
  /** What it is about, in words: "U1 +3V3 to C5". */
  what: string;
  value: number;
  unit: MeasureDef['unit'];
  better: MeasureDef['better'];
  objects: MeasureObject[];
  /** The part it is about, for the rules of its kind. */
  subject: string;
  note?: string;
}
export interface PlacementReport {
  measurements: Measurement[];
  /** What could not be measured, and why. */
  notMeasured: string[];
}

interface Pad {
  pin: PartPin;
  part: Part;
  c: Vec2;
  outline: Vec2[];
}
interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
interface Part extends PartInfo {
  el: DocNode;
  at: Vec2;
  rot: number;
  back: boolean;
  box: Box;
  pads: Pad[];
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const short = (net: string) => net.split('/').pop() || net;

/** Distance between two outlines, 0 where they touch or one holds the other. */
export function outlineGap(a: Vec2[], b: Vec2[]): number {
  if (pointInPolygon(a[0]!, b) || pointInPolygon(b[0]!, a)) return 0;
  let d = Infinity;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) d = Math.min(d, segSegDist(a[i]!, a[(i + 1) % a.length]!, b[j]!, b[(j + 1) % b.length]!));
  return d;
}
const boxGap = (a: Box, b: Box) => Math.hypot(Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minY - b.maxY, b.minY - a.maxY));
const boxPoly = (b: Box): Vec2[] => [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }];

/** Area of the smallest convex outline round the points. */
export function hullArea(points: Vec2[]): number {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return 0;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Vec2[]) => {
    const h: Vec2[] = [];
    for (const q of list) {
      while (h.length > 1 && cross(h[h.length - 2]!, h[h.length - 1]!, q) <= 0) h.pop();
      h.push(q);
    }
    return h.slice(0, -1);
  };
  const h = [...half(p), ...half(p.reverse())];
  let s = 0;
  for (let i = 0; i < h.length; i++) s += h[i]!.x * h[(i + 1) % h.length]!.y - h[(i + 1) % h.length]!.x * h[i]!.y;
  return Math.abs(s) / 2;
}
/** Length of the shortest tree of straight lines through the points. */
export function treeLength(points: Vec2[]): number {
  const left = points.slice(1);
  const near = left.map((p) => Math.hypot(p.x - points[0]!.x, p.y - points[0]!.y));
  let total = 0;
  while (left.length) {
    let k = 0;
    for (let i = 1; i < near.length; i++) if (near[i]! < near[k]!) k = i;
    total += near[k]!;
    const p = left[k]!;
    left.splice(k, 1);
    near.splice(k, 1);
    left.forEach((q, i) => (near[i] = Math.min(near[i]!, Math.hypot(p.x - q.x, p.y - q.y))));
  }
  return total;
}
const angleBetween = (a: Vec2, b: Vec2) => (Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y))))) * 180) / Math.PI;

/** Watts a part loses, from "0.8", "0.8 W" or "350 mW". */
export function watts(v: unknown): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(m)?W?\s*$/i.exec(String(v ?? ''));
  return m ? Number(m[1]!.replace(',', '.')) * (m[2] ? 1e-3 : 1) : null;
}

const NETS = new Set<MeasureId>(['net-length', 'pair-mismatch', 'block-gap']);
const CONNECTOR = new Set<string>(['connector', 'usb-connector']);
const CONVERTER = new Set<string>(['switching-regulator', 'charger']);
/** Parts whose supply pins want a capacitor of their own. */
const SUPPLIED = new Set<string>(['switching-regulator', 'linear-regulator', 'charger', 'microcontroller', 'radio-module', 'analog', 'sensor', 'logic', 'ic', 'gate-driver', 'oscillator']);
const CRITICAL = new Set<string>(['diff-pair', 'clock', 'high-speed', 'rf', 'switching', 'high-current']);

export function measurePlacement(doc: Doc, engine: StyleEngine, copper: string[]): PlacementReport {
  const out: Measurement[] = [];
  const notMeasured: string[] = [];
  const parts: Part[] = partInfos(doc).map((info) => {
    const el = doc.nodes.get(info.uid)!;
    const at = (engine.get(el.uid, 'position')?.value as Vec2 | undefined) ?? { x: 0, y: 0 };
    const e = componentExtent(doc, engine, el, copper);
    const part: Part = { ...info, el, at, rot: Number(engine.get(el.uid, 'rotation')?.value ?? 0), back: engine.get(el.uid, 'side')?.value === 'bottom', box: { minX: at.x + e.minX, minY: at.y + e.minY, maxX: at.x + e.maxX, maxY: at.y + e.maxY }, pads: [] };
    for (const pin of info.pins) {
      const g = padGeom(doc, engine, doc.nodes.get(pin.uid)!, copper);
      if (g) part.pads.push({ pin, part, c: g.center, outline: g.outline });
    }
    return part;
  });
  const ground = groundNets(doc);
  const rails = supplyNets(parts, ground);
  const byNet = new Map<string, Pad[]>();
  for (const p of parts) for (const q of p.pads) if (q.pin.net) (byNet.get(q.pin.net) ?? byNet.set(q.pin.net, []).get(q.pin.net)!).push(q);
  const obj = (p: Pad | Part): MeasureObject => ('pin' in p ? { uid: p.pin.uid, name: `${p.part.ref}.${p.pin.no}` } : { uid: p.uid, name: p.ref });
  const gaps = new Map<string, number>();
  const gap = (a: Pad, b: Pad) => {
    const k = a.pin.uid < b.pin.uid ? `${a.pin.uid} ${b.pin.uid}` : `${b.pin.uid} ${a.pin.uid}`;
    let d = gaps.get(k);
    if (d === undefined) gaps.set(k, (d = outlineGap(a.outline, b.outline)));
    return d;
  };
  const nearest = <T>(list: T[], f: (x: T) => number): { x: T; d: number } | null => {
    let best: { x: T; d: number } | null = null;
    for (const x of list) {
      const d = f(x);
      if (!best || d < best.d) best = { x, d };
    }
    return best;
  };
  const add = (measure: MeasureId, key: string, subject: Part | null, what: string, value: number, objects: (Pad | Part)[], note?: string) => {
    const d = MEASURES[measure];
    const sides = new Set(objects.map((o) => ('pin' in o ? o.part : o).back));
    const notes = [note, d.unit === 'mm' && !NETS.has(measure) && sides.size > 1 ? 'on both sides of the board' : ''].filter(Boolean).join('; ');
    out.push({ key: `${measure}:${key}`, measure, what, value: r3(value), unit: d.unit, better: d.better, objects: objects.map(obj), subject: subject?.uid ?? '', ...(notes ? { note: notes } : {}) });
  };
  /** Capacitors from a net to ground. */
  const capsOn = (net: string) =>
    (byNet.get(net) ?? []).flatMap((q) => {
      if (!/capacitor$/.test(q.part.kind) || isElectrolytic(q.part) || q.part.pads.length !== 2) return [];
      const other = q.part.pads.find((x) => x !== q)!;
      return ground.has(other.pin.net) ? [{ hot: q, gnd: other, f: farads(q.part.value) }] : [];
    });

  for (const u of parts) {
    if (!SUPPLIED.has(u.kind)) continue;
    const big = CONVERTER.has(u.kind) || u.kind === 'linear-regulator';
    // ---- supply pins and their capacitors
    const nets = new Map<string, Pad[]>();
    for (const q of u.pads) if (isSupplyPin(q.pin, rails)) (nets.get(q.pin.net) ?? nets.set(q.pin.net, []).get(q.pin.net)!).push(q);
    for (const [net, pins] of nets) {
      const all = capsOn(net).filter((c) => c.hot.part !== u);
      const small = big ? [] : all.filter((c) => c.f !== null && c.f <= 1.05e-6);
      const caps = small.length ? small : all;
      if (!caps.length) {
        notMeasured.push(`${u.ref}: its supply ${short(net)} has no ceramic capacitor to ground`);
        continue;
      }
      let worst: { pin: Pad; cap: Pad; d: number } | null = null;
      for (const pin of pins) {
        const n = nearest(caps, (c) => gap(pin, c.hot))!;
        if (!worst || n.d > worst.d) worst = { pin, cap: n.x.hot, d: n.d };
      }
      add('decoupling', `${u.uid}:${net}`, u, `${u.ref} ${short(net)} to ${worst!.cap.part.ref}`, worst!.d, [worst!.pin, worst!.cap]);
    }
    // ---- bootstrap
    for (const q of u.pads) {
      if (!BOOT_PIN.test(q.pin.name) || !q.pin.net) continue;
      const n = nearest((byNet.get(q.pin.net) ?? []).filter((x) => x.part.kind === 'bootstrap-capacitor'), (x) => gap(q, x));
      if (n) add('bootstrap', q.pin.uid, u, `${u.ref} ${q.pin.name} to ${n.x.part.ref}`, n.d, [q, n.x]);
    }
    // ---- feedback divider
    if (big) for (const q of u.pads) {
      if (!FEEDBACK_PIN.test(q.pin.name) || !q.pin.net || ground.has(q.pin.net) || rails.has(q.pin.net)) continue;
      const rs = (byNet.get(q.pin.net) ?? []).filter((x) => x.part.kind === 'feedback-resistor');
      if (!rs.length) continue;
      const far = nearest(rs, (x) => -gap(q, x))!;
      add('feedback', q.pin.uid, u, `${u.ref} ${q.pin.name} to ${far.x.part.ref}`, -far.d, [q, far.x]);
    }
    // ---- switching loops
    if (!CONVERTER.has(u.kind)) continue;
    const sw = u.pads.filter((q) => SWITCH_PIN.test(q.pin.name) && q.pin.net);
    const gnd = u.pads.filter((q) => ground.has(q.pin.net));
    if (!sw.length || !gnd.length) {
      notMeasured.push(`${u.ref}: its switching loop needs the names of its switch and ground pins`);
      continue;
    }
    const loop = (name: string, points: Pad[][], net: string, tail = '') => {
      // One pad from each group and one capacitor: the choice with the smallest area.
      let best: { a: number; pads: Pad[] } | null = null;
      for (const c of capsOn(net).filter((x) => x.hot.part !== u)) {
        let picks: Pad[][] = [[c.hot, c.gnd]];
        for (const g of points) picks = picks.flatMap((x) => g.map((q) => [...x, q]));
        for (const pads of picks) {
          const a = hullArea(pads.flatMap((q) => q.outline));
          if (!best || a < best.a - 1e-9) best = { a, pads };
        }
      }
      if (best) add('hot-loop', `${u.uid}:${name}`, u, `${u.ref} ${name} loop with ${best.pads[0]!.part.ref}${tail}`, best.a, best.pads);
      else notMeasured.push(`${u.ref}: no ceramic capacitor to ground on ${short(net)} for its ${name} loop`);
    };
    const swNets = new Set(sw.map((q) => q.pin.net));
    const diode = parts.find((d) => d.kind === 'diode' && d.pads.some((q) => swNets.has(q.pin.net)));
    const named = (order: RegExp[]) => {
      for (const re of order) {
        const hit = u.pads.filter((q) => re.test(q.pin.name) && q.pin.net && !ground.has(q.pin.net) && !swNets.has(q.pin.net));
        if (hit.length) return hit;
      }
      return [];
    };
    const input = named([/^PMID/i, /^(PVIN|VIN|VINP|VI|IN|PVDD)\d*$/i, /^VBUS/i, /^(VCC|VDD)$/i]);
    const output = named([/^(PVOUT|VOUT|OUT|VO)\d*$/i, /^SYS/i]);
    const other = diode?.pads.find((q) => !swNets.has(q.pin.net));
    const onSw = diode?.pads.find((q) => swNets.has(q.pin.net));
    if (diode && other && onSw && !ground.has(other.pin.net)) loop('output', [sw.filter((q) => q.pin.net === onSw.pin.net), gnd, [onSw], [other]], other.pin.net, ` and ${diode.ref}`);
    else if (diode && other && onSw && input.length) loop('input', [input, sw.filter((q) => q.pin.net === onSw.pin.net), [onSw], [other]], input[0]!.pin.net, ` and ${diode.ref}`);
    else {
      if (input.length) loop('input', [input, gnd], input[0]!.pin.net);
      // Two switch nodes: the same happens on the output side.
      if (swNets.size > 1 && output.length) loop('output', [output, gnd], output[0]!.pin.net);
      if (!input.length) notMeasured.push(`${u.ref}: its supply pin is not known, so its switching loop is not measured`);
    }
  }

  /** Pads on the net, and on the nets one resistor or bead (or fuse) away. */
  const reach = (net: string, through = /resistor$|^ferrite-bead$/, all = false): Pad[] => {
    const nets = new Set([net]);
    for (const q of byNet.get(net) ?? []) if (through.test(q.part.kind) && q.part.pads.length === 2) for (const o of q.part.pads) if (o.pin.net && !ground.has(o.pin.net) && (all || !rails.has(o.pin.net))) nets.add(o.pin.net);
    return [...nets].flatMap((n) => byNet.get(n) ?? []);
  };
  for (const p of parts) {
    // ---- protection at the connector
    if (p.kind === 'esd') {
      let best: { a: Pad; b: Pad; d: number } | null = null;
      for (const q of p.pads) if (q.pin.net && !ground.has(q.pin.net)) {
        const n = nearest(reach(q.pin.net, /^(resistor|ferrite-bead|fuse)$/, true).filter((o) => CONNECTOR.has(o.part.kind)), (o) => gap(q, o));
        if (n && (!best || n.d < best.d)) best = { a: q, b: n.x, d: n.d };
      }
      if (!best) {
        notMeasured.push(`${p.ref}: protects no net that comes from a connector`);
        continue;
      }
      add('esd', p.uid, p, `${p.ref} to ${best.b.part.ref}`, best.d, [best.a, best.b]);
      const chip = nearest((byNet.get(best.a.pin.net) ?? []).filter((o) => SUPPLIED.has(o.part.kind)), (o) => gap(best!.a, o));
      if (chip && chip.d > 0) add('esd-share', p.uid, p, `${p.ref}: ${best.b.part.ref} against ${chip.x.part.ref}`, (100 * best.d) / chip.d, [best.a, best.b, chip.x]);
    }
    // ---- gates and shunts
    if (p.kind === 'gate-driver')
      for (const q of p.pads) if (q.pin.net && !ground.has(q.pin.net) && !rails.has(q.pin.net))
        for (const g of reach(q.pin.net)) if (g.part.kind === 'mosfet' && /^G/i.test(g.pin.name)) add('gate', `${q.pin.uid}:${g.pin.uid}`, p, `${p.ref} to ${g.part.ref}`, gap(q, g), [q, g]);
    if (p.kind === 'shunt') {
      const n = nearest(p.pads.filter((q) => q.pin.net && !ground.has(q.pin.net)).flatMap((q) => reach(q.pin.net).filter((o) => o.part.pads.length >= 5 && !CONNECTOR.has(o.part.kind) && o.part.kind !== 'mosfet').map((o) => ({ q, o }))), (x) => gap(x.q, x.o));
      if (n) add('shunt', p.uid, p, `${p.ref} to ${n.x.o.part.ref}`, n.d, [n.x.q, n.x.o]);
    }
  }

  // ---- crystals
  for (const x of parts) {
    if (x.kind !== 'crystal') continue;
    let worst: { a: Pad; b: Pad; d: number } | null = null;
    for (const q of x.pads) {
      if (!q.pin.net || ground.has(q.pin.net)) continue;
      const n = nearest((byNet.get(q.pin.net) ?? []).filter((o) => o.part !== x && o.part.pads.length > 2), (o) => gap(q, o) + (OSC_PIN.test(o.pin.name) ? 0 : 1e6));
      if (n && (!worst || n.d % 1e6 > worst.d)) worst = { a: q, b: n.x, d: n.d % 1e6 };
      for (const c of (byNet.get(q.pin.net) ?? []).filter((o) => o.part.kind === 'load-capacitor')) add('crystal-load', `${c.pin.uid}`, x, `${c.part.ref} to ${x.ref}`, gap(q, c), [q, c]);
    }
    if (worst) add('crystal', x.uid, x, `${x.ref} to ${worst.b.part.ref}`, worst.d, [worst.a, worst.b]);
    else notMeasured.push(`${x.ref}: not connected to an oscillator`);
  }

  // ---- sensitive nets and switching ones
  const signals = netSignals(doc);
  const cls = new Map(signals.map((s) => [s.net, s.signal]));
  for (const p of parts) for (const q of p.pads) if (SWITCH_PIN.test(q.pin.name) && CONVERTER.has(p.kind) && q.pin.net) cls.set(q.pin.net, 'switching');
  const loud = [...byNet].filter(([net]) => cls.get(net) === 'switching').flatMap(([, q]) => q);
  const coils = parts.filter((p) => p.kind === 'inductor' && p.pads.some((q) => cls.get(q.pin.net) === 'switching'));
  if (loud.length)
    for (const [net, pads] of byNet) {
      if (!['sensitive', 'analog'].includes(cls.get(net) ?? '') || ground.has(net)) continue;
      let best: { a: Pad; b: Pad | Part; d: number } | null = null;
      for (const a of pads) {
        for (const b of loud) if (b.part !== a.part) {
          const d = gap(a, b);
          if (!best || d < best.d) best = { a, b, d };
        }
        for (const b of coils) if (b !== a.part) {
          const d = outlineGap(a.outline, boxPoly(b.box));
          if (!best || d < best.d) best = { a, b, d };
        }
      }
      if (best) add('sensitive', net, best.a.part, `${short(net)} (${best.a.part.ref}) to ${'pin' in best.b ? `${short(best.b.pin.net)} (${best.b.part.ref})` : best.b.ref}`, best.d, [best.a, best.b]);
    }

  // ---- heat
  const hot = parts.map((p) => ({ p, w: watts(p.el.props.PowerLoss) })).filter((x) => x.w !== null && x.w > 0);
  const shy = parts.filter((p) => p.kind === 'sensor' || (/capacitor$/.test(p.kind) && isElectrolytic(p)));
  for (const { p, w } of hot) for (const s of shy) if (s !== p) add('heat', `${p.uid}:${s.uid}`, s, `${p.ref} (${w} W) to ${s.ref}`, boxGap(p.box, s.box), [p, s]);
  if (!hot.length && shy.length) notMeasured.push(`Heat to ${shy.map((s) => s.ref).join(', ')}: no part states its loss (property PowerLoss, in watt)`);

  // ---- connectors and the board edge
  const outline = boardOutline(doc, engine).loops[0];
  if (!outline) notMeasured.push('Connectors to the board edge, board fill: the board has no closed outline');
  else {
    const holes = parts.filter((p) => p.kind === 'mounting-hole');
    const toEdge = (p: Part) => {
      const corners = boxPoly(p.box);
      const mid = { x: (p.box.minX + p.box.maxX) / 2, y: (p.box.minY + p.box.maxY) / 2 };
      let edge = { a: outline[0]!, b: outline[1]!, d: Infinity };
      for (let i = 0; i < outline.length; i++) {
        const [a, b] = [outline[i]!, outline[(i + 1) % outline.length]!];
        const d = Math.min(...corners.map((c, k) => segSegDist(c, corners[(k + 1) % 4]!, a, b)));
        if (d < edge.d - 1e-9 || (d < edge.d + 1e-9 && distToSegment(mid, a, b) < distToSegment(mid, edge.a, edge.b))) edge = { a, b, d };
      }
      return corners.some((c) => !pointInPolygon(c, outline)) ? { ...edge, d: 0 } : edge;
    };
    for (const p of parts) {
      if (/capacitor$/.test(p.kind) && !isElectrolytic(p)) {
        const hole = nearest(holes, (o) => boxGap(p.box, o.box));
        const d = toEdge(p).d;
        if (hole && hole.d < d) add('board-stress', p.uid, p, `${p.ref} to ${hole.x.ref}`, hole.d, [p, hole.x]);
        else add('board-stress', p.uid, p, `${p.ref} to the board edge`, d, [p]);
      }
      if (p.kind === 'radio-module' || p.kind === 'antenna') add('antenna-edge', p.uid, p, `${p.ref} to the board edge`, toEdge(p).d, [p]);
      if (!CONNECTOR.has(p.kind)) continue;
      const edge = toEdge(p);
      add('connector-edge', p.uid, p, `${p.ref} to the board edge`, edge.d, [p]);
      const dir = opening(p);
      if (!dir) continue;
      // Straight out over that edge, away from the board.
      const e = { x: edge.b.x - edge.a.x, y: edge.b.y - edge.a.y };
      const l = Math.hypot(e.x, e.y) || 1;
      let n = { x: e.y / l, y: -e.x / l };
      const m = { x: (edge.a.x + edge.b.x) / 2, y: (edge.a.y + edge.b.y) / 2 };
      if (pointInPolygon({ x: m.x + n.x * 0.01, y: m.y + n.y * 0.01 }, outline)) n = { x: -n.x, y: -n.y };
      add('connector-facing', p.uid, p, `${p.ref} opens towards ${angleBetween(dir.v, n) < 45 ? 'the edge' : 'the board'}`, angleBetween(dir.v, n), [p], dir.note);
    }
    // ---- how full the board is
    let area = 0;
    for (let i = 0; i < outline.length; i++) area += outline[i]!.x * outline[(i + 1) % outline.length]!.y - outline[(i + 1) % outline.length]!.x * outline[i]!.y;
    area = Math.abs(area) / 2;
    for (const back of [false, true]) {
      const on = parts.filter((p) => p.back === back);
      if (on.length && area) add('board-fill', back ? 'bottom' : 'top', null, `Bodies on the ${back ? 'bottom' : 'top'} side`, (100 * on.reduce((s, p) => s + (p.box.maxX - p.box.minX) * (p.box.maxY - p.box.minY), 0)) / area, []);
    }
  }

  // ---- lengths of critical nets
  const lengths = new Map<string, number>();
  for (const s of signals) {
    const c = cls.get(s.net) ?? s.signal;
    const pads = byNet.get(s.net) ?? [];
    if (!CRITICAL.has(c) || pads.length < 2 || ground.has(s.net)) continue;
    lengths.set(s.net, treeLength(pads.map((q) => q.c)));
    add('net-length', s.net, null, `${short(s.net)} (${c})`, lengths.get(s.net)!, pads.slice(0, 12));
  }
  for (const s of signals) if (s.pair && s.net < s.pair && lengths.has(s.net) && lengths.has(s.pair)) add('pair-mismatch', s.net, byNet.get(s.net)!.find((q) => q.part.kind === 'usb-connector')?.part ?? null, `${short(s.net)} and ${short(s.pair)}`, Math.abs(lengths.get(s.net)! - lengths.get(s.pair)!), [...byNet.get(s.net)!, ...byNet.get(s.pair)!].slice(0, 12));

  // ---- small parts that would be better turned
  const poured = new Set([...doc.nodes.values()].filter((n) => n.type === 'net' && n.children.some((c) => doc.nodes.get(c)?.type === 'fill')).map((n) => n.name));
  for (const p of parts) {
    if (p.pads.length !== 2 || CONNECTOR.has(p.kind) || p.kind === 'mounting-hole') continue;
    const goals = p.pads.map((q) => (!q.pin.net || ground.has(q.pin.net) || poured.has(q.pin.net) ? [] : (byNet.get(q.pin.net) ?? []).filter((o) => o.part !== p)));
    if (!goals.some((x) => x.length)) continue;
    const spin = (c: Vec2, deg: number): Vec2 => {
      const [dx, dy] = [c.x - p.at.x, c.y - p.at.y];
      return deg === 90 ? { x: p.at.x + dy, y: p.at.y - dx } : deg === 180 ? { x: p.at.x - dx, y: p.at.y - dy } : deg === 270 ? { x: p.at.x - dy, y: p.at.y + dx } : c;
    };
    const length = (deg: number) => p.pads.reduce((sum, q, i) => {
      const c = spin(q.c, deg);
      return sum + (goals[i]!.length ? Math.min(...goals[i]!.map((o) => Math.hypot(o.c.x - c.x, o.c.y - c.y))) : 0);
    }, 0);
    const fits = (deg: number) => {
      const [a, b] = [spin({ x: p.box.minX, y: p.box.minY }, deg), spin({ x: p.box.maxX, y: p.box.maxY }, deg)];
      const box = { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) };
      return !parts.some((o) => o !== p && o.back === p.back && box.minX < o.box.maxX - 1e-6 && o.box.minX < box.maxX - 1e-6 && box.minY < o.box.maxY - 1e-6 && o.box.minY < box.maxY - 1e-6);
    };
    const now = length(0);
    const best = [90, 180, 270].filter(fits).map((deg) => ({ deg, d: length(deg) })).sort((a, b) => a.d - b.d)[0];
    if (best && now - best.d >= 1) add('turn', p.uid, p, `${p.ref} at ${((p.rot % 360) + 360) % 360}°`, now - best.d, [p], `at ${(((p.rot + best.deg) % 360) + 360) % 360}° its connections are ${r3(best.d)} mm instead of ${r3(now)} mm`);
  }

  // ---- room round fine-pitch parts and between blocks
  for (const p of parts) {
    if (p.pads.length < 6) continue;
    let pitch = Infinity;
    for (let i = 0; i < p.pads.length; i++) for (let j = i + 1; j < p.pads.length; j++) pitch = Math.min(pitch, Math.hypot(p.pads[i]!.c.x - p.pads[j]!.c.x, p.pads[i]!.c.y - p.pads[j]!.c.y));
    if (pitch > 0.6505) continue;
    const n = nearest(parts.filter((o) => o !== p && o.back === p.back && o.kind !== 'mounting-hole'), (o) => boxGap(p.box, o.box));
    if (n) add('room', p.uid, p, `${p.ref} to ${n.x.ref}`, n.d, [p, n.x]);
  }
  const blocks = new Map<string, Part[]>();
  const blockOf = schematicBlocks(doc, engine, parts.map((p) => p.ref));
  for (const p of parts) if (blockOf.has(p.ref)) (blocks.get(blockOf.get(p.ref)!) ?? blocks.set(blockOf.get(p.ref)!, []).get(blockOf.get(p.ref)!)!).push(p);
  const list = [...blocks];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      let best: { a: Part; b: Part; d: number } | null = null;
      for (const a of list[i]![1]) for (const b of list[j]![1]) if (a.back === b.back) {
        const d = boxGap(a.box, b.box);
        if (!best || d < best.d) best = { a, b, d };
      }
      if (best) add('block-gap', `${list[i]![0]}|${list[j]![0]}`, null, `${list[i]![0].split('#')[0]} to ${list[j]![0].split('#')[0]}`, best.d, [best.a, best.b]);
    }
  return { measurements: out, notMeasured };
}

/** The way a connector opens, or null when it opens upwards or cannot be told. */
function opening(p: Part): { v: Vec2; note?: string } | null {
  const said = p.el.props.Faces;
  const turn = (deg: number): Vec2 => ({ x: Math.cos((deg * Math.PI) / 180), y: -Math.sin((deg * Math.PI) / 180) });
  if (said !== undefined && said !== '' && Number.isFinite(Number(said))) return { v: turn(Number(said) + p.rot) };
  if (!p.pads.length) return null;
  const xs = p.pads.flatMap((q) => q.outline.map((o) => o.x)), ys = p.pads.flatMap((q) => q.outline.map((o) => o.y));
  const past = [
    { v: { x: 1, y: 0 }, d: p.box.maxX - Math.max(...xs) }, { v: { x: -1, y: 0 }, d: Math.min(...xs) - p.box.minX },
    { v: { x: 0, y: 1 }, d: p.box.maxY - Math.max(...ys) }, { v: { x: 0, y: -1 }, d: Math.min(...ys) - p.box.minY },
  ].sort((a, b) => b.d - a.d);
  // It has to reach out clearly further on one side than on the opposite one.
  const back = past.find((x) => x.v.x === -past[0]!.v.x && x.v.y === -past[0]!.v.y)!;
  return past[0]!.d > 2 && past[0]!.d > back.d + 1.5 ? { v: past[0]!.v, note: 'opening estimated from its outline' } : null;
}

export interface MeasureChange {
  key: string;
  measure: MeasureId;
  what: string;
  unit: MeasureDef['unit'];
  before: number | null;
  after: number | null;
  change: 'better' | 'worse' | 'new' | 'gone';
}
/** The measures that differ between two reports, by 0.005 or more. */
export function comparePlacement(before: PlacementReport, after: PlacementReport): MeasureChange[] {
  const old = new Map(before.measurements.map((m) => [m.key, m]));
  const out: MeasureChange[] = [];
  for (const m of after.measurements) {
    const b = old.get(m.key);
    old.delete(m.key);
    if (b && Math.abs(b.value - m.value) < 0.005) continue;
    out.push({ key: m.key, measure: m.measure, what: m.what, unit: m.unit, before: b?.value ?? null, after: m.value, change: !b ? 'new' : m.value < b.value === (m.better === 'lower') ? 'better' : 'worse' });
  }
  for (const m of old.values()) out.push({ key: m.key, measure: m.measure, what: m.what, unit: m.unit, before: m.value, after: null, change: 'gone' });
  return out;
}
