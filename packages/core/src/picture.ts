/**
 * Pictures on the board (docs/09-kicad-basics.md, K14).
 *
 * - A picture kept as it is (`image` node: a drawing to work over, as KiCad's reference images). It is not
 *   part of the made board. The file's bytes are in `data.image` (base64), its place is the rule `position`
 *   (its centre) and its size comes from its pixels, its own dots per inch and the prop `scale`.
 * - A picture turned into shapes: `tracePicture` follows the edge between dark and light and gives filled
 *   polygons, which become ordinary drawings of a layer.
 */
import type { DocNode, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';

export interface PictureInfo {
  type: 'png' | 'jpeg';
  /** Pixels. */
  w: number;
  h: number;
  /** Dots per inch as the file says; 300 when it says nothing (as KiCad takes it). */
  dpi: number;
}

/** Type, pixels and dots per inch of a PNG or JPEG file; null for anything else. */
export function pictureInfo(b: Uint8Array): PictureInfo | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 33 && v.getUint32(0) === 0x89504e47 && v.getUint32(12) === 0x49484452) {
    let dpi = 300;
    for (let i = 8; i + 12 <= b.length; ) {
      const len = v.getUint32(i);
      const kind = v.getUint32(i + 4);
      if (kind === 0x70485973 && len === 9 && i + 17 <= b.length && b[i + 16] === 1) dpi = Math.round(v.getUint32(i + 8) * 0.0254) || 300;
      if (kind === 0x49444154) break;
      i += len + 12;
    }
    return ok({ type: 'png', w: v.getUint32(16), h: v.getUint32(20), dpi });
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let dpi = 300;
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1]!;
      if (m === 0xff || (m >= 0xd0 && m <= 0xd8)) {
        i += m === 0xff ? 1 : 2;
        continue;
      }
      if (m === 0xe0 && i + 14 < b.length && v.getUint32(i + 4) === 0x4a464946) {
        const per = v.getUint16(i + 12);
        if (per > 1 && b[i + 11] === 1) dpi = per;
        else if (per > 1 && b[i + 11] === 2) dpi = Math.round(per * 2.54);
      }
      // A frame header (SOF), but not the Huffman, arithmetic or reserved ones between them.
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return ok({ type: 'jpeg', w: v.getUint16(i + 7), h: v.getUint16(i + 5), dpi });
      i += 2 + v.getUint16(i + 2);
    }
  }
  return null;
}
const ok = (p: PictureInfo) => (p.w > 0 && p.h > 0 ? p : null);

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(b: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < b.length; i += 3) {
    const v = (b[i]! << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out.push(B64[v >> 18]! + B64[(v >> 12) & 63]! + (i + 1 < b.length ? B64[(v >> 6) & 63]! : '=') + (i + 2 < b.length ? B64[v & 63]! : '='));
  }
  return out.join('');
}
export function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const t = s.replace(/^data:[^,]*,/, '').replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((t.length * 3) / 4));
  let bits = 0;
  let n = 0;
  let o = 0;
  for (let i = 0; i < t.length; i++) {
    bits = ((bits << 6) | B64.indexOf(t[i]!)) & 0xffffff;
    if ((n += 6) >= 8) out[o++] = (bits >> (n -= 8)) & 255;
  }
  return out;
}

export interface PictureData {
  image: string;
  w: number;
  h: number;
  dpi: number;
}
export const pictureData = (n: DocNode): PictureData | null => {
  const d = n.data as unknown as PictureData | undefined;
  return n.type === 'image' && d?.image && d.w > 0 && d.h > 0 && d.dpi > 0 ? d : null;
};

/** Width and height of a kept picture on the board (mm). */
export function pictureSize(n: DocNode): Vec2 | null {
  const d = pictureData(n);
  const k = Number(n.props.scale ?? 1) || 1;
  return d && { x: (d.w / d.dpi) * 25.4 * k, y: (d.h / d.dpi) * 25.4 * k };
}

/** The corners of a kept picture, from its top left. */
export function pictureBox(engine: StyleEngine, n: DocNode): Vec2[] | null {
  const s = pictureSize(n);
  const c = engine.get(n.uid, 'position')?.value as Vec2 | undefined;
  if (!s || !c || engine.get(n.uid, 'visible')?.value === false || engine.get(n.uid, 'enabled')?.value === false) return null;
  const x = s.x / 2;
  const y = s.y / 2;
  return [{ x: c.x - x, y: c.y - y }, { x: c.x + x, y: c.y - y }, { x: c.x + x, y: c.y + y }, { x: c.x - x, y: c.y + y }];
}

/** Pixels, four bytes each (red, green, blue, opacity), from the top left. */
export interface Pixels {
  w: number;
  h: number;
  data: Uint8Array | Uint8ClampedArray;
}

export interface TraceOptions {
  /** Width of the result in mm (the height follows). */
  width: number;
  /** How dark a pixel must be to count: 0 (all) to 1 (black only); default 0.5. */
  threshold?: number;
  /** The light parts instead of the dark ones. */
  invert?: boolean;
  /** Mirrored left to right, for the bottom side. */
  mirror?: boolean;
  /** Specks and holes smaller than a square of this side are left out (mm, default 0.15). */
  minFeature?: number;
}

export interface TracedPicture {
  /** Areas with their holes, in mm from the picture's centre. */
  areas: Vec2[][][];
  width: number;
  height: number;
  /** Specks and holes that were too small. */
  dropped: number;
}

const areaOf = (l: Vec2[]) => {
  let a = 0;
  for (let i = 0; i < l.length; i++) {
    const p = l[i]!;
    const q = l[(i + 1) % l.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
};

/** The picture as filled areas of one colour. */
export function tracePicture(px: Pixels, o: TraceOptions): TracedPicture {
  const width = o.width;
  const height = (width * px.h) / px.w;
  // Finer than 0.05 mm no legend printer shows: larger pictures are averaged down to that.
  const step = Math.max(1, 0.05 / (width / px.w));
  const w = Math.max(1, Math.round(px.w / step));
  const h = Math.max(1, Math.round(px.h / step));
  const W = w + 2;
  const H = h + 2;
  const ink = new Float32Array(W * H);
  const sx = px.w / w;
  const sy = px.h / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(px.h, Math.floor((y + 1) * sy)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(px.w, Math.floor((x + 1) * sx)));
      let s = 0;
      for (let j = y0; j < y1; j++)
        for (let i = x0; i < x1; i++) {
          const k = (j * px.w + i) * 4;
          const dark = 1 - (0.2126 * px.data[k]! + 0.7152 * px.data[k + 1]! + 0.0722 * px.data[k + 2]!) / 255;
          const a = px.data[k + 3]! / 255;
          // What is see-through is background in both cases.
          s += a * (o.invert ? 1 - dark : dark);
        }
      ink[(y + 1) * W + x + 1] = s / ((y1 - y0) * (x1 - x0));
    }
  }
  const t = Math.max(0.02, Math.min(0.98, o.threshold ?? 0.5));

  // Marching squares: each cell between four pixel centres gives pieces of the edge, dark side on the left.
  // An edge point is known by the grid line it lies on, so the pieces join up by number.
  const next = new Map<number, number>();
  const T = (x: number, y: number) => 2 * (y * W + x);
  const L = (x: number, y: number) => 2 * (y * W + x) + 1;
  for (let y = 0; y + 1 < H; y++)
    for (let x = 0; x + 1 < W; x++) {
      const i = y * W + x;
      const a = ink[i]!, b = ink[i + 1]!, c = ink[i + W + 1]!, d = ink[i + W]!;
      const k = (a > t ? 1 : 0) | (b > t ? 2 : 0) | (c > t ? 4 : 0) | (d > t ? 8 : 0);
      if (!k || k === 15) continue;
      const top = T(x, y), left = L(x, y), right = L(x + 1, y), bottom = T(x, y + 1);
      const go = (p: number, q: number) => next.set(p, q);
      const full = (a + b + c + d) / 4 > t;
      if (k === 1) go(left, top);
      else if (k === 2) go(top, right);
      else if (k === 4) go(right, bottom);
      else if (k === 8) go(bottom, left);
      else if (k === 3) go(left, right);
      else if (k === 6) go(top, bottom);
      else if (k === 12) go(right, left);
      else if (k === 9) go(bottom, top);
      else if (k === 7) go(left, bottom);
      else if (k === 11) go(bottom, right);
      else if (k === 13) go(right, top);
      else if (k === 14) go(top, left);
      else if (k === 5) full ? (go(right, top), go(left, bottom)) : (go(left, top), go(right, bottom));
      else full ? (go(top, left), go(bottom, right)) : (go(top, right), go(bottom, left));
    }
  const mm = width / w;
  const at = (id: number): Vec2 => {
    const i = id >> 1;
    const x = i % W;
    const y = (i - x) / W;
    const v0 = ink[i]!;
    const v1 = id & 1 ? ink[i + W]! : ink[i + 1]!;
    const f = Math.max(0, Math.min(1, (t - v0) / (v1 - v0 || 1)));
    // Pixel centres are half a pixel in; the grid has one empty pixel all round.
    const gx = x - 0.5 + (id & 1 ? 0 : f);
    const gy = y - 0.5 + (id & 1 ? f : 0);
    const X = gx * mm - width / 2;
    return { x: o.mirror ? -X : X, y: (gy * height) / h - height / 2 };
  };
  const min = (o.minFeature ?? 0.15) ** 2;
  let dropped = 0;
  const outers: { pts: Vec2[]; holes: Vec2[][]; area: number; box: number[] }[] = [];
  const holes: Vec2[][] = [];
  const box = (l: Vec2[]) => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of l) (b[0] = Math.min(b[0]!, p.x)), (b[1] = Math.min(b[1]!, p.y)), (b[2] = Math.max(b[2]!, p.x)), (b[3] = Math.max(b[3]!, p.y));
    return b;
  };
  while (next.size) {
    const first = next.keys().next().value!;
    const loop: Vec2[] = [];
    for (let id: number | undefined = first; id !== undefined && next.has(id); ) {
      loop.push(at(id));
      const n: number = next.get(id)!;
      next.delete(id);
      id = n;
    }
    const a = areaOf(loop) * (o.mirror ? -1 : 1);
    if (Math.abs(a) < min) {
      dropped++;
      continue;
    }
    const pts = simplifyLoop(loop, mm * 0.2).map((p) => ({ x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4 }));
    if (pts.length < 3) continue;
    if (a < 0) outers.push({ pts, holes: [], area: -a, box: box(pts) });
    else holes.push(pts);
  }
  outers.sort((a, b) => a.area - b.area);
  for (const l of holes) {
    const p = l[0]!;
    const own = outers.find((q) => p.x >= q.box[0]! && p.x <= q.box[2]! && p.y >= q.box[1]! && p.y <= q.box[3]! && inside(p, q.pts));
    own?.holes.push(l);
  }
  return { areas: outers.reverse().map((q) => [q.pts, ...q.holes]), width, height, dropped };
}

function inside(p: Vec2, l: Vec2[]): boolean {
  let r = false;
  for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
    const a = l[i]!;
    const b = l[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}

/** A closed line with the points left out that lie within `tol` of the rest (Douglas and Peucker). */
export function simplifyLoop(l: Vec2[], tol: number): Vec2[] {
  if (l.length < 5) return l;
  let far = 0;
  let best = -1;
  l.forEach((p, i) => {
    const d = (p.x - l[0]!.x) ** 2 + (p.y - l[0]!.y) ** 2;
    if (d > best) (best = d), (far = i);
  });
  const keep = new Uint8Array(l.length + 1);
  keep[0] = keep[far] = keep[l.length] = 1;
  const at = (i: number) => l[i % l.length]!;
  const todo: [number, number][] = [[0, far], [far, l.length]];
  while (todo.length) {
    const [i, j] = todo.pop()!;
    const a = at(i);
    const b = at(j);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    let m = -1;
    let d = tol;
    for (let k = i + 1; k < j; k++) {
      const p = at(k);
      const e = len ? Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len : Math.hypot(p.x - a.x, p.y - a.y);
      if (e > d) (d = e), (m = k);
    }
    if (m > 0) (keep[m] = 1), todo.push([i, m], [m, j]);
  }
  return l.filter((_, i) => keep[i]);
}
