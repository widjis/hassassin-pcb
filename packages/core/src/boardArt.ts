/**
 * What is on one board layer, as plain shapes in board coordinates (mm, Y down). The Gerber writer and the
 * board on paper (docs/09-kicad-basics.md, K9) both draw from here, so they cannot disagree.
 */
import type { CopperShape, PolyWithHoles } from './copper.ts';
import { dimensionLayout } from './dimensions.ts';
import { arcPoints } from './geom.ts';
import { frameOf, toWorld } from './frames.ts';
import type { Doc, Vec2 } from './model.ts';
import { isOpeningLayer, mergeWidth, narrowWebs, openingsOn } from './openings.ts';
import { boardTextStrokes } from './strokeFont.ts';
import type { StyleEngine } from './style.ts';

export type ArtItem =
  /** A filled area; the rings after the first are holes. `pour`: part of a copper pour. */
  | { k: 'region'; rings: PolyWithHoles; pour?: boolean }
  /** A line of round ends. */
  | { k: 'stroke'; pts: Vec2[]; width: number; closed?: boolean }
  | { k: 'flash'; c: Vec2; d: number };

const GRAPHICS = ['line', 'arc', 'circle', 'polygon', 'rectangle'];

/** Copper of one layer: pours first, then pads, tracks and vias. */
export function copperArt(shapes: CopperShape[], layer: string): ArtItem[] {
  const on = shapes.filter((s) => s.layer === layer);
  const out: ArtItem[] = [];
  for (const s of on) if (s.kind === 'fill') for (const rings of s.areas) out.push({ k: 'region', rings, pour: true });
  for (const s of on) {
    if (s.kind === 'pad') for (const a of s.areas) out.push({ k: 'region', rings: [a[0]!] });
    else if (s.kind === 'trace') {
      // A teardrop (P14) is an area; a trace is its strokes.
      if (s.areas.length) for (const a of s.areas) out.push({ k: 'region', rings: [a[0]!] });
      else for (const [a, b, r] of s.edges) out.push({ k: 'stroke', pts: [a, b], width: r * 2 });
    } else if (s.kind === 'via') {
      const [c, , r] = s.edges[0]!;
      out.push({ k: 'flash', c, d: r * 2 });
    }
  }
  return out;
}

/** A solder mask or paste layer: openings of pads and uncovered vias (K12), and what is drawn on the layer. */
export function openingArt(doc: Doc, engine: StyleEngine, layer: string, copper: string[]): ArtItem[] {
  const open = openingsOn(doc, engine, layer, copper);
  const out: ArtItem[] = open.flatMap((o): ArtItem[] => (o.round ? [{ k: 'flash', c: o.round.c, d: o.round.d }] : o.rings.map((ring) => ({ k: 'region', rings: [ring] }))));
  const drawn = graphicArt(doc, engine, layer);
  if (layer.endsWith('.Mask')) for (const rings of narrowWebs(open.flatMap((o) => o.rings), mergeWidth(doc, engine))) out.push({ k: 'region', rings });
  return [...drawn, ...out];
}

/** Lines, arcs, shapes and texts drawn on a layer (silkscreen, fabrication, outline …). */
export function graphicArt(doc: Doc, engine: StyleEngine, layer: string, defaultWidth = 0.15): ArtItem[] {
  const out: ArtItem[] = [];
  const vec = (uid: string, k: string) => {
    const v = engine.get(uid, k)?.value;
    return v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined;
  };
  for (const n of doc.nodes.values()) {
    // Texts: the strokes of the project's vector font (P13), drawn with a round pen of their width.
    if (n.type === 'text') {
      const t = boardTextStrokes(doc, engine, n);
      if (t && t.layer === layer) for (const pts of t.strokes) out.push({ k: 'stroke', pts, width: t.width });
      continue;
    }
    if (n.type === 'dimension') {
      const d = dimensionLayout(doc, engine, n);
      if (d && d.layer === layer) for (const pts of [...d.lines, ...d.textLines]) out.push({ k: 'stroke', pts, width: d.width });
      continue;
    }
    if (!GRAPHICS.includes(n.type)) continue;
    if (engine.get(n.uid, 'layer')?.value !== layer) continue;
    if (engine.get(n.uid, 'visible')?.value === false) continue;
    const f = frameOf(doc, engine, n);
    const W = (p: Vec2) => toWorld(f, p);
    const filled = engine.get(n.uid, 'filled')?.value === true;
    const own = Number(engine.get(n.uid, 'strokeWidth')?.value ?? defaultWidth);
    // A filled shape may have no line round it; an open one is always drawn.
    const width = filled && own === 0 ? 0 : own || defaultWidth;
    if (n.type === 'line') {
      const a = vec(n.uid, 'start');
      const b = vec(n.uid, 'end');
      if (a && b) out.push({ k: 'stroke', pts: [W(a), W(b)], width });
    } else if (n.type === 'arc') {
      const a = vec(n.uid, 'start');
      const m = vec(n.uid, 'mid');
      const b = vec(n.uid, 'end');
      if (a && m && b) out.push({ k: 'stroke', pts: arcPoints(W(a), W(m), W(b)), width });
    } else if (n.type === 'circle') {
      const c = vec(n.uid, 'center');
      const r = Number(engine.get(n.uid, 'radius')?.value ?? 0);
      if (!c || !(r > 0)) continue;
      const cw = W(c);
      const k = Math.max(32, Math.ceil(r * 16));
      const ring = Array.from({ length: k }, (_, i) => ({ x: cw.x + Math.cos((i / k) * 2 * Math.PI) * r, y: cw.y + Math.sin((i / k) * 2 * Math.PI) * r }));
      if (filled) out.push({ k: 'region', rings: [ring] });
      if (width) out.push({ k: 'stroke', pts: ring, width, closed: true });
    } else {
      const pts = ((engine.get(n.uid, 'points')?.value as Vec2[]) ?? []).map(W);
      if (pts.length < 2) continue;
      if (filled && pts.length >= 3) out.push({ k: 'region', rings: [pts] });
      if (width || pts.length < 3) out.push({ k: 'stroke', pts, width: width || defaultWidth, closed: true });
    }
  }
  return out;
}

/** Drawings and texts that lie on a copper layer (not teardrops): not copper for DRC, nor in the Gerbers. */
export function drawingsOnCopper(doc: Doc, engine: StyleEngine, copper: string[]): { layer: string; count: number }[] {
  const n = new Map<string, number>();
  for (const x of doc.nodes.values()) {
    if (!(GRAPHICS.includes(x.type) || x.type === 'text' || x.type === 'dimension') || x.props.teardrop === true) continue;
    if (engine.get(x.uid, 'visible')?.value === false || engine.get(x.uid, 'enabled')?.value === false) continue;
    const l = String(engine.get(x.uid, 'layer')?.value ?? '');
    if (copper.includes(l)) n.set(l, (n.get(l) ?? 0) + 1);
  }
  return copper.flatMap((layer) => (n.has(layer) ? [{ layer, count: n.get(layer)! }] : []));
}

/** Everything on one layer of any kind. */
export function layerArt(doc: Doc, engine: StyleEngine, shapes: CopperShape[], layer: string, copper: string[]): ArtItem[] {
  if (copper.includes(layer)) return copperArt(shapes, layer);
  if (isOpeningLayer(layer)) return openingArt(doc, engine, layer, copper);
  return graphicArt(doc, engine, layer, layer === 'Edge.Cuts' ? 0.1 : 0.15);
}

export interface DrillHit {
  c: Vec2;
  size: Vec2;
  rot: number;
}

/** Every hole once, plated and bare apart. A slot has two different sizes. */
export function collectHoles(shapes: CopperShape[]): { plated: DrillHit[]; unplated: DrillHit[] } {
  const seen = new Set<string>();
  const plated: DrillHit[] = [];
  const unplated: DrillHit[] = [];
  for (const s of shapes) {
    if (!s.hole || seen.has(s.uid)) continue;
    seen.add(s.uid);
    (s.hole.plated ? plated : unplated).push({ c: s.hole.center, size: s.hole.size, rot: s.hole.rot });
  }
  return { plated, unplated };
}
