/**
 * Verified status of parts (docs/06-agent-plugins.md, A10). A part with a manufacturer part number is
 * `verified` once someone approved its symbol and footprint (against the datasheet form, or the library
 * part as it is), `proposed` while a datasheet form waits for review, and `unverified` otherwise (no review,
 * or rejected). The status is a property of the part (`Verification`) on the schematic and the board, so it
 * travels with the part, shows in ERC, DRC, the BOM and the fabrication export, and goes to KiCad.
 *
 * Parts without an MPN (generic placeholders) are not counted: the BOM already lists them as missing one.
 */
import type { Op } from './commands.ts';
import type { Doc } from './model.ts';
import { isMarked } from './partMarks.ts';

export const VERIFICATION = 'Verification';

export type PartStatus = 'verified' | 'proposed' | 'unverified';

/** "verified by Ana on 2026-11-29", "proposed", "rejected by Ana on …" (→ unverified). */
export function partStatusOf(props: Record<string, unknown>): { status: PartStatus; text: string } {
  const v = String(props[VERIFICATION] ?? '').trim();
  if (/^verified\b/i.test(v)) return { status: 'verified', text: v };
  if (/^proposed\b/i.test(v)) return { status: 'proposed', text: v };
  return { status: 'unverified', text: v || 'not reviewed' };
}

const mpnOf = (props: Record<string, unknown>) => String(props.MPN ?? props['Manufacturer Part Number'] ?? '').trim();

/** Parts with an MPN that are not verified, one entry per reference (schematic first, then board-only). */
export function unverifiedParts(doc: Doc): { ref: string; mpn: string; status: PartStatus; text: string; uid: string }[] {
  const out = new Map<string, { ref: string; mpn: string; status: PartStatus; text: string; uid: string }>();
  for (const type of ['symbol', 'element'] as const)
    for (const n of doc.nodes.values()) {
      if (n.type !== type || n.props.power || isMarked(n.props.dnp)) continue;
      const ref = String(type === 'symbol' ? (n.props.ref ?? n.name) : n.name);
      if (ref.startsWith('#') || out.has(ref)) continue;
      const mpn = mpnOf(n.props);
      if (!mpn) continue;
      const s = partStatusOf(n.props);
      if (s.status !== 'verified') out.set(ref, { ref, mpn, ...s, uid: n.uid });
      else out.set(ref, { ref, mpn, ...s, uid: '' });
    }
  return [...out.values()].filter((x) => x.status !== 'verified').sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }));
}

/** Set the status on every schematic symbol and board component of one MPN (one undo step with the caller's ops). */
export function verificationOps(doc: Doc, mpn: string, text: string): Op[] {
  const want = mpn.trim().toUpperCase();
  const ops: Op[] = [];
  for (const n of doc.nodes.values()) if ((n.type === 'symbol' || n.type === 'element') && !n.props.power && mpnOf(n.props).toUpperCase() === want && n.props[VERIFICATION] !== text) ops.push({ op: 'setProp', uid: n.uid, key: VERIFICATION, value: text || null });
  return ops;
}

/** "verified by Ana on 2026-11-29" */
export const verifiedText = (by: string, date = new Date()) => `verified by ${by} on ${date.toISOString().slice(0, 10)}`;
export const rejectedText = (by: string, date = new Date()) => `rejected by ${by} on ${date.toISOString().slice(0, 10)}`;
