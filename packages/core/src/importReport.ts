/**
 * What a KiCad board or schematic held that was not taken over when it was opened (docs/09-kicad-basics.md,
 * K3). Kept in the project (meta `importReport`), so it can be read later.
 */
import type { Doc } from './model.ts';

export interface LeftOutItem {
  /** Kind of item, in the singular. */
  what: string;
  count: number;
  in: 'board' | 'schematic';
  /** The made board differs without it (copper, solder mask, paste, silkscreen, outline). */
  made?: boolean;
  /** Listed, but not worth a message of its own. */
  minor?: boolean;
}

export interface LeftOutValue {
  name: string;
  value: string;
  /** Where it is set: the board, a part, a pad, a via, a pour. */
  on: string;
  count: number;
  minor?: boolean;
}

export interface ImportReport {
  items: LeftOutItem[];
  values: LeftOutValue[];
}

export const importReport = (doc: Doc): ImportReport | undefined => doc.meta.importReport as ImportReport | undefined;

const PLURAL: Record<string, string> = { 'copper left open in the solder mask': 'traces or drawings left open in the solder mask' };
/** "2 dimensions", "3 pads with cut corners": the first noun takes the s. */
function counted(what: string, n: number): string {
  if (n === 1) return `1 ${what}`;
  if (PLURAL[what]) return `${n} ${PLURAL[what]}`;
  const m = /^(.*?)( (?:with|in|inside|of|set|marked|aligned|printed|without|from|that) .*)?$/.exec(what)!;
  return `${n} ${m[1]}${/(s|x)$/.test(m[1]!) ? 'es' : 's'}${m[2] ?? ''}`;
}

/** One line per kind of item and per value. Minor ones only when asked for. */
export function importReportLines(r: ImportReport, opts: { minor?: boolean } = {}): string[] {
  const made = ' (changes the made board)';
  return [
    ...r.items.filter((i) => opts.minor || !i.minor).map((i) => `${counted(i.what, i.count)}${i.made ? made : ''}`),
    ...r.values.filter((v) => opts.minor || !v.minor).map((v) => `${v.name} ${v.value}${v.on === 'board' ? '' : ` on ${counted(v.on, v.count)}`}${v.minor ? ' (when pours are filled again)' : made}`),
  ];
}

/** As one sentence, with the items that change the made board first. */
export function importReportText(r: ImportReport, opts: { minor?: boolean; max?: number } = {}): string {
  const lines = importReportLines({ items: [...r.items].sort((a, b) => Number(b.made ?? 0) - Number(a.made ?? 0)), values: r.values }, opts).map((l) => l.replace(' (changes the made board)', ''));
  const more = lines.length - (opts.max ?? lines.length);
  return more > 0 ? `${lines.slice(0, opts.max).join(', ')} and ${more} more` : lines.join(', ');
}

/** The message after opening, or null when there is nothing worth one. */
export function importReportMessage(doc: Doc, max?: number): string | null {
  const r = importReport(doc);
  const text = r ? importReportText(r, max ? { max } : {}) : '';
  return text ? `Not taken over from KiCad: ${text}. The list stays in the Project panel.` : null;
}
