/**
 * Placed parts against their footprint in the library (docs/09, K16): what differs, and taking the library's
 * for chosen parts. The comparison looks at what an update would put on the board, so both always agree.
 */
import type { Op } from './commands.ts';
import { releaseAnchorsOps } from './dimensions.ts';
import { footprintText, rebuildPlacedOps } from './footprintEdit.ts';
import type { FootprintSpec } from './footprints.ts';
import { fpKey } from './parts.ts';
import type { Doc, DocNode, RuleValue, Vec2 } from './model.ts';
import { kicadModelPath, type ModelRef } from './models3d.ts';
import { partStatusOf, verificationOps } from './partStatus.ts';
import type { StyleEngine } from './style.ts';

export interface PlacedDifference {
  uid: string;
  ref: string;
  footprint: string;
  locked: boolean;
  /** What differs, in words; empty when the part is as in the library. */
  changes: string[];
  /** Pads, holes or no-pad areas differ, not only drawings or the 3D model. */
  electrical: boolean;
}

const EPS = 0.0015;
const near = (a: number, b: number) => Math.abs(a - b) < EPS;
const mm = (v: number) => String(+v.toFixed(3));
const isVec = (v: unknown): v is Vec2 => !!v && typeof v === 'object' && 'x' in v;
const rule = (n: DocNode, name: string): RuleValue | undefined => n.rules.find((r) => r.name === name)?.value as RuleValue | undefined;
const numberOf = (n: DocNode, name: string, d = 0) => (typeof rule(n, name) === 'number' ? (rule(n, name) as number) : d);
const pointOf = (n: DocNode, name: string): Vec2 => (isVec(rule(n, name)) ? (rule(n, name) as Vec2) : { x: 0, y: 0 });
const samePoint = (a: Vec2, b: Vec2) => near(a.x, b.x) && near(a.y, b.y);
/** The same corners, wherever the outline begins and whichever way it runs. */
const sameRing = (a: Vec2[], b: Vec2[]) => a.length === b.length && a.every((p) => b.some((q) => samePoint(p, q)));

function layersOf(n: DocNode, copper: string[]): string[] {
  const raw = (rule(n, 'layers') as string[] | undefined) ?? ['F.Cu'];
  return [...new Set(raw.flatMap((l) => (l === '*' || l === '*.Cu' ? copper : l === 'F&B.Cu' ? ['F.Cu', 'B.Cu'] : l.startsWith('*.') ? [`F${l.slice(1)}`, `B${l.slice(1)}`] : [l])))].sort();
}

function padShape(n: DocNode) {
  const shape = String(rule(n, 'padShape') ?? 'rect');
  let size = pointOf(n, 'size');
  let rot = ((numberOf(n, 'rotation') % 360) + 360) % 360;
  if (shape === 'circle') rot = 0;
  else if (['rect', 'roundrect', 'oval'].includes(shape)) {
    rot %= 180;
    if (rot >= 90 - 1e-6) ((size = { x: size.y, y: size.x }), (rot -= 90));
  }
  const h = rule(n, 'holeSize');
  const hole = typeof h === 'number' ? { x: h, y: h } : isVec(h) ? h : { x: 0, y: 0 };
  return { shape, size, rot, hole, type: String(rule(n, 'padType') ?? 'smd'), corner: shape === 'roundrect' ? numberOf(n, 'cornerRatio', 0.25) : 0, points: shape === 'custom' ? ((rule(n, 'points') as Vec2[] | undefined) ?? []) : [] };
}

function padChanges(a: DocNode, b: DocNode, copper: string[]): string[] {
  const [p, q] = [padShape(a), padShape(b)];
  const out: string[] = [];
  const size = (v: Vec2) => `${mm(v.x)} × ${mm(v.y)}`;
  if (p.type !== q.type) out.push(`kind ${p.type} → ${q.type}`);
  if (p.shape !== q.shape) out.push(`shape ${p.shape} → ${q.shape}`);
  if (!samePoint(p.size, q.size)) out.push(`size ${size(p.size)} → ${size(q.size)} mm`);
  if (!samePoint(pointOf(a, 'position'), pointOf(b, 'position'))) out.push('another place');
  if (Math.abs(p.rot - q.rot) > 0.05) out.push(`turned ${mm(p.rot)}° → ${mm(q.rot)}°`);
  if (!samePoint(p.hole, q.hole)) out.push(`hole ${size(p.hole)} → ${size(q.hole)} mm`);
  if (p.shape === q.shape && Math.abs(p.corner - q.corner) > 0.002) out.push(`corner ratio ${mm(p.corner)} → ${mm(q.corner)}`);
  if (p.shape === q.shape && !sameRing(p.points, q.points)) out.push('another outline');
  const [la, lb] = [layersOf(a, copper), layersOf(b, copper)];
  if (la.join() !== lb.join()) out.push(`layers ${la.join(' ')} → ${lb.join(' ')}`);
  for (const [k, name] of [['maskMargin', 'mask margin'], ['pasteMargin', 'paste margin'], ['pasteRatio', 'paste ratio']] as const) {
    const [x, y] = [rule(a, k), rule(b, k)];
    if (x !== y && !(typeof x === 'number' && typeof y === 'number' && near(x, y))) out.push(`${name} ${typeof x === 'number' ? mm(x) : 'none'} → ${typeof y === 'number' ? mm(y) : 'none'}`);
  }
  return out;
}

function sameDrawing(a: DocNode, b: DocNode, copper: string[]): boolean {
  if (a.type === 'zone' || b.type === 'zone') {
    const forbid = (n: DocNode) => ((rule(n, 'keepoutOf') as string[] | undefined) ?? []).slice().sort().join();
    return a.type === b.type && layersOf(a, copper).join() === layersOf(b, copper).join() && forbid(a) === forbid(b) && sameRing((rule(a, 'points') as Vec2[]) ?? [], (rule(b, 'points') as Vec2[]) ?? []);
  }
  if (rule(a, 'layer') !== rule(b, 'layer')) return false;
  if (a.type === 'text' || b.type === 'text') return a.type === b.type && String(rule(a, 'text') ?? a.name) === String(rule(b, 'text') ?? b.name) && samePoint(pointOf(a, 'position'), pointOf(b, 'position'));
  if (!near(numberOf(a, 'strokeWidth', 0.12), numberOf(b, 'strokeWidth', 0.12)) || !!rule(a, 'filled') !== !!rule(b, 'filled')) return false;
  const outline = (n: DocNode) => (n.type === 'polygon' || n.type === 'rectangle' ? ((rule(n, 'points') as Vec2[]) ?? []) : null);
  const [oa, ob] = [outline(a), outline(b)];
  if (oa || ob) return !!oa && !!ob && sameRing(oa, ob);
  if (a.type !== b.type) return false;
  if (a.type === 'circle') return samePoint(pointOf(a, 'center'), pointOf(b, 'center')) && near(numberOf(a, 'radius'), numberOf(b, 'radius'));
  const [s, e, t, f] = [pointOf(a, 'start'), pointOf(a, 'end'), pointOf(b, 'start'), pointOf(b, 'end')];
  if (a.type === 'arc' && !samePoint(pointOf(a, 'mid'), pointOf(b, 'mid'))) return false;
  return (samePoint(s, t) && samePoint(e, f)) || (samePoint(s, f) && samePoint(e, t));
}

const modelKey = (m: ModelRef) => JSON.stringify([(kicadModelPath(m.file) ?? m.file).toLowerCase(), ...[m.offset ?? [0, 0, 0], m.rotate ?? [0, 0, 0], m.scale ?? [1, 1, 1]].map((v) => v.map((x) => +x.toFixed(3)))]);
/** The library's 3D models, when the part should take them: a file of one's own and "a plain box" are kept. */
function newModels(el: DocNode, fp: FootprintSpec): ModelRef[] | null {
  const own = el.data?.models as ModelRef[] | undefined;
  if (!fp.models?.length || !own?.length || own.some((m) => m.file.startsWith('project:'))) return null;
  return own.map(modelKey).join() === fp.models.map(modelKey).join() ? null : fp.models;
}

const rebuilt = (doc: Doc, engine: StyleEngine, el: DocNode, fp: FootprintSpec, copper: string[], netOf?: (ref: string, pad: string) => string | null) =>
  // The part keeps the name it has: the library may know the same footprint with or without its library's name.
  rebuildPlacedOps(doc, engine, el.uid, { ...fp, name: String(el.props.Footprint ?? '') || fp.name }, { copper, keepTexts: true, ...(netOf ? { netOf } : {}) });
const nodesIn = (ops: Op[]): DocNode[] => ops.flatMap((o) => (o.op === 'add' ? o.tree.nodes : []));

/** What an update from the library would change on a placed part. */
export function placedDifference(doc: Doc, engine: StyleEngine, uid: string, fp: FootprintSpec, copper: string[]): PlacedDifference | null {
  const el = doc.nodes.get(uid);
  if (el?.type !== 'element') return null;
  const now: DocNode[] = [];
  const walk = (n: DocNode) => n.children.forEach((c) => {
    const k = doc.nodes.get(c);
    if (k) (now.push(k), walk(k));
  });
  walk(el);
  const next = nodesIn(rebuilt(doc, engine, el, fp, copper)).slice(1);
  const changes: string[] = [];

  // Pads, the same change on several of them said once.
  const said = new Map<string, string[]>();
  const say = (what: string, pad: DocNode) => said.set(what, [...(said.get(what) ?? []), String(pad.props.number ?? pad.name ?? '') || '(no number)']);
  const pads = new Map(now.filter((n) => n.type === 'pad').map((n) => [n.uid, n]));
  for (const p of next) {
    if (p.type !== 'pad') continue;
    const was = pads.get(p.uid);
    if (!was) say('new', p);
    else for (const c of padChanges(was, p, copper)) say(c, p);
    pads.delete(p.uid);
  }
  for (const p of pads.values()) say('no longer there', p);
  for (const [what, list] of said) changes.push(`pad${list.length > 1 ? 's' : ''} ${list.slice(0, 8).join(', ')}${list.length > 8 ? ` and ${list.length - 8} more` : ''}: ${what}`);
  let electrical = said.size > 0;

  // Drawings and no-pad areas by layer.
  const value = String(el.props.Value ?? '');
  const own = (n: DocNode) => n.type === 'text' && [el.name, value].includes(footprintText(String(rule(n, 'text') ?? n.name), el.name, value));
  const rest = now.filter((n) => n.type !== 'pad' && !own(n));
  const count = new Map<string, [number, number]>();
  const tally = (n: DocNode, i: 0 | 1) => {
    const k = n.type === 'zone' ? 'areas' : String(rule(n, 'layer') ?? '?');
    const c = count.get(k) ?? [0, 0];
    c[i]++;
    count.set(k, c);
  };
  for (const n of next) {
    if (n.type === 'pad' || own(n)) continue;
    const i = rest.findIndex((m) => sameDrawing(m, n, copper));
    if (i >= 0) rest.splice(i, 1);
    else tally(n, 0);
  }
  for (const n of rest) tally(n, 1);
  for (const [k, [more, less]] of [...count].sort(([a], [b]) => a.localeCompare(b))) {
    if (k === 'areas') electrical = true;
    changes.push(`${k === 'areas' ? 'keep-out areas' : `drawing on ${k}`}: ${[more ? `${more} new` : '', less ? `${less} gone` : ''].filter(Boolean).join(', ')}`);
  }
  const models = newModels(el, fp);
  if (models) changes.push(`3D model: ${models.map((m) => m.file.replace(/^.*[\\/]/, '')).join(', ')}`);
  return { uid, ref: el.name, footprint: String(el.props.Footprint ?? ''), locked: !!el.props.locked, changes, electrical };
}

/**
 * Chosen parts take the footprint of the library: place, turn, side, lock, group, nets and rules of single pads
 * stay, as do traces and where the reference and value stand. Parts whose pads change go back from "verified"
 * to "proposed": someone has to look at them again. `proposed` lists their part numbers.
 */
export function updateFromLibraryOps(doc: Doc, engine: StyleEngine, uids: string[], resolve: (name: string) => FootprintSpec | null, o: { copper: string[]; netOf?: (ref: string, pad: string) => string | null }): { ops: Op[]; refs: string[]; proposed: string[] } {
  const ops: Op[] = [];
  const refs: string[] = [];
  const review = new Set<string>();
  for (const uid of new Set(uids)) {
    const el = doc.nodes.get(uid);
    const name = String(el?.props.Footprint ?? '');
    const fp = name ? resolve(name) : null;
    const d = el && fp ? placedDifference(doc, engine, uid, fp, o.copper) : null;
    if (!el || !fp || !d?.changes.length) continue;
    const swap = rebuilt(doc, engine, el, fp, o.copper, o.netOf);
    const kept = new Set(nodesIn(swap).map((n) => n.uid));
    // Dimensions on a pad that goes keep their place.
    ops.push(...releaseAnchorsOps(doc, engine, el.children.filter((c) => !kept.has(c))), ...swap);
    const models = newModels(el, fp);
    if (models) ops.push({ op: 'setData', uid, key: 'models', value: models });
    // The project's own copy of a library footprint follows, so that parts placed later are the same.
    const stored = doc.meta[fpKey(name)] as FootprintSpec | undefined;
    if (stored && stored !== fp && !ops.some((x) => x.op === 'setMeta' && x.key === fpKey(name))) ops.push({ op: 'setMeta', key: fpKey(name), value: { ...fp, name } });
    refs.push(el.name);
    if (d.electrical && partStatusOf(el.props).status === 'verified') review.add(String(el.props.MPN ?? '').trim());
  }
  review.delete('');
  for (const mpn of review) {
    ops.push(...verificationOps(doc, mpn, 'proposed'));
    const key = `partData:${mpn.toUpperCase()}`;
    const rec = doc.meta[key] as { state?: string } | undefined;
    if (rec?.state === 'verified') ops.push({ op: 'setMeta', key, value: { ...rec, state: 'proposed' } });
  }
  return { ops, refs, proposed: [...review].sort() };
}
