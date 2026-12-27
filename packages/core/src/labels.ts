/**
 * Labels on the board and the part each one is about (docs/10-agent-eyes.md): "BAT 1+ 2-" beside the battery
 * terminal, "U2" beside U2. A label beside its part goes where the part goes; the DRC reports one that stands
 * away from its part or beside another, and one whose + and - are the wrong way round.
 */
import { componentExtent } from './autoplace.ts';
import type { Op } from './commands.ts';
import type { FoundViolation } from './drcChecks.ts';
import { padGeom } from './frames.ts';
import type { BBox } from './geom.ts';
import type { Doc, DocNode, Vec2 } from './model.ts';
import { groundNets } from './partKind.ts';
import { boardTextStrokes } from './strokeFont.ts';
import type { StyleEngine } from './style.ts';

/** A label further than this (mm) from the body of its part no longer stands beside it. */
export const LABEL_NEAR = 3;
const CONNECTS = /^(J|P|CN|CON|JP|TB)\d/i;
const PLUS = /^\d*\+\d*$/;
const MINUS = /^\d*[-−]\d*$/;

const words = (s: string) => s.toUpperCase().split(/[^A-Z0-9.]+/).filter(Boolean);
/** The words of a label without its pole marks ("1+", "-") and lone signs. */
export const labelWords = (text: string): string[] => text.split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w) && !PLUS.test(w) && !MINUS.test(w));

const boardTexts = (doc: Doc): DocNode[] => [...doc.nodes.values()].filter((n) => n.type === 'text' && doc.nodes.get(n.parent ?? '')?.type !== 'element');

/**
 * Which part each text of the board is about: its property `labelFor` (a reference, or "none"), else the one
 * reference it names, else the one connector whose value or nets have all its words. Anything less clear is no label.
 */
export function labelOwners(doc: Doc, engine: StyleEngine): Map<string, DocNode> {
  const out = new Map<string, DocNode>();
  const texts = boardTexts(doc);
  if (!texts.length) return out;
  const byRef = new Map([...doc.nodes.values()].filter((n) => n.type === 'element').map((n) => [n.name, n]));
  let connectors: { el: DocNode; words: Set<string> }[] | null = null;
  for (const t of texts) {
    const said = t.props.labelFor;
    if (typeof said === 'string' && said) {
      const el = byRef.get(said);
      if (el) out.set(t.uid, el);
      continue;
    }
    if (!String(engine.get(t.uid, 'layer')?.value ?? '').endsWith('SilkS')) continue;
    const ws = labelWords(String(engine.get(t.uid, 'text')?.value ?? t.name));
    const named = new Set(ws.map((w) => byRef.get(w)).filter((x): x is DocNode => !!x));
    if (named.size === 1) out.set(t.uid, [...named][0]!);
    if (named.size || !ws.some((w) => /[A-Za-z]{2}/.test(w))) continue;
    connectors ??= [...byRef.values()].filter((e) => CONNECTS.test(e.name)).map((el) => ({
      el,
      words: new Set([...words(String(el.props.Value ?? el.props.value ?? '')), ...el.children.flatMap((u) => words(String(doc.nodes.get(u)?.props.net ?? '').split('/').pop() ?? ''))]),
    }));
    const need = ws.flatMap(words);
    const fit = connectors.filter((c) => need.every((w) => c.words.has(w)));
    if (fit.length === 1) out.set(t.uid, fit[0]!.el);
  }
  return out;
}

export const boxDistance = (a: BBox, b: BBox): number => Math.hypot(Math.max(0, a.minX - b.maxX, b.minX - a.maxX), Math.max(0, a.minY - b.maxY, b.minY - a.maxY));

export function bodyBox(doc: Doc, engine: StyleEngine, el: DocNode, copper: string[]): BBox {
  const e = componentExtent(doc, engine, el, copper);
  const at = (engine.get(el.uid, 'position')?.value as Vec2 | undefined) ?? { x: 0, y: 0 };
  return { minX: at.x + e.minX, minY: at.y + e.minY, maxX: at.x + e.maxX, maxY: at.y + e.maxY };
}

export function labelBox(doc: Doc, engine: StyleEngine, t: DocNode): BBox | null {
  const s = boardTextStrokes(doc, engine, t);
  const pts = s?.strokes.flat() ?? [];
  if (!s || !pts.length) return null;
  const w = s.width / 2;
  return { minX: Math.min(...pts.map((p) => p.x)) - w, minY: Math.min(...pts.map((p) => p.y)) - w, maxX: Math.max(...pts.map((p) => p.x)) + w, maxY: Math.max(...pts.map((p) => p.y)) + w };
}

export interface Poles {
  plus: Vec2;
  minus: Vec2;
}
/** The two poles of a connector with two pads, one of them on ground; null for any other part. */
export function polesOf(doc: Doc, engine: StyleEngine, el: DocNode, copper: string[], ground = groundNets(doc)): Poles | null {
  if (!CONNECTS.test(el.name)) return null;
  const pads = el.children.map((u) => doc.nodes.get(u)!).filter((n) => n?.type === 'pad' && n.props.net);
  if (pads.length !== 2) return null;
  const minus = pads.filter((p) => ground.has(String(p.props.net)));
  if (minus.length !== 1) return null;
  const mid = (n: DocNode): Vec2 | null => {
    const g = padGeom(doc, engine, n, copper);
    if (!g) return null;
    const xs = g.outline.map((p) => p.x), ys = g.outline.map((p) => p.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  };
  const a = mid(pads.find((p) => p !== minus[0])!), b = mid(minus[0]!);
  return a && b ? { plus: a, minus: b } : null;
}

/** How the + and - in a text lie against the poles: right, reversed, or across them, which tells nobody anything. */
export function poleMarks(doc: Doc, engine: StyleEngine, t: DocNode, poles: Poles): 'none' | 'right' | 'reversed' | 'across' {
  const ws = String(engine.get(t.uid, 'text')?.value ?? t.name).split(/\s+/);
  const p = ws.findIndex((w) => PLUS.test(w)), m = ws.findIndex((w) => MINUS.test(w));
  const d = { x: poles.minus.x - poles.plus.x, y: poles.minus.y - poles.plus.y };
  if (p >= 0 !== m >= 0) {
    // One mark by itself: it belongs to the pole it is nearer to.
    if (ws.filter(Boolean).length !== 1) return 'none';
    const b = labelBox(doc, engine, t);
    if (!b) return 'none';
    const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
    const near = (q: Vec2) => Math.hypot(q.x - c.x, q.y - c.y);
    return near(poles.plus) < near(poles.minus) === p >= 0 ? 'right' : 'reversed';
  }
  if (p < 0) return 'none';
  const rot = ((Number(engine.get(t.uid, 'rotation')?.value ?? 0) || 0) * Math.PI) / 180;
  const flip = String(engine.get(t.uid, 'layer')?.value ?? '').startsWith('B.') ? -1 : 1;
  const u = { x: Math.cos(rot) * flip, y: -Math.sin(rot) };
  const along = d.x * u.x + d.y * u.y;
  if (Math.abs(along) < Math.abs(d.x * -u.y + d.y * u.x)) return 'across';
  return along > 0 === m > p ? 'right' : 'reversed';
}

/** Labels away from their part or nearer to another one, and + and - at the wrong poles. */
export function labelChecks(doc: Doc, engine: StyleEngine, copper: string[]): FoundViolation[] {
  const v: FoundViolation[] = [];
  const owners = labelOwners(doc, engine);
  if (!owners.size) return v;
  const ground = groundNets(doc);
  const padsOf = (el: DocNode) => el.children.filter((u) => doc.nodes.get(u)?.type === 'pad').length;
  const rivals = [...doc.nodes.values()].filter((n) => n.type === 'element' && (CONNECTS.test(n.name) || padsOf(n) > 2)).map((el) => ({ el, box: bodyBox(doc, engine, el, copper) }));
  for (const [uid, el] of owners) {
    const t = doc.nodes.get(uid)!;
    if (engine.get(uid, 'enabled')?.value === false) continue;
    const box = labelBox(doc, engine, t);
    const layer = String(engine.get(uid, 'layer')?.value ?? '');
    if (!box) continue;
    const text = String(engine.get(uid, 'text')?.value ?? t.name);
    const at = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
    const gap = boxDistance(box, bodyBox(doc, engine, el, copper));
    const other = rivals.filter((r) => r.el !== el).map((r) => ({ el: r.el, d: boxDistance(box, r.box) })).sort((a, b) => a.d - b.d)[0];
    const wrong = other && gap > 1 && other.d < gap - 0.5 ? other : null;
    if (wrong || gap > LABEL_NEAR)
      v.push({
        id: `labelAway:${uid}`, kind: 'labelAway', severity: 'warning', layer, at, uids: [uid, el.uid, ...(wrong ? [wrong.el.uid] : [])],
        message: `Label "${text}" is about ${el.name}, but stands ${gap.toFixed(1)} mm away from it${wrong ? `, beside ${wrong.el.name}` : ''}`,
      });
    const poles = polesOf(doc, engine, el, copper, ground);
    if (poles && poleMarks(doc, engine, t, poles) === 'reversed')
      v.push({ id: `labelPoles:${uid}`, kind: 'labelPoles', severity: 'error', layer, at, uids: [uid, el.uid], message: `Label "${text}" at ${el.name} has + and - the wrong way round: whoever wires it as printed connects it reversed` });
  }
  return v;
}

/** The text of a part that shows its reference on the silkscreen, hidden or not. */
export function referenceText(doc: Doc, engine: StyleEngine, el: DocNode): DocNode | undefined {
  return el.children
    .map((u) => doc.nodes.get(u)!)
    .find((n) => n?.type === 'text' && String(engine.get(n.uid, 'layer')?.value ?? '').endsWith('SilkS') && String(engine.get(n.uid, 'text')?.value ?? n.name) === el.name);
}

/** The thin line that leads from a part to its reference, where that stands off (arrangeLabels). */
export const leaderOf = (doc: Doc, el: DocNode): DocNode | undefined => el.children.map((u) => doc.nodes.get(u)!).find((n) => n?.type === 'line' && n.props.leader === true);

const letters = (ref: string) => /^[A-Za-z]*/.exec(ref)![0].toUpperCase();
/**
 * How much nearer (mm) a label stands to its own part than to the next part it could be about: one of the same
 * kind (C6 beside C19). Negative: it reads as the other one's.
 */
export function ownership(box: BBox, own: BBox, ref: string, others: { ref: string; box: BBox }[]): { margin: number; other?: string } {
  const gap = boxDistance(box, own);
  let best: { margin: number; other?: string } = { margin: Infinity };
  for (const o of others) {
    if (o.ref === ref || letters(o.ref) !== letters(ref)) continue;
    const margin = boxDistance(box, o.box) - gap;
    if (margin < best.margin) best = { margin, other: o.ref };
  }
  return best;
}

/** References on the silkscreen that stand nearer to another part of the same kind than to their own. */
export function referenceChecks(doc: Doc, engine: StyleEngine, copper: string[]): FoundViolation[] {
  const v: FoundViolation[] = [];
  const parts = [...doc.nodes.values()].filter((n) => n.type === 'element').map((el) => ({ el, ref: el.name, t: referenceText(doc, engine, el) }));
  const shown = parts.flatMap((p) => {
    const box = p.t ? labelBox(doc, engine, p.t) : null;
    return box ? [{ ...p, t: p.t!, label: box }] : [];
  });
  if (!shown.length) return v;
  const back = (el: DocNode) => String(engine.get(referenceText(doc, engine, el)?.uid ?? el.uid, 'layer')?.value ?? '').startsWith('B.');
  const boxes = parts.map((p) => ({ ref: p.ref, back: back(p.el), uid: p.el.uid, box: bodyBox(doc, engine, p.el, copper) }));
  for (const p of shown) {
    const layer = String(engine.get(p.t.uid, 'layer')?.value ?? '');
    const near = ownership(p.label, boxes.find((b) => b.uid === p.el.uid)!.box, p.ref, boxes.filter((b) => b.back === layer.startsWith('B.')));
    if (near.margin >= -0.05 || leaderOf(doc, p.el)) continue;
    v.push({
      id: `labelUnclear:${p.t.uid}`, kind: 'labelUnclear', severity: 'warning', layer, at: { x: (p.label.minX + p.label.maxX) / 2, y: (p.label.minY + p.label.maxY) / 2 },
      uids: [p.t.uid, p.el.uid], message: `"${p.ref}" stands nearer to ${near.other} than to ${p.ref} itself: it can be taken for the label of ${near.other}`,
    });
  }
  return v;
}

/** Moves of parts, with the labels that stand beside them: they go along unless the edit places them itself. */
export function withLabelsOps(doc: Doc, engine: StyleEngine, copper: string[], ops: Op[]): Op[] {
  const moves = new Map<string, Vec2>();
  for (const o of ops) if (o.op === 'setRule' && o.name === 'position' && o.decl && doc.nodes.get(o.uid)?.type === 'element') moves.set(o.uid, o.decl.value as Vec2);
  if (!moves.size) return ops;
  const own = new Set(ops.flatMap((o) => ('uid' in o ? [o.uid] : [])));
  const more: Op[] = [];
  for (const [uid, el] of labelOwners(doc, engine)) {
    const to = moves.get(el.uid);
    const from = engine.get(el.uid, 'position')?.value as Vec2 | undefined;
    const at = engine.get(uid, 'position')?.value as Vec2 | undefined;
    if (!to || !from || !at || own.has(uid) || doc.nodes.get(uid)!.props.locked) continue;
    const d = { x: to.x - from.x, y: to.y - from.y };
    if (!d.x && !d.y) continue;
    const box = labelBox(doc, engine, doc.nodes.get(uid)!);
    if (!box || boxDistance(box, bodyBox(doc, engine, el, copper)) > LABEL_NEAR) continue;
    const r = (n: number) => Math.round(n * 1e6) / 1e6;
    more.push({ op: 'setRule', uid, name: 'position', decl: { name: 'position', value: { x: r(at.x + d.x), y: r(at.y + d.y) } } });
  }
  return more.length ? [...ops, ...more] : ops;
}
