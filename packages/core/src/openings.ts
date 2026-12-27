/**
 * Openings of the solder mask and the paste stencil (docs/09-kicad-basics.md, K12): where the mask is left
 * open and paste goes, per layer, in board coordinates. The Gerbers, the canvas, the board on paper and the
 * DRC all take them from here.
 *
 * Margins come from the rules maskMargin, pasteMargin and pasteRatio: a pad's own, else its part's, else the
 * board's. A pad without copper (an aperture drawn in a footprint) is exactly as drawn.
 */
import { difference, fromIPath, hasClipper, offsetAreas, toIAreas, union } from './clip.ts';
import type { PolyWithHoles } from './copper.ts';
import { padGeom, type PadGeom } from './frames.ts';
import { groupRings } from './pour.ts';
import { circleSegments, padOutline, place } from './geom.ts';
import type { Doc, DocNode, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';

export const isOpeningLayer = (layer: string) => /\.(Mask|Paste)$/.test(layer);
export const VIA_MASK = ['covered', 'open', 'open-top', 'open-bottom'] as const;
export type ViaMask = (typeof VIA_MASK)[number];

const num = (e: StyleEngine, uid: string, k: string) => Number(e.get(uid, k)?.value ?? 0) || 0;
export const boardNode = (doc: Doc): DocNode | undefined => [...doc.nodes.values()].find((n) => n.type === 'layout');

/** Is the mask open over this via on this layer? */
export function viaOpenOn(engine: StyleEngine, via: string, layer: string): boolean {
  const v = String(engine.get(via, 'viaMask')?.value ?? 'covered');
  return v === 'open' || (v === 'open-top' && layer === 'F.Mask') || (v === 'open-bottom' && layer === 'B.Mask');
}

/** How much the opening of a pad reaches past its copper on this layer, in the pad's own x and y. */
export function openingMargin(engine: StyleEngine, pad: string, layer: string, size: Vec2): Vec2 {
  if (layer.endsWith('.Mask')) {
    const m = num(engine, pad, 'maskMargin');
    return { x: m, y: m };
  }
  const m = num(engine, pad, 'pasteMargin');
  const r = num(engine, pad, 'pasteRatio');
  return { x: m + size.x * r, y: m + size.y * r };
}

/** Outline(s) of a pad's opening on a mask or paste layer; empty when it has none. */
export function padOpening(doc: Doc, engine: StyleEngine, pad: DocNode, layer: string, copper: string[], g: PadGeom | null = padGeom(doc, engine, pad, copper)): Vec2[][] {
  if (!g || !(g.layers.includes(layer) || g.layers.includes(`*.${layer.split('.')[1]}`))) return [];
  if (!g.layers.some((l) => l.endsWith('.Cu'))) return [g.outline];
  const sv = engine.get(pad.uid, 'size')?.value;
  const size = typeof sv === 'number' ? { x: sv, y: sv } : ((sv as Vec2 | undefined) ?? { x: 1, y: 1 });
  const m = openingMargin(engine, pad.uid, layer, size);
  if (!m.x && !m.y) return [g.outline];
  const to: Vec2 = { x: size.x + 2 * m.x, y: size.y + 2 * m.y };
  if (to.x <= 1e-6 || to.y <= 1e-6) return [];
  const shape = String(engine.get(pad.uid, 'padShape')?.value ?? 'rect');
  const points = engine.get(pad.uid, 'points')?.value;
  if (shape === 'custom' && Array.isArray(points) && points.length >= 3) {
    if (!hasClipper()) return [g.outline];
    return offsetAreas(toIAreas([g.outline]), m.x).map(fromIPath);
  }
  const even = Math.abs(m.x - m.y) < 1e-9;
  const short = Math.min(to.x, to.y);
  const ratio = Number(engine.get(pad.uid, 'cornerRatio')?.value ?? 0.25);
  const rounded = shape === 'roundrect' || shape === 'chamfered';
  // Grown evenly, the corners are rounded by the margin; a share of the width and height keeps the pad's shape.
  const radius = even ? Math.max(0, (rounded ? Math.min(size.x, size.y) * ratio : 0) + m.x) : rounded ? short * ratio : 0;
  const ring = shape === 'circle' || shape === 'oval' ? padOutline(shape, to, 0) : padOutline(radius > 0 ? 'roundrect' : 'rect', to, Math.min(0.5, radius / short));
  return [ring.map((p) => place(p, g.center, g.rot))];
}

export interface Opening {
  uid: string;
  net: string | null;
  rings: Vec2[][];
  /** A round opening (a via). */
  round?: { c: Vec2; d: number };
}

const circle = (c: Vec2, r: number): Vec2[] => {
  const n = circleSegments(r);
  return Array.from({ length: n }, (_, i) => ({ x: c.x + Math.cos((i / n) * 2 * Math.PI) * r, y: c.y + Math.sin((i / n) * 2 * Math.PI) * r }));
};

/** Openings of pads and uncovered vias on a mask or paste layer. */
export function openingsOn(doc: Doc, engine: StyleEngine, layer: string, copper: string[]): Opening[] {
  const out: Opening[] = [];
  const mask = layer.endsWith('.Mask');
  const board = boardNode(doc);
  const viaMargin = board ? num(engine, board.uid, 'maskMargin') : 0;
  for (const n of doc.nodes.values()) {
    if (n.type === 'pad') {
      const rings = padOpening(doc, engine, n, layer, copper);
      if (rings.length) out.push({ uid: n.uid, net: typeof n.props.net === 'string' && n.props.net ? n.props.net : null, rings });
    } else if (mask && n.type === 'via' && viaOpenOn(engine, n.uid, layer)) {
      const c = engine.get(n.uid, 'position')?.value as Vec2 | undefined;
      const span = engine.get(n.uid, 'layers')?.value;
      const outer = layer === 'F.Mask' ? copper[0] : copper[copper.length - 1];
      if (!c || (Array.isArray(span) && span.length && !(span as string[]).some((l) => l === outer || l === '*' || l === '*.Cu'))) continue;
      const d = (Number(engine.get(n.uid, 'viaDiameter')?.value ?? 0.6) || 0.6) + 2 * viaMargin;
      const net = n.parent ? doc.nodes.get(n.parent) : undefined;
      if (d > 0) out.push({ uid: n.uid, net: net?.type === 'net' && net.name !== '(no net)' ? net.name : null, rings: [circle(c, d / 2)], round: { c, d } });
    }
  }
  return out;
}

/** The mask web the board's own rule asks for: narrower webs are left out of the artwork. The default only warns. */
export function mergeWidth(doc: Doc, engine: StyleEngine): number {
  const board = boardNode(doc);
  const c = board && engine.get(board.uid, 'maskBridgeMin');
  const from = c?.source.kind === 'inherited' && c.source.fromUid ? engine.get(c.source.fromUid, 'maskBridgeMin') : c;
  return c && from?.source.kind !== 'default' ? Number(c.value) || 0 : 0;
}

/** Webs of mask narrower than `min` between openings: areas that are opened as well. */
export function narrowWebs(openings: Vec2[][], min: number): PolyWithHoles[] {
  if (!(min > 0) || openings.length < 2 || !hasClipper()) return [];
  const all = union(toIAreas(openings));
  const closed = offsetAreas(union(offsetAreas(all, min / 2)), -min / 2);
  // Rounding of the two offsets leaves films along the edges; a web is at least 5 µm wide.
  const webs = offsetAreas(offsetAreas(difference(closed, all), -0.0025), 0.0035);
  return webs.length ? groupRings(union(webs)) : [];
}

