/**
 * Proposal and choice of parts (docs/06-agent-plugins.md, A6). The agent proposes candidates for one part of
 * the design (from find_candidates, A5) with its recommendation; under *Automatic* or *Full* it chooses the
 * recommendation itself when it is within the project's limits, otherwise the user picks on a card.
 *
 * The choice is kept in the project (`partChoice:<ref>` in the meta, one undo step with the part's
 * properties): the candidates, the recommendation and its reason, why the others were not taken, who chose
 * and when. Distributors' prices and stock are not kept (Mouser's terms forbid storing them): they are shown
 * in the conversation when proposed and fetched live for the BOM.
 */
import { setPartPropsOps, type Doc, type Op } from '@hassassin/core';
import type { AgentLimits } from './aiFlow.ts';
import { verificationFor } from './partData.ts';

export interface ChoiceCandidate {
  mpn: string;
  manufacturer: string;
  package?: string;
  /** Key values as checked, e.g. {"Output voltage": "3.3 V"}. */
  values?: Record<string, string>;
  /** Needs not checked yet (to check in the datasheet). */
  unchecked?: string[];
  lifecycle?: string;
  datasheet?: string;
  datasheetTrust?: string;
  productUrl?: string;
  distributor?: string;
  distributorPn?: string;
  /** Why the agent did not take it. */
  notTaken?: string;
}

/** Shown in the conversation only, never stored. */
export interface ChoiceOffer {
  unitPrice?: number;
  currency?: string;
  stock?: number;
}

export interface PartChoice {
  ref: string;
  block: string;
  quantity: number;
  candidates: ChoiceCandidate[];
  recommended: string;
  reason: string;
  state: 'proposed' | 'chosen';
  chosen?: string;
  /** "agent" or the user's name. */
  by?: string;
  at: string;
  /** Limits the recommendation breaks, why it was not chosen automatically. */
  breaks?: string[];
}

export const choiceKey = (ref: string) => `partChoice:${ref}`;

export function choiceOf(doc: Doc | null | undefined, ref: string): PartChoice | null {
  const v = doc?.meta[choiceKey(ref)] as PartChoice | undefined;
  return v && Array.isArray(v.candidates) ? v : null;
}

export function choicesOf(doc: Doc | null | undefined): PartChoice[] {
  if (!doc) return [];
  return Object.entries(doc.meta)
    .filter(([k, v]) => k.startsWith('partChoice:') && v && Array.isArray((v as PartChoice).candidates))
    .map(([, v]) => v as PartChoice);
}

/** "USD 0.50", "0.5 USD", "$0.5", "0.5" → amount and currency (null when not a number). */
export function parseMoney(s: string | undefined): { amount: number; currency: string | null } | null {
  if (!s) return null;
  const t = s.trim();
  const n = t.match(/(\d+(?:[.,]\d+)?)/);
  if (!n) return null;
  const amount = Number(n[1]!.replace(',', '.'));
  const code = t.match(/\b([A-Z]{3})\b/)?.[1] ?? (t.includes('$') ? 'USD' : t.includes('€') ? 'EUR' : t.includes('£') ? 'GBP' : t.includes('¥') ? 'CNY' : null);
  return { amount, currency: code };
}

const BAD_LIFECYCLE = /obsolete|end of life|eol|not recommended|nrnd|discontinued|last time buy|ltb/i;
const IMPERIAL = ['01005', '0201', '0402', '0603', '0805', '1206', '1210', '1812', '2010', '2512'];

/** The project's limits a candidate breaks (empty: the agent may choose it on its own). */
export function limitBreaks(c: ChoiceCandidate & ChoiceOffer, l: AgentLimits, quantity: number): string[] {
  const out: string[] = [];
  const per = parseMoney(l.budgetPerPart);
  if (per && c.unitPrice !== undefined && (!per.currency || !c.currency || per.currency === c.currency) && c.unitPrice > per.amount) out.push(`price ${c.unitPrice} ${c.currency ?? ''} per part is over the budget of ${l.budgetPerPart}`.replace(/\s+/g, ' '));
  if (l.minStock !== undefined && c.stock !== undefined && c.stock < Math.max(l.minStock, quantity)) out.push(`stock ${c.stock} is under ${Math.max(l.minStock, quantity)}`);
  if (l.minStock !== undefined && c.stock === undefined) out.push('stock unknown');
  if (c.lifecycle && BAD_LIFECYCLE.test(c.lifecycle)) out.push(`lifecycle: ${c.lifecycle}`);
  const pkg = (c.package ?? '').toLowerCase().replace(/[\s-]/g, '');
  for (const a of l.avoid ?? []) if (a && pkg.includes(a.toLowerCase().replace(/[\s-]/g, ''))) out.push(`package ${c.package} (the project avoids ${a})`);
  const imp = (c.package ?? '').match(/\b(01005|0201|0402|0603|0805|1206|1210|1812|2010|2512)\b/)?.[1];
  const min = l.smallestPackage ? IMPERIAL.indexOf(l.smallestPackage.replace(/\D/g, '').padStart(4, '0')) : -1;
  if (imp && min >= 0 && IMPERIAL.indexOf(imp) < min) out.push(`package ${imp} is smaller than ${l.smallestPackage}`);
  if (c.distributor && l.distributors.length && !l.distributors.some((d) => d.toLowerCase() === c.distributor!.toLowerCase())) out.push(`distributor ${c.distributor} is not one of the project's (${l.distributors.join(', ')})`);
  if (c.unchecked?.length) out.push(`not checked yet: ${c.unchecked.join('; ')}`);
  return out;
}

/** The part's properties for a chosen candidate (schematic and board, one undo step with the record). */
export function chooseOps(doc: Doc, rec: PartChoice, mpn: string, by: string, at = new Date().toISOString()): Op[] {
  const c = rec.candidates.find((x) => x.mpn === mpn);
  if (!c) throw new Error(`${mpn} is not one of the candidates for ${rec.ref}.`);
  const props: Record<string, string | null> = { MPN: c.mpn, Manufacturer: c.manufacturer || null, Verification: verificationFor(doc, c.mpn) };
  if (c.datasheet) props.Datasheet = c.datasheet;
  if (c.distributor && /mouser/i.test(c.distributor)) props.Mouser = c.distributorPn ?? null;
  if (c.distributor && /lcsc/i.test(c.distributor)) props.LCSC = c.distributorPn ?? null;
  const ops = setPartPropsOps(doc, rec.ref, props);
  ops.push({ op: 'setMeta', key: choiceKey(rec.ref), value: { ...rec, state: 'chosen', chosen: mpn, by, at } satisfies PartChoice });
  return ops;
}

