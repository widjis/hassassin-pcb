/**
 * Putting silkscreen texts where they can be read (docs/10-agent-eyes.md): each text the DRC reports as hidden goes to
 * the nearest free spot, clear of courtyards, pads, holes, other silkscreen and the board edge. A label that stands
 * away from its part, or names its poles wrongly, goes back beside it (labels.ts).
 */
import { componentExtent } from './autoplace.ts';
import type { Op } from './commands.ts';
import { boardOutline, collectCopper } from './copper.ts';
import { courtyards, hiddenTextChecks, silkItems } from './drcChecks.ts';
import { frameOf, toLocal, toWorld } from './frames.ts';
import { distToSegment, pointInPolygon, type BBox } from './geom.ts';
import { bodyBox, boxDistance, LABEL_NEAR, labelChecks, labelOwners, labelWords, poleMarks, polesOf, type Poles } from './labels.ts';
import { newUid, type Doc, type DocNode, type RuleDecl, type Vec2 } from './model.ts';
import { groundNets } from './partKind.ts';
import { textStrokes } from './strokeFont.ts';
import type { StyleEngine } from './style.ts';

/** Room kept round a text (mm). */
const AIR = 0.25;
/** How far a text may go (mm); further off it no longer says what it is about. */
const REACH = 15;
/** The same for a text of a part, its reference above all: it has to stay beside its part. */
const PART_REACH = 3;
const STEP = 0.5;
/** Grid for a label beside its part, and the room round it there. */
const FINE = 0.25;
const TIGHT = 0.15;
/** Between a pole mark and the name, or "- PV" reads as one word. */
const APART = 1.5;

export interface TextMove {
  uid: string;
  text: string;
  from: Vec2;
  to: Vec2;
  /** The part it is a label of. */
  part?: string;
}

export function planTidyTexts(doc: Doc, engine: StyleEngine, copper: string[], opts: { poles?: boolean } = {}): { ops: Op[]; moved: TextMove[]; noRoom: string[] } {
  const ops: Op[] = [];
  const moved: TextMove[] = [];
  const noRoom: string[] = [];
  const owners = labelOwners(doc, engine);
  const ground = groundNets(doc);
  const off = new Set(labelChecks(doc, engine, copper).map((v) => v.uids[0]!));
  /** Labels whose + and - go to the poles, each as a text of its own. */
  const split = new Map<string, Poles>();
  for (const [uid, el] of owners) {
    const poles = polesOf(doc, engine, el, copper, ground);
    const marks = poles ? poleMarks(doc, engine, doc.nodes.get(uid)!, poles) : 'none';
    if (marks === 'reversed' || (marks === 'across' && opts.poles)) split.set(uid, poles!), off.add(uid);
  }
  const hidden = [...new Set([...off, ...hiddenTextChecks(doc, engine).map((v) => v.uids[0]!)])].filter((u) => !doc.nodes.get(u)?.props.locked);
  const outline = boardOutline(doc, engine).loops[0];
  if (!hidden.length || !outline) return { ops, moved, noRoom };
  const silk = silkItems(doc, engine);
  const bodies = courtyards(doc, engine);
  const pads = collectCopper(doc, engine, copper).filter((s) => s.kind === 'pad');
  const holes: BBox[] = [...doc.nodes.values()].filter((n) => n.type === 'element' && !bodies.some((b) => b.el === n.uid)).map((n) => {
    const e = componentExtent(doc, engine, n, copper);
    const at = frameOf(doc, engine, doc.nodes.get(n.children[0] ?? '') ?? n).origin;
    return { minX: at.x + e.minX, minY: at.y + e.minY, maxX: at.x + e.maxX, maxY: at.y + e.maxY };
  });
  const placed = new Map<string, BBox>();
  /** A label goes beside its own part, its + and - beside their poles; all of it or nothing. */
  const placeLabel = (n: DocNode, el: DocNode, free: (d: Vec2, box: BBox, air?: number) => boolean): boolean => {
    const body = bodyBox(doc, engine, el, copper);
    const mid = { x: (body.minX + body.maxX) / 2, y: (body.minY + body.maxY) / 2 };
    const text = String(engine.get(n.uid, 'text')?.value ?? n.name);
    const size = Number(engine.get(n.uid, 'fontSize')?.value ?? 1) || 1;
    const width = Number(engine.get(n.uid, 'strokeWidth')?.value ?? 0.15) || size * 0.15;
    const layer = String(engine.get(n.uid, 'layer')?.value ?? 'F.SilkS');
    const rot = Number(engine.get(n.uid, 'rotation')?.value ?? 0) || 0;
    /** Box of a text whose position is 0, 0. */
    const boxAt0 = (s: string, h: number, turn: number): BBox => {
      const j = engine.get(n.uid, 'justify')?.value;
      const pts = textStrokes(s, { pos: { x: 0, y: 0 }, size: h, rot: turn, justify: h === size && (j === 'left' || j === 'right') ? j : 'center', mirror: layer.startsWith('B.'), upright: false }).flat();
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      return { minX: Math.min(...xs) - width / 2, minY: Math.min(...ys) - width / 2, maxX: Math.max(...xs) + width / 2, maxY: Math.max(...ys) + width / 2 };
    };
    const seek = (box: BBox, score: (b: BBox, c: Vec2) => number | null, taken: BBox[], apart = AIR): { at: Vec2; box: BBox } | null => {
      const half = { x: (box.maxX - box.minX) / 2, y: (box.maxY - box.minY) / 2 };
      const off = { x: (box.maxX + box.minX) / 2, y: (box.maxY + box.minY) / 2 };
      const nx = Math.ceil(((body.maxX - body.minX) / 2 + half.x + LABEL_NEAR) / FINE), ny = Math.ceil(((body.maxY - body.minY) / 2 + half.y + LABEL_NEAR) / FINE);
      let best: { at: Vec2; box: BBox; s: number } | null = null;
      for (let i = -nx; i <= nx; i++) for (let j = -ny; j <= ny; j++) {
        const c = { x: mid.x + i * FINE, y: mid.y + j * FINE };
        const at = { x: c.x - off.x, y: c.y - off.y };
        const b = { minX: c.x - half.x, minY: c.y - half.y, maxX: c.x + half.x, maxY: c.y + half.y };
        const s = score(b, c);
        if (s === null || s >= (best?.s ?? Infinity) || taken.some((o) => boxDistance(o, b) < apart) || !free(at, box, TIGHT)) continue;
        best = { at, box: b, s };
      }
      return best;
    };
    const rivals = [...doc.nodes.values()].filter((e) => e.type === 'element' && e !== el && e.children.filter((u) => doc.nodes.get(u)?.type === 'pad').length > 1).map((e) => bodyBox(doc, engine, e, copper));
    const taken: BBox[] = [];
    const set = (name: string, value: RuleDecl['value']): Op => ({ op: 'setRule', uid: n.uid, name, decl: { name, value } });
    const round = (p: Vec2) => ({ x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4 });
    const own: Op[] = [];
    let name = text;
    const poles = split.get(n.uid);
    if (poles) {
      const h = Math.max(size, 1.2);
      for (const [mark, pole, not] of [['+', poles.plus, poles.minus], ['-', poles.minus, poles.plus]] as const) {
        const spot = seek(boxAt0(mark, h, 0), (b, c) => {
          const d = Math.hypot(c.x - pole.x, c.y - pole.y);
          return boxDistance(b, body) <= 1.5 && d < Math.hypot(c.x - not.x, c.y - not.y) - 1 ? d : null;
        }, taken);
        if (!spot) return false;
        taken.push(spot.box);
        const uid = newUid('tx');
        own.push({ op: 'add', parent: n.parent!, index: 0, tree: { nodes: [{ uid, type: 'text', name: mark, props: { labelFor: el.name }, parent: n.parent, children: [], rules: [{ name: 'position', value: round(spot.at) }, { name: 'text', value: mark }, { name: 'layer', value: layer }, { name: 'fontSize', value: h }, { name: 'strokeWidth', value: Math.max(width, 0.2) }] }] } });
      }
      name = labelWords(text).join(' ');
      if (!name) return false;
      own.push(set('text', name), { op: 'setProp', uid: n.uid, key: 'labelFor', value: el.name });
    }
    const beside = (turn: number) => seek(boxAt0(name, size, turn), (b, c) => {
      const gap = boxDistance(b, body);
      return gap > LABEL_NEAR || rivals.some((r) => boxDistance(b, r) < gap - 0.4) ? null : gap + 0.1 * Math.hypot(c.x - mid.x, c.y - mid.y);
    }, taken, APART);
    // Where it does not fit as it is, turned by 90°.
    const turned = rot % 180 ? 0 : 90;
    const asIs = beside(rot);
    const spot = asIs ?? beside(turned);
    if (!spot) return false;
    ops.push(...own, ...(asIs ? [] : [set('rotation', turned)]), set('position', round(spot.at)));
    [...taken, spot.box].forEach((b, i) => placed.set(`${n.uid}/${i}`, b));
    moved.push({ uid: n.uid, text: name === text ? text : `${name} + -`, part: el.name, from: engine.get(n.uid, 'position')!.value as Vec2, to: spot.at });
    return true;
  };
  // Marks of poles first: they have one place each.
  for (const uid of [...hidden].sort((a, b) => Number(split.has(b)) - Number(split.has(a)))) {
    const own = silk.find((s) => s.uid === uid);
    const n = doc.nodes.get(uid)!;
    const at = engine.get(uid, 'position')?.value as Vec2 | undefined;
    if (!own || !at) continue;
    const back = own.layer.startsWith('B.');
    const side = back ? copper[copper.length - 1] : copper[0];
    const inWay: BBox[] = [
      ...bodies.filter((b) => b.layer.startsWith('B.') === back).map((b) => b.box),
      ...pads.filter((s) => s.layer === side || s.layer === '__npth').map((s) => s.box),
      ...holes,
      ...silk.filter((s) => s.uid !== uid && s.layer === own.layer && !placed.has(s.uid) && !hidden.includes(s.uid)).map((s) => s.box),
      ...placed.values(),
    ];
    const free = (d: Vec2, box = own.box, air = AIR): boolean => {
      const b = { minX: box.minX + d.x - air, minY: box.minY + d.y - air, maxX: box.maxX + d.x + air, maxY: box.maxY + d.y + air };
      const corners = [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }];
      if (!corners.every((c) => pointInPolygon(c, outline) && outline.every((q, i) => distToSegment(c, q, outline[(i + 1) % outline.length]!) >= AIR))) return false;
      return !inWay.some((o) => b.minX < o.maxX && o.minX < b.maxX && b.minY < o.maxY && o.minY < b.maxY);
    };
    const owner = owners.get(uid);
    if (owner) {
      const got = placeLabel(n, owner, free);
      if (!got) noRoom.push(String(engine.get(uid, 'text')?.value ?? n.name));
      continue;
    }
    let best: { d: Vec2; r: number } | null = null;
    const reach = doc.nodes.get(n.parent ?? '')?.type === 'element' ? PART_REACH : REACH;
    const k = Math.round(reach / STEP);
    for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) {
      const d = { x: i * STEP, y: j * STEP };
      const r = Math.hypot(d.x, d.y);
      if (r <= reach && r < (best?.r ?? Infinity) && free(d)) best = { d, r };
    }
    const text = String(engine.get(uid, 'text')?.value ?? n.name);
    if (!best) {
      noRoom.push(text);
      continue;
    }
    const { d } = best;
    const f = frameOf(doc, engine, n);
    const from = toWorld(f, at);
    const to = { x: from.x + d.x, y: from.y + d.y };
    placed.set(uid, { minX: own.box.minX + d.x, minY: own.box.minY + d.y, maxX: own.box.maxX + d.x, maxY: own.box.maxY + d.y });
    const local = toLocal(f, to);
    ops.push({ op: 'setRule', uid, name: 'position', decl: { name: 'position', value: { x: Math.round(local.x * 1e4) / 1e4, y: Math.round(local.y * 1e4) / 1e4 } } });
    moved.push({ uid, text, from, to });
  }
  return { ops, moved, noRoom };
}
