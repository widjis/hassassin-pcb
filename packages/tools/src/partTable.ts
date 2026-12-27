/**
 * The table of parts (docs/09-kicad-basics.md, K10): every part of the project as a row, its properties as
 * columns, and changes to many cells at once that reach the schematic and the board in one undo step.
 */
import {
  isMarked,
  footprintSwapOps,
  fpKey,
  PART_MARKS,
  partTextOps,
  type Doc,
  type DocNode,
  type FootprintSpec,
  type Netlist,
  type Op,
} from '@hassassin/core';
import { verificationFor } from './partData.ts';

export interface PartColumn {
  key: string;
  title: string;
  /** Yes / no (the marks of K1). */
  mark?: boolean;
  /** Shown, not edited here. */
  readOnly?: boolean;
}

export interface PartRow {
  /** Stays the same while the table is open: the uid of the first symbol, or of the component. */
  id: string;
  ref: string;
  /** Every unit of the part in the schematic. */
  symbols: string[];
  /** Its components on the board (normally one). */
  elements: string[];
  /** Text of each property; marks are "yes" or "". */
  cells: Record<string, string>;
  /** What the board has where it differs from the schematic (Update PCB is pending). */
  board: Record<string, string>;
}

const FIXED: PartColumn[] = [
  { key: 'ref', title: 'Reference' },
  { key: 'Value', title: 'Value' },
  { key: 'Footprint', title: 'Footprint' },
  { key: 'MPN', title: 'MPN' },
  { key: 'Manufacturer', title: 'Manufacturer' },
  ...PART_MARKS.map((m) => ({ key: m.prop, title: m.label, mark: true })),
];
/** Properties the program keeps for itself, not the person. */
const INTERNAL = /^(ref|unit|bodyStyle|power|placeholder|partId|libId|locked|DatasheetSha256|on_board|Sheet ?(name|file)|ki_.*)$/i;
const READ_ONLY = new Set(['Verification']);

const cmp = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
export const compareCells = cmp;
const fpBase = (s: string) => s.split(':').pop() ?? s;

export function partTable(doc: Doc): { columns: PartColumn[]; rows: PartRow[] } {
  const symbols = new Map<string, DocNode[]>();
  const elements: DocNode[] = [];
  for (const n of doc.nodes.values()) {
    if (n.type === 'symbol' && !n.props.power) {
      const ref = String(n.props.ref ?? n.name);
      if (!ref.startsWith('#')) (symbols.get(ref) ?? symbols.set(ref, []).get(ref)!).push(n);
    } else if (n.type === 'element' && !n.name.startsWith('#')) elements.push(n);
  }
  const extra = new Set<string>();
  const row = (ref: string, syms: DocNode[], els: DocNode[]): PartRow => {
    const cells: PartRow['cells'] = { ref };
    const board: PartRow['board'] = {};
    const all = [...syms, ...els];
    for (const n of all)
      for (const [k, v] of Object.entries(n.props)) {
        if (INTERNAL.test(k) || PART_MARKS.some((m) => m.prop === k)) continue;
        if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue;
        const text = k === 'Footprint' && v === '(placeholder)' ? '' : String(v);
        if (!FIXED.some((c) => c.key === k)) extra.add(k);
        if (text && !cells[k]) cells[k] = text;
      }
    for (const m of PART_MARKS) cells[m.prop] = all.some((n) => isMarked(n.props[m.prop])) ? 'yes' : '';
    if (syms.length)
      for (const el of els)
        for (const k of ['Value', 'Footprint', 'MPN', 'Manufacturer']) {
          const there = String(el.props[k] ?? '');
          const here = cells[k] ?? '';
          if (there !== here && (k !== 'Footprint' || fpBase(there) !== fpBase(here))) board[k] = there;
        }
    return { id: (syms[0] ?? els[0])!.uid, ref, symbols: syms.map((n) => n.uid), elements: els.map((n) => n.uid), cells, board };
  };
  const rows: PartRow[] = [];
  const used = new Set<string>();
  for (const [ref, syms] of symbols) {
    const els = elements.filter((e) => e.name === ref);
    els.forEach((e) => used.add(e.uid));
    rows.push(row(ref, syms, els));
  }
  for (const el of elements) if (!used.has(el.uid)) rows.push(row(el.name, [], [el]));
  rows.sort((a, b) => cmp(a.ref, b.ref));
  return { columns: [...FIXED, ...[...extra].sort(cmp).map((k) => ({ key: k, title: k, ...(READ_ONLY.has(k) ? { readOnly: true } : {}) }))], rows };
}

export interface PartEdit {
  row: PartRow;
  key: string;
  value: string;
}

export interface PartEditOptions {
  /** Footprints by name, already looked up; needed when a footprint is changed. */
  resolveFootprint?: (name: string) => FootprintSpec | null;
  /** Nets of the schematic, for pads the old footprint did not have. */
  netlist?: Netlist | null;
  copper?: string[];
}

/** Names of the footprints an edit asks for, to look them up before `partEditOps`. */
export const footprintsIn = (edits: PartEdit[]): string[] => [...new Set(edits.filter((e) => e.key === 'Footprint' && e.value.trim()).map((e) => e.value.trim()))];

const YES = /^(yes|y|true|1|x|✓)$/i;
const NO = /^(no|n|false|0|)$/i;

/** All edits as one list of ops. Throws a readable error when one of them cannot be made; then nothing is. */
export function partEditOps(doc: Doc, edits: PartEdit[], opts: PartEditOptions = {}): { ops: Op[]; parts: string[]; changed: number } {
  const byRow = new Map<string, { row: PartRow; set: Map<string, string> }>();
  for (const e of edits) {
    const g = byRow.get(e.row.id) ?? { row: e.row, set: new Map<string, string>() };
    let v = e.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    if (READ_ONLY.has(e.key)) throw new Error(`${e.key} is not edited here: it comes from the review of the part.`);
    if (INTERNAL.test(e.key) && e.key !== 'ref') throw new Error(`"${e.key}" is kept by the program and cannot be a property.`);
    if (!e.key.trim()) throw new Error('A property needs a name.');
    if (PART_MARKS.some((m) => m.prop === e.key)) {
      if (!YES.test(v) && !NO.test(v)) throw new Error(`${e.row.ref}: "${v}" is not yes or no.`);
      v = YES.test(v) ? 'yes' : '';
    }
    if ((e.row.cells[e.key] ?? '') !== v) g.set.set(e.key, v);
    else g.set.delete(e.key);
    if (g.set.size) byRow.set(e.row.id, g);
    else byRow.delete(e.row.id);
  }
  // References: looked at together, so that two parts can swap theirs.
  const renames = [...byRow.values()].filter((g) => g.set.has('ref'));
  if (renames.length) {
    const from = new Set(renames.map((g) => g.row.ref));
    const taken = new Set<string>();
    for (const n of doc.nodes.values()) {
      const r = n.type === 'symbol' ? String(n.props.ref ?? n.name) : n.type === 'element' ? n.name : null;
      if (r && !from.has(r)) taken.add(r);
    }
    for (const g of renames) {
      const to = g.set.get('ref')!;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(to)) throw new Error(`"${to}" is not a valid reference (letters, then letters / digits, e.g. R12).`);
      if (taken.has(to)) throw new Error(`${to} is already used by another part.`);
      taken.add(to);
    }
  }
  const ops: Op[] = [];
  const kept = new Set<string>();
  let changed = 0;
  for (const { row, set } of byRow.values()) {
    changed += set.size;
    const syms = row.symbols.map((u) => doc.nodes.get(u)).filter((n): n is DocNode => !!n);
    const els = row.elements.map((u) => doc.nodes.get(u)).filter((n): n is DocNode => !!n);
    const ref = set.get('ref') ?? row.ref;
    const props: Record<string, string | true | null> = {};
    for (const [k, v] of set) if (k !== 'ref' && k !== 'Footprint') props[k] = PART_MARKS.some((m) => m.prop === k) ? v === 'yes' || null : v || null;
    // A new MPN brings its own review status (A10), or none.
    if (set.has('MPN')) props.Verification = set.get('MPN') ? verificationFor(doc, set.get('MPN')!) : null;
    const fpName = set.get('Footprint');
    let fp: FootprintSpec | null = null;
    if (fpName) {
      fp = opts.resolveFootprint?.(fpName) ?? null;
      if (!fp) throw new Error(`${row.ref}: footprint "${fpName}" was not found. Try a generic name like chip-0603 or a name from the library.`);
      if (fp.source !== 'generic' && !doc.meta[fpKey(fpName)] && !kept.has(fpName)) {
        kept.add(fpName);
        ops.push({ op: 'setMeta', key: fpKey(fpName), value: { ...fp, name: fpName } });
      }
    } else if (fpName === '' && !syms.length) throw new Error(`${row.ref} is only on the board: it cannot be without a footprint.`);
    for (const n of [...syms, ...els]) {
      const symbol = n.type === 'symbol';
      for (const [k, v] of Object.entries(props)) if ((n.props[k] ?? null) !== v) ops.push({ op: 'setProp', uid: n.uid, key: k, value: v });
      if (symbol && fpName !== undefined) ops.push({ op: 'setProp', uid: n.uid, key: 'Footprint', value: fpName || null });
      if (ref !== row.ref) {
        if (symbol || n.props.ref !== undefined) ops.push({ op: 'setProp', uid: n.uid, key: 'ref', value: ref });
        if (!symbol || n.name === row.ref) ops.push({ op: 'setName', uid: n.uid, name: ref });
      }
    }
    for (const el of els) {
      const value = props.Value === undefined ? String(el.props.Value ?? '') : String(props.Value ?? '');
      if (fp && (el.props.placeholder || el.props.Footprint !== fpName)) {
        const after = { ...el.props };
        for (const [k, v] of Object.entries(props)) if (v === null) delete after[k];
        else after[k] = v;
        ops.push(...footprintSwapOps(doc, { ...el, name: ref, props: after }, { ...fp, name: fpName! }, { ref, value, copper: opts.copper, netOf: (pin) => opts.netlist?.byPin.get(`${row.ref}.${pin}`) ?? null }));
      } else {
        if (ref !== row.ref) ops.push(...partTextOps(doc, el, row.ref, ref));
        if (props.Value !== undefined) ops.push(...partTextOps(doc, el, String(el.props.Value ?? ''), value));
      }
    }
  }
  return { ops, parts: [...byRow.values()].map((g) => g.row.ref), changed };
}

// ------------------------------------------------------------------ spreadsheets

/** Rows of cells from text: tabs between cells as spreadsheets copy them, or a given separator. */
export function readCells(text: string, sep = '\t'): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  let start = true;
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && start) (quoted = true), (start = false);
    else if (c === sep || c === '\n') {
      rows.at(-1)!.push(cell);
      cell = '';
      start = true;
      if (c === '\n') rows.push([]);
    } else (cell += c), (start = false);
  }
  if (cell || rows.at(-1)!.length) rows.at(-1)!.push(cell);
  return rows.filter((r, i) => r.length || i < rows.length - 1).map((r) => r.map((x) => x.trim()));
}

/** A .csv or .tsv file: the separator is the one its first line has most of. */
export function readCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = ['\t', ';', ','].map((s) => [s, first.split(s).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  return readCells(text, sep).filter((r) => r.some(Boolean));
}

const cellOut = (v: string, sep: string) => (v.includes('"') || v.includes('\n') || v.includes(sep) ? `"${v.replaceAll('"', '""')}"` : v);

/** The table as text: commas for a file, tabs for the clipboard. */
export function writeCells(columns: PartColumn[], rows: { cells: Record<string, string> }[], opts: { sep?: string; header?: boolean } = {}): string {
  const sep = opts.sep ?? ',';
  const lines = rows.map((r) => columns.map((c) => cellOut(r.cells[c.key] ?? '', sep)).join(sep));
  if (opts.header !== false) lines.unshift(columns.map((c) => cellOut(c.title, sep)).join(sep));
  return lines.join('\n') + (opts.header === false ? '' : '\n');
}

const REF_HEAD = /^(ref|refs|reference|references|designator|designators|refdes)$/i;
/** Whether the first row names the columns, one of them the reference: then rows are matched by it. */
export const hasRefHeader = (cells: string[][]): boolean => cells.length > 1 && cells[0]!.some((c) => REF_HEAD.test(c));

/** Edits from a table with a header: each row is found by its reference ("R1" or "R1, R2 R3"). */
export function editsByHeader(rows: PartRow[], columns: PartColumn[], cells: string[][]): { edits: PartEdit[]; unknown: string[]; ignored: string[] } {
  const head = cells[0]!;
  const at = head.findIndex((c) => REF_HEAD.test(c));
  const ignored: string[] = [];
  const keys = head.map((title, i) => {
    if (i === at || !title) return null;
    const col = columns.find((c) => c.key.toLowerCase() === title.toLowerCase() || c.title.toLowerCase() === title.toLowerCase());
    // Columns a parts list has that say nothing about the part itself.
    if (col?.readOnly || (!col && (INTERNAL.test(title) || /^(qty|quantity|#|no\.?|item)$/i.test(title)))) return ignored.push(title), null;
    return col?.key ?? title;
  });
  const byRef = new Map<string, PartRow[]>();
  for (const r of rows) (byRef.get(r.ref) ?? byRef.set(r.ref, []).get(r.ref)!).push(r);
  const edits: PartEdit[] = [];
  const unknown: string[] = [];
  for (const line of cells.slice(1))
    for (const ref of (line[at] ?? '').split(/[\s,;]+/).filter(Boolean)) {
      const found = byRef.get(ref);
      if (!found) unknown.push(ref);
      for (const row of found ?? []) keys.forEach((key, i) => key && line[i] !== undefined && edits.push({ row, key, value: line[i]! }));
    }
  return { edits, unknown, ignored };
}
