/**
 * Comments on objects (docs/10-agent-eyes.md, E1). A thread is a `comment` node in the Comments container, its
 * replies are its children. It keeps the objects it is about in `data.anchors`; where its pin stands follows from
 * them, on the board and in the schematic. `props.x`, `y`, `space` and `sheet` are the place it was written at, or
 * where its object was last, which is all a thread on a bare point has.
 */
import { agentReasonsAllowed, reasonsOf } from './reasons.ts';
import { newUid, type Doc, type DocNode, type PropValue, type Vec2 } from './model.ts';
import type { Op } from './commands.ts';
import { StyleEngine } from './style.ts';
import { netNameOf } from './copper.ts';
import { elementOf, frameOf, padGeom, toLocal, toWorld } from './frames.ts';
import { dist } from './geom.ts';
import { extractNetlist, type Netlist } from './netlist.ts';
import { pinPoint, sheetOf, symbolFrame, symToSheet } from './schematic.ts';

export const COMMENTS_CONTAINER = 'Comments';
export type CommentSpace = 'layout' | 'schematic';

export interface CommentAnchor {
  uid: string;
  type: DocNode['type'];
  /** What it was called when the comment was written ("C5", "pad 3 of U1"): shown when it is gone. */
  name: string;
  /** Its net: a trace that is routed again leaves its comment on the net. */
  net?: string;
  /** Where on the object: from its own origin, in its own axes, on its own side; or how far along a line (0 – 1). */
  at?: Vec2;
  along?: number;
  /** Side of the board `at` was taken on. */
  back?: boolean;
}

export interface CommentPlace {
  space: CommentSpace;
  sheet?: string;
  x: number;
  y: number;
}
export interface ThreadState {
  /** Where the pin stands, at most one per space; the first is the space it was written in. */
  places: CommentPlace[];
  /** What it holds on to: its objects, only their net any more, nothing of what it had, or a point from the start. */
  attached: 'objects' | 'net' | 'none' | 'point';
  /** Objects that are still there, with today's names; and the names of those that are gone. */
  objects: { uid: string; name: string }[];
  gone: string[];
}

export function commentsContainer(doc: Doc): DocNode | undefined {
  for (const c of doc.nodes.get(doc.rootId)?.children ?? []) {
    const n = doc.nodes.get(c);
    if (n?.type === 'container' && n.name === COMMENTS_CONTAINER) return n;
  }
  return undefined;
}

/** Give a document its place for comments, if it has none. */
export function commentsContainerOps(doc: Doc): Op[] {
  if (commentsContainer(doc)) return [];
  return [{ op: 'add', parent: doc.rootId, index: doc.nodes.get(doc.rootId)!.children.length, tree: { nodes: [{ uid: newUid('comments'), type: 'container', name: COMMENTS_CONTAINER, props: {}, rules: [], parent: doc.rootId, children: [] }] } }];
}

export function commentThreads(doc: Doc): DocNode[] {
  return (commentsContainer(doc)?.children ?? []).map((u) => doc.nodes.get(u)!).filter((n) => n?.type === 'comment');
}
export const commentReplies = (doc: Doc, thread: DocNode): DocNode[] => thread.children.map((u) => doc.nodes.get(u)!).filter((n) => n?.type === 'comment');

export function anchorsOf(thread: DocNode): CommentAnchor[] {
  const a = thread.data?.anchors;
  return Array.isArray(a) ? (a as CommentAnchor[]).filter((x) => x && typeof x.uid === 'string') : [];
}

const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);
const num = (v: PropValue | undefined): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const SCHEMATIC = new Set<DocNode['type']>(['schematic', 'sheet', 'block', 'sheetPin', 'symbol', 'pin', 'wire', 'label', 'junction', 'noconnect', 'note', 'groupBox', 'bus', 'busEntry']);
/** What a comment can hold on to. */
const NOT_ANCHORS = new Set<DocNode['type']>(['root', 'layout', 'container', 'schematic', 'sheet', 'comment', 'footprint']);
export const canComment = (n: DocNode | undefined): n is DocNode => !!n && !NOT_ANCHORS.has(n.type);
export const refOf = (sym: DocNode): string => String(sym.props.ref ?? sym.name);

const WORDS: Partial<Record<DocNode['type'], string>> = {
  fill: 'copper area', zone: 'keep-out area', text: 'text', line: 'line', arc: 'arc', circle: 'circle', polygon: 'polygon', rectangle: 'rectangle', dimension: 'dimension', image: 'picture',
  group: 'group', block: 'sheet block', sheetPin: 'sheet pin', label: 'label', junction: 'junction', noconnect: 'no-connect mark', note: 'note', groupBox: 'frame', bus: 'bus', busEntry: 'bus entry',
};

/** Places and names for the comments of one document as it is now. Make a new one after a change. */
export class CommentView {
  private doc: Doc;
  private engine: StyleEngine;
  private copper: string[];
  private nl: Netlist | null = null;
  private bySch: Map<string, string> | null = null;
  constructor(doc: Doc, engine: StyleEngine, copper: string[] = []) {
    this.doc = doc;
    this.engine = engine;
    this.copper = copper;
  }

  private get netlist(): Netlist {
    return (this.nl ??= extractNetlist(this.doc, this.engine));
  }
  private get(uid: string, rule: string): unknown {
    return this.engine.get(uid, rule)?.value;
  }

  /** The net of an object, on the board or in the schematic. */
  netOf(n: DocNode): string | null {
    if (n.type === 'net') return n.name;
    if (!SCHEMATIC.has(n.type)) return n.type === 'element' ? null : netNameOf(this.doc, n);
    if (n.type === 'pin') {
      const sym = n.parent ? this.doc.nodes.get(n.parent) : undefined;
      return sym ? (this.netlist.byPin.get(`${refOf(sym)}.${String(n.props.number ?? n.name)}`) ?? null) : null;
    }
    if (!['wire', 'label', 'junction', 'sheetPin'].includes(n.type)) return null;
    if (!this.bySch) {
      this.bySch = new Map();
      for (const net of this.netlist.nets) for (const u of net.items) this.bySch.set(u, net.name);
    }
    return this.bySch.get(n.uid) ?? null;
  }

  describe(n: DocNode): string {
    const inside = elementOf(this.doc, n);
    if (n.type === 'element') return n.name || 'part';
    if (n.type === 'symbol') return refOf(n) || 'part';
    if (n.type === 'pad') return `pad ${String(n.props.number ?? n.name)}${inside ? ` of ${inside.name}` : ''}`;
    if (n.type === 'pin') {
      const sym = n.parent ? this.doc.nodes.get(n.parent) : undefined;
      const [no, name] = [String(n.props.number ?? ''), n.name];
      return `pin ${no || name}${name && no && name !== no && name !== '~' ? ` (${name})` : ''}${sym ? ` of ${refOf(sym)}` : ''}`;
    }
    const net = this.netOf(n);
    if (n.type === 'net') return `net ${n.name}`;
    if (n.type === 'trace') return `trace${net ? ` of ${net}` : ''} on ${String(this.get(n.uid, 'layer') ?? '?')}`;
    if (n.type === 'via') return `via${net ? ` of ${net}` : ''}`;
    if (n.type === 'wire') return `wire${net ? ` of ${net}` : ''}`;
    if (n.type === 'fill') return `copper area${net ? ` of ${net}` : ''}`;
    const word = WORDS[n.type] ?? n.type;
    const said = ['text', 'label', 'group', 'block', 'note', 'groupBox', 'bus'].includes(n.type) ? String(n.props.text ?? n.name ?? '') : '';
    return `${word}${said ? ` "${said.length > 40 ? `${said.slice(0, 39)}…` : said}"` : ''}${inside ? ` of ${inside.name}` : ''}`;
  }

  private ends(n: DocNode): [Vec2, Vec2] | null {
    if (!['trace', 'wire', 'line', 'bus', 'dimension', 'busEntry'].includes(n.type)) return null;
    const [a, b] = [vec(this.get(n.uid, 'start')), vec(this.get(n.uid, 'end'))];
    if (!a || !b) return null;
    const f = frameOf(this.doc, this.engine, n);
    return [toWorld(f, a), toWorld(f, b)];
  }
  private origin(n: DocNode): Vec2 | null {
    if (n.type === 'pad') return padGeom(this.doc, this.engine, n, this.copper)?.center ?? null;
    if (n.type === 'pin') return pinPoint(this.doc, this.engine, n);
    const f = frameOf(this.doc, this.engine, n);
    for (const k of ['position', 'center', 'start']) {
      const p = vec(this.get(n.uid, k));
      if (p) return toWorld(f, p);
    }
    const pts = this.get(n.uid, 'points');
    if (Array.isArray(pts) && pts.length) {
      const ps = pts as Vec2[];
      return toWorld(f, { x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length });
    }
    if (n.type === 'group') {
      const all = n.children.map((u) => this.doc.nodes.get(u)).flatMap((c) => (c ? [this.origin(c)] : [])).filter((p): p is Vec2 => !!p);
      return all.length ? { x: all.reduce((s, p) => s + p.x, 0) / all.length, y: all.reduce((s, p) => s + p.y, 0) / all.length } : null;
    }
    return null;
  }
  private back = (n: DocNode) => this.get(n.uid, 'side') === 'bottom';

  /** Take hold of an object; `p` is where it was pointed at. */
  anchor(n: DocNode, p?: Vec2): CommentAnchor {
    const net = this.netOf(n);
    const base: CommentAnchor = { uid: n.uid, type: n.type, name: this.describe(n), ...(net ? { net } : {}) };
    if (!p || n.type === 'net') return base;
    const line = this.ends(n);
    if (line) {
      const [a, b] = line;
      const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      return { ...base, along: l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2)) : 0 };
    }
    if (n.type === 'element') return { ...base, at: toLocal(this.partFrame(n), p), back: this.back(n) };
    if (n.type === 'symbol') {
      const f = symbolFrame(this.engine, n.uid);
      const [ex, ey] = [symToSheet({ ...f, origin: { x: 0, y: 0 } }, { x: 1, y: 0 }), symToSheet({ ...f, origin: { x: 0, y: 0 } }, { x: 0, y: 1 })];
      const d = { x: p.x - f.origin.x, y: p.y - f.origin.y };
      return { ...base, at: { x: d.x * ex.x + d.y * ex.y, y: d.x * ey.x + d.y * ey.y } };
    }
    if (n.type === 'pad' || n.type === 'pin' || n.type === 'via') return base;
    const o = this.origin(n);
    return o ? { ...base, at: { x: p.x - o.x, y: p.y - o.y } } : base;
  }
  private partFrame(n: DocNode) {
    return { origin: vec(this.get(n.uid, 'position')) ?? { x: 0, y: 0 }, rot: num(this.get(n.uid, 'rotation') as PropValue), elementUid: n.uid };
  }

  private placeOn(n: DocNode, a: CommentAnchor | null): CommentPlace | null {
    const sch = SCHEMATIC.has(n.type);
    const sheet = sch ? sheetOf(this.doc, n)?.uid : undefined;
    if (sch && !sheet) return null;
    const out = (p: Vec2 | null): CommentPlace | null => (p ? { space: sch ? 'schematic' : 'layout', ...(sheet ? { sheet } : {}), x: p.x, y: p.y } : null);
    const line = this.ends(n);
    if (line) {
      const t = a?.along ?? 0.5;
      return out({ x: line[0].x + (line[1].x - line[0].x) * t, y: line[0].y + (line[1].y - line[0].y) * t });
    }
    if (n.type === 'element') {
      const at = a?.at ?? { x: 0, y: 0 };
      // The other side shows a part mirrored top to bottom in its own axes.
      return out(toWorld(this.partFrame(n), a?.at && !!a.back !== this.back(n) ? { x: at.x, y: -at.y } : at));
    }
    if (n.type === 'symbol') return out(symToSheet(symbolFrame(this.engine, n.uid), a?.at ?? { x: 0, y: 0 }));
    const o = this.origin(n);
    return out(o ? { x: o.x + (a?.at?.x ?? 0), y: o.y + (a?.at?.y ?? 0) } : null);
  }

  /** The same thing on the other side of the project: a part's symbol, a pad's pin, and back. */
  private counterpart(n: DocNode): DocNode | null {
    const partOf = (ref: string, type: 'symbol' | 'element') => {
      for (const x of this.doc.nodes.values()) if (x.type === type && (type === 'symbol' ? refOf(x) : x.name) === ref) return x;
      return null;
    };
    if (n.type === 'element') return partOf(n.name, 'symbol');
    if (n.type === 'symbol') return partOf(refOf(n), 'element');
    if (n.type !== 'pad' && n.type !== 'pin') return null;
    const owner = n.type === 'pad' ? elementOf(this.doc, n) : n.parent ? this.doc.nodes.get(n.parent) : undefined;
    if (!owner) return null;
    const [ref, no] = [n.type === 'pad' ? owner.name : refOf(owner), String(n.props.number ?? n.name)];
    for (const x of this.doc.nodes.values()) {
      if (x.type !== (n.type === 'pad' ? 'pin' : 'pad') || String(x.props.number ?? x.name) !== no || !x.parent) continue;
      const o = this.doc.nodes.get(x.parent);
      if (o && (o.type === 'symbol' ? refOf(o) : o.name) === ref) return x;
    }
    return null;
  }

  /** The point of a net nearest to `near` in one space, or its first one. */
  private placeOnNet(net: string, space: CommentSpace, near: CommentPlace): CommentPlace | null {
    const found: CommentPlace[] = [];
    if (space === 'layout') {
      for (const n of this.doc.nodes.values()) {
        if ((n.type !== 'trace' && n.type !== 'via' && n.type !== 'pad') || netNameOf(this.doc, n) !== net) continue;
        const line = near.space === 'layout' ? this.ends(n) : null;
        const p = this.placeOn(n, line ? this.anchor(n, near) : null);
        if (p) found.push(p);
      }
    } else
      for (const u of this.netlist.nets.find((x) => x.name === net)?.items ?? []) {
        const n = this.doc.nodes.get(u);
        const p = n ? this.placeOn(n, near.space === 'schematic' && n.type === 'wire' ? this.anchor(n, near) : null) : null;
        if (p) found.push(p);
      }
    if (near.space !== space) return found[0] ?? null;
    const same = found.filter((p) => p.sheet === near.sheet);
    return (same.length ? same : found).reduce<CommentPlace | null>((b, p) => (!b || dist(p, near) < dist(b, near) ? p : b), null);
  }

  state(thread: DocNode): ThreadState {
    const space: CommentSpace = thread.props.space === 'schematic' ? 'schematic' : 'layout';
    const written: CommentPlace = { space, ...(typeof thread.props.sheet === 'string' ? { sheet: thread.props.sheet } : {}), x: num(thread.props.x), y: num(thread.props.y) };
    const anchors = anchorsOf(thread);
    if (!anchors.length) return { places: [written], attached: 'point', objects: [], gone: [] };
    const objects: ThreadState['objects'] = [];
    const gone: string[] = [];
    const places = new Map<CommentSpace, CommentPlace>();
    const put = (p: CommentPlace | null | undefined) => p && !places.has(p.space) && places.set(p.space, p);
    for (const a of anchors) {
      const n = this.doc.nodes.get(a.uid);
      if (!n) {
        gone.push(a.name);
        continue;
      }
      objects.push({ uid: n.uid, name: this.describe(n) });
      if (n.type !== 'net') put(this.placeOn(n, a));
    }
    const other: CommentSpace = space === 'layout' ? 'schematic' : 'layout';
    for (const a of anchors) {
      const n = this.doc.nodes.get(a.uid);
      const twin = n && this.counterpart(n);
      if (twin) put(this.placeOn(twin, null));
    }
    let attached: ThreadState['attached'] = objects.length ? 'objects' : 'none';
    for (const a of anchors) {
      const n = this.doc.nodes.get(a.uid);
      const net = n ? this.netOf(n) : a.net;
      // What hangs on a part follows the part; copper and wires stand for their net.
      if (!net || ['pad', 'pin'].includes(a.type)) continue;
      const here = this.placeOnNet(net, space, written);
      const there = this.placeOnNet(net, other, written);
      if (!n && attached === 'none' && (here || there)) attached = 'net';
      if (n || attached === 'net') (put(here), put(there));
    }
    if (!places.has(space) && !places.has(other)) places.set(space, written);
    return { places: [...places.values()].sort((a, b) => Number(b.space === space) - Number(a.space === space)), attached, objects, gone };
  }
}

export interface CommentText {
  text: string;
  author: string;
  color?: string;
  /** The writer's role: only an editor's words start work of an agent (docs/10, E2). None: written before this was kept. */
  role?: 'edit' | 'comment';
  /** Written by an agent. */
  agent?: boolean;
}

const textNode = (t: CommentText, parent: string, more: Record<string, PropValue> = {}, data?: Record<string, unknown>): DocNode => ({
  uid: newUid('cm'), type: 'comment', name: '',
  props: { text: t.text, author: t.author, ...(t.color ? { color: t.color } : {}), createdAt: new Date().toISOString(), ...(t.role ? { role: t.role } : {}), ...(t.agent ? { agent: true } : {}), ...more },
  rules: [], parent, children: [], ...(data ? { data } : {}),
});

/** A new thread at a place, about these objects. The document must have its Comments container. */
export function newThreadOps(doc: Doc, at: CommentPlace & { w?: number; h?: number }, anchors: CommentAnchor[], t: CommentText & { blocking?: boolean }): { uid: string; ops: Op[] } {
  const c = commentsContainer(doc);
  if (!c) throw new Error('This project has no place for comments yet.');
  const n = textNode(t, c.uid, { resolved: false, blocking: !!t.blocking, space: at.space, ...(at.sheet ? { sheet: at.sheet } : {}), x: at.x, y: at.y, ...(at.w && at.h ? { w: at.w, h: at.h } : {}) }, anchors.length ? { anchors } : undefined);
  return { uid: n.uid, ops: [{ op: 'add', parent: c.uid, index: c.children.length, tree: { nodes: [n] } }] };
}
export function replyOps(thread: DocNode, t: CommentText): { uid: string; ops: Op[] } {
  const n = textNode(t, thread.uid);
  return { uid: n.uid, ops: [{ op: 'add', parent: thread.uid, index: thread.children.length, tree: { nodes: [n] } }] };
}
/** Hold on to other objects from now on (none: the thread becomes a point where it stands). */
export function attachOps(thread: DocNode, at: CommentPlace, anchors: CommentAnchor[]): Op[] {
  return [
    { op: 'setData', uid: thread.uid, key: 'anchors', value: anchors.length ? anchors : null },
    { op: 'setProp', uid: thread.uid, key: 'space', value: at.space },
    { op: 'setProp', uid: thread.uid, key: 'sheet', value: at.sheet ?? null },
    { op: 'setProp', uid: thread.uid, key: 'x', value: at.x },
    { op: 'setProp', uid: thread.uid, key: 'y', value: at.y },
  ];
}

/** What an agent may set on a thread that is not its own: that it answered, and where an object last stood. */
const AGENT_PROPS = new Set(['answered', 'space', 'sheet', 'x', 'y']);
/**
 * Why an agent may not apply `ops`, or null (docs/10, E2): it writes comments as an agent and may change or remove
 * those, but it never settles a thread, and never touches what a person wrote, whichever tool it uses.
 */
export function agentOpsAllowed(doc: Doc, ops: Op[]): string | null {
  const own = new Set<string>();
  const holds = (uid: string): boolean => {
    const n = doc.nodes.get(uid);
    return !!n && ((n.type === 'comment' && (!n.props.agent || !!n.props.resolved)) || (n.type === 'container' && n.name === COMMENTS_CONTAINER) || n.children.some(holds));
  };
  for (const op of ops) {
    if (op.op === 'add') {
      for (const n of op.tree.nodes) {
        if (n.type !== 'comment') continue;
        if (n.props.agent !== true || n.props.role) return 'A comment of an agent has to say so.';
        if (n.props.resolved) return 'Only a person resolves a comment.';
        own.add(n.uid);
      }
      continue;
    }
    if (op.op === 'remove') {
      if (holds(op.uid)) return 'Only a person removes the comments of people, and comments a person resolved.';
      continue;
    }
    if (!('uid' in op)) continue;
    const n = doc.nodes.get(op.uid);
    if (op.op === 'setData' && op.key === 'reasons') {
      const why = agentReasonsAllowed(reasonsOf(n), op.value);
      if (why) return why;
      continue;
    }
    if (n?.type !== 'comment' && !own.has(op.uid)) continue;
    if (op.op === 'setProp' && op.key === 'resolved') return 'Only a person resolves a comment. Mark it answered with reply_comment.';
    if (op.op === 'setProp' && (op.key === 'agent' || op.key === 'role' || op.key === 'author')) return 'Who wrote a comment cannot be changed.';
    if (op.op === 'setProp' && AGENT_PROPS.has(op.key)) continue;
    // What a person decided about a finding of the review is kept there (docs/10, E7).
    if (op.op === 'setData' && op.key === 'finding' && !own.has(op.uid)) return 'The mark of a finding cannot be changed.';
    if (!own.has(op.uid) && !n?.props.agent) return 'An agent changes only its own comments.';
  }
  return null;
}

/**
 * Before objects go away, the threads on them note where they stood: that is where they stay. Called by History
 * with every change, so that it holds for the editor, the tools and an agent alike, and is undone with the change.
 */
export function keepPlacesOps(doc: Doc, ops: Op[]): Op[] {
  if (!ops.some((o) => o.op === 'remove')) return [];
  const threads = commentThreads(doc).filter((t) => anchorsOf(t).length);
  if (!threads.length) return [];
  const gone = new Set<string>();
  const mark = (u: string) => {
    gone.add(u);
    doc.nodes.get(u)?.children.forEach(mark);
  };
  for (const o of ops) if (o.op === 'remove') mark(o.uid);
  const hit = threads.filter((t) => !gone.has(t.uid) && anchorsOf(t).some((a) => gone.has(a.uid)));
  if (!hit.length) return [];
  const view = new CommentView(doc, new StyleEngine(doc));
  return hit.flatMap((t): Op[] => {
    const p = view.state(t).places[0]!;
    const set = (key: string, value: PropValue | null): Op[] => ((t.props[key] ?? null) === value ? [] : [{ op: 'setProp', uid: t.uid, key, value }]);
    return p.space === (t.props.space ?? 'layout') ? [...set('x', p.x), ...set('y', p.y), ...set('sheet', p.sheet ?? null)] : [];
  });
}
