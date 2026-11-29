/**
 * A part's data read from its datasheet (docs/06-agent-plugins.md, A8): a fixed form the agent fills —
 * pins, package dimensions, the recommended land pattern, absolute maximum and recommended operating
 * values — where every value carries the datasheet page it was read from. A value not found is left out,
 * never guessed.
 *
 * The form is checked against the text of the stored datasheet (the datasheets plugin keeps each page's
 * text): a value that does not appear on the page it cites is flagged. The form is kept in the project as a
 * proposal (`partData:<MPN>`) until the user approves it (A10).
 */

import { rejectedText, verificationOps, verifiedText, type Doc, type Op } from '@hassassin/core';

/** A dimension in mm as the datasheet gives it: any of min / nom / max. */
export interface Dim {
  min?: number;
  nom?: number;
  max?: number;
  page: number;
}

export interface PartDataPin {
  number: string;
  name: string;
  type?: string;
  unit?: string;
  page: number;
}

export interface Rating {
  param: string;
  min?: number;
  typ?: number;
  max?: number;
  unit: string;
  page: number;
  /** Conditions as written, e.g. "VIN = 5 V". */
  conditions?: string;
}

export interface PartData {
  mpn: string;
  manufacturer?: string;
  datasheet: { sha256?: string; url?: string };
  package?: {
    name?: { value: string; page: number };
    leadCount?: { value: number; page: number };
    pitch?: Dim;
    bodyWidth?: Dim;
    bodyLength?: Dim;
    bodyHeight?: Dim;
    leadSpan?: Dim;
    leadLength?: Dim;
    leadWidth?: Dim;
    epWidth?: Dim;
    epLength?: Dim;
  };
  pins: PartDataPin[];
  /** The recommended land pattern, when the datasheet gives one (mm). */
  landPattern?: { page: number; padLength?: number; padWidth?: number; rowSpacing?: number; pitch?: number; epWidth?: number; epLength?: number };
  absMax: Rating[];
  recommended: Rating[];
  state: 'proposed' | 'verified' | 'rejected';
  by: string;
  at: string;
  /** Against the datasheet's text: whether it could be checked, and the values not found on their page. */
  check: { against: 'datasheet text' | 'not available'; values: number; notOnPage: { field: string; value: string; page: number }[] };
  /** The deterministic checks (A9), when run. */
  checks?: { id: string; label: string; result: 'pass' | 'fail' | 'skipped'; details: string[] }[];
}

export const partDataKey = (mpn: string) => `partData:${mpn.trim().toUpperCase()}`;

// ------------------------------------------------------------------ reading the agent's input

const DIMS = ['pitch', 'bodyWidth', 'bodyLength', 'bodyHeight', 'leadSpan', 'leadLength', 'leadWidth', 'epWidth', 'epLength'] as const;
const SNAKE: Record<string, string> = { body_width: 'bodyWidth', body_length: 'bodyLength', body_height: 'bodyHeight', lead_span: 'leadSpan', lead_length: 'leadLength', lead_width: 'leadWidth', ep_width: 'epWidth', ep_length: 'epLength', lead_count: 'leadCount', pad_length: 'padLength', pad_width: 'padWidth', row_spacing: 'rowSpacing', abs_max: 'absMax' };
const camel = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [SNAKE[k] ?? k, v]));

export class PartDataError extends Error {}

const finite = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
function page(v: unknown, where: string, pages: number | null): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw new PartDataError(`${where}: give the datasheet page it was read from (a value without a page is left out).`);
  if (pages !== null && n > pages) throw new PartDataError(`${where}: page ${n}, but the datasheet has ${pages} pages.`);
  return n;
}

/** Check and tidy the form the agent gives (snake_case or camelCase), before it is checked against the text. */
export function readPartData(input: Record<string, unknown>, pages: number | null): Omit<PartData, 'state' | 'by' | 'at' | 'check'> {
  const mpn = typeof input.mpn === 'string' && input.mpn.trim() ? input.mpn.trim() : '';
  if (!mpn) throw new PartDataError('Give "mpn".');
  const ds = { ...(typeof input.datasheet_sha256 === 'string' && /^[0-9a-f]{64}$/i.test(input.datasheet_sha256) ? { sha256: input.datasheet_sha256.toLowerCase() } : {}), ...(typeof input.datasheet === 'string' && input.datasheet.trim() ? { url: input.datasheet.trim() } : {}) };
  if (!ds.sha256 && !ds.url) throw new PartDataError('Give the datasheet: datasheet_sha256 (the stored copy, so the values can be checked against its pages) or its address.');
  const pkgIn = input.package && typeof input.package === 'object' ? camel(input.package as Record<string, unknown>) : {};
  const pkg: NonNullable<PartData['package']> = {};
  if (pkgIn.name !== undefined) {
    const n = pkgIn.name as { value?: unknown; page?: unknown };
    if (typeof n?.value !== 'string' || !n.value.trim()) throw new PartDataError('package.name: {value, page}.');
    pkg.name = { value: n.value.trim(), page: page(n.page, 'package.name', pages) };
  }
  if (pkgIn.leadCount !== undefined) {
    const n = pkgIn.leadCount as { value?: unknown; page?: unknown };
    if (!Number.isInteger(n?.value) || (n.value as number) < 1) throw new PartDataError('package.lead_count: {value, page}.');
    pkg.leadCount = { value: n.value as number, page: page(n.page, 'package.lead_count', pages) };
  }
  for (const k of DIMS) {
    const d = pkgIn[k] as Record<string, unknown> | undefined;
    if (d === undefined) continue;
    const dim: Dim = { page: page(d?.page, `package.${k}`, pages), ...(finite(d.min) !== undefined ? { min: finite(d.min)! } : {}), ...(finite(d.nom) !== undefined ? { nom: finite(d.nom)! } : {}), ...(finite(d.max) !== undefined ? { max: finite(d.max)! } : {}) };
    if (dim.min === undefined && dim.nom === undefined && dim.max === undefined) throw new PartDataError(`package.${k}: give min, nom and/or max (mm).`);
    if (dim.min !== undefined && dim.max !== undefined && dim.min > dim.max) throw new PartDataError(`package.${k}: min is above max.`);
    pkg[k] = dim;
  }
  const pinsIn = Array.isArray(input.pins) ? (input.pins as Record<string, unknown>[]) : [];
  const pins = pinsIn.map((p, i) => {
    const number = String(p?.number ?? '').trim();
    const name = String(p?.name ?? '').trim();
    if (!number || !name) throw new PartDataError(`pins[${i}]: number and name.`);
    return { number, name, ...(typeof p.type === 'string' && p.type ? { type: p.type } : {}), ...(p.unit !== undefined && String(p.unit) ? { unit: String(p.unit) } : {}), page: page(p.page, `pins[${i}] (${number})`, pages) };
  });
  const lpIn = input.land_pattern ?? input.landPattern;
  let landPattern: PartData['landPattern'];
  if (lpIn && typeof lpIn === 'object') {
    const l = camel(lpIn as Record<string, unknown>);
    landPattern = { page: page(l.page, 'land_pattern', pages) };
    for (const k of ['padLength', 'padWidth', 'rowSpacing', 'pitch', 'epWidth', 'epLength'] as const) if (finite(l[k]) !== undefined) landPattern[k] = finite(l[k])!;
  }
  const ratings = (v: unknown, what: string): Rating[] =>
    (Array.isArray(v) ? (v as Record<string, unknown>[]) : []).map((r, i) => {
      const param = String(r?.param ?? '').trim();
      if (!param) throw new PartDataError(`${what}[${i}]: param.`);
      const out: Rating = { param, unit: String(r.unit ?? '').trim(), page: page(r.page, `${what}[${i}] (${param})`, pages), ...(typeof r.conditions === 'string' && r.conditions.trim() ? { conditions: r.conditions.trim().slice(0, 120) } : {}) };
      for (const k of ['min', 'typ', 'max'] as const) if (finite(r[k]) !== undefined) out[k] = finite(r[k])!;
      if (out.min === undefined && out.typ === undefined && out.max === undefined) throw new PartDataError(`${what}[${i}] (${param}): give min, typ and/or max.`);
      return out;
    });
  return {
    mpn,
    ...(typeof input.manufacturer === 'string' && input.manufacturer.trim() ? { manufacturer: input.manufacturer.trim() } : {}),
    datasheet: ds,
    ...(Object.keys(pkg).length ? { package: pkg } : {}),
    pins,
    ...(landPattern ? { landPattern } : {}),
    absMax: ratings(input.abs_max ?? input.absMax, 'abs_max'),
    recommended: ratings(input.recommended, 'recommended'),
  };
}

// ------------------------------------------------------------------ against the datasheet's text

/** Every number written on a page (−40, 1.6, .95, 3,3 …), as values. */
export function numbersOn(text: string): number[] {
  // Thousands first ("1,234"), then decimal commas ("3,3").
  const t = text.replace(/[−–]/g, '-').replace(/(\d),(\d{3})(?!\d)/g, '$1$2').replace(/(\d),(\d)/g, '$1.$2');
  return [...t.matchAll(/(?<![\w.])-?(?:\d+(?:\.\d+)?|\.\d+)/g)].map((m) => Number(m[0])).filter(Number.isFinite);
}

const onPage = (n: number, nums: number[]) => nums.some((x) => Math.abs(x - n) < 1e-9 || Math.abs(x - n) <= Math.abs(n) * 1e-6);
const words = (s: string) => s.toUpperCase().replace(/\s+/g, ' ');

/** The values of a form that are not on the page they cite (the form's own text, not the agent's word). */
export function checkAgainstText(f: Omit<PartData, 'state' | 'by' | 'at' | 'check'>, pages: string[]): { values: number; notOnPage: PartData['check']['notOnPage'] } {
  const cache = new Map<number, { nums: number[]; text: string }>();
  const pageOf = (p: number) => {
    let c = cache.get(p);
    if (!c) cache.set(p, (c = { nums: numbersOn(pages[p - 1] ?? ''), text: words(pages[p - 1] ?? '') }));
    return c;
  };
  const notOnPage: PartData['check']['notOnPage'] = [];
  let values = 0;
  const num = (field: string, v: number, p: number) => {
    values++;
    if (!onPage(v, pageOf(p).nums)) notOnPage.push({ field, value: String(v), page: p });
  };
  const txt = (field: string, v: string, p: number) => {
    values++;
    // A name such as "SOT-23-5" or "VIN": its words in order, spaces and dashes free.
    const want = words(v).replace(/[\s-]+/g, '');
    if (!want || !pageOf(p).text.replace(/[\s-]+/g, '').includes(want)) notOnPage.push({ field, value: v, page: p });
  };
  const pk = f.package;
  if (pk?.name) txt('package.name', pk.name.value, pk.name.page);
  if (pk?.leadCount) num('package.leadCount', pk.leadCount.value, pk.leadCount.page);
  for (const k of DIMS) {
    const d = pk?.[k];
    if (d) for (const m of ['min', 'nom', 'max'] as const) if (d[m] !== undefined) num(`package.${k}.${m}`, d[m]!, d.page);
  }
  for (const p of f.pins) {
    txt(`pin ${p.number} name`, p.name, p.page);
    // Numbered pins: the number on the page too (ball names such as A1 as text).
    if (/^\d+$/.test(p.number)) num(`pin ${p.number} number`, Number(p.number), p.page);
    else txt(`pin ${p.number} number`, p.number, p.page);
  }
  const lp = f.landPattern;
  if (lp) for (const k of ['padLength', 'padWidth', 'rowSpacing', 'pitch', 'epWidth', 'epLength'] as const) if (lp[k] !== undefined) num(`landPattern.${k}`, lp[k]!, lp.page);
  for (const [list, name] of [[f.absMax, 'absMax'], [f.recommended, 'recommended']] as const)
    for (const r of list) for (const m of ['min', 'typ', 'max'] as const) if (r[m] !== undefined) num(`${name} ${r.param}.${m}`, r[m]!, r.page);
  return { values, notOnPage };
}

// ------------------------------------------------------------------ review (A10)

/** The part's status text from its form, for a part that gets this MPN (null: not reviewed). */
export function verificationFor(doc: Doc, mpn: string): string | null {
  const rec = doc.meta[partDataKey(mpn)] as PartData | undefined;
  if (!rec) return null;
  if (rec.state === 'verified') return verifiedText(rec.by, new Date(rec.at));
  if (rec.state === 'rejected') return rejectedText(rec.by, new Date(rec.at));
  return 'proposed';
}

/**
 * The user's review of a part (one undo step): approve or reject its datasheet form (with the user's edits,
 * if any), or approve a library part as it is when there is no form. Every symbol and board component with
 * the MPN gets the status.
 */
export function reviewOps(doc: Doc, mpn: string, decision: 'approve' | 'reject', by: string, edited?: PartData, now = new Date()): Op[] {
  const rec = (edited ?? doc.meta[partDataKey(mpn)]) as PartData | undefined;
  const text = decision === 'approve' ? verifiedText(by, now) : rejectedText(by, now);
  const ops: Op[] = verificationOps(doc, mpn, text);
  if (rec) ops.push({ op: 'setMeta', key: partDataKey(mpn), value: { ...rec, state: decision === 'approve' ? 'verified' : 'rejected', by, at: now.toISOString() } satisfies PartData });
  return ops;
}
