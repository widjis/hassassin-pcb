/**
 * Find and replace (docs/09-kicad-basics.md, K11). In the schematic: references, values, properties, labels,
 * pin names, notes, box and sheet titles on every sheet; on the board: parts, nets and texts. A replacement
 * is planned first, with the nets it would join or split, and applied as one undo step.
 */
import {
  allSheets,
  extractNetlist,
  frameOf,
  groupBoxRect,
  isGroundNet,
  pinPoint,
  powerGraphics,
  sheetItems,
  sheetPath,
  toWorld,
  type Doc,
  type DocNode,
  type Netlist,
  type Op,
  type StyleEngine,
  type Vec2,
} from '@hassassin/core';
import { partEditOps, partTable, type PartEdit, type PartEditOptions } from './partTable.ts';

export type FindKind = 'reference' | 'value' | 'property' | 'label' | 'pin' | 'note' | 'title' | 'part' | 'net' | 'text';

export const FIND_KINDS: { kind: FindKind; label: string; space: 'schematic' | 'board' }[] = [
  { kind: 'reference', label: 'References', space: 'schematic' },
  { kind: 'value', label: 'Values', space: 'schematic' },
  { kind: 'property', label: 'Properties', space: 'schematic' },
  { kind: 'label', label: 'Labels and power ports', space: 'schematic' },
  { kind: 'pin', label: 'Pin names', space: 'schematic' },
  { kind: 'note', label: 'Notes', space: 'schematic' },
  { kind: 'title', label: 'Box and sheet titles', space: 'schematic' },
  { kind: 'part', label: 'Parts', space: 'board' },
  { kind: 'net', label: 'Nets', space: 'board' },
  { kind: 'text', label: 'Texts', space: 'board' },
];

export interface FindOptions {
  matchCase?: boolean;
  /** The whole text, not a part of it: "VIN" does not find "VIN_SENSE". */
  whole?: boolean;
  kinds?: FindKind[];
}

export interface FindHit {
  /** Same hit, same id, as long as the thing is there. */
  id: string;
  kind: FindKind;
  /** What to select. */
  uids: string[];
  /** The node that holds the text. */
  uid: string;
  /** Property name, for values and properties. */
  key?: string;
  text: string;
  /** What it belongs to, e.g. "R1", "global label". */
  what: string;
  sheet?: string;
  sheetName?: string;
  at: Vec2;
  replaceable: boolean;
}

const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);
const fold = (s: string, o: FindOptions) => (o.matchCase ? s : s.toLowerCase());
const LABEL_WHAT: Record<string, string> = { local: 'net label', global: 'global label', hier: 'hierarchical label', power: 'power port' };

function matcher(query: string, o: FindOptions): (s: string) => boolean {
  const q = fold(query, o);
  return (s) => !!s && !!q && (o.whole ? fold(s, o) === q : fold(s, o).includes(q));
}

const order = (a: FindHit, b: FindHit) => a.at.y - b.at.y || a.at.x - b.at.x;

export function findInSchematic(doc: Doc, engine: StyleEngine, query: string, opts: FindOptions = {}): FindHit[] {
  const hit = matcher(query, opts);
  const wants = (k: FindKind) => !opts.kinds || opts.kinds.includes(k);
  const out: FindHit[] = [];
  const { rows, columns } = partTable(doc);
  const rowOf = new Map(rows.flatMap((r) => (r.symbols[0] ? [[r.symbols[0], r] as const] : [])));
  for (const sheet of allSheets(doc)) {
    const here: FindHit[] = [];
    const path = sheetPath(doc, sheet);
    const sheetName = path === '/' ? sheet.name || 'Root' : path.replace(/^\/|\/$/g, '');
    const add = (kind: FindKind, n: DocNode, text: string, what: string, at: Vec2 | null | undefined, more: Partial<FindHit> = {}) => {
      if (at && wants(kind) && hit(text)) here.push({ id: `${kind}:${n.uid}:${more.key ?? ''}`, kind, uid: n.uid, uids: [n.uid], text, what, at, sheet: sheet.uid, sheetName, replaceable: kind !== 'reference' && kind !== 'pin', ...more });
    };
    for (const n of sheetItems(doc, sheet)) {
      const at = vec(engine.get(n.uid, 'position')?.value);
      const owner = n.parent ? doc.nodes.get(n.parent) : undefined;
      if (n.type === 'symbol' && !n.props.power) {
        const ref = String(n.props.ref ?? n.name);
        add('reference', n, ref, 'reference', at);
        // Values and properties belong to the part: once, at its first unit.
        const row = rowOf.get(n.uid);
        for (const c of row ? columns : []) {
          if (c.key === 'ref' || c.mark) continue;
          add(c.key === 'Value' ? 'value' : 'property', n, row!.cells[c.key] ?? '', c.key === 'Value' ? ref : `${ref} · ${c.title}`, at, { key: c.key, uids: row!.symbols, replaceable: !c.readOnly });
        }
      } else if (n.type === 'pin' && owner?.type === 'symbol' && !owner.props.power) {
        const name = String(n.props.pinName ?? '');
        if (name !== '~') add('pin', n, name, `${String(owner.props.ref ?? owner.name)}.${String(n.props.number ?? n.name)}`, pinPoint(doc, engine, n), { uids: [owner.uid] });
      } else if (n.type === 'label' && n.props.kind !== 'flag') {
        add('label', n, n.name, LABEL_WHAT[String(n.props.kind ?? 'local')] ?? 'label', at, owner?.type === 'symbol' ? { uids: [owner.uid] } : {});
      } else if (n.type === 'sheetPin') add('label', n, n.name, `sheet pin of ${owner?.name ?? ''}`, at, { uids: owner ? [owner.uid] : [n.uid] });
      else if (n.type === 'note') add('note', n, n.name, 'note', at);
      else if (n.type === 'groupBox') {
        const r = groupBoxRect(engine, n);
        add('title', n, n.name, 'group box', r ? { x: r.minX, y: r.minY } : at);
      } else if (n.type === 'block') add('title', n, n.name, 'sub-sheet', at);
    }
    out.push(...here.sort(order));
  }
  return out;
}

export function findOnBoard(doc: Doc, engine: StyleEngine, query: string, opts: FindOptions = {}): FindHit[] {
  const hit = matcher(query, opts);
  const wants = (k: FindKind) => !opts.kinds || opts.kinds.includes(k);
  const out: FindHit[] = [];
  const world = (n: DocNode): Vec2 | undefined => {
    const p = vec(engine.get(n.uid, 'position')?.value);
    return p && toWorld(frameOf(doc, engine, n), p);
  };
  if (wants('part'))
    for (const r of partTable(doc).rows) {
      const el = r.elements[0];
      const at = el && vec(engine.get(el, 'position')?.value);
      if (!el || !at) continue;
      const key = ['ref', 'Value', 'MPN', 'Footprint', ...Object.keys(r.cells)].find((k) => hit(r.cells[k] ?? '') && !['dnp', 'exclude_from_bom', 'exclude_from_pos_files'].includes(k));
      if (key) out.push({ id: `part:${el}:`, kind: 'part', uid: el, uids: r.elements, text: r.ref, what: key === 'ref' ? (r.cells.Value ?? '') : `${key}: ${r.cells[key]}`, at, replaceable: false });
    }
  if (wants('net') || wants('text')) {
    const pads = new Map<string, Vec2[]>();
    const texts: FindHit[] = [];
    const nets: DocNode[] = [];
    for (const n of doc.nodes.values()) {
      if (n.type === 'net' && n.name !== '(no net)') {
        if (wants('net') && hit(n.name)) nets.push(n);
      } else if (n.type === 'pad' && typeof n.props.net === 'string' && n.props.net) {
        const p = wants('net') ? world(n) : undefined;
        if (p) (pads.get(n.props.net) ?? pads.set(n.props.net, []).get(n.props.net)!).push(p);
      } else if (n.type === 'text' && wants('text') && engine.get(n.uid, 'visible')?.value !== false) {
        const text = String(engine.get(n.uid, 'text')?.value ?? n.name);
        const at = world(n);
        const owner = n.parent ? doc.nodes.get(n.parent) : undefined;
        // The reference on the silkscreen is found as the part already.
        if (!at || !hit(text) || (owner?.type === 'element' && text === owner.name && wants('part'))) continue;
        texts.push({ id: `text:${n.uid}:`, kind: 'text', uid: n.uid, uids: [n.uid], text, what: `${owner?.type === 'element' ? `${owner.name} · ` : ''}${String(engine.get(n.uid, 'layer')?.value ?? '')}`, at, replaceable: false });
      }
    }
    for (const n of nets) {
      const p = pads.get(n.name);
      const first = p?.[0] ?? doc.nodes.get(n.children[0] ?? '');
      const at = p?.[0] ?? (first && 'uid' in first ? vec(engine.get(first.uid, 'start')?.value) ?? vec(engine.get(first.uid, 'position')?.value) : undefined);
      out.push({ id: `net:${n.uid}:`, kind: 'net', uid: n.uid, uids: [n.uid], text: n.name, what: `${p?.length ?? 0} pad${p?.length === 1 ? '' : 's'}`, at: at ?? { x: 0, y: 0 }, replaceable: false });
    }
    out.push(...texts.sort(order));
  }
  return out;
}

export interface NetEffect {
  kind: 'joins' | 'splits';
  /** Nets before (joins) or after (splits). */
  nets: string[];
  /** Nets after (joins) or before (splits). */
  into: string;
}

/** Nets whose pins come together or part between two netlists of the same pins. */
export function netEffects(before: Netlist, after: Netlist): NetEffect[] {
  const nameIn = (nl: Netlist) => new Map(nl.nets.flatMap((n) => n.pins.map((p) => [p.pinUid, n.name] as const)));
  const [was, now] = [nameIn(before), nameIn(after)];
  const out: NetEffect[] = [];
  for (const n of after.nets) {
    const from = [...new Set(n.pins.map((p) => was.get(p.pinUid)).filter((x): x is string => !!x))];
    if (from.length > 1) out.push({ kind: 'joins', nets: from, into: n.name });
  }
  for (const n of before.nets) {
    const to = [...new Set(n.pins.map((p) => now.get(p.pinUid)).filter((x): x is string => !!x))];
    if (to.length > 1) out.push({ kind: 'splits', nets: to, into: n.name });
  }
  return out;
}

export const describeEffect = (e: NetEffect): string =>
  e.kind === 'joins' ? `joins ${e.nets.join(' and ')} into one net, ${e.into}` : `splits ${e.into} into ${e.nets.join(' and ')}`;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The text with every match of the query replaced; the replacement is taken as it is. */
export const replaceIn = (text: string, query: string, to: string, o: FindOptions = {}): string => (o.whole ? to : text.replace(new RegExp(escape(query), o.matchCase ? 'g' : 'gi'), () => to));

export interface ReplacePlan {
  ops: Op[];
  changes: { hit: FindHit; to: string }[];
  effects: NetEffect[];
}

/** Changes that a replacement of these hits would make, to look up footprints before `planReplace`. */
export function replacedParts(doc: Doc, hits: FindHit[], query: string, to: string, opts: FindOptions = {}): PartEdit[] {
  const rows = new Map(partTable(doc).rows.flatMap((r) => r.symbols.map((s) => [s, r] as const)));
  return hits.flatMap((x) => (x.replaceable && x.key && rows.has(x.uid) ? [{ row: rows.get(x.uid)!, key: x.key, value: replaceIn(x.text, query, to, opts) }] : []));
}

/** Plan the replacement of these hits. Nothing is changed; throws when it cannot be made. */
export function planReplace(doc: Doc, engine: StyleEngine, hits: FindHit[], query: string, to: string, opts: FindOptions = {}, part: PartEditOptions = {}): ReplacePlan {
  const ops: Op[] = [];
  const changes: ReplacePlan['changes'] = [];
  const renamed = new Map<string, string>();
  for (const x of hits) {
    if (!x.replaceable) continue;
    const next = replaceIn(x.text, query, to, opts);
    if (next === x.text) continue;
    changes.push({ hit: x, to: next });
    if (x.key) continue;
    const n = doc.nodes.get(x.uid);
    if (!n) continue;
    const name = x.kind === 'note' ? next : next.trim();
    if (x.kind === 'label' && !name) throw new Error(`The ${x.what} ${x.text} would be left without a name.`);
    if (x.kind === 'title' && n.type === 'block' && (!name || name.includes('/'))) throw new Error(`"${name}" cannot be the name of a sub-sheet.`);
    if (n.type === 'block' && [...doc.nodes.values()].some((b) => b !== n && b.type === 'block' && b.parent === n.parent && b.name === name)) throw new Error(`There is a sub-sheet ${name} on that sheet already.`);
    ops.push({ op: 'setName', uid: n.uid, name });
    if (x.kind === 'label') renamed.set(n.uid, name);
    if (n.type === 'block') for (const c of n.children) if (doc.nodes.get(c)?.type === 'sheet' && doc.nodes.get(c)!.name === n.name) ops.push({ op: 'setName', uid: c, name });
    // A power port shows its net as its value, and a ground looks different from a supply.
    const sym = n.parent ? doc.nodes.get(n.parent) : undefined;
    if (n.type === 'label' && sym?.type === 'symbol' && sym.props.power) {
      ops.push({ op: 'setProp', uid: sym.uid, key: 'Value', value: name });
      const look = (net: string) => powerGraphics(isGroundNet(net) ? 'ground' : 'supply');
      if (JSON.stringify(sym.data?.graphics) === JSON.stringify(look(n.name)) && isGroundNet(name) !== isGroundNet(n.name)) ops.push({ op: 'setData', uid: sym.uid, key: 'graphics', value: look(name) });
    }
  }
  ops.push(...partEditOps(doc, replacedParts(doc, hits, query, to, opts), part).ops);
  let effects: NetEffect[] = [];
  if (renamed.size) {
    // The same sheets with only the names changed: positions, and so the wires, are as they are.
    const nodes = new Map(doc.nodes);
    for (const [uid, name] of renamed) nodes.set(uid, { ...nodes.get(uid)!, name });
    effects = netEffects(extractNetlist(doc, engine), extractNetlist({ ...doc, nodes }, engine));
  }
  return { ops, changes, effects };
}
