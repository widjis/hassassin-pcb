/**
 * Deterministic checks of a part's datasheet form (docs/06-agent-plugins.md, A9). Nothing here trusts the
 * agent: the checks only compare the form with itself, with the package's name, with a second source when
 * there is one, and with a footprint built from it.
 *
 * - Pins: the count fits the package name and lead count (QFN-32 = 32 + an exposed pad), numbers are
 *   unique per table and complete (1…N), a pin listed in several tables has the same name in each, supply
 *   and ground pins are present, and pin types agree with their names.
 * - Footprint by two independent paths: pads from the lead dimensions (the margins of create_footprint)
 *   and the datasheet's recommended land pattern; pad size and row spacing must agree within a tolerance
 *   (0.05 mm by default), else the difference is reported.
 * - Second sources: a library footprint for the same package name (pad count and pitch), and the
 *   distributor's package and pin count when the part was chosen from one (A6).
 * - The footprint built from the form: every pin has a pad and every pad a pin, pads keep a gap, and the
 *   courtyard holds every pad.
 */
import { generateFootprint, padFromLeads, type FootprintSpec, type LeadType } from '@hassassin/core';
import type { Dim, PartData } from './partData.ts';
import { packageFits, pinKey } from './partPlacement.ts';

export interface PartCheck {
  id: string;
  label: string;
  /** pass, fail, or skipped when the form lacks what it needs (said why). */
  result: 'pass' | 'fail' | 'skipped';
  details: string[];
}

export interface CheckOptions {
  /** mm, for pad size and position between the two footprint paths (default 0.05). */
  tolerance?: number;
  /** A library footprint for the same package, when one exists. */
  libraryFootprint?: FootprintSpec | null;
  /** The distributor's package for this MPN (from the part choice), e.g. "SOT-23-5". */
  distributorPackage?: string | null;
  /** Smallest gap between pads of the footprint (default 0.1 mm). */
  minPadGap?: number;
  /** Check this footprint (e.g. one made with create_footprint) instead of the one built from the form. */
  footprint?: FootprintSpec | null;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** A dimension's largest value (the drawing's max, else nominal, else min), as create_footprint wants. */
const big = (d?: Dim) => (d ? (d.max ?? d.nom ?? d.min) : undefined);
const mid = (d?: Dim) => (d ? (d.nom ?? (d.min !== undefined && d.max !== undefined ? (d.min + d.max) / 2 : (d.max ?? d.min))) : undefined);

const isEpPin = (p: { number: string; name: string }) => /^(EP|PAD|TAB|\d+EP)$/i.test(p.number) || pinKey(p.name) === 'EP';

/**
 * The exposed pad's pin number(s): pins named or numbered as one (EP, PAD, DAP …), and the pin numbered one
 * past the package's lead count when the package has an exposed pad (QFN-32-1EP: pin 33, often named GND).
 */
export function exposedPadNumbers(f: Pick<PartData, 'pins' | 'package' | 'landPattern'>): Set<string> {
  const out = new Set(f.pins.filter(isEpPin).map((p) => p.number.toUpperCase()));
  const want = f.package?.name?.value ? pinsOfPackageName(f.package.name.value) : null;
  const leads = want?.ep ? want.pins : f.package?.leadCount?.value;
  if (leads !== undefined && (want?.ep || f.package?.epWidth || f.landPattern?.epWidth)) {
    const past = f.pins.filter((p) => /^\d+$/.test(p.number) && Number(p.number) > leads);
    if (past.length && past.every((p) => past[0]!.number === p.number)) out.add(past[0]!.number.toUpperCase());
  }
  return out;
}

/** Pin count from a package name: SOT-23-5 → 5, QFN-32 → 32, SOIC-8 → 8, DFN-6-1EP → 6 (+ EP), SOT-23 → 3. */
export function pinsOfPackageName(name: string): { pins: number; ep: boolean } | null {
  const n = (name.split(':').pop() ?? name).toUpperCase().split(/[_\s(]/)[0]!;
  const ep = /\d*EP$/.test(n) || /EXPOSED|THERMAL/.test(name.toUpperCase());
  const base = n.replace(/-\d*EP$/, '');
  // Families whose name has no pin count (their usual one).
  const fixed: [RegExp, number][] = [[/^SOT-?23$/, 3], [/^SOT-?223$/, 4], [/^SOT-?89$/, 3], [/^SOT-?(323|523|723|416)$/, 3], [/^SOT-?353$/, 5], [/^SOT-?(363|563|666|457)$/, 6], [/^SC-?70$/, 3], [/^SOD-?\d+F?$/, 2], [/^TO-?92$/, 3], [/^TO-?220$/, 3], [/^D2?PAK$/, 3]];
  for (const [re, pins] of fixed) if (re.test(base)) return { pins, ep };
  // Only package names carry a pin count (not module names such as ESP32-WROOM-32).
  if (!PACKAGE_PREFIX.test(base)) return null;
  const m = base.match(/^[A-Z]+[A-Z0-9-]*?-(\d{1,3})$/);
  return m ? { pins: Number(m[1]), ep } : null;
}

/** Lead and ball pitches of standard packages (mm). */
export const STANDARD_PITCHES = [0.3, 0.35, 0.4, 0.5, 0.635, 0.65, 0.8, 0.95, 1, 1.27, 1.5, 1.7, 1.9, 2, 2.28, 2.29, 2.3, 2.5, 2.54];

const PACKAGE_PREFIX = /^(H|P|V|W|X|U|T|S|L|M)?(SOIC|SOP|SSOP|TSSOP|MSOP|VSSOP|QSOP|SO|QFN|DFN|SON|LGA|BGA|DSBGA|WLP|WLCSP|CSP|QFP|SOT|SC|TO|DIP|PLCC|LFCSP|MLF|LLP|TDFN|UDFN|TQFN|UQFN|VQFN|WQFN)-/;

export const leadType = (pkg: string): LeadType => (/QFN|DFN|SON|LGA|LLP|WSON|VSON|XSON/i.test(pkg) ? 'nolead' : /SOJ|PLCC/i.test(pkg) ? 'jlead' : 'gullwing');
const fourSide = (pkg: string) => /QFN|QFP|LGA|PLCC/i.test(pkg);

const SUPPLY = /^(VCC|VDD|VIN|VI|IN|VBAT|VBATT|BAT|BATT|VS|\+VS|VSUP|VBUS|PVIN|AVDD|DVDD|AVCC|VDDIO|VIO|VDDA|VDDD|V\+|VPWR|VM|VCCA|VCCB|VREGIN|VSYS|\+?\d+V\d*|\+?\d+\.\d+V)\d*$/;
const GROUND = /^(GND|VSS|EP|PGND|AGND|DGND|VSSA|VEE|V-|GNDA|GNDD)\d*$/;
/** Supply pins that are also outputs or sense inputs on some parts (a charger's VBAT, a USB part's VBUS). */
const SUPPLY_OUT = /^(VBAT|VBATT|BAT|BATT|VBUS|VSYS)$/;

/** A name's aliases ("GND/CSPL" → GND, CSPL), each in comparable form; IN+ / IN- are inputs, not supplies. */
const aliases = (name: string) =>
  name
    .split('/')
    .map((a) => a.trim())
    .map((a) => (/^V[+-]$/i.test(a) ? a.toUpperCase() : /[+-]\}?$/.test(a) || /^V?IN[NP]$/i.test(a) ? 'SIGNED' : pinKey(a)))
    .filter(Boolean);
const isSupplyName = (name: string) => aliases(name).some((a) => SUPPLY.test(a));
const isGroundName = (name: string) => aliases(name).some((a) => GROUND.test(a));

/** Pin types that agree with a name; empty when the name says nothing. */
function typesFor(name: string): string[] {
  const k = aliases(name).length === 1 ? aliases(name)[0]! : '';
  if (!k) return [];
  if (k === 'EP') return ['power_in', 'passive', 'power_out', 'unspecified', 'no_connect'];
  if (GROUND.test(k)) return ['power_in', 'passive', 'power_out', 'unspecified'];
  if (k === 'NC' || k === 'DNC') return ['no_connect', 'unspecified', 'passive', 'free'];
  if (SUPPLY.test(k)) return SUPPLY_OUT.test(k) ? ['power_in', 'passive', 'power_out', 'input'] : ['power_in', 'passive'];
  if (/^(OUT|VOUT|VO|VREG|LDO\d*)$/.test(k)) return ['power_out', 'output', 'passive'];
  if (/^(EN|CE|SHDN|NSHDN|RESET|NRESET|RST|NRST|SCL|SCK|SCLK|CS|NCS|SS)$/.test(k)) return ['input', 'bidirectional', 'passive', 'open_collector'];
  return [];
}

/** Build the footprint a form describes, from its land pattern (preferred) or its leads; null when it cannot be built (e.g. SOT-23-5, odd pins on two rows). */
export function footprintOf(f: PartData, from: 'land' | 'leads'): FootprintSpec | null {
  try {
    return buildFootprint(f, from);
  } catch {
    return null;
  }
}

function buildFootprint(f: PartData, from: 'land' | 'leads'): FootprintSpec | null {
  const pkgName = f.package?.name?.value ?? '';
  // Only standard packages (two rows or four sides, centred): modules, connectors and odd shapes are made with create_footprint.
  if (!pinsOfPackageName(pkgName)) return null;
  const epNums = exposedPadNumbers(f);
  const pins = f.pins.filter((p) => !epNums.has(p.number.toUpperCase()));
  const count = new Set(pins.map((p) => p.number)).size || f.package?.leadCount?.value || 0;
  const pitch = f.landPattern?.pitch ?? mid(f.package?.pitch);
  if (!count || !pitch) return null;
  const four = fourSide(pkgName);
  const epW = from === 'land' ? (f.landPattern?.epWidth ?? mid(f.package?.epWidth)) : mid(f.package?.epWidth);
  const epH = from === 'land' ? (f.landPattern?.epLength ?? mid(f.package?.epLength)) : mid(f.package?.epLength);
  const epPin = f.pins.find((p) => epNums.has(p.number.toUpperCase()));
  const ep = epW && epH ? { w: epW, h: epH, ...(epPin ? { number: epPin.number } : {}) } : undefined;
  const body = mid(f.package?.bodyWidth) && mid(f.package?.bodyLength) ? { w: mid(f.package!.bodyWidth)!, h: mid(f.package!.bodyLength)! } : undefined;
  const common = { name: `${f.mpn}-${from}`, ...(body ? { body } : {}), ...(ep ? { ep } : {}) };
  if (from === 'land') {
    const lp = f.landPattern;
    if (!lp?.padLength || !lp.padWidth || !lp.rowSpacing) return null;
    const pad = { length: lp.padLength, width: lp.padWidth };
    return four ? generateFootprint({ ...common, family: 'four-side', pins: count, pitch, pad, spanX: lp.rowSpacing }) : generateFootprint({ ...common, family: 'two-row', pins: count, pitch, pad, rowSpacing: lp.rowSpacing });
  }
  const span = big(f.package?.leadSpan);
  const length = big(f.package?.leadLength);
  const width = big(f.package?.leadWidth);
  if (!span || !length || !width) return null;
  const leads = { span, length, width, type: leadType(pkgName) };
  return four ? generateFootprint({ ...common, family: 'four-side', pins: count, pitch, leads }) : generateFootprint({ ...common, family: 'two-row', pins: count, pitch, leads });
}

/** Run every check on a form. */
export function checkPartData(f: PartData, o: CheckOptions = {}): PartCheck[] {
  const tol = o.tolerance ?? 0.05;
  const out: PartCheck[] = [];
  const add = (id: string, label: string, fails: string[], skip?: string) => out.push({ id, label, result: skip ? 'skipped' : fails.length ? 'fail' : 'pass', details: skip ? [skip] : fails });
  const pkgName = f.package?.name?.value ?? '';
  // One entry per pin number (several tables may list it).
  const byNumber = new Map<string, { name: string; page: number; type?: string }[]>();
  for (const p of f.pins) byNumber.set(p.number.toUpperCase(), [...(byNumber.get(p.number.toUpperCase()) ?? []), p]);
  const pins = [...byNumber.entries()].map(([number, list]) => ({ number, name: list[0]!.name, ...(list[0]!.type ? { type: list[0]!.type } : {}) }));
  const epNums = exposedPadNumbers(f);
  const isEp = (p: { number: string }) => epNums.has(p.number.toUpperCase());
  const leads = pins.filter((p) => !isEp(p));
  const hasEp = pins.some(isEp);

  // Pin count against the package name and the lead count.
  {
    const fails: string[] = [];
    const want = pkgName ? pinsOfPackageName(pkgName) : null;
    if (want && leads.length !== want.pins) fails.push(`${leads.length} pins (without the exposed pad), but ${pkgName} has ${want.pins}`);
    if (want?.ep && !hasEp) fails.push(`${pkgName} has an exposed pad, but the pin table has no pin for it (give its number, e.g. ${want.pins + 1}, or EP)`);
    if (f.package?.leadCount && leads.length !== f.package.leadCount.value) fails.push(`${leads.length} pins, but the package drawing (p.${f.package.leadCount.page}) says ${f.package.leadCount.value} leads`);
    if (!want && !f.package?.leadCount) add('pin-count', 'Pin count fits the package', [], 'no package name with a pin count, and no lead count');
    else add('pin-count', 'Pin count fits the package', fails);
  }
  // Numbers unique within a table and complete.
  {
    const fails: string[] = [];
    const perPage = new Map<string, number>();
    for (const p of f.pins) {
      const k = `${p.page}|${p.number.toUpperCase()}`;
      perPage.set(k, (perPage.get(k) ?? 0) + 1);
    }
    for (const [k, n] of perPage) if (n > 1) fails.push(`pin ${k.split('|')[1]} is listed ${n} times in the table on p.${k.split('|')[0]}`);
    const nums = leads.map((p) => p.number).filter((n) => /^\d+$/.test(n)).map(Number);
    if (nums.length === leads.length && nums.length) {
      const max = Math.max(...nums);
      const missing = Array.from({ length: max }, (_, i) => i + 1).filter((i) => !nums.includes(i));
      if (missing.length) fails.push(`numbers ${missing.join(', ')} are missing (1…${max})`);
    }
    add('pin-numbers', 'Pin numbers unique and complete', fails);
  }
  // A pin in several tables has the same name everywhere.
  {
    const fails: string[] = [];
    let multi = 0;
    for (const [n, list] of byNumber) {
      if (new Set(list.map((x) => x.page)).size < 2) continue;
      multi++;
      const names = new Set(list.map((x) => pinKey(x.name)));
      if (names.size > 1) fails.push(`pin ${n}: ${list.map((x) => `${x.name} (p.${x.page})`).join(' vs ')}`);
    }
    add('pin-names-agree', 'Pin names agree between tables', fails, multi ? undefined : 'the pins come from one table only');
  }
  // Supply and ground present (parts with more than two pins).
  {
    const typed = pins.filter((p) => p.type);
    const powered = typed.some((p) => p.type === 'power_in' || p.type === 'power_out');
    // An active part drives something: outputs, bidirectional or tri-state pins.
    const active = typed.some((p) => /^(output|bidirectional|tri_state|open_collector|open_emitter|power_out)$/.test(p.type!));
    if (leads.length <= 2) add('supply-ground', 'Supply and ground pins present', [], 'two-terminal part');
    else if (typed.length === pins.length && !powered) add('supply-ground', 'Supply and ground pins present', [], 'no power pins (a discrete part or a connector)');
    else {
      const fails: string[] = [];
      if ((active || !typed.length) && !pins.some((p) => isSupplyName(p.name))) fails.push('no supply pin (VCC, VDD, VIN, IN …)');
      if (!pins.some((p) => isGroundName(p.name))) fails.push('no ground pin (GND, VSS, EP …)');
      add('supply-ground', 'Supply and ground pins present', fails);
    }
  }
  // Types agree with names.
  {
    const typed = pins.filter((p) => p.type);
    const fails = typed.filter((p) => typesFor(p.name).length && !typesFor(p.name).includes(p.type!)).map((p) => `pin ${p.number} ${p.name} is ${p.type}, expected ${typesFor(p.name).join(' or ')}`);
    add('pin-types', 'Pin types agree with their names', fails, typed.length ? undefined : 'no pin types given');
  }
  // Footprint: two independent paths.
  const fromLand = footprintOf(f, 'land');
  const fromLeads = footprintOf(f, 'leads');
  {
    const lp = f.landPattern;
    const span = big(f.package?.leadSpan);
    const length = big(f.package?.leadLength);
    const width = big(f.package?.leadWidth);
    const pitch = lp?.pitch ?? mid(f.package?.pitch);
    if (!lp?.padLength || !lp.padWidth || !lp.rowSpacing || !span || !length || !width || !pitch) add('footprint-two-paths', 'Footprint: leads and land pattern agree', [], !lp ? 'the datasheet gives no land pattern: only one path' : 'the leads or the land pattern are incomplete: only one path');
    else {
      const d = padFromLeads({ span, length, width, type: leadType(pkgName) }, pitch);
      const fails: string[] = [];
      const cmp = (what: string, a: number, b: number) => Math.abs(a - b) > tol + 1e-9 && fails.push(`${what}: ${r3(a)} mm from the leads, ${r3(b)} mm in the land pattern (p.${lp.page}), ${r3(Math.abs(a - b))} mm apart`);
      cmp('pad length', d.length, lp.padLength);
      cmp('pad width', d.width, lp.padWidth);
      cmp('row spacing (pad centres)', d.centre * 2, lp.rowSpacing);
      if (lp.pitch !== undefined && f.package?.pitch) cmp('pitch', mid(f.package.pitch)!, lp.pitch);
      add('footprint-two-paths', 'Footprint: leads and land pattern agree', fails);
    }
  }
  // The pitch is one that packages use (a misread drawing usually gives one they do not).
  {
    const pitch = f.landPattern?.pitch ?? mid(f.package?.pitch);
    if (!pitch) add('pitch-standard', 'The pitch is a standard one', [], 'no pitch given');
    else if (!pkgName || !pinsOfPackageName(pkgName)) add('pitch-standard', 'The pitch is a standard one', [], 'not a standard package name');
    else add('pitch-standard', 'The pitch is a standard one', STANDARD_PITCHES.some((x) => Math.abs(x - pitch) < 0.006) ? [] : [`${pitch} mm is not a pitch ${pkgName} packages use (${STANDARD_PITCHES.join(', ')}): check the drawing`]);
  }
  // Second source: a library footprint for the same package.
  {
    const lib = o.libraryFootprint;
    if (!lib) add('library-footprint', 'A library footprint of the same package agrees', [], 'no library footprint for this package');
    else {
      const fails: string[] = [];
      const libLeads = lib.pads.filter((p) => !/^(EP|0)$/i.test(p.number) && p.type !== 'npth');
      const numbered = new Set(libLeads.map((p) => p.number));
      const epNumbers = hasEp ? pins.filter(isEp).map((p) => p.number) : [];
      const leadCount = [...numbered].filter((n) => !epNumbers.includes(n)).length;
      if (leadCount !== leads.length) fails.push(`${lib.name} has ${leadCount} numbered pads, the form ${leads.length} pins`);
      const pitch = f.landPattern?.pitch ?? mid(f.package?.pitch);
      if (pitch) {
        const xs = libLeads.map((p) => p.at.y).sort((a, b) => a - b);
        const steps = xs.slice(1).map((y, i) => r3(y - xs[i]!)).filter((s) => s > 0.01);
        const libPitch = steps.length ? Math.min(...steps) : null;
        if (libPitch !== null && Math.abs(libPitch - pitch) > tol + 1e-9) fails.push(`${lib.name} has a ${libPitch} mm pitch, the form ${pitch} mm`);
      }
      add('library-footprint', 'A library footprint of the same package agrees', fails);
    }
  }
  // Second source: the distributor's package.
  {
    const dp = o.distributorPackage;
    if (!dp) add('distributor-package', 'The distributor\'s package agrees', [], 'no distributor package for this part');
    else {
      const fails: string[] = [];
      if (pkgName && !packageFits(pkgName, dp) && !packageFits(dp, pkgName)) fails.push(`the datasheet says ${pkgName}, the distributor ${dp}`);
      const dpPins = pinsOfPackageName(dp);
      if (dpPins && dpPins.pins !== leads.length) fails.push(`the distributor's ${dp} has ${dpPins.pins} pins, the form ${leads.length}`);
      add('distributor-package', 'The distributor\'s package agrees', fails);
    }
  }
  // The footprint built from the form: pins ↔ pads, pad gaps, courtyard.
  {
    const fp = o.footprint ?? fromLand ?? fromLeads;
    if (!fp) {
      for (const [id, label] of [['pin-pad', 'Every pin has a pad and every pad a pin'], ['pad-gap', 'Pads keep a gap'], ['courtyard', 'The courtyard holds every pad']] as const) add(id, label, [], 'no footprint can be built from the form here (it needs the pitch and the pads or leads, and two even rows or four sides): check the footprint you make with create_footprint');
    } else {
      const padNums = new Set(fp.pads.map((p) => p.number));
      const pinNums = new Set(pins.map((p) => p.number));
      const pp = [...[...pinNums].filter((n) => !padNums.has(n)).map((n) => `pin ${n} has no pad`), ...[...padNums].filter((n) => !pinNums.has(n)).map((n) => `pad ${n} has no pin`)];
      add('pin-pad', 'Every pin has a pad and every pad a pin', pp);
      const gap = o.minPadGap ?? 0.1;
      const gaps: string[] = [];
      const box = (p: FootprintSpec['pads'][number]) => {
        const rot = Math.abs((p.rot ?? 0) % 180) === 90;
        const w = rot ? p.size.y : p.size.x;
        const h = rot ? p.size.x : p.size.y;
        return { x0: p.at.x - w / 2, x1: p.at.x + w / 2, y0: p.at.y - h / 2, y1: p.at.y + h / 2 };
      };
      for (let i = 0; i < fp.pads.length; i++)
        for (let j = i + 1; j < fp.pads.length; j++) {
          const a = box(fp.pads[i]!);
          const b = box(fp.pads[j]!);
          const dx = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1));
          const dy = Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1));
          const g = Math.hypot(dx, dy);
          if (g < gap - 1e-9) gaps.push(`pads ${fp.pads[i]!.number} and ${fp.pads[j]!.number} are ${r3(g)} mm apart (at least ${gap})`);
        }
      add('pad-gap', 'Pads keep a gap', gaps.slice(0, 10));
      const crt = fp.graphics.filter((g) => 'layer' in g && g.layer === 'F.CrtYd');
      const pts: { x: number; y: number }[] = [];
      for (const g of crt) {
        for (const k of ['a', 'b', 'c'] as const) if (k in g) pts.push((g as unknown as Record<string, { x: number; y: number }>)[k]!);
        if ('pts' in g) pts.push(...g.pts);
        if (g.kind === 'circle') pts.push({ x: g.c.x - g.r, y: g.c.y - g.r }, { x: g.c.x + g.r, y: g.c.y + g.r });
      }
      if (!pts.length) add('courtyard', 'The courtyard holds every pad', ['no courtyard']);
      else {
        const cx0 = Math.min(...pts.map((p) => p.x)), cx1 = Math.max(...pts.map((p) => p.x)), cy0 = Math.min(...pts.map((p) => p.y)), cy1 = Math.max(...pts.map((p) => p.y));
        const outside = fp.pads.filter((p) => {
          const b = box(p);
          return b.x0 < cx0 - 1e-6 || b.x1 > cx1 + 1e-6 || b.y0 < cy0 - 1e-6 || b.y1 > cy1 + 1e-6;
        });
        add('courtyard', 'The courtyard holds every pad', outside.map((p) => `pad ${p.number} reaches outside the courtyard`));
      }
    }
  }
  return out;
}
