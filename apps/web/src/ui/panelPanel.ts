/** The panel for fabrication in the Board panel: its settings, a drawing of it, and what to look out for. */
import { bodyBox, cleanPanel, fitPanel, maskColorOf, PANEL_DEFAULT, panelOf, planPanel, type PanelPlan, type PanelSettings, type Vec2 } from '@hassassin/core';
import type { App } from '../app.ts';
import { MASKS_3D, PALETTES } from '../theme/palette.ts';
import { h } from './dom.ts';

const n2 = (v: number) => String(Math.round(v * 100) / 100);

function drawing(app: App, q: PanelPlan): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag: string, a: Record<string, string | number>) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v));
    return e;
  };
  const pad = Math.max(q.width, q.height) * 0.02;
  const svg = el('svg', { viewBox: `${q.box.minX - pad} ${q.box.minY - pad} ${q.width + 2 * pad} ${q.height + 2 * pad}`, class: 'fab-panel', role: 'img', 'aria-label': `Panel of ${q.places.length} boards` }) as SVGSVGElement;
  // In the solder mask colour that was chosen for the board.
  const mask = MASKS_3D[maskColorOf(app.doc!) ?? 'green'];
  svg.style.setProperty('--fp-mask', mask.mask);
  svg.style.setProperty('--fp-trace', mask.trace);
  svg.style.setProperty('--fp-silk', mask.silk);
  svg.style.setProperty('--fp-gold', PALETTES.light.gold3d);
  const ring = (l: Vec2[]) => `M${l.map((p) => `${n2(p.x)} ${n2(p.y)}`).join('L')}Z`;
  svg.append(el('path', { d: q.rings.map(ring).join(''), 'fill-rule': 'evenodd', class: 'fp-board' }));
  const parts = [...app.doc!.nodes.values()].filter((n) => n.type === 'element' && app.engine!.get(n.uid, 'side')?.value !== 'bottom').map((n) => bodyBox(app.doc!, app.engine!, n, app.copper));
  for (const p of q.places) for (const b of parts) svg.append(el('rect', { x: b.minX + p.x, y: b.minY + p.y, width: b.maxX - b.minX, height: b.maxY - b.minY, class: 'fp-part' }));
  for (const [a, b] of q.vcuts) svg.append(el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'fp-cut' }));
  for (const d of [...q.bites, ...q.tooling]) svg.append(el('circle', { cx: d.c.x, cy: d.c.y, r: d.size.x / 2, class: 'fp-hole' }));
  for (const c of q.fiducials) svg.append(el('circle', { cx: c.x, cy: c.y, r: 1, class: 'fp-mask' }), el('circle', { cx: c.x, cy: c.y, r: 0.5, class: 'fp-fid' }));
  return svg;
}

export function panelSection(app: App): HTMLElement {
  const doc = app.doc!, engine = app.engine!;
  const box = h('div', { class: 'fab-panel-box' });
  let now: PanelSettings | null = null, problem = '';
  try {
    now = panelOf(doc);
  } catch (e) {
    problem = (e as Error).message;
  }
  const s = now ?? PANEL_DEFAULT;
  const set = (change: Partial<PanelSettings>) => {
    try {
      const next = cleanPanel({ ...s, ...change });
      app.apply('Panel', [{ op: 'setMeta', key: 'panel', value: next }]);
    } catch (e) {
      app.say((e as Error).message);
      (box.parentElement as (HTMLElement & { refresh?: () => void }) | null)?.refresh?.();
    }
  };
  const pick = <T extends string>(value: T, options: Record<T, string>, title: string, on: (v: T) => void) => {
    const e = h('select', { title, 'aria-label': title }, ...Object.entries(options).map(([v, t]) => h('option', { value: v }, String(t))));
    e.value = value;
    e.addEventListener('change', () => (e.blur(), on(e.value as T)));
    return e;
  };
  const number = (value: number, title: string, on: (v: number) => void) => {
    const e = h('input', { type: 'text', inputmode: 'decimal', value: n2(value), style: 'width:44px', title, 'aria-label': title });
    e.addEventListener('change', () => on(Number(e.value.replace(',', '.'))));
    return e;
  };
  const tick = (value: boolean, label: string, title: string, on: (v: boolean) => void) => {
    const e = h('input', { type: 'checkbox', style: 'width:auto' });
    e.checked = value;
    e.addEventListener('change', () => on(e.checked));
    return h('label', { style: 'display:flex;gap:4px;align-items:center', title }, e, label);
  };
  const orAuto = (value: number, title: string, on: (v: number) => void) => {
    const e = number(value, `${title}. Empty: what fits`, on);
    if (!value) e.value = '';
    e.placeholder = 'auto';
    return e;
  };
  const row = (...c: (Node | string)[]) => h('div', { style: 'display:flex;gap:8px;align-items:center;font-size:12px;margin-bottom:6px;flex-wrap:wrap' }, ...c);
  const method = pick(now ? now.method : 'off', { off: 'Single boards', tabs: 'Panel: tabs with mouse bites', vcut: 'Panel: V-cut' }, 'How the boards are ordered. A panel changes only the exported files, not the board', (v) =>
    v === 'off' ? app.apply('Panel', [{ op: 'setMeta', key: 'panel', value: null }]) : now ? set({ method: v }) : void app.apply('Panel', [{ op: 'setMeta', key: 'panel', value: fitPanel(doc, engine, app.copper, { method: v }) }]));
  box.append(h('div', { class: 'section-title', style: 'margin-top:12px' }, h('span', { title: 'Several boards in one piece, for the maker and the machine that places the parts' }, 'Panel for fabrication')), row(method));
  if (problem) box.append(h('div', { class: 'err-text', style: 'font-size:12px' }, problem));
  if (!now) return box;
  box.append(
    row('Boards', number(s.cols, 'Boards side by side', (cols) => set({ cols })), '×', number(s.rows, 'Boards above each other', (rows) => set({ rows })), ...(s.method === 'tabs' ? ['Gap', number(s.gap, 'Room between boards for the router bit (mm)', (gap) => set({ gap })), 'mm'] : [])),
    row('Rails', pick(s.rails, { none: 'None', topBottom: 'Top and bottom', leftRight: 'Left and right', all: 'All round' }, 'Strips at the edge that the placement machine holds; they are broken off afterwards', (rails) => set({ rails })), ...(s.rails === 'none' ? [] : [number(s.railWidth, 'Width of the rails (mm)', (railWidth) => set({ railWidth })), 'mm'])),
  );
  if (s.method === 'tabs') {
    box.append(
      row('Slots', pick(s.slots, { round: 'Round ends', square: 'Square ends' }, 'Ends of the slots between the tabs. A cutter is round: square ones come out with round corners anyway', (slots) => set({ slots }))),
      row('Tabs', orAuto(s.tabCount, 'Tabs on each side of a board', (tabCount) => set({ tabCount })), 'per side, width', orAuto(s.tabWidth, 'Width of a tab at its narrowest (mm)', (tabWidth) => set({ tabWidth })), 'mm'),
      row('Mouse bites', number(s.biteSize, 'Diameter of the holes (mm)', (biteSize) => set({ biteSize })), 'mm, every', number(s.bitePitch, 'From hole to hole (mm)', (bitePitch) => set({ bitePitch })), 'mm'),
    );
  }
  if (s.rails !== 'none') box.append(row(tick(s.fiducials, 'Fiducials', 'Three copper marks for the camera of the placement machine', (fiducials) => set({ fiducials })), tick(s.tooling, 'Tooling holes', 'Four 2 mm holes to hold the panel', (tooling) => set({ tooling }))));
  try {
    const q = planPanel(doc, engine, app.copper, now);
    box.append(
      drawing(app, q),
      h('div', { style: 'font-size:12px;margin:6px 0' }, `${q.places.length} boards · ${n2(q.width)} × ${n2(q.height)} mm · ${s.method === 'vcut' ? `${q.vcuts.length} V-cuts` : `${q.tabs} tabs`}. Export fab writes the whole panel.`),
      ...q.notes.map((t) => h('div', { class: 'dim', style: 'font-size:11.5px;margin-bottom:4px' }, t)),
    );
  } catch (e) {
    box.append(h('div', { class: 'err-text', style: 'font-size:12px' }, (e as Error).message));
  }
  return box;
}
