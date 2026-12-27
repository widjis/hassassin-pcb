/**
 * The solder of the 3D view: joints as they look after soldering, worked out from the shape of the part's
 * leads on its pads. A picture, not a simulation of the process: it says nothing about the quality of a joint.
 *
 * Coordinates here are the board's (x, y in mm) with `h`, the height above the copper of the side looked at.
 */
import { distToSegment, pointInPolygon, type Vec2 } from '@hassassin/core';

/** Triangles of a lead: nine numbers each, x y h of the three corners. */
export type LeadTris = ArrayLike<number>;

/** A surface: points (x y h) and the triangles between them. */
export interface Surface {
  points: number[];
  index: number[];
}

/** Rings from the edge of a pad to its middle. */
const RINGS = 12;
/** Solder left on the pad itself, mm. */
const FILM = 0.03;
/** A lead touches the pad when it comes this close to it, mm. */
const TOUCH = 0.13;
/** Solder does not climb higher than this, mm. */
const CLIMB = 0.6;

/** The ring with points added, so that none lie further apart than `step`. */
function fine(ring: Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const n = Math.max(1, Math.min(24, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step)));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  });
  return out;
}

const middle = (ring: Vec2[]): Vec2 => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of ring) (x0 = Math.min(x0, p.x)), (y0 = Math.min(y0, p.y)), (x1 = Math.max(x1, p.x)), (y1 = Math.max(y1, p.y));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
};

/** Rings joined into a surface, from the outermost to the innermost, closed in the middle. */
function skin(rings: { x: number; y: number; h: number }[][], end: { x: number; y: number; h: number }): Surface {
  const points = [...rings.flat(), end].flatMap((p) => [p.x, p.y, p.h]);
  const n = rings[0]!.length;
  const last = rings.length * n;
  const index: number[] = [];
  for (let r = 0; r < rings.length; r++)
    for (let i = 0; i < n; i++) {
      const a = r * n + i;
      const b = r * n + ((i + 1) % n);
      if (r + 1 < rings.length) index.push(a, b, a + n, b, b + n, a + n);
      else index.push(a, b, last);
    }
  return { points, index };
}

/**
 * Where leads stand on a pad: for every cell of a grid the way to the nearest cell a lead touches, and how
 * high the lead is there. Null when nothing touches the pad.
 */
function footprintOf(ring: Vec2[], tris: LeadTris): ((p: Vec2) => { d: number; top: number }) | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of ring) (x0 = Math.min(x0, p.x)), (y0 = Math.min(y0, p.y)), (x1 = Math.max(x1, p.x)), (y1 = Math.max(y1, p.y));
  const step = Math.max(0.02, Math.min(x1 - x0, y1 - y0) / 16, Math.max(x1 - x0, y1 - y0) / 48);
  const nx = Math.ceil((x1 - x0) / step) + 1;
  const ny = Math.ceil((y1 - y0) / step) + 1;
  const low = new Float32Array(nx * ny).fill(Infinity);
  const high = new Float32Array(nx * ny).fill(-Infinity);
  for (let t = 0; t + 8 < tris.length; t += 9) {
    const [ax, ay, ah, bx, by, bh, cx, cy, ch] = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => tris[t + k]!) as [number, number, number, number, number, number, number, number, number];
    if (Math.max(ax, bx, cx) < x0 || Math.min(ax, bx, cx) > x1 || Math.max(ay, by, cy) < y0 || Math.min(ay, by, cy) > y1) continue;
    const long = Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - ax, cy - ay), Math.hypot(cx - bx, cy - by));
    const n = Math.max(1, Math.min(96, Math.ceil(long / (step * 0.7))));
    for (let i = 0; i <= n; i++)
      for (let j = 0; i + j <= n; j++) {
        const u = i / n;
        const v = j / n;
        const gx = Math.round((ax + (bx - ax) * u + (cx - ax) * v - x0) / step);
        const gy = Math.round((ay + (by - ay) * u + (cy - ay) * v - y0) / step);
        if (gx < 0 || gy < 0 || gx >= nx || gy >= ny) continue;
        const h = ah + (bh - ah) * u + (ch - ah) * v;
        const k = gy * nx + gx;
        if (h < low[k]!) low[k] = h;
        if (h > high[k]!) high[k] = h;
      }
  }
  const d = new Float32Array(nx * ny).fill(Infinity);
  const top = new Float32Array(nx * ny);
  let any = false;
  for (let k = 0; k < d.length; k++) if (low[k]! < TOUCH && high[k]! > 0) (any = true), (d[k] = 0), (top[k] = high[k]!);
  if (!any) return null;
  // Ways over the grid, forth and back; each cell takes the height of the lead it is nearest to.
  const from = (k: number, m: number, w: number) => {
    if (d[m]! + w < d[k]!) (d[k] = d[m]! + w), (top[k] = top[m]!);
  };
  const diag = step * Math.SQRT2;
  for (let y = 0; y < ny; y++)
    for (let x = 0; x < nx; x++) {
      const k = y * nx + x;
      if (x) from(k, k - 1, step);
      if (y) from(k, k - nx, step);
      if (x && y) from(k, k - nx - 1, diag);
      if (x + 1 < nx && y) from(k, k - nx + 1, diag);
    }
  for (let y = ny - 1; y >= 0; y--)
    for (let x = nx - 1; x >= 0; x--) {
      const k = y * nx + x;
      if (x + 1 < nx) from(k, k + 1, step);
      if (y + 1 < ny) from(k, k + nx, step);
      if (x + 1 < nx && y + 1 < ny) from(k, k + nx + 1, diag);
      if (x && y + 1 < ny) from(k, k + nx - 1, diag);
    }
  // Between the cells: a mean of the four round the point, so that no steps of the grid show in the solder.
  return (p) => {
    const fx = Math.max(0, Math.min(nx - 1.001, (p.x - x0) / step));
    const fy = Math.max(0, Math.min(ny - 1.001, (p.y - y0) / step));
    const k = Math.floor(fy) * nx + Math.floor(fx);
    const u = fx % 1;
    const v = fy % 1;
    const mean = (a: Float32Array) => (a[k]! * (1 - u) + a[k + 1]! * u) * (1 - v) + (a[k + nx]! * (1 - u) + a[k + nx + 1]! * u) * v;
    return { d: mean(d), top: mean(top) };
  };
}

/** The joint of a surface-mount pad: a thin film with a hollow fillet up to the lead; without a lead a flat bead.
 * `other`: the rest of the part, for models that do not tell their metal apart. */
export function padSolder(ring: Vec2[], tris: LeadTris, other: LeadTris = []): Surface | null {
  if (ring.length < 3) return null;
  const c = middle(ring);
  // Rings run towards the middle: a pad whose middle lies outside it is left without solder.
  if (!pointInPolygon(c, ring)) return null;
  let far = 0;
  for (const p of ring) far = Math.max(far, Math.hypot(p.x - c.x, p.y - c.y));
  const edge = fine(ring, Math.max(0.04, far / 14));
  const lead = footprintOf(ring, tris) ?? footprintOf(ring, other);
  const height = (p: Vec2): number => {
    let e = Infinity;
    for (let i = 0; i < ring.length; i++) e = Math.min(e, distToSegment(p, ring[i]!, ring[(i + 1) % ring.length]!));
    if (!lead) return Math.min(0.12, far * 0.3) * Math.sqrt(Math.min(1, e / (far * 0.6)));
    const { d, top } = lead(p);
    const climb = Math.min(CLIMB, top * 0.7);
    const run = Math.min(d + e, climb * 1.2 + 0.15);
    return FILM * Math.min(1, e / 0.05) + climb * Math.max(0, 1 - d / Math.max(1e-6, run)) ** 2 * Math.min(1, e / 0.03);
  };
  const rings = Array.from({ length: RINGS }, (_, r) =>
    edge.map((q) => {
      // Closer together at the edge, where the surface bends.
      const s = 1 - (r / RINGS) ** 1.3;
      const p = { x: c.x + (q.x - c.x) * s, y: c.y + (q.y - c.y) * s };
      return { ...p, h: r ? height(p) : 0 };
    }),
  );
  // Liquid solder has no creases: each point is drawn to the mean of its neighbours, the edge stays.
  for (let pass = 0; pass < 4; pass++) {
    const was = rings.map((g) => g.map((p) => p.h));
    for (let k = 1; k < RINGS; k++)
      rings[k]!.forEach((p, i) => {
        const n = edge.length;
        const around = [was[k]![(i + 1) % n]!, was[k]![(i + n - 1) % n]!, was[k - 1]![i]!, was[Math.min(RINGS - 1, k + 1)]![i]!];
        p.h = was[k]![i]! * 0.4 + (around.reduce((a, b) => a + b, 0) / 4) * 0.6;
      });
  }
  return skin(rings, { ...c, h: height(c) });
}

/** The pin in a hole: how thick it is and how far it stands out on this side (0: it does not reach through). */
export function pinIn(centre: Vec2, holeR: number, tris: LeadTris): { r: number; out: number } | null {
  let r = 0;
  let out = -Infinity;
  for (let t = 0; t + 8 < tris.length; t += 9)
    for (const k of [0, 3, 6]) {
      const d = Math.hypot(tris[t + k]! - centre.x, tris[t + k + 1]! - centre.y);
      if (d > holeR * 1.02) continue;
      r = Math.max(r, d);
      out = Math.max(out, tris[t + k + 2]!);
    }
  return r > 0 ? { r, out: Math.max(0, out) } : null;
}

/** The joint round a pin: a hollow cone from the edge of the pad up the pin; low on the side of the part. */
export function pinSolder(ring: Vec2[], centre: Vec2, pin: { r: number; out: number }, partSide: boolean): Surface | null {
  if (ring.length < 3 || !(pin.r > 0)) return null;
  const edge = fine(ring, Math.max(0.05, pin.r / 3));
  let near = Infinity;
  for (let i = 0; i < ring.length; i++) near = Math.min(near, distToSegment(centre, ring[i]!, ring[(i + 1) % ring.length]!));
  const wide = near - pin.r;
  if (!(wide > 0.02)) return null;
  const up = partSide ? Math.min(0.2, wide * 0.4) : Math.min(1.4, wide * 1.5, pin.out > 0.1 ? pin.out * 0.8 : 0.15);
  // The rings end a little inside the pin, so that no gap shows round a square one.
  const inner = pin.r * 0.65;
  const rings = Array.from({ length: RINGS }, (_, r) => {
    const s = r / (RINGS - 1);
    return edge.map((q) => {
      const l = Math.hypot(q.x - centre.x, q.y - centre.y) || 1;
      const rho = l + (inner - l) * s;
      const t = Math.max(0, Math.min(1, (l - rho) / Math.max(1e-6, l - pin.r)));
      return { x: centre.x + ((q.x - centre.x) / l) * rho, y: centre.y + ((q.y - centre.y) / l) * rho, h: 0.004 + up * t ** 2.2 };
    });
  });
  return skin(rings, { ...centre, h: rings[RINGS - 1]![0]!.h });
}
