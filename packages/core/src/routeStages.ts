/**
 * Routing in stages (docs/05-pcb-improvements.md, P8h), the way a person does it: first what decides how good the
 * board is (switch nodes, bootstrap and input capacitors, pairs, clocks), then the supplies that need width, then
 * the short signals that run nearly straight on one layer, then those that need a bend or a via, then the long
 * ones, and ground last, because the pours take most of it.
 */
import type { Doc, Vec2 } from './model.ts';
import { padGeom } from './frames.ts';
import { pointInPolygon } from './geom.ts';
import { groundNets, partInfos } from './partKind.ts';
import { netSignals } from './signal.ts';
import type { StyleEngine } from './style.ts';

export const ROUTE_STAGES = ['critical', 'power', 'short', 'medium', 'long', 'ground'] as const;
export type RouteStage = (typeof ROUTE_STAGES)[number];

/** The stage as a person reads it in a progress line. */
export const stageName = (s: RouteStage): string => `stage ${ROUTE_STAGES.indexOf(s) + 1} of ${ROUTE_STAGES.length}, ${{ critical: 'critical', power: 'power', short: 'short and easy', medium: 'a bend or a via', long: 'long', ground: 'ground' }[s]}`;

const CRITICAL = new Set(['switching', 'diff-pair', 'rf', 'clock', 'high-speed']);
const SUPPLY = new Set(['power', 'high-current', 'high-voltage']);
/** The pin of a converter that a bootstrap capacitor feeds. */
const BOOT = /^(BTST|BOOT|BST|VBST|CBOOT|CBST)\d*$/i;
/** A supply this close (mm) between a capacitor and a chip is the capacitor's loop. */
const LOOP = 5;
/** A net whose traces are this much wider (mm) than a plain signal's carries current, whatever its name. */
const WIDE = 0.4;

export interface StageLine {
  net: string;
  a: Vec2;
  b: Vec2;
}

/** What a connection is, before any is routed: `signal` becomes short, medium or long by the route it gets. */
export function stageClasses<T extends StageLine>(doc: Doc, engine: StyleEngine, copper: string[], lines: T[]): Map<T, 'critical' | 'power' | 'signal' | 'ground'> {
  const signal = new Map(netSignals(doc).map((s) => [s.net, s.signal as string]));
  const ground = groundNets(doc);
  const parts = partInfos(doc);
  const boot = new Set<string>();
  const pads: { net: string; cap: boolean; chip: boolean; outline: Vec2[] }[] = [];
  const asked = new Set(lines.map((l) => l.net));
  for (const p of parts) {
    const cap = p.kind.includes('capacitor');
    const chip = p.pins.length > 3 && !/^(J|P|CN|CON|TB)\d/i.test(p.ref);
    for (const q of p.pins) {
      if (!q.net || !asked.has(q.net)) continue;
      const node = doc.nodes.get(q.uid);
      if (!node) continue;
      if (BOOT.test(String(node.props.pinName ?? '')) || /[-(]\w+-(BTST|BOOT|BST|VBST)\d*\)$/i.test(q.net)) boot.add(q.net);
      const g = cap || chip ? padGeom(doc, engine, node, copper) : null;
      if (g) pads.push({ net: q.net, cap, chip, outline: g.outline });
    }
  }
  const width = new Map<string, number>();
  const priority = new Map<string, number>();
  for (const n of doc.nodes.values()) {
    if (n.type !== 'net' || !asked.has(n.name)) continue;
    width.set(n.name, Number(engine.get(n.uid, 'traceWidth')?.value ?? 0) || 0);
    priority.set(n.name, Number(engine.get(n.uid, 'autoPlacePriority')?.value ?? 0) || 0);
  }
  const at = (l: T, q: Vec2) => pads.filter((p) => p.net === l.net && pointInPolygon(q, p.outline));
  const out = new Map<T, 'critical' | 'power' | 'signal' | 'ground'>();
  for (const l of lines) {
    const s = signal.get(l.net) ?? 'general';
    if ((priority.get(l.net) ?? 0) > 0) out.set(l, 'critical');
    else if (ground.has(l.net)) out.set(l, 'ground');
    else if (CRITICAL.has(s) || boot.has(l.net)) out.set(l, 'critical');
    else if (SUPPLY.has(s) || (width.get(l.net) ?? 0) >= WIDE) {
      const a = at(l, l.a), b = at(l, l.b);
      const loop = Math.hypot(l.a.x - l.b.x, l.a.y - l.b.y) <= LOOP && ((a.some((p) => p.cap) && b.some((p) => p.chip)) || (a.some((p) => p.chip) && b.some((p) => p.cap)));
      out.set(l, loop ? 'critical' : 'power');
    } else out.set(l, 'signal');
  }
  return out;
}

/** Shortest way between two points in 0°, 45° and 90° pieces. */
export const octile = (a: Vec2, b: Vec2): number => {
  const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
  return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
};

/** How good a route is for its two ends: `short` = one layer and nearly straight, `medium` = at most two vias and a modest detour. */
export function easeOf(line: StageLine, route: { length: number; vias: number }): 'short' | 'medium' | 'long' {
  const best = octile(line.a, line.b);
  if (!route.vias && route.length <= 1.2 * best + 0.5) return 'short';
  return route.vias <= 2 && route.length <= 1.6 * best + 2 ? 'medium' : 'long';
}
