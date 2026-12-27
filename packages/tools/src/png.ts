/** PNG files to pixels (docs/09-kicad-basics.md, K14), so that agents and the CLI can use a picture without a browser. */
import type { Pixels } from '@hassassin/core';

const inflate = async (b: Uint8Array<ArrayBuffer>) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer());

export async function decodePng(b: Uint8Array): Promise<Pixels> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 33 || v.getUint32(0) !== 0x89504e47) throw new Error('This is not a PNG file.');
  const w = v.getUint32(16);
  const h = v.getUint32(20);
  const depth = b[24]!;
  const colour = b[25]!;
  if (b[28]) throw new Error('This PNG is interlaced; save it without interlacing.');
  if (!w || !h || w * h > 64e6) throw new Error('The picture is too large (64 million pixels at most).');
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour];
  if (!channels || ![1, 2, 4, 8, 16].includes(depth)) throw new Error('This PNG has a colour format that is not known.');
  let palette = new Uint8Array();
  let clear: Uint8Array = new Uint8Array();
  const parts: Uint8Array[] = [];
  for (let i = 8; i + 12 <= b.length; ) {
    const len = v.getUint32(i);
    const kind = String.fromCharCode(...b.subarray(i + 4, i + 8));
    const data = b.subarray(i + 8, i + 8 + len);
    if (kind === 'PLTE') palette = new Uint8Array(data);
    else if (kind === 'tRNS') clear = data;
    else if (kind === 'IDAT') parts.push(data);
    else if (kind === 'IEND') break;
    i += len + 12;
  }
  const packed = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) (packed.set(p, o), (o += p.length));
  const raw = await inflate(packed).catch(() => {
    throw new Error('The PNG file is damaged.');
  });
  const row = Math.ceil((w * channels * depth) / 8);
  const bpp = Math.max(1, (channels * depth) >> 3);
  if (raw.length < (row + 1) * h) throw new Error('The PNG file is cut short.');
  const data = new Uint8Array(w * h * 4);
  let prev: Uint8Array = new Uint8Array(row);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (row + 1)]!;
    const l = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1));
    for (let i = 0; i < row; i++) {
      const a = i >= bpp ? l[i - bpp]! : 0;
      const u = prev[i]!;
      const c = i >= bpp ? prev[i - bpp]! : 0;
      let add = 0;
      if (f === 1) add = a;
      else if (f === 2) add = u;
      else if (f === 3) add = (a + u) >> 1;
      else if (f === 4) {
        const p = a + u - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
      }
      l[i] = l[i]! + add;
    }
    prev = l;
    const max = 2 ** depth - 1;
    // One sample: 16 bits are cut to their upper half; `raw16` keeps them for the see-through colour.
    const at = (k: number) => (depth === 8 ? l[k]! : depth === 16 ? l[k * 2]! : (l[(k * depth) >> 3]! >> (8 - depth - ((k * depth) & 7))) & max);
    const whole = (k: number) => (depth === 16 ? (l[k * 2]! << 8) | l[k * 2 + 1]! : at(k));
    const key = (i: number) => (clear[i * 2]! << 8) | clear[i * 2 + 1]!;
    for (let x = 0; x < w; x++) {
      const q = (y * w + x) * 4;
      if (colour === 3) {
        const i = at(x);
        data[q] = palette[i * 3] ?? 0;
        data[q + 1] = palette[i * 3 + 1] ?? 0;
        data[q + 2] = palette[i * 3 + 2] ?? 0;
        data[q + 3] = clear[i] ?? 255;
        continue;
      }
      const grey = colour === 0 || colour === 4;
      const k = x * channels;
      const s = (i: number) => (depth >= 8 ? at(i) : Math.round((at(i) * 255) / max));
      data[q] = s(k);
      data[q + 1] = grey ? data[q]! : s(k + 1);
      data[q + 2] = grey ? data[q]! : s(k + 2);
      data[q + 3] = colour === 4 ? s(k + 1) : colour === 6 ? s(k + 3) : 255;
      if (clear.length && (grey ? whole(k) === key(0) : whole(k) === key(0) && whole(k + 1) === key(1) && whole(k + 2) === key(2))) data[q + 3] = 0;
    }
  }
  return { w, h, data };
}

const crcOf = (b: Uint8Array): number => {
  let c = ~0;
  for (const x of b) {
    c ^= x;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return ~c >>> 0;
};

/** RGB pixels (3 bytes each) as a PNG file. */
export async function encodePng(w: number, h: number, rgb: Uint8Array): Promise<Uint8Array> {
  const row = w * 3;
  const raw = new Uint8Array((row + 1) * h);
  // Each line as its difference to the one above: drawings have long upright runs.
  for (let y = 0; y < h; y++) {
    raw[y * (row + 1)] = 2;
    for (let i = 0; i < row; i++) raw[y * (row + 1) + 1 + i] = rgb[y * row + i]! - (y ? rgb[(y - 1) * row + i]! : 0);
  }
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer());
  const chunk = (kind: string, d: Uint8Array) => {
    const out = new Uint8Array(d.length + 12);
    const v = new DataView(out.buffer);
    v.setUint32(0, d.length);
    out.set([...kind].map((c) => c.charCodeAt(0)), 4);
    out.set(d, 8);
    v.setUint32(d.length + 8, crcOf(out.subarray(4, d.length + 8)));
    return out;
  };
  const head = new Uint8Array(13);
  const v = new DataView(head.buffer);
  v.setUint32(0, w);
  v.setUint32(4, h);
  head.set([8, 2, 0, 0, 0], 8);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', packed), chunk('IEND', new Uint8Array())];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) (out.set(p, o), (o += p.length));
  return out;
}
