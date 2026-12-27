/** Groups in the inspector, and the array form with its preview on the board (docs/09, K15). */
import { arrayTransforms, boardOutline, groupMembers, newUid, selectionCentre, type ArraySpec, type DocNode } from '@hassassin/core';
import { runTool } from '@hassassin/tools';
import type { App } from '../app.ts';
import { toolProject } from '../tools/draw.ts';
import { h } from './dom.ts';

export function groupForm(app: App, g: DocNode): HTMLElement {
  const members = groupMembers(app.doc!, g.uid).map((u) => app.node(u)!);
  const parts = members.filter((n) => n.type === 'element').map((n) => n.name);
  const name = h('input', { type: 'text', value: g.name, placeholder: 'no name', 'aria-label': 'Group name', 'data-group': 'name' }) as HTMLInputElement;
  name.addEventListener('change', () => app.apply('Name group', [{ op: 'setName', uid: g.uid, name: name.value.trim() }]));
  return h('div', { class: 'part-form' },
    h('span', { class: 'k' }, 'Name'), name,
    h('span', { class: 'k' }, 'Holds'), h('span', {}, `${members.length} items${parts.length ? `: ${parts.join(', ')}` : ''}`),
    h('span', {}), h('div', { class: 'unit-buttons' }, h('button', { onclick: () => openArray(app) }, 'Array…'), h('button', { onclick: () => app.ungroupSelection() }, 'Ungroup')));
}

let open: (() => void) | null = null;

export function openArray(app: App): void {
  open?.();
  const uids = [...app.selection].filter((u) => app.movable(u));
  const anchor = app.doc && app.engine ? selectionCentre(app.doc, app.engine, app.copper, uids) : undefined;
  if (!uids.length || !anchor) return app.say('Select what is to be repeated first.');
  const loop = boardOutline(app.doc!, app.engine!).loops[0] ?? [];
  const boxes = uids.map((u) => app.boxFor(u)).filter((b) => !!b);
  const size = { x: Math.max(...boxes.map((b) => b.maxX)) - Math.min(...boxes.map((b) => b.minX)), y: Math.max(...boxes.map((b) => b.maxY)) - Math.min(...boxes.map((b) => b.minY)) };
  const mid = (k: 'x' | 'y') => (loop.length ? (Math.min(...loop.map((p) => p[k])) + Math.max(...loop.map((p) => p[k]))) / 2 : anchor[k]);
  const input = (key: string, value: number) => h('input', { type: 'text', inputmode: 'decimal', value: String(+value.toFixed(4)), 'data-array': key, style: 'width:90px' }) as HTMLInputElement;
  const pitch = (v: number) => Math.max(1, Math.ceil((v + 0.5) * 2) / 2);
  const f = { columns: input('columns', 2), rows: input('rows', 1), dx: input('dx', pitch(size.x)), dy: input('dy', pitch(size.y)), count: input('count', 6), cx: input('cx', mid('x')), cy: input('cy', mid('y')), angle: input('angle', 360) };
  const turn = h('input', { type: 'checkbox', checked: true, 'data-array': 'turn' }) as HTMLInputElement;
  const kind = h('select', { 'data-array': 'kind' }, h('option', { value: 'grid' }, 'Grid'), h('option', { value: 'circle' }, 'Circle')) as HTMLSelectElement;
  const rows = (list: [string, HTMLElement][]) => h('div', { class: 'part-form' }, ...list.flatMap(([l, e]) => [h('span', { class: 'k' }, l), e]));
  const grid = rows([['Columns', f.columns], ['Rows', f.rows], ['Column pitch (mm)', f.dx], ['Row pitch (mm)', f.dy]]);
  const circle = rows([['How many', f.count], ['Centre x (mm)', f.cx], ['Centre y (mm)', f.cy], ['Whole angle (°)', f.angle], ['Turn the copies', turn]]);
  const note = h('span', { class: 'dim', 'data-array': 'note' });
  const n = (i: HTMLInputElement) => Number(i.value.replace(',', '.'));
  const spec = (): ArraySpec => (kind.value === 'grid' ? { kind: 'grid', columns: n(f.columns), rows: n(f.rows), dx: n(f.dx), dy: n(f.dy) } : { kind: 'circle', count: n(f.count), center: { x: n(f.cx), y: n(f.cy) }, angle: n(f.angle), turn: turn.checked });
  const problem = (s: ArraySpec): string => {
    const whole = (v: number) => Number.isInteger(v) && v >= 1;
    if (s.kind === 'grid') return !whole(s.columns) || !whole(s.rows) ? 'Columns and rows: whole numbers from 1.' : s.columns * s.rows < 2 ? 'At least two items.' : !Number.isFinite(s.dx + s.dy) || (s.columns > 1 && !s.dx) || (s.rows > 1 && !s.dy) ? 'Give the pitch.' : s.columns * s.rows * uids.length > 5000 ? 'Too many items (at most 5000).' : '';
    return !whole(s.count) || s.count < 2 ? 'At least two items.' : !Number.isFinite(s.center.x + s.center.y + s.angle) || !s.angle ? 'Give the centre and the angle.' : s.count * uids.length > 5000 ? 'Too many items (at most 5000).' : '';
  };
  const ok = h('button', { type: 'submit', class: 'primary' }, 'Repeat') as HTMLButtonElement;
  const draw = () => {
    grid.hidden = kind.value !== 'grid';
    circle.hidden = kind.value === 'grid';
    grid.style.display = grid.hidden ? 'none' : '';
    circle.style.display = circle.hidden ? 'none' : '';
    const s = spec();
    const bad = problem(s);
    ok.disabled = !!bad;
    note.textContent = bad || `${(s.kind === 'grid' ? s.columns * s.rows : s.count) - 1} copies`;
    app.ghosts = bad ? [] : arrayTransforms(s, anchor).slice(0, 400).flatMap((t) => (boxes.length > 40 ? [union(boxes)] : boxes).map((b) => [{ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, { x: b.maxX, y: b.maxY }, { x: b.minX, y: b.maxY }].map(t)));
    app.requestRender();
  };
  const close = () => {
    form.remove();
    app.ghosts = [];
    open = null;
    app.requestRender();
  };
  const form = h('form', { class: 'draw-form', 'aria-label': 'Array', style: 'position:fixed;z-index:70;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:10px 12px;display:grid;gap:6px;min-width:240px;font-size:12px;box-shadow:0 6px 24px var(--shadow)' },
    h('b', {}, `Repeat ${uids.length === 1 ? 'the item' : `the ${uids.length} items`}`), rows([['In a', kind]]), grid, circle, note,
    h('div', { style: 'display:flex;gap:6px;justify-content:flex-end' }, h('button', { type: 'button', onclick: close }, 'Cancel'), ok));
  form.addEventListener('input', draw);
  form.addEventListener('keydown', (e) => (e.stopPropagation(), e.key === 'Escape' && close()));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const s = spec();
    if (problem(s)) return;
    close();
    try {
      const args = s.kind === 'grid' ? { columns: s.columns, rows: s.rows, dx: s.dx, dy: s.dy } : { count: s.count, center_x: s.center.x, center_y: s.center.y, angle: s.angle, turn: s.turn };
      const r = (await runTool(toolProject(app, newUid('arr')), 'array', { targets: uids, ...args })) as { copies: number; uids: string[]; parts?: string[]; leftOut?: string };
      app.select([...uids, ...r.uids]);
      app.say(`${r.copies} copies${r.parts ? ` (${r.parts.slice(0, 8).join(' ')}${r.parts.length > 8 ? ' …' : ''})` : ''}${r.leftOut ? `; left out ${r.leftOut}` : ''}.`);
    } catch (x) {
      app.say((x as Error).message);
    }
    app.history?.seal();
  });
  const at = app.glCanvas.getBoundingClientRect();
  Object.assign(form.style, { left: `${at.left + 70}px`, top: `${at.top + 60}px` });
  document.body.append(form);
  open = close;
  f.columns.focus();
  draw();
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };
const union = (b: Box[]): Box => ({ minX: Math.min(...b.map((x) => x.minX)), minY: Math.min(...b.map((x) => x.minY)), maxX: Math.max(...b.map((x) => x.maxX)), maxY: Math.max(...b.map((x) => x.maxY)) });
