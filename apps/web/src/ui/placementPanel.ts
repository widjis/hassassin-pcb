/**
 * Placement in figures (docs/10, E3 and E3a): the measures in the Board panel with the limit that applies to each,
 * the rulebook behind them with its sources (switch a rule off or change its limit for this project), and the
 * kind of a part in the inspector.
 */
import { COMPONENT_KINDS, MEASURES, partInfos, PLACEMENT_RULES, placementReport, placementSettings, placementSettingsOp, selectionCentre, setPartPropsOps, kindName, type DocNode, type Judged, type MeasureId } from '@hassassin/core';
import type { App } from '../app.ts';
import { h } from './dom.ts';

const n2 = (v: number) => String(Math.round(v * 100) / 100);
const limitText = (id: MeasureId, limit: number) => `${MEASURES[id].better === 'lower' ? '≤' : '≥'} ${n2(limit)} ${MEASURES[id].unit}`;

/** Bring what a measure was taken from into view. */
export function showMeasure(app: App, m: Judged): void {
  const uids = m.objects.map((o) => o.uid);
  const parts = [...new Set(uids.map((u) => (app.node(u)?.type === 'pad' ? (app.node(u)!.parent ?? u) : u)))];
  app.showOnBoard(uids, selectionCentre(app.doc!, app.engine!, app.copper, parts) ?? undefined);
}

// The panel is drawn again on every change; what is unfolded stays unfolded.
const open = { ok: false, none: false, rules: false };
const fold = (key: keyof typeof open, title: string, ...body: Node[]) => {
  const d = h('details', { class: 'pl-fold' }, h('summary', {}, title), ...body);
  d.open = open[key];
  d.addEventListener('toggle', () => (open[key] = d.open));
  return d;
};

export function placementSection(app: App): HTMLElement {
  const box = h('div', { class: 'placement' }, h('div', { class: 'section-title', style: 'margin-top:12px' }, h('span', { title: 'Distances, areas and lengths that say how good the placement is. A mark only where a rule, a datasheet or this project gives a limit.' }, 'Placement')));
  const r = placementReport(app.doc!, app.engine!, app.copper);
  const row = (m: Judged) =>
    h('button', { type: 'button', class: 'pl-row', title: `${MEASURES[m.measure].title}. ${MEASURES[m.measure].definition}${m.verdict ? `\n\nLimit ${limitText(m.measure, m.verdict.limit)}: ${m.verdict.source}` : ''}${m.overrides ? `\nGoes before: ${m.overrides.join('; ')}` : ''}${m.note ? `\n\n${m.note}` : ''}`, onclick: () => showMeasure(app, m) },
      h('span', { class: m.verdict ? (m.verdict.ok ? 'ok-text' : 'err-text') : 'dim', 'aria-label': m.verdict ? (m.verdict.ok ? 'within its limit' : 'over its limit') : 'no limit' }, m.verdict ? (m.verdict.ok ? '✓' : '✕') : '·'),
      h('span', { class: 'ellipsis' }, m.what),
      h('span', { class: m.verdict && !m.verdict.ok ? 'err-text' : 'dim' }, `${n2(m.value)} ${m.unit}`),
      m.verdict && !m.verdict.ok ? h('span', { class: 'dim' }, limitText(m.measure, m.verdict.limit)) : null);
  const group = (list: Judged[]) => {
    const out: Node[] = [];
    let last = '';
    for (const m of [...list].sort((a, b) => Object.keys(MEASURES).indexOf(a.measure) - Object.keys(MEASURES).indexOf(b.measure))) {
      if (m.measure !== last) out.push(h('div', { class: 'pl-head' }, MEASURES[(last = m.measure)].title));
      out.push(row(m));
    }
    return out;
  };
  const bad = r.measurements.filter((m) => m.verdict && !m.verdict.ok), ok = r.measurements.filter((m) => m.verdict?.ok), none = r.measurements.filter((m) => !m.verdict);
  if (!r.measurements.length) box.append(h('div', { class: 'dim', style: 'font-size:12px' }, 'Nothing to measure on this board yet.'));
  else box.append(h('div', { class: bad.length ? 'err-text' : 'ok-text', style: 'font-size:12px' }, bad.length ? `${bad.length} outside the limit` : ok.length ? 'All within their limits' : 'No limits apply'));
  box.append(...group(bad));
  if (ok.length) box.append(fold('ok', `Within the limit (${ok.length})`, ...group(ok)));
  if (none.length || r.notMeasured.length) box.append(fold('none', `Measured, no limit (${none.length})`, ...group(none), ...(r.notMeasured.length ? [h('div', { class: 'pl-head' }, 'Not measured'), ...r.notMeasured.map((t) => h('div', { class: 'dim pl-note' }, t))] : [])));
  box.append(ruleBook(app));
  return box;
}

function ruleBook(app: App): HTMLElement {
  const doc = app.doc!;
  const s = placementSettings(doc);
  const here = new Set(partInfos(doc).map((p) => p.kind));
  const rules = PLACEMENT_RULES.filter((r) => !r.kinds || r.kinds.some((k) => here.has(k)));
  const items = rules.map((r) => {
    const on = h('input', { type: 'checkbox', 'aria-label': `Use the rule: ${r.rule}` });
    on.checked = !s.off.includes(r.id);
    on.addEventListener('change', () => void app.apply(on.checked ? 'Use placement rule' : 'Switch placement rule off', [placementSettingsOp(doc, { off: on.checked ? s.off.filter((x) => x !== r.id) : [...s.off, r.id] })]));
    let limit: HTMLElement | null = null;
    if (r.measure) {
      const cur = s.limits[r.id] ?? r.limit;
      const input = h('input', { type: 'text', inputmode: 'decimal', value: cur === undefined ? '' : n2(cur), placeholder: 'none', 'aria-label': `Limit of ${MEASURES[r.measure].title}`, title: r.limit === undefined ? 'The source gives no number. Set one for this project, or leave it empty.' : `From the source: ${n2(r.limit)}. Empty goes back to it.` });
      input.addEventListener('change', () => {
        const t = input.value.trim().replace(',', '.');
        const { [r.id]: _old, ...rest } = s.limits;
        const v = Number(t);
        if (t && !(v >= 0)) return void (input.classList.add('bad'), app.say('A limit is a number, 0 or more.'));
        if (app.apply('Placement limit', [placementSettingsOp(doc, { limits: t && v !== r.limit ? { ...rest, [r.id]: v } : rest })])) input.blur();
      });
      limit = h('div', { class: 'pl-limit editable' }, h('span', {}, `${MEASURES[r.measure].title} ${MEASURES[r.measure].better === 'lower' ? '≤' : '≥'}`), input, h('span', {}, MEASURES[r.measure].unit), s.limits[r.id] !== undefined ? h('span', { class: 'dim' }, 'this project') : null);
    }
    return h('div', { class: `pl-rule${on.checked ? '' : ' off'}` }, h('label', {}, on, h('span', {}, r.rule)),
      h('div', { class: 'dim' }, `${r.kinds ? r.kinds.filter((k) => here.has(k)).map(kindName).join(', ') : 'every part'} · ${r.strict} · ${r.why}`),
      limit ?? h('div', { class: 'dim' }, 'Not measurable: look at it yourself.'),
      r.note ? h('div', { class: 'dim' }, r.note) : null,
      h('div', { class: 'dim' }, 'Source: ', ...r.sources.flatMap((x, i) => [i ? '; ' : '', h('a', { href: x.url, target: '_blank', rel: 'noopener' }, `${x.title}, ${x.at}`)])));
  });
  const own = s.own.map((o) => h('div', { class: 'pl-rule' },
    h('div', {}, `${o.part ? (app.node(o.part)?.name ?? 'a part that is gone') : o.kind ? kindName(o.kind) : 'every part'}: ${MEASURES[o.measure].title} ${limitText(o.measure, o.limit)}`),
    h('div', { class: 'dim' }, `${o.level === 'datasheet' ? 'Datasheet' : 'This project'}: ${o.source}`),
    h('button', { type: 'button', title: 'Take this limit away', onclick: () => app.apply('Remove placement limit', [placementSettingsOp(doc, { own: s.own.filter((x) => x !== o) })]) }, 'Remove')));
  return fold('rules', `Rules for the parts here (${rules.length + own.length})`, ...own, ...items);
}

/** What the part is, for the rules: found by the program, or set here. */
export function kindForm(app: App, n: DocNode): HTMLElement | null {
  const ref = String(n.props.ref ?? n.name);
  const info = partInfos(app.doc!).find((p) => p.ref === ref);
  if (!info) return null;
  const set = info.source === 'set';
  const sel = h('select', { 'aria-label': 'Kind', title: 'What the part is. The placement measures and rules follow it; set it when the program is wrong.' },
    h('option', { value: '' }, set ? 'Find it by itself' : `${kindName(info.kind)} (found)`),
    ...Object.entries(COMPONENT_KINDS).filter(([k]) => k !== 'unknown').map(([k, name]) => h('option', { value: k }, name)));
  sel.value = set ? info.kind : '';
  sel.addEventListener('change', () => (sel.blur(), app.apply(`Kind of ${ref}`, setPartPropsOps(app.doc!, ref, { PartKind: sel.value || null }))));
  return h('div', { class: 'part-form' }, h('span', { class: 'k' }, 'Kind'), sel);
}
