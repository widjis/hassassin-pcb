/**
 * Moving silkscreen texts out from under parts (docs/10-agent-eyes.md): each text the DRC reports as hidden goes to
 * the nearest free spot, clear of courtyards, pads, holes, other silkscreen and the board edge.
 */
import { componentExtent } from './autoplace.ts';
import type { Op } from './commands.ts';
import { boardOutline, collectCopper } from './copper.ts';
import { courtyards, hiddenTextChecks, silkItems } from './drcChecks.ts';
import { frameOf, toLocal, toWorld } from './frames.ts';
import { distToSegment, pointInPolygon, type BBox } from './geom.ts';
import type { Doc, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';

/** Room kept round a text (mm). */
const AIR = 0.25;
/** How far a text may go (mm); further off it no longer says what it is about. */
const REACH = 15;
/** The same for a text of a part, its reference above all: it has to stay beside its part. */
const PART_REACH = 3;
const STEP = 0.5;

export interface TextMove {
  uid: string;
  text: string;
  from: Vec2;
  to: Vec2;
}

export function planTidyTexts(doc: Doc, engine: StyleEngine, copper: string[]): { ops: Op[]; moved: TextMove[]; noRoom: string[] } {
  const ops: Op[] = [];
  const moved: TextMove[] = [];
  const noRoom: string[] = [];
  const hidden = [...new Set(hiddenTextChecks(doc, engine).map((v) => v.uids[0]!))].filter((u) => !doc.nodes.get(u)?.props.locked);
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
  for (const uid of hidden) {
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
    const free = (d: Vec2): boolean => {
      const b = { minX: own.box.minX + d.x - AIR, minY: own.box.minY + d.y - AIR, maxX: own.box.maxX + d.x + AIR, maxY: own.box.maxY + d.y + AIR };
      const corners = [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }];
      if (!corners.every((c) => pointInPolygon(c, outline) && outline.every((q, i) => distToSegment(c, q, outline[(i + 1) % outline.length]!) >= AIR))) return false;
      return !inWay.some((o) => b.minX < o.maxX && o.minX < b.maxX && b.minY < o.maxY && o.minY < b.maxY);
    };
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
