/**
 * The datasheet benchmark (docs/06-agent-plugins.md, A11): a part's known-good symbol and footprint (the
 * official KiCad libraries, read locally) against a datasheet form (A8) and what is built from it.
 *
 * Measured per part: whether the pin map is exact (numbers and names, and types when both give them), the
 * pad size and position error of the footprint built from the form, whether the checks (A9) flag the
 * form, and above all whether a part is **wrong but passes every check**.
 *
 * Two kinds of forms:
 * - **Recorded** forms, the agent's reading of the stored datasheets (`get_part_data`), when a datasheet
 *   folder is given. These measure the extraction; the package families are cleared on them (see the gate).
 * - **Synthetic** forms, written from the known-good part as a datasheet would state it (pin table, land
 *   pattern, lead dimensions that give the same pads), then the same form with one known mistake each
 *   (mutations). These need no datasheets and measure what the checks and the footprint builder catch.
 */
import { LEAD_MARGINS, type FootprintSpec, type FpPad, type PartDef } from '@hassassin/core';
import { checkPartData, footprintOf, leadType, type PartCheck } from './partChecks.ts';
import { checkAgainstText, type PartData, type PartDataPin } from './partData.ts';
import { comparePins, pinKey } from './partPlacement.ts';

const r3 = (n: number) => Math.round(n * 1000) / 1000;

// ------------------------------------------------------------------ package families

export type PackageFamily = 'two-terminal' | 'SOT' | 'SOIC/TSSOP' | 'QFN/DFN' | 'QFP' | 'LGA' | 'BGA' | 'connector' | 'module' | 'through-hole' | 'other';
export const PACKAGE_FAMILIES: PackageFamily[] = ['two-terminal', 'SOT', 'SOIC/TSSOP', 'QFN/DFN', 'QFP', 'LGA', 'BGA', 'connector', 'module', 'through-hole', 'other'];

/** The family of a package or footprint name ("Package_SO:SOIC-8_3.9x4.9mm_P1.27mm", "SOT-23-5", "QFN-32-1EP"). */
export function packageFamily(name: string): PackageFamily {
  const lib = name.includes(':') ? name.split(':')[0]! : '';
  const n = (name.split(':').pop() ?? name).toUpperCase();
  if (/^CONNECTOR/i.test(lib) || /^(USB|JST|PINHEADER|PINSOCKET|CONN)/.test(n)) return 'connector';
  if (/^(RF_MODULE|MODULE)$/i.test(lib) || /WROOM|MODULE|ARDUINO|ESP-\d/.test(n)) return 'module';
  if (/(^|_)(DS)?BGA|WLCSP|WLP-|CSP-\d/.test(n) && !/LFCSP/.test(n)) return 'BGA';
  if (/(^|_)LGA/.test(n)) return 'LGA';
  if (/QFP/.test(n)) return 'QFP';
  if (/QFN|DFN|SON-|SON_|PWSON|USON|LFCSP|MLF|TDFN/.test(n)) return 'QFN/DFN';
  if (/SOIC|^SO-\d|SSOP|TSSOP|MSOP|VSSOP|HTSSOP|SOP-\d/.test(n)) return 'SOIC/TSSOP';
  if (/^(SOT|SC-70|SC-88|TO-252|TO-263|TO-26|DPAK|D2PAK|SOT-563)/.test(n)) return 'SOT';
  if (/^(R|C|L|LED|D|CP|F)_\d{4}|^(D|LED)_(SMA|SMB|SMC|SOD)|^SOD-|^SMA|^SMB|^MELF/.test(n)) return 'two-terminal';
  if (/^(TO-92|TO-220|DIP|TO-3)/.test(n)) return 'through-hole';
  return 'other';
}

/** The package name a datasheet would use, from a KiCad footprint name: "QFN-32-1EP", "SOIC-8", "SOT-23-5", "0603". */
export function packageNameOf(footprint: string): string {
  const n = footprint.split(':').pop() ?? footprint;
  const tokens = n.split('_');
  const t = tokens.find((x) => /^[A-Za-z]+[A-Za-z0-9]*-\d+(-\d*EP)?$/.test(x) || /^(SOT-23|SOT-223|SOT-89|SMA|SMB|SMC)$/i.test(x));
  if (t) return t.toUpperCase();
  const size = tokens.find((x) => /^\d{4}$/.test(x));
  return size ?? tokens[0]!;
}

// ------------------------------------------------------------------ the known-good part

export interface TruthPin {
  number: string;
  name: string;
  type: string;
}
export interface TruthPad {
  number: string;
  at: { x: number; y: number };
  /** Size as placed (rotation applied). */
  w: number;
  h: number;
  smd: boolean;
}
export interface Truth {
  mpn: string;
  symbol: string;
  footprint: string;
  family: PackageFamily;
  pins: TruthPin[];
  pads: TruthPad[];
}

const placed = (p: FpPad): TruthPad => {
  const rot = Math.abs((p.rot ?? 0) % 180) === 90;
  return { number: p.number, at: { x: r3(p.at.x), y: r3(p.at.y) }, w: r3(rot ? p.size.y : p.size.x), h: r3(rot ? p.size.x : p.size.y), smd: p.type === 'smd' };
};

/** Pins (one per number) and copper pads (the largest one per number: an exposed pad drawn as several) of a library part. */
export function truthOf(mpn: string, part: PartDef, fp: FootprintSpec, footprintName: string): Truth {
  const pins = new Map<string, TruthPin>();
  for (const u of part.units) for (const p of u.pins) if (!pins.has(p.number)) pins.set(p.number, { number: p.number, name: p.name, type: p.type });
  const pads = new Map<string, TruthPad>();
  for (const p of fp.pads) {
    if (!p.number || p.type === 'npth' || !p.layers.some((l) => /Cu$/.test(l))) continue;
    const t = placed(p);
    const old = pads.get(p.number);
    if (!old || t.w * t.h > old.w * old.h) pads.set(p.number, t);
  }
  return { mpn, symbol: part.id, footprint: footprintName, family: packageFamily(footprintName), pins: [...pins.values()], pads: [...pads.values()] };
}

// ------------------------------------------------------------------ a synthetic datasheet form

const isEpName = (name: string) => pinKey(name) === 'EP';

/** The exposed pad: an SMD pad near the centre, clearly larger than every other pad. */
export function exposedPadOf(t: Truth): TruthPad | null {
  // Only packages that have one (a TO-263 tab is a lead, not an exposed pad).
  if (t.pads.length < 3 || !(/EP|ThermalVias|PowerPAD/i.test(t.footprint) || ['QFN/DFN', 'LGA'].includes(t.family))) return null;
  const big = [...t.pads].sort((a, b) => b.w * b.h - a.w * a.h)[0]!;
  const extent = Math.max(...t.pads.map((p) => Math.max(Math.abs(p.at.x), Math.abs(p.at.y))));
  return big.smd && Math.hypot(big.at.x, big.at.y) < 0.2 * extent && t.pads.filter((p) => p !== big).every((p) => p.w * p.h < big.w * big.h * 0.8) ? big : null;
}

/** The land pattern of a two-row or four-side footprint, as a datasheet would draw it; null for other shapes. */
export function landOf(t: Truth): { family: 'two-row' | 'four-side'; pitch: number; padLength: number; padWidth: number; rowSpacing: number; ep?: { number: string; w: number; h: number } } | null {
  if (!t.pads.length || t.pads.some((p) => !p.smd)) return null;
  const epPad = exposedPadOf(t);
  const leads = t.pads.filter((p) => p !== epPad);
  // Numbered leads only (a ball grid's A1, B2 … is not a two-row or four-side package).
  if (leads.length < 4 || leads.some((p) => !/^\d+$/.test(p.number))) return null;
  const xs = [...new Set(leads.map((p) => r3(Math.abs(p.at.x))))];
  const sideX = leads.filter((p) => Math.abs(Math.abs(p.at.x) - Math.max(...xs)) < 0.01);
  const rest = leads.filter((p) => !sideX.includes(p));
  const step = (vals: number[]) => {
    const s = [...new Set(vals.map(r3))].sort((a, b) => a - b);
    const d = s.slice(1).map((v, i) => r3(v - s[i]!)).filter((x) => x > 0.01);
    return d.length ? Math.min(...d) : 0;
  };
  const ep = epPad ? { number: epPad.number, w: epPad.w, h: epPad.h } : undefined;
  const same = (ps: TruthPad[], w: (p: TruthPad) => number) => ps.every((p) => Math.abs(w(p) - w(ps[0]!)) < 0.005);
  if (!rest.length) {
    // Two rows at ±x.
    const X = Math.max(...xs);
    const left = sideX.filter((p) => p.at.x < 0).length;
    if (left * 2 !== sideX.length || !same(sideX, (p) => p.w) || !same(sideX, (p) => p.h)) return null;
    const pitch = step(sideX.map((p) => p.at.y));
    if (!pitch) return null;
    return { family: 'two-row', pitch, padLength: sideX[0]!.w, padWidth: sideX[0]!.h, rowSpacing: r3(2 * X), ...(ep ? { ep } : {}) };
  }
  // Four sides: rows at ±x (pads along y) and ±y (pads along x).
  const Y = Math.max(...rest.map((p) => Math.abs(p.at.y)));
  if (rest.some((p) => Math.abs(Math.abs(p.at.y) - Y) > 0.01)) return null;
  if (!same(sideX, (p) => p.w) || !same(rest, (p) => p.h)) return null;
  const pitch = step(sideX.map((p) => p.at.y)) || step(rest.map((p) => p.at.x));
  if (!pitch) return null;
  return { family: 'four-side', pitch, padLength: sideX[0]!.w, padWidth: sideX[0]!.h, rowSpacing: r3(2 * Math.max(...xs)), ...(ep ? { ep } : {}) };
}

/** Body size from a KiCad footprint name ("…_3.9x4.9mm_…"). */
const bodyOf = (footprint: string) => {
  const m = /_(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)mm/.exec(footprint);
  return m ? { w: Number(m[1]), l: Number(m[2]) } : null;
};

/**
 * The form a correct reading of the datasheet would give: the pin table, the package, the land pattern, and
 * lead dimensions that give the same pads with create_footprint's margins (so both paths agree).
 */
export function syntheticForm(t: Truth): PartData {
  const pkg = packageNameOf(t.footprint);
  const pins: PartDataPin[] = t.pins.map((p) => ({ number: p.number, name: p.name, ...(p.type ? { type: p.type } : {}), page: 3 }));
  const land = landOf(t);
  const body = bodyOf(t.footprint);
  const epPad = exposedPadOf(t);
  const leadPins = t.pins.filter((p) => !isEpName(p.name) && p.number !== epPad?.number);
  const f: PartData = {
    mpn: t.mpn,
    datasheet: {},
    package: { name: { value: pkg, page: 1 }, leadCount: { value: leadPins.length, page: 20 } },
    pins,
    absMax: [],
    recommended: [],
    state: 'proposed',
    by: 'benchmark',
    at: '',
    check: { against: 'not available', values: 0, notOnPage: [] },
  };
  if (body) Object.assign(f.package!, { bodyWidth: { nom: body.w, page: 20 }, bodyLength: { nom: body.l, page: 20 } });
  if (land) {
    const lt = leadType(pkg);
    const m = LEAD_MARGINS[lt];
    const c = land.rowSpacing / 2;
    const outer = c + land.padLength / 2;
    const inner = c - land.padLength / 2;
    const span = r3(2 * (outer - m.toe));
    const length = r3(span / 2 - m.heel - inner);
    const width = r3(land.padWidth - 2 * m.side);
    Object.assign(f.package!, { pitch: { nom: land.pitch, page: 20 } });
    if (length > 0 && width > 0) Object.assign(f.package!, { leadSpan: { max: span, page: 20 }, leadLength: { max: length, page: 20 }, leadWidth: { max: width, page: 20 } });
    if (land.ep) Object.assign(f.package!, { epWidth: { nom: land.ep.w, page: 20 }, epLength: { nom: land.ep.h, page: 20 } });
    f.landPattern = { page: 21, padLength: land.padLength, padWidth: land.padWidth, rowSpacing: land.rowSpacing, pitch: land.pitch, ...(land.ep ? { epWidth: land.ep.w, epLength: land.ep.h } : {}) };
    // The exposed pad is a pin of the table, numbered as the footprint numbers it.
    if (land.ep && !pins.some((p) => p.number === land.ep!.number)) pins.push({ number: land.ep.number, name: 'EP', type: 'passive', page: 3 });
  }
  return f;
}

// ------------------------------------------------------------------ mutations: one known mistake each

export type MutationKind = 'swap-names' | 'drop-pin' | 'dup-number' | 'wrong-type' | 'pad-width' | 'row-spacing' | 'pitch' | 'span-no-land' | 'no-ep';
export const MUTATIONS: { kind: MutationKind; label: string }[] = [
  { kind: 'swap-names', label: 'two signal pin names swapped' },
  { kind: 'drop-pin', label: 'a pin left out' },
  { kind: 'dup-number', label: 'a pin number given twice' },
  { kind: 'wrong-type', label: 'a ground or supply pin typed as an output' },
  { kind: 'pad-width', label: 'land pattern pad width 0.2 mm off' },
  { kind: 'row-spacing', label: 'land pattern row spacing 0.2 mm off' },
  { kind: 'pitch', label: 'pitch misread by 0.1 mm (drawing and land pattern alike)' },
  { kind: 'span-no-land', label: 'lead span 0.3 mm off, no land pattern in the datasheet' },
  { kind: 'no-ep', label: 'the exposed pad left out' },
];

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const SIGNAL = (n: string) => !/^(GND|VSS|EP|NC|VCC|VDD|IN|OUT|VBUS|VIN|VOUT|PGND|AGND|DGND|AVDD|DVDD|VDDIO|VDDA|VBAT)\d*$/.test(pinKey(n));

/** The form with one mistake, or null when the mistake does not apply to this part. */
export function mutate(f: PartData, kind: MutationKind): PartData | null {
  const g = clone(f);
  const leads = g.pins.filter((p) => !isEpName(p.name));
  switch (kind) {
    case 'swap-names': {
      const sig = leads.filter((p) => SIGNAL(p.name) && pinKey(p.name));
      const a = sig[0];
      const b = sig.find((p) => pinKey(p.name) !== pinKey(a?.name ?? ''));
      if (!a || !b) return null;
      [a.name, b.name] = [b.name, a.name];
      if (a.type !== b.type) [a.type, b.type] = [b.type, a.type];
      return g;
    }
    case 'drop-pin': {
      if (leads.length < 2) return null;
      const last = leads[leads.length - 1]!;
      g.pins = g.pins.filter((p) => p !== last);
      return g;
    }
    case 'dup-number': {
      if (leads.length < 2) return null;
      leads[1]!.number = leads[0]!.number;
      return g;
    }
    case 'wrong-type': {
      const p = leads.find((x) => /^(GND|VSS|VCC|VDD|IN|VIN|VBUS)\d*$/.test(pinKey(x.name)) && x.type !== 'output');
      if (!p) return null;
      p.type = 'output';
      return g;
    }
    case 'pad-width':
      if (!g.landPattern?.padWidth) return null;
      g.landPattern.padWidth = r3(g.landPattern.padWidth + 0.2);
      return g;
    case 'row-spacing':
      if (!g.landPattern?.rowSpacing) return null;
      g.landPattern.rowSpacing = r3(g.landPattern.rowSpacing + 0.2);
      return g;
    case 'pitch': {
      const p = g.package?.pitch;
      if (!p?.nom || !g.landPattern?.pitch) return null;
      p.nom = r3(p.nom + 0.1);
      g.landPattern.pitch = r3(g.landPattern.pitch + 0.1);
      return g;
    }
    case 'span-no-land': {
      const s = g.package?.leadSpan;
      if (!s?.max || !g.landPattern) return null;
      delete g.landPattern;
      s.max = r3(s.max + 0.3);
      return g;
    }
    case 'no-ep': {
      const ep = g.pins.find((p) => isEpName(p.name));
      if (!ep) return null;
      g.pins = g.pins.filter((p) => p !== ep);
      if (g.package) (delete g.package.epWidth, delete g.package.epLength);
      if (g.landPattern) (delete g.landPattern.epWidth, delete g.landPattern.epLength);
      return g;
    }
  }
}

// ------------------------------------------------------------------ scoring one form

export interface PartScore {
  mpn: string;
  family: PackageFamily;
  variant: string;
  /** Numbers and names (and types where both have one) as the library part. */
  pinMapExact: boolean;
  pinDiffs: string[];
  /** Pin types that differ from the library's (fit mode: listed, not counted as wrong). */
  typeDiffs: string[];
  /** The footprint built from the form, against the library's pads; null when none could be built. */
  pads: { built: 'land' | 'leads' | null; maxPosError: number | null; maxSizeError: number | null; diffs: string[] };
  flagged: boolean;
  failedChecks: string[];
  /** The footprint rests on one path only (no land pattern, or no lead dimensions): never automatic. */
  onePath: boolean;
  wrong: boolean;
  /** A8: filled values not on the page they cite (recorded forms with page text only). */
  notOnPage?: number;
  values?: number;
}

export interface ScoreOptions {
  /** mm, pad position and size (default 0.05). */
  tolerance?: number;
  /** Page texts of the stored datasheet, for the A8 measure. */
  pages?: string[] | null;
  /**
   * `exact` (synthetic forms): names, types and pads as the library has them. `fit` (recorded forms): a
   * datasheet and the library may name a pin differently (Gate / G, PF0-OSC_IN / PF0, VOUT / VO), type it
   * by another convention, and draw the manufacturer's land pattern instead of the IPC one; wrong is then
   * a pin with another function or missing, or a pad off its lead (along the row by more than the
   * tolerance, across it by more than 0.3 mm, or 0.15 mm narrower or wider). Type differences are listed
   * apart.
   */
  mode?: 'exact' | 'fit';
}

const NAME_SYN: Record<string, string> = { GATE: 'G', SOURCE: 'S', DRAIN: 'D', BASE: 'B', EMITTER: 'E', COLLECTOR: 'C', ANODE: 'A', CATHODE: 'K', OUTPUT: 'OUT', VOUT: 'OUT', VO: 'OUT', INPUT: 'IN', VIN: 'IN', VI: 'IN', FEEDBACK: 'FB', GROUND: 'GND', VSS: 'GND', RESET: 'RST', EP: 'GND', PPAD: 'GND', THERMALPAD: 'GND', CENTER: 'GND', DAP: 'GND' };
const SUPPLY_NAME = /^(VDD|VCC|VDDIO|VIO|3V3|3\.3V|V\+|VS|VDDA|AVDD|DVDD|VBAT|VREGIN|VDD3P3)$/;

/** The names a pin goes by: each alias ("SCL/SPC", "PF0-OSC_IN", "/HOLD or /RESET (IO3)"), active-low marks dropped, synonyms applied. */
function nameKeys(name: string): Set<string> {
  const out = new Set<string>();
  for (const raw of [name, ...name.split(/[/,\s()]+|-(?=[A-Za-z])/)]) {
    const t = raw.trim();
    if (!t || /^or$/i.test(t)) continue;
    if (/^[+-]+$/.test(t)) continue;
    const base = t.replace(/_\d+$/, '');
    const variants = [base, ...(/^n[A-Z]/.test(base) ? [base.slice(1)] : []), ...(/[A-Z0-9][bn]$/.test(base) ? [base.slice(0, -1)] : [])];
    for (const v of variants) {
      const k = pinKey(v);
      if (!k) continue;
      const syn = NAME_SYN[k] ?? k;
      out.add(SUPPLY_NAME.test(syn) ? 'SUPPLY' : syn);
    }
  }
  return out;
}
/** Same function: a shared name, or a side without a name (a symbol may draw "−" or nothing). */
export function sameFunction(a: string, b: string): boolean {
  const ka = nameKeys(a);
  const kb = nameKeys(b);
  if (!ka.size || !kb.size) return true;
  return [...ka].some((k) => kb.has(k));
}

/** Compare a form with the known-good part, and run the checks on it. */
export function scoreForm(t: Truth, f: PartData, variant: string, o: ScoreOptions = {}): PartScore {
  const tol = o.tolerance ?? 0.05;
  const epNumbers = new Set(t.pins.filter((p) => isEpName(p.name)).map((p) => p.number));
  // Pins: numbers and names; the exposed pad may be a pin of the form only.
  const formPins = new Map<string, PartDataPin>();
  const dupes: string[] = [];
  for (const p of f.pins) {
    const k = p.number.toUpperCase();
    const old = formPins.get(k);
    if (old && old.page === p.page) dupes.push(`pin ${p.number} given twice`);
    if (!old) formPins.set(k, p);
  }
  const fit = o.mode === 'fit';
  // A recorded form may number the exposed pad "EP" where the library gives it the next number (33).
  const libEp = exposedPadOf(t)?.number ?? t.pins.find((p) => isEpName(p.name))?.number;
  if (fit && libEp && !formPins.has(libEp.toUpperCase())) {
    const ep = [...formPins.entries()].find(([k, p]) => /^(EP|PAD|EPAD|PPAD)$/.test(k) || isEpName(p.name) || /thermal|exposed/i.test(p.name));
    if (ep) (formPins.delete(ep[0]), formPins.set(libEp.toUpperCase(), { ...ep[1], number: libEp }));
  }
  const lib = t.pins.map((p) => ({ number: p.number, name: p.name }));
  const ds = [...formPins.values()].filter((p) => !(isEpName(p.name) && !t.pins.some((q) => q.number.toUpperCase() === p.number.toUpperCase()))).map((p) => ({ number: p.number, name: p.name }));
  const cmp = comparePins(lib, ds);
  const differ = fit ? cmp.differ.filter((d) => !sameFunction(d.library, d.datasheet)) : cmp.differ;
  const pinDiffs = [
    ...dupes,
    ...differ.map((d) => `pin ${d.number}: ${d.datasheet}, library ${d.library}`),
    ...cmp.missing.map((d) => `pin ${d.number} ${d.name} not on the library part`),
    ...cmp.extra.map((d) => `pin ${d.number} ${d.name} missing`),
  ];
  const typeDiffs: string[] = [];
  for (const p of t.pins) {
    const q = formPins.get(p.number.toUpperCase());
    if (q?.type && p.type && q.type !== p.type && !(epNumbers.has(p.number) || pinKey(p.name) === 'NC')) (fit ? typeDiffs : pinDiffs).push(`pin ${p.number} ${p.name}: ${q.type}, library ${p.type}`);
  }
  // Pads.
  const land = footprintOf(f, 'land');
  const fp = land ?? footprintOf(f, 'leads');
  const pads: PartScore['pads'] = { built: fp ? (land ? 'land' : 'leads') : null, maxPosError: null, maxSizeError: null, diffs: [] };
  if (fp) {
    const built = new Map<string, TruthPad>();
    for (const p of fp.pads) if (!built.has(p.number)) built.set(p.number, placed(p));
    let pos = 0;
    let size = 0;
    for (const want of t.pads) {
      const got = built.get(want.number);
      if (!got) {
        pads.diffs.push(`pad ${want.number} missing`);
        continue;
      }
      const d = Math.hypot(got.at.x - want.at.x, got.at.y - want.at.y);
      const s = Math.max(Math.abs(got.w - want.w), Math.abs(got.h - want.h));
      pos = Math.max(pos, d);
      size = Math.max(size, s);
      if (fit && want.w !== want.h) {
        // The lead runs along the pad's long side: across the row. Along the row the pad must sit on its lead.
        const acrossX = want.w > want.h;
        const along = Math.abs(acrossX ? got.at.y - want.at.y : got.at.x - want.at.x);
        const across = Math.abs(acrossX ? got.at.x - want.at.x : got.at.y - want.at.y);
        const narrow = Math.abs(acrossX ? got.h - want.h : got.w - want.w);
        if (along > tol + 1e-9) pads.diffs.push(`pad ${want.number} ${r3(along)} mm off its lead along the row`);
        if (across > 0.3 + 1e-9) pads.diffs.push(`pad ${want.number} ${r3(across)} mm off across the row`);
        if (narrow > 0.15 + 1e-9) pads.diffs.push(`pad ${want.number} ${got.w}×${got.h}, library ${want.w}×${want.h}`);
        continue;
      }
      if (d > tol + 1e-9) pads.diffs.push(`pad ${want.number} ${r3(d)} mm from its place`);
      if (s > tol + 1e-9) pads.diffs.push(`pad ${want.number} ${got.w}×${got.h}, library ${want.w}×${want.h}`);
    }
    for (const n of built.keys()) if (!t.pads.some((p) => p.number === n)) pads.diffs.push(`pad ${n} not on the library footprint`);
    pads.maxPosError = r3(pos);
    pads.maxSizeError = r3(size);
  }
  const checks: PartCheck[] = checkPartData(f, { tolerance: tol });
  const failed = checks.filter((c) => c.result === 'fail').map((c) => c.id);
  const pinMapExact = pinDiffs.length === 0;
  const out: PartScore = {
    mpn: t.mpn,
    family: t.family,
    variant,
    pinMapExact,
    pinDiffs,
    typeDiffs,
    pads,
    flagged: failed.length > 0,
    failedChecks: failed,
    onePath: checks.find((c) => c.id === 'footprint-two-paths')?.result !== 'pass',
    wrong: !pinMapExact || pads.diffs.length > 0,
  };
  if (o.pages) {
    const c = checkAgainstText(f, o.pages);
    out.values = c.values;
    out.notOnPage = c.notOnPage.length;
  }
  return out;
}

// ------------------------------------------------------------------ the run's tables

export interface FamilyRow {
  family: PackageFamily;
  parts: number;
  pinMapExact: number;
  footprintBuilt: number;
  maxPosError: number | null;
  maxSizeError: number | null;
  flagged: number;
  wrong: number;
  /** Wrong, and no check failed: the number that must be 0. */
  wrongPassed: number;
  /** Of those, the ones whose footprint rests on one path only (held for the user by the rule, not by a check). */
  wrongPassedOnePath: number;
}

export function familyTable(scores: PartScore[]): FamilyRow[] {
  const rows: FamilyRow[] = [];
  for (const family of PACKAGE_FAMILIES) {
    const s = scores.filter((x) => x.family === family);
    if (!s.length) continue;
    const pos = s.map((x) => x.pads.maxPosError).filter((x): x is number => x !== null);
    const size = s.map((x) => x.pads.maxSizeError).filter((x): x is number => x !== null);
    rows.push({
      family,
      parts: s.length,
      pinMapExact: s.filter((x) => x.pinMapExact).length,
      footprintBuilt: s.filter((x) => x.pads.built).length,
      maxPosError: pos.length ? Math.max(...pos) : null,
      maxSizeError: size.length ? Math.max(...size) : null,
      flagged: s.filter((x) => x.flagged).length,
      wrong: s.filter((x) => x.wrong).length,
      wrongPassed: s.filter((x) => x.wrong && !x.flagged).length,
      wrongPassedOnePath: s.filter((x) => x.wrong && !x.flagged && x.onePath).length,
    });
  }
  return rows;
}

export interface MutationRow {
  kind: MutationKind;
  label: string;
  /** Parts the mistake applied to and made wrong. */
  wrong: number;
  caught: number;
  escaped: number;
  /** Escaped, but the footprint rested on one path only. */
  escapedOnePath: number;
  escapedParts: string[];
}

export function mutationTable(scores: PartScore[]): MutationRow[] {
  return MUTATIONS.map(({ kind, label }) => {
    const s = scores.filter((x) => x.variant === kind && x.wrong);
    const esc = s.filter((x) => !x.flagged);
    return { kind, label, wrong: s.length, caught: s.length - esc.length, escaped: esc.length, escapedOnePath: esc.filter((x) => x.onePath).length, escapedParts: esc.map((x) => x.mpn) };
  });
}

/** A release is held when a family got worse than the baseline: more wrong-but-passed, fewer exact pin maps or built footprints, larger pad errors. */
export function compareWithBaseline(now: FamilyRow[], base: FamilyRow[], tolerance = 0.005): string[] {
  const worse: string[] = [];
  for (const b of base) {
    const n = now.find((x) => x.family === b.family);
    if (!n) {
      worse.push(`${b.family}: not measured in this run`);
      continue;
    }
    const rate = (a: number, of: number) => (of ? a / of : 0);
    if (n.wrongPassed > b.wrongPassed) worse.push(`${b.family}: ${n.wrongPassed} wrong but passed (was ${b.wrongPassed})`);
    if (rate(n.pinMapExact, n.parts) < rate(b.pinMapExact, b.parts) - 1e-9) worse.push(`${b.family}: pin map exact ${n.pinMapExact}/${n.parts} (was ${b.pinMapExact}/${b.parts})`);
    if (rate(n.footprintBuilt, n.parts) < rate(b.footprintBuilt, b.parts) - 1e-9) worse.push(`${b.family}: footprint built ${n.footprintBuilt}/${n.parts} (was ${b.footprintBuilt}/${b.parts})`);
    if ((n.maxPosError ?? 0) > (b.maxPosError ?? 0) + tolerance) worse.push(`${b.family}: pad position error ${n.maxPosError} mm (was ${b.maxPosError})`);
    if ((n.maxSizeError ?? 0) > (b.maxSizeError ?? 0) + tolerance) worse.push(`${b.family}: pad size error ${n.maxSizeError} mm (was ${b.maxSizeError})`);
  }
  return worse;
}

/** Families with at least `minParts` recorded forms and no wrong-but-passed part: the ones that may be switched on for automatic proposals. */
export function clearedFamilies(recorded: FamilyRow[], minParts = 5): PackageFamily[] {
  return recorded.filter((r) => r.parts >= minParts && r.wrongPassed === 0).map((r) => r.family);
}

// ------------------------------------------------------------------ the gate for automatic proposals

/**
 * Package families switched on for automatic proposals, one by one, after a recorded benchmark run gave
 * them no wrong-but-passed part (docs/06-agent-plugins.md, A11; `apps/cli/bench/datasheets.ts --forms`).
 * The synthetic run cannot switch a family on: it measures the checks, not the reading of datasheets.
 */
export const CLEARED_FAMILIES: readonly PackageFamily[] = [];

/**
 * Whether the agent may build a part from its datasheet form without asking the user for the values: the
 * family is cleared, every check passed, the footprint rests on both paths, and every value was found on
 * its page. Otherwise the reasons, and the agent asks the user to confirm the values first.
 */
export function automaticFor(f: Pick<PartData, 'package' | 'check' | 'checks'>, cleared: readonly PackageFamily[] = CLEARED_FAMILIES): { automatic: boolean; family: PackageFamily | null; reasons: string[] } {
  const name = f.package?.name?.value;
  const family = name ? packageFamily(name) : null;
  const reasons: string[] = [];
  if (!family) reasons.push('the form gives no package name');
  else if (!cleared.includes(family)) reasons.push(`the ${family} family is not cleared by the datasheet benchmark yet`);
  const failed = (f.checks ?? []).filter((c) => c.result === 'fail');
  if (failed.length) reasons.push(`${failed.length} check(s) failed`);
  if (f.checks && f.checks.find((c) => c.id === 'footprint-two-paths')?.result !== 'pass') reasons.push('the footprint rests on one path only (lead dimensions and land pattern not both given)');
  if (f.check.against !== 'datasheet text') reasons.push('the values were not checked against the datasheet text');
  else if (f.check.notOnPage.length) reasons.push(`${f.check.notOnPage.length} value(s) not on their page`);
  return { automatic: reasons.length === 0, family, reasons };
}

/** The synthetic run's mistakes: a release is held when more of a kind pass every check than in the baseline. */
export function compareMutations(now: Pick<MutationRow, 'kind' | 'escaped'>[], base: Pick<MutationRow, 'kind' | 'escaped'>[]): string[] {
  return base.flatMap((b) => {
    const n = now.find((x) => x.kind === b.kind);
    return n && n.escaped > b.escaped ? [`${b.kind}: ${n.escaped} wrong but passed (was ${b.escaped})`] : [];
  });
}
