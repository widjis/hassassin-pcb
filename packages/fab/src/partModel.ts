/**
 * A 3D model of a part from the sizes in its datasheet, for parts KiCad's library has no model of
 * (docs/09-kicad-basics.md, "Parts without a model"). Body and leads by kind of package, the leads where the
 * footprint has its pads, and free solids (boxes, cylinders, extruded outlines) for everything else.
 * Written from scratch: plain solids, no rounding. Axes of the input: x to the right and y down as in the
 * footprint, z up from the board; millimetres.
 */
import type { FootprintSpec, FpPad, Placement, Vec2, Vec3 } from '@hassassin/core';
import { begin, Out, rod, slab, stepFileText } from './stepBoard.ts';

export const LEAD_KINDS = ['gullwing', 'nolead', 'chip', 'ball', 'pin', 'none'] as const;
export type LeadKind = (typeof LEAD_KINDS)[number];
export const MODEL_COLOURS: Record<string, Vec3> = {
  black: [0.1, 0.1, 0.11], grey: [0.45, 0.46, 0.48], white: [0.92, 0.92, 0.9], beige: [0.72, 0.6, 0.44], brown: [0.4, 0.26, 0.16], metal: [0.78, 0.79, 0.8],
  gold: [0.86, 0.7, 0.32], copper: [0.75, 0.45, 0.28], green: [0.1, 0.42, 0.2], blue: [0.12, 0.27, 0.6], red: [0.68, 0.12, 0.1], yellow: [0.88, 0.75, 0.15],
};
export interface ModelSolid {
  shape: 'box' | 'cylinder' | 'prism';
  /** Middle of the solid in the footprint, and the height of its lowest point above the board. */
  x?: number;
  y?: number;
  z?: number;
  /** Box: along x, y and z. */
  w?: number;
  d?: number;
  h?: number;
  /** Cylinder: its axis runs along x, y or z (default), h long. */
  diameter?: number;
  axis?: 'x' | 'y' | 'z';
  /** Prism: an outline in the footprint's x, y, h high. */
  points?: Vec2[];
  colour?: string;
}
export interface PartModelSpec {
  name: string;
  /** Where the sizes come from: datasheet, page or figure. */
  source: string;
  /** Size over all: h is the highest point above the board, standoff the gap under the body. */
  body?: { w?: number; d?: number; h: number; diameter?: number; standoff?: number; x?: number; y?: number; colour?: string };
  leads?: {
    kind: LeadKind;
    /** Tip to tip along x (rows left and right) and along y (rows at the top and bottom). */
    span?: number;
    spanY?: number;
    /** Foot, terminal or end cap length; width; material thickness. */
    length?: number;
    width?: number;
    thickness?: number;
    /** Pins: how far they reach below the top of the board. */
    below?: number;
  };
  /** The exposed pad under the body; left out, it is as large as the footprint's. */
  ep?: { w: number; d: number };
  solids?: ModelSolid[];
  /** A dot on the body at pin 1 (default: when there are more than two leads). */
  pin1?: boolean;
}
export interface PartModelResult {
  text: string;
  /** Over all, from the lowest point to the highest. */
  size: Vec3;
  leads: number;
  /** Sizes that were not given and what was taken. */
  assumed: string[];
  /** Leads that do not stand on their pad, and the like: a size or the footprint is wrong. */
  problems: string[];
}

const show = (v: number) => String(+v.toFixed(3));

export function partModelStep(spec: PartModelSpec, fp: FootprintSpec, time?: string): PartModelResult {
  const assumed: string[] = [];
  const problems: string[] = [];
  const need = (v: number | undefined, what: string): number => {
    if (!(typeof v === 'number' && Number.isFinite(v) && v > 0)) throw new Error(`${what} is needed (mm, more than 0); read it from the package drawing.`);
    return v;
  };
  const take = (v: number | undefined, otherwise: number, what: string): number => {
    if (v !== undefined) return need(v, what);
    assumed.push(`${what} ${show(otherwise)} mm`);
    return otherwise;
  };
  const colour = (c: string | undefined, d: string): Vec3 => {
    const rgb = MODEL_COLOURS[c ?? d];
    if (!rgb) throw new Error(`Colour ${c}: one of ${Object.keys(MODEL_COLOURS).join(', ')}`);
    return rgb;
  };
  if (!spec.source?.trim()) throw new Error('The source is needed: which datasheet, and the page or figure of the package drawing.');
  if (!spec.body && !spec.solids?.length) throw new Error('Give body, solids, or both.');

  const o = new Out();
  const { product, defined, paint, styles, space } = begin(o);
  const def = product(spec.name);
  const axis = o.axis([0, 0, 0], [0, 0, 1], [1, 0, 0]);
  const solids: string[] = [];
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  /** Add a solid standing in `frame`; `corners` are for the size over all. */
  const add = (rgb: Vec3, corners: Vec3[], make: () => string, frame: Placement | null = null) => {
    o.frame = frame;
    const s = make();
    o.frame = null;
    paint(s, rgb);
    solids.push(s);
    for (const p of corners) {
      const q = frame ? [0, 4, 8].map((i) => frame[i]! * p[0] + frame[i + 1]! * p[1] + frame[i + 2]! * p[2] + frame[i + 3]!) : p;
      for (const i of [0, 1, 2] as const) ((lo[i] = Math.min(lo[i], q[i]!)), (hi[i] = Math.max(hi[i], q[i]!)));
    }
  };
  const boxRing = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const extrude = (rgb: Vec3, ring: Vec2[], z0: number, z1: number, frame: Placement | null = null) => add(rgb, ring.flatMap((p): Vec3[] => [[p.x, p.y, z0], [p.x, p.y, z1]]), () => slab(o, [ring], [], z0, z1), frame);
  const box = (rgb: Vec3, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) => extrude(rgb, boxRing(x0, y0, x1, y1), z0, z1);
  const cylinder = (rgb: Vec3, c: Vec2, radius: number, z0: number, z1: number, frame: Placement | null = null) => add(rgb, [[c.x - radius, c.y - radius, z0], [c.x + radius, c.y + radius, z1]], () => rod(o, c, radius, z0, z1), frame);
  const METAL = MODEL_COLOURS.metal!;

  let leads = 0;
  const b = spec.body;
  if (b) {
    const kind = spec.leads?.kind ?? 'none';
    if (!LEAD_KINDS.includes(kind)) throw new Error(`leads.kind: one of ${LEAD_KINDS.join(', ')}`);
    const l = spec.leads ?? { kind };
    const [w, d] = b.diameter !== undefined ? [need(b.diameter, 'body.diameter'), b.diameter] : [need(b.w, 'body.w (along x)'), need(b.d, 'body.d (along y)')];
    const h = need(b.h, 'body.h (height above the board)');
    // Pads in our axes, y up, round the middle of the body.
    const mid = { x: b.x ?? 0, y: -(b.y ?? 0) };
    const smdOnly = ['gullwing', 'nolead', 'chip', 'ball'].includes(kind);
    const pads = fp.pads.filter((p) => p.number && p.type !== 'npth' && !(smdOnly && p.type === 'through')).map((p) => {
      const quarter = Math.round((((p.rot ?? 0) % 180) + 180) % 180 / 90) % 2 === 1;
      return { p, x: p.at.x - mid.x, y: -p.at.y - mid.y, w: quarter ? p.size.y : p.size.x, d: quarter ? p.size.x : p.size.y };
    });
    const under = (q: (typeof pads)[number]) => Math.abs(q.x) + q.w / 2 < w / 2 && Math.abs(q.y) + q.d / 2 < d / 2;
    const isEp = (q: (typeof pads)[number]) => (kind === 'gullwing' || kind === 'nolead') && under(q) && Math.abs(q.x) < q.w / 2 && Math.abs(q.y) < q.d / 2 && pads.length > 2;
    const eps = pads.filter(isEp);
    const legs = pads.filter((q) => !isEp(q));
    if (kind !== 'none' && !legs.length) throw new Error('The footprint has no pads for these leads.');
    const standoff = kind === 'chip' ? 0 : b.standoff !== undefined ? Math.max(0, b.standoff) : take(undefined, kind === 'gullwing' ? 0.1 : kind === 'nolead' ? 0.02 : kind === 'ball' ? 0.25 : kind === 'pin' ? 0.1 : 0, 'body.standoff');
    if (standoff >= h) throw new Error('body.standoff must be less than body.h.');
    const z0 = kind === 'nolead' ? Math.max(0.01, standoff) : standoff;
    const rgb = colour(b.colour, kind === 'chip' && /^C/i.test(spec.name) ? 'beige' : 'black');
    /** A frame whose x points out of the body on the side of a pad, y along that side, z up. */
    const outward = (q: (typeof pads)[number]) => {
      const alongX = Math.abs(q.x) - w / 2 >= Math.abs(q.y) - d / 2;
      const s = (alongX ? q.x : q.y) < 0 ? -1 : 1;
      const [ux, uy] = alongX ? [s, 0] : [0, s];
      return { alongX, half: (alongX ? w : d) / 2, off: alongX ? q.y : q.x, out: Math.abs(alongX ? q.x : q.y), len: alongX ? q.w : q.d, wide: alongX ? q.d : q.w, ux, uy };
    };
    /** A side view (out of the body, up) made as wide as the lead, at its place on the side. */
    const profile = (q: (typeof pads)[number], ring: Vec2[], width: number) => {
      const s = outward(q);
      // Local x: outward, local y: up, local z: along the side, so that the three stay right-handed.
      const [tx, ty] = [s.uy, -s.ux];
      const at = s.alongX ? [mid.x, mid.y + s.off] : [mid.x + s.off, mid.y];
      extrude(METAL, ring, -width / 2, width / 2, [s.ux, 0, tx, at[0]!, s.uy, 0, ty, at[1]!, 0, 1, 0, 0]);
    };
    const label = (p: FpPad) => `pad ${p.number}`;

    if (kind === 'chip') {
      if (legs.length !== 2) throw new Error('chip is for parts with two pads.');
      const cap = need(l.length, 'leads.length (length of the end caps)');
      const alongX = Math.abs(legs[0]!.x - legs[1]!.x) >= Math.abs(legs[0]!.y - legs[1]!.y);
      const L = alongX ? w : d;
      if (cap * 2 >= L) throw new Error('The end caps are longer than the body.');
      const inset = Math.min(0.02, h / 20);
      for (const s of [-1, 1]) {
        const [a, e] = s < 0 ? [-L / 2, -L / 2 + cap] : [L / 2 - cap, L / 2];
        if (alongX) box(METAL, mid.x + a, mid.y - d / 2, mid.x + e, mid.y + d / 2, 0, h);
        else box(METAL, mid.x - w / 2, mid.y + a, mid.x + w / 2, mid.y + e, 0, h);
      }
      if (alongX) box(rgb, mid.x - L / 2 + cap, mid.y - d / 2 + inset, mid.x + L / 2 - cap, mid.y + d / 2 - inset, inset, h - inset);
      else box(rgb, mid.x - w / 2 + inset, mid.y - L / 2 + cap, mid.x + w / 2 - inset, mid.y + L / 2 - cap, inset, h - inset);
      leads = 2;
      for (const q of legs) {
        const s = outward(q);
        if (L / 2 < s.out - s.len / 2 || L / 2 - cap > s.out + s.len / 2) problems.push(`${label(q.p)}: the end cap does not touch the pad`);
      }
    } else {
      if (b.diameter !== undefined) cylinder(rgb, mid, w / 2, z0, h);
      else box(rgb, mid.x - w / 2, mid.y - d / 2, mid.x + w / 2, mid.y + d / 2, z0, h);
      const middle = (z0 + h) / 2;
      if (kind === 'gullwing') {
        const width = need(l.width, 'leads.width (b)');
        const foot = need(l.length, 'leads.length (L, the foot)');
        const c = take(l.thickness, 0.15, 'leads.thickness');
        for (const q of legs) {
          const s = outward(q);
          const span = s.alongX ? need(l.span, 'leads.span (tip to tip along x)') : l.spanY ?? (l.span !== undefined && legs.some((x) => outward(x).alongX) ? l.span - w + d : need(l.spanY, 'leads.spanY (tip to tip along y)'));
          const tip = span / 2;
          if (tip - s.half < c * 1.5) throw new Error('leads.span is hardly wider than the body: measure it over the leads.');
          const heel = Math.max(tip - foot, s.half + c * 0.2);
          const bend = Math.min(s.half + Math.max(c * 0.5, (heel - s.half) * 0.4), heel);
          const top = Math.max(middle, c * 1.6);
          const t = Math.min(c * 0.8, tip - heel - 0.01);
          profile(q, [{ x: s.half, y: top - c / 2 }, { x: bend, y: top - c / 2 }, { x: heel, y: 0 }, { x: tip, y: 0 }, { x: tip, y: c }, { x: heel + t, y: c }, { x: bend + t, y: top + c / 2 }, { x: s.half, y: top + c / 2 }], width);
          leads++;
          const [from, to] = [s.out - s.len / 2, s.out + s.len / 2];
          if (tip > to + 0.01 || tip - foot < from - 0.05) problems.push(`${label(q.p)}: the foot runs from ${show(tip - foot)} to ${show(tip)} mm from the middle, the pad from ${show(from)} to ${show(to)}`);
          if (width > s.wide + 0.01) problems.push(`${label(q.p)}: the lead (${show(width)} mm) is wider than the pad (${show(s.wide)} mm)`);
        }
      } else if (kind === 'nolead') {
        const width = need(l.width, 'leads.width (b)');
        const len = need(l.length, 'leads.length (L)');
        for (const q of legs) {
          const s = outward(q);
          // The terminals of a land grid lie wholly under the body, the others end at its edge.
          const inner = s.out + s.len / 2 < s.half - 0.02 ? s.out - len / 2 : s.half - len;
          const at = (u: number, v: number): Vec2 => (s.alongX ? { x: mid.x + s.ux * u, y: mid.y + s.off + v } : { x: mid.x + s.off + v, y: mid.y + s.uy * u });
          const [p, r] = [at(inner, -width / 2), at(inner + len, width / 2)];
          box(METAL, Math.min(p.x, r.x), Math.min(p.y, r.y), Math.max(p.x, r.x), Math.max(p.y, r.y), 0, z0);
          leads++;
          if (inner + len > s.out + s.len / 2 + 0.01 || inner < s.out - s.len / 2 - 0.1) problems.push(`${label(q.p)}: the terminal runs from ${show(inner)} to ${show(inner + len)} mm from the middle, the pad from ${show(s.out - s.len / 2)} to ${show(s.out + s.len / 2)}`);
          if (width > s.wide + 0.01) problems.push(`${label(q.p)}: the terminal (${show(width)} mm) is wider than the pad (${show(s.wide)} mm)`);
        }
      } else if (kind === 'ball') {
        const ball = need(l.width, 'leads.width (ball diameter)');
        if (!standoff) throw new Error('body.standoff (A1, the height of the balls) is needed.');
        for (const q of legs) {
          cylinder(METAL, { x: mid.x + q.x, y: mid.y + q.y }, ball / 2, 0, z0);
          leads++;
          if (Math.abs(q.x) + ball / 2 > w / 2 || Math.abs(q.y) + ball / 2 > d / 2) problems.push(`${label(q.p)}: the ball lies outside the body`);
        }
      } else if (kind === 'pin') {
        const width = need(l.width, 'leads.width (pin width or diameter)');
        const c = l.thickness !== undefined ? need(l.thickness, 'leads.thickness') : width;
        const below = take(l.below, 3, 'leads.below');
        for (const q of legs) {
          const s = outward(q);
          const hole = Math.min(...(typeof q.p.drill === 'number' ? [q.p.drill] : q.p.drill ? [q.p.drill.x, q.p.drill.y] : [Infinity]));
          if (Math.min(width, c) > hole) problems.push(`${label(q.p)}: the pin (${show(Math.min(width, c))} mm) does not go into the hole (${show(hole)} mm)`);
          if (s.out - c / 2 > s.half) profile(q, [{ x: s.half, y: middle - c / 2 }, { x: s.out - c / 2, y: middle - c / 2 }, { x: s.out - c / 2, y: -below }, { x: s.out + c / 2, y: -below }, { x: s.out + c / 2, y: middle + c / 2 }, { x: s.half, y: middle + c / 2 }], width);
          else {
            const [dx, dy] = s.alongX ? [c / 2, width / 2] : [width / 2, c / 2];
            box(METAL, mid.x + q.x - dx, mid.y + q.y - dy, mid.x + q.x + dx, mid.y + q.y + dy, -below, z0);
          }
          leads++;
        }
      }
      for (const q of eps) {
        const [ew, ed] = spec.ep ? [need(spec.ep.w, 'ep.w'), need(spec.ep.d, 'ep.d')] : [q.w, q.d];
        if (!spec.ep) assumed.push(`exposed pad ${show(ew)} × ${show(ed)} mm, as the footprint's`);
        if (z0 > 0) box(METAL, mid.x + q.x - ew / 2, mid.y + q.y - ed / 2, mid.x + q.x + ew / 2, mid.y + q.y + ed / 2, 0, z0);
      }
      const first = legs.find((q) => q.p.number === '1' || q.p.number === 'A1');
      if (first && b.diameter === undefined && (spec.pin1 ?? legs.length > 2)) {
        const dot = Math.min(w, d) * 0.06;
        const inside = (v: number, half: number) => Math.sign(v) * Math.min(Math.abs(v), half - dot * 2.5);
        cylinder(MODEL_COLOURS.white!, { x: mid.x + inside(first.x, w / 2), y: mid.y + inside(first.y, d / 2) }, dot, h, h + 0.01);
      }
    }
  }

  for (const [i, s] of (spec.solids ?? []).entries()) {
    const what = `solids[${i}]`;
    const rgb = colour(s.colour, 'grey');
    const [x, y, z] = [s.x ?? 0, -(s.y ?? 0), s.z ?? 0];
    if (![x, y, z].every(Number.isFinite)) throw new Error(`${what}: x, y and z must be numbers`);
    if (s.shape === 'box') {
      const [w, d, h] = [need(s.w, `${what}.w`), need(s.d, `${what}.d`), need(s.h, `${what}.h`)];
      box(rgb, x - w / 2, y - d / 2, x + w / 2, y + d / 2, z, z + h);
    } else if (s.shape === 'cylinder') {
      const [rad, h] = [need(s.diameter, `${what}.diameter`) / 2, need(s.h, `${what}.h`)];
      if (s.axis === 'x') cylinder(rgb, { x: 0, y: 0 }, rad, -h / 2, h / 2, [0, 0, 1, x, 1, 0, 0, y, 0, 1, 0, z + rad]);
      else if (s.axis === 'y') cylinder(rgb, { x: 0, y: 0 }, rad, -h / 2, h / 2, [1, 0, 0, x, 0, 0, -1, y, 0, 1, 0, z + rad]);
      else cylinder(rgb, { x, y }, rad, z, z + h);
    } else if (s.shape === 'prism') {
      const ring = (s.points ?? []).map((p) => ({ x: x + Number(p.x), y: y - Number(p.y) })).filter((p, k, all) => k === 0 || Math.hypot(p.x - all[k - 1]!.x, p.y - all[k - 1]!.y) > 1e-6);
      if (ring.length > 1 && Math.hypot(ring[0]!.x - ring.at(-1)!.x, ring[0]!.y - ring.at(-1)!.y) < 1e-6) ring.pop();
      if (ring.length < 3 || !ring.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) throw new Error(`${what}.points: three or more points {x, y}`);
      extrude(rgb, ring, z, z + need(s.h, `${what}.h`));
    } else throw new Error(`${what}.shape: box, cylinder or prism`);
  }

  const rep = o.add(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(${[axis, ...solids].join(',')}),${space})`);
  defined(def, rep);
  o.add(`MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',(${styles.join(',')}),${space})`);
  return {
    text: stepFileText(o, spec.name, `${spec.name}: made from the sizes in ${spec.source.trim()}`, time),
    size: [0, 1, 2].map((i) => +(hi[i]! - lo[i]!).toFixed(3)) as Vec3,
    leads,
    assumed: [...new Set(assumed)],
    problems,
  };
}
