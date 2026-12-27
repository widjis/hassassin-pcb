/** Shapes to pixels, without a browser or a library (docs/10-agent-eyes.md, E6). Coordinates are pixels, y down. */
import type { Vec2 } from '@hassassin/core';

/** Scan lines per pixel; across a line the coverage is exact. */
const SUB = 4;

const rgb = (hex: string): [number, number, number] => {
  const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

/**
 * A picture. Shapes are gathered in a mask, and `paint` lays the mask down in one colour: shapes of one layer
 * that overlap do not get darker where they do.
 */
export class Raster {
  readonly w: number;
  readonly h: number;
  /** RGB, 3 bytes a pixel. */
  readonly data: Uint8Array;
  private mask: Uint8Array;
  private x0 = Infinity;
  private y0 = Infinity;
  private x1 = -1;
  private y1 = -1;

  constructor(w: number, h: number, background: string) {
    this.w = w;
    this.h = h;
    this.data = new Uint8Array(w * h * 3);
    this.mask = new Uint8Array(w * h);
    const c = rgb(background);
    for (let i = 0; i < this.data.length; i++) this.data[i] = c[i % 3]!;
  }

  /** A filled area; where rings lie in one another they cut holes. */
  area(rings: Vec2[][]): this {
    let top = Infinity, bottom = -Infinity;
    const edges: [number, number, number, number][] = [];
    for (const r of rings) for (let i = 0; i < r.length; i++) {
      const a = r[i]!, b = r[(i + 1) % r.length]!;
      if (a.y === b.y) continue;
      edges.push(a.y < b.y ? [a.y, b.y, a.x, (b.x - a.x) / (b.y - a.y)] : [b.y, a.y, b.x, (a.x - b.x) / (a.y - b.y)]);
      top = Math.min(top, a.y, b.y);
      bottom = Math.max(bottom, a.y, b.y);
    }
    const y0 = Math.max(0, Math.floor(top)), y1 = Math.min(this.h - 1, Math.ceil(bottom));
    if (!edges.length || y0 > y1) return this;
    edges.sort((p, q) => p[0] - q[0]);
    let active: typeof edges = [];
    let next = 0;
    const cover = new Float32Array(this.w + 1);
    for (let y = y0; y <= y1; y++) {
      let from = this.w, to = -1;
      while (next < edges.length && edges[next]![0] < y + 1) active.push(edges[next++]!);
      active = active.filter((e) => e[1] > y);
      for (let s = 0; s < SUB; s++) {
        const sy = y + (s + 0.5) / SUB;
        const xs: number[] = [];
        for (const e of active) if (e[0] <= sy && sy < e[1]) xs.push(e[2] + (sy - e[0]) * e[3]);
        xs.sort((p, q) => p - q);
        for (let i = 0; i + 1 < xs.length; i += 2) {
          const a = Math.max(0, xs[i]!), b = Math.min(this.w, xs[i + 1]!);
          if (b <= a) continue;
          const ia = Math.floor(a), ib = Math.min(this.w - 1, Math.floor(b));
          if (ia === ib) cover[ia]! += b - a;
          else {
            cover[ia]! += ia + 1 - a;
            for (let x = ia + 1; x < ib; x++) cover[x]! += 1;
            cover[ib]! += b - ib;
          }
          from = Math.min(from, ia);
          to = Math.max(to, ib);
        }
      }
      if (to < from) continue;
      for (let x = from; x <= to; x++) {
        const v = Math.min(255, Math.round((cover[x]! * 255) / SUB));
        const i = y * this.w + x;
        if (v > this.mask[i]!) this.mask[i] = v;
        cover[x] = 0;
      }
      this.x0 = Math.min(this.x0, from);
      this.x1 = Math.max(this.x1, to);
      this.y0 = Math.min(this.y0, y);
      this.y1 = Math.max(this.y1, y);
    }
    return this;
  }

  disc(c: Vec2, r: number): this {
    const k = Math.max(8, Math.min(64, Math.ceil(r * 4)));
    return this.area([Array.from({ length: k }, (_, i) => ({ x: c.x + Math.cos((i / k) * 2 * Math.PI) * r, y: c.y + Math.sin((i / k) * 2 * Math.PI) * r }))]);
  }

  /** A line with round ends, at least one pixel wide so that it cannot vanish. */
  line(pts: Vec2[], width: number, closed = false): this {
    const r = Math.max(1, width) / 2;
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      if (l < 1e-9) continue;
      const nx = (-(b.y - a.y) / l) * r, ny = ((b.x - a.x) / l) * r;
      this.area([[{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }]]);
    }
    if (r > 0.75 || pts.length === 1 || n === 0) for (const p of pts) this.disc(p, r);
    return this;
  }

  /** Lay down what was gathered, and start again. */
  paint(colour: string, alpha = 1): this {
    const c = rgb(colour);
    for (let y = this.y0; y <= this.y1; y++)
      for (let x = this.x0; x <= this.x1; x++) {
        const i = y * this.w + x;
        const m = this.mask[i]!;
        if (!m) continue;
        this.mask[i] = 0;
        const a = (m / 255) * alpha;
        for (let k = 0; k < 3; k++) this.data[i * 3 + k] = Math.round(this.data[i * 3 + k]! * (1 - a) + c[k]! * a);
      }
    this.x0 = this.y0 = Infinity;
    this.x1 = this.y1 = -1;
    return this;
  }
}
