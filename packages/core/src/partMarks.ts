/**
 * Marks that keep a part out of the files for the manufacturer (docs/09-kicad-basics.md, K1):
 *   - `dnp`: not populated, so neither in the BOM nor in the placement file,
 *   - `exclude_from_bom`: on the board, but not bought (e.g. a test point),
 *   - `exclude_from_pos_files`: not placed by the machine (e.g. a part soldered by hand).
 * They are properties of the schematic symbols and of the board component; the part is marked when either
 * has the mark. The part's copper, mask, paste and silkscreen are never affected.
 */
import type { Op } from './commands.ts';
import type { Doc, DocNode, PropValue } from './model.ts';

export const PART_MARKS = [
  { prop: 'dnp', key: 'dnp', label: 'Do not populate', help: 'Left out of the BOM and the placement file; its pads stay on the board' },
  { prop: 'exclude_from_bom', key: 'excludeBom', label: 'Not in the BOM', help: 'Left out of the BOM only' },
  { prop: 'exclude_from_pos_files', key: 'excludePos', label: 'Not in the placement file', help: 'Left out of the pick-and-place file only' },
] as const;

export type PartMark = (typeof PART_MARKS)[number]['prop'];
export type PartMarks = Record<(typeof PART_MARKS)[number]['key'], boolean>;

/** A mark is set when it is true; "yes" / "true" / "1" count too, as other programs write them as text. */
export const isMarked = (v: unknown): boolean => v === true || v === 1 || (typeof v === 'string' && /^(yes|true|1)$/i.test(v.trim()));

export const marksOf = (props: Record<string, unknown>): PartMarks => Object.fromEntries(PART_MARKS.map((m) => [m.key, isMarked(props[m.prop])])) as PartMarks;

const isPartNode = (n: DocNode) => (n.type === 'symbol' && !n.props.power) || n.type === 'element';
const refOf = (n: DocNode) => (n.type === 'symbol' ? String(n.props.ref ?? n.name) : n.name);

/** The marks of a part by its reference: set on any of its symbols or on its board component. */
export function partMarks(doc: Doc, ref: string): PartMarks {
  const out = marksOf({});
  for (const n of doc.nodes.values()) {
    if (!isPartNode(n) || refOf(n) !== ref) continue;
    for (const m of PART_MARKS) out[m.key] ||= isMarked(n.props[m.prop]);
  }
  return out;
}

/** Set or clear a mark on every symbol of the part and on its board component. */
export function setPartMarkOps(doc: Doc, ref: string, mark: PartMark, on: boolean): Op[] {
  const ops: Op[] = [];
  for (const n of doc.nodes.values()) if (isPartNode(n) && refOf(n) === ref && (on ? n.props[mark] !== true : n.props[mark] !== undefined)) ops.push({ op: 'setProp', uid: n.uid, key: mark, value: on || null });
  return ops;
}

export interface PartEntry {
  ref: string;
  /** The schematic's properties with the board component's over them. */
  props: Record<string, PropValue | undefined>;
  marks: PartMarks;
  /** The board component, when the part is on the board. */
  element?: DocNode;
}

/**
 * Every part once: its symbols (all units together) with its board component, and board-only components.
 * Components that share a reference (e.g. holes named REF**) are parts of their own. This list is what the
 * BOM, the placement file and the Parts panel are made from.
 */
export function partEntries(doc: Doc): PartEntry[] {
  const symbols = new Map<string, Record<string, PropValue>>();
  const seen = new Set<string>();
  const out: PartEntry[] = [];
  const mark = (props: PartEntry['props'], from: Record<string, PropValue>) => {
    for (const m of PART_MARKS) if (isMarked(from[m.prop])) props[m.prop] = true;
  };
  for (const n of doc.nodes.values()) {
    if (n.type !== 'symbol' || n.props.power) continue;
    const ref = refOf(n);
    const prev = symbols.get(ref);
    if (prev) mark(prev, n.props);
    else symbols.set(ref, { ...n.props });
  }
  for (const n of doc.nodes.values()) {
    if (n.type !== 'element' || n.name.startsWith('#')) continue;
    const sym = symbols.get(n.name);
    const props: PartEntry['props'] = { ...sym, ...Object.fromEntries(Object.entries(n.props).filter(([, v]) => v !== '' && v !== undefined)), placeholder: !!n.props.placeholder };
    if (sym) mark(props, sym);
    seen.add(n.name);
    out.push({ ref: n.name, props, marks: marksOf(props), element: n });
  }
  for (const [ref, props] of symbols) if (!seen.has(ref) && !ref.startsWith('#')) out.push({ ref, props, marks: marksOf(props) });
  return out;
}
