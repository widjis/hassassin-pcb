/**
 * Footprint editor (K8, docs/09-kicad-basics.md): draw a footprint by hand, or finish a generated or library
 * one. Pads and holes (slots too), lines, rectangles, circles, arcs, polygons and texts on their layers, with
 * a grid, measuring and its own undo. Nothing in the project changes until Save, which is one undo step there
 * and asks which placed copies take the new drawing. The operations are in core (`footprintEdit.ts`).
 */
import {
  addFootprintItems, changeGraphics, changePads, copyFootprintItems, describePinPad, emptyFootprint, extractNetlist, footprintCentre, footprintHandles, footprintIssues, footprintItemBox, footprintItems, footprintItemsAt, footprintItemsIn, fpHoleOutline, fpKey, fpPadOutline,
  genericFootprint, graphicPath, isSignalClass, moveFootprintHandle, moveFootprintItems, nextPadNumber, padHole, PAD_LAYERS, pinPadCheck, placedCopies, removeFootprintItems, renumberPads, repeatFootprintItems, rotateFootprintItems, sameFootprint, saveFootprintOps, setFootprintOrigin, SIGNAL_CLASSES,
  type BBox, type FootprintSpec, type FpClip, type FpGraphic, type FpItem, type FpPad, type PadChange, type PadKind, type Vec2,
} from '@hassassin/core';
import type { App } from '../app.ts';
import { layerCss } from '../render/colors.ts';
import { isTrackpadScroll } from '../sch/view.ts';
import { col, redrawOnTheme } from '../theme/theme.ts';
import { clear, h } from './dom.ts';

export interface FootprintEditorOptions {
  /** Footprint to start from; none: an empty one. */
  fp?: FootprintSpec | null;
  /** Part that gets the footprint in the schematic. */
  ref?: string;
  onSaved?: (fp: FootprintSpec) => void;
}

type Tool = 'select' | 'smd' | 'through' | 'npth' | 'line' | 'rect' | 'circle' | 'arc' | 'poly' | 'text' | 'measure';
const TOOLS: { id: Tool; label: string; key: string; hint: string }[] = [
  { id: 'select', label: 'Select', key: 'S', hint: 'Click or drag a box to select; drag to move; Alt: off the grid' },
  { id: 'smd', label: 'SMD pad', key: 'P', hint: 'Click to place pads like the last one, numbered on' },
  { id: 'through', label: 'Through pad', key: 'H', hint: 'Click to place plated holes with copper' },
  { id: 'npth', label: 'Bare hole', key: 'N', hint: 'Click to place holes without copper (locating pins)' },
  { id: 'line', label: 'Line', key: 'L', hint: 'Click point after point; Shift: 45° steps; right button: stop' },
  { id: 'rect', label: 'Rectangle', key: 'B', hint: 'Click two corners' },
  { id: 'circle', label: 'Circle', key: 'C', hint: 'Click the centre, then the rim' },
  { id: 'arc', label: 'Arc', key: 'A', hint: 'Click both ends, then a point the arc goes through' },
  { id: 'poly', label: 'Polygon', key: 'G', hint: 'Click corners; Enter or the first corner closes it' },
  { id: 'text', label: 'Text', key: 'T', hint: 'Click to place a text (%R: reference, %V: value)' },
  { id: 'measure', label: 'Measure', key: 'Q', hint: 'Click two points; catches pad centres, corners and ends' },
];
const GRIDS = [0.01, 0.025, 0.05, 0.1, 0.127, 0.25, 0.5, 0.635, 1, 1.27, 2.54];
const DRAW_LAYERS = ['F.SilkS', 'F.Fab', 'F.CrtYd', 'F.Mask', 'F.Paste', 'B.SilkS', 'B.Fab', 'B.CrtYd'];
const LAYER_NAME: Record<string, string> = { SilkS: 'silkscreen', Fab: 'fabrication', CrtYd: 'courtyard', Mask: 'mask opening', Paste: 'paste', Cu: 'copper' };
const layerName = (l: string) => {
  const [side, k] = l.split('.');
  return LAYER_NAME[k!] ? `${side === 'F' ? 'Top' : side === 'B' ? 'Bottom' : side} ${LAYER_NAME[k!]}` : l;
};
const PEN: Record<string, number> = { SilkS: 0.12, Fab: 0.1, CrtYd: 0.05 };
const penFor = (layer: string) => PEN[layer.split('.')[1]!] ?? 0.1;
const GROUPS = [
  { id: 'pads', label: 'Pads', has: () => false },
  { id: 'silk', label: 'Silkscreen', has: (l: string) => l.endsWith('.SilkS') },
  { id: 'fab', label: 'Fabrication', has: (l: string) => l.endsWith('.Fab') },
  { id: 'court', label: 'Courtyard', has: (l: string) => l.endsWith('.CrtYd') },
  { id: 'other', label: 'Other', has: (l: string) => !/\.(SilkS|Fab|CrtYd)$/.test(l) },
] as const;
const PAD_LAYER_SETS: { label: string; layers: string[] }[] = [
  { label: 'Top: copper, paste, mask', layers: ['F.Cu', 'F.Paste', 'F.Mask'] },
  { label: 'Top: copper, mask (no paste)', layers: ['F.Cu', 'F.Mask'] },
  { label: 'Top: paste only', layers: ['F.Paste'] },
  { label: 'Bottom: copper, paste, mask', layers: ['B.Cu', 'B.Paste', 'B.Mask'] },
  { label: 'Bottom: copper, mask (no paste)', layers: ['B.Cu', 'B.Mask'] },
  { label: 'All copper layers, mask', layers: ['*.Cu', '*.Mask'] },
];
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
const f3 = (n: number) => String(Math.round(n * 1000) / 1000 || 0);
const PAD_TEMPLATE: Record<'smd' | 'through' | 'npth', FpPad> = {
  smd: { number: '', at: { x: 0, y: 0 }, size: { x: 1, y: 1 }, shape: 'rect', type: 'smd', layers: PAD_LAYERS.smd },
  through: { number: '', at: { x: 0, y: 0 }, size: { x: 1.7, y: 1.7 }, shape: 'circle', type: 'through', layers: PAD_LAYERS.through, drill: 1 },
  npth: { number: '', at: { x: 0, y: 0 }, size: { x: 1, y: 1 }, shape: 'circle', type: 'npth', layers: PAD_LAYERS.npth, drill: 1 },
};

/** Copied items, kept while the page is open, so they can go from one footprint to another. */
let clipboard: FpClip | null = null;

export function openFootprintEditor(app: App, opts: FootprintEditorOptions = {}): void {
  const doc = app.doc;
  if (!doc || !app.engine) return app.say('Open or create a project first.');
  const origName = opts.fp?.name ?? '';
  const isGeneric = !!opts.fp && (opts.fp.source === 'generic' || (!doc.meta[fpKey(origName)] && !!genericFootprint(origName)));
  const start: FootprintSpec = structuredClone(opts.fp ?? emptyFootprint(''));
  let fp = start;
  const undo: FootprintSpec[] = [];
  let redo: FootprintSpec[] = [];
  let mergeKey = '';
  let sel: FpItem[] = [];
  let tool: Tool = 'select';
  let grid = 0.05;
  let layer = 'F.SilkS';
  const hidden = new Set<string>();
  const template = structuredClone(PAD_TEMPLATE);
  /** Points clicked so far by a drawing tool, and where the mouse is (snapped / free). */
  let pts: Vec2[] = [];
  let cursor: Vec2 = { x: 0, y: 0 };
  let measured: [Vec2, Vec2] | null = null;
  const view = { s: 40, x: 0, y: 0 };
  let fitted = false;

  // ------------------------------------------------------------ state

  const visible = (id: FpItem) => {
    if (id[0] === 'p') return !hidden.has('pads');
    if (id[0] === 'k') return !hidden.has('other');
    const g = fp.graphics[Number(id.slice(1))]!;
    return !hidden.has(GROUPS.find((x) => x.has(g.layer))!.id);
  };
  const commit = (next: FootprintSpec, select?: FpItem[], key = '') => {
    if (JSON.stringify(next) !== JSON.stringify(fp)) {
      if (!key || key !== mergeKey) undo.push(fp);
      mergeKey = key;
      redo = [];
      fp = next;
    }
    if (select) sel = select;
    refresh();
  };
  const step = (from: FootprintSpec[], to: FootprintSpec[]) => {
    const next = from.pop();
    if (!next) return;
    to.push(fp);
    fp = next;
    mergeKey = '';
    const all = new Set(footprintItems(fp));
    sel = sel.filter((id) => all.has(id));
    refresh();
  };
  const changed = () => !sameFootprint(fp, start);

  // ------------------------------------------------------------ canvas

  const canvas = h('canvas', { tabindex: '0', 'aria-label': 'Footprint drawing' }) as HTMLCanvasElement;
  const status = h('div', { class: 'fpe-status' });
  const toMm = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left - view.x) / view.s, y: (e.clientY - r.top - view.y) / view.s };
  };
  const snap = (p: Vec2, free = false): Vec2 => (free ? p : { x: Math.round(p.x / grid) * grid, y: Math.round(p.y / grid) * grid });
  const snap45 = (from: Vec2, p: Vec2): Vec2 => {
    const a = Math.round(Math.atan2(p.y - from.y, p.x - from.x) / (Math.PI / 4)) * (Math.PI / 4);
    const d = Math.cos(a) * (p.x - from.x) + Math.sin(a) * (p.y - from.y);
    return snap({ x: from.x + Math.cos(a) * d, y: from.y + Math.sin(a) * d });
  };
  /** Pad centres, corners and line ends near the mouse, for measuring. */
  const catchPoint = (p: Vec2, free: boolean): Vec2 => {
    let best = snap(p, free);
    let d = 9 / view.s;
    for (const id of footprintItems(fp)) {
      if (!visible(id)) continue;
      const pad = id[0] === 'p' ? fp.pads[Number(id.slice(1))]! : null;
      for (const q of [...(pad ? [pad.at] : []), ...footprintHandles(fp, id)]) {
        const e = Math.hypot(q.x - p.x, q.y - p.y);
        if (e < d) ((d = e), (best = q));
      }
    }
    return best;
  };
  const extent = (): BBox => {
    const b = { minX: -2, minY: -2, maxX: 2, maxY: 2 };
    const all = footprintItems(fp).filter(visible).map((id) => footprintItemBox(fp, id)).filter((x) => Number.isFinite(x.minX));
    if (all.length) return all.reduce((a, x) => ({ minX: Math.min(a.minX, x.minX), minY: Math.min(a.minY, x.minY), maxX: Math.max(a.maxX, x.maxX), maxY: Math.max(a.maxY, x.maxY) }));
    return b;
  };
  const fit = () => {
    const b = extent();
    const W = canvas.clientWidth || 600;
    const H = canvas.clientHeight || 400;
    view.s = Math.min(400, Math.max(2, Math.min((W - 60) / Math.max(1, b.maxX - b.minX), (H - 60) / Math.max(1, b.maxY - b.minY))));
    view.x = W / 2 - ((b.minX + b.maxX) / 2) * view.s;
    view.y = H / 2 - ((b.minY + b.maxY) / 2) * view.s;
    draw();
  };
  const zoom = (cx: number, cy: number, k: number) => {
    const s = Math.min(2000, Math.max(1, view.s * k));
    view.x = cx - ((cx - view.x) * s) / view.s;
    view.y = cy - ((cy - view.y) * s) / view.s;
    view.s = s;
    draw();
  };

  /** What is being drawn now, as it would be added. */
  const pending = (): { pad?: FpPad; graphic?: FpGraphic } => {
    if (tool === 'smd' || tool === 'through' || tool === 'npth') return { pad: { ...template[tool], number: tool === 'npth' ? '' : nextPadNumber(fp), at: cursor } };
    const [a, b] = pts;
    const w = penFor(layer);
    if (tool === 'text') return { graphic: { kind: 'text', layer, at: cursor, text: 'Text', size: 1 } };
    if (!a) return {};
    if (tool === 'line') return { graphic: { kind: 'line', layer, w, a: pts.at(-1)!, b: cursor } };
    if (tool === 'rect') return { graphic: { kind: 'rect', layer, w, a: { x: Math.min(a.x, cursor.x), y: Math.min(a.y, cursor.y) }, b: { x: Math.max(a.x, cursor.x), y: Math.max(a.y, cursor.y) } } };
    if (tool === 'circle') return { graphic: { kind: 'circle', layer, w, c: a, r: Math.round(Math.hypot(cursor.x - a.x, cursor.y - a.y) * 1000) / 1000 } };
    if (tool === 'arc') return { graphic: b ? { kind: 'arc', layer, w, s: a, m: cursor, e: b } : { kind: 'line', layer, w, a, b: cursor } };
    if (tool === 'poly') return { graphic: { kind: 'poly', layer, w, pts: [...pts, cursor] } };
    return {};
  };

  let raf = 0;
  const draw = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      paint();
    });
  };
  function paint() {
    redrawOnTheme(canvas, paint);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (!W || !H) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) ((canvas.width = Math.round(W * dpr)), (canvas.height = Math.round(H * dpr)));
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = col.canvasBg;
    ctx.fillRect(0, 0, W, H);
    const X = (x: number) => view.x + x * view.s;
    const Y = (y: number) => view.y + y * view.s;
    // Grid: every step that leaves room, a stronger one every ten.
    let g = grid;
    while (g * view.s < 9) g *= g * view.s * 2 < 9 ? 5 : 2;
    ctx.strokeStyle = col.schGrid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = Math.ceil(-view.x / view.s / g); i * g <= (W - view.x) / view.s; i++) (ctx.moveTo(Math.round(X(i * g)) + 0.5, 0), ctx.lineTo(Math.round(X(i * g)) + 0.5, H));
    for (let i = Math.ceil(-view.y / view.s / g); i * g <= (H - view.y) / view.s; i++) (ctx.moveTo(0, Math.round(Y(i * g)) + 0.5), ctx.lineTo(W, Math.round(Y(i * g)) + 0.5));
    ctx.stroke();
    // Origin.
    ctx.strokeStyle = col.cross;
    ctx.beginPath();
    ctx.moveTo(X(0) - 10, Y(0));
    ctx.lineTo(X(0) + 10, Y(0));
    ctx.moveTo(X(0), Y(0) - 10);
    ctx.lineTo(X(0), Y(0) + 10);
    ctx.stroke();

    const ring = (r: Vec2[], close = true) => {
      r.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
      if (close) ctx.closePath();
    };
    const pad = (p: FpPad) => {
      const top = p.layers.some((l) => l.startsWith('F.') || l.startsWith('*') || l.startsWith('F&'));
      const cu = p.layers.some((l) => l.endsWith('.Cu'));
      const hole = fpHoleOutline(p);
      ctx.beginPath();
      ring(fpPadOutline(p));
      ctx.fillStyle = p.type === 'npth' ? col.padUnplated : layerCss(cu ? (top ? 'F.Cu' : 'B.Cu') : top ? 'F.Paste' : 'B.Paste');
      ctx.fill();
      if (hole) {
        ctx.beginPath();
        ring(hole);
        ctx.fillStyle = layerCss('Holes');
        ctx.fill();
        ctx.strokeStyle = p.type === 'npth' ? col.padUnplated : layerCss('F.Cu');
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };
    const number = (p: FpPad) => {
      // Pads at the same place (one land, two contacts) show their numbers under each other.
      const same = fp.pads.filter((q) => q.number && Math.hypot(q.at.x - p.at.x, q.at.y - p.at.y) < 0.01);
      const b = fpPadOutline(p);
      const w = (Math.max(...b.map((q) => q.x)) - Math.min(...b.map((q) => q.x))) * view.s;
      const hh = (Math.max(...b.map((q) => q.y)) - Math.min(...b.map((q) => q.y))) * view.s;
      const size = Math.min(16, (w * 1.5) / Math.max(1, p.number.length), (hh * 0.7) / Math.max(1, same.length));
      if (!p.number || size < 6.5) return;
      ctx.font = `600 ${size}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = col.padTextHalo;
      ctx.fillStyle = col.padText;
      const y = Y(p.at.y) + (Math.max(0, same.indexOf(p)) - (same.length - 1) / 2) * size * 1.1;
      ctx.strokeText(p.number, X(p.at.x), y);
      ctx.fillText(p.number, X(p.at.x), y);
    };
    const graphic = (q: FpGraphic) => {
      const path = graphicPath(q, 'REF**', 'VALUE');
      ctx.globalAlpha = q.kind === 'text' && q.hidden ? 0.45 : 1;
      ctx.strokeStyle = ctx.fillStyle = layerCss(q.layer);
      ctx.lineWidth = Math.max(1, path.w * view.s);
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      for (const l of path.lines) ring(l, path.closed);
      if ('fill' in q && q.fill) ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    const order = (l: string) => (l.endsWith('.CrtYd') ? 0 : l.endsWith('.Fab') ? 1 : 2);
    const shown = fp.graphics.filter((_, i) => visible(`g${i}`));
    if (!hidden.has('pads')) fp.pads.forEach(pad);
    [...shown].sort((a, b) => order(a.layer) - order(b.layer)).forEach(graphic);
    if (!hidden.has('other'))
      for (const k of fp.keepouts ?? []) {
        ctx.beginPath();
        ring(k.points);
        ctx.fillStyle = col.keepoutFill;
        ctx.fill();
        ctx.setLineDash([5, 3]);
        ctx.strokeStyle = col.keepout;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    if (!hidden.has('pads')) fp.pads.forEach(number);

    // Selection and its handles.
    for (const id of sel) {
      if (!visible(id)) continue;
      ctx.strokeStyle = col.schSelection;
      ctx.lineWidth = 2;
      ctx.beginPath();
      const q = id[0] === 'g' ? fp.graphics[Number(id.slice(1))]! : null;
      if (id[0] === 'p') ring(fpPadOutline(fp.pads[Number(id.slice(1))]!));
      else if (q && q.kind !== 'text') for (const l of graphicPath(q).lines) ring(l, graphicPath(q).closed);
      else {
        const b = footprintItemBox(fp, id);
        ctx.rect(X(b.minX) - 2, Y(b.minY) - 2, (b.maxX - b.minX) * view.s + 4, (b.maxY - b.minY) * view.s + 4);
      }
      ctx.stroke();
    }
    if (sel.length === 1 && tool === 'select' && visible(sel[0]!))
      for (const p of footprintHandles(fp, sel[0]!)) {
        ctx.fillStyle = col.handle;
        ctx.strokeStyle = col.handleRing;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.rect(X(p.x) - 4, Y(p.y) - 4, 8, 8);
        ctx.fill();
        ctx.stroke();
      }

    if (over && tool !== 'select' && tool !== 'measure') {
      const n = pending();
      ctx.save();
      ctx.globalAlpha = 0.6;
      if (n.pad) pad(n.pad);
      if (n.graphic) graphic(n.graphic);
      ctx.restore();
      ctx.strokeStyle = col.cross;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X(cursor.x) - 7, Y(cursor.y));
      ctx.lineTo(X(cursor.x) + 7, Y(cursor.y));
      ctx.moveTo(X(cursor.x), Y(cursor.y) - 7);
      ctx.lineTo(X(cursor.x), Y(cursor.y) + 7);
      ctx.stroke();
    }
    const m: [Vec2, Vec2] | null = tool === 'measure' && pts[0] ? [pts[0], cursor] : measured;
    if (m) {
      const [a, b] = m;
      ctx.strokeStyle = ctx.fillStyle = col.measure;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(X(a.x), Y(a.y));
      ctx.lineTo(X(b.x), Y(b.y));
      ctx.stroke();
      for (const p of m) ctx.fillRect(X(p.x) - 2.5, Y(p.y) - 2.5, 5, 5);
      const text = measureText(m);
      ctx.font = '12px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(text).width;
      const tx = Math.min(W - tw - 14, Math.max(6, X((a.x + b.x) / 2) + 10));
      const ty = Math.min(H - 14, Math.max(14, Y((a.y + b.y) / 2) - 14));
      ctx.fillStyle = col.measureBox;
      ctx.fillRect(tx - 5, ty - 10, tw + 10, 20);
      ctx.fillStyle = col.measure;
      ctx.fillText(text, tx, ty);
    } else if (tool === 'measure' && over) {
      ctx.strokeStyle = col.measure;
      ctx.strokeRect(X(cursor.x) - 4, Y(cursor.y) - 4, 8, 8);
    }
    if (drag?.kind === 'box') {
      const b = drag;
      ctx.strokeStyle = col.boxInside;
      ctx.fillStyle = col.boxInsideFill;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.rect(X(b.from.x), Y(b.from.y), (b.to.x - b.from.x) * view.s, (b.to.y - b.from.y) * view.s);
      ctx.fill();
      ctx.stroke();
    }
    status.textContent = `x ${f3(cursor.x)}  y ${f3(cursor.y)} mm${m ? `   ${measureText(m)}` : ''}   ${TOOLS.find((t) => t.id === tool)!.hint}`;
  }
  const measureText = ([a, b]: [Vec2, Vec2]) => `${f3(Math.hypot(b.x - a.x, b.y - a.y))} mm  Δx ${f3(Math.abs(b.x - a.x))}  Δy ${f3(Math.abs(b.y - a.y))}`;

  // ------------------------------------------------------------ mouse

  type Drag =
    | { kind: 'pan'; x: number; y: number }
    | { kind: 'box'; from: Vec2; to: Vec2; add: boolean }
    | { kind: 'move'; from: Vec2; anchor: Vec2; base: FootprintSpec; moved: boolean; clicked: FpItem }
    | { kind: 'handle'; id: FpItem; k: number; base: FootprintSpec };
  let drag: Drag | null = null;
  let over = false;
  let space = false;
  /** Pressed on a drawing tool: letting go elsewhere sets the second point, so a rectangle can be dragged. */
  let pressed: Vec2 | null = null;

  const setCursor = (e: PointerEvent | MouseEvent) => {
    const p = toMm(e);
    const from = pts.at(-1);
    cursor = tool === 'measure' ? catchPoint(p, e.altKey) : e.shiftKey && from && (tool === 'line' || tool === 'poly') ? snap45(from, p) : snap(p, e.altKey);
    cursor = { x: Math.round(cursor.x * 1000) / 1000 || 0, y: Math.round(cursor.y * 1000) / 1000 || 0 };
  };
  const place = () => {
    const n = pending();
    if (n.pad) {
      const r = addFootprintItems(fp, { pads: [n.pad] });
      return commit(r.fp, r.ids);
    }
    if (tool === 'text') {
      const r = addFootprintItems(fp, { graphics: [n.graphic!] });
      setTool('select');
      commit(r.fp, r.ids);
      return void props.querySelector<HTMLInputElement>('input[data-field=text]')?.select();
    }
    if (tool === 'measure') {
      if (pts.length) ((measured = [pts[0]!, cursor]), (pts = []));
      else ((measured = null), (pts = [cursor]));
      return draw();
    }
    const last = pts.at(-1);
    if (last && Math.hypot(last.x - cursor.x, last.y - cursor.y) < 1e-6) return;
    if (tool === 'poly') {
      if (pts.length >= 3 && Math.hypot(pts[0]!.x - cursor.x, pts[0]!.y - cursor.y) < Math.max(1e-6, 6 / view.s)) return closePoly();
      pts.push(cursor);
      return draw();
    }
    const need = tool === 'arc' ? 2 : 1;
    if (pts.length < need) return void (pts.push(cursor), draw());
    const r = addFootprintItems(fp, { graphics: [n.graphic!] });
    pts = tool === 'line' ? [cursor] : [];
    commit(r.fp, r.ids);
  };
  const closePoly = () => {
    if (pts.length < 3) return;
    const r = addFootprintItems(fp, { graphics: [{ kind: 'poly', layer, w: penFor(layer), pts }] });
    pts = [];
    commit(r.fp, r.ids);
  };

  canvas.addEventListener('pointerdown', (e) => {
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    if (e.button === 1 || space) return void (e.preventDefault(), (drag = { kind: 'pan', x: e.clientX, y: e.clientY }));
    if (e.button !== 0) return;
    setCursor(e);
    if (tool !== 'select') {
      const n = pts.length;
      place();
      pressed = pts.length > n && ['rect', 'circle', 'line'].includes(tool) ? cursor : null;
      return;
    }
    const p = toMm(e);
    if (sel.length === 1) {
      const k = footprintHandles(fp, sel[0]!).findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) * view.s < 8);
      if (k >= 0 && visible(sel[0]!)) return void (drag = { kind: 'handle', id: sel[0]!, k, base: fp });
    }
    const hits = footprintItemsAt(fp, p, 4 / view.s, visible);
    if (!hits.length) return void (drag = { kind: 'box', from: p, to: p, add: e.shiftKey });
    // A click on something already selected goes on to what lies under it; dragging moves the selection.
    const hit = hits.find((id) => sel.includes(id)) ?? hits[0]!;
    if (e.shiftKey) return void ((sel = sel.includes(hits[0]!) ? sel.filter((id) => id !== hits[0]) : [...sel, hits[0]!]), refresh());
    if (!sel.includes(hit)) ((sel = [hit]), refresh());
    const b = hit[0] === 'p' ? fp.pads[Number(hit.slice(1))]!.at : (footprintHandles(fp, hit)[0] ?? (fp.graphics[Number(hit.slice(1))] as { at: Vec2 }).at);
    drag = { kind: 'move', from: p, anchor: b, base: fp, moved: false, clicked: hit };
  });
  canvas.addEventListener('pointermove', (e) => {
    over = true;
    setCursor(e);
    const p = toMm(e);
    if (drag?.kind === 'pan') ((view.x += e.clientX - drag.x), (view.y += e.clientY - drag.y), (drag.x = e.clientX), (drag.y = e.clientY));
    else if (drag?.kind === 'box') drag.to = p;
    else if (drag?.kind === 'handle') {
      fp = moveFootprintHandle(drag.base, drag.id, drag.k, cursor);
      renderProps();
    } else if (drag?.kind === 'move') {
      if (!drag.moved && Math.hypot(p.x - drag.from.x, p.y - drag.from.y) * view.s < 4) return;
      drag.moved = true;
      const to = snap({ x: drag.anchor.x + p.x - drag.from.x, y: drag.anchor.y + p.y - drag.from.y }, e.altKey);
      const d = { x: to.x - drag.anchor.x, y: to.y - drag.anchor.y };
      if (e.shiftKey) Math.abs(d.x) > Math.abs(d.y) ? (d.y = 0) : (d.x = 0);
      fp = moveFootprintItems(drag.base, sel, d);
      renderProps();
    }
    draw();
  });
  canvas.addEventListener('pointerup', (e) => {
    const d = drag;
    drag = null;
    if (pressed && Math.hypot(cursor.x - pressed.x, cursor.y - pressed.y) * view.s > 6) place();
    pressed = null;
    if (d?.kind === 'box') {
      const b = { minX: Math.min(d.from.x, d.to.x), minY: Math.min(d.from.y, d.to.y), maxX: Math.max(d.from.x, d.to.x), maxY: Math.max(d.from.y, d.to.y) };
      const inside = footprintItemsIn(fp, b, visible);
      sel = d.add ? [...new Set([...sel, ...inside])] : inside;
      refresh();
    } else if (d?.kind === 'move' && !d.moved) {
      const hits = footprintItemsAt(fp, toMm(e), 4 / view.s, visible);
      if (sel.length > 1) sel = [d.clicked];
      else if (justSelected === d.clicked && hits.length > 1) sel = [hits[(hits.indexOf(d.clicked) + 1) % hits.length]!];
      refresh();
    } else if (d?.kind === 'move' || d?.kind === 'handle') {
      const next = fp;
      fp = d.base;
      commit(next);
    }
    justSelected = sel.length === 1 ? sel[0]! : '';
    draw();
  });
  let justSelected: FpItem | '' = '';
  canvas.addEventListener('pointerleave', () => ((over = false), draw()));
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (pts.length) ((pts = []), draw());
    else if (tool !== 'select') setTool('select');
  });
  canvas.addEventListener('dblclick', () => tool === 'poly' && closePoly());
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (!e.ctrlKey && isTrackpadScroll(e)) return void ((view.x -= e.deltaX), (view.y -= e.deltaY), draw());
      const r = canvas.getBoundingClientRect();
      const dy = Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1)));
      zoom(e.clientX - r.left, e.clientY - r.top, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)));
    },
    { passive: false },
  );

  // ------------------------------------------------------------ actions

  const setTool = (t: Tool) => {
    tool = t;
    pts = [];
    if (t !== 'select') measured = null;
    for (const b of toolBar.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.tool === t));
    canvas.style.cursor = t === 'select' ? 'default' : 'crosshair';
    draw();
  };
  const boxCentre = (ids: FpItem[]): Vec2 => {
    if (ids.length === 1 && ids[0]![0] === 'p') return fp.pads[Number(ids[0]!.slice(1))]!.at;
    const bs = ids.map((id) => footprintItemBox(fp, id));
    return snap({ x: (Math.min(...bs.map((b) => b.minX)) + Math.max(...bs.map((b) => b.maxX))) / 2, y: (Math.min(...bs.map((b) => b.minY)) + Math.max(...bs.map((b) => b.maxY))) / 2 });
  };
  const rotate = (deg: number) => {
    if (sel.length) return commit(rotateFootprintItems(fp, sel, deg, boxCentre(sel)));
    if (tool === 'smd' || tool === 'through' || tool === 'npth') ((template[tool].rot = (((template[tool].rot ?? 0) + deg) % 360 + 360) % 360), draw());
  };
  const remove = () => sel.length && commit(removeFootprintItems(fp, sel), []);
  const paste = (clip: FpClip | null, d: Vec2) => {
    if (!clip) return;
    const r = addFootprintItems(fp, clip);
    // Copies of numbered pads get the next free numbers.
    let next = r.fp;
    for (const id of r.ids) if (id[0] === 'p' && next.pads[Number(id.slice(1))]!.number) next = changePads(next, [id], { number: nextPadNumber({ ...next, pads: next.pads.slice(0, Number(id.slice(1))) }) });
    commit(moveFootprintItems(next, r.ids, d), r.ids);
  };

  // ------------------------------------------------------------ panel

  const props = h('div', { class: 'fpe-props' });
  const checks = h('div', { class: 'fpe-checks' });
  const undoB = h('button', { type: 'button', title: 'Undo (Ctrl+Z)', onclick: () => step(undo, redo) }, 'Undo') as HTMLButtonElement;
  const redoB = h('button', { type: 'button', title: 'Redo (Ctrl+Y)', onclick: () => step(redo, undo) }, 'Redo') as HTMLButtonElement;

  const parse = (s: string): number | null => {
    const n = Number(s.trim().replace(',', '.'));
    return s.trim() !== '' && Number.isFinite(n) ? n : null;
  };
  /** A number field; `values` are those of the selected items (different ones show as empty). */
  const numField = (label: string, values: (number | undefined)[], set: (v: number) => void, o: { min?: number; field?: string } = {}) => {
    const one = values.every((v) => v === values[0]) ? values[0] : undefined;
    const i = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', value: one === undefined ? '' : f3(one), placeholder: one === undefined && values.length > 1 ? 'mixed' : '', ...(o.field ? { 'data-field': o.field } : {}) }) as HTMLInputElement;
    i.addEventListener('change', () => {
      const v = parse(i.value);
      if (v === null || (o.min !== undefined && v < o.min)) return void ((i.value = one === undefined ? '' : f3(one)), app.say(v === null ? `${label}: give a number in mm.` : `${label}: at least ${o.min}.`));
      set(v);
    });
    return h('label', {}, h('span', {}, label), i);
  };
  const textField = (label: string, value: string, set: (v: string) => void, field?: string) => {
    const i = h('input', { type: 'text', value, autocomplete: 'off', ...(field ? { 'data-field': field } : {}) }) as HTMLInputElement;
    i.addEventListener('change', () => set(i.value));
    return h('label', {}, h('span', {}, label), i);
  };
  const choice = (label: string, options: [string, string][], value: string | null, set: (v: string) => void) => {
    const s = h('select', {}, ...(value === null ? [h('option', { value: '' }, 'mixed')] : []), ...options.map(([v, t]) => h('option', { value: v }, t))) as HTMLSelectElement;
    s.value = value ?? '';
    s.addEventListener('change', () => s.value !== '' || value !== null ? set(s.value) : undefined);
    return h('label', {}, h('span', {}, label), s);
  };
  const one = <T,>(xs: T[]): T | null => (xs.every((x) => JSON.stringify(x) === JSON.stringify(xs[0])) ? xs[0]! : null);
  const group = (title: string, ...kids: (Node | null)[]) => h('section', {}, h('h4', {}, title), h('div', { class: 'fpe-fields' }, ...kids));

  const repeat = { count: '1', dx: '', dy: '0', step: '1' };
  function renderProps() {
    clear(props);
    if (!sel.length) return renderOverview();
    const pads = sel.filter((id) => id[0] === 'p');
    const gs = sel.filter((id) => id[0] === 'g');
    const P = pads.map((id) => fp.pads[Number(id.slice(1))]!);
    const G = gs.map((id) => fp.graphics[Number(id.slice(1))]!);
    const setPads = (c: PadChange) => {
      const next = changePads(fp, pads, c);
      const t = next.pads[Number(pads[0]!.slice(1))]!;
      // The pad tools go on with what was set last.
      if (t.type !== 'edge' && t.shape !== 'custom') template[t.type] = structuredClone(t);
      commit(next);
    };
    if (pads.length) {
      const holes = P.map((p) => padHole(p));
      const type = one(P.map((p) => p.type));
      const shape = one(P.map((p) => p.shape));
      const set = PAD_LAYER_SETS.findIndex((x) => P.every((p) => sameSet(p.layers, x.layers)));
      const layersOpt: [string, string][] = PAD_LAYER_SETS.map((x, i) => [String(i), x.label]);
      if (set < 0) layersOpt.unshift(['as-is', one(P.map((p) => p.layers))?.join(', ') ?? 'mixed']);
      const drill = (k: 'x' | 'y') => (v: number) => setPads({ drill: { x: k === 'x' ? v : (holes[0]?.y ?? v), y: k === 'y' ? v : (holes[0] && holes[0].x !== holes[0].y ? holes[0].y : v) } });
      // Empty: as the board has it (K12).
      const marginField = (label: string, key: 'maskMargin' | 'pasteMargin' | 'pasteRatio') => {
        const values = P.map((p) => p[key]);
        const same = values.every((v) => v === values[0]);
        const i = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'data-field': key, value: same && values[0] !== undefined ? f3(values[0]) : '', placeholder: same ? 'as the board' : 'mixed', title: 'How far the opening reaches past the pad; empty takes the board\'s value' }) as HTMLInputElement;
        i.addEventListener('change', () => {
          const v = i.value.trim() ? parse(i.value) : null;
          if (v === null && i.value.trim()) return void app.say(`${label}: give a number, or leave it empty.`);
          setPads({ [key]: v });
        });
        return h('label', {}, h('span', {}, label), i);
      };
      props.append(
        group(
          pads.length === 1 ? `Pad ${P[0]!.number || '(no number)'}` : `${pads.length} pads`,
          pads.length === 1 ? textField('Number', P[0]!.number, (v) => setPads({ number: v }), 'number') : null,
          choice('Kind', [['smd', 'SMD'], ['through', 'Through hole'], ['npth', 'Bare hole'], ['edge', 'Edge contact']], type, (v) => setPads({ type: v as PadKind })),
          numField('X', P.map((p) => p.at.x), (v) => setPads({ x: v }), { field: 'x' }),
          numField('Y', P.map((p) => p.at.y), (v) => setPads({ y: v }), { field: 'y' }),
          numField('Width', P.map((p) => p.size.x), (v) => setPads({ w: v }), { min: 0.01, field: 'w' }),
          numField('Height', P.map((p) => p.size.y), (v) => setPads({ h: v }), { min: 0.01, field: 'h' }),
          choice('Shape', [['rect', 'Rectangle'], ['roundrect', 'Rounded'], ['circle', 'Round'], ['oval', 'Oval'], ...(P.some((p) => p.shape === 'custom' || p.shape === 'trapezoid') ? ([[shape ?? 'custom', shape ?? 'custom']] as [string, string][]) : [])], shape, (v) => setPads({ shape: v as FpPad['shape'] })),
          numField('Turned (°)', P.map((p) => p.rot ?? 0), (v) => setPads({ rot: v })),
          shape === 'roundrect' ? numField('Corner (0 – 0.5)', P.map((p) => p.cornerRatio ?? 0.25), (v) => setPads({ cornerRatio: v }), { min: 0 }) : null,
          type !== 'smd' ? numField('Hole width', holes.map((x) => x?.x), drill('x'), { min: 0.05, field: 'drillX' }) : null,
          type !== 'smd' ? numField('Hole height', holes.map((x) => x?.y), (v) => setPads({ drill: { x: holes[0]?.x ?? v, y: v } }), { min: 0.05, field: 'drillY' }) : null,
          choice('Layers', layersOpt, set < 0 ? 'as-is' : String(set), (v) => v !== 'as-is' && setPads({ layers: PAD_LAYER_SETS[Number(v)]!.layers })),
          marginField('Mask margin', 'maskMargin'),
          marginField('Paste margin', 'pasteMargin'),
          marginField('Paste share (e.g. -0.1)', 'pasteRatio'),
          choice('Signal', [['-', 'as its net'], ...SIGNAL_CLASSES.map((s) => [s, s] as [string, string])], one(P.map((p) => p.signal ?? '-')), (v) => setPads({ signal: isSignalClass(v) ? v : null })),
        ),
      );
    }
    if (gs.length) {
      const layers = [...new Set([...DRAW_LAYERS, ...G.map((g) => g.layer)])];
      const only = gs.length === 1 ? G[0]! : null;
      const setG = (c: Parameters<typeof changeGraphics>[2]) => commit(changeGraphics(fp, gs, c));
      const shapes = G.filter((g): g is Exclude<FpGraphic, { kind: 'text' }> => g.kind !== 'text');
      const fields: (Node | null)[] = [choice('Layer', layers.map((l) => [l, layerName(l)]), one(G.map((g) => g.layer)), (v) => setG({ layer: v }))];
      if (shapes.length) fields.push(numField('Line width', shapes.map((g) => g.w), (v) => setG({ w: v }), { min: 0 }));
      if (shapes.length && shapes.every((g) => g.kind === 'rect' || g.kind === 'circle' || g.kind === 'poly')) fields.push(choice('Inside', [['no', 'Empty'], ['yes', 'Filled']], one(shapes.map((g) => ('fill' in g && g.fill ? 'yes' : 'no'))), (v) => setG({ fill: v === 'yes' })));
      if (only?.kind === 'text')
        fields.push(
          textField('Text', only.text, (v) => setG({ text: v }), 'text'),
          numField('X', [only.at.x], (v) => setG({ x: v })),
          numField('Y', [only.at.y], (v) => setG({ y: v })),
          numField('Height', [only.size], (v) => setG({ size: v }), { min: 0.1 }),
          numField('Turned (°)', [only.rot ?? 0], (v) => setG({ rot: v })),
          choice('Shown', [['yes', 'Yes'], ['no', 'Hidden']], only.hidden ? 'no' : 'yes', (v) => setG({ hidden: v === 'no' })),
        );
      else if (only?.kind === 'circle') fields.push(numField('Centre X', [only.c.x], (v) => setG({ x: v })), numField('Centre Y', [only.c.y], (v) => setG({ y: v })), numField('Radius', [only.r], (v) => setG({ r: v }), { min: 0.01 }));
      else if (only) {
        const names: Record<string, string[]> = { line: ['Start', 'End'], rect: ['Corner 1', '', 'Corner 2', ''], arc: ['Start', 'Through', 'End'] };
        footprintHandles(fp, gs[0]!).slice(0, 24).forEach((q, k) => {
          const name = names[only.kind] ? names[only.kind]![k] : `Corner ${k + 1}`;
          if (!name) return;
          fields.push(
            numField(`${name} X`, [q.x], (v) => commit(moveFootprintHandle(fp, gs[0]!, k, { x: v, y: q.y }))),
            numField(`${name} Y`, [q.y], (v) => commit(moveFootprintHandle(fp, gs[0]!, k, { x: q.x, y: v }))),
          );
        });
      }
      props.append(group(only ? { line: 'Line', rect: 'Rectangle', circle: 'Circle', arc: 'Arc', poly: 'Polygon', text: 'Text' }[only.kind] : `${gs.length} drawings`, ...fields));
    }
    const ks = sel.filter((id) => id[0] === 'k');
    if (ks.length) props.append(group(ks.length === 1 ? 'Keep-out area' : `${ks.length} keep-out areas`, h('div', { class: 'dim wide' }, `Forbids ${[...new Set(ks.flatMap((id) => fp.keepouts![Number(id.slice(1))]!.forbid))].join(', ')}. Drag its corners to reshape it.`)));

    // Repeat, renumber.
    const rep = (key: keyof typeof repeat, label: string) => {
      const i = h('input', { type: 'text', inputmode: 'decimal', value: repeat[key], autocomplete: 'off', 'data-field': `repeat-${key}` }) as HTMLInputElement;
      i.addEventListener('input', () => (repeat[key] = i.value));
      return h('label', {}, h('span', {}, label), i);
    };
    props.append(
      group(
        'Repeat',
        rep('count', 'More copies'),
        pads.length ? rep('step', 'Number + per copy') : null,
        rep('dx', 'Step X'),
        rep('dy', 'Step Y'),
        h('button', {
          type: 'button',
          class: 'wide',
          onclick: () => {
            const n = parse(repeat.count);
            const d = { x: parse(repeat.dx) ?? 0, y: parse(repeat.dy) ?? 0 };
            if (!n || n < 1 || (!d.x && !d.y)) return app.say('Repeat: give how many more copies, and the step in X or Y.');
            const r = repeatFootprintItems(fp, sel, { count: n, step: d, numberStep: Math.round(parse(repeat.step) ?? 0) });
            commit(r.fp, [...sel, ...r.ids]);
          },
        }, 'Repeat'),
      ),
    );
    if (pads.length > 1) {
      const first = h('input', { type: 'text', value: P[0]!.number || '1', autocomplete: 'off' }) as HTMLInputElement;
      const by = h('input', { type: 'text', value: '1', inputmode: 'numeric', autocomplete: 'off' }) as HTMLInputElement;
      props.append(group('Number in the order selected', h('label', {}, h('span', {}, 'First'), first), h('label', {}, h('span', {}, 'Then +'), by), h('button', { type: 'button', class: 'wide', onclick: () => commit(renumberPads(fp, pads, first.value.trim(), Math.round(parse(by.value) ?? 1))) }, 'Number the pads')));
    }
    props.append(
      h('div', { class: 'fpe-actions' },
        h('button', { type: 'button', title: 'Rotate a quarter turn counter-clockwise (R)', onclick: () => rotate(90) }, 'Rotate'),
        h('button', { type: 'button', title: 'Duplicate (Ctrl+D)', onclick: () => paste(copyFootprintItems(fp, sel), { x: grid * 10, y: grid * 10 }) }, 'Duplicate'),
        h('button', { type: 'button', title: 'Delete (Del)', onclick: remove }, 'Delete'),
      ),
    );
  }

  function renderOverview() {
    props.append(
      group(
        'Footprint',
        h('div', { class: 'dim wide' }, `${fp.pads.filter((p) => p.type !== 'npth').length} pads, ${fp.pads.filter((p) => p.type === 'npth').length} bare holes, ${fp.graphics.length} drawings`),
        h('button', { type: 'button', title: 'Make the middle of the pads the point the part is placed and turned by', onclick: () => commit(setFootprintOrigin(fp, footprintCentre(fp))) }, 'Origin to centre'),
        h('button', { type: 'button', title: 'Make the first pad the point the part is placed and turned by', onclick: () => fp.pads[0] && commit(setFootprintOrigin(fp, (fp.pads.find((p) => p.number === '1' || p.number === 'A1') ?? fp.pads[0]).at)) }, 'Origin to pad 1'),
        h('button', { type: 'button', class: 'wide', title: 'A courtyard rectangle 0.25 mm around everything, on the grid', onclick: addCourtyard }, 'Add courtyard'),
      ),
    );
    if (!fp.pads.length) return;
    const list = h('div', { class: 'fpe-list', role: 'list' });
    fp.pads.forEach((p, i) => {
      const d = padHole(p);
      list.append(h('button', { type: 'button', onclick: () => ((sel = [`p${i}`]), refresh()) }, h('strong', {}, p.number || (p.type === 'npth' ? 'hole' : '?')), ` ${f3(p.at.x)}, ${f3(p.at.y)}`, h('span', { class: 'dim' }, `${f3(p.size.x)} × ${f3(p.size.y)}${d ? (d.x === d.y ? ` ⌀${f3(d.x)}` : ` slot ${f3(d.x)} × ${f3(d.y)}`) : ''}`)));
    });
    props.append(h('section', {}, h('h4', {}, 'Pads'), list));
  }
  function addCourtyard() {
    const ids = footprintItems(fp).filter((id) => id[0] === 'p' || (id[0] === 'g' && !/CrtYd/.test(fp.graphics[Number(id.slice(1))]!.layer) && fp.graphics[Number(id.slice(1))]!.kind !== 'text'));
    if (!ids.length) return app.say('Draw the pads first.');
    const bs = ids.map((id) => footprintItemBox(fp, id));
    const out = (n: number, up: boolean) => (up ? Math.ceil((n + 0.25) / 0.05 - 1e-6) : Math.floor((n - 0.25) / 0.05 + 1e-6)) * 0.05;
    const r = (n: number) => Math.round(n * 1000) / 1000;
    const next = removeFootprintItems(fp, footprintItems(fp).filter((id) => id[0] === 'g' && fp.graphics[Number(id.slice(1))]!.layer === 'F.CrtYd'));
    const a = addFootprintItems(next, { graphics: [{ kind: 'rect', layer: 'F.CrtYd', w: 0.05, a: { x: r(out(Math.min(...bs.map((b) => b.minX)), false)), y: r(out(Math.min(...bs.map((b) => b.minY)), false)) }, b: { x: r(out(Math.max(...bs.map((b) => b.maxX)), true)), y: r(out(Math.max(...bs.map((b) => b.maxY)), true)) } }] });
    commit(a.fp, a.ids);
  }

  /** Parts whose pins the pads must match: the one the footprint is for, and those that use it. */
  const partsUsing = (): string[] => {
    const base = (s: unknown) => String(s ?? '').split(':').pop();
    const refs = new Set<string>(opts.ref ? [opts.ref] : []);
    if (origName) for (const n of doc.nodes.values()) if (n.type === 'symbol' && !n.props.power && base(n.props.Footprint) === base(origName)) refs.add(String(n.props.ref ?? n.name));
    return [...refs];
  };
  const pinLines = (refs: string[]) => refs.flatMap((ref) => pinPadCheck(doc, { ref, use: { ...fp, name: nameIn.value.trim() || 'not named yet' } }).flatMap(describePinPad));

  let checkTimer = 0;
  function renderChecks() {
    clear(checks);
    const issues = footprintIssues(fp);
    const refs = partsUsing();
    const pins = fp.pads.length ? pinLines(refs) : [];
    checks.append(h('h4', {}, issues.length + pins.length ? `Checks (${issues.length + pins.length})` : 'Checks: nothing found'));
    for (const i of issues.slice(0, 40))
      checks.append(h('button', { type: 'button', class: `fpe-issue ${i.severity}`, onclick: () => ((sel = i.items.filter(visible)), refresh()) }, `${i.severity === 'error' ? 'Error' : 'Warning'}: ${i.message}`));
    for (const t of pins) checks.append(h('div', { class: 'fpe-issue error' }, `Pins: ${t}`));
    if (refs.length && fp.pads.length && !pins.length) checks.append(h('div', { class: 'ok-text' }, `Pins and pads match for ${refs.slice(0, 6).join(', ')}${refs.length > 6 ? ' …' : ''}`));
  }
  function refresh() {
    // Drawing on while the save step is open: what it showed is out of date.
    if (!side.contains(props)) (clear(side), side.append(props, checks));
    undoB.disabled = !undo.length;
    redoB.disabled = !redo.length;
    renderProps();
    clearTimeout(checkTimer);
    checkTimer = window.setTimeout(renderChecks, 120);
    draw();
  }

  // ------------------------------------------------------------ saving

  const nameIn = h('input', { type: 'text', value: isGeneric ? `${origName}-custom` : origName, placeholder: 'e.g. usb4105', autocomplete: 'off', 'aria-label': 'Footprint name' }) as HTMLInputElement;
  const descIn = h('input', { type: 'text', value: start.description ?? '', placeholder: 'What it is, and the datasheet drawing it comes from', autocomplete: 'off' }) as HTMLInputElement;
  nameIn.addEventListener('change', () => renderChecks());
  const side = h('div', { class: 'fpe-side' }, props, checks);
  const problem = h('div', { class: 'err-text', role: 'alert' });

  const save = () => {
    problem.textContent = '';
    const name = nameIn.value.trim();
    if (!name) return void ((problem.textContent = 'The footprint needs a name.'), nameIn.focus());
    if (genericFootprint(name)) return void ((problem.textContent = `“${name}” is the name of a generic footprint; choose another name.`), nameIn.focus());
    if (!fp.pads.length) return void (problem.textContent = 'Draw at least one pad first.');
    const renamed = name !== origName;
    const copies = placedCopies(doc, origName);
    if (opts.ref && !copies.some((c) => c.ref === opts.ref)) for (const n of doc.nodes.values()) if (n.type === 'element' && n.name === opts.ref) copies.unshift({ uid: n.uid, ref: n.name, side: String(app.engine!.get(n.uid, 'side')?.value) === 'bottom' ? 'bottom' : 'top', locked: !!n.props.locked });
    const errors = footprintIssues(fp).filter((i) => i.severity === 'error');
    const replaces = renamed && !!doc.meta[fpKey(name)];
    const { generator, ...rest } = fp;
    const out: FootprintSpec = { ...rest, name, source: 'project', ...(generator && !changed() ? { generator } : {}) };
    if (descIn.value.trim()) out.description = descIn.value.trim();
    else delete out.description;

    const boxes = copies.map((c) => {
      const i = h('input', { type: 'checkbox' }) as HTMLInputElement;
      // Under a new name the other parts keep the old footprint unless chosen.
      i.checked = !renamed || c.ref === opts.ref;
      i.addEventListener('change', () => describe());
      return { c, i };
    });
    const nl = extractNetlist(doc, app.engine!);
    const boardNets = new Set([...doc.nodes.values()].filter((n) => n.type === 'net').map((n) => n.name));
    const plan = () =>
      saveFootprintOps(doc, app.engine!, out, {
        copper: app.copper,
        copies: boxes.filter((b) => b.i.checked).map((b) => b.c.uid),
        ...(opts.ref ? { ref: opts.ref } : {}),
        before: opts.fp ? start : null,
        netOf: (ref, pad) => {
          const net = nl.byPin.get(`${ref}.${pad}`);
          return net && boardNets.has(net) ? net : null;
        },
      });
    const finish = () => {
      const r = plan();
      if (r.ops.length && !app.apply(`Footprint ${name}`, r.ops)) return;
      dlg.close();
      app.emit('parts');
      const left = copies.length - r.refs.length;
      app.say(
        [`Saved footprint ${name}`, r.refs.length && `updated ${r.refs.join(', ')}`, left && `${left} placed ${left === 1 ? 'copy stays' : 'copies stay'} as before`, opts.ref && !r.refs.includes(opts.ref) && `for ${opts.ref}: Update PCB puts it on the board`, r.proposed.length && `${r.proposed.join(', ')} back to “proposed” for review`].filter(Boolean).join(' · ') + '.',
      );
      opts.onSaved?.(out);
    };
    const note = h('div', { class: 'fpe-note' });
    const describe = () => {
      clear(note);
      const refs = [...new Set([...(opts.ref ? [opts.ref] : []), ...(renamed ? boxes.filter((b) => b.i.checked).map((b) => b.c.ref) : partsUsing())])];
      const pins = pinLines(refs);
      for (const t of pins) note.append(h('div', { class: 'fpe-issue error' }, `Pins: ${t}`));
      if (refs.length && !pins.length) note.append(h('div', { class: 'ok-text' }, `Every pin of ${refs.slice(0, 6).join(', ')}${refs.length > 6 ? ' …' : ''} has a pad, and every pad a pin.`));
      const { proposed } = plan();
      if (proposed.length) note.append(h('div', { class: 'fpe-issue warning' }, `${proposed.join(', ')} ${proposed.length === 1 ? 'was' : 'were'} verified with the old footprint and ${proposed.length === 1 ? 'goes' : 'go'} back to “proposed” until reviewed again.`));
    };
    describe();
    if (!copies.length && !errors.length && !replaces && !note.childElementCount) return finish();
    clear(side);
    side.append(
      h('section', { class: 'fpe-save' },
        h('h4', {}, `Save ${name}`),
        replaces ? h('div', { class: 'fpe-issue warning' }, `The project already has a footprint “${name}”; this replaces it.`) : null,
        ...errors.map((i) => h('div', { class: 'fpe-issue error' }, `Error: ${i.message}`)),
        note,
        copies.length ? h('div', {}, `${copies.length === 1 ? 'This placed part takes' : 'These placed parts take'} the new drawing:`) : null,
        copies.length > 3 ? h('div', { class: 'fpe-actions' }, h('button', { type: 'button', onclick: () => (boxes.forEach((b) => (b.i.checked = true)), describe()) }, 'All'), h('button', { type: 'button', onclick: () => (boxes.forEach((b) => (b.i.checked = false)), describe()) }, 'None')) : null,
        h('div', { class: 'fpe-copies' }, ...boxes.map(({ c, i }) => h('label', {}, i, ` ${c.ref}`, h('span', { class: 'dim' }, `${c.side === 'bottom' ? ' bottom' : ''}${c.locked ? ' locked' : ''}`)))),
        copies.length ? h('div', { class: 'dim' }, 'Place, rotation, side and nets stay. Tracks stay where they are; run DRC after moving pads.') : null,
        h('div', { class: 'fpe-actions' }, h('button', { type: 'button', onclick: back }, 'Back'), h('button', { type: 'button', class: 'primary', onclick: finish }, errors.length ? 'Save anyway' : 'Save')),
      ),
    );
    side.querySelector<HTMLButtonElement>('button.primary')!.focus();
  };
  const back = () => {
    refresh();
  };
  const close = () => {
    if (undo.length && changed() && !confirm('Discard the changes to this footprint?')) return;
    dlg.close();
  };

  // ------------------------------------------------------------ dialog

  const toolBar = h('div', { class: 'fpe-tools', role: 'toolbar', 'aria-label': 'Drawing tools' }, ...TOOLS.map((t) => h('button', { type: 'button', 'data-tool': t.id, title: `${t.hint} (${t.key})`, onclick: () => (setTool(t.id), canvas.focus()) }, h('span', {}, t.label), h('kbd', {}, t.key))));
  const gridSel = h('select', { title: 'Grid (Alt while drawing: off the grid)' }, ...GRIDS.map((g) => h('option', { value: String(g) }, `${g} mm`))) as HTMLSelectElement;
  gridSel.value = String(grid);
  gridSel.addEventListener('change', () => ((grid = Number(gridSel.value)), draw()));
  const layerSel = h('select', { title: 'Layer for lines, shapes and texts' }, ...DRAW_LAYERS.map((l) => h('option', { value: l }, layerName(l)))) as HTMLSelectElement;
  layerSel.addEventListener('change', () => ((layer = layerSel.value), draw()));
  const top = h(
    'div',
    { class: 'fpe-top' },
    h('label', {}, 'Grid ', gridSel),
    h('label', {}, 'Draw on ', layerSel),
    h('span', { class: 'fpe-show' }, 'Show', ...GROUPS.map((g) => {
      const i = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
      i.addEventListener('change', () => (i.checked ? hidden.delete(g.id) : hidden.add(g.id), (sel = sel.filter(visible)), refresh()));
      return h('label', {}, i, g.label);
    })),
    h('button', { type: 'button', title: 'Show all of it (Home)', onclick: fit }, 'Fit'),
    undoB,
    redoB,
  );
  const dlg = h(
    'dialog',
    { class: 'annotate-dialog fp-editor' },
    h('div', { class: 'fpe-head' }, h('h3', {}, opts.fp ? 'Edit footprint' : `Draw a footprint${opts.ref ? ` for ${opts.ref}` : ''}`), h('label', {}, 'Name', nameIn), h('label', { class: 'grow' }, 'Description', descIn)),
    top,
    h('div', { class: 'fpe-body' }, toolBar, h('div', { class: 'fpe-canvas' }, canvas, status), side),
    h('div', { class: 'row' }, problem, h('button', { type: 'button', onclick: close }, 'Cancel'), h('button', { type: 'button', class: 'primary', onclick: save }, 'Save footprint…')),
  );
  dlg.addEventListener('cancel', (e) => e.preventDefault());
  // Keys belong to the editor while it is open: the project's own shortcuts (undo, delete …) must not run.
  dlg.addEventListener('keydown', (e) => {
    e.stopPropagation();
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (mod && k === 's') return void (e.preventDefault(), (document.activeElement as HTMLElement | null)?.blur(), save());
    const typing = !!(e.target as HTMLElement).closest('input:not([type=checkbox]), select, textarea');
    if (e.key === 'Escape') {
      e.preventDefault();
      if (typing) return void canvas.focus();
      if (pts.length) return void ((pts = []), draw());
      if (tool !== 'select') return setTool('select');
      if (sel.length || measured) return void ((sel = []), (measured = null), refresh());
      return close();
    }
    if (typing) {
      if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') (e.target as HTMLInputElement).dispatchEvent(new Event('change'));
      return;
    }
    const run = (f: () => unknown) => (e.preventDefault(), void f());
    if (mod) {
      if (k === 'z') return run(() => (e.shiftKey ? step(redo, undo) : step(undo, redo)));
      if (k === 'y') return run(() => step(redo, undo));
      if (k === 'a') return run(() => ((sel = footprintItems(fp).filter(visible)), refresh()));
      if (k === 'c' && sel.length) return run(() => ((clipboard = copyFootprintItems(fp, sel)), app.say(`Copied ${sel.length} item${sel.length === 1 ? '' : 's'}.`)));
      if (k === 'x' && sel.length) return run(() => ((clipboard = copyFootprintItems(fp, sel)), remove()));
      if (k === 'v') return run(() => paste(clipboard, { x: grid * 10, y: grid * 10 }));
      if (k === 'd' && sel.length) return run(() => paste(copyFootprintItems(fp, sel), { x: grid * 10, y: grid * 10 }));
      return;
    }
    if (e.key === ' ' && document.activeElement === canvas) return run(() => ((space = true), (canvas.style.cursor = 'grab')));
    if (e.key === 'Enter' && tool === 'poly') return run(closePoly);
    if (e.key === 'Backspace' && pts.length) return run(() => (pts.pop(), draw()));
    if (e.key === 'Delete' || e.key === 'Backspace') return run(remove);
    if (e.key === 'Home' || e.key === '0') return run(fit);
    if (e.key === '+' || e.key === '=' || e.key === '-') return run(() => zoom(canvas.clientWidth / 2, canvas.clientHeight / 2, e.key === '-' ? 1 / 1.25 : 1.25));
    if (k === 'r') return run(() => rotate(e.shiftKey ? -90 : 90));
    const arrow = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (arrow && sel.length && document.activeElement === canvas) return run(() => commit(moveFootprintItems(fp, sel, { x: arrow[0] * grid * (e.shiftKey ? 10 : 1), y: arrow[1] * grid * (e.shiftKey ? 10 : 1) }), undefined, `arrows ${sel.join()}`));
    const t = TOOLS.find((x) => x.key.toLowerCase() === k);
    if (t && !e.altKey) return run(() => setTool(t.id));
  });
  dlg.addEventListener('keyup', (e) => {
    if (e.key === ' ' && space) ((space = false), (canvas.style.cursor = tool === 'select' ? 'default' : 'crosshair'));
  });
  const ro = new ResizeObserver(() => {
    if (!canvas.clientWidth) return;
    if (!fitted) ((fitted = true), fit());
    draw();
  });
  dlg.addEventListener('close', () => {
    ro.disconnect();
    clearTimeout(checkTimer);
    dlg.remove();
  });
  document.body.append(dlg);
  dlg.showModal();
  ro.observe(canvas);
  setTool('select');
  refresh();
  (opts.fp ? canvas : nameIn).focus();
}
