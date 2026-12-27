/**
 * The review before export (docs/10-agent-eyes.md, E7): what the program can look at by itself, as findings with
 * their objects and their evidence, and how a finding becomes a comment once and does not come back after a person
 * settled it. Findings are advice; the ERC and the DRC stay the checks that count.
 */
import type { Op } from './commands.ts';
import { commentThreads } from './comments.ts';
import { componentExtent } from './autoplace.ts';
import { boardOutline, collectCopper } from './copper.ts';
import { distToSegment, pointInPolygon } from './geom.ts';
import { padGeom } from './frames.ts';
import type { Doc, DocNode, Vec2 } from './model.ts';
import { groundNets, partInfos, supplyNets, isSupplyPin, type ComponentKind, type PartInfo } from './partKind.ts';
import { unverifiedParts } from './partStatus.ts';
import { MEASURES, type MeasureId } from './placement.ts';
import { placementReport } from './placementRules.ts';
import { isBroken, reasonFigures, reasonStates } from './reasons.ts';
import { netSignals, widthForCurrent } from './signal.ts';
import { boardTextStrokes } from './strokeFont.ts';
import type { StyleEngine } from './style.ts';
import { isMarked } from './partMarks.ts';
import { matches } from './selector.ts';

export const REVIEW_AREAS = {
  power: 'Power', protection: 'Protection', decoupling: 'Decoupling', signals: 'Signals', connectors: 'Connectors', placement: 'Placement', routing: 'Routing', texts: 'Texts', fabrication: 'Fabrication',
} as const;
export type ReviewArea = keyof typeof REVIEW_AREAS;

export interface Finding {
  /** The same finding on the same objects has the same key, however often it is looked for. */
  key: string;
  area: ReviewArea;
  text: string;
  /** Uids; never empty. */
  objects: string[];
  evidence: { kind: 'value' | 'rule' | 'datasheet'; text: string };
  /** A finding about a list of parts: what it depends on, instead of everything about each part. */
  about?: string;
}
export interface DesignReview {
  findings: Finding[];
  /** What was gone through, per area. */
  looked: { area: ReviewArea; what: string }[];
  notLookedAt: string[];
}

export const findingKey = (check: string, objects: string[]): string => `${check}:${[...new Set(objects)].sort().join(',')}`;

const CHIPS = new Set<ComponentKind>(['switching-regulator', 'linear-regulator', 'charger', 'microcontroller', 'radio-module', 'analog', 'sensor', 'logic', 'ic', 'gate-driver', 'oscillator']);
const CAPS = new Set<ComponentKind>(['decoupling-capacitor', 'bulk-capacitor', 'capacitor', 'load-capacitor']);
const RESISTORS = new Set<ComponentKind>(['resistor', 'feedback-resistor']);
const MEASURE_AREA: Partial<Record<MeasureId, ReviewArea>> = { decoupling: 'decoupling', esd: 'protection', 'esd-share': 'protection', 'connector-edge': 'connectors', 'connector-facing': 'connectors', 'pair-mismatch': 'routing', 'net-length': 'routing' };
const r2 = (n: number) => Math.round(n * 100) / 100;
const short = (net: string) => net.split('/').pop() || net;
const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);

interface Track { u: string; a: Vec2; b: Vec2; w: number; layer: string; arc: boolean }
const joint = (layer: string, p: Vec2) => `${layer}|${Math.round(p.x * 1e3)}|${Math.round(p.y * 1e3)}`;
/** The narrowest stretch that joins tracks at least half as wide again at two places: the current of one goes through it. */
function neck(list: Track[]): { uids: string[]; w: number; wide: number } | null {
  const at = new Map<string, Track[]>();
  for (const x of list) for (const p of [x.a, x.b]) (at.get(joint(x.layer, p)) ?? at.set(joint(x.layer, p), []).get(joint(x.layer, p))!).push(x);
  for (const start of list) {
    const seen = new Set([start]);
    const meets = new Map<string, number>();
    const todo = [start];
    while (todo.length) {
      const x = todo.pop()!;
      for (const p of [x.a, x.b]) for (const y of at.get(joint(x.layer, p))!) {
        if (y.w >= start.w * 1.5) meets.set(joint(x.layer, p), Math.min(meets.get(joint(x.layer, p)) ?? Infinity, y.w));
        else if (!seen.has(y)) (seen.add(y), todo.push(y));
      }
    }
    if (meets.size > 1) return { uids: [...seen].map((x) => x.u), w: start.w, wide: Math.min(...meets.values()) };
  }
  return null;
}

/** A thin stretch no longer than this (mm) is a trace narrowed to get into a pin. */
const PIN_ENTRY = 2.5;

/**
 * The tracks of a net thinner than `want` that its current goes through: stretches of thin track between two of the
 * net's wide tracks and current-carrying pads. A thin branch to a resistor is not one, nor a short way into a pin.
 */
function thinTrunk(list: Track[], want: number, carrying: { uid: string; outline: Vec2[] }[], passing: Vec2[][]): Track[] {
  // Tracks that end in the same pad of a resistor or capacitor are joined by it.
  const over = new Map(list.map((x) => [x, passing.filter((o) => pointInPolygon(x.a, o) || pointInPolygon(x.b, o))]));
  const touch = (x: Track, y: Track) => over.get(x)!.some((o) => over.get(y)!.includes(o)) || [x.a, x.b].some((p) => [y.a, y.b].some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 2e-3) || (x.layer === y.layer && distToSegment(p, y.a, y.b) <= y.w / 2)) || (x.layer === y.layer && [y.a, y.b].some((q) => distToSegment(q, x.a, x.b) <= x.w / 2));
  const isWide = (x: Track) => x.w >= want - 1e-6;
  /** Pieces that the wide copper already joins: a number per wide track and per pad. */
  const wide = list.filter(isWide);
  const group = new Map<Track | string, number>();
  let groups = 0;
  for (const start of [...wide, ...carrying.map((c) => c.uid)]) {
    if (group.has(start)) continue;
    group.set(start, ++groups);
    const todo: (Track | string)[] = [start];
    while (todo.length) {
      const x = todo.pop()!;
      const next = typeof x === 'string'
        ? wide.filter((y) => [y.a, y.b].some((p) => pointInPolygon(p, carrying.find((c) => c.uid === x)!.outline)))
        : [...wide.filter((y) => touch(x, y)), ...carrying.filter((c) => [x.a, x.b].some((p) => pointInPolygon(p, c.outline))).map((c) => c.uid)];
      for (const y of next) if (!group.has(y)) group.set(y, groups), todo.push(y);
    }
  }
  const seen = new Set<Track>();
  const out: Track[] = [];
  for (const start of list) {
    if (isWide(start) || seen.has(start)) continue;
    seen.add(start);
    const run = [start];
    const meets = new Set<number>();
    for (let k = 0; k < run.length; k++) {
      const x = run[k]!;
      for (const c of carrying) if ([x.a, x.b].some((p) => pointInPolygon(p, c.outline))) meets.add(group.get(c.uid)!);
      for (const y of list) {
        if (y === x || !touch(x, y)) continue;
        if (isWide(y)) meets.add(group.get(y)!);
        else if (!seen.has(y)) (seen.add(y), run.push(y));
      }
    }
    if (meets.size > 1 && run.reduce((s, x) => s + Math.hypot(x.a.x - x.b.x, x.a.y - x.b.y), 0) > PIN_ENTRY) out.push(...run);
  }
  return out.sort((a, b) => a.w - b.w);
}

export function reviewDesign(doc: Doc, engine: StyleEngine, copper: string[]): DesignReview {
  const findings: Finding[] = [];
  const add = (check: string, area: ReviewArea, text: string, objects: string[], evidence: Finding['evidence']) => {
    const known = [...new Set(objects)].filter((u) => doc.nodes.has(u));
    if (known.length) findings.push({ key: findingKey(check, known), area, text, objects: known, evidence });
  };
  /** One finding about many parts: it is the same one while the list grows or shrinks. */
  const addList = (check: string, area: ReviewArea, text: string, list: { ref: string; uid: string }[], evidence: string) => {
    if (list.length) findings.push({ key: check, area, text, objects: list.map((p) => p.uid), evidence: value(evidence), about: list.map((p) => p.ref).sort().join(' ') });
  };
  const value = (text: string) => ({ kind: 'value' as const, text });
  const parts = partInfos(doc).filter((p) => !isMarked(doc.nodes.get(p.uid)?.props.dnp));
  const ground = groundNets(doc);
  const rails = supplyNets(parts, ground);
  const netNode = new Map([...doc.nodes.values()].filter((n) => n.type === 'net').map((n) => [n.name, n]));
  const on = new Map<string, PartInfo[]>();
  for (const p of parts) for (const net of new Set(p.pins.map((q) => q.net))) if (net) (on.get(net) ?? on.set(net, []).get(net)!).push(p);
  const across = (p: PartInfo, net: string) => p.pins.map((q) => q.net).filter((n) => n && n !== net);
  const count = (net: string, kinds: Set<ComponentKind>, to: (n: string) => boolean) => (on.get(net) ?? []).filter((p) => kinds.has(p.kind) && across(p, net).some(to)).length;
  const schematic = [...doc.nodes.values()].some((n) => n.type === 'symbol');
  const elements = [...doc.nodes.values()].filter((n) => n.type === 'element');
  const elByRef = new Map(elements.map((e) => [e.name, e]));

  // ---- power
  const signals = new Map(netSignals(doc).map((s) => [s.net, s]));
  const shapes = collectCopper(doc, engine, copper);
  const tracks = new Map<string, Track[]>();
  for (const net of netNode.values()) tracks.set(net.name, net.children.flatMap((u): Track[] => {
    if (doc.nodes.get(u)?.type !== 'trace') return [];
    const a = vec(engine.get(u, 'start')?.value), b = vec(engine.get(u, 'end')?.value);
    return a && b ? [{ u, a, b, w: Number(engine.get(u, 'traceWidth')?.value ?? 0), layer: String(engine.get(u, 'layer')?.value ?? ''), arc: !!engine.get(u, 'mid')?.value }] : [];
  }));
  /** A width somebody chose: on the net, or in a ruleset that is not one of the built-in defaults. */
  const chosenWidth = (net: DocNode): number => {
    const own = net.rules.some((r) => r.name === 'traceWidth') || doc.rulesets.some((rs) => rs.origin !== 'default' && rs.enabled !== false && rs.rules.some((r) => r.name === 'traceWidth') && matches(doc, net, rs.selector));
    return own ? Number(engine.get(net.uid, 'traceWidth')?.value ?? 0) : 0;
  };
  for (const [name, net] of netNode) {
    const s = signals.get(name);
    if (!rails.has(name) && !['power', 'high-current'].includes(s?.signal ?? '')) continue;
    const list = tracks.get(name)!.filter((x) => x.w > 0).sort((a, b) => a.w - b.w);
    if (!list.length) continue;
    const rule = chosenWidth(net);
    const need = s?.current ? widthForCurrent(s.current) : 0;
    const want = Math.max(rule, need);
    const pads = (yes: boolean) => (on.get(name) ?? []).filter((p) => (!RESISTORS.has(p.kind) && !CAPS.has(p.kind) && p.kind !== 'test-point') === yes).flatMap((p) => p.pins.filter((q) => q.net === name).flatMap((q) => {
      const g = padGeom(doc, engine, doc.nodes.get(q.uid)!, copper);
      return g ? [{ uid: q.uid, outline: g.outline }] : [];
    }));
    const thin = thinTrunk(list, want, pads(true), pads(false).map((q) => q.outline));
    if (thin.length) add('supply-width', 'power', `${short(name)} is narrower in ${thin.length} place(s) than ${need >= rule ? `${s!.current} A needs${s!.currentFrom ? ` (${s!.currentFrom})` : ''}` : 'the layout rule of this net says'}.`, [net.uid, thin[0]!.u], value(`${r2(thin[0]!.w)} mm at its narrowest, ${r2(want)} mm wanted`));
    const n = neck(list);
    if (n) add('supply-neck', 'power', `${short(name)} has a narrow stretch between wider tracks.`, [net.uid, ...n.uids], value(`${r2(n.w)} mm between tracks of ${r2(n.wide)} mm`));
  }

  // ---- decoupling and signals
  for (const p of parts) {
    if (!CHIPS.has(p.kind)) continue;
    for (const net of new Set(p.pins.filter((q) => isSupplyPin(q, rails)).map((q) => q.net)))
      if (!count(net, CAPS, (n) => ground.has(n))) add(`no-capacitor-${net}`, 'decoupling', `${p.ref} has no capacitor to ground on its supply ${short(net)}.`, [p.uid, ...p.pins.filter((q) => q.net === net).map((q) => q.uid)], value(`0 capacitors between ${short(net)} and ground`));
  }
  for (const [name, list] of on) {
    const base = short(name);
    if (/(^|_|\b)(SDA|SCL)\d*($|_|\b)/i.test(base) && !/spi/i.test(base) && list.filter((p) => CHIPS.has(p.kind) || p.kind.endsWith('connector')).length > 1 && !count(name, RESISTORS, (n) => rails.has(n) || (!schematic && !ground.has(n))) && netNode.has(name))
      add('i2c-pullup', 'signals', `${base} has no pull-up resistor. An I2C line is only pulled down by the chips.`, [netNode.get(name)!.uid], value(`0 resistors between ${base} and a supply`));
  }
  for (const p of parts) {
    if (p.kind === 'mosfet') {
      const gate = p.pins.find((q) => /^G(ATE)?$/i.test(q.name))?.net;
      if (!gate || ground.has(gate) || rails.has(gate)) continue;
      const others = new Set(p.pins.map((q) => q.net));
      if (!(on.get(gate) ?? []).some((x) => x.kind === 'gate-driver') && !count(gate, RESISTORS, (n) => ground.has(n) || rails.has(n) || (others.has(n) && n !== gate)))
        add('gate-open', 'protection', `The gate of ${p.ref} has no resistor to a fixed level: while ${short(gate)} is not driven (at reset, before the firmware runs) the transistor may switch by itself.`, [p.uid], value(`0 resistors between ${short(gate)} and ground, a supply or the source`));
    } else if (p.kind === 'led' && p.pins.length === 2) {
      if (!p.pins.some((q) => (on.get(q.net) ?? []).some((x) => x !== p && (RESISTORS.has(x.kind) || !['connector', 'capacitor', 'led', 'mosfet', 'microcontroller', 'decoupling-capacitor', 'bulk-capacitor', 'test-point', 'jumper', 'button'].includes(x.kind)))))
        add('led-resistor', 'signals', `Nothing limits the current through ${p.ref}.`, [p.uid], value('0 resistors on either side'));
    } else if (p.kind === 'usb-connector') {
      for (const q of p.pins) if (/^D[+-]?\d*$|^D[PN]\d*$|^D[+-]/i.test(q.name) && q.net && netNode.has(q.net) && !(on.get(q.net) ?? []).some((x) => x.kind === 'esd'))
        add('usb-esd', 'protection', `${short(q.net)} comes from ${p.ref} without a protection part.`, [p.uid, netNode.get(q.net)!.uid], value(`0 protection parts on ${short(q.net)}`));
    } else if (p.kind === 'relay') {
      if (!p.pins.some((q) => (on.get(q.net) ?? []).some((x) => x.kind === 'diode' || x.kind === 'esd'))) add('relay-diode', 'protection', `${p.ref} has no diode or suppressor across its coil.`, [p.uid], { kind: 'rule', text: 'placement rule relay-diode; 0 diodes on its pins' });
    }
  }

  // ---- connectors, placement
  const edge = boardOutline(doc, engine).loops[0];
  if (edge) for (const p of parts) {
    if (p.kind !== 'connector' && p.kind !== 'usb-connector') continue;
    const el = doc.nodes.get(p.uid)!;
    const at = vec(engine.get(el.uid, 'position')?.value);
    if (!at) continue;
    const e = componentExtent(doc, engine, el, copper);
    const corners = [[e.minX, e.minY], [e.maxX, e.minY], [e.maxX, e.maxY], [e.minX, e.maxY]].map(([x, y]) => ({ x: at.x + x!, y: at.y + y! }));
    const gap = Math.min(...corners.map((c) => Math.min(...edge.map((a, i) => distToSegment(c, a, edge[(i + 1) % edge.length]!)))));
    const deep = Math.min(e.maxX - e.minX, e.maxY - e.minY);
    // No source gives a number for "at the edge": it is told when the connector itself would fit in between.
    if (gap > deep) add('connector-inside', 'connectors', `${p.ref} stands inside the board. If a cable goes there, it belongs at the edge; leave it if it is only used on the bench.`, [p.uid], { kind: 'rule', text: `placement rule connector-edge; ${r2(gap)} mm to the edge, and the connector is ${r2(deep)} mm deep` });
  }
  const placed = placementReport(doc, engine, copper);
  for (const m of placed.measurements) {
    if (!m.verdict || m.verdict.ok) continue;
    add(`measure-${m.measure}`, MEASURE_AREA[m.measure] ?? 'placement', `${MEASURES[m.measure].title}: ${m.what} is outside its limit.`, [...new Set(m.objects.map((o) => o.uid))], { kind: m.verdict.level === 'datasheet' ? 'datasheet' : 'rule', text: `${r2(m.value)} ${m.unit}, ${MEASURES[m.measure].better === 'lower' ? 'at most' : 'at least'} ${m.verdict.limit} ${m.unit}: ${m.verdict.source}` });
  }
  for (const s of reasonStates(doc, engine, copper, { report: placed })) if (isBroken(s)) add(`reason-${s.reason.id}`, 'placement', `${s.el.name} no longer stands where its reason wants it: ${s.reason.text}`, [s.el.uid], value(reasonFigures(s)));

  // ---- routing
  const pours = [...doc.nodes.values()].filter((n) => n.type === 'fill');
  const groundNode = [...ground].map((n) => netNode.get(n)).find((n) => !!n);
  if (groundNode && !pours.some((f) => ground.has(doc.nodes.get(f.parent ?? '')?.name ?? '')) && on.get(groundNode.name)!.length > 3) add('no-ground-pour', 'routing', 'The board has no ground area. Return currents then run through thin tracks.', [groundNode.uid], value('0 pours on a ground net'));
  for (const net of netNode.values()) {
    const ends = new Map<string, { u: string; at: Vec2; layer: string; v: Vec2 }[]>();
    for (const x of tracks.get(net.name)!) {
      if (x.arc) continue;
      for (const [p, q] of [[x.a, x.b], [x.b, x.a]] as const) {
        const k = joint(x.layer, p);
        (ends.get(k) ?? ends.set(k, []).get(k)!).push({ u: x.u, at: p, layer: x.layer, v: { x: q.x - p.x, y: q.y - p.y } });
      }
    }
    // Where a pad or a via covers the corner there is none.
    const covered = (l: { at: Vec2; layer: string }) => shapes.some((c) => c.net === net.name && c.layer === l.layer && ((c.kind === 'pad' && c.areas.some((a) => pointInPolygon(l.at, a[0]!))) || (c.kind === 'via' && Math.hypot(c.edges[0]![0].x - l.at.x, c.edges[0]![0].y - l.at.y) <= c.edges[0]![2])));
    const sharp = [...ends.values()].filter((l) => l.length === 2).flatMap(([a, b]) => {
      const c = (a!.v.x * b!.v.x + a!.v.y * b!.v.y) / (Math.hypot(a!.v.x, a!.v.y) * Math.hypot(b!.v.x, b!.v.y));
      const deg = (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI;
      return deg > 1 && deg < 89 && !covered(a!) ? [{ deg, us: [a!.u, b!.u] }] : [];
    });
    if (sharp.length) add('sharp-corner', 'routing', `${short(net.name)} turns back on itself in ${sharp.length} corner(s) sharper than a right angle.`, [net.uid, ...sharp[0]!.us], value(`${Math.round(Math.min(...sharp.map((x) => x.deg)))}° at the sharpest`));
  }

  // ---- texts
  const words = [...doc.nodes.values()].filter((n) => n.type === 'text').flatMap((n) => {
    const t = boardTextStrokes(doc, engine, n);
    if (!t || !t.layer.endsWith('.SilkS')) return [];
    const p = t.strokes.flat();
    if (!p.length) return [];
    const xs = p.map((q) => q.x), ys = p.map((q) => q.y);
    const owner = doc.nodes.get(n.parent ?? '');
    return [{ n, owner: owner?.type === 'element' ? owner : null, layer: t.layer, text: String(engine.get(n.uid, 'text')?.value ?? n.name), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }];
  });
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) {
    const a = words[i]!, b = words[j]!;
    if (a.layer !== b.layer) continue;
    const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    if (w > 0 && h > 0) add('text-overlap', 'texts', `The texts “${a.text}” and “${b.text}” lie on each other on ${a.layer}.`, [a.owner?.uid ?? a.n.uid, b.owner?.uid ?? b.n.uid], value(`they share ${r2(w)} × ${r2(h)} mm`));
  }
  const nameless = parts.filter((p) => !['mounting-hole', 'mechanical', 'test-point'].includes(p.kind) && !words.some((w) => w.owner?.uid === p.uid && w.text === p.ref));
  addList('no-reference', 'texts', `${nameless.length} part(s) have no reference on the silkscreen: ${nameless.slice(0, 12).map((p) => p.ref).join(', ')}${nameless.length > 12 ? ', …' : ''}.`, nameless, `${nameless.length} of ${parts.length} parts`);

  // ---- fabrication
  if (schematic) {
    const symbols = new Map<string, DocNode>();
    for (const n of doc.nodes.values()) if (n.type === 'symbol' && !n.props.power) {
      const ref = String(n.props.ref ?? n.name);
      if (!symbols.has(ref)) symbols.set(ref, n);
    }
    for (const [ref, sym] of symbols) {
      const el = elByRef.get(ref);
      if (!el) {
        if (!isMarked(sym.props.exclude_from_board)) add('not-on-board', 'fabrication', `${ref} is in the schematic, but not on the board.`, [sym.uid], value(`0 parts named ${ref} on the board`));
        continue;
      }
      for (const k of ['Value', 'MPN'] as const) {
        const [a, b] = [String(sym.props[k] ?? ''), String(el.props[k] ?? '')];
        if (a && b && a !== b) add(`differs-${k}`, 'fabrication', `${ref} is not the same in the schematic and on the board.`, [el.uid], value(`${k} “${a}” in the schematic, “${b}” on the board`));
      }
    }
    for (const el of elements) if (!symbols.has(el.name) && !['mounting-hole', 'mechanical'].includes(parts.find((p) => p.uid === el.uid)?.kind ?? 'mechanical')) add('not-in-schematic', 'fabrication', `${el.name} is on the board, but not in the schematic.`, [el.uid], value(`0 symbols named ${el.name}`));
  }
  const bought = parts.filter((p) => !['mounting-hole', 'mechanical', 'test-point', 'jumper'].includes(p.kind) && !isMarked(doc.nodes.get(p.uid)?.props.exclude_from_bom));
  const noNumber = bought.filter((p) => !doc.nodes.get(p.uid)?.props.MPN && ![...doc.nodes.values()].some((n) => n.type === 'symbol' && String(n.props.ref ?? n.name) === p.ref && n.props.MPN));
  addList('no-mpn', 'fabrication', `${noNumber.length} part(s) have no manufacturer part number, so the parts list does not say what to buy: ${noNumber.slice(0, 12).map((p) => p.ref).join(', ')}${noNumber.length > 12 ? ', …' : ''}.`, noNumber, `${noNumber.length} of ${bought.length} parts`);
  const open = unverifiedParts(doc);
  addList('unverified', 'fabrication', `${open.length} part(s) were not checked by a person against their datasheet: ${open.slice(0, 12).map((p) => p.ref).join(', ')}${open.length > 12 ? ', …' : ''}.`, open.map((p) => ({ ref: p.ref, uid: elByRef.get(p.ref)?.uid ?? p.uid })), `${open.length} part(s)`);

  const unknown = parts.filter((p) => p.kind === 'unknown').map((p) => p.ref);
  return {
    findings,
    looked: [
      { area: 'power', what: 'width of the supply tracks against a rule chosen for the net and the current given on it, narrow stretches between wider ones' },
      { area: 'protection', what: 'protection on USB data, a fixed level at transistor gates, diodes at relays, protection near its connector' },
      { area: 'decoupling', what: 'a capacitor on every supply of a chip, and its distance' },
      { area: 'signals', what: 'pull-ups on nets named SDA and SCL, a resistor at two-pin LEDs' },
      { area: 'connectors', what: 'connectors at the edge of the board' },
      { area: 'placement', what: 'every placement measure with a limit, and the reasons for positions' },
      { area: 'routing', what: 'a ground area, corners sharper than a right angle, lengths of pairs' },
      { area: 'texts', what: 'silkscreen texts on each other, parts without their reference' },
      { area: 'fabrication', what: 'schematic against board, part numbers, parts not checked against their datasheet' },
    ],
    notLookedAt: [
      'whether the circuit does what it should: values, ratings, polarity, pin functions, start-up',
      'heat, loop stability, noise and radio emissions',
      'words on the silkscreen that are wrong or missing, fit in the enclosure, cost and stock',
      ...(schematic ? [] : ['anything that needs the schematic: this project has none']),
      ...([...signals.values()].some((s) => s.current) ? [] : ['current in the tracks: no net says how much it carries']),
      ...(unknown.length ? [`parts whose kind is not known: ${unknown.join(', ')}`] : []),
      ...placed.notMeasured,
    ],
  };
}

// ---------------------------------------------------------------- findings as comments

interface Mark { key: string; area: ReviewArea; objects: string[]; seen: string; list?: boolean }
const markOf = (t: DocNode): Mark | null => {
  const m = t.data?.finding as Mark | undefined;
  return m && typeof m.key === 'string' && Array.isArray(m.objects) ? m : null;
};
export const isFinding = (t: DocNode): boolean => !!markOf(t);

/** What the objects are now, as one short number: a finding a person settled stays settled while this stays. */
export function objectsAsTheyAre(doc: Doc, uids: string[]): string {
  const say = (u: string, deep: boolean): string => {
    const n = doc.nodes.get(u);
    if (!n) return `${u} gone`;
    const own = `${n.name}|${JSON.stringify(Object.entries(n.props).filter(([k]) => k !== 'locked' && k !== 'group').sort())}|${JSON.stringify(n.rules)}`;
    // The copper of a net, the pads of a part.
    return deep ? `${own}(${n.children.filter((c) => ['pad', 'trace', 'via'].includes(doc.nodes.get(c)?.type ?? '')).map((c) => say(c, false)).sort().join(';')})` : own;
  };
  let h = 0x811c9dc5;
  for (const c of [...uids].sort().map((u) => say(u, true)).join('\n')) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  return h.toString(36);
}

export interface FindingState {
  finding: Finding;
  /** new: no comment yet. open: a comment waits. settled: a person resolved it, nothing changed. changed: resolved, but its objects changed since. */
  state: 'new' | 'open' | 'settled' | 'changed';
  thread?: DocNode;
}
export function findingStates(doc: Doc, findings: Finding[]): FindingState[] {
  const threads = commentThreads(doc).flatMap((t) => (markOf(t) ? [{ t, m: markOf(t)! }] : []));
  const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
  return findings.map((f): FindingState => {
    // An agent words the same thing differently the next time: one of its findings per area and objects.
    const mine = threads.filter(({ m }) => m.key === f.key || ((f.key.startsWith('agent-') || m.key.startsWith('agent-')) && m.area === f.area && same(m.objects, f.objects)));
    const open = mine.find(({ t }) => !t.props.resolved);
    if (open) return { finding: f, state: 'open', thread: open.t };
    const last = mine.at(-1);
    if (!last) return { finding: f, state: 'new' };
    return { finding: f, state: last.m.seen === (f.about ?? objectsAsTheyAre(doc, f.objects)) ? 'settled' : 'changed', thread: last.t };
  });
}
/** Open findings of the program that it does not find any more: a person can resolve them. */
export const findingsGone = (doc: Doc, findings: Finding[]): DocNode[] => {
  const now = new Set(findings.map((f) => f.key));
  return commentThreads(doc).filter((t) => !t.props.resolved && markOf(t) && !markOf(t)!.key.startsWith('agent-') && !now.has(markOf(t)!.key));
};
export const findingText = (f: Finding, again = false): string => `${REVIEW_AREAS[f.area]}: ${f.text}\nEvidence (${f.evidence.kind}): ${f.evidence.text}${again ? '\nThis was settled before; its objects changed since.' : ''}`;
/** Goes with the comment of a finding, so that it is known again. */
export const findingMarkOp = (doc: Doc, thread: string, f: Finding): Op => ({ op: 'setData', uid: thread, key: 'finding', value: { key: f.key, area: f.area, objects: f.objects, seen: f.about ?? objectsAsTheyAre(doc, f.objects), ...(f.about === undefined ? {} : { list: true }) } satisfies Mark });
/** A person settles a finding: what its objects are at that moment is what they decided on. */
export function settleFindingOps(doc: Doc, thread: DocNode): Op[] {
  const m = markOf(thread);
  const seen = m && !m.list && objectsAsTheyAre(doc, m.objects);
  return m && seen && seen !== m.seen ? [{ op: 'setData', uid: thread.uid, key: 'finding', value: { ...m, seen } }] : [];
}
