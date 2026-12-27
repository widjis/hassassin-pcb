/**
 * DXF drawings (docs/09-kicad-basics.md, K14): the lines, arcs, circles, polylines, ellipses and splines of
 * a text DXF file, blocks included, in mm with Y pointing down. Written from the published DXF reference.
 */
import type { Vec2 } from '@hassassin/core';

export type DxfShape =
  | { k: 'line'; a: Vec2; b: Vec2 }
  | { k: 'arc'; a: Vec2; m: Vec2; b: Vec2 }
  | { k: 'circle'; c: Vec2; r: number }
  | { k: 'poly'; pts: Vec2[]; closed: boolean };

export interface DxfDrawing {
  shapes: { layer: string; shape: DxfShape }[];
  /** The unit the file names; null when it names none (then mm is taken). */
  unit: string | null;
  /** Shapes per layer, of the layers that are switched on. */
  layers: Record<string, number>;
  /** What was not read, with how many. */
  skipped: Record<string, number>;
}

/** Millimetres per unit, by $INSUNITS. */
const UNITS: Record<number, [string, number]> = { 1: ['in', 25.4], 2: ['ft', 304.8], 4: ['mm', 1], 5: ['cm', 10], 6: ['m', 1000], 8: ['µin', 25.4e-6], 9: ['mil', 0.0254], 13: ['µm', 0.001], 14: ['dm', 100] };
export const DXF_UNITS: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, mil: 0.0254, um: 0.001 };

interface Entity {
  type: string;
  g: [number, string][];
  /** Vertices of an old-style polyline. */
  sub?: Entity[];
}

const num = (e: Entity, code: number, d = 0) => {
  const v = e.g.find((x) => x[0] === code);
  const n = v ? Number(v[1]) : NaN;
  return Number.isFinite(n) ? n : d;
};
const text = (e: Entity, code: number) => e.g.find((x) => x[0] === code)?.[1] ?? '';
const all = (e: Entity, code: number) => e.g.filter((x) => x[0] === code).map((x) => Number(x[1]));

/** Points round an arc of a circle or ellipse, close enough that a chord is within `tol` of it. */
function sweep(at: (t: number) => Vec2, t0: number, t1: number, r: number, tol: number): Vec2[] {
  const step = 2 * Math.acos(Math.max(0, 1 - tol / Math.max(r, tol)));
  const n = Math.max(2, Math.min(720, Math.ceil(Math.abs(t1 - t0) / Math.max(step, 0.01))));
  return Array.from({ length: n + 1 }, (_, i) => at(t0 + ((t1 - t0) * i) / n));
}

type Map2 = { a: number; b: number; c: number; d: number; x: number; y: number };
const ID: Map2 = { a: 1, b: 0, c: 0, d: 1, x: 0, y: 0 };
const apply = (m: Map2, p: Vec2): Vec2 => ({ x: m.a * p.x + m.c * p.y + m.x, y: m.b * p.x + m.d * p.y + m.y });
const times = (m: Map2, n: Map2): Map2 => ({ a: m.a * n.a + m.c * n.b, b: m.b * n.a + m.d * n.b, c: m.a * n.c + m.c * n.d, d: m.b * n.c + m.d * n.d, ...apply(m, { x: n.x, y: n.y }) });

export function parseDxf(source: string, opts: { unit?: string } = {}): DxfDrawing {
  if (source.startsWith('AutoCAD Binary DXF')) throw new Error('This is a binary DXF file. Save it as a text (ASCII) DXF.');
  const lines = source.split(/\r\n|\r|\n/);
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]!.trim());
    if (!Number.isInteger(code) || !lines[i]!.trim()) {
      if (!pairs.length) throw new Error('This is not a DXF file.');
      break;
    }
    pairs.push([code, lines[i + 1]!.trim()]);
  }
  if (!pairs.some(([c, v]) => c === 0 && v === 'SECTION')) throw new Error('This is not a DXF file.');

  // Sections, and the header's variables.
  let section = '';
  let insunits = 0;
  const entities: Entity[] = [];
  const blocks = new Map<string, { base: Vec2; entities: Entity[] }>();
  const off = new Set<string>();
  let block: { base: Vec2; entities: Entity[] } | null = null;
  let cur: Entity | null = null;
  let poly: Entity | null = null;
  const close = () => {
    const e = cur;
    cur = null;
    if (!e) return;
    if (section === 'TABLES') {
      // Layers that are switched off (colour below zero) or frozen.
      if (e.type === 'LAYER' && (num(e, 62, 7) < 0 || num(e, 70) & 1)) off.add(text(e, 2));
      return;
    }
    if (section === 'BLOCKS' && e.type === 'BLOCK') {
      block = { base: { x: num(e, 10), y: num(e, 20) }, entities: [] };
      blocks.set(text(e, 2), block);
      return;
    }
    if (e.type === 'ENDBLK') return void (block = null);
    if (section !== 'ENTITIES' && !(section === 'BLOCKS' && block)) return;
    if (e.type === 'SEQEND') return void (poly = null);
    if (e.type === 'VERTEX' && poly) return void poly.sub!.push(e);
    if (e.type === 'POLYLINE') (e.sub = []), (poly = e);
    (section === 'ENTITIES' ? entities : block!.entities).push(e);
  };
  for (let i = 0; i < pairs.length; i++) {
    const [code, value] = pairs[i]!;
    if (code === 0) {
      close();
      if (value === 'SECTION') section = pairs[i + 1]?.[1] ?? '';
      else if (value === 'ENDSEC') section = '';
      else if (value === 'EOF') break;
      else cur = { type: value, g: [] };
    } else if (cur) cur.g.push([code, value]);
    else if (section === 'HEADER' && code === 9 && value === '$INSUNITS') insunits = Number(pairs[i + 1]?.[1] ?? 0);
  }
  close();

  const named = UNITS[insunits];
  const mm = opts.unit ? DXF_UNITS[opts.unit] : named ? named[1] : 1;
  if (!mm) throw new Error(`Unknown unit "${opts.unit}": use ${Object.keys(DXF_UNITS).join(', ')}.`);
  const shapes: DxfDrawing['shapes'] = [];
  const skipped: Record<string, number> = {};
  const skip = (what: string) => (skipped[what] = (skipped[what] ?? 0) + 1);
  // DXF points up, the board down.
  const page: Map2 = { a: mm, b: 0, c: 0, d: -mm, x: 0, y: 0 };

  const read = (e: Entity, m0: Map2, byLayer: string, depth: number): void => {
    if (num(e, 67) === 1) return; // paper space: the title sheet, not the drawing
    const own = text(e, 8) || '0';
    const layer = own === '0' && byLayer ? byLayer : own;
    if (off.has(own)) return void skip('object on a layer that is switched off');
    // Drawn from behind: X points the other way.
    const m = num(e, 230, 1) < 0 && e.type !== 'LINE' ? times(m0, { ...ID, a: -1 }) : m0;
    const sx = Math.hypot(m.a, m.b);
    const sy = Math.hypot(m.c, m.d);
    const even = Math.abs(sx - sy) < 1e-9 * Math.max(sx, sy) && Math.abs(m.a * m.c + m.b * m.d) < 1e-9 * sx * sy;
    const tol = 0.005 / Math.max(sx, sy, 1e-9);
    const put = (shape: DxfShape): void => void shapes.push({ layer, shape });
    const P = (p: Vec2) => apply(m, p);
    const curve = (pts: Vec2[], closed: boolean) => put({ k: 'poly', pts: pts.map(P), closed });
    const arc = (c: Vec2, r: number, t0: number, t1: number) => {
      const at = (t: number) => ({ x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) });
      if (even) put({ k: 'arc', a: P(at(t0)), m: P(at((t0 + t1) / 2)), b: P(at(t1)) });
      else curve(sweep(at, t0, t1, r, tol), false);
    };
    /** Corners with their bulge: an arc to the next corner whose quarter angle has this tangent. */
    const run = (v: { p: Vec2; bulge: number }[], closed: boolean) => {
      const c = v.filter((x, i) => i === 0 || Math.hypot(x.p.x - v[i - 1]!.p.x, x.p.y - v[i - 1]!.p.y) > 1e-9 || !!x.bulge);
      if (c.length > 2 && closed && Math.hypot(c[0]!.p.x - c[c.length - 1]!.p.x, c[0]!.p.y - c[c.length - 1]!.p.y) < 1e-9) c.pop();
      if (c.length < 2) return;
      if (!c.some((x) => x.bulge)) return curve(c.map((x) => x.p), closed);
      for (let i = 0; i < c.length - (closed ? 0 : 1); i++) {
        const { p: a, bulge: q } = c[i]!;
        const b = c[(i + 1) % c.length]!.p;
        const mid = { x: (a.x + b.x) / 2 + ((b.y - a.y) * q) / 2, y: (a.y + b.y) / 2 - ((b.x - a.x) * q) / 2 };
        if (Math.abs(q) < 1e-9) put({ k: 'line', a: P(a), b: P(b) });
        else if (even) put({ k: 'arc', a: P(a), m: P(mid), b: P(b) });
        else {
          const sag = Math.abs(q) * Math.hypot(b.x - a.x, b.y - a.y) / 2;
          const r = (Math.hypot(b.x - a.x, b.y - a.y) ** 2 / 4 + sag * sag) / (2 * sag);
          const l = Math.hypot(b.x - a.x, b.y - a.y);
          const c0 = { x: mid.x - (((b.y - a.y) * Math.sign(q)) / l) * r, y: mid.y + (((b.x - a.x) * Math.sign(q)) / l) * r };
          const t0 = Math.atan2(a.y - c0.y, a.x - c0.x);
          curve(sweep((t) => ({ x: c0.x + r * Math.cos(t), y: c0.y + r * Math.sin(t) }), t0, t0 + 4 * Math.atan(q), r, tol), false);
        }
      }
    };
    switch (e.type) {
      case 'LINE':
        return void put({ k: 'line', a: P({ x: num(e, 10), y: num(e, 20) }), b: P({ x: num(e, 11), y: num(e, 21) }) });
      case 'CIRCLE': {
        const c = { x: num(e, 10), y: num(e, 20) };
        const r = num(e, 40);
        if (r <= 0) return;
        if (even) return void put({ k: 'circle', c: P(c), r: r * sx });
        return curve(sweep((t) => ({ x: c.x + r * Math.cos(t), y: c.y + r * Math.sin(t) }), 0, 2 * Math.PI, r, tol).slice(0, -1), true), undefined;
      }
      case 'ARC': {
        const t0 = (num(e, 50) * Math.PI) / 180;
        let t1 = (num(e, 51) * Math.PI) / 180;
        while (t1 <= t0 + 1e-12) t1 += 2 * Math.PI;
        return arc({ x: num(e, 10), y: num(e, 20) }, num(e, 40), t0, t1);
      }
      case 'ELLIPSE': {
        const c = { x: num(e, 10), y: num(e, 20) };
        const u = { x: num(e, 11), y: num(e, 21) };
        const k = num(e, 40, 1) * (num(e, 230, 1) < 0 ? -1 : 1);
        const t0 = num(e, 41);
        let t1 = num(e, 42, 2 * Math.PI);
        while (t1 <= t0 + 1e-12) t1 += 2 * Math.PI;
        const full = t1 - t0 > 2 * Math.PI - 1e-6;
        const at = (t: number) => ({ x: c.x + u.x * Math.cos(t) - u.y * k * Math.sin(t), y: c.y + u.y * Math.cos(t) + u.x * k * Math.sin(t) });
        // An ellipse is given in world coordinates also when drawn from behind.
        const pts = sweep(at, t0, t1, Math.hypot(u.x, u.y), tol).map((p) => apply(m0, p));
        return void put({ k: 'poly', pts: full ? pts.slice(0, -1) : pts, closed: full });
      }
      case 'LWPOLYLINE': {
        const v: { p: Vec2; bulge: number }[] = [];
        for (const [code, value] of e.g) {
          if (code === 10) v.push({ p: { x: Number(value), y: 0 }, bulge: 0 });
          else if (code === 20 && v.length) v[v.length - 1]!.p.y = Number(value);
          else if (code === 42 && v.length) v[v.length - 1]!.bulge = Number(value);
        }
        return run(v, (num(e, 70) & 1) === 1);
      }
      case 'POLYLINE': {
        if (num(e, 70) & (16 | 64)) return void skip('3D mesh');
        // Of a smoothed polyline the curve's points count, not the frame it was made from (flag 16).
        const v = (e.sub ?? []).filter((x) => !(num(x, 70) & 16)).map((x) => ({ p: { x: num(x, 10), y: num(x, 20) }, bulge: num(x, 42) }));
        return run(v, (num(e, 70) & 1) === 1);
      }
      case 'SPLINE': {
        const pts = spline(e, tol);
        return pts.length > 1 ? curve(pts, false) : void skip('spline without control points');
      }
      case 'INSERT': {
        const b = blocks.get(text(e, 2));
        if (!b || depth > 8) return void skip('block that is not in the file');
        const t = (num(e, 50) * Math.PI) / 180;
        const fx = num(e, 41, 1) || 1;
        const fy = num(e, 42, 1) || 1;
        for (let r = 0; r < Math.max(1, num(e, 71, 1)); r++)
          for (let c = 0; c < Math.max(1, num(e, 70, 1)); c++) {
            const turn: Map2 = { a: Math.cos(t), b: Math.sin(t), c: -Math.sin(t), d: Math.cos(t), x: num(e, 10), y: num(e, 20) };
            const step = times(turn, { ...ID, x: c * num(e, 44), y: r * num(e, 45) });
            const inner = times(times(m, times(step, { ...ID, a: fx, d: fy })), { ...ID, x: -b.base.x, y: -b.base.y });
            for (const x of b.entities) read(x, inner, layer, depth + 1);
          }
        return;
      }
      default: {
        const NAMES: Record<string, string> = { TEXT: 'text', MTEXT: 'text', DIMENSION: 'dimension', HATCH: 'hatch', POINT: 'point', SOLID: 'solid', ATTDEF: 'text', ATTRIB: 'text', LEADER: 'leader', MULTILEADER: 'leader', '3DSOLID': '3D body', '3DFACE': '3D face' };
        skip(NAMES[e.type] ?? e.type.toLowerCase());
      }
    }
  };
  for (const e of entities) read(e, page, '', 0);
  const layers: Record<string, number> = {};
  for (const s of shapes) layers[s.layer] = (layers[s.layer] ?? 0) + 1;
  return { shapes, unit: opts.unit ?? named?.[0] ?? null, layers, skipped };
}

/** Points along a (rational) B-spline by de Boor's method. */
function spline(e: Entity, tol: number): Vec2[] {
  const p = num(e, 71, 3);
  const K = all(e, 40);
  const xs = all(e, 10);
  const ys = all(e, 20);
  const ws = all(e, 41);
  const n = xs.length;
  if (n < p + 1 || K.length < n + p + 1) {
    // Only the points it goes through are given.
    const fx = all(e, 11);
    const fy = all(e, 21);
    return fx.map((x, i) => ({ x, y: fy[i] ?? 0 }));
  }
  const at = (u: number): Vec2 => {
    let k = p;
    while (k < n - 1 && u >= K[k + 1]!) k++;
    const d = Array.from({ length: p + 1 }, (_, j) => {
      const i = j + k - p;
      const w = ws[i] ?? 1;
      return [xs[i]! * w, ys[i]! * w, w];
    });
    for (let r = 1; r <= p; r++)
      for (let j = p; j >= r; j--) {
        const lo = K[j + k - p]!;
        const hi = K[j + 1 + k - r]!;
        const a = hi > lo ? (u - lo) / (hi - lo) : 0;
        for (let q = 0; q < 3; q++) d[j]![q] = (1 - a) * d[j - 1]![q]! + a * d[j]![q]!;
      }
    return { x: d[p]![0]! / d[p]![2]!, y: d[p]![1]! / d[p]![2]! };
  };
  const spans = [...new Set(K.slice(p, n + 1))];
  const out: Vec2[] = [at(spans[0]!)];
  const cut = (u0: number, a: Vec2, u1: number, b: Vec2, depth: number): void => {
    const u = (u0 + u1) / 2;
    const c = at(u);
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    const off = l > 1e-12 ? Math.abs((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / l : Math.hypot(c.x - a.x, c.y - a.y);
    // Looked at twice at least: an S-shaped piece crosses its chord in the middle.
    if (depth < 2 || (off > tol && depth < 12)) {
      cut(u0, a, u, c, depth + 1);
      cut(u, c, u1, b, depth + 1);
    } else out.push(b);
  };
  for (let i = 1; i < spans.length; i++) cut(spans[i - 1]!, at(spans[i - 1]!), spans[i]!, at(spans[i]!), 0);
  return out;
}

const ends = (s: DxfShape): Vec2[] => (s.k === 'line' || s.k === 'arc' ? [s.a, s.b] : s.k === 'poly' && !s.closed ? [s.pts[0]!, s.pts[s.pts.length - 1]!] : []);

/** Ends that lie within `tol` mm of each other put on one point; ends that meet nothing are returned. */
export function joinEnds(shapes: DxfShape[], tol: number): { shapes: DxfShape[]; open: Vec2[] } {
  const points: { p: Vec2; n: number }[] = [];
  const find = (p: Vec2) => points.find((q) => Math.hypot(q.p.x - p.x, q.p.y - p.y) <= tol);
  const seen = new Set<string>();
  const out: DxfShape[] = [];
  for (const s of shapes) {
    const snap = (p: Vec2) => {
      let q = find(p);
      if (!q) points.push((q = { p, n: 0 }));
      return q;
    };
    if (s.k === 'circle' || (s.k === 'poly' && s.closed)) {
      out.push(s);
      continue;
    }
    const [a, b] = ends(s).map(snap) as [{ p: Vec2; n: number }, { p: Vec2; n: number }];
    if (a === b && s.k === 'line') continue; // shorter than the tolerance
    const f = (v: number) => Math.round(v / tol);
    const m = s.k === 'arc' ? s.m : s.k === 'poly' ? s.pts[s.pts.length >> 1]! : { x: (a.p.x + b.p.x) / 2, y: (a.p.y + b.p.y) / 2 };
    const id = [[a.p, b.p].map((p) => `${f(p.x)},${f(p.y)}`).sort().join('|'), f(m.x), f(m.y)].join('|');
    if (seen.has(id)) continue; // drawn twice
    seen.add(id);
    a.n++;
    b.n++;
    if (s.k === 'poly') out.push({ ...s, pts: [a.p, ...s.pts.slice(1, -1), b.p], closed: false });
    else out.push({ ...s, a: a.p, b: b.p });
  }
  return { shapes: out, open: points.filter((q) => q.n % 2 === 1).map((q) => q.p) };
}

/** The box round some shapes. */
export function shapesBox(shapes: DxfShape[], arcPoints: (a: Vec2, m: Vec2, b: Vec2) => Vec2[]): { x: number; y: number; width: number; height: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const grow = (p: Vec2, r = 0) => ((x0 = Math.min(x0, p.x - r)), (y0 = Math.min(y0, p.y - r)), (x1 = Math.max(x1, p.x + r)), (y1 = Math.max(y1, p.y + r)));
  for (const s of shapes) {
    if (s.k === 'circle') grow(s.c, s.r);
    else if (s.k === 'line') (grow(s.a), grow(s.b));
    else for (const p of s.k === 'arc' ? arcPoints(s.a, s.m, s.b) : s.pts) grow(p);
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}
