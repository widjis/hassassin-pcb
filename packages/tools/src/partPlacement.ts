/**
 * From a chosen part to a placed one (docs/06-agent-plugins.md, A7):
 *
 * - matching a chosen MPN to a library symbol (installed KiCad libraries, team library, project), exactly or
 *   by family (KiCad names a family with "x" for the varying characters, or by a prefix of the MPN);
 * - comparing a symbol's pins with the datasheet's pin table, so a symbol is only used when its pins agree;
 * - the datasheet's recommended external parts (input and output capacitors, pull-ups …), each with its
 *   value and the datasheet page it comes from, proposed on a card and placed when the user agrees.
 */

// ------------------------------------------------------------------ MPN ↔ library names

const norm = (s: string) => s.toUpperCase().replace(/[\s_/]+/g, '').replace(/-/g, '');

/**
 * How a library symbol's name matches a manufacturer part number: "exact" (the same, ignoring dashes and
 * case), "family" (a name with x for varying characters, e.g. TLV755xxPDBV for TLV75533PDBVR, or a name that
 * is a prefix of the MPN of at least 6 characters, e.g. AP2112K-3.3 for AP2112K-3.3TRG1), or null.
 */
export function mpnMatch(name: string, mpn: string): 'exact' | 'family' | null {
  const n = norm(name);
  const m = norm(mpn);
  if (!n || !m) return null;
  if (n === m) return 'exact';
  if (/X/.test(n) && n.length <= m.length) {
    let ok = true;
    for (let i = 0; i < n.length && ok; i++) ok = n[i] === 'X' ? /[0-9A-Z.]/.test(m[i]!) : n[i] === m[i];
    // Only counted when the fixed part is long enough to mean something.
    if (ok && n.replace(/X/g, '').length >= 5) return 'family';
  }
  if (n.length >= 6 && m.startsWith(n)) return 'family';
  return null;
}

/** Search words for a family: the MPN, then shorter heads of it (TLV75533PDBVR, TLV75533, TLV755 …). */
export function familyQueries(mpn: string): string[] {
  const m = mpn.trim();
  const out = new Set<string>([m]);
  const head = m.match(/^[A-Za-z]+\d+/)?.[0];
  for (let k = m.length - 1; k >= 4 && out.size < 6; k--) {
    const q = m.slice(0, k);
    if (/[A-Za-z]$/.test(q) && head && q.length > head.length) continue;
    out.add(q);
  }
  if (head) out.add(head);
  return [...out];
}

/** The package part of a footprint or package name: "Package_TO_SOT_SMD:SOT-23-5" → SOT235, "DFN-6-1EP_2x2mm" → DFN6. */
const pkgToken = (s: string) =>
  (s.split(':').pop() ?? s)
    .split(/[_\s]/)[0]!
    .replace(/-\d*EP$/i, '')
    .toUpperCase()
    .replace(/-/g, '');

/** Whether a footprint fits a package name (SOT-23-5 ↔ Package_TO_SOT_SMD:SOT-23-5, soic-8 ↔ SOIC-8_3.9x4.9mm). */
export function packageFits(footprint: string, pkg: string): boolean {
  const f = pkgToken(footprint);
  const p = pkgToken(pkg);
  if (!p || !f) return false;
  if (f === p) return true;
  // SOT-23 must not fit SOT-23-5: what follows may not continue the pin count.
  return f.startsWith(p) && !/\d/.test(f[p.length]!);
}

// ------------------------------------------------------------------ pins against the datasheet

const SYNONYMS: [RegExp, string][] = [
  [/^(EP|EPAD|PAD|DAP|THERMALPAD|EXPOSEDPAD|TAB|PWRPAD|POWERPAD)$/, 'EP'],
  [/^(VIN|IN)$/, 'IN'],
  [/^(VOUT|OUT)$/, 'OUT'],
  [/^(NC|N\.C\.|NOCONNECT)$/, 'NC'],
  [/^(GND|VSS|GROUND)$/, 'GND'],
];

/** A pin name in a comparable form: case, spaces, overbars and the usual synonyms (VIN = IN, EP = PAD …). */
export function pinKey(name: string): string {
  let n = name.toUpperCase().replace(/[{}~_\s/()-]/g, '').replace(/^OVERLINE/, '');
  for (const [re, k] of SYNONYMS) if (re.test(n)) n = k;
  return n;
}

export interface PinCompare {
  matched: number;
  /** Same number, different name. */
  differ: { number: string; library: string; datasheet: string }[];
  /** In the datasheet but not on the symbol. */
  missing: { number: string; name: string }[];
  /** On the symbol but not in the datasheet. */
  extra: { number: string; name: string }[];
}

/** Compare a symbol's pins (number → name) with a datasheet pin table. */
export function comparePins(library: { number: string; name: string }[], datasheet: { number: string; name: string }[]): PinCompare {
  const lib = new Map(library.map((p) => [p.number.trim().toUpperCase(), p.name]));
  const ds = new Map(datasheet.map((p) => [p.number.trim().toUpperCase(), p.name]));
  const out: PinCompare = { matched: 0, differ: [], missing: [], extra: [] };
  for (const [num, name] of ds) {
    const l = lib.get(num);
    if (l === undefined) out.missing.push({ number: num, name });
    else if (pinKey(l) === pinKey(name) || (pinKey(l) === '' && pinKey(name) === '')) out.matched++;
    else out.differ.push({ number: num, library: l, datasheet: name });
  }
  for (const [num, name] of lib) if (!ds.has(num)) out.extra.push({ number: num, name });
  return out;
}

// ------------------------------------------------------------------ recommended external parts

export interface RecommendedPart {
  /** What it is for, e.g. "input capacitor". */
  role: string;
  kind: 'capacitor' | 'resistor' | 'inductor' | 'diode' | 'led';
  value: string;
  /** The two ends: a pin of the part ("U1.IN" or "U1.1") or a net ("GND", "+3V3", "SDA"). */
  between: [string, string];
  /** Datasheet page the value comes from. */
  page: number;
  /** The datasheet's words, briefly (e.g. "1 µF or larger ceramic, X5R/X7R"). */
  note?: string;
  package?: string;
}

export interface Recommended {
  ref: string;
  datasheet: string;
  parts: RecommendedPart[];
  state: 'proposed' | 'accepted' | 'placed' | 'declined';
  /** Who agreed (or declined): a user's name; "in chat: …" when they said so in words. */
  by?: string;
  at: string;
  placed?: string[];
}

export const recommendedKey = (ref: string) => `recommended:${ref}`;

/** A power or ground net name, connected with a power symbol rather than a label. */
export const isPowerNet = (n: string) => /^(GND|AGND|DGND|PGND|GNDA|GNDD|VSS|VCC|VDD|VBUS|VBAT|VSYS|VIN|\+[0-9.V]+[0-9A-Z.]*|[0-9.]+V[0-9]*)$/i.test(n.trim());
