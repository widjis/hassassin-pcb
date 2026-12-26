/**
 * No-connect marks (docs/09-kicad-basics.md, K4): a `noconnect` node on a pin's end says that the pin is left
 * open on purpose. A mark belongs on a pin that nothing touches: a connected pin is refused, and a mark goes
 * when its pin is wired or its part is deleted (`staleMarkOps`, run with every schematic edit).
 */
import type { Op } from './commands.ts';
import { distToSegment } from './geom.ts';
import { newUid, type Doc, type DocNode, type Vec2 } from './model.ts';
import { pinPoint, sheetItems, sheetOf } from './schematic.ts';
import type { StyleEngine } from './style.ts';

const EPS = 1e-3;
const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);
const same = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y) < EPS;

/** "U1.3" for a pin. */
export function pinName(doc: Doc, pin: DocNode): string {
  const sym = pin.parent ? doc.nodes.get(pin.parent) : undefined;
  return `${String(sym?.props.ref ?? sym?.name ?? '?')}.${String(pin.props.number ?? pin.name)}`;
}

/** What touches the end of a pin: "a wire", "label SDA", "pin R1.2"; null when nothing does. */
function contactOf(doc: Doc, engine: StyleEngine, items: DocNode[], pin: DocNode, at: Vec2): string | null {
  for (const n of items) {
    if (n.uid === pin.uid || engine.get(n.uid, 'enabled')?.value === false) continue;
    if (n.type === 'wire') {
      const a = vec(engine.get(n.uid, 'start')?.value);
      const b = vec(engine.get(n.uid, 'end')?.value);
      if (a && b && distToSegment(at, a, b) < EPS) return 'a wire';
    } else if (n.type === 'label' || n.type === 'sheetPin') {
      const p = vec(engine.get(n.uid, 'position')?.value);
      if (p && same(p, at)) return `label ${n.name}`;
    } else if (n.type === 'pin' && n.parent !== pin.parent) {
      // Pins of one part drawn on the same spot are one pin to the reader: a mark covers them all.
      const p = pinPoint(doc, engine, n);
      if (p && same(p, at)) return `pin ${pinName(doc, n)}`;
    }
  }
  return null;
}

const marksAt = (engine: StyleEngine, items: DocNode[], at: Vec2) =>
  items.filter((n) => n.type === 'noconnect').filter((n) => {
    const p = vec(engine.get(n.uid, 'position')?.value);
    return !!p && same(p, at);
  });

export interface MarkResult {
  ops: Op[];
  /** Pins that got a mark, or lost it. */
  changed: string[];
  /** Pins that cannot have one, with the reason. */
  refused: { pin: string; why: string }[];
}

/** Put marks on pins (or take them off with `on` false). Pins that already are as asked stay as they are. */
export function markNoConnectOps(doc: Doc, engine: StyleEngine, pinUids: Iterable<string>, on = true): MarkResult {
  const r: MarkResult = { ops: [], changed: [], refused: [] };
  const seen = new Set<string>();
  const added = new Map<string, number>();
  for (const uid of new Set(pinUids)) {
    const pin = doc.nodes.get(uid);
    if (pin?.type !== 'pin') continue;
    const name = pinName(doc, pin);
    const sheet = sheetOf(doc, pin);
    const at = pinPoint(doc, engine, pin);
    if (!sheet || !at) continue;
    const items = sheetItems(doc, sheet);
    const marks = marksAt(engine, items, at);
    if (!on) {
      for (const m of marks) if (!seen.has(m.uid)) (seen.add(m.uid), r.ops.push({ op: 'remove', uid: m.uid }));
      if (marks.length) r.changed.push(name);
      continue;
    }
    if (marks.length) continue;
    if (pin.parent && doc.nodes.get(pin.parent)?.props.power) {
      r.refused.push({ pin: name, why: 'belongs to a power symbol' });
      continue;
    }
    const contact = contactOf(doc, engine, items, pin, at);
    if (contact) {
      r.refused.push({ pin: name, why: `is connected (${contact})` });
      continue;
    }
    r.changed.push(name);
    const spot = `${sheet.uid}|${Math.round(at.x * 1000)},${Math.round(at.y * 1000)}`;
    if (seen.has(spot)) continue;
    seen.add(spot);
    const k = added.get(sheet.uid) ?? 0;
    added.set(sheet.uid, k + 1);
    r.ops.push({ op: 'add', parent: sheet.uid, index: sheet.children.length + k, tree: { nodes: [{ uid: newUid('nc'), type: 'noconnect', name: '', props: {}, rules: [{ name: 'position', value: { x: at.x, y: at.y } }], parent: sheet.uid, children: [] }] } });
  }
  return r;
}

/** Whether a pin has a mark on its end. */
export function isMarkedNoConnect(doc: Doc, engine: StyleEngine, pinUid: string): boolean {
  const pin = doc.nodes.get(pinUid);
  const sheet = pin && sheetOf(doc, pin);
  const at = pin && pinPoint(doc, engine, pin);
  return !!sheet && !!at && marksAt(engine, sheetItems(doc, sheet), at).length > 0;
}

/** Marks on these sheets that are right: on a pin that nothing touches. */
export function goodMarks(doc: Doc, engine: StyleEngine, sheets: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const sid of sheets) {
    const sheet = doc.nodes.get(sid);
    if (!sheet) continue;
    const items = sheetItems(doc, sheet);
    if (!items.some((n) => n.type === 'noconnect')) continue;
    for (const pin of items) {
      if (pin.type !== 'pin') continue;
      const at = pinPoint(doc, engine, pin);
      const marks = at ? marksAt(engine, items, at) : [];
      if (at && marks.length && !contactOf(doc, engine, items, pin, at)) for (const m of marks) out.add(m.uid);
    }
  }
  return out;
}

/**
 * After an edit: take off the marks that were right before it (`before`, from goodMarks) and no longer are,
 * because their pin is connected now or is gone. A mark that was wrong already, as in an opened file, stays
 * for ERC to report.
 */
export function staleMarkOps(doc: Doc, engine: StyleEngine, before: Set<string>, sheets: Iterable<string>): Op[] {
  if (!before.size) return [];
  const now = goodMarks(doc, engine, sheets);
  return [...before].filter((uid) => doc.nodes.has(uid) && !now.has(uid)).map((uid): Op => ({ op: 'remove', uid }));
}
