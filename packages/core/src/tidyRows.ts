/**
 * Resistors in rows on a board that is routed already (docs/10-agent-eyes.md), as a person tidies one: a group at a
 * time. Its traces are taken off, it moves, what it touches gives way and is routed again. The step is kept only
 * when nothing more is open than before, without the pours too, DRC reports nothing new and the vias did not grow
 * out of proportion; otherwise the next place is tried, then smaller groups. Whatever way it ends, the board is as
 * good as it was: every step kept is a finished one.
 *
 * All work is done on a copy. `onStep` hands over each finished step, so a caller can put it on the real board.
 */
import { arrangeLabels } from './arrangeLabels.ts';
import { arrangeRows, type PartRow } from './arrangeRows.ts';
import type { RouteSnapshot } from './autoroute.ts';
import { applyOps, type Op } from './commands.ts';
import { collectCopper } from './copper.ts';
import { runDrc } from './drc.ts';
import { bodyBox, referenceText, withLabelsOps } from './labels.ts';
import { segSegDist } from './geom.ts';
import type { Doc, DocNode, Vec2 } from './model.ts';
import { parseDoc, stringifyDoc } from './serialize.ts';
import { groundNets } from './partKind.ts';
import { planPours, refillOps } from './pour.ts';
import { computeRatsnest } from './connectivity.ts';
import { emptyPourOps, planCheckedRoute } from './routeCheck.ts';
import { StyleEngine } from './style.ts';
import { planTidyTexts } from './boardTexts.ts';
import { unrouteOps } from './unroute.ts';

export interface TidyRowsStep {
  refs: string[];
  role: PartRow['role'];
  /** Distance (mm) to what they serve, before and after. */
  before: number;
  after: number;
  ops: Op[];
}
export interface TidyMeasure {
  vias: number;
  /** mm of trace. */
  length: number;
  open: number;
  /** Open with the outer pours emptied. */
  openWithoutPour: number;
  errors: number;
  warnings: number;
}
export interface TidyRowsOptions {
  refs?: string[];
  /** For everything together (default 3 minutes). A step that is not finished then is dropped. */
  timeLimitMs?: number;
  /** Places to try for a group (default 4). */
  tries?: number;
  onProgress?: (p: { refs: string[]; group: number; groups: number; attempt: number; moved: number }) => void;
  onSnapshot?: (s: RouteSnapshot) => void;
  onStep?: (s: TidyRowsStep) => void;
}
export interface TidyRowsResult {
  steps: Omit<TidyRowsStep, 'ops'>[];
  /** All steps together. */
  ops: Op[];
  moved: string[];
  /** Out of line still, because no place was found that leaves the board as good as it was. */
  kept: string[];
  before: TidyMeasure;
  after: TidyMeasure;
  /** The time ran out before every group had its turn. */
  late: boolean;
  ms: number;
}

/** From this width on a trace carries current: it does not give way to order. */
const WIDE = 0.38;
/** Messages about letters are for arrange_labels. */
const LETTERS = /silk|label|text/i;

/** Drop what a later op of the same list takes back. The same uid can come, go and come again (pours do). */
function compact(ops: Op[]): Op[] {
  const out: (Op | null)[] = [];
  const since = new Map<string, number[]>();
  const born = new Set<string>();
  const data = new Map<string, number>();
  for (const o of ops) {
    const uid = o.op === 'add' ? o.tree.nodes[0]!.uid : 'uid' in o ? o.uid : '';
    if (o.op === 'remove' && born.has(uid)) {
      for (const i of since.get(uid)!) out[i] = null;
      since.delete(uid), born.delete(uid);
      continue;
    }
    if (o.op === 'add') born.add(uid), since.set(uid, []);
    if (o.op === 'setData') {
      const k = `${uid} ${o.key}`, i = data.get(k);
      if (i !== undefined && out[i]) out[i] = null;
      data.set(k, out.length);
    }
    if (uid) (since.get(uid) ?? since.set(uid, []).get(uid)!).push(out.length);
    out.push(o);
  }
  return out.filter((o) => o !== null);
}

/** A copy of the board to work on; it remembers what was done to it. */
class Bench {
  readonly doc: Doc;
  readonly engine: StyleEngine;
  readonly copper: string[];
  ops: Op[] = [];
  constructor(text: string, copper: string[]) {
    this.doc = parseDoc(text);
    this.engine = new StyleEngine(this.doc);
    this.copper = copper;
  }
  do(ops: Op[]): void {
    if (!ops.length) return;
    applyOps(this.doc, ops);
    this.engine.recompute();
    this.ops.push(...ops);
  }
  empty(): void {
    this.do(emptyPourOps(this.doc, this.copper));
  }
  pour(): void {
    this.do(planPours(this.doc, this.engine, this.copper));
    this.do(refillOps(this.doc, this.engine, this.copper).ops);
  }
  /** Open connections of each net. */
  open(): Map<string, number> {
    const m = new Map<string, number>();
    for (const l of computeRatsnest(this.doc, this.engine, this.copper).lines) m.set(l.net, (m.get(l.net) ?? 0) + 1);
    return m;
  }
  laid(): DocNode[] {
    return [...this.doc.nodes.values()].filter((n) => (n.type === 'trace' || n.type === 'via') && this.doc.nodes.get(n.parent ?? '')?.type === 'net');
  }
  net(n: DocNode): string {
    return this.doc.nodes.get(n.parent ?? '')?.name ?? '';
  }
  value(n: DocNode, rule: string): unknown {
    return this.engine.get(n.uid, rule)?.value;
  }
}

interface State { bare: Map<string, number>; full: Map<string, number>; drc: Map<string, number>; m: TidyMeasure }
const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

/** Measure a board, first without and then with its pours; it is poured afterwards. */
function measure(b: Bench): State {
  b.empty();
  const bare = b.open();
  b.pour();
  const full = b.open();
  const drc = new Map<string, number>();
  let errors = 0, warnings = 0;
  for (const v of runDrc(b.doc, b.engine, b.copper).violations) {
    if (v.kind === 'unrouted' || LETTERS.test(v.kind)) continue;
    const k = `${v.severity} ${v.kind}`;
    drc.set(k, (drc.get(k) ?? 0) + 1);
    if (v.severity === 'error') errors++;
    else warnings++;
  }
  let vias = 0, length = 0;
  for (const n of b.laid()) {
    if (n.type === 'via') vias++;
    else {
      const s = b.value(n, 'start') as Vec2, e = b.value(n, 'end') as Vec2;
      length += Math.hypot(s.x - e.x, s.y - e.y);
    }
  }
  return { bare, full, drc, m: { vias, length: Math.round(length * 10) / 10, open: sum(full), openWithoutPour: sum(bare), errors, warnings } };
}
/** How much worse than before: connections open and messages of a kind there were fewer of. */
const worse = (s: State, was: State): number => {
  const over = (a: Map<string, number>, b: Map<string, number>) => [...a].reduce((n, [k, v]) => n + Math.max(0, v - (b.get(k) ?? 0)), 0);
  return over(s.full, was.full) + over(s.bare, was.bare) + over(s.drc, was.drc);
};

/** Whether a group is in order as it stands: one line, one pitch, turned alike; a single part on a line with a neighbour. */
function inOrder(b: Bench, refs: string[]): boolean {
  const els = [...b.doc.nodes.values()].filter((n) => n.type === 'element' && b.engine.get(n.uid, 'enabled')?.value !== false);
  const info = (n: DocNode) => {
    const box = bodyBox(b.doc, b.engine, n, b.copper);
    return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, w: box.maxX - box.minX, h: box.maxY - box.minY, back: b.value(n, 'side') === 'bottom' };
  };
  const g = els.filter((n) => refs.includes(n.name)).map(info);
  if (!g.length) return true;
  const eq = (p: number, q: number) => Math.abs(p - q) < 0.005;
  if (g.length === 1) {
    const me = g[0]!;
    return els.some((n) => {
      if (refs.includes(n.name) || n.children.filter((c) => b.doc.nodes.get(c)?.type === 'pad').length !== 2) return false;
      const o = info(n);
      return o.back === me.back && Math.hypot(o.x - me.x, o.y - me.y) < 7 && (eq(o.x, me.x) || eq(o.y, me.y));
    });
  }
  if (g.some((q) => q.w > q.h !== g[0]!.w > g[0]!.h)) return false;
  // The row runs across the parts: standing ones side by side.
  const up = g[0]!.h > g[0]!.w;
  if (!g.every((q) => eq(up ? q.y : q.x, up ? g[0]!.y : g[0]!.x))) return false;
  const at = g.map((q) => (up ? q.x : q.y)).sort((p, q) => p - q);
  const steps = at.slice(1).map((v, i) => v - at[i]!);
  const wide = up ? g[0]!.w : g[0]!.h;
  return steps.every((s) => eq(s, steps[0]!) && s < wide * 2);
}

export function tidyRoutedRows(doc: Doc, _engine: StyleEngine, copper: string[], opts: TidyRowsOptions = {}): TidyRowsResult {
  const t0 = performance.now();
  const limit = opts.timeLimitMs ?? 180_000;
  const left = () => limit - (performance.now() - t0);
  let now = new Bench(stringifyDoc(doc), copper);
  let state = measure(now);
  // Pours that were asked for but not made yet are made by now: the first step brings them along.
  let made = now.ops;
  const first = state.m;
  const steps: TidyRowsResult['steps'] = [], all: Op[] = [];
  const moved = new Set<string>();
  const letterIds = new Set(runDrc(now.doc, now.engine, copper).violations.filter((v) => LETTERS.test(v.kind)).map((v) => v.id));

  // Nets that keep their way: wide ones, ground, those with a pour, and the ones that switch.
  const fixed = groundNets(now.doc);
  for (const n of now.laid()) if (n.type === 'trace' && Number(now.value(n, 'traceWidth')) >= WIDE) fixed.add(now.net(n));
  for (const n of now.doc.nodes.values()) {
    if (n.type === 'fill' || (n.type === 'net' && n.props.locked)) fixed.add((n.type === 'net' ? n : now.doc.nodes.get(n.parent ?? ''))?.name ?? '');
    if (n.type === 'element' && /^L\d/i.test(n.name)) for (const c of n.children) fixed.add(String(now.doc.nodes.get(c)?.props.net ?? ''));
  }

  /** Route what is open now and was not before. True when nothing is left that a trace has to join. */
  const route = (b: Bench, was: State, ms: number, order: 'short' | 'staged', early: string[] = []): void => {
    b.empty();
    const nets = [...b.open()].filter(([n, k]) => k > (was.bare.get(n) ?? 0) && !was.bare.get(n)).map(([n]) => n);
    if (nets.length) b.do(planCheckedRoute(b.doc, b.engine, copper, { nets, timeLimitMs: ms, order, early, ...(opts.onSnapshot ? { onSnapshot: opts.onSnapshot } : {}) }).ops);
    // A net that lived from its pour gets it back, and only then what the pour does not reach.
    if (!was.m.openWithoutPour) return;
    b.pour();
    const more = [...b.open()].filter(([n, k]) => k > (was.full.get(n) ?? 0)).map(([n]) => n);
    if (more.length) b.do(planCheckedRoute(b.doc, b.engine, copper, { nets: more, timeLimitMs: ms, order }).ops);
  };

  /** Thin traces around what is open give way, and what is open goes first. */
  const makeRoom = (b: Bench, was: State, margin: number): string[] => {
    b.empty();
    const lines = computeRatsnest(b.doc, b.engine, copper).lines.filter((l) => !was.bare.get(l.net));
    const boxes = lines.map((l) => ({ x0: Math.min(l.a.x, l.b.x) - margin, x1: Math.max(l.a.x, l.b.x) + margin, y0: Math.min(l.a.y, l.b.y) - margin, y1: Math.max(l.a.y, l.b.y) + margin }));
    const inside = (p: Vec2) => boxes.some((q) => p.x > q.x0 && p.x < q.x1 && p.y > q.y0 && p.y < q.y1);
    const near = b.laid().filter((n) => {
      if (n.props.locked) return false;
      if (n.type === 'via') return !fixed.has(b.net(n)) && inside(b.value(n, 'position') as Vec2);
      const s = b.value(n, 'start') as Vec2, e = b.value(n, 'end') as Vec2;
      return Number(b.value(n, 'traceWidth')) < WIDE && (inside(s) || inside(e) || inside({ x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 }));
    });
    const nets = new Set(near.map((n) => b.net(n)).filter((n) => !fixed.has(n)));
    b.do(b.laid().filter((n) => !n.props.locked && (nets.has(b.net(n)) || (near.includes(n) && !was.bare.get(b.net(n))))).map((n) => ({ op: 'remove' as const, uid: n.uid })));
    return [...new Set(lines.map((l) => l.net))];
  };

  /** Move a group on a copy and route it again; null when that place cannot work. */
  const attempt = (refs: string[], not: { at: Vec2; upright: boolean }[]): { bench: Bench; state: State; row: PartRow; cost: number } | null | 'none' => {
    const b = new Bench(stringifyDoc(now.doc), copper);
    const r = arrangeRows(b.doc, b.engine, copper, { refs, routed: true, stay: 2, line: 4, longest: refs.length, not });
    const row = r.rows[0];
    if (!row) return 'none';
    not.push({ at: row.at, upright: row.upright });
    if (!r.moved.length || row.onPower) return null;
    const uids = [...b.doc.nodes.values()].filter((n) => n.type === 'element' && r.moved.includes(n.name)).map((n) => n.uid);
    b.empty();
    const hanging = new Set(runDrc(b.doc, b.engine, copper).violations.filter((v) => /danglingTrace|unusedVia/.test(v.kind)).map((v) => v.uids[0]!));
    const off = unrouteOps(b.doc, b.engine, copper, { kind: 'items', uids });
    if (off.locked) return null;
    b.do(off.ops);
    b.do(withLabelsOps(b.doc, b.engine, copper, r.ops));
    if (!inOrder(b, refs)) return null;

    // What the parts now stand on gives way.
    const shapes = collectCopper(b.doc, b.engine, copper);
    const pads = shapes.filter((s) => s.kind === 'pad' && uids.includes(b.doc.nodes.get(s.uid)?.parent ?? ''));
    const hit = new Set<string>();
    for (const s of shapes) {
      if ((s.kind !== 'trace' && s.kind !== 'via') || hit.has(s.uid)) continue;
      for (const q of pads) {
        if (q.layer !== s.layer || (s.kind === 'trace' && s.net === q.net)) continue;
        if (s.box.minX > q.box.maxX + 0.3 || s.box.maxX < q.box.minX - 0.3 || s.box.minY > q.box.maxY + 0.3 || s.box.maxY < q.box.minY - 0.3) continue;
        const c = [{ x: q.box.minX, y: q.box.minY }, { x: q.box.maxX, y: q.box.minY }, { x: q.box.maxX, y: q.box.maxY }, { x: q.box.minX, y: q.box.maxY }];
        const on = s.edges.some((e) => {
          const m = { x: (e[0].x + e[1].x) / 2, y: (e[0].y + e[1].y) / 2 };
          return (m.x > q.box.minX && m.x < q.box.maxX && m.y > q.box.minY && m.y < q.box.maxY) || c.some((p, i) => segSegDist(e[0], e[1], p, c[(i + 1) % 4]!) < (e[2] ?? 0) + 0.15);
        });
        if (on) hit.add(s.uid);
      }
    }
    const gone = [...hit].map((u) => b.doc.nodes.get(u)!);
    if (gone.some((n) => n.props.locked || (n.type === 'trace' && Number(b.value(n, 'traceWidth')) >= WIDE))) return null;
    b.do(gone.map((n) => ({ op: 'remove' as const, uid: n.uid })));
    for (let i = 0; i < 30; i++) {
      const loose = [...new Set(runDrc(b.doc, b.engine, copper).violations.filter((v) => /danglingTrace|unusedVia/.test(v.kind)).map((v) => v.uids[0]!))].filter((u) => {
        const n = b.doc.nodes.get(u);
        return n && (n.type === 'trace' || n.type === 'via') && !hanging.has(u) && !n.props.locked;
      });
      if (!loose.length) break;
      b.do(loose.map((uid) => ({ op: 'remove' as const, uid })));
    }

    const until = performance.now() + Math.min(8_000, left());
    const spare = () => until - performance.now();
    const finish = (from: Bench, order: 'short' | 'staged', margin?: number) => {
      const c = new Bench(stringifyDoc(from.doc), copper);
      c.ops = [...from.ops];
      const early = margin === undefined ? [] : makeRoom(c, state, margin);
      route(c, state, Math.max(1000, Math.min(6000, spare())), order, early);
      const s = measure(c);
      return { bench: c, state: s, bad: worse(s, state) };
    };
    let best = finish(b, 'short');
    if (best.bad && spare() > 0) {
      const o = finish(b, 'staged');
      if (o.bad < best.bad) best = o;
    }
    for (let k = 0; k < 6 && best.bad && spare() > 0; k++) {
      const o = finish(best.bench, k % 2 ? 'staged' : 'short', 1 + 1.2 * (k % 4));
      if (o.bad < best.bad) best = o;
    }
    if (best.bad || best.state.m.vias > state.m.vias + 2 * refs.length) return null;
    return { bench: best.bench, state: best.state, row, cost: row.after + 0.7 * best.state.m.vias + 0.05 * best.state.m.length };
  };

  // Parts without traces are for arrange_rows: nothing has to be routed again for them.
  const only = opts.refs ? { refs: opts.refs } : {};
  const routed = new Set(arrangeRows(now.doc, now.engine, copper, only).routed);
  const groups = () => arrangeRows(now.doc, now.engine, copper, { ...only, routed: true }).groups.filter((g) => g.some((ref) => routed.has(ref)) && !inOrder(now, g));
  let turn = 0;
  // A group that has moved can make room for another: once more over what is left.
  for (let round = 0; round < 2 && left() > 0; round++) {
    // What stands in order by now is not moved a second time, though its group is not together.
    const queue = groups().map((g) => (round ? g.filter((ref) => !moved.has(ref)) : g)).filter((g) => g.length && !inOrder(now, g));
    let any = false;
    const count = queue.length;
    for (let i = 0; i < queue.length && left() > 0; i++) {
      const refs = queue[i]!;
      if (inOrder(now, refs)) continue;
      const not: { at: Vec2; upright: boolean }[] = [];
      let best: Exclude<ReturnType<typeof attempt>, null | 'none'> | null = null;
      for (let k = 0, good = 0; k < (opts.tries ?? 4) && good < 2 && left() > 0; k++) {
        opts.onProgress?.({ refs, group: Math.min(i + 1, count), groups: count, attempt: ++turn, moved: moved.size });
        const a = attempt(refs, not);
        if (a === 'none') break;
        if (a) good++;
        if (a && (!best || a.cost < best.cost)) best = a;
      }
      if (!best) {
        // Not all together: two and two, then each by itself.
        if (refs.length > 2) for (let k = 0; k < refs.length; k += 2) queue.push(refs.slice(k, k + 2));
        else if (refs.length === 2) queue.push([refs[0]!], [refs[1]!]);
        continue;
      }
      // Labels of the parts that moved, and those they now meet, find their place again.
      const b = best.bench;
      const shown = (ref: string) => {
        const el = [...b.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref);
        const t = el && referenceText(b.doc, b.engine, el);
        return !!t && b.value(t, 'visible') !== false;
      };
      const letters = () => runDrc(b.doc, b.engine, copper).violations.filter((v) => LETTERS.test(v.kind) && !letterIds.has(v.id));
      const owners = letters().flatMap((v) => v.uids.flatMap((u) => {
        const n = b.doc.nodes.get(u), el = n?.type === 'text' ? b.doc.nodes.get(n.parent ?? '') : undefined;
        return el?.type === 'element' ? [el.name] : [];
      }));
      const seen = [...new Set([...best.row.refs, ...owners])].filter(shown);
      if (seen.length) b.do(arrangeLabels(b.doc, b.engine, copper, { refs: seen }).ops);
      b.do(planTidyTexts(b.doc, b.engine, copper).ops);
      for (const v of letters()) letterIds.add(v.id);
      const ops = compact([...made, ...b.ops]);
      made = [];
      const step = { refs: best.row.refs, role: best.row.role, before: best.row.before, after: best.row.after };
      now = new Bench(stringifyDoc(b.doc), copper);
      state = best.state;
      steps.push(step);
      all.push(...ops);
      for (const ref of refs) moved.add(ref);
      any = true;
      opts.onStep?.({ ...step, ops });
    }
    if (!any) break;
  }
  const kept = [...new Set(groups().flat())].filter((ref) => !moved.has(ref) && !inOrder(now, [ref])).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return { steps, ops: compact(all), moved: [...moved], kept, before: first, after: state.m, late: left() <= 0, ms: Math.round(performance.now() - t0) };
}
