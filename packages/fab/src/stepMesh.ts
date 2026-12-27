/**
 * Triangles of a STEP model, for the 3D view and to know its size (docs/09-kicad-basics.md, K13). Reads
 * boundary representations with planes, cylinders, cones, spheres, tori, B-spline surfaces and surfaces of
 * extrusion or revolution. Each face is laid out in the two parameters of its surface, cut into triangles
 * there and refined where the surface bends. A face that cannot be read is counted and left out.
 */
import earcut from 'earcut';
import { parseStep, partOf, Ref, StepProblem, type StepEntity, type StepFile, type StepTyped, type StepValue } from './stepText.ts';

export type P3 = [number, number, number];
type P2 = [number, number];
/** Rows of a rotation and a shift: x' = m[0]x + m[1]y + m[2]z + m[3], … */
export type Mat = number[];

export interface StepMesh {
  /** Triangles (9 numbers each, mm) by colour (red, green, blue, 0 – 1). */
  parts: { color: P3; positions: Float32Array }[];
  faces: number;
  /** Faces that could not be read. */
  skipped: number;
  min: P3;
  max: P3;
}

const TOL = 0.02;
const GREY: P3 = [0.6, 0.6, 0.62];
const TAU = Math.PI * 2;
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: P3): P3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const along = (o: P3, ...t: [P3, number][]): P3 => t.reduce<P3>((p, [d, k]) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k], [...o]);
const dist = (a: P3, b: P3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const IDENTITY_MAT: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
export const applyMat = (m: Mat, p: P3): P3 => [m[0]! * p[0] + m[1]! * p[1] + m[2]! * p[2] + m[3]!, m[4]! * p[0] + m[5]! * p[1] + m[6]! * p[2] + m[7]!, m[8]! * p[0] + m[9]! * p[1] + m[10]! * p[2] + m[11]!];
export const mulMat = (a: Mat, b: Mat): Mat => {
  const out: Mat = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out.push(a[r * 4]! * b[c]! + a[r * 4 + 1]! * b[4 + c]! + a[r * 4 + 2]! * b[8 + c]! + (c === 3 ? a[r * 4 + 3]! : 0));
  return out;
};

interface Frame {
  o: P3;
  x: P3;
  y: P3;
  z: P3;
}
interface Curve {
  at(t: number): P3;
  t0: number;
  t1: number;
  period?: number;
  /** Parameter of a point on the curve. */
  of(p: P3): number;
  /** Pieces to cut the stretch from a to b into. */
  cuts(a: number, b: number): number;
}
interface Surface {
  at(u: number, v: number): P3;
  uv(p: P3, near?: P2): P2;
  period: [number | null, number | null];
  /** Largest piece in u and v that still follows the surface. */
  step: P2;
  /** v where the surface comes to a point (a pole, the tip of a cone). */
  poles: number[];
  flat?: boolean;
}

const arcStep = (r: number) => Math.min(Math.PI / 4, Math.max(Math.PI / 18, 2 * Math.acos(Math.max(0, 1 - TOL / Math.max(r, TOL)))));

/** The t in [t0, t1] where f is smallest. */
function nearest(f: (t: number) => number, t0: number, t1: number, n: number): number {
  let best = t0;
  let fb = Infinity;
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    const d = f(t);
    if (d < fb) (fb = d), (best = t);
  }
  let h = (t1 - t0) / n;
  for (let k = 0; k < 40 && h > 1e-12; k++) {
    const [a, b] = [Math.max(t0, best - h), Math.min(t1, best + h)];
    const [fa, fc] = [f(a), f(b)];
    if (fa < fb && fa <= fc) (best = a), (fb = fa);
    else if (fc < fb) (best = b), (fb = fc);
    else h /= 2;
  }
  return best;
}

/** Values of the non-zero B-spline basis functions at t, and the first control point they belong to. */
function basis(t: number, deg: number, knots: number[], count: number): { first: number; b: number[] } {
  let k = deg;
  while (k < count - 1 && t >= knots[k + 1]!) k++;
  const b = [1];
  for (let d = 1; d <= deg; d++) {
    const next = new Array<number>(d + 1).fill(0);
    for (let i = 0; i < d; i++) {
      const lo = knots[k - d + 1 + i]!;
      const hi = knots[k + 1 + i]!;
      const w = hi > lo ? (t - lo) / (hi - lo) : 0;
      next[i] = next[i]! + b[i]! * (1 - w);
      next[i + 1] = next[i + 1]! + b[i]! * w;
    }
    b.splice(0, b.length, ...next);
  }
  return { first: k - deg, b };
}
const spread = (mult: number[], knots: number[]) => knots.flatMap((k, i) => new Array<number>(mult[i] ?? 1).fill(k));

class Reader {
  private edges = new Map<number, P3[]>();
  private f: StepFile;
  /** Radians per angle unit of the file. */
  private angle: number;
  constructor(f: StepFile, angle: number) {
    this.f = f;
    this.angle = angle;
  }

  ent(v: StepValue | undefined): StepEntity {
    const e = v instanceof Ref ? this.f.get(v.id) : undefined;
    if (!e) throw new StepProblem('A reference leads nowhere.');
    return e;
  }
  get(v: StepValue | undefined, ...types: string[]): StepTyped {
    const p = partOf(this.ent(v), ...types);
    if (!p) throw new StepProblem(`Expected ${types[0]}.`);
    return p;
  }
  point(v: StepValue | undefined): P3 {
    const c = this.get(v, 'CARTESIAN_POINT').args[1] as number[];
    return [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0];
  }
  private dir(v: StepValue | undefined): P3 | null {
    if (!(v instanceof Ref)) return null;
    const c = this.get(v, 'DIRECTION').args[1] as number[];
    return norm([c[0] ?? 0, c[1] ?? 0, c[2] ?? 0]);
  }
  frame(v: StepValue | undefined): Frame {
    const a = this.get(v, 'AXIS2_PLACEMENT_3D').args;
    const z = this.dir(a[2]) ?? [0, 0, 1];
    let x = this.dir(a[3]) ?? (Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
    x = norm(along(x, [z, -dot(x, z)]));
    return { o: this.point(a[1]), x, y: cross(z, x), z };
  }

  curve(v: StepValue | undefined): Curve {
    const e = this.ent(v);
    const via = partOf(e, 'SURFACE_CURVE', 'SEAM_CURVE', 'INTERSECTION_CURVE', 'TRIMMED_CURVE');
    if (via) return this.curve(via.args[1]);
    const line = partOf(e, 'LINE');
    if (line) {
      const o = this.point(line.args[1]);
      const vec = this.get(line.args[2], 'VECTOR').args;
      const d = this.dir(vec[1])!;
      return { at: (t) => along(o, [d, t]), of: (p) => dot(sub(p, o), d), t0: -1e3, t1: 1e3, cuts: () => 1 };
    }
    const round = partOf(e, 'CIRCLE', 'ELLIPSE');
    if (round) {
      const g = this.frame(round.args[1]);
      const a = Number(round.args[2]);
      const b = round.type === 'ELLIPSE' ? Number(round.args[3]) : a;
      const st = arcStep(Math.max(a, b));
      return {
        at: (t) => along(g.o, [g.x, a * Math.cos(t)], [g.y, b * Math.sin(t)]),
        of: (p) => Math.atan2(dot(sub(p, g.o), g.y) / b, dot(sub(p, g.o), g.x) / a),
        t0: 0, t1: TAU, period: TAU,
        cuts: (from, to) => Math.max(1, Math.ceil(Math.abs(to - from) / st - 1e-6)),
      };
    }
    const open = partOf(e, 'HYPERBOLA', 'PARABOLA');
    if (open) {
      const g = this.frame(open.args[1]);
      const a = Number(open.args[2]);
      const b = Number(open.args[3] ?? 0);
      const y = (p: P3) => dot(sub(p, g.o), g.y);
      return open.type === 'HYPERBOLA'
        ? { at: (t) => along(g.o, [g.x, a * Math.cosh(t)], [g.y, b * Math.sinh(t)]), of: (p) => Math.asinh(y(p) / b), t0: -3, t1: 3, cuts: (s, e) => Math.max(2, Math.ceil(Math.abs(e - s) * 6)) }
        : { at: (t) => along(g.o, [g.x, a * t * t], [g.y, 2 * a * t]), of: (p) => y(p) / (2 * a), t0: -3, t1: 3, cuts: (s, e) => Math.max(2, Math.ceil(Math.abs(e - s) * 6)) };
    }
    const poly = partOf(e, 'POLYLINE');
    const spline = partOf(e, 'B_SPLINE_CURVE_WITH_KNOTS', 'B_SPLINE_CURVE');
    if (poly || spline) {
      // A complex entity holds the parts apart, without the name that comes first in a simple one.
      const own = partOf(e, 'B_SPLINE_CURVE');
      const k = partOf(e, 'B_SPLINE_CURVE_WITH_KNOTS');
      const simple = !own && k;
      const deg = poly ? 1 : Number(simple ? k!.args[1] : own!.args[0]);
      const ctrl = ((poly ? poly.args[1] : simple ? k!.args[2] : own!.args[1]) as StepValue[]).map((c) => this.point(c));
      const at0 = simple ? 6 : 0;
      const knots = poly || !k ? [0, ...ctrl.map((_, i) => i), ctrl.length - 1] : spread(k.args[at0] as number[], k.args[at0 + 1] as number[]);
      const w = (partOf(e, 'RATIONAL_B_SPLINE_CURVE')?.args[0] as number[] | undefined) ?? null;
      if (knots.length !== ctrl.length + deg + 1) throw new StepProblem('A B-spline curve has the wrong number of knots.');
      const [t0, t1] = [knots[deg]!, knots[ctrl.length]!];
      const at = (t: number): P3 => {
        const { first, b } = basis(Math.min(t1, Math.max(t0, t)), deg, knots, ctrl.length);
        let p: P3 = [0, 0, 0];
        let sum = 0;
        b.forEach((x, i) => {
          const k = x * (w?.[first + i] ?? 1);
          p = along(p, [ctrl[first + i]!, k]);
          sum += k;
        });
        return [p[0] / sum, p[1] / sum, p[2] / sum];
      };
      const spans = new Set(knots.filter((t) => t >= t0 && t <= t1)).size - 1;
      const n = Math.max(1, spans) * (deg === 1 ? 1 : 6);
      return { at, t0, t1, of: (p) => nearest((t) => dist(at(t), p), t0, t1, Math.max(16, n)), cuts: (a, b) => Math.max(1, Math.ceil((n * Math.abs(b - a)) / (t1 - t0))) };
    }
    throw new StepProblem(`A curve of type ${e[0]?.type} is not read.`);
  }

  /** Points of an edge from its start to its end. */
  private edge(v: StepValue | undefined): P3[] {
    const id = (v as Ref).id;
    const had = this.edges.get(id);
    if (had) return had;
    const a = this.get(v, 'EDGE_CURVE').args;
    const p = this.point(this.get(a[1], 'VERTEX_POINT').args[1]);
    const q = this.point(this.get(a[2], 'VERTEX_POINT').args[1]);
    const same = a[4] !== '.F.';
    const closed = (a[1] as Ref).id === (a[2] as Ref).id;
    const c = this.curve(a[3]);
    let pts: P3[] = [p, q];
    if (c.cuts(c.t0, c.t1) > 1 || closed) {
      let [s, e] = closed && !c.period ? (same ? [c.t0, c.t1] : [c.t1, c.t0]) : [c.of(p), c.of(q)];
      if (c.period) {
        if (closed) e = s + (same ? c.period : -c.period);
        else if (same) while (e <= s + 1e-9) e += c.period;
        else while (e >= s - 1e-9) e -= c.period;
      }
      const n = Math.max(closed ? 8 : 1, c.cuts(s, e));
      pts = [p];
      for (let i = 1; i < n; i++) pts.push(c.at(s + ((e - s) * i) / n));
      pts.push(q);
    }
    this.edges.set(id, pts);
    return pts;
  }

  /** A closed ring of points without the last one repeated. */
  private loop(v: StepValue | undefined): P3[] {
    const e = this.ent(v);
    const poly = partOf(e, 'POLY_LOOP');
    if (poly) return (poly.args[1] as StepValue[]).map((p) => this.point(p));
    if (partOf(e, 'VERTEX_LOOP')) return [];
    const out: P3[] = [];
    for (const o of this.get(v, 'EDGE_LOOP').args[1] as StepValue[]) {
      const a = this.get(o, 'ORIENTED_EDGE').args;
      const pts = this.edge(a[3]);
      out.push(...(a[4] === '.F.' ? [...pts].reverse() : pts).slice(0, -1));
    }
    return out;
  }

  surface(v: StepValue | undefined): Surface {
    const e = this.ent(v);
    const simple = partOf(e, 'PLANE', 'CYLINDRICAL_SURFACE', 'CONICAL_SURFACE', 'SPHERICAL_SURFACE', 'TOROIDAL_SURFACE', 'DEGENERATE_TOROIDAL_SURFACE');
    if (simple) {
      const g = this.frame(simple.args[1]);
      const R = Number(simple.args[2] ?? 0);
      const local = (p: P3): P3 => {
        const d = sub(p, g.o);
        return [dot(d, g.x), dot(d, g.y), dot(d, g.z)];
      };
      const ring = (u: number, r: number, z: number) => along(g.o, [g.x, r * Math.cos(u)], [g.y, r * Math.sin(u)], [g.z, z]);
      const lon = (l: P3) => Math.atan2(l[1], l[0]);
      switch (simple.type) {
        case 'PLANE':
          return { flat: true, at: (u, w) => along(g.o, [g.x, u], [g.y, w]), uv: (p) => local(p).slice(0, 2) as P2, period: [null, null], step: [Infinity, Infinity], poles: [] };
        case 'CYLINDRICAL_SURFACE':
          return { at: (u, w) => ring(u, R, w), uv: (p) => [lon(local(p)), local(p)[2]], period: [TAU, null], step: [arcStep(R), Infinity], poles: [] };
        case 'CONICAL_SURFACE': {
          const k = Math.tan(Number(simple.args[3]) * this.angle);
          return { at: (u, w) => ring(u, R + w * k, w), uv: (p) => [lon(local(p)), local(p)[2]], period: [TAU, null], step: [arcStep(Math.max(R, 0.5)), Infinity], poles: [-R / k] };
        }
        case 'SPHERICAL_SURFACE': {
          const st = arcStep(R);
          return { at: (u, w) => ring(u, R * Math.cos(w), R * Math.sin(w)), uv: (p) => { const l = local(p); return [lon(l), Math.atan2(l[2], Math.hypot(l[0], l[1]))]; }, period: [TAU, null], step: [st, st], poles: [-Math.PI / 2, Math.PI / 2] };
        }
        default: {
          const r = Number(simple.args[3]);
          return { at: (u, w) => ring(u, R + r * Math.cos(w), r * Math.sin(w)), uv: (p) => { const l = local(p); return [lon(l), Math.atan2(l[2], Math.hypot(l[0], l[1]) - R)]; }, period: [TAU, TAU], step: [arcStep(R + r), arcStep(r)], poles: [] };
        }
      }
    }
    const ext = partOf(e, 'SURFACE_OF_LINEAR_EXTRUSION');
    if (ext) {
      const c = this.curve(ext.args[1]);
      const vec = this.get(ext.args[2], 'VECTOR').args;
      const d = this.dir(vec[1])!;
      const off = (p: P3, t: number) => {
        const x = sub(p, c.at(t));
        return Math.hypot(...along(x, [d, -dot(x, d)]));
      };
      const n = Math.max(16, c.cuts(c.t0, c.t1));
      return {
        at: (u, w) => along(c.at(u), [d, w]),
        uv: (p) => { const t = nearest((x) => off(p, x), c.t0, c.t1, n); return [t, dot(sub(p, c.at(t)), d)]; },
        period: [c.period ?? null, null], step: [(c.t1 - c.t0) / Math.max(1, c.cuts(c.t0, c.t1)), Infinity], poles: [],
      };
    }
    const rev = partOf(e, 'SURFACE_OF_REVOLUTION');
    if (rev) {
      const c = this.curve(rev.args[1]);
      const ax = this.get(rev.args[2], 'AXIS1_PLACEMENT').args;
      const o = this.point(ax[1]);
      const z = this.dir(ax[2]) ?? [0, 0, 1];
      const rz = (p: P3): P2 => {
        const d = sub(p, o);
        const h = dot(d, z);
        return [Math.hypot(...along(d, [z, -h])), h];
      };
      const turn = (p: P3, a: number): P3 => {
        const d = sub(p, o);
        const h = dot(d, z);
        const x = along(d, [z, -h]);
        return along(o, [z, h], [x, Math.cos(a)], [cross(z, x), Math.sin(a)]);
      };
      const line = c.cuts(c.t0, c.t1) === 1;
      const n = Math.max(16, c.cuts(c.t0, c.t1));
      const far = Math.max(...Array.from({ length: 9 }, (_, i) => rz(c.at(line ? 0 : c.t0 + ((c.t1 - c.t0) * i) / 8))[0]));
      return {
        at: (u, w) => turn(c.at(w), u),
        uv: (p) => {
          const [r, h] = rz(p);
          const t = nearest((x) => { const q = rz(c.at(x)); return Math.hypot(q[0] - r, q[1] - h); }, c.t0, c.t1, line ? 2000 : n);
          const [a, b] = [sub(c.at(t), o), sub(p, o)];
          return [Math.atan2(dot(cross(a, b), z), dot(a, b) - dot(a, z) * dot(b, z)), t];
        },
        period: [TAU, c.period ?? null], step: [arcStep(far), line ? Infinity : (c.t1 - c.t0) / Math.max(1, c.cuts(c.t0, c.t1))], poles: [],
      };
    }
    const k = partOf(e, 'B_SPLINE_SURFACE_WITH_KNOTS');
    if (k) {
      const own = partOf(e, 'B_SPLINE_SURFACE');
      const a = own ? own.args : k.args.slice(1);
      const [du, dv] = [Number(a[0]), Number(a[1])];
      const ctrl = (a[2] as StepValue[][]).map((row) => row.map((c) => this.point(c)));
      const q = own ? 0 : 8;
      const ku = spread(k.args[q] as number[], k.args[q + 2] as number[]);
      const kv = spread(k.args[q + 1] as number[], k.args[q + 3] as number[]);
      const w = partOf(e, 'RATIONAL_B_SPLINE_SURFACE')?.args[0] as number[][] | undefined;
      const [nu, nv] = [ctrl.length, ctrl[0]!.length];
      if (ku.length !== nu + du + 1 || kv.length !== nv + dv + 1) throw new StepProblem('A B-spline surface has the wrong number of knots.');
      const lim = [ku[du]!, ku[nu]!, kv[dv]!, kv[nv]!] as const;
      const at = (u: number, v: number): P3 => {
        const bu = basis(Math.min(lim[1], Math.max(lim[0], u)), du, ku, nu);
        const bv = basis(Math.min(lim[3], Math.max(lim[2], v)), dv, kv, nv);
        const p: P3 = [0, 0, 0];
        let sum = 0;
        for (let i = 0; i <= du; i++)
          for (let j = 0; j <= dv; j++) {
            const c = ctrl[bu.first + i]![bv.first + j]!;
            const x = bu.b[i]! * bv.b[j]! * (w?.[bu.first + i]?.[bv.first + j] ?? 1);
            p[0] += c[0] * x;
            p[1] += c[1] * x;
            p[2] += c[2] * x;
            sum += x;
          }
        return [p[0] / sum, p[1] / sum, p[2] / sum];
      };
      const spans = (ks: number[], lo: number, hi: number) => Math.max(1, new Set(ks.filter((t) => t >= lo && t <= hi)).size - 1);
      const cu = spans(ku, lim[0], lim[1]) * (du === 1 ? 1 : 4);
      const cv = spans(kv, lim[2], lim[3]) * (dv === 1 ? 1 : 4);
      const [gu, gv] = [Math.min(24, Math.max(6, cu)), Math.min(24, Math.max(6, cv))];
      const grid: [number, number, P3][] = [];
      for (let i = 0; i <= gu; i++) for (let j = 0; j <= gv; j++) {
        const [u, v] = [lim[0] + ((lim[1] - lim[0]) * i) / gu, lim[2] + ((lim[3] - lim[2]) * j) / gv];
        grid.push([u, v, at(u, v)]);
      }
      // Closed on itself: both ends of one parameter lie on the same points.
      const same = (f: (i: number) => [P3, P3], n: number) => Array.from({ length: n }, (_, i) => f(i)).every(([x, y]) => dist(x, y) < 1e-5);
      const wrapU = same((j) => [at(lim[0], grid[j]![1]), at(lim[1], grid[j]![1])], gv + 1);
      const wrapV = same((i) => [at(grid[i * (gv + 1)]![0], lim[2]), at(grid[i * (gv + 1)]![0], lim[3])], gu + 1);
      return {
        at: (u, v) => {
          const fold = (t: number, lo: number, hi: number, wrap: boolean) => (wrap && (t < lo || t > hi) ? lo + ((((t - lo) % (hi - lo)) + (hi - lo)) % (hi - lo)) : t);
          return at(fold(u, lim[0], lim[1], wrapU), fold(v, lim[2], lim[3], wrapV));
        },
        uv: (p, near) => {
          let best: P2 = [grid[0]![0], grid[0]![1]];
          let fb = Infinity;
          for (const [u, v, q] of grid) {
            // Where the surface closes, the side next to the point before is meant.
            const d = dist(p, q) + (near ? 1e-6 * (Math.abs(u - near[0]) / (lim[1] - lim[0]) + Math.abs(v - near[1]) / (lim[3] - lim[2])) : 0);
            if (d < fb) (fb = d), (best = [u, v]);
          }
          let [hu, hv] = [(lim[1] - lim[0]) / gu, (lim[3] - lim[2]) / gv];
          fb = dist(p, at(...best));
          const clampU = (u: number) => Math.min(lim[1], Math.max(lim[0], u));
          const clampV = (v: number) => Math.min(lim[3], Math.max(lim[2], v));
          // Along the surface's own slope first; the search below settles what that leaves.
          for (let i = 0; i < 20 && fb > 1e-6; i++) {
            const [eu, ev] = [(lim[1] - lim[0]) * 1e-5, (lim[3] - lim[2]) * 1e-5];
            const slope = (a: P2, b: P2): P3 => { const d = sub(at(...b), at(...a)); const h = b[0] - a[0] + (b[1] - a[1]); return [d[0] / h, d[1] / h, d[2] / h]; };
            const su = slope([clampU(best[0] - eu), best[1]], [clampU(best[0] + eu), best[1]]);
            const sv = slope([best[0], clampV(best[1] - ev)], [best[0], clampV(best[1] + ev)]);
            const d = sub(p, at(...best));
            const [a, b, c, x, y] = [dot(su, su), dot(su, sv), dot(sv, sv), dot(su, d), dot(sv, d)];
            const det = a * c - b * b;
            if (!(det > 1e-18 * a * c)) break;
            const to: P2 = [clampU(best[0] + (x * c - y * b) / det), clampV(best[1] + (y * a - x * b) / det)];
            const dn = dist(p, at(...to));
            if (dn >= fb) break;
            best = to;
            fb = dn;
          }
          for (let i = 0; i < 60 && fb > 1e-6; i++) {
            let moved = false;
            for (const [x, y] of [[hu, 0], [-hu, 0], [0, hv], [0, -hv], [hu, hv], [-hu, -hv], [hu, -hv], [-hu, hv]] as P2[]) {
              const c: P2 = [clampU(best[0] + x), clampV(best[1] + y)];
              const d = dist(p, at(...c));
              if (d < fb - 1e-12) (fb = d), (best = c), (moved = true);
            }
            if (!moved) (hu /= 2), (hv /= 2);
          }
          return best;
        },
        period: [wrapU ? lim[1] - lim[0] : null, wrapV ? lim[3] - lim[2] : null], step: [(lim[1] - lim[0]) / cu, (lim[3] - lim[2]) / cv], poles: [],
      };
    }
    throw new StepProblem(`A surface of type ${e[0]?.type} is not read.`);
  }

  /** Triangles of a face, turned outwards. */
  face(v: StepValue | undefined, emit: (a: P3, b: P3, c: P3) => void): void {
    const a = this.get(v, 'ADVANCED_FACE', 'FACE_SURFACE').args;
    const s = this.surface(a[2]);
    const same = a[3] !== '.F.';
    const rings: { uv: P2[]; at: (P3 | null)[]; wrap: P2; ahead: boolean }[] = [];
    for (const b of a[1] as StepValue[]) {
      const bound = this.get(b, 'FACE_OUTER_BOUND', 'FACE_BOUND');
      const pts = this.loop(bound.args[1]);
      if (pts.length < 2) continue;
      rings.push({ ...this.lay(s, pts), ahead: (bound.args[2] !== '.F.') === same });
    }
    const area = (r: P2[]) => r.reduce((x, p, i) => x + p[0] * r[(i + 1) % r.length]![1] - r[(i + 1) % r.length]![0] * p[1], 0) / 2;
    // Loops that run once round the surface: two bound a band, one closes at a pole.
    for (const k of [0, 1] as const) {
      const P = s.period[k];
      if (!P) continue;
      const round = rings.filter((r) => Math.abs(r.wrap[k]) > P / 2);
      if (!round.length) continue;
      const m = k === 0 ? 1 : 0;
      const [r, q] = round;
      const close = (x: (typeof rings)[number]) => {
        const end: P2 = [...x.uv[0]!];
        end[k] += x.wrap[k];
        return { uv: [...x.uv, end], at: [...x.at, x.at[0]!] };
      };
      const one = close(r!);
      let two: { uv: P2[]; at: (P3 | null)[] };
      if (q) {
        two = close(q);
        if (Math.sign(q.wrap[k]) === Math.sign(r!.wrap[k])) two = { uv: [...two.uv].reverse(), at: [...two.at].reverse() };
        const shift = Math.round((one.uv[one.uv.length - 1]![k] - two.uv[0]![k]) / P) * P;
        two.uv = two.uv.map((p) => { const x: P2 = [...p]; x[k] += shift; return x; });
      } else {
        const up = r!.wrap[k] > 0 === r!.ahead;
        const here = r!.uv[0]![m];
        const pole = k === 0 ? s.poles.filter((x) => (s.poles.length === 1 ? true : up ? x > here : x < here))[0] : undefined;
        if (pole === undefined) throw new StepProblem('A face runs round its surface without an end.');
        const [x0, x1] = [one.uv[0]![k], one.uv[one.uv.length - 1]![k]];
        const tip = s.at(x0, pole);
        two = { uv: [[x1, pole], [x0, pole]], at: [tip, tip] };
      }
      rings.splice(0, rings.length, { uv: [...one.uv, ...two.uv], at: [...one.at, ...two.at], wrap: [0, 0], ahead: true }, ...rings.filter((x) => !round.includes(x)));
    }
    if (!rings.length) {
      // No edge at all: the whole closed surface.
      const [pu, pv] = s.period;
      const [v0, v1] = pv ? [0, pv] : s.poles.length === 2 ? s.poles : [];
      if (!pu || v0 === undefined || v1 === undefined) throw new StepProblem('A face has no edge.');
      rings.push({ uv: [[0, v0], [pu, v0], [pu, v1], [0, v1]], at: [null, null, null, null], wrap: [0, 0], ahead: true });
    }
    rings.sort((x, y) => Math.abs(area(y.uv)) - Math.abs(area(x.uv)));
    const outer = rings[0]!;
    // A hole may have been laid out one turn away from the outline.
    for (const h of rings.slice(1))
      for (const k of [0, 1] as const) {
        const P = s.period[k];
        if (!P) continue;
        const mid = (r: P2[]) => (Math.min(...r.map((p) => p[k])) + Math.max(...r.map((p) => p[k]))) / 2;
        const shift = Math.round((mid(outer.uv) - mid(h.uv)) / P) * P;
        if (shift) h.uv = h.uv.map((p) => { const x: P2 = [...p]; x[k] += shift; return x; });
      }
    const uv = rings.flatMap((r) => r.uv);
    const at = rings.flatMap((r) => r.at).map((p, i) => p ?? s.at(...uv[i]!));
    const holes: number[] = [];
    let n = 0;
    for (const r of rings.slice(0, -1)) holes.push((n += r.uv.length));
    // Cut in even units, or a long thin layout (radians against millimetres) gives slivers.
    const [su, sv] = [Number.isFinite(s.step[0]) ? s.step[0] : 1, Number.isFinite(s.step[1]) ? s.step[1] : 1];
    const tri = earcut(uv.flatMap((p) => [p[0] / su, p[1] / sv]), holes);
    let todo: [number, number, number][] = [];
    for (let i = 0; i < tri.length; i += 3) todo.push([tri[i]!, tri[i + 1]!, tri[i + 2]!]);
    const long = (i: number, j: number) => Math.max(Math.abs(uv[i]![0] - uv[j]![0]) / s.step[0], Math.abs(uv[i]![1] - uv[j]![1]) / s.step[1]) > 1.01;
    const mids = new Map<string, number>();
    const mid = (i: number, j: number) => {
      const key = i < j ? `${i},${j}` : `${j},${i}`;
      let x = mids.get(key);
      if (x === undefined) {
        const p: P2 = [(uv[i]![0] + uv[j]![0]) / 2, (uv[i]![1] + uv[j]![1]) / 2];
        x = uv.push(p) - 1;
        at.push(s.at(...p));
        mids.set(key, x);
      }
      return x;
    };
    const out = (i: number, j: number, k: number) => {
      const [p, q, r] = [uv[i]!, uv[j]!, uv[k]!];
      const ccw = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
      if (ccw === same) emit(at[i]!, at[j]!, at[k]!);
      else emit(at[i]!, at[k]!, at[j]!);
    };
    // An edge is halved because of its own length only, so both of its triangles agree.
    for (let pass = 0; todo.length && pass < 12; pass++) {
      const next: [number, number, number][] = [];
      for (const t of todo) {
        const cut = [long(t[0], t[1]), long(t[1], t[2]), long(t[2], t[0])];
        const c = cut.filter(Boolean).length;
        if (!c || pass === 11) {
          out(...t);
          continue;
        }
        const turn = c === 1 ? cut.indexOf(true) : c === 2 ? (cut.indexOf(false) + 1) % 3 : 0;
        const [i, j, k] = [t[turn]!, t[(turn + 1) % 3]!, t[(turn + 2) % 3]!];
        const ij = mid(i, j);
        if (c === 1) next.push([i, ij, k], [ij, j, k]);
        else {
          const jk = mid(j, k);
          if (c === 2) next.push([ij, j, jk], [i, ij, jk], [i, jk, k]);
          else {
            const ki = mid(k, i);
            next.push([i, ij, ki], [ij, j, jk], [ki, jk, k], [ij, jk, ki]);
          }
        }
      }
      todo = next;
    }
  }

  /** The points of a ring in the parameters of the surface, without jumps. */
  private lay(s: Surface, pts: P3[]): { uv: P2[]; at: P3[]; wrap: P2 } {
    const raw: P2[] = [];
    for (const p of pts) raw.push(s.uv(p, raw[raw.length - 1]));
    if (s.flat) return { uv: raw, at: pts, wrap: [0, 0] };
    const atPole = raw.map((p) => s.poles.some((x) => Math.abs(p[1] - x) < 1e-4 * Math.max(1, Math.abs(x))));
    const n = raw.length;
    const first = atPole.findIndex((x) => !x);
    if (first < 0) throw new StepProblem('A face has no size.');
    const uv: P2[] = [];
    const at: P3[] = [];
    const near = (p: P2, to: P2): P2 => [0, 1].map((k) => { const P = s.period[k as 0 | 1]; return P ? p[k]! + Math.round((to[k]! - p[k]!) / P) * P : p[k]!; }) as P2;
    let last: P2 = raw[first]!;
    for (let i = 0; i < n; i++) {
      const j = (first + i) % n;
      if (atPole[j]) {
        // Every direction meets at a pole: come in on the one before, leave on the one after.
        let k = j;
        while (atPole[k]) k = (k + 1) % n;
        const after = near([raw[k]![0], last[1]], last);
        uv.push([last[0], raw[j]![1]], [after[0], raw[j]![1]]);
        at.push(pts[j]!, pts[j]!);
        last = [after[0], raw[j]![1]];
      } else {
        const p = i ? near(raw[j]!, last) : raw[j]!;
        uv.push(p);
        at.push(pts[j]!);
        last = p;
      }
    }
    const end = near(uv[0]!, last);
    return { uv, at, wrap: [end[0] - uv[0]![0], end[1] - uv[0]![1]] };
  }
}

const REPS = ['ADVANCED_BREP_SHAPE_REPRESENTATION', 'SHAPE_REPRESENTATION', 'MANIFOLD_SURFACE_SHAPE_REPRESENTATION', 'FACETED_BREP_SHAPE_REPRESENTATION', 'GEOMETRICALLY_BOUNDED_SURFACE_SHAPE_REPRESENTATION'];
const NAMED: Record<string, P3> = { black: [0.05, 0.05, 0.05], white: [1, 1, 1], red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1], yellow: [1, 1, 0], cyan: [0, 1, 1], magenta: [1, 0, 1] };

/** mm per length unit and radians per angle unit, from a representation's context. */
function unitsOf(f: StepFile, ctx: StepEntity | undefined): { mm: number; angle: number } {
  let mm = 1;
  let angle = 1;
  const units = partOf(ctx, 'GLOBAL_UNIT_ASSIGNED_CONTEXT')?.args[0];
  for (const u of Array.isArray(units) ? units : []) {
    const e = u instanceof Ref ? f.get(u.id) : undefined;
    const si = partOf(e, 'SI_UNIT')?.args;
    const conv = String(partOf(e, 'CONVERSION_BASED_UNIT')?.args[0] ?? '').toUpperCase();
    if (partOf(e, 'LENGTH_UNIT')) mm = conv.startsWith('INCH') ? 25.4 : conv.startsWith('FOOT') ? 304.8 : si ? ({ '.MILLI.': 1, '.CENTI.': 10, '.MICRO.': 0.001 } as Record<string, number>)[String(si[0])] ?? 1000 : 1;
    if (partOf(e, 'PLANE_ANGLE_UNIT') && conv.startsWith('DEGREE')) angle = Math.PI / 180;
  }
  return { mm, angle };
}

export function meshStep(text: string): StepMesh {
  const f = parseStep(text);
  const color = new Map<number, P3>();
  const colorIn = (v: StepValue, depth = 0): P3 | null => {
    if (depth > 30) return null;
    if (Array.isArray(v)) {
      for (const x of v) {
        const c = colorIn(x, depth + 1);
        if (c) return c;
      }
      return null;
    }
    if (!(v instanceof Ref)) return null;
    for (const t of f.get(v.id) ?? []) {
      if (t.type === 'COLOUR_RGB') return [Number(t.args[1]), Number(t.args[2]), Number(t.args[3])];
      if (t.type === 'DRAUGHTING_PRE_DEFINED_COLOUR') return NAMED[String(t.args[0]).toLowerCase()] ?? null;
      // The lines of a drawing have colours of their own.
      if (t.type === 'CURVE_STYLE') return null;
      const c = colorIn(t.args, depth + 1);
      if (c) return c;
    }
    return null;
  };
  // Identical or placed representations: who holds whom, and where.
  const same = new Map<number, number>();
  const root = (id: number): number => {
    let r = id;
    while (same.has(r)) r = same.get(r)!;
    return r;
  };
  const placed: { child: number; into: number; how: Ref }[] = [];
  const reps: number[] = [];
  for (const [id, e] of f) {
    if (partOf(e, ...REPS)) reps.push(id);
    const st = partOf(e, 'STYLED_ITEM', 'OVER_RIDING_STYLED_ITEM');
    if (st && st.args[2] instanceof Ref) {
      const c = colorIn(st.args[1]!);
      if (c) color.set(st.args[2].id, c);
    }
    const rel = partOf(e, 'REPRESENTATION_RELATIONSHIP') ?? (e.length === 1 ? partOf(e, 'SHAPE_REPRESENTATION_RELATIONSHIP') : undefined);
    if (!rel) continue;
    const [a, b] = [rel.args[2], rel.args[3]];
    if (!(a instanceof Ref && b instanceof Ref)) continue;
    const how = partOf(e, 'REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION')?.args[0];
    if (how instanceof Ref) placed.push({ child: a.id, into: b.id, how });
    else if (root(a.id) !== root(b.id)) same.set(root(a.id), root(b.id));
  }
  const byColor = new Map<string, { color: P3; list: number[] }>();
  const box = { min: [Infinity, Infinity, Infinity] as P3, max: [-Infinity, -Infinity, -Infinity] as P3 };
  let faces = 0;
  let skipped = 0;
  let work = 0;
  const readers = new Map<number, Reader>();
  const place = (fr: Frame): Mat => [fr.x[0], fr.y[0], fr.z[0], fr.o[0], fr.x[1], fr.y[1], fr.z[1], fr.o[1], fr.x[2], fr.y[2], fr.z[2], fr.o[2]];
  const back = (fr: Frame): Mat => [...fr.x, -dot(fr.x, fr.o), ...fr.y, -dot(fr.y, fr.o), ...fr.z, -dot(fr.z, fr.o)];
  const item = (r: Reader, v: StepValue, m: Mat, mm: number, inherited: P3 | null): void => {
    if (!(v instanceof Ref)) return;
    const e = f.get(v.id);
    const own = color.get(v.id) ?? inherited;
    const solid = partOf(e, 'MANIFOLD_SOLID_BREP', 'BREP_WITH_VOIDS', 'FACETED_BREP');
    const shells = solid ? [solid.args[1]!] : partOf(e, 'SHELL_BASED_SURFACE_MODEL')?.args[1];
    if (Array.isArray(shells)) {
      for (const sh of shells) {
        const s = sh instanceof Ref ? partOf(f.get(sh.id), 'CLOSED_SHELL', 'OPEN_SHELL') : undefined;
        const c = (sh instanceof Ref ? color.get(sh.id) : null) ?? own;
        for (const x of (s?.args[1] as StepValue[] | undefined) ?? []) {
          const tint = (x instanceof Ref ? color.get(x.id) : null) ?? c ?? GREY;
          const key = tint.map((q) => q.toFixed(3)).join();
          let bin = byColor.get(key);
          if (!bin) byColor.set(key, (bin = { color: tint, list: [] }));
          faces++;
          const mark = bin.list.length;
          try {
            r.face(x, (...t) => {
              for (const p of t) {
                const q = applyMat(m, p);
                bin.list.push(q[0] * mm, q[1] * mm, q[2] * mm);
              }
            });
            if (bin.list.length === mark || bin.list.slice(mark).some((q) => !Number.isFinite(q))) throw new StepProblem('empty');
          } catch {
            bin.list.length = mark;
            skipped++;
          }
        }
      }
      return;
    }
    const map = partOf(e, 'MAPPED_ITEM');
    if (map && work++ < 5000) {
      const src = r.get(map.args[1], 'REPRESENTATION_MAP').args;
      const to = r.frame(map.args[2]);
      visit((src[1] as Ref).id, mulMat(m, mulMat(place(to), back(r.frame(src[0])))), own);
    }
  };
  const visit = (rep: number, m: Mat, inherited: P3 | null): void => {
    if (work++ > 5000) return;
    const group = reps.filter((x) => root(x) === root(rep));
    const head = partOf(f.get(group[0] ?? rep), ...REPS);
    const ctx = head?.args[2] instanceof Ref ? f.get(head.args[2].id) : undefined;
    const { mm, angle } = unitsOf(f, ctx);
    let r = readers.get(angle);
    if (!r) readers.set(angle, (r = new Reader(f, angle)));
    for (const g of group) for (const x of (partOf(f.get(g), ...REPS)!.args[1] as StepValue[] | null) ?? []) item(r, x, m, mm, inherited);
    for (const p of placed.filter((x) => root(x.into) === root(rep))) {
      const t = r.get(p.how, 'ITEM_DEFINED_TRANSFORMATION').args;
      visit(p.child, mulMat(m, mulMat(place(r.frame(t[3])), back(r.frame(t[2])))), inherited);
    }
  };
  const inner = new Set(placed.map((p) => root(p.child)));
  for (const [, e] of f) {
    const src = partOf(e, 'REPRESENTATION_MAP')?.args[1];
    if (src instanceof Ref) inner.add(root(src.id));
  }
  for (const g of new Set(reps.map(root))) if (!inner.has(g)) visit(g, IDENTITY_MAT, null);
  if (!faces) throw new StepProblem('The STEP file has no solid or surface model.');
  const parts = [...byColor.values()].filter((b) => b.list.length).map((b) => ({ color: b.color, positions: new Float32Array(b.list) }));
  for (const p of parts)
    for (let i = 0; i < p.positions.length; i += 3)
      for (let k = 0; k < 3; k++) {
        box.min[k] = Math.min(box.min[k]!, p.positions[i + k]!);
        box.max[k] = Math.max(box.max[k]!, p.positions[i + k]!);
      }
  return { parts, faces, skipped, ...box };
}
