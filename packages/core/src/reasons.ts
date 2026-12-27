/**
 * Why a part stands where it stands (docs/10-agent-eyes.md, E4). A reason is kept in the data of the part, so it
 * goes with it through Update PCB, copying, undo and the file. One with a measure is checked against its limit as
 * long as it is there; one without is a note, and is never shown as checked.
 */
import type { Op } from './commands.ts';
import { padGeom } from './frames.ts';
import { newUid, type Doc, type DocNode, type Vec2 } from './model.ts';
import { componentExtent } from './autoplace.ts';
import { MEASURES, outlineGap, type MeasureId } from './placement.ts';
import { placementReport, type JudgedReport } from './placementRules.ts';
import { groundNets } from './partKind.ts';
import type { StyleEngine } from './style.ts';

export type ReasonSource = 'datasheet' | 'rule' | 'project' | 'comment' | 'owner';
export const REASON_SOURCES: Record<ReasonSource, string> = { datasheet: 'Datasheet', rule: 'Placement rule', project: 'Project requirement', comment: 'Comment', owner: 'Set by hand' };
export interface PlaceReason {
  id: string;
  text: string;
  /** What checks it: a placement measure, or the distance to one other part. None: a note. */
  measure?: MeasureId | 'distance';
  /** For `distance`: uid of the other part. */
  to?: string;
  limit?: number;
  op?: 'max' | 'min';
  source: ReasonSource;
  /** Document and page, id of the rule, or free words. */
  ref?: string;
  /** Uid of the comment thread it came from. */
  thread?: string;
  by?: string;
  agent?: boolean;
  at?: string;
}
const KEY = 'reasons';

export function reasonsOf(el: DocNode | undefined): PlaceReason[] {
  const v = el?.data?.[KEY];
  return Array.isArray(v) ? (v as PlaceReason[]).filter((r) => r && typeof r.id === 'string' && typeof r.text === 'string') : [];
}
export const setReasonsOp = (el: DocNode, list: PlaceReason[]): Op => ({ op: 'setData', uid: el.uid, key: KEY, value: list.length ? list : null });
export const newReasonId = () => newUid('why');

export interface ReasonState {
  el: DocNode;
  reason: PlaceReason;
  /** note: nothing to measure. lost: its measure no longer has a value for this part. */
  state: 'kept' | 'broken' | 'note' | 'lost';
  value?: number;
  unit?: string;
  /** What was measured, in words. */
  what?: string;
}

/** Distance between two parts: pads that share a net edge to edge, else body to body. */
export function partDistance(doc: Doc, engine: StyleEngine, copper: string[], a: DocNode, b: DocNode): number | null {
  const ground = groundNets(doc);
  const pads = (el: DocNode) => el.children.flatMap((u) => {
    const n = doc.nodes.get(u);
    const g = n?.type === 'pad' ? padGeom(doc, engine, n, copper) : null;
    return g ? [{ net: String(n!.props.net ?? ''), outline: g.outline }] : [];
  });
  const [pa, pb] = [pads(a), pads(b)];
  let best = Infinity;
  for (const x of pa) for (const y of pb) if (x.net && x.net === y.net && !ground.has(x.net)) best = Math.min(best, outlineGap(x.outline, y.outline));
  if (Number.isFinite(best)) return Math.round(best * 1000) / 1000;
  const box = (el: DocNode) => {
    const at = engine.get(el.uid, 'position')?.value as Vec2 | undefined;
    if (!at) return null;
    const e = componentExtent(doc, engine, el, copper);
    return { x0: at.x + e.minX, y0: at.y + e.minY, x1: at.x + e.maxX, y1: at.y + e.maxY };
  };
  const [A, B] = [box(a), box(b)];
  return A && B ? Math.round(Math.hypot(Math.max(0, A.x0 - B.x1, B.x0 - A.x1), Math.max(0, A.y0 - B.y1, B.y0 - A.y1)) * 1000) / 1000 : null;
}

export const hasReasons = (doc: Doc): boolean => [...doc.nodes.values()].some((n) => n.type === 'element' && reasonsOf(n).length > 0);

/** Every reason on the board (or of one part) with what it measures now. */
export function reasonStates(doc: Doc, engine: StyleEngine, copper: string[], opts: { el?: string; report?: JudgedReport } = {}): ReasonState[] {
  const parts = (opts.el ? [doc.nodes.get(opts.el)] : [...doc.nodes.values()]).filter((n): n is DocNode => n?.type === 'element' && reasonsOf(n).length > 0);
  let report = opts.report;
  return parts.flatMap((el) => reasonsOf(el).map((reason): ReasonState => {
    if (!reason.measure || reason.limit === undefined) return { el, reason, state: 'note' };
    if (reason.measure === 'distance') {
      const other = doc.nodes.get(reason.to ?? '');
      const d = other?.type === 'element' ? partDistance(doc, engine, copper, el, other) : null;
      if (d === null) return { el, reason, state: 'lost' };
      return { el, reason, state: within(d, reason) ? 'kept' : 'broken', value: d, unit: 'mm', what: `distance to ${other!.name}` };
    }
    report ??= placementReport(doc, engine, copper);
    const def = MEASURES[reason.measure];
    if (!def) return { el, reason, state: 'lost' };
    const mine = report.measurements.filter((m) => m.measure === reason.measure && m.objects.some((o) => o.uid === el.uid || doc.nodes.get(o.uid)?.parent === el.uid));
    if (!mine.length) return { el, reason, state: 'lost' };
    // A part can have several (a chip with three supplies): the worst counts.
    const op = opOf(reason);
    const m = mine.reduce((a, b) => (op === 'max' ? b.value > a.value : b.value < a.value) ? b : a);
    return { el, reason, state: within(m.value, reason) ? 'kept' : 'broken', value: m.value, unit: def.unit, what: m.what };
  }));
}
export const opOf = (r: PlaceReason): 'max' | 'min' => r.op ?? (r.measure && r.measure !== 'distance' && MEASURES[r.measure]?.better === 'higher' ? 'min' : 'max');
const within = (v: number, r: PlaceReason) => (opOf(r) === 'max' ? v <= r.limit! + 1e-6 : v >= r.limit! - 1e-6);

export const isBroken = (s: ReasonState): boolean => s.state === 'broken' || s.state === 'lost';
/** "0.74 mm (at most 5 mm)". */
export function reasonFigures(s: ReasonState): string {
  const r = s.reason;
  if (s.state === 'note') return 'a note, not measured';
  const unit = s.unit ?? (r.measure === 'distance' ? 'mm' : r.measure ? (MEASURES[r.measure]?.unit ?? '') : '');
  const lim = `${opOf(r) === 'max' ? 'at most' : 'at least'} ${r.limit} ${unit}`;
  return s.state === 'lost' ? `no longer measured on this part (${lim})` : `${Math.round(s.value! * 100) / 100} ${unit} (${lim})`;
}

/**
 * The reasons of a copied part: the other part of a distance is the copy when that was copied too. When it was
 * not, the distance means nothing for the copy, and the reason stays as a note.
 */
export function copyReasons(list: PlaceReason[], copies: ReadonlyMap<string, string>): PlaceReason[] {
  return list.map((r) => {
    const c: PlaceReason = { ...r, id: newReasonId() };
    if (r.measure !== 'distance') return c;
    if (r.to && copies.has(r.to)) return { ...c, to: copies.get(r.to)! };
    const { measure: _m, to: _t, limit: _l, op: _o, ...note } = c;
    return note;
  });
}

/** An agent changes only its own reasons, and says that they are an agent's. Null when `next` is fine. */
export function agentReasonsAllowed(prev: PlaceReason[], next: unknown): string | null {
  const list = Array.isArray(next) ? (next as PlaceReason[]) : [];
  for (const r of prev) if (!r.agent && !list.some((x) => JSON.stringify(x) === JSON.stringify(r))) return 'Only a person changes a reason that a person gave.';
  for (const r of list) if (r.agent !== true && !prev.some((x) => JSON.stringify(x) === JSON.stringify(r))) return 'A reason of an agent has to say so.';
  return null;
}
