/**
 * Design rule check. Reads only computed rule values, so every limit comes from the
 * same rules the user edits (keepOut, traceWidthMin, holeSizeMin, boardEdgeClearance).
 */
import { unverifiedParts } from './partStatus.ts';
import { nonThroughVias } from './viaSpan.ts';
import type { Doc, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';
import { boxValid, dist, distToSegment, pointInPolygon, segSegDist, segSegMid, type BBox } from './geom.ts';
import { boardOutline, clearanceFor, collectCopper, inArea, onBoard, type CopperShape } from './copper.ts';
import { cutoutProblems } from './cutouts.ts';
import { keepoutHits } from './keepout.ts';
import { computeRatsnest, type Ratsnest } from './connectivity.ts';
import { formatLength } from './units.ts';
import { frameOf, toWorld } from './frames.ts';
import { moreDrcChecks } from './drcChecks.ts';
import type { Op } from './commands.ts';
import type { ErcWaiver } from './ercSettings.ts';

export type Severity = 'error' | 'warning';

export type ViolationKind =
  | 'short'
  | 'clearance'
  | 'unrouted'
  | 'edgeClearance'
  | 'outsideBoard'
  | 'traceWidth'
  | 'holeSize'
  | 'viaNotThrough'
  | 'noOutline'
  | 'cutout'
  | 'partOutsideBoard'
  | 'keepout'
  | 'courtyardOverlap'
  | 'silkOverPad'
  | 'maskBridge'
  | 'annularRing'
  | 'holeToHole'
  | 'danglingTrace'
  | 'unusedVia'
  | 'detour'
  | 'textUnderPart'
  | 'labelAway'
  | 'labelUnclear'
  | 'labelPoles'
  | 'partNotVerified';

export const VIOLATION_LABEL: Record<ViolationKind, string> = {
  short: 'Short circuit',
  clearance: 'Copper clearance',
  unrouted: 'Unrouted connection',
  edgeClearance: 'Board edge clearance',
  outsideBoard: 'Copper outside board',
  traceWidth: 'Trace too narrow',
  holeSize: 'Hole too small',
  viaNotThrough: 'Via not through the whole board',
  noOutline: 'Board outline missing',
  cutout: 'Cut-out in the board',
  partOutsideBoard: 'Part outside board',
  keepout: 'Keep-out area',
  courtyardOverlap: 'Courtyards overlap',
  silkOverPad: 'Silkscreen over pad',
  maskBridge: 'Solder mask web too narrow',
  annularRing: 'Annular ring too small',
  holeToHole: 'Holes too close',
  danglingTrace: 'Trace with an unconnected end',
  unusedVia: 'Via not connected on two layers',
  detour: 'Trace takes a long way round',
  textUnderPart: 'Text hidden under a part',
  labelAway: 'Label not beside its part',
  labelUnclear: 'Label nearer to another part',
  labelPoles: 'Label with + and - reversed',
  partNotVerified: 'Part not verified',
};

export interface Violation {
  id: string;
  kind: ViolationKind;
  severity: Severity;
  message: string;
  at: Vec2;
  layer?: string;
  uids: string[];
  /** For clearance: actual and required distance (mm). */
  actual?: number;
  required?: number;
}

export interface WaivedDrcViolation extends Violation {
  waiver: ErcWaiver;
}

export interface DrcResult {
  violations: Violation[];
  /** Violations accepted with a reason (`drcWaivers` in the project); they no longer count. */
  waived: WaivedDrcViolation[];
  ms: number;
  checkedShapes: number;
}

const EPS = 1e-4;

/** Smallest gap between two copper shapes (negative / 0 when they overlap), and where. */
export function shapeGap(a: CopperShape, b: CopperShape): { gap: number; at: Vec2 } {
  // Overlap by containment (one shape inside the other's area).
  for (const area of a.areas) if (inArea(b.probe, area)) return { gap: -1, at: b.probe };
  for (const area of b.areas) if (inArea(a.probe, area)) return { gap: -1, at: a.probe };
  let best = Infinity;
  let at: Vec2 = a.probe;
  // Pre-filter edges by the other shape's box to keep pour-vs-item checks cheap.
  const near = (e: [Vec2, Vec2, number], box: BBox, pad: number) =>
    Math.max(e[0].x, e[1].x) + e[2] + pad >= box.minX &&
    Math.min(e[0].x, e[1].x) - e[2] - pad <= box.maxX &&
    Math.max(e[0].y, e[1].y) + e[2] + pad >= box.minY &&
    Math.min(e[0].y, e[1].y) - e[2] - pad <= box.maxY;
  const ea = a.edges.length > 64 ? a.edges.filter((e) => near(e, b.box, 2)) : a.edges;
  const eb = b.edges.length > 64 ? b.edges.filter((e) => near(e, a.box, 2)) : b.edges;
  for (const e of ea) {
    for (const f of eb) {
      const d = segSegDist(e[0], e[1], f[0], f[1]) - e[2] - f[2];
      if (d < best) {
        best = d;
        at = segSegMid(e[0], e[1], f[0], f[1]);
      }
    }
  }
  return { gap: best, at };
}

class Grid {
  private cells = new Map<string, number[]>();
  private size: number;
  constructor(size: number) {
    this.size = size;
  }
  private key(i: number, j: number) {
    return `${i},${j}`;
  }
  add(idx: number, b: BBox): void {
    const s = this.size;
    for (let i = Math.floor(b.minX / s); i <= Math.floor(b.maxX / s); i++)
      for (let j = Math.floor(b.minY / s); j <= Math.floor(b.maxY / s); j++) {
        const k = this.key(i, j);
        const c = this.cells.get(k);
        if (c) c.push(idx);
        else this.cells.set(k, [idx]);
      }
  }
  query(b: BBox, out: Set<number>): void {
    const s = this.size;
    for (let i = Math.floor(b.minX / s); i <= Math.floor(b.maxX / s); i++)
      for (let j = Math.floor(b.minY / s); j <= Math.floor(b.maxY / s); j++) for (const x of this.cells.get(this.key(i, j)) ?? []) out.add(x);
  }
}

export interface DrcOptions {
  ratsnest?: Ratsnest;
  /** Skip the (slow) pour-vs-everything pairs; handy while dragging. */
  skipFills?: boolean;
}

export function runDrc(doc: Doc, engine: StyleEngine, copper: string[], opts: DrcOptions = {}): DrcResult {
  const t0 = performance.now();
  const v: Violation[] = [];
  const seen = new Set<string>();
  const push = (x: Omit<Violation, 'id'>, explicitId?: string) => {
    const id = explicitId ?? `${x.kind}:${[...x.uids].sort().join('|')}:${x.layer ?? ''}`;
    if (seen.has(id)) return;
    seen.add(id);
    v.push({ id, ...x });
  };
  const L = (mm: number) => formatLength(mm);

  const all = collectCopper(doc, engine, copper);
  const shapes = all.filter((s) => s.layer !== '__npth' && (!opts.skipFills || s.kind !== 'fill'));

  // ---- clearance & shorts ----
  const byLayer = new Map<string, number[]>();
  shapes.forEach((s, i) => {
    const list = byLayer.get(s.layer) ?? [];
    list.push(i);
    byLayer.set(s.layer, list);
  });
  for (const [layer, idxs] of byLayer) {
    const grid = new Grid(2);
    const big: number[] = [];
    for (const i of idxs) {
      const s = shapes[i]!;
      const w = s.box.maxX - s.box.minX;
      const h = s.box.maxY - s.box.minY;
      if (w * h > 400) big.push(i); // pours: checked against everything on the layer
      else grid.add(i, s.box);
    }
    const maxCl = 2;
    const check = (i: number, j: number) => {
      const a = shapes[i]!;
      const b = shapes[j]!;
      if (a.uid === b.uid) return;
      if (a.net !== null && a.net === b.net) return;
      const required = Math.max(clearanceFor(a.keepOut, b.kind), clearanceFor(b.keepOut, a.kind));
      const pad = required + EPS;
      if (a.box.maxX + pad < b.box.minX || b.box.maxX + pad < a.box.minX || a.box.maxY + pad < b.box.minY || b.box.maxY + pad < a.box.minY) return;
      const { gap, at } = shapeGap(a, b);
      if (gap <= EPS) {
        push({
          kind: 'short', severity: 'error', layer, at, uids: [a.uid, b.uid],
          message: `${a.net ?? 'unconnected'} touches ${b.net ?? 'unconnected'} on ${layer}`,
          actual: Math.max(0, gap), required,
        });
      } else if (gap + EPS < required) {
        push({
          kind: 'clearance', severity: 'error', layer, at, uids: [a.uid, b.uid],
          message: `${a.kind} (${a.net ?? 'no net'}) and ${b.kind} (${b.net ?? 'no net'}) are ${L(gap)} apart; need ${L(required)}`,
          actual: gap, required,
        });
      }
    };
    const cand = new Set<number>();
    for (const i of idxs) {
      if (big.includes(i)) continue;
      const s = shapes[i]!;
      cand.clear();
      grid.query({ minX: s.box.minX - maxCl, minY: s.box.minY - maxCl, maxX: s.box.maxX + maxCl, maxY: s.box.maxY + maxCl }, cand);
      for (const j of cand) if (j > i) check(i, j);
    }
    for (const i of big) for (const j of idxs) if (j !== i && (!big.includes(j) || j > i)) check(i, j);
  }

  // ---- board outline ----
  const outline = boardOutline(doc, engine);
  const board = outline.loops[0];
  if (!board) {
    push({ kind: 'noOutline', severity: 'warning', at: { x: 0, y: 0 }, uids: [], message: 'No closed board outline on Edge.Cuts; edge checks skipped.' });
  } else {
    const cuts = outline.loops.slice(1);
    for (const c of cutoutProblems(doc, engine, outline)) push({ kind: 'cutout', severity: 'error', at: c.at, uids: c.uids, message: c.message });
    for (const s of shapes) {
      if (!boxValid(s.box)) continue;
      const pts = s.areas.length ? s.areas.flatMap((a) => a[0] ?? []) : s.edges.flatMap((e) => [e[0], e[1]]);
      const outside = pts.find((p) => !onBoard(outline, p));
      if (outside) {
        push({ kind: 'outsideBoard', severity: 'error', layer: s.layer, at: outside, uids: [s.uid], message: `${s.kind} ${s.net ?? ''} ${pointInPolygon(outside, board) ? 'is in a cut-out of the board' : 'extends outside the board outline'}` });
        continue;
      }
      if (s.kind === 'fill') {
        // Filled before the cut-out was there.
        const hole = cuts.find((c) => c.some((p) => s.areas.some((a) => inArea(p, a))));
        if (hole) push({ kind: 'outsideBoard', severity: 'error', layer: s.layer, at: hole[0]!, uids: [s.uid], message: `The pour of ${s.net ?? 'no net'} covers a cut-out; refill the pours` });
      }
      if (s.kind === 'fill') continue; // pours follow their own edge rule when filled
      const need = s.edgeClearance;
      if (!(need > 0)) continue;
      let best = Infinity;
      let at = s.probe;
      for (const [p, q] of outline.segments) {
        for (const e of s.edges) {
          const d = segSegDist(p, q, e[0], e[1]) - e[2];
          if (d < best) {
            best = d;
            at = segSegMid(p, q, e[0], e[1]);
          }
        }
      }
      if (best + EPS < need) {
        push({ kind: 'edgeClearance', severity: 'error', layer: s.layer, at, uids: [s.uid], message: `${s.kind} ${s.net ?? ''} is ${L(Math.max(0, best))} from the board edge; need ${L(need)}`, actual: best, required: need });
      }
    }
  }

  // ---- part bodies (courtyards) outside the board ----
  // A warning, not an error: some parts overhang on purpose (antennas, edge connectors);
  // set the part's allowOverhang property to accept it.
  if (board) {
    for (const el of doc.nodes.values()) {
      if (el.type !== 'element' || el.props.allowOverhang || engine.get(el.uid, 'enabled')?.value === false) continue;
      const pts: Vec2[] = [];
      for (const c of el.children) {
        const g = doc.nodes.get(c);
        if (!g || !String(engine.get(g.uid, 'layer')?.value ?? '').includes('CrtYd')) continue;
        const f = frameOf(doc, engine, g);
        const P = (q: unknown) => q && typeof q === 'object' && 'x' in q && pts.push(toWorld(f, q as Vec2));
        const list = engine.get(g.uid, 'points')?.value;
        if (Array.isArray(list)) (list as Vec2[]).forEach(P);
        P(engine.get(g.uid, 'start')?.value);
        P(engine.get(g.uid, 'end')?.value);
        const ctr = engine.get(g.uid, 'center')?.value as Vec2 | undefined;
        const r = Number(engine.get(g.uid, 'radius')?.value ?? 0);
        if (ctr && r > 0) for (let k = 0; k < 8; k++) P({ x: ctr.x + Math.cos((k * Math.PI) / 4) * r, y: ctr.y + Math.sin((k * Math.PI) / 4) * r });
      }
      // A cut-out of the part itself (in its footprint) is meant to be under it.
      const others = outline.loops.filter((_, i) => i > 0 && !outline.uids[i]!.some((u) => doc.nodes.get(u)?.parent === el.uid));
      const out = pts.filter((q) => !pointInPolygon(q, board) || others.some((c) => pointInPolygon(q, c)));
      if (out.length) {
        push({ kind: 'partOutsideBoard', severity: 'warning', at: out[0]!, uids: [el.uid], message: `${el.name} (${String(el.props.Footprint ?? 'part')}) ${pointInPolygon(out[0]!, board) ? 'reaches over a cut-out of the board' : 'sticks out of the board outline'}` });
      }
    }
  }

  // ---- widths and holes ----
  for (const n of doc.nodes.values()) {
    if (n.type === 'trace') {
      const w = Number(engine.get(n.uid, 'traceWidth')?.value ?? 0);
      const min = Number(engine.get(n.uid, 'traceWidthMin')?.value ?? 0);
      if (min > 0 && w + EPS < min) {
        const s = engine.get(n.uid, 'start')?.value as Vec2;
        push({ kind: 'traceWidth', severity: 'error', at: s, layer: String(engine.get(n.uid, 'layer')?.value ?? ''), uids: [n.uid], message: `Trace is ${L(w)} wide; minimum is ${L(min)}`, actual: w, required: min });
      }
    } else if (n.type === 'via' || n.type === 'pad') {
      const min = Number(engine.get(n.uid, 'holeSizeMin')?.value ?? 0);
      const hv = n.type === 'via' ? engine.get(n.uid, 'viaHole')?.value : engine.get(n.uid, 'holeSize')?.value;
      if (hv === undefined || !(min > 0)) continue;
      const d = typeof hv === 'number' ? hv : Math.min((hv as Vec2).x, (hv as Vec2).y);
      if (d + EPS < min) {
        const shape = shapes.find((s) => s.uid === n.uid);
        push({ kind: 'holeSize', severity: 'error', at: shape?.probe ?? { x: 0, y: 0 }, uids: [n.uid], message: `${n.type === 'via' ? 'Via' : 'Pad'} hole is ${L(d)}; minimum is ${L(min)}`, actual: d, required: min });
      }
    }
  }

  // ---- vias that the fabrication files cannot make (K2) ----
  for (const x of nonThroughVias(doc, engine, copper))
    push({ kind: 'viaNotThrough', severity: 'error', at: x.at, uids: [x.uid], message: `${x.kind[0]!.toUpperCase()}${x.kind.slice(1)} via ${x.from}–${x.to}: the fabrication files can only drill through the whole board` }, `viaNotThrough:${x.uid}`);

  // ---- keep-out areas (P6) ----
  for (const k of keepoutHits(doc, engine, copper, shapes)) {
    const n = doc.nodes.get(k.uid);
    const what = n?.type === 'element' ? n.name : n?.type ?? k.what;
    push({ kind: 'keepout', severity: 'error', layer: k.layer, at: k.at, uids: [k.uid], message: `${what} is in keep-out area ${k.zone}, which forbids ${k.what} on ${k.layer}` }, `keepout:${k.zone}:${k.uid}`);
  }

  // ---- unrouted ----
  const rn = opts.ratsnest ?? computeRatsnest(doc, engine, copper);
  /** The pad an open connection starts at, by name (U1.10); other copper by its kind and layer. */
  const endOf = (net: string, q: Vec2, on?: string[]): { uid?: string; name: string } => {
    const here = all.filter((s) => s.net === net && (!on || on.includes(s.layer)) && s.kind !== 'fill' && (s.kind === 'pad' ? s.areas.some((a) => inArea(q, a)) : s.edges.some(([a, b, w]) => distToSegment(q, a, b) <= w + EPS)));
    const pad = here.find((s) => s.kind === 'pad');
    const n = pad && doc.nodes.get(pad.uid);
    if (n) return { uid: n.uid, name: `${(n.parent && doc.nodes.get(n.parent)?.name) || '?'}.${n.name}` };
    return { ...(here[0] ? { uid: here[0].uid } : {}), name: `${here[0]?.kind ?? 'pour'}${on?.length === 1 ? ` on ${on[0]}` : ''}` };
  };
  for (const l of rn.lines) {
    const [a, b] = [endOf(l.net, l.a, l.aLayers), endOf(l.net, l.b, l.bLayers)];
    push(
      { kind: 'unrouted', severity: 'error', at: { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 }, uids: [a.uid, b.uid].filter((u) => u !== undefined), message: `${l.net}: ${a.name} to ${b.name}, ${L(dist(l.a, l.b))} still to route` },
      `unrouted:${l.net}:${l.a.x.toFixed(3)},${l.a.y.toFixed(3)}:${l.b.x.toFixed(3)},${l.b.y.toFixed(3)}`,
    );
  }

  // ---- courtyards, silkscreen, annular ring, holes, dangling copper (P12) ----
  if (!opts.skipFills) for (const { id, ...x } of moreDrcChecks(doc, engine, copper, all)) push(x, id);

  // ---- parts not verified (A10) ----
  for (const u of unverifiedParts(doc)) {
    const el = [...doc.nodes.values()].find((n) => n.type === 'element' && n.name === u.ref);
    if (!el) continue;
    const pv = engine.get(el.uid, 'position')?.value as { x?: number; y?: number } | undefined;
    const at = typeof pv?.x === 'number' && typeof pv.y === 'number' ? { x: pv.x, y: pv.y } : { x: 0, y: 0 };
    push({ kind: 'partNotVerified', severity: 'warning', at, uids: [el.uid], message: `${u.ref} (${u.mpn}) is not verified (${u.text}): review its footprint against the datasheet` }, `verify:${u.ref}`);
  }

  // ---- waivers ----
  const waivers = drcWaivers(doc);
  const waived: WaivedDrcViolation[] = [];
  const violations = v.filter((x) => {
    // A reason does not make such a via possible: the export would still refuse it.
    const w = x.kind === 'viaNotThrough' ? undefined : waivers[x.id];
    if (w) waived.push({ ...x, waiver: w });
    return !w;
  });
  return { violations, waived, ms: performance.now() - t0, checkedShapes: shapes.length };
}

// ---------------------------------------------------------------- waivers (P12)

/** DRC violations accepted with a reason, by violation id (project meta `drcWaivers`). */
export function drcWaivers(doc: Doc): Record<string, ErcWaiver> {
  const w = doc.meta?.drcWaivers;
  return w && typeof w === 'object' ? (w as Record<string, ErcWaiver>) : {};
}

/** Op that accepts one DRC violation (by its id) with a reason; it then no longer counts. */
export function waiveDrcOp(doc: Doc, id: string, reason: string, by?: string, message?: string): Op {
  if (!reason.trim()) throw new Error('A waiver needs a reason');
  const w = { ...drcWaivers(doc), [id]: { reason: reason.trim(), ...(by ? { by } : {}), at: new Date().toISOString(), ...(message ? { message } : {}) } };
  return { op: 'setMeta', key: 'drcWaivers', value: w };
}

export function unwaiveDrcOp(doc: Doc, id: string): Op {
  const w = { ...drcWaivers(doc) };
  delete w[id];
  return { op: 'setMeta', key: 'drcWaivers', value: Object.keys(w).length ? w : null };
}
