/**
 * Candidates from requirements (docs/06-agent-plugins.md, A5). Pure functions, no dependencies, so a
 * distributor plugin can use them: turn a block's needs into checks, read each part's values (from the
 * distributor's parameters, or its description where that is unambiguous), drop parts that fail a hard need,
 * and rank the rest by the user's priorities.
 *
 * A value that cannot be read is "unchecked", never assumed: the part stays in the list with that need
 * marked, so the agent checks it in the datasheet (A3, A8) before choosing.
 */

/** A distributor part in the common shape of A4 (the fields this module reads). */
export interface CandidatePart {
  source: string;
  mpn: string;
  manufacturer: string;
  description: string;
  parameters: Record<string, string>;
  package: string | null;
  category?: string | null;
  lifecycle: string | null;
  stock: number | null;
  moq?: number | null;
  priceBreaks: { qty: number; price: number; currency: string }[];
  datasheetUrl: string | null;
  productUrl: string | null;
  distributorPartNumber?: string | null;
  retrievedAt?: string;
}

export type NeedOp = 'at_least' | 'at_most' | 'equals' | 'includes' | 'covers';

/**
 * One need of the block. `param` is one of PARAMS (or its alias); `value` a number in the base unit
 * (V, A, °C, F, Hz, count), a string for `includes`, or [min, max] for `covers` (the part's range must cover
 * it, e.g. an operating temperature of [-20, 70]). `hard` (default true): a part that fails it is dropped.
 */
export interface Need {
  param: string;
  op: NeedOp;
  value: number | string | [number, number];
  hard?: boolean;
  /** For `equals` on numbers: allowed relative difference (default 0.02). */
  tolerance?: number;
}

export interface Priorities {
  price?: number;
  availability?: number;
  size?: number;
  reuse?: number;
}

export interface CandidateOptions {
  /** Parts needed in all (per board × boards); prices are taken at this quantity. */
  quantity: number;
  /** Drop parts with less stock than `quantity` (unknown stock stays, marked). */
  needStock?: boolean;
  priorities?: Priorities;
  preferManufacturers?: string[];
  /** Package families the project avoids (e.g. BGA, QFN). */
  avoidPackages?: string[];
  /** Smallest passive size allowed, imperial (e.g. "0402"): smaller chip sizes are dropped. */
  smallestPackage?: string;
  /** Part numbers and manufacturers already in the design (reuse counts in the ranking). */
  inDesign?: { mpns?: string[]; manufacturers?: string[] };
  limit?: number;
}

export interface NeedCheck {
  need: string;
  status: 'met' | 'failed' | 'unchecked';
  /** The value judged, as read (e.g. "6 V"), and where it was read. */
  value?: string;
  from?: string;
  hard: boolean;
}

export interface Candidate {
  rank: number;
  mpn: string;
  manufacturer: string;
  description: string;
  package: string | null;
  lifecycle: string | null;
  stock: number | null;
  unitPrice: number | null;
  currency: string | null;
  totalPrice: number | null;
  datasheetUrl: string | null;
  productUrl: string | null;
  distributorPartNumber: string | null;
  source: string;
  retrievedAt?: string;
  needs: NeedCheck[];
  /** Needs that could not be checked from the distributor's data: check them in the datasheet. */
  unchecked: string[];
  score: number;
  why: string[];
}

export interface CandidateResult {
  considered: number;
  candidates: Candidate[];
  rejected: { mpn: string; reasons: string[] }[];
  /** How many parts each reason dropped. */
  rejectedBy: Record<string, number>;
}

// ------------------------------------------------------------------ parameters

interface ParamDef {
  /** Base unit of numbers ('' for counts and text). */
  unit: string;
  /** Distributor parameter names that carry it. */
  attrs: RegExp;
  /** Read it from the description too (only for values a description states unambiguously). */
  fromDescription?: (d: string) => string | null;
  label: string;
}

const PACKAGE_RE = /\b(SOT-?23(?:-\d)?|SOT-?223|SOT-?89|SOT-?363|SOT-?353|SOT-?563|SC-?70(?:-\d)?|SOD-?\d{3}F?|DFN-?\d+|X?QFN-?\d+|WSON-?\d+|SON-?\d+|TSOT-?23(?:-\d)?|SOIC-?\d+|SO-?\d+|TSSOP-?\d+|MSOP-?\d+|VSSOP-?\d+|QFP-?\d+|LQFP-?\d+|TQFP-?\d+|BGA-?\d*|WLCSP-?\d*|DSBGA-?\d*|TO-?\d+(?:-\d)?|DPAK|D2PAK|LGA-?\d*|0201|0402|0603|0805|1206|1210|2512)\b/i;
const INTERFACES = /\b(I2C|I²C|SPI|UART|USB|CAN|1-Wire|SMBus|I2S|PWM|Analog)\b/gi;

export const PARAMS: Record<string, ParamDef> = {
  output_voltage: { unit: 'V', attrs: /^(output voltage|vout|output voltage \(?fixed\)?)$/i, label: 'output voltage' },
  input_voltage_max: { unit: 'V', attrs: /^(input voltage,? ?max|input voltage - max|vin max|maximum input voltage|input voltage max)$/i, label: 'maximum input voltage' },
  input_voltage_min: { unit: 'V', attrs: /^(input voltage,? ?min|input voltage - min|vin min|minimum input voltage)$/i, label: 'minimum input voltage' },
  output_current: {
    unit: 'A',
    attrs: /^(output current|iout|maximum output current|output current - max)$/i,
    label: 'output current',
    // "500mA" appears once in descriptions such as "LDO Voltage Regulators 3.3V 500mA"; two different
    // currents (quiescent and output) make it ambiguous: then it is not read.
    fromDescription: (d) => {
      const all = [...new Set([...d.matchAll(/(\d+(?:\.\d+)?)\s*(mA|A)\b/g)].map((m) => `${m[1]} ${m[2]}`))];
      return all.length === 1 ? all[0]! : null;
    },
  },
  supply_voltage_min: { unit: 'V', attrs: /^(supply voltage - min|supply voltage,? ?min|operating supply voltage min)$/i, label: 'minimum supply voltage' },
  supply_voltage_max: { unit: 'V', attrs: /^(supply voltage - max|supply voltage,? ?max|operating supply voltage max)$/i, label: 'maximum supply voltage' },
  working_voltage: { unit: 'V', attrs: /^(vrwm.*|reverse working voltage|working voltage|reverse standoff voltage)$/i, label: 'working voltage' },
  capacitance: { unit: 'F', attrs: /^(ct - capacitance|capacitance|cj.*|junction capacitance)$/i, label: 'capacitance' },
  channels: { unit: '', attrs: /^(number of channels|channels|number of lines)$/i, label: 'channels' },
  temperature_min: { unit: 'C', attrs: /^(minimum operating temperature|operating temperature min)$/i, label: 'lowest operating temperature' },
  temperature_max: { unit: 'C', attrs: /^(maximum operating temperature|operating temperature max)$/i, label: 'highest operating temperature' },
  humidity_accuracy: { unit: '%', attrs: /^(accuracy - humidity|humidity accuracy|relative humidity accuracy)$/i, label: 'humidity accuracy' },
  interface: {
    unit: '',
    attrs: /^(interface|interface type|output type)$/i,
    label: 'interface',
    fromDescription: (d) => {
      const all = [...new Set([...d.matchAll(INTERFACES)].map((m) => m[1]!.toUpperCase().replace('I²C', 'I2C')))];
      return all.length ? all.join(', ') : null;
    },
  },
  package: { unit: '', attrs: /^(package \/ case|package|case)$/i, label: 'package', fromDescription: (d) => d.match(PACKAGE_RE)?.[1] ?? null },
};

const ALIASES: Record<string, string> = { vout: 'output_voltage', vin_max: 'input_voltage_max', input_voltage: 'input_voltage_max', vin_min: 'input_voltage_min', iout: 'output_current', current: 'output_current', vrwm: 'working_voltage', temp_min: 'temperature_min', temp_max: 'temperature_max', operating_temperature: 'temperature', supply_voltage: 'supply_voltage' };

const SI: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, m: 1e-3, '': 1, k: 1e3, M: 1e6, G: 1e9 };

/** "3.3 V", "500mA", "- 40 C", "+125 °C", "1.2 pF", "6 V to 16 V" → numbers in the base unit. */
export function parseQuantities(text: string, unit: string): number[] {
  // "±2 %RH" and "+/- 2 %RH" are a tolerance of 2, not -2.
  const t = text.replace(/−/g, '-').replace(/±|\+\s*\/\s*-/g, '').replace(/(\d),(\d{3})\b/g, '$1$2');
  if (unit === '' || unit === '%') return [...t.matchAll(/([-+]?\s*\d+(?:\.\d+)?)/g)].map((m) => Number(m[1]!.replace(/\s/g, '')));
  const u = unit === 'C' ? '(?:°\\s*C|deg\\s*C|C)' : unit;
  const re = new RegExp(`([-+]?\\s*\\d+(?:\\.\\d+)?)\\s*([pnuµmkMG]?)\\s*${u}\\b`, 'g');
  return [...t.matchAll(re)].map((m) => Number(m[1]!.replace(/\s/g, '')) * (SI[m[2] ?? ''] ?? 1));
}

/** A part's value for a parameter, with where it was read; null when the data does not say. */
export function readValue(part: CandidatePart, param: string): { text: string; from: string } | null {
  const def = PARAMS[param];
  if (!def) return null;
  for (const [k, v] of Object.entries(part.parameters ?? {})) if (def.attrs.test(k.trim()) && v.trim()) return { text: v.trim(), from: `${part.source} parameter "${k}"` };
  if (param === 'package' && part.package) return { text: part.package, from: `${part.source} package` };
  const d = def.fromDescription?.(part.description ?? '');
  if (d) return { text: d, from: `${part.source} description` };
  return null;
}

const fmt = (n: number, unit: string) => {
  if (unit === '' || unit === 'C' || unit === '%') return `${n}${unit === 'C' ? ' °C' : unit}`;
  const a = Math.abs(n);
  const [k, p] = a >= 1 || a === 0 ? [1, ''] : a >= 1e-3 ? [1e3, 'm'] : a >= 1e-6 ? [1e6, 'µ'] : a >= 1e-9 ? [1e9, 'n'] : [1e12, 'p'];
  return `${+(n * k).toPrecision(4)} ${p}${unit}`;
};

/** A need in words: "output voltage = 3.3 V", "maximum input voltage ≥ 24 V". */
export function describeNeed(n: Need): string {
  const p = ALIASES[n.param] ?? n.param;
  const def = PARAMS[p];
  const label = def?.label ?? (p === 'temperature' ? 'operating temperature' : p === 'supply_voltage' ? 'supply voltage' : n.param);
  const unit = def?.unit ?? (p === 'temperature' ? 'C' : p === 'supply_voltage' ? 'V' : '');
  const v = (x: number | string) => (typeof x === 'number' ? fmt(x, unit) : x);
  if (n.op === 'covers' && Array.isArray(n.value)) return `${label} covers ${v(n.value[0])} … ${v(n.value[1])}`;
  const sym = { at_least: '≥', at_most: '≤', equals: '=', includes: 'includes', covers: 'covers' }[n.op];
  return `${label} ${sym} ${v(n.value as number | string)}`;
}

/** Check one need against a part. */
export function checkNeed(part: CandidatePart, n: Need): NeedCheck {
  const hard = n.hard !== false;
  const p = ALIASES[n.param] ?? n.param;
  const need = describeNeed(n);
  // Ranges given as two parameters (operating temperature, supply voltage).
  if ((p === 'temperature' || p === 'supply_voltage') && n.op === 'covers' && Array.isArray(n.value)) {
    const [lo, hi] = p === 'temperature' ? ['temperature_min', 'temperature_max'] : ['supply_voltage_min', 'supply_voltage_max'];
    const a = readValue(part, lo);
    const b = readValue(part, hi);
    const unit = PARAMS[lo]!.unit;
    const av = a ? parseQuantities(a.text, unit)[0] : undefined;
    const bv = b ? parseQuantities(b.text, unit)[0] : undefined;
    if (av === undefined || bv === undefined) return { need, status: 'unchecked', hard };
    const ok = av <= n.value[0] && bv >= n.value[1];
    return { need, status: ok ? 'met' : 'failed', value: `${fmt(av, unit)} … ${fmt(bv, unit)}`, from: a!.from === b!.from ? a!.from : `${a!.from}, ${b!.from}`, hard };
  }
  const def = PARAMS[p];
  if (!def) return { need, status: 'unchecked', hard };
  const got = readValue(part, p);
  if (!got) return { need, status: 'unchecked', hard };
  if (n.op === 'includes') {
    const want = String(n.value).toLowerCase().replace(/[\s²-]/g, (c) => (c === '²' ? '2' : ''));
    const have = got.text.toLowerCase().replace(/[\s²-]/g, (c) => (c === '²' ? '2' : ''));
    return { need, status: have.includes(want) ? 'met' : 'failed', value: got.text, from: got.from, hard };
  }
  if (p === 'package') {
    const want = String(n.value).toLowerCase().replace(/[\s-]/g, '');
    const ok = got.text.toLowerCase().replace(/[\s-]/g, '').includes(want);
    return { need, status: ok ? 'met' : 'failed', value: got.text, from: got.from, hard };
  }
  const nums = parseQuantities(got.text, def.unit);
  if (!nums.length || typeof n.value !== 'number') return { need, status: 'unchecked', value: got.text, from: got.from, hard };
  // A range "1.4 V to 6 V" in one parameter: at_least looks at its top, at_most at its bottom.
  const top = Math.max(...nums);
  const bottom = Math.min(...nums);
  let ok: boolean;
  if (n.op === 'at_least') ok = top >= n.value;
  else if (n.op === 'at_most') ok = bottom <= n.value;
  else {
    const tol = n.tolerance ?? 0.02;
    const target = n.value;
    // A part with several fixed outputs meets `equals` when one of them matches; an adjustable part when its
    // range spans it.
    ok = nums.some((x) => Math.abs(x - target) <= Math.abs(target) * tol + 1e-12) || (/adj/i.test(got.text) && bottom <= target && top >= target);
  }
  return { need, status: ok ? 'met' : 'failed', value: got.text, from: got.from, hard };
}

// ------------------------------------------------------------------ filter and rank

const BAD_LIFECYCLE = /obsolete|end of life|eol|not recommended|nrnd|discontinued|last time buy|ltb/i;
const IMPERIAL = ['01005', '0201', '0402', '0603', '0805', '1206', '1210', '1812', '2010', '2512'];

/** Unit price at a quantity (largest break not above it; below the first, the first) and the MOQ. */
export function priceAt(part: CandidatePart, qty: number): { unit: number; currency: string; total: number } | null {
  const b = [...(part.priceBreaks ?? [])].sort((x, y) => x.qty - y.qty);
  if (!b.length) return null;
  const buy = Math.max(qty, part.moq ?? 0, 1);
  let p = b[0]!;
  for (const x of b) if (x.qty <= buy) p = x;
  return { unit: p.price, currency: p.currency, total: Math.round(p.price * buy * 10000) / 10000 };
}

/** Filter parts by the hard needs and the project's limits, rank the rest. */
export function rankCandidates(parts: CandidatePart[], needs: Need[], o: CandidateOptions): CandidateResult {
  const qty = Math.max(1, Math.round(o.quantity || 1));
  const seen = new Set<string>();
  const unique = parts.filter((p) => {
    const k = `${p.mpn.toLowerCase()}|${p.manufacturer.toLowerCase()}`;
    if (!p.mpn || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const rejected: CandidateResult['rejected'] = [];
  const rejectedBy: Record<string, number> = {};
  const kept: { part: CandidatePart; checks: NeedCheck[]; price: ReturnType<typeof priceAt> }[] = [];
  const minSize = o.smallestPackage ? IMPERIAL.indexOf(o.smallestPackage.replace(/\D/g, '').padStart(4, '0')) : -1;
  for (const part of unique) {
    // Each reason with the key it is counted under (the need, or the limit it breaks).
    const reasons: [string, string][] = [];
    const checks = needs.map((n) => checkNeed(part, n));
    for (const c of checks) if (c.hard && c.status === 'failed') reasons.push([c.need, `${c.need}: ${c.value}`]);
    if (part.lifecycle && BAD_LIFECYCLE.test(part.lifecycle)) reasons.push(['lifecycle', `lifecycle: ${part.lifecycle}`]);
    if (o.needStock && part.stock !== null && part.stock < qty) reasons.push(['stock', `stock ${part.stock} < ${qty}`]);
    const pkg = readValue(part, 'package')?.text ?? '';
    for (const a of o.avoidPackages ?? []) if (a && pkg.toLowerCase().replace(/[\s-]/g, '').includes(a.toLowerCase().replace(/[\s-]/g, ''))) reasons.push(['avoided package', `package ${pkg} (the project avoids ${a})`]);
    const imp = pkg.match(/\b(01005|0201|0402|0603|0805|1206|1210|1812|2010|2512)\b/)?.[1];
    if (minSize >= 0 && imp && IMPERIAL.indexOf(imp) < minSize) reasons.push(['package too small', `package ${imp} (smaller than ${o.smallestPackage})`]);
    if (reasons.length) {
      rejected.push({ mpn: part.mpn, reasons: reasons.map((r) => r[1]) });
      for (const [key] of reasons) rejectedBy[key] = (rejectedBy[key] ?? 0) + 1;
      continue;
    }
    kept.push({ part, checks, price: priceAt(part, qty) });
  }
  // Ranking: each criterion scored 0…1 across the kept parts, weighted by the priorities.
  const w = { price: 1, availability: 1, size: 0.5, reuse: 0.5, ...o.priorities };
  const totals = kept.map((k) => k.price?.total).filter((x): x is number => x !== undefined);
  const minT = Math.min(...totals);
  const maxT = Math.max(...totals);
  const mpnsIn = new Set((o.inDesign?.mpns ?? []).map((x) => x.toLowerCase()));
  const mfrsIn = new Set((o.inDesign?.manufacturers ?? []).map((x) => x.toLowerCase()));
  const prefer = (o.preferManufacturers ?? []).map((x) => x.toLowerCase());
  const scored = kept.map(({ part, checks, price }) => {
    const why: string[] = [];
    let score = 0;
    if (price) {
      const s = maxT > minT ? (maxT - price.total) / (maxT - minT) : 1;
      score += w.price * s;
      if (s >= 0.999 && kept.length > 1) why.push(`lowest price at ${qty} pcs`);
    }
    const avail = part.stock === null ? 0.3 : Math.min(1, part.stock / (qty * 10));
    score += w.availability * avail;
    if (part.stock !== null && part.stock >= qty * 10) why.push(`stock ${part.stock}`);
    const pkg = readValue(part, 'package')?.text ?? '';
    const pins = Number(pkg.match(/-(\d+)\b/)?.[1] ?? NaN);
    const size = /bga|wlcsp|dsbga|csp/i.test(pkg) ? 1 : /sot-?23|sc-?70|sod|dfn|son|0201|0402|0603/i.test(pkg) ? 0.9 : Number.isFinite(pins) ? Math.max(0, 1 - pins / 100) : 0.5;
    score += w.size * size;
    if (mpnsIn.has(part.mpn.toLowerCase())) (score += w.reuse), why.push('already in the design');
    else if (mfrsIn.has(part.manufacturer.toLowerCase())) (score += w.reuse * 0.4), why.push(`${part.manufacturer} already in the design`);
    if (prefer.some((m) => part.manufacturer.toLowerCase().includes(m))) (score += 0.5), why.push(`preferred manufacturer ${part.manufacturer}`);
    const unchecked = checks.filter((c) => c.status === 'unchecked').map((c) => c.need);
    score -= 0.15 * unchecked.length;
    if (!part.datasheetUrl) score -= 0.2;
    const met = checks.filter((c) => c.status === 'met').length;
    if (needs.length) why.push(`${met} of ${needs.length} needs checked and met${unchecked.length ? `, ${unchecked.length} to check in the datasheet` : ''}`);
    return {
      rank: 0,
      mpn: part.mpn,
      manufacturer: part.manufacturer,
      description: part.description,
      package: pkg || null,
      lifecycle: part.lifecycle,
      stock: part.stock,
      unitPrice: price?.unit ?? null,
      currency: price?.currency ?? null,
      totalPrice: price?.total ?? null,
      datasheetUrl: part.datasheetUrl,
      productUrl: part.productUrl,
      distributorPartNumber: part.distributorPartNumber ?? null,
      source: part.source,
      ...(part.retrievedAt ? { retrievedAt: part.retrievedAt } : {}),
      needs: checks,
      unchecked,
      score: Math.round(score * 1000) / 1000,
      why,
    } satisfies Candidate;
  });
  scored.sort((a, b) => b.score - a.score || (a.totalPrice ?? Infinity) - (b.totalPrice ?? Infinity) || a.mpn.localeCompare(b.mpn));
  scored.forEach((c, i) => (c.rank = i + 1));
  return { considered: unique.length, candidates: scored.slice(0, Math.max(1, o.limit ?? 10)), rejected, rejectedBy };
}

/** Search words for a kind of block and its needs, when the agent gives none. */
export function keywordFor(block: string, needs: Need[]): string {
  const v = (p: string) => needs.find((n) => (ALIASES[n.param] ?? n.param) === p && typeof n.value === 'number')?.value as number | undefined;
  const pkg = needs.find((n) => (ALIASES[n.param] ?? n.param) === 'package' && typeof n.value === 'string')?.value as string | undefined;
  const iface = needs.find((n) => (ALIASES[n.param] ?? n.param) === 'interface')?.value as string | undefined;
  const b = block.toLowerCase();
  const words: string[] = [];
  if (/ldo|linear reg/.test(b)) words.push('LDO regulator');
  else if (/buck|step-?down/.test(b)) words.push('buck converter');
  else if (/boost|step-?up/.test(b)) words.push('boost converter');
  else if (/regulator/.test(b)) words.push('voltage regulator');
  else if (/esd|tvs|protection/.test(b)) words.push(/usb/.test(b) ? 'USB ESD protection' : 'ESD protection');
  else if (/humid/.test(b)) words.push('humidity sensor');
  else if (/temp.*sensor|sensor.*temp/.test(b)) words.push('temperature sensor');
  else words.push(block);
  const vo = v('output_voltage');
  if (vo !== undefined) words.push(`${+vo.toPrecision(3)}V`);
  const io = v('output_current');
  if (io !== undefined) words.push(io < 1 ? `${Math.round(io * 1000)}mA` : `${+io.toPrecision(3)}A`);
  if (iface) words.push(String(iface));
  if (pkg) words.push(pkg);
  return words.join(' ');
}
