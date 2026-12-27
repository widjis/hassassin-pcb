/**
 * Groups and arrays on the board (docs/09, K15). A group is a node of the board (its name); its members
 * carry the group's uid in `props.group`, wherever they live (a part among the components, a trace under its
 * net). A group can lie in another one. Members move, turn, copy and go together.
 */
import type { Op } from './commands.ts';
import { place } from './geom.ts';
import { newUid, type Doc, type DocNode, type Vec2 } from './model.ts';

/** The group an item lies in directly. */
export function groupOf(doc: Doc, n: DocNode | undefined): DocNode | undefined {
  const g = typeof n?.props.group === 'string' ? doc.nodes.get(n.props.group) : undefined;
  return g?.type === 'group' ? g : undefined;
}

/** The outermost group of an item (or of a group: itself when it lies in none). */
export function topGroup(doc: Doc, uid: string): DocNode | undefined {
  let n = doc.nodes.get(uid);
  let top = n?.type === 'group' ? n : undefined;
  const seen = new Set<string>();
  while ((n = groupOf(doc, n)) && !seen.has(n.uid)) (seen.add(n.uid), (top = n));
  return top;
}

/** Everything in a group, that of the groups inside it included; without the groups themselves. */
export function groupMembers(doc: Doc, group: string): string[] {
  const inside = new Set([group]);
  const groups = [...doc.nodes.values()].filter((n) => n.type === 'group');
  for (let grew = true; grew; ) {
    grew = false;
    for (const g of groups) if (!inside.has(g.uid) && inside.has(String(g.props.group))) (inside.add(g.uid), (grew = true));
  }
  return [...doc.nodes.values()].filter((n) => n.type !== 'group' && inside.has(String(n.props.group))).map((n) => n.uid);
}

/** The items, each with everything in its outermost group. */
export function withGroups(doc: Doc, uids: Iterable<string>): string[] {
  const out = new Set<string>();
  const done = new Set<string>();
  for (const u of uids) {
    const g = topGroup(doc, u);
    if (!g) out.add(u);
    else if (!done.has(g.uid)) {
      done.add(g.uid);
      for (const m of groupMembers(doc, g.uid)) out.add(m);
    }
  }
  return [...out];
}

/** Items free to move: a locked one stays, and with it the rest of its group, which would lose its shape. */
export function freeToMove(doc: Doc, uids: string[]): string[] {
  const held = new Set(uids.filter((u) => doc.nodes.get(u)?.props.locked).map((u) => topGroup(doc, u)?.uid).filter(Boolean));
  return uids.filter((u) => !doc.nodes.get(u)?.props.locked && !held.has(topGroup(doc, u)?.uid));
}

const setGroup = (uid: string, value: string | null): Op => ({ op: 'setProp', uid, key: 'group', value });

/** Put items into a new group; whole groups among them go in as they are. */
export function groupOps(doc: Doc, board: string, uids: string[], name = ''): { uid: string; ops: Op[]; members: number } {
  const units = new Set(uids.map((u) => topGroup(doc, u)?.uid ?? u));
  const uid = newUid('grp');
  const at = doc.nodes.get(board)?.children.length ?? 0;
  const node: DocNode = { uid, type: 'group', name, props: {}, rules: [], parent: board, children: [] };
  return { uid, members: units.size, ops: [{ op: 'add', parent: board, index: at, tree: { nodes: [node] } }, ...[...units].map((u) => setGroup(u, uid))] };
}

/** Take the outermost groups of these items apart; the groups inside them stay. */
export function ungroupOps(doc: Doc, uids: Iterable<string>): { ops: Op[]; groups: number } {
  const tops = new Set([...uids].map((u) => topGroup(doc, u)?.uid).filter((u): u is string => !!u));
  const ops: Op[] = [];
  for (const n of doc.nodes.values()) if (tops.has(String(n.props.group))) ops.push(setGroup(n.uid, null));
  for (const u of tops) ops.push({ op: 'remove', uid: u });
  return { ops, groups: tops.size };
}

/** Groups left with nothing in them when these items go. */
export function emptiedGroupsOps(doc: Doc, gone: Iterable<string>): Op[] {
  const out = new Set(gone);
  const had = new Set([...out].map((u) => groupOf(doc, doc.nodes.get(u))?.uid).filter((u): u is string => !!u && !out.has(u)));
  const ops: Op[] = [];
  while (had.size) {
    const u = [...had][0]!;
    had.delete(u);
    if (out.has(u) || [...doc.nodes.values()].some((n) => n.props.group === u && !out.has(n.uid))) continue;
    out.add(u);
    ops.push({ op: 'remove', uid: u });
    const up = groupOf(doc, doc.nodes.get(u));
    if (up) had.add(up.uid);
  }
  return ops;
}

export type ArraySpec =
  | { kind: 'grid'; columns: number; rows: number; dx: number; dy: number }
  | { kind: 'circle'; count: number; center: Vec2; /** Whole angle in degrees, counter-clockwise; 360 spreads evenly round. */ angle: number; /** Items turn with the circle. */ turn: boolean };

/** Where each copy of an array goes, without the original; `anchor` is the middle of what is repeated. */
export function arrayTransforms(a: ArraySpec, anchor: Vec2): ((p: Vec2) => Vec2)[] {
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  const out: ((p: Vec2) => Vec2)[] = [];
  if (a.kind === 'grid') {
    for (let j = 0; j < a.rows; j++) for (let i = 0; i < a.columns; i++) if (i || j) out.push((p) => ({ x: r6(p.x + i * a.dx), y: r6(p.y + j * a.dy) }));
    return out;
  }
  // A full turn has as many steps as items; a part of one has an item at both ends.
  const step = a.angle / (Math.abs(a.angle % 360) < 1e-9 ? a.count : Math.max(1, a.count - 1));
  for (let k = 1; k < a.count; k++) {
    const turn = (p: Vec2) => place({ x: p.x - a.center.x, y: p.y - a.center.y }, a.center, k * step);
    const to = turn(anchor);
    out.push((p) => {
      const q = a.turn ? turn(p) : { x: p.x + to.x - anchor.x, y: p.y + to.y - anchor.y };
      return { x: r6(q.x), y: r6(q.y) };
    });
  }
  return out;
}
