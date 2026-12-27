/** "Why here" (docs/10, E4): the reasons for a part's position in the inspector, each with what it measures now. */
import { anchorsOf, commentReplies, commentThreads, isBroken, MEASURES, newReasonId, opOf, PLACEMENT_RULES, placementReport, REASON_SOURCES, reasonFigures, reasonsOf, reasonStates, setReasonsOp, type DocNode, type MeasureId, type PlaceReason, type ReasonSource, type ReasonState } from '@hassassin/core';
import type { App } from '../app.ts';
import { h } from './dom.ts';

/** The form stays open while the inspector is drawn again. */
let adding: string | null = null;

const sourceLine = (r: PlaceReason): string => {
  const rule = r.source === 'rule' ? PLACEMENT_RULES.find((x) => x.id === r.ref) : undefined;
  return `${REASON_SOURCES[r.source] ?? r.source}${rule ? `: ${rule.rule}` : r.ref ? `: ${r.ref}` : ''}${r.by ? ` · ${r.by}${r.agent ? ' (agent)' : ''}` : ''}`;
};

export function showReasonOnBoard(app: App, s: ReasonState): void {
  const at = app.engine?.get(s.el.uid, 'position')?.value as { x: number; y: number } | undefined;
  app.showOnBoard([s.el.uid, ...(s.reason.to && app.node(s.reason.to) ? [s.reason.to] : [])], at);
}

export function whyHere(app: App, el: DocNode, render: () => void): HTMLElement {
  const doc = app.doc!;
  const box = h('div', { class: 'why' }, h('div', { class: 'why-head' }, h('strong', { title: 'The reasons for this position. A reason with a limit is measured again after every change.' }, 'Why here')));
  const edit = !app.collab || app.collab.role === 'edit';
  const report = placementReport(doc, app.engine!, app.copper);
  const states = reasonStates(doc, app.engine!, app.copper, { el: el.uid, report });
  if (edit && adding !== el.uid) box.firstElementChild!.append(h('button', { type: 'button', onclick: () => ((adding = el.uid), render()) }, 'Add a reason'));
  if (!states.length && adding !== el.uid) box.append(h('div', { class: 'dim' }, 'No reason written down.'));
  for (const s of states) {
    const bad = isBroken(s);
    const thread = s.reason.thread ? app.node(s.reason.thread) : undefined;
    box.append(
      h('div', { class: 'why-item' },
        h('span', { class: s.state === 'note' ? 'dim' : bad ? 'err-text' : 'ok-text', 'aria-label': s.state === 'note' ? 'a note' : bad ? 'no longer holds' : 'holds' }, s.state === 'note' ? '–' : bad ? '✕' : '✓'),
        h('div', {},
          h('div', {}, s.reason.text),
          h('div', { class: bad ? 'err-text' : 'dim' }, `${s.what ? `${s.what}: ` : ''}${reasonFigures(s)}`),
          h('div', { class: 'dim' }, sourceLine(s.reason)),
          thread ? h('button', { type: 'button', class: 'link', onclick: () => app.openComment?.(thread) }, 'Open the comment') : null),
        edit ? h('button', { type: 'button', title: 'Remove this reason', 'aria-label': 'Remove this reason', onclick: () => app.apply(`Reason of ${el.name}`, [setReasonsOp(el, reasonsOf(el).filter((r) => r.id !== s.reason.id))]) }, '×') : null),
    );
  }
  if (edit && adding === el.uid) box.append(form(app, el, report.measurements.filter((m) => m.objects.some((o) => o.uid === el.uid || app.node(o.uid)?.parent === el.uid)), render));
  return box;
}

function form(app: App, el: DocNode, measured: ReturnType<typeof placementReport>['measurements'], render: () => void): HTMLElement {
  const doc = app.doc!;
  const text = h('input', { type: 'text', placeholder: 'e.g. The switching loop has to stay small', 'aria-label': 'Reason' });
  const ids = [...new Set(measured.map((m) => m.measure))];
  const check = h('select', { 'aria-label': 'Checked by' }, h('option', { value: '' }, 'Nothing: a note'), h('option', { value: 'distance' }, 'Distance to a part'), ...ids.map((id) => h('option', { value: id }, MEASURES[id].title)));
  const others = [...doc.nodes.values()].filter((n) => n.type === 'element' && n !== el).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const to = h('select', { 'aria-label': 'Other part' }, ...others.map((n) => h('option', { value: n.uid }, n.name)));
  const dir = h('select', { 'aria-label': 'Limit kind' }, h('option', { value: 'max' }, 'at most'), h('option', { value: 'min' }, 'at least'));
  const limit = h('input', { type: 'number', step: 'any', min: '0', 'aria-label': 'Limit' });
  const unit = h('span', {}, 'mm');
  const source = h('select', { 'aria-label': 'Source' }, ...Object.entries(REASON_SOURCES).map(([k, v]) => h('option', { value: k }, v)));
  source.value = 'owner';
  const ref = h('input', { type: 'text', placeholder: 'Document and page, or the requirement', 'aria-label': 'Where it says so' });
  const rule = h('select', { 'aria-label': 'Rule' }, ...PLACEMENT_RULES.map((r) => h('option', { value: r.id }, r.rule)));
  const threads = commentThreads(doc);
  const mine = (t: DocNode) => anchorsOf(t).some((a) => a.uid === el.uid || app.node(a.uid)?.parent === el.uid);
  const thread = h('select', { 'aria-label': 'Comment' }, h('option', { value: '' }, 'none'), ...[...threads].sort((a, b) => Number(mine(b)) - Number(mine(a))).map((t) => h('option', { value: t.uid }, `${threads.indexOf(t) + 1}. ${String((commentReplies(doc, t).length ? `${String(t.props.text ?? '')} …` : t.props.text) ?? '').slice(0, 60)}`)));
  const rowOf = (label: string, ...x: Node[]) => h('div', { class: 'why-row' }, h('span', { class: 'k' }, label), h('div', { class: 'unit-buttons' }, ...x));
  const toRow = rowOf('Part', to), limitRow = rowOf('Limit', dir, limit, unit), refRow = rowOf('Where', ref), ruleRow = rowOf('Rule', rule), threadRow = rowOf('Comment', thread);
  const fit = () => {
    toRow.hidden = check.value !== 'distance';
    limitRow.hidden = !check.value;
    refRow.hidden = !['datasheet', 'project'].includes(source.value);
    ruleRow.hidden = source.value !== 'rule';
    threadRow.hidden = !threads.length;
  };
  check.addEventListener('change', () => {
    const id = check.value as MeasureId;
    if (check.value && check.value !== 'distance') {
      unit.textContent = MEASURES[id].unit;
      dir.value = opOf({ id: '', text: '', source: 'owner', measure: id });
      const m = measured.find((x) => x.measure === id && x.verdict);
      if (m?.verdict) limit.value = String(m.verdict.limit);
    } else unit.textContent = 'mm';
    fit();
  });
  source.addEventListener('change', fit);
  const save = () => {
    const measure = (check.value || undefined) as PlaceReason['measure'];
    const lim = Number(limit.value);
    if (!text.value.trim()) return text.focus();
    if (measure && (!limit.value.trim() || !Number.isFinite(lim))) return limit.focus();
    if (source.value === 'comment' && !thread.value) return thread.focus();
    if (!refRow.hidden && !ref.value.trim()) return ref.focus();
    const r: PlaceReason = {
      id: newReasonId(), text: text.value.trim(), source: source.value as ReasonSource,
      ...(measure ? { measure, limit: lim, op: dir.value as 'max' | 'min' } : {}), ...(measure === 'distance' ? { to: to.value } : {}),
      ...(source.value === 'rule' ? { ref: rule.value } : !refRow.hidden ? { ref: ref.value.trim() } : {}),
      ...(thread.value ? { thread: thread.value } : {}), at: new Date().toISOString(),
    };
    adding = null;
    app.apply(`Reason of ${el.name}`, [setReasonsOp(el, [...reasonsOf(el), r])]);
  };
  fit();
  return h('form', { class: 'why-form', onsubmit: (e: Event) => (e.preventDefault(), save()) },
    rowOf('Reason', text), rowOf('Checked by', check), toRow, limitRow, rowOf('Source', source), refRow, ruleRow, threadRow,
    h('div', { class: 'unit-buttons' }, h('button', { type: 'submit' }, 'Save'), h('button', { type: 'button', onclick: () => ((adding = null), render()) }, 'Cancel')));
}
