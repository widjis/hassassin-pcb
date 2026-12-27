/** The review before export for agents and the editor (docs/10-agent-eyes.md, E7). */
import {
  canComment, commentsContainerOps, commentThreads, CommentView, findingKey, findingMarkOp, findingsGone, findingStates, findingText, newThreadOps, REVIEW_AREAS, reviewDesign, runDrc, runErc, sheetOf,
  type CommentPlace, type CommentText, type DocNode, type Finding, type FindingState, type Op, type ReviewArea,
} from '@hassassin/core';
import type { Project } from './project.ts';

type Board = Pick<Project, 'doc' | 'engine' | 'copper'>;

export function reviewNow(p: Board) {
  const r = reviewDesign(p.doc, p.engine, p.copper);
  return { ...r, states: findingStates(p.doc, r.findings), gone: findingsGone(p.doc, r.findings) };
}

/** Comments for the findings that have none yet, or whose objects changed after they were settled. */
export function postFindingOps(p: Board, states: FindingState[], by: CommentText): { ops: Op[]; threads: string[] } {
  const view = new CommentView(p.doc, p.engine, p.copper);
  const ops: Op[] = [];
  const threads: string[] = [];
  for (const s of states) {
    if (s.state === 'open' || s.state === 'settled') continue;
    const nodes = s.finding.objects.map((u) => p.doc.nodes.get(u)).filter(canComment);
    if (!nodes.length) continue;
    // The place is one of its objects; a finding about fifty parts still has all of them in its mark.
    const anchors = nodes.slice(0, 12).map((n) => view.anchor(n));
    const probe: DocNode = { ...nodes[0]!, type: 'comment', props: { space: sheetOf(p.doc, nodes[0]!) ? 'schematic' : 'layout' }, data: { anchors } };
    const at: CommentPlace = view.state(probe).places[0] ?? { space: 'layout', x: 0, y: 0 };
    const t = newThreadOps(p.doc, at, anchors, { ...by, text: findingText(s.finding, s.state === 'changed'), agent: true });
    ops.push(...t.ops, findingMarkOp(p.doc, t.uid, s.finding));
    threads.push(t.uid);
  }
  return { ops, threads };
}
export const placeForComments = (p: Board): Op[] => commentsContainerOps(p.doc);

export function reviewAnswer(p: Board) {
  const r = reviewNow(p);
  const view = new CommentView(p.doc, p.engine, p.copper);
  const threads = commentThreads(p.doc);
  const erc = runErc(p.doc, p.engine).violations, drc = runDrc(p.doc, p.engine, p.copper).violations;
  const errors = (l: { severity: string }[]) => l.filter((v) => v.severity === 'error').length;
  return {
    checks: { ercErrors: errors(erc), drcErrors: errors(drc), note: 'The checks count; the findings below are advice.' },
    findings: r.states.map((s) => ({
      key: s.finding.key, area: REVIEW_AREAS[s.finding.area], finding: s.finding.text, evidence: `${s.finding.evidence.kind}: ${s.finding.evidence.text}`,
      objects: s.finding.objects.slice(0, 12).map((u) => view.describe(p.doc.nodes.get(u)!)), ...(s.finding.objects.length > 12 ? { moreObjects: s.finding.objects.length - 12 } : {}),
      state: s.state, ...(s.thread ? { comment: threads.indexOf(s.thread) + 1 } : {}),
    })),
    ...(r.gone.length ? { noLongerFound: r.gone.map((t) => ({ comment: threads.indexOf(t) + 1, text: String(t.props.text ?? '').split('\n')[0] })) } : {}),
    lookedAtByTheProgram: r.looked.map((l) => `${REVIEW_AREAS[l.area]}: ${l.what}`),
    notLookedAt: r.notLookedAt,
  };
}

/** A finding of the agent's own; throws a plain sentence when it has no object or no evidence. */
export function ownFinding(a: Record<string, unknown>, find: (ref: string) => DocNode): Finding {
  const area = String(a.area ?? '') as ReviewArea;
  if (!Object.hasOwn(REVIEW_AREAS, area)) throw new Error(`area is one of ${Object.keys(REVIEW_AREAS).join(', ')}.`);
  const text = String(a.text ?? '').trim();
  if (!text) throw new Error('A finding needs its text.');
  const objects = (Array.isArray(a.objects) ? a.objects : []).map((o) => find(String(o))).filter(canComment).map((n) => n.uid);
  if (!objects.length) throw new Error(`“${text.slice(0, 60)}” names no object. A finding is about something on the board or in the schematic.`);
  const kind = String(a.evidence_kind ?? '') as Finding['evidence']['kind'];
  const evidence = String(a.evidence ?? '').trim();
  if (!['value', 'rule', 'datasheet'].includes(kind) || !evidence) throw new Error(`“${text.slice(0, 60)}” has no evidence: give evidence_kind (value, rule or datasheet) and evidence.`);
  if (kind === 'value' && !/\d/.test(evidence)) throw new Error('Evidence of the kind value has a number in it, taken from a tool.');
  if (kind === 'datasheet' && !/\b(p\.?|page|pages|section|table|figure|fig\.?)\s*\d/i.test(evidence)) throw new Error('Evidence from a datasheet names the document and the page.');
  return { key: findingKey(`agent-${area}`, objects), area, text, objects: [...new Set(objects)], evidence: { kind, text: evidence } };
}
