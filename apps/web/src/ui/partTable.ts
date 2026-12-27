/** The table of parts (docs/09, K10): sort, filter, group, edit many cells at once, paste from a spreadsheet. */
import { extractNetlist } from '@hassassin/core';
import { compareCells, editsByHeader, footprintsIn, hasRefHeader, partEditOps, partTable, readCells, readCsv, writeCells, type PartColumn, type PartEdit, type PartRow } from '@hassassin/tools';
import type { App } from '../app.ts';
import { library } from '../library.ts';
import { clear, h } from './dom.ts';

/** A line of the table: one part, or equal parts together. */
interface Line {
  id: string;
  parts: PartRow[];
  cells: Record<string, string>;
  /** Columns in which the parts of the line differ. */
  mixed: Set<string>;
}

const ROW = 26;
const WIDTH: Record<string, number> = { ref: 150, Value: 130, Footprint: 260, MPN: 180, Manufacturer: 150, Datasheet: 220, Description: 220 };
const widthOf = (c: PartColumn) => (c.mark ? 92 : (WIDTH[c.key] ?? 130));
const MARK_SHORT: Record<string, string> = { dnp: 'Not populated', exclude_from_bom: 'Not in BOM', exclude_from_pos_files: 'Not in placement' };
const GROUP_KEYS = ['Value', 'Footprint', 'MPN', 'Manufacturer', 'dnp', 'exclude_from_bom', 'exclude_from_pos_files'];

let open: { refresh: () => void } | null = null;
const wired = new WeakSet<App>();

export function openPartTable(app: App, show: (row: PartRow) => void): void {
  if (!app.doc || open) return;
  if (!wired.has(app)) {
    wired.add(app);
    app.on('change', () => open?.refresh());
    app.on('doc', () => open?.refresh());
  }
  let table = partTable(app.doc);
  let lines: Line[] = [];
  let sort = { key: 'ref', dir: 1 };
  let query = '';
  let grouped = false;
  const hidden = new Set<string>();
  /** Properties added here that no part has yet. */
  const added: string[] = [];
  let cols: PartColumn[] = [];
  let anchor = { r: 0, c: 0 };
  let focus = { r: 0, c: 0 };
  let editor: HTMLInputElement | null = null;

  const search = h('input', { type: 'search', placeholder: 'Filter: every word, in any column', 'aria-label': 'Filter the parts', oninput: () => ((query = search.value), refresh()) });
  const group = h('input', { type: 'checkbox', onchange: () => ((grouped = group.checked), (anchor = focus = { r: 0, c: focus.c }), refresh()) });
  const info = h('span', { class: 'dim', role: 'status' });
  const undoBtn = h('button', { type: 'button', title: 'Undo (Cmd/Ctrl+Z)', onclick: () => (app.undo(), note(app.message)) }, 'Undo');
  const redoBtn = h('button', { type: 'button', title: 'Redo (Cmd/Ctrl+Shift+Z)', onclick: () => (app.redo(), note(app.message)) }, 'Redo');
  const colMenu = h('div', { class: 'pt-cols' });
  const colBox = h('details', { class: 'pt-columns' }, h('summary', {}, 'Columns'), colMenu);
  const head = h('div', { class: 'pt-head' });
  const body = h('div', { class: 'pt-body' });
  const names = h('datalist', { id: 'ptNames' });
  const grid = h('div', { class: 'pt-grid', tabindex: '0', role: 'grid', 'aria-label': 'Parts' }, head, body);
  const dlg = h(
    'dialog',
    { class: 'annotate-dialog pt-dialog', 'aria-label': 'Table of parts' },
    h(
      'div',
      { class: 'pt-bar' },
      h('h3', {}, 'Table of parts'),
      search,
      h('label', { class: 'pt-check', title: 'Parts with the same value, footprint, MPN, manufacturer and marks on one line; a change goes to all of them' }, group, 'Group equal parts'),
      colBox,
      h('span', { class: 'spacer' }),
      undoBtn,
      redoBtn,
      h('button', { type: 'button', title: 'A CSV or TSV file with a Reference column: its values are put on the parts it names', onclick: () => pick.click() }, 'Import CSV…'),
      h('button', { type: 'button', title: 'The lines and columns shown, as a CSV file', onclick: () => exportCsv() }, 'Export CSV'),
      h('button', { type: 'button', class: 'primary', onclick: () => dlg.close() }, 'Close'),
    ),
    grid,
    names,
    h('div', { class: 'pt-foot' }, info, h('span', { class: 'dim' }, 'Typing fills every selected cell · Enter or double-click edits · copy and paste work with spreadsheets')),
  );
  const pick = h('input', {
    type: 'file',
    accept: '.csv,.tsv,.txt,text/csv',
    style: 'display:none',
    onchange: async () => {
      const f = pick.files?.[0];
      pick.value = '';
      if (!f) return;
      const cells = readCsv(await f.text());
      if (!hasRefHeader(cells)) return note(`${f.name} has no column named Reference.`, true);
      await byHeader(cells, `Import ${f.name}`);
    },
  });
  dlg.append(pick);

  function note(text: string, bad = false) {
    info.textContent = text;
    info.classList.toggle('err-text', bad);
    info.classList.toggle('dim', !bad);
  }
  const summary = () => {
    const n = (Math.abs(anchor.r - focus.r) + 1) * (Math.abs(anchor.c - focus.c) + 1);
    const shown = lines.reduce((k, l) => k + l.parts.length, 0);
    note(`${table.rows.length} part${table.rows.length === 1 ? '' : 's'}${shown !== table.rows.length ? `, ${shown} shown` : ''}${grouped ? ` on ${lines.length} line${lines.length === 1 ? '' : 's'}` : ''}${n > 1 ? ` · ${n} cells selected` : ''}`);
  };

  function build() {
    if (!app.doc) return;
    table = partTable(app.doc);
    for (const k of added) if (!table.columns.some((c) => c.key === k)) table.columns.push({ key: k, title: k });
    cols = table.columns.filter((c) => !hidden.has(c.key));
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = table.rows.filter((r) => {
      if (!words.length) return true;
      const text = table.columns.map((c) => (c.mark ? (r.cells[c.key] ? c.title : '') : (r.cells[c.key] ?? ''))).join('\n').toLowerCase();
      return words.every((w) => text.includes(w));
    });
    const by = new Map<string, PartRow[]>();
    for (const r of rows) {
      const k = grouped ? GROUP_KEYS.map((g) => r.cells[g] ?? '').join('\u0000') : r.id;
      (by.get(k) ?? by.set(k, []).get(k)!).push(r);
    }
    lines = [...by.values()].map((parts) => {
      const cells: Record<string, string> = {};
      const mixed = new Set<string>();
      for (const c of table.columns) {
        const all = new Set(parts.map((p) => p.cells[c.key] ?? ''));
        cells[c.key] = c.key === 'ref' ? parts.map((p) => p.ref).join(', ') : all.size === 1 ? [...all][0]! : '';
        if (c.key !== 'ref' && all.size > 1) mixed.add(c.key);
      }
      return { id: parts[0]!.id, parts, cells, mixed };
    });
    lines.sort((a, b) => {
      const [x, y] = [a.cells[sort.key] ?? '', b.cells[sort.key] ?? ''];
      // Empty cells last, whichever way it is sorted.
      if (!x !== !y) return x ? -1 : 1;
      return sort.dir * compareCells(x, y) || compareCells(a.cells.ref!, b.cells.ref!);
    });
    const clampTo = (p: { r: number; c: number }) => ({ r: Math.max(0, Math.min(lines.length - 1, p.r)), c: Math.max(0, Math.min(cols.length - 1, p.c)) });
    anchor = clampTo(anchor);
    focus = clampTo(focus);
  }

  const template = () => ['34px', ...cols.map((c) => `${widthOf(c)}px`)].join(' ');
  function drawHead() {
    clear(head);
    head.style.gridTemplateColumns = template();
    head.append(h('span', {}));
    for (const c of cols) {
      const on = sort.key === c.key;
      head.append(
        h('button', { type: 'button', class: on ? 'on' : undefined, title: `${c.title}: sort`, 'aria-sort': on ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined, onclick: () => ((sort = { key: c.key, dir: on ? -sort.dir : 1 }), refresh(), grid.focus()) }, MARK_SHORT[c.key] ?? c.title, on ? (sort.dir > 0 ? ' ▴' : ' ▾') : ''),
      );
    }
  }
  /** Only the lines in sight are in the page, so a long table scrolls as well as a short one. */
  function drawBody() {
    const width = 34 + cols.reduce((n, c) => n + widthOf(c), 0);
    body.style.height = `${lines.length * ROW}px`;
    body.style.width = head.style.width = `${width}px`;
    const from = Math.max(0, Math.floor(grid.scrollTop / ROW) - 6);
    const to = Math.min(lines.length, Math.ceil((grid.scrollTop + grid.clientHeight) / ROW) + 6);
    const out: HTMLElement[] = [];
    for (let r = from; r < to; r++) {
      const l = lines[r]!;
      const row = h('div', { class: 'pt-row', role: 'row', style: `top:${r * ROW}px;grid-template-columns:${template()}` });
      row.append(h('button', { type: 'button', class: 'pt-show', title: `Show ${l.parts[0]!.ref} in the project`, onclick: () => (dlg.close(), show(l.parts[0]!)) }, '⌖'));
      cols.forEach((c, i) => {
        const v = l.cells[c.key] ?? '';
        const other = l.parts.find((p) => p.board[c.key] !== undefined);
        const cls = ['pt-cell', c.mark && 'mark', (l.mixed.has(c.key) || c.readOnly) && 'soft', other && 'differs'].filter(Boolean).join(' ');
        const text = l.mixed.has(c.key) ? 'different' : c.mark ? (v ? '✓' : '') : v;
        row.append(h('div', { class: cls, role: 'gridcell', 'data-r': r, 'data-c': i, title: other ? `${v || '(empty)'}\nOn the board ${other.ref} has: ${other.board[c.key] || '(empty)'}. Update PCB brings them together.` : text.length > 12 ? text : undefined }, c.key === 'ref' && l.parts.length > 1 ? h('span', { class: 'pt-qty' }, `${l.parts.length}× `) : null, text));
      });
      out.push(row);
    }
    body.replaceChildren(...out);
    paint();
    if (!lines.length) body.replaceChildren(h('div', { class: 'empty' }, table.rows.length ? 'No part matches the filter.' : 'No parts in this project yet.'));
  }
  /** Show the selection on the cells that are there: replacing them would end a click half way. */
  function paint() {
    const [r0, r1] = [Math.min(anchor.r, focus.r), Math.max(anchor.r, focus.r)];
    const [c0, c1] = [Math.min(anchor.c, focus.c), Math.max(anchor.c, focus.c)];
    for (const el of body.querySelectorAll<HTMLElement>('.pt-cell')) {
      const [r, c] = [Number(el.dataset.r), Number(el.dataset.c)];
      el.classList.toggle('sel', r >= r0 && r <= r1 && c >= c0 && c <= c1);
      el.classList.toggle('at', r === focus.r && c === focus.c);
    }
  }
  function drawCols() {
    clear(colMenu);
    for (const c of table.columns)
      colMenu.append(h('label', {}, h('input', { type: 'checkbox', checked: !hidden.has(c.key), disabled: c.key === 'ref', onchange: () => (hidden.has(c.key) ? hidden.delete(c.key) : hidden.add(c.key), refresh()) }), c.title));
    const name = h('input', { type: 'text', placeholder: 'New property, e.g. Tolerance', 'aria-label': 'Name of the new property', onkeydown: (e: KeyboardEvent) => e.key === 'Enter' && add() });
    const add = () => {
      const k = name.value.trim();
      if (!k) return;
      if (table.columns.some((c) => c.key.toLowerCase() === k.toLowerCase())) return note(`There is a column ${k} already.`, true);
      added.push(k);
      refresh();
      focus = anchor = { r: 0, c: cols.findIndex((c) => c.key === k) };
      colBox.open = false;
      drawBody();
      reveal();
      grid.focus();
      note(`Column ${k}: it stays when a part gets a value in it.`);
    };
    colMenu.append(h('div', { class: 'pt-add' }, name, h('button', { type: 'button', onclick: add }, 'Add')));
  }
  function refresh() {
    const at = lines[focus.r]?.id;
    const same = anchor.r === focus.r && anchor.c === focus.c;
    build();
    // The selection stays with its part when the order changes.
    const now = same && at ? lines.findIndex((l) => l.id === at) : -1;
    if (now >= 0) focus = anchor = { r: now, c: focus.c };
    drawHead();
    drawBody();
    if (!colMenu.contains(document.activeElement) || colMenu.childElementCount !== table.columns.length + 1) drawCols();
    undoBtn.disabled = !app.history?.canUndo;
    redoBtn.disabled = !app.history?.canRedo;
    summary();
  }
  const reveal = () => {
    const y = focus.r * ROW;
    const view = grid.clientHeight - head.offsetHeight;
    if (y < grid.scrollTop) grid.scrollTop = y;
    else if (y + ROW > grid.scrollTop + view) grid.scrollTop = y + ROW - view;
    const x = 34 + cols.slice(0, focus.c).reduce((n, c) => n + widthOf(c), 0);
    const w = cols[focus.c] ? widthOf(cols[focus.c]!) : 0;
    if (x < grid.scrollLeft + 34) grid.scrollLeft = x - 34;
    else if (x + w > grid.scrollLeft + grid.clientWidth) grid.scrollLeft = x + w - grid.clientWidth;
  };
  const range = () => {
    const [r0, r1] = [Math.min(anchor.r, focus.r), Math.max(anchor.r, focus.r)];
    const [c0, c1] = [Math.min(anchor.c, focus.c), Math.max(anchor.c, focus.c)];
    return { r0, c0, lines: lines.slice(r0, r1 + 1), cols: cols.slice(c0, c1 + 1) };
  };

  /** Make the edits, footprints looked up first; one undo step. */
  async function commit(edits: PartEdit[], label: string, more = ''): Promise<boolean> {
    const doc = app.doc;
    if (!doc || !app.engine) return false;
    try {
      const wanted = footprintsIn(edits);
      if (wanted.length) note('Looking up the footprint…');
      const resolveFootprint = await library.resolver(doc, wanted);
      if (app.doc !== doc) return false;
      const { ops, parts, changed } = partEditOps(doc, edits, { resolveFootprint, copper: app.copper, netlist: wanted.length ? extractNetlist(doc, app.engine) : null });
      if (!ops.length) return note(`Nothing to change.${more}`), true;
      if (!app.apply(parts.length === 1 ? `${label} of ${parts[0]}` : `${label} of ${parts.length} parts`, ops)) return note(app.message, true), false;
      note(`Changed ${changed} cell${changed === 1 ? '' : 's'} on ${parts.length} part${parts.length === 1 ? '' : 's'}.${more}`);
      return true;
    } catch (e) {
      note(`Nothing was changed. ${(e as Error).message}`, true);
      return false;
    }
  }
  const fill = (value: string) => {
    const s = range();
    const list = s.cols.filter((c) => !c.readOnly);
    if (!list.length) return note(`${s.cols[0]?.title} is not edited here: it comes from the review of the part.`, true);
    if (list.some((c) => c.key === 'ref') && s.lines.reduce((n, l) => n + l.parts.length, 0) > 1) return note('Two parts cannot have the same reference: change them one by one, or paste a column of references.', true);
    void commit(s.lines.flatMap((l) => l.parts.flatMap((row) => list.map((c) => ({ row, key: c.key, value })))), list.length === 1 ? list[0]!.title : 'Properties');
  };
  async function byHeader(cells: string[][], label: string) {
    const { edits, unknown, ignored } = editsByHeader(table.rows, table.columns, cells);
    const more = `${unknown.length ? ` Not in this project: ${[...new Set(unknown)].slice(0, 8).join(', ')}${unknown.length > 8 ? '…' : ''}.` : ''}${ignored.length ? ` Columns left alone: ${ignored.join(', ')}.` : ''}`;
    await commit(edits, label, more);
  }
  const paste = (text: string) => {
    const cells = readCells(text);
    if (!cells.length) return;
    if (hasRefHeader(cells)) return void byHeader(cells, 'Pasted table');
    if (cells.length === 1 && cells[0]!.length === 1) return fill(cells[0]![0]!);
    const s = range();
    // A selection larger than what was copied is filled by repeating it, as spreadsheets do.
    const high = s.lines.length > cells.length && s.lines.length % cells.length === 0 ? s.lines.length : cells.length;
    const wide = Math.max(...cells.map((r) => r.length));
    const edits: PartEdit[] = [];
    let out = 0;
    for (let r = 0; r < high; r++)
      cells[r % cells.length]!.forEach((value, i) => {
        const line = lines[s.r0 + r];
        const c = cols[s.c0 + i];
        if (!line || !c || c.readOnly) return void out++;
        // References of a group come and go as a list.
        const refs = c.key === 'ref' && line.parts.length > 1 ? value.split(/[\s,;]+/).filter(Boolean) : null;
        line.parts.forEach((row, k) => edits.push({ row, key: c.key, value: refs ? (refs[k] ?? row.ref) : value }));
      });
    anchor = { r: s.r0, c: s.c0 };
    focus = { r: Math.min(lines.length - 1, s.r0 + high - 1), c: Math.min(cols.length - 1, s.c0 + wide - 1) };
    drawBody();
    void commit(edits, 'Pasted cells', out ? ` ${out} cell${out === 1 ? '' : 's'} did not fit the table.` : '');
  };
  const copy = () => {
    const s = range();
    return writeCells(s.cols, s.lines, { sep: '\t', header: false });
  };
  function exportCsv() {
    const name = `${(app.fileName || 'project').replace(/\.(hpcb|kicad_pcb)$/i, '')}-parts.csv`;
    const a = h('a', { href: URL.createObjectURL(new Blob(['\uFEFF', writeCells(cols, lines)], { type: 'text/csv' })), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    note(`Saved ${name}: ${lines.length} lines, ${cols.length} columns.`);
  }

  // ---- editing in place ----
  function edit(first?: string) {
    const l = lines[focus.r];
    const c = cols[focus.c];
    if (!l || !c || editor) return;
    if (c.mark) return fill(l.cells[c.key] ? '' : 'yes');
    if (c.readOnly) return note(`${c.title} is not edited here: it comes from the review of the part.`, true);
    reveal();
    drawBody();
    const cell = body.querySelector<HTMLElement>(`[data-r="${focus.r}"][data-c="${focus.c}"]`);
    if (!cell) return;
    const input = h('input', { type: 'text', class: 'pt-edit', value: first ?? (l.mixed.has(c.key) ? '' : l.cells[c.key]!), list: 'ptNames', 'aria-label': `${c.title} of ${l.cells.ref}` });
    editor = input;
    const suggest = async () => {
      let list = [...new Set(table.rows.map((r) => r.cells[c.key] ?? ''))].filter(Boolean).slice(0, 200);
      if (c.key === 'ref') list = [];
      if (c.key === 'Footprint') list = [...new Set([...list, ...(await library.searchFootprints(app.doc, input.value.split(':').pop() ?? '', 40)).map((f) => f.name)])];
      if (editor === input) names.replaceChildren(...list.map((v) => h('option', { value: v })));
    };
    const done = (save: boolean) => {
      if (editor !== input) return;
      editor = null;
      const v = input.value;
      input.remove();
      grid.focus();
      if (save) fill(v);
    };
    let t = 0;
    input.addEventListener('input', () => {
      if (c.key !== 'Footprint') return;
      clearTimeout(t);
      t = window.setTimeout(() => void suggest(), 200);
    });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') (e.preventDefault(), done(true));
      else if (e.key === 'Escape') (e.preventDefault(), done(false));
      else if (e.key === 'Tab') (e.preventDefault(), done(true), step(0, e.shiftKey ? -1 : 1, false));
    });
    input.addEventListener('blur', () => done(true));
    cell.classList.add('editing');
    cell.append(input);
    input.focus();
    if (first === undefined) input.select();
    void suggest();
  }
  function step(dr: number, dc: number, extend: boolean) {
    focus = { r: Math.max(0, Math.min(lines.length - 1, focus.r + dr)), c: Math.max(0, Math.min(cols.length - 1, focus.c + dc)) };
    if (!extend) anchor = focus;
    reveal();
    drawBody();
    summary();
  }

  grid.addEventListener('scroll', () => !editor && drawBody());
  const cellAt = (e: Event) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('.pt-cell');
    return el ? { r: Number(el.dataset.r), c: Number(el.dataset.c) } : null;
  };
  let dragging = false;
  grid.addEventListener('pointerdown', (e) => {
    const p = cellAt(e);
    if (!p || e.target === editor || e.button !== 0) return;
    grid.focus({ preventScroll: true }); // a cell being edited is kept first
    focus = p;
    if (!e.shiftKey) anchor = p;
    dragging = true;
    paint();
    summary();
  });
  // Text is not selected by dragging, and the focus stays on the table.
  grid.addEventListener('mousedown', (e) => e.target !== editor && cellAt(e) && e.preventDefault());
  grid.addEventListener('pointermove', (e) => {
    const p = dragging && e.buttons & 1 ? cellAt(e) : null;
    if (!p || (p.r === focus.r && p.c === focus.c)) return;
    focus = p;
    paint();
    summary();
  });
  dlg.addEventListener('pointerup', () => (dragging = false));
  grid.addEventListener('dblclick', (e) => e.target !== editor && cellAt(e) && edit());
  grid.addEventListener('keydown', (e) => {
    if (e.target !== grid) return;
    const mod = e.metaKey || e.ctrlKey;
    const page = Math.max(1, Math.floor(grid.clientHeight / ROW) - 2);
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-page, 0], PageDown: [page, 0], Home: [0, -999], End: [0, 999] };
    const m = moves[e.key];
    if (m) step(m[0] * (mod && m[0] ? 1e6 : 1), m[1] * (mod && m[1] ? 999 : 1), e.shiftKey);
    else if (e.key === 'Tab') return; // leaves the table, as everywhere else
    else if (e.key === 'Enter' || e.key === 'F2') edit();
    else if (e.key === 'Delete' || e.key === 'Backspace') fill('');
    else if (mod && e.key.toLowerCase() === 'a') {
      anchor = { r: 0, c: focus.c };
      focus = { r: lines.length - 1, c: focus.c };
      drawBody();
      summary();
    } else if (mod || e.altKey) return;
    else if (e.key === ' ' && cols[focus.c]?.mark) edit();
    else if (e.key.length === 1) edit(e.key);
    else return;
    e.preventDefault();
  });
  grid.addEventListener('copy', (e) => {
    if (editor || !lines.length) return;
    e.clipboardData?.setData('text/plain', copy());
    e.preventDefault();
    note('Copied.');
  });
  grid.addEventListener('paste', (e) => {
    if (editor) return;
    e.preventDefault();
    paste(e.clipboardData?.getData('text/plain') ?? '');
  });
  // The shortcuts of the board and the schematic rest while the table is open, but undo works.
  dlg.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !(e.target instanceof HTMLInputElement && e.target.type !== 'checkbox')) {
      e.preventDefault();
      (e.shiftKey ? redoBtn : undoBtn).click();
    }
  });
  const sized = new ResizeObserver(() => !editor && drawBody());
  dlg.addEventListener('close', () => {
    open = null;
    sized.disconnect();
    dlg.remove();
  });
  open = { refresh };
  document.body.append(dlg);
  dlg.showModal();
  refresh();
  sized.observe(grid);
  grid.focus();
}
