/**
 * Review of a part (docs/06-agent-plugins.md, A10): the symbol and the footprint built from the datasheet
 * form next to the datasheet page each value comes from (every value opens its page), the checks of A9 with
 * their results, and Approve / Reject / Save edits. Approving marks every part with the MPN verified (by
 * whom, when); rejecting marks them rejected. A part without a form (a library part used as it is) shows its
 * placed symbol pins and footprint and can be approved or rejected as well.
 */
import { buildSymbolUnits, partStatusOf, type FootprintSpec, type PinRow } from '@hassassin/core';
import { checkAgainstText, checkPartData, footprintOf, partDataKey, reviewOps, type PartData } from '@hassassin/tools';
import type { App } from '../app.ts';
import { library } from '../library.ts';
import { clear, h } from './dom.ts';
import { drawFootprint, drawSymbol } from './parts.ts';

export interface ReviewSession {
  project: string;
  token: string;
  user: string;
}

const PIN_TYPES = ['input', 'output', 'bidirectional', 'tri_state', 'passive', 'power_in', 'power_out', 'open_collector', 'open_emitter', 'no_connect', 'unspecified'];

export function openPartReview(app: App, mpn: string, session: ReviewSession | null): void {
  const doc = app.doc;
  if (!doc) return;
  const key = partDataKey(mpn);
  const saved = doc.meta[key] as PartData | undefined;
  let draft: PartData | null = saved ? (JSON.parse(JSON.stringify(saved)) as PartData) : null;
  let dirty = false;
  const user = session?.user ?? 'You';
  const parts = [...doc.nodes.values()].filter((n) => n.type === 'symbol' && !n.props.power && String(n.props.MPN ?? '').toUpperCase() === mpn.toUpperCase());
  const refs = [...new Set(parts.map((n) => String(n.props.ref ?? n.name)))];
  const status = parts[0] ? partStatusOf(parts[0].props) : { status: 'unverified', text: 'not reviewed' };

  const dlg = h('dialog', { class: 'annotate-dialog part-review' }) as HTMLDialogElement;
  const pdf = h('iframe', { class: 'review-pdf', title: 'Datasheet page' }) as HTMLIFrameElement;
  const pdfNote = h('div', { class: 'dim review-pdf-note' });
  const values = h('div', { class: 'review-values' });
  const checksBox = h('div', { class: 'review-checks' });
  const symCanvas = h('canvas', { class: 'review-canvas' }) as HTMLCanvasElement;
  const fpCanvas = h('canvas', { class: 'review-canvas' }) as HTMLCanvasElement;
  const err = h('div', { class: 'err-text' });

  const sha = draft?.datasheet.sha256;
  const url = draft?.datasheet.url;
  /** Open a page of the datasheet: the stored copy in the pane, or the address in a new tab. */
  const openPage = (page: number) => {
    if (sha && session) {
      pdf.src = `/api/agent/${session.project}/datasheets/${sha}?token=${encodeURIComponent(session.token)}#page=${page}`;
      pdfNote.textContent = `Page ${page} of the stored datasheet`;
    } else if (url) {
      window.open(`${url}#page=${page}`, '_blank', 'noopener');
      pdfNote.textContent = `Page ${page} opened in a new tab (the project keeps no copy)`;
    }
  };
  const flagged = (field: string) => !!draft?.check.notOnPage.some((x) => x.field === field || x.field.startsWith(`${field}.`));
  const pageLink = (page: number, field: string) => h('button', { class: `link page-link${flagged(field) ? ' bad' : ''}`, title: flagged(field) ? 'Not found on this page of the datasheet' : 'Open this page', onclick: () => openPage(page) }, `p.${page}`);
  const edit = (value: string | number | undefined, set: (v: string) => void, type: 'text' | 'number' = 'number') => {
    const inp = h('input', { type, value: value === undefined ? '' : String(value), ...(type === 'number' ? { step: 'any' } : {}) }) as HTMLInputElement;
    inp.addEventListener('change', () => {
      set(inp.value.trim());
      dirty = true;
      drawAll();
    });
    return inp;
  };
  const num = (v: string) => (v === '' ? undefined : Number(v));

  const drawValues = () => {
    clear(values);
    if (!draft) {
      values.append(h('div', { class: 'dim' }, `No datasheet form for ${mpn}: the part is used as the library has it. Compare its pins and footprint with the datasheet, then approve or reject.`));
      return;
    }
    const d = draft;
    const row = (label: string, field: string, cells: HTMLElement[], page: number) => h('div', { class: `review-row${flagged(field) ? ' bad' : ''}` }, h('span', { class: 'review-label' }, label), ...cells, pageLink(page, field));
    if (d.package) {
      values.append(h('div', { class: 'step-label' }, 'Package'));
      const pk = d.package;
      if (pk.name) values.append(row('Name', 'package.name', [edit(pk.name.value, (v) => (pk.name!.value = v), 'text')], pk.name.page));
      if (pk.leadCount) values.append(row('Leads', 'package.leadCount', [edit(pk.leadCount.value, (v) => (pk.leadCount!.value = Number(v)))], pk.leadCount.page));
      for (const k of ['pitch', 'bodyWidth', 'bodyLength', 'bodyHeight', 'leadSpan', 'leadLength', 'leadWidth', 'epWidth', 'epLength'] as const) {
        const dim = pk[k];
        if (!dim) continue;
        values.append(row(k.replace(/([A-Z])/g, ' $1').toLowerCase(), `package.${k}`, (['min', 'nom', 'max'] as const).map((m) => h('label', { class: 'mini' }, m, edit(dim[m], (v) => (v === '' ? delete dim[m] : (dim[m] = Number(v)))))), dim.page));
      }
    }
    if (d.landPattern) {
      const lp = d.landPattern;
      values.append(h('div', { class: 'step-label' }, 'Land pattern'));
      for (const k of ['padLength', 'padWidth', 'rowSpacing', 'pitch', 'epWidth', 'epLength'] as const) if (lp[k] !== undefined) values.append(row(k.replace(/([A-Z])/g, ' $1').toLowerCase(), `landPattern.${k}`, [edit(lp[k], (v) => (lp[k] = num(v)))], lp.page));
    }
    if (d.pins.length) {
      values.append(h('div', { class: 'step-label' }, `Pins (${d.pins.length})`));
      for (const p of d.pins) {
        const type = h('select', {}, ...PIN_TYPES.map((t) => h('option', { value: t, ...(t === (p.type ?? 'unspecified') ? { selected: true } : {}) }, t))) as HTMLSelectElement;
        type.addEventListener('change', () => ((p.type = type.value), (dirty = true), drawAll()));
        values.append(row(p.number, `pin ${p.number}`, [edit(p.name, (v) => (p.name = v), 'text'), type], p.page));
      }
    }
    for (const [list, title] of [[d.absMax, 'Absolute maximum'], [d.recommended, 'Recommended operating']] as const) {
      if (!list.length) continue;
      values.append(h('div', { class: 'step-label' }, title));
      for (const r of list) values.append(row(`${r.param} (${r.unit})`, `${title === 'Absolute maximum' ? 'absMax' : 'recommended'} ${r.param}`, (['min', 'typ', 'max'] as const).map((m) => h('label', { class: 'mini' }, m, edit(r[m], (v) => (v === '' ? delete r[m] : (r[m] = Number(v)))))), r.page));
    }
  };

  const drawChecks = () => {
    clear(checksBox);
    if (!draft) return;
    const text = draft.check.against === 'datasheet text' ? (draft.check.notOnPage.length ? `${draft.check.notOnPage.length} of ${draft.check.values} values not on their page` : `all ${draft.check.values} values on their pages`) : 'not checked against the datasheet text';
    checksBox.append(h('div', { class: `review-check ${draft.check.notOnPage.length || draft.check.against !== 'datasheet text' ? 'fail' : 'pass'}` }, h('span', { class: 'mark' }, draft.check.notOnPage.length ? '✗' : '✓'), h('span', {}, `Values against the datasheet: ${text}`)));
    for (const c of draft.checks ?? []) checksBox.append(h('div', { class: `review-check ${c.result}` }, h('span', { class: 'mark' }, c.result === 'pass' ? '✓' : c.result === 'fail' ? '✗' : '–'), h('span', {}, c.label), c.details.length ? h('div', { class: 'dim review-detail' }, c.details.join('; ')) : null));
  };

  const drawPictures = async () => {
    let fp: FootprintSpec | null = null;
    if (draft) {
      const rows: PinRow[] = [...new Map(draft.pins.map((p) => [p.number, p])).values()].map((p) => ({ number: p.number, name: p.name, type: (p.type ?? 'unspecified') as PinRow['type'] }));
      try {
        const u = buildSymbolUnits(rows, { layout: 'auto' })[0];
        if (u) drawSymbol(symCanvas, u);
      } catch {
        /* an incomplete form */
      }
      fp = footprintOf(draft, 'land') ?? footprintOf(draft, 'leads');
    } else if (parts[0]) {
      const pid = String(parts[0].props.partId ?? '');
      const part = pid ? await library.getPart(doc, pid).catch(() => null) : null;
      if (part?.units[0]) drawSymbol(symCanvas, part.units[0]);
      else {
        // No library part behind it: the pins of the placed symbol.
        const rows: PinRow[] = parts[0].children
          .map((c) => doc.nodes.get(c))
          .filter((n) => n?.type === 'pin')
          .map((n) => ({ number: String(n!.props.number ?? n!.name), name: String(n!.props.pinName ?? ''), type: String(n!.props.pinType ?? 'unspecified') as PinRow['type'] }));
        const u = rows.length ? buildSymbolUnits(rows, { layout: 'auto' })[0] : null;
        if (u) drawSymbol(symCanvas, u);
      }
      const fpName = String(parts[0].props.Footprint ?? '');
      fp = fpName ? await library.getFootprint(doc, fpName) : null;
    }
    if (fp) drawFootprint(fpCanvas, fp);
    else fpCanvas.getContext('2d')?.clearRect(0, 0, fpCanvas.width, fpCanvas.height);
  };

  const drawAll = () => {
    if (dirty && draft) draft.checks = checkPartData(draft);
    drawValues();
    drawChecks();
    void drawPictures();
    saveBtn.disabled = !dirty;
  };

  /** Recheck an edited form against the datasheet text, as the agent's form was. */
  const recheck = async (d: PartData) => {
    if (d.datasheet.sha256 && session) {
      const r = await fetch(`/api/agent/${session.project}/datasheets/${d.datasheet.sha256}?text=1&token=${encodeURIComponent(session.token)}`).catch(() => null);
      const pages = r?.ok ? ((await r.json()) as { pages: string[] }).pages : null;
      if (pages) d.check = { against: 'datasheet text', ...checkAgainstText(d, pages) };
    }
    d.checks = checkPartData(d);
  };

  const saveBtn = h('button', { class: 'btn', disabled: true, title: 'Keep your corrections (the form stays proposed)' }, 'Save edits') as HTMLButtonElement;
  saveBtn.addEventListener('click', async () => {
    if (!draft || !app.doc) return;
    await recheck(draft);
    app.apply(`Datasheet data of ${mpn}: edited by ${user}`, [{ op: 'setMeta', key, value: { ...draft, state: 'proposed', by: user, at: new Date().toISOString() } }]);
    dirty = false;
    drawAll();
  });
  const decide = async (decision: 'approve' | 'reject') => {
    if (!app.doc) return;
    if (draft && dirty) await recheck(draft);
    app.apply(`${mpn}: ${decision === 'approve' ? 'verified' : 'rejected'} by ${user}`, reviewOps(app.doc, mpn, decision, user, draft ?? undefined));
    dlg.close();
  };
  const approve = h('button', { class: 'btn primary', onclick: () => void decide('approve') }, 'Approve');
  const reject = h('button', { class: 'btn', onclick: () => void decide('reject') }, 'Reject');

  dlg.append(
    h('div', { class: 'review-head' }, h('h3', {}, `Review ${mpn}`), h('span', { class: 'dim' }, `${refs.join(', ') || 'not placed'} · ${draft ? `form ${draft.state}` : 'library part'} · status: ${status.text}`), h('button', { class: 'link', onclick: () => dlg.close() }, 'Close')),
    h(
      'div',
      { class: 'review-body' },
      h('div', { class: 'review-left' }, h('div', { class: 'step-label' }, 'Symbol'), symCanvas, h('div', { class: 'step-label' }, 'Footprint'), fpCanvas, h('div', { class: 'step-label' }, 'Checks'), checksBox),
      h('div', { class: 'review-mid' }, values),
      h('div', { class: 'review-right' }, pdf, pdfNote),
    ),
    err,
    h('div', { class: 'q-actions' }, saveBtn, reject, approve),
  );
  document.body.append(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.showModal();
  drawAll();
  const first = draft?.pins[0]?.page ?? draft?.package?.name?.page ?? draft?.landPattern?.page;
  if (first) openPage(first);
  else {
    pdf.style.display = 'none';
    pdfNote.textContent = draft ? 'No page given' : `No datasheet form: open the datasheet${parts[0]?.props.Datasheet ? ` (${String(parts[0].props.Datasheet)})` : ''} from the part's inspector to compare.`;
  }
  void saved;
}
