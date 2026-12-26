/**
 * Vias that do not go through the whole board: blind, buried and micro vias (docs/09-kicad-basics.md, K2).
 * They can be opened from KiCad and sent back, but the fabrication files written here have one drill file for
 * the whole board, so such a via would be drilled through every layer. The export refuses the board until
 * they are changed to through vias.
 */
import type { Op } from './commands.ts';
import type { Doc, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';

export interface PartialVia {
  uid: string;
  kind: 'blind' | 'buried' | 'micro';
  from: string;
  to: string;
  at: Vec2;
  net: string | null;
}

/** Vias that are marked blind, buried or micro, or whose layers do not reach both outer copper layers. */
export function nonThroughVias(doc: Doc, engine: StyleEngine, copper: string[]): PartialVia[] {
  const out: PartialVia[] = [];
  const last = copper.length - 1;
  for (const n of doc.nodes.values()) {
    if (n.type !== 'via') continue;
    const raw = engine.get(n.uid, 'layers')?.value;
    const ls = Array.isArray(raw) ? (raw as string[]) : [];
    const idx = ls.includes('*') ? [] : ls.map((l) => copper.indexOf(l)).filter((i) => i >= 0);
    // As the copper is made: fewer than two known layers means the whole board.
    const [a, b] = idx.length >= 2 ? [Math.min(...idx), Math.max(...idx)] : [0, last];
    const marked = String(engine.get(n.uid, 'viaKind')?.value ?? 'through');
    if (a === 0 && b === last && !['blind', 'buried', 'micro'].includes(marked)) continue;
    const parent = n.parent ? doc.nodes.get(n.parent) : undefined;
    out.push({
      uid: n.uid,
      kind: marked === 'blind' || marked === 'buried' || marked === 'micro' ? marked : a > 0 && b < last ? 'buried' : 'blind',
      from: copper[a]!,
      to: copper[b]!,
      at: (engine.get(n.uid, 'position')?.value as Vec2 | undefined) ?? { x: 0, y: 0 },
      net: parent?.type === 'net' && parent.name !== '(no net)' ? parent.name : null,
    });
  }
  return out;
}

/** Ops that make vias go through the whole board. Their drill and size stay. */
export const throughViaOps = (uids: string[], copper: string[]): Op[] =>
  uids.flatMap((uid): Op[] => [
    { op: 'setRule', uid, name: 'layers', decl: { name: 'layers', value: [copper[0]!, copper[copper.length - 1]!] } },
    { op: 'setRule', uid, name: 'viaKind', decl: { name: 'viaKind', value: 'through' } },
  ]);

const n4 = (v: number) => String(+v.toFixed(3));

/** "2 vias do not go through the whole board: blind F.Cu–In1.Cu at 10, 5 (GND); …" */
export function partialViaText(vias: PartialVia[], max = 10): string {
  const list = vias.slice(0, max).map((v) => `${v.kind} ${v.from}–${v.to} at ${n4(v.at.x)}, ${n4(v.at.y)}${v.net ? ` (${v.net})` : ''}`);
  if (vias.length > max) list.push(`and ${vias.length - max} more`);
  return `${vias.length} via${vias.length === 1 ? ' does' : 's do'} not go through the whole board: ${list.join('; ')}`;
}
