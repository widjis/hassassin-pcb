/**
 * Checking an autoroute plan before it is applied (docs/05-pcb-improvements.md, P8g): the plan is put on
 * the board for a moment, pours are refilled where the board has them, DRC runs, and every connection
 * whose new copper takes part in a DRC error is taken out of the plan and reported as not routed. This
 * repeats until DRC finds nothing new. The document and engine are left exactly as they were.
 */
import { planAutoroute, type AutorouteOptions, type AutorouteReport } from './autoroute.ts';
import { computeRatsnest } from './connectivity.ts';
import { applyOps, type Op } from './commands.ts';
import type { Doc } from './model.ts';
import { planPours, refillOps } from './pour.ts';
import { runDrc, type Violation } from './drc.ts';
import type { StyleEngine } from './style.ts';

export interface CheckedRoute {
  ops: Op[];
  report: AutorouteReport;
  /** Connections taken out because their copper caused DRC errors. */
  removed: number;
  /** Time spent checking (ms). */
  checkMs: number;
}

const addedUid = (op: Op): string | undefined => (op.op === 'add' ? op.tree.nodes[0]?.uid : undefined);

export function checkAutoroute(doc: Doc, engine: StyleEngine, copper: string[], plan: { ops: Op[]; report: AutorouteReport }, opts: { rounds?: number } = {}): CheckedRoute {
  const t0 = performance.now();
  let ops = plan.ops;
  const report: AutorouteReport = { ...plan.report, routed: [...plan.report.routed], failed: [...plan.report.failed] };
  let removed = 0;
  for (let round = 0; round < (opts.rounds ?? 4) && ops.length; round++) {
    const owner = new Map<string, number>();
    report.routed.forEach((r, i) => r.uids?.forEach((u) => owner.set(u, i)));
    for (const op of ops) {
      const u = addedUid(op);
      if (u && !owner.has(u)) owner.set(u, -1);
    }
    // Put the plan on the board, refill the pours, check, and take it all back off.
    const undo: Op[][] = [];
    let found: Violation[] = [];
    try {
      undo.push(applyOps(doc, ops).inverse);
      engine.recompute();
      const pours = planPours(doc, engine, copper);
      if (pours.length) undo.push(applyOps(doc, pours).inverse), engine.recompute();
      const fill = refillOps(doc, engine, copper).ops;
      if (fill.length) undo.push(applyOps(doc, fill).inverse), engine.recompute();
      found = runDrc(doc, engine, copper).violations.filter((v) => v.severity === 'error' && v.kind !== 'unrouted' && v.uids.some((u) => owner.has(u)));
    } finally {
      for (const inv of undo.reverse()) applyOps(doc, inv);
      engine.recompute();
    }
    if (!found.length) break;
    const bad = new Map<number, Violation>();
    for (const v of found) for (const u of v.uids) if ((owner.get(u) ?? -1) >= 0 && !bad.has(owner.get(u)!)) bad.set(owner.get(u)!, v);
    if (!bad.size) break;
    // A stub shared with a connection that stays is kept for it (if the stub itself is at fault, the next
    // round finds it again and takes out its other owners as well).
    const kept = new Set<string>();
    report.routed.forEach((r, i) => !bad.has(i) && r.uids?.forEach((u) => kept.add(u)));
    const drop = new Set<string>();
    for (const i of bad.keys()) for (const u of report.routed[i]!.uids ?? []) if (!kept.has(u)) drop.add(u);
    ops = ops.filter((op) => !drop.has(addedUid(op) ?? ''));
    for (const [i, v] of [...bad].sort((a, b) => b[0] - a[0])) {
      const r = report.routed[i]!;
      report.failed.push({ net: r.net, from: r.from, to: r.to, reason: `DRC: ${v.kind}${v.message ? ` (${v.message})` : ''}` });
      report.routed.splice(i, 1);
      removed++;
    }
  }
  return { ops, report, removed, checkMs: Math.round(performance.now() - t0) };
}

/**
 * Ops that empty the pours on the outer layers, for routing first and pouring last: with the pour out of the way
 * its net is routed like any other, so no pad counts as connected by copper that later traces cut. A pour on an
 * inner layer is a plane and stays: a via down to it is the connection.
 */
export function emptyPourOps(doc: Doc, copper: string[]): Op[] {
  const outer = new Set([copper[0], copper[copper.length - 1]]);
  const ops: Op[] = [];
  for (const n of doc.nodes.values()) {
    if (n.type !== 'fill') continue;
    const fills = n.data?.fills as Record<string, unknown[]> | undefined;
    if (!fills || !Object.keys(fills).some((l) => outer.has(l) && fills[l]!.length)) continue;
    ops.push({ op: 'setData', uid: n.uid, key: 'fills', value: Object.fromEntries(Object.entries(fills).filter(([l]) => !outer.has(l))) });
  }
  return ops;
}

/**
 * Route, check, and look again. What counts is what is open once the pours are filled round the new traces: a pad
 * that a pour joined can end up on a cut-off piece. So the plan is put on the board for a moment, the pours are
 * refilled, and what is still open there is routed too, for as long as that helps.
 *
 * If something stays open, the board is routed a second time the other way round: with the outer pours emptied, so
 * their nets are routed like any other and the pours come last (or, on a board not poured yet, with them filled).
 * The plan that leaves fewer connections open is the answer, the first one when they are equal; `pourLast` true or
 * false asks for one way only. The document and engine are left as they were; the ops hold all passes.
 */
export function planCheckedRoute(doc: Doc, engine: StyleEngine, copper: string[], opts: AutorouteOptions = {}, extra: { onCheck?: () => void; passes?: number; pourLast?: boolean } = {}): CheckedRoute {
  const poured = new Set([...doc.nodes.values()].filter((n) => n.type === 'net' && (n.children.some((c) => doc.nodes.get(c)?.type === 'fill') || engine.get(n.uid, 'pourLayers')?.source.kind !== 'default')).map((n) => n.name));
  const planned = (o: AutorouteOptions) => {
    const plan = planAutoroute(doc, engine, copper, o);
    extra.onCheck?.();
    return checkAutoroute(doc, engine, copper, plan);
  };
  /** Do something with some ops on the board, and the pours refilled if asked; then take it all back. */
  const onBoard = <T>(ops: Op[], refill: boolean, fn: () => T): T => {
    const undo: Op[][] = [];
    const put = (o: Op[]) => {
      if (o.length) undo.push(applyOps(doc, o).inverse), engine.recompute();
    };
    try {
      put(ops);
      if (refill) put(planPours(doc, engine, copper)), put(refillOps(doc, engine, copper).ops);
      return fn();
    } finally {
      for (const inv of undo.reverse()) applyOps(doc, inv);
      if (undo.length) engine.recompute();
    }
  };
  const openNow = () => computeRatsnest(doc, engine, copper).lines.filter((l) => !opts.nets || opts.nets.includes(l.net));
  /** The plan together with a further one made on top of it (`nets`: what the further one was asked for). */
  const joined = (a: CheckedRoute, b: CheckedRoute, nets: Set<string>): CheckedRoute => ({
    ops: [...a.ops, ...b.ops],
    report: { ...a.report, routed: [...a.report.routed, ...b.report.routed], failed: [...a.report.failed.filter((f) => !nets.has(f.net)), ...b.report.failed], ms: a.report.ms + b.report.ms, shoved: (a.report.shoved ?? 0) + (b.report.shoved ?? 0), dogboneVias: (a.report.dogboneVias ?? 0) + (b.report.dogboneVias ?? 0) },
    removed: a.removed + b.removed,
    checkMs: a.checkMs + b.checkMs,
  });
  /** The plan without its traces of the poured nets: once poured, most of them only stand in the way. */
  const withoutPoured = (a: CheckedRoute): CheckedRoute => {
    const drop = new Set(a.report.routed.filter((r) => poured.has(r.net)).flatMap((r) => r.uids ?? []));
    return { ...a, ops: a.ops.filter((op) => !drop.has(addedUid(op) ?? '')), report: { ...a.report, routed: a.report.routed.filter((r) => !poured.has(r.net)) } };
  };
  // A time limit someone asked for is for everything together.
  const t0 = performance.now();
  const limit = () => (opts.timeLimitMs === undefined ? {} : { timeLimitMs: opts.timeLimitMs - (performance.now() - t0) });
  const late = () => (limit().timeLimitMs ?? 1) <= 0;

  /** Route the board as `first` sees it, then refill and route what is open, for as long as it helps. */
  const complete = (first: () => CheckedRoute, pourLast: boolean): { best: CheckedRoute; open: number } => {
    let best = first();
    let open = onBoard(best.ops, true, openNow);
    for (let pass = 1; pass < (extra.passes ?? 4) && best.ops.length && open.length; pass++) {
      // Another net has no way through: the pour takes over from its net's traces, and the others go first.
      const ways = pourLast && open.some((l) => !poured.has(l.net)) ? [withoutPoured(best), best] : [best];
      let better = false;
      for (const base of ways) {
        if (late()) break;
        const more = onBoard(base.ops, true, () => {
          // Not again what had no way out and still has none: only a pour changed since, or the time ran out.
          const hopeless = new Set(base !== best ? [] : best.report.failed.filter((f) => f.reason !== 'time limit' && !poured.has(f.net)).map((f) => f.net));
          const nets = [...new Set(openNow().map((l) => l.net))].filter((n) => !hopeless.has(n));
          return nets.length ? { nets: new Set(nets), next: planned({ ...opts, nets, onSnapshot: undefined, ...limit() }) } : undefined;
        });
        if (!more?.next.ops.length) continue;
        const tried = joined(base, more.next, more.nets);
        const still = onBoard(tried.ops, true, openNow);
        if (still.length >= open.length) continue;
        best = tried;
        open = still;
        better = true;
        break;
      }
      if (!better) break;
    }
    return { best, open: open.length };
  };

  const empty = emptyPourOps(doc, copper);
  // Only the first stages: the rest is still to come, so there is nothing to complete and no pour to look at.
  if (opts.until && opts.until !== 'ground') return onBoard(empty, false, () => planned(opts));
  const last = () => complete(() => onBoard(empty, false, () => planned({ ...opts, ...limit() })), true);
  if (extra.pourLast) return last().best;
  const a = complete(() => planned(opts), !empty.length && poured.size > 0);
  // Where the pours steer the traces (planeGapCost) they have to be there.
  const steered = !!opts.planeGapCost || [...doc.nodes.values()].some((n) => n.type === 'net' && Number(engine.get(n.uid, 'planeGapCost')?.value ?? 0) > 0);
  if (!a.open || !poured.size || steered || extra.pourLast === false || late()) return a.best;
  const b = empty.length ? last() : complete(() => onBoard([], true, () => planned({ ...opts, ...limit() })), false);
  return b.open < a.open ? b.best : a.best;
}

export interface AutorouteSummary {
  /** Connections routed (including ones already joined by existing copper). */
  routed: number;
  /** Connections not routed, each with the reason. */
  failed: AutorouteReport['failed'];
  /** Reasons of the failed connections, counted. */
  reasons: Record<string, number>;
  vias: number;
  /** mm of new copper. */
  totalLength: number;
  ms: number;
  grid: number;
  fanouts: number;
  /** BGA dog-bones written (P8f), and dog-bones dropped because the board routed better without them. */
  dogbones?: number;
  dogbonesDropped?: number;
  bundled: number;
  /** Connections routed by shoving routes aside instead of ripping them up (P9). */
  shoved: number;
  /** Differential pairs routed together (P10). */
  pairs: number;
  /** Connections laid in each stage (P8h); `stagesDropped`: all together left fewer open, so that was kept. */
  stages?: AutorouteReport['stages'];
  stagesDropped?: boolean;
}

/** The figures the `autoroute` tool, the CLI bench and the Board panel all report (P8g). */
export function autorouteSummary(report: AutorouteReport): AutorouteSummary {
  const reasons: Record<string, number> = {};
  for (const f of report.failed) {
    const k = f.reason.startsWith('DRC:') ? f.reason.replace(/ \(.*$/, '') : f.reason;
    reasons[k] = (reasons[k] ?? 0) + 1;
  }
  return {
    routed: report.routed.length,
    failed: report.failed,
    reasons,
    // Dog-bone vias (BGA fanout) belong to no single route's count.
    vias: report.routed.reduce((s, r) => s + r.vias, 0) + (report.dogboneVias ?? 0),
    totalLength: +report.routed.reduce((s, r) => s + r.length, 0).toFixed(2),
    ms: report.ms,
    grid: report.grid,
    fanouts: report.fanouts ?? 0,
    ...(report.dogboneVias ? { dogbones: report.dogboneVias } : {}),
    ...(report.dogbonesDropped ? { dogbonesDropped: report.dogbonesDropped } : {}),
    bundled: report.bundled ?? 0,
    shoved: report.shoved ?? 0,
    pairs: report.pairs ?? 0,
    ...(report.stages ? { stages: report.stages } : {}),
    ...(report.stagesDropped ? { stagesDropped: true } : {}),
  };
}
