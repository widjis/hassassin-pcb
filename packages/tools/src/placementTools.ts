/** The placement measures and rules as the tools give them (docs/10-agent-eyes.md, E3 and E3a). */
import { isBroken, reasonFigures, reasonStates, type ReasonState, compareJudged, COMPONENT_KINDS, kindName, MEASURES, newUid, partInfos, PLACEMENT_RULES, placementReport, placementSettings, placementSettingsOp, rulesForPart, sourceText, type AppliedRule, type ComponentKind, type JudgedChange, type Judged, type MeasureId, type Op } from '@hassassin/core';
import type { Project } from './project.ts';

export const placementNow = (p: Project) => placementReport(p.doc, p.engine, p.copper);

type Placed = ReturnType<typeof changedMeasures> & { reasonsBroken?: ReturnType<typeof showReason>[]; reasonsKeptAgain?: string[] };
/** Measure now, make the change, then ask what it did to the placement: worst news first, reasons that no longer hold with it. */
export function watchPlacement(p: Project): () => Placed {
  const before = placementNow(p);
  const states = (report = before) => reasonStates(p.doc, p.engine, p.copper, { report });
  const was = new Map(states().map((s) => [s.reason.id, isBroken(s)]));
  return () => {
    const after = placementNow(p);
    const now = states(after);
    const broken = now.filter((s) => isBroken(s) && was.get(s.reason.id) === false);
    const again = now.filter((s) => !isBroken(s) && was.get(s.reason.id) === true);
    return { ...changedMeasures(compareJudged(before, after)), ...(broken.length ? { reasonsBroken: broken.map(showReason) } : {}), ...(again.length ? { reasonsKeptAgain: again.map((s) => `${s.el.name}: ${s.reason.text}`) } : {}) };
  };
}
export const showReason = (s: ReasonState) => ({
  id: s.reason.id, part: s.el.name, reason: s.reason.text, state: s.state, measured: `${s.what ? `${s.what}: ` : ''}${reasonFigures(s)}`,
  source: `${s.reason.source}${s.reason.ref ? `: ${s.reason.ref}` : ''}`, ...(s.reason.thread ? { thread: s.reason.thread } : {}), by: `${s.reason.by ?? '?'}${s.reason.agent ? ' (agent)' : ''}`,
});
/** A limit broken by the change comes before anything else, one put right after the rest that got worse. */
const weight = (c: JudgedChange) => (c.limit?.after === false && c.limit.before !== false ? 0 : c.limit?.after === true && c.limit.before === false ? 2 : { worse: 1, gone: 3, new: 4, better: 5 }[c.change]);
export function changedMeasures(list: JudgedChange[], max = 24) {
  const sorted = [...list].sort((a, b) => weight(a) - weight(b));
  return {
    placement: {
      better: list.filter((c) => c.change === 'better').length,
      worse: list.filter((c) => c.change === 'worse').length,
      changed: sorted.slice(0, max).map((c) => ({
        measure: MEASURES[c.measure].title, what: c.what, unit: c.unit, before: c.before, after: c.after, change: c.change,
        ...(c.limit ? { limit: c.limit.value, rule: c.limit.rule, within: c.limit.after ?? c.limit.before, ...(c.limit.before === true && c.limit.after === false ? { now: 'over its limit' } : c.limit.before === false && c.limit.after === true ? { now: 'within its limit' } : {}) } : {}),
      })),
      ...(sorted.length > max ? { more: sorted.length - max } : {}),
    },
  };
}

const order = (m: Judged) => (m.verdict ? (m.verdict.ok ? 1 : 0) : 2);
export function placementList(p: Project, opts: { refs?: string[]; measures?: string[]; definitions?: boolean } = {}) {
  const r = placementNow(p);
  const want = opts.refs ? new Set(opts.refs) : null;
  const list = r.measurements.filter((m) => (!opts.measures || opts.measures.includes(m.measure)) && (!want || m.objects.some((o) => want.has(o.name.split('.')[0]!)))).sort((a, b) => order(a) - order(b));
  // A capacitor far from every edge is no news; on a board with a hundred of them it would bury the rest.
  const quiet = !want && !opts.measures ? list.filter((m) => m.measure === 'board-stress' && m.verdict?.ok) : [];
  const infos = partInfos(p.doc).filter((q) => !want || want.has(q.ref));
  const unknown = infos.filter((q) => q.kind === 'unknown').map((q) => q.ref);
  return {
    overLimit: list.filter((m) => m.verdict && !m.verdict.ok).length,
    withinLimit: list.filter((m) => m.verdict?.ok).length,
    noLimit: list.filter((m) => !m.verdict).length,
    ...(quiet.length ? { leftOut: `${quiet.length} capacitors are far enough from edges and holes (measures: ["board-stress"] lists them)` } : {}),
    measures: list.filter((m) => !quiet.includes(m)).map((m) => ({
      measure: m.measure, title: MEASURES[m.measure].title, what: m.what, value: m.value, unit: m.unit, better: m.better,
      ...(m.verdict ? { ok: m.verdict.ok, limit: m.verdict.limit, rule: m.verdict.rule, level: m.verdict.level, strict: m.verdict.strict, source: m.verdict.source } : {}),
      ...(m.overrides ? { goesBefore: m.overrides } : {}),
      objects: m.objects.map((o) => o.name), ...(m.note ? { note: m.note } : {}),
    })),
    ...(r.notMeasured.length ? { notMeasured: want ? r.notMeasured.filter((s) => [...want].some((x) => s.startsWith(`${x}:`))) : r.notMeasured } : {}),
    ...(unknown.length ? { unknownKind: `${unknown.join(', ')}: kind unknown, so only the general rules apply. The user can set it in the inspector (Kind).` } : {}),
    ...(opts.definitions ? { definitions: Object.fromEntries([...new Set(list.map((m) => m.measure))].map((k: MeasureId) => [k, MEASURES[k].definition])) } : {}),
  };
}

const show = (r: AppliedRule) => ({
  id: r.id, level: r.level, strict: r.strict, rule: r.rule, ...(r.why ? { why: r.why } : {}),
  checked: r.measure ? (r.limit !== undefined ? `${MEASURES[r.measure].title}: ${MEASURES[r.measure].better === 'lower' ? 'at most' : 'at least'} ${r.limit} ${MEASURES[r.measure].unit}` : `${MEASURES[r.measure].title}: measured, no limit in the source`) : 'not measurable',
  ...(r.note ? { note: r.note } : {}), source: r.sources.map(sourceText).join('; '),
});
/** The rules for some parts, or for a kind. Parts of the same kind without rules of their own share one entry. */
export function rulesList(p: Project, opts: { refs?: string[]; kind?: ComponentKind }) {
  const off = placementSettings(p.doc).off;
  const tail = off.length ? { switchedOff: off } : {};
  if (opts.kind) return { kind: kindName(opts.kind), rules: rulesForPart(p.doc, { kind: opts.kind }).map(show), ...tail };
  const infos = partInfos(p.doc);
  if (!opts.refs) {
    const count = new Map<string, string[]>();
    for (const q of infos) (count.get(q.kind) ?? count.set(q.kind, []).get(q.kind)!).push(q.ref);
    return { kinds: Object.fromEntries([...count].map(([k, refs]) => [k, refs.join(', ')])), rules: PLACEMENT_RULES.length, note: 'Ask for the rules of the parts at hand (refs) or of a kind.', ...tail };
  }
  const groups = new Map<string, { parts: string[]; kind: string; kindFrom: string; rules: ReturnType<typeof show>[] }>();
  for (const q of infos.filter((x) => opts.refs!.includes(x.ref))) {
    const rules = rulesForPart(p.doc, q);
    const key = `${q.kind} ${rules.map((r) => `${r.id}${r.limit}`).join()}`;
    const g = groups.get(key);
    if (g) g.parts.push(q.ref);
    else groups.set(key, { parts: [q.ref], kind: kindName(q.kind), kindFrom: q.kind === 'unknown' ? 'not recognised: only the general rules apply' : q.source, rules: rules.map(show) });
  }
  return { parts: [...groups.values()], ...tail };
}

/** A limit for one part from its datasheet. */
export function datasheetLimitOp(p: Project, part: string, measure: MeasureId, limit: number | null, source: string): Op {
  const own = placementSettings(p.doc).own.filter((o) => !(o.part === part && o.measure === measure && o.level === 'datasheet'));
  if (limit !== null) own.push({ id: newUid('pl'), part, measure, limit, source, level: 'datasheet' });
  return placementSettingsOp(p.doc, { own });
}
export const KIND_IDS = Object.keys(COMPONENT_KINDS);
