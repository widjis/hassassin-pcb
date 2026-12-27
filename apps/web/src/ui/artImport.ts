/** Pictures and DXF drawings onto the board (docs/09, K14): a dialog with a preview, then the agents' tool. */
import { arcPoints, newUid, pictureInfo, toBase64, tracePicture, type Pixels, type Vec2 } from '@hassassin/core';
import { DXF_UNITS, joinEnds, parseDxf, runTool, shapesBox, type DxfShape } from '@hassassin/tools';
import type { App } from '../app.ts';
import { toolProject } from '../tools/draw.ts';
import { clear, h } from './dom.ts';

export const isArtFile = (name: string) => /\.(dxf|png|jpe?g|svg|webp|gif|bmp)$/i.test(name);

/** Open the dialog for a file; `at` is where a dropped picture goes (default: the middle of the view). */
export async function openArtFile(app: App, file: File, at?: Vec2): Promise<void> {
  if (!app.doc) return app.say('Open or start a project first, then add the file to its board.');
  try {
    if (/\.dxf$/i.test(file.name)) openDxf(app, file.name, await file.text());
    else await openPicture(app, file.name, file, at);
  } catch (e) {
    app.say(`${file.name}: ${(e as Error).message}`);
  }
}

const numeric = (value: string, name: string, title = '') => h('input', { type: 'text', inputmode: 'decimal', value, title, 'data-art': name, style: 'width:80px' }) as HTMLInputElement;
const read = (i: HTMLInputElement) => (i.value.trim() ? Number(i.value.replace(',', '.')) : undefined);
const choice = (name: string, opts: [string, string][], value: string) => {
  const s = h('select', { 'data-art': name }, ...opts.map(([v, t]) => h('option', { value: v }, t))) as HTMLSelectElement;
  s.value = value;
  return s;
};

function dialog(title: string, preview: HTMLElement, fields: [string, HTMLElement][], okText: string, ok: () => Promise<void>) {
  const note = h('p', { class: 'dim', 'data-art': 'note' });
  const err = h('span', { class: 'err-text' });
  const go = h('button', { type: 'submit', class: 'primary' }, okText) as HTMLButtonElement;
  const form = h('form', { method: 'dialog' },
    h('h3', {}, title), preview,
    h('div', { class: 'part-form' }, ...fields.flatMap(([l, el]) => [h('span', { class: 'k' }, l), el])),
    note,
    h('div', { class: 'row' }, err, h('button', { type: 'button', onclick: () => dlg.close() }, 'Cancel'), go));
  const dlg = h('dialog', { class: 'annotate-dialog art-dialog', 'aria-label': title }, form) as HTMLDialogElement;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    go.disabled = true;
    try {
      await ok();
      dlg.close();
    } catch (x) {
      err.textContent = (x as Error).message;
      go.disabled = false;
    }
  });
  dlg.addEventListener('keydown', (e) => e.stopPropagation());
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  return { note, err, go };
}

async function tool(app: App, name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  try {
    return (await runTool(toolProject(app, newUid('art')), name, args)) as Record<string, unknown>;
  } finally {
    app.history?.seal();
  }
}

/** A picture of any kind the browser reads, as pixels and as PNG. */
async function rasterize(src: Blob): Promise<{ px: Pixels; png: Uint8Array; canvas: HTMLCanvasElement }> {
  const url = URL.createObjectURL(src);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => Promise.reject(new Error('This picture cannot be read.')));
    // Drawings without a size of their own (SVG) are drawn large; very large photographs are made smaller.
    const w0 = img.naturalWidth || 1000;
    const h0 = img.naturalHeight || 1000;
    const k = Math.min(1600 / Math.max(w0, h0), src.type.includes('svg') ? Infinity : 1);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * k));
    c.height = Math.max(1, Math.round(h0 * k));
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
    if (!blob) throw new Error('This picture cannot be read.');
    return { px: { w: c.width, h: c.height, data: g.getImageData(0, 0, c.width, c.height).data }, png: new Uint8Array(await blob.arrayBuffer()), canvas: c };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function openPicture(app: App, fileName: string, src: Blob, at?: Vec2, start: { width?: number } = {}): Promise<void> {
  const { px, png, canvas } = await rasterize(src);
  const name = fileName.replace(/\.[^.]+$/, '');
  const noCopper = app.layers.filter((l) => l.kind !== 'copper' && l.name !== 'Edge.Cuts').map((l) => l.name);
  const as = choice('as', [['shapes', 'Shapes that are made (logo, symbol)'], ['reference', 'A picture to draw over (not made)']], 'shapes');
  const layer = choice('layer', noCopper.map((l) => [l, l]), 'F.SilkS');
  const width = numeric(String(+(start.width ?? 15).toFixed(3)), 'width');
  const threshold = h('input', { type: 'range', min: '0.05', max: '0.95', step: '0.05', value: '0.5', 'data-art': 'threshold', 'aria-label': 'How dark counts' }) as HTMLInputElement;
  const invert = h('input', { type: 'checkbox', 'data-art': 'invert' }) as HTMLInputElement;
  const least = numeric('0.15', 'min', 'Smaller specks and holes are left out (mm)');
  const view = h('canvas', { width: 380, height: 220, class: 'art-view' }) as HTMLCanvasElement;
  const pos = at ?? app.toWorld(app.size().w / 2, app.size().h / 2);
  const args = () => ({ name, data: toBase64(png), as: as.value, layer: layer.value, x: +pos.x.toFixed(3), y: +pos.y.toFixed(3), width: read(width), ...(as.value === 'shapes' ? { threshold: Number(threshold.value), invert: invert.checked, min_feature: read(least) } : {}) });
  const ui = dialog(`Picture: ${fileName}`, view, [['Use as', as], ['Layer', layer], ['Width (mm)', width], ['Darkness', threshold], ['Light parts instead', invert], ['Smallest detail (mm)', least]], 'Add', async () => {
    const r = await tool(app, 'add_picture', args());
    app.setLayerVisible(String(r.layer), true);
    const group = r.group;
    app.setMode('select');
    app.select(group ? [...app.doc!.nodes.values()].filter((n) => n.props.group === group).map((n) => n.uid) : [String(r.uid)]);
    app.say(`${name}: ${r.width} × ${r.height} mm on ${r.layer}${group ? `, ${r.shapes} shape${r.shapes === 1 ? '' : 's'}` : ''}. Drag it into place.`);
  });
  const draw = () => {
    const shapes = as.value === 'shapes';
    for (const i of [threshold, invert, least]) i.disabled = !shapes;
    const g = view.getContext('2d')!;
    const css = getComputedStyle(view);
    g.clearRect(0, 0, view.width, view.height);
    const w = read(width);
    ui.go.disabled = !w || !(w > 0);
    ui.err.textContent = ui.go.disabled ? 'Give a width.' : '';
    if (!w || !(w > 0)) return;
    const k = Math.min((view.width - 16) / w, (view.height - 16) / ((w * px.h) / px.w));
    g.save();
    g.translate(view.width / 2, view.height / 2);
    if (shapes) {
      const t = tracePicture(px, { width: w, threshold: Number(threshold.value), invert: invert.checked, mirror: layer.value.startsWith('B.'), minFeature: read(least) ?? 0.15 });
      g.fillStyle = css.color;
      g.beginPath();
      for (const a of t.areas) for (const l of a) (l.forEach((q, i) => (i ? g.lineTo(q.x * k, q.y * k) : g.moveTo(q.x * k, q.y * k))), g.closePath());
      g.fill('evenodd');
      ui.note.textContent = `${t.width.toFixed(2)} × ${t.height.toFixed(2)} mm, ${t.areas.length} shape${t.areas.length === 1 ? '' : 's'}${t.dropped ? `; ${t.dropped} details are too small and left out` : ''}${layer.value.startsWith('B.') ? '; mirrored, as seen through the board' : ''}`;
      ui.go.disabled = !t.areas.length;
    } else {
      const hh = (w * px.h) / px.w;
      g.drawImage(canvas, (-w / 2) * k, (-hh / 2) * k, w * k, hh * k);
      ui.note.textContent = `${w.toFixed(2)} × ${hh.toFixed(2)} mm. It stays a picture and is not in the fab files.`;
    }
    g.restore();
  };
  let timer = 0;
  const later = () => (clearTimeout(timer), (timer = window.setTimeout(draw, 80)));
  as.addEventListener('change', () => ((layer.value = as.value === 'shapes' ? 'F.SilkS' : (noCopper.find((l) => l === 'Dwgs.User') ?? 'F.Fab')), draw()));
  for (const i of [layer, width, threshold, invert, least]) i.addEventListener('input', later);
  draw();
}

/** Turn a kept picture into shapes: the same dialog with its own data. */
export function traceKept(app: App, uid: string): void {
  const n = app.node(uid);
  const d = n?.data as { image?: string; w: number; dpi: number } | undefined;
  if (!n || !d?.image) return;
  const bytes = Uint8Array.from(atob(d.image), (c) => c.charCodeAt(0));
  const type = pictureInfo(bytes)?.type === 'jpeg' ? 'image/jpeg' : 'image/png';
  const at = app.engine?.get(uid, 'position')?.value as Vec2 | undefined;
  void openPicture(app, n.name || 'Picture', new Blob([bytes], { type }), at, { width: (d.w / d.dpi) * 25.4 * (Number(n.props.scale) || 1) }).catch((e) => app.say((e as Error).message));
}

function openDxf(app: App, fileName: string, text: string): void {
  const first = parseDxf(text);
  const names = Object.keys(first.layers);
  const layer = choice('layer', app.layers.filter((l) => l.kind !== 'copper').map((l): [string, string] => [l.name, l.name === 'Edge.Cuts' ? 'Edge.Cuts (board outline)' : l.name]), 'Edge.Cuts');
  const units = choice('units', [['', first.unit ? `As the file says (${first.unit})` : 'Not in the file: mm'], ...Object.keys(DXF_UNITS).map((u): [string, string] => [u, u])], '');
  const join = numeric('0.05', 'join', 'Ends closer than this are joined (mm)');
  const boxes = names.map((l) => h('input', { type: 'checkbox', value: l, checked: true, 'data-art': 'dxf-layer' }) as HTMLInputElement);
  const view = h('canvas', { width: 380, height: 260, class: 'art-view' }) as HTMLCanvasElement;
  const picked = () => boxes.filter((b) => b.checked).map((b) => b.value);
  const ui = dialog(`DXF drawing: ${fileName}`, view, [
    ['Goes on', layer], ['Unit', units],
    ['Layers in the file', h('div', { class: 'part-marks' }, ...boxes.map((b) => h('label', {}, b, ` ${b.value} (${first.layers[b.value]})`)))],
    ['Join ends within (mm)', join],
  ], 'Import', async () => {
    const only = picked();
    const r = await tool(app, 'import_dxf', { dxf: text, layer: layer.value, ...(units.value ? { units: units.value } : {}), ...(only.length < names.length ? { layers: only.join(',') } : {}), ...(read(join) !== undefined ? { join: read(join) } : {}) });
    app.setLayerVisible(layer.value, true);
    const o = (r.outline ?? r) as { width: number; height: number };
    app.fit();
    app.say(`${fileName}: ${o.width} × ${o.height} mm${r.cutouts ? `, ${r.cutouts} cut-out${r.cutouts === 1 ? '' : 's'}` : ''}${r.partsOutside ? `; ${r.partsOutside} part(s) are outside the board now` : ''}.`);
  });
  const draw = () => {
    const g = view.getContext('2d')!;
    g.clearRect(0, 0, view.width, view.height);
    const d = parseDxf(text, units.value ? { unit: units.value } : {});
    const only = new Set(picked());
    const shapes: DxfShape[] = d.shapes.filter((s) => only.has(s.layer)).map((s) => s.shape);
    const box = shapesBox(shapes, arcPoints);
    ui.go.disabled = !box;
    if (!box) return void (ui.note.textContent = 'Nothing to import on these layers.');
    const k = Math.min((view.width - 20) / Math.max(box.width, 1e-6), (view.height - 20) / Math.max(box.height, 1e-6));
    const X = (p: Vec2) => [view.width / 2 + (p.x - box.x - box.width / 2) * k, view.height / 2 + (p.y - box.y - box.height / 2) * k] as const;
    const css = getComputedStyle(view);
    g.strokeStyle = css.color;
    g.lineWidth = 1.2;
    g.beginPath();
    for (const s of shapes) {
      if (s.k === 'circle') {
        const [x, y] = X(s.c);
        g.moveTo(x + s.r * k, y);
        g.arc(x, y, s.r * k, 0, Math.PI * 2);
        continue;
      }
      const pts = s.k === 'line' ? [s.a, s.b] : s.k === 'arc' ? arcPoints(s.a, s.m, s.b) : s.pts;
      pts.forEach((p, i) => (i ? g.lineTo(...X(p)) : g.moveTo(...X(p))));
      if (s.k === 'poly' && s.closed) g.closePath();
    }
    g.stroke();
    const open = layer.value === 'Edge.Cuts' ? joinEnds(shapes, read(join) || 0.05).open : [];
    g.fillStyle = css.getPropertyValue('--err');
    for (const p of open) (g.beginPath(), g.arc(...X(p), 4, 0, Math.PI * 2), g.fill());
    const missed = Object.entries(d.skipped).map(([w, n]) => `${n} × ${w}`).join(', ');
    ui.note.textContent = `${+box.width.toFixed(3)} × ${+box.height.toFixed(3)} mm${missed ? `. Not read: ${missed}` : ''}${open.length ? `. ${open.length} open ends (marked): the outline must be closed.` : ''}`;
  };
  for (const i of [layer, units, join, ...boxes]) i.addEventListener('input', draw);
  draw();
}
