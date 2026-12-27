/** Find and replace (docs/09, K11): a panel over the canvas, for every sheet of the schematic or for the board. */
import { extractNetlist } from '@hassassin/core';
import { describeEffect, FIND_KINDS, findInSchematic, findOnBoard, footprintsIn, planReplace, replacedParts, type FindHit, type FindKind, type ReplacePlan } from '@hassassin/tools';
import type { App } from '../app.ts';
import { library } from '../library.ts';
import type { SchematicView } from '../sch/view.ts';
import { clear, h } from './dom.ts';

export function mountFind(app: App, sch: SchematicView, root: HTMLElement): { open: () => void } {
  let hits: FindHit[] = [];
  let at = -1;
  let whole = false;
  let matchCase = false;
  let kind: FindKind | '' = '';
  let timer = 0;

  const toggle = (label: string, title: string, get: () => boolean, set: (v: boolean) => void) => {
    const b = h('button', { type: 'button', title, 'aria-pressed': 'false', onclick: () => (set(!get()), b.classList.toggle('on', get()), b.setAttribute('aria-pressed', String(get())), search()) }, label);
    return b;
  };
  const query = h('input', { type: 'text', placeholder: 'Find', 'aria-label': 'Find', spellcheck: 'false', oninput: () => (clearTimeout(timer), (timer = window.setTimeout(search, 120))) });
  const to = h('input', { type: 'text', placeholder: 'Replace with', 'aria-label': 'Replace with', spellcheck: 'false' });
  const kinds = h('select', { 'aria-label': 'Where to look', onchange: () => ((kind = kinds.value as FindKind | ''), search()) });
  const count = h('span', { class: 'dim', role: 'status' });
  const list = h('div', { class: 'find-hits' });
  const warn = h('div', { class: 'find-warn', role: 'alert' });
  const one = h('button', { type: 'button', title: 'Replace the marked one and go to the next', onclick: () => void replace(false) }, 'Replace');
  const all = h('button', { type: 'button', title: 'Replace every one that can be replaced, as one undo step', onclick: () => void replace(true) }, 'Replace all');
  const replaceRow = h('div', { class: 'find-row' }, to, one, all);
  root.append(
    h('div', { class: 'find-row' }, query, h('button', { type: 'button', title: 'Previous (Shift+Enter)', onclick: () => go(-1) }, '↑'), h('button', { type: 'button', title: 'Next (Enter)', onclick: () => go(1) }, '↓'), h('button', { type: 'button', title: 'Close (Esc)', 'aria-label': 'Close', onclick: () => close() }, '×')),
    h('div', { class: 'find-row' }, kinds, toggle('Aa', 'Upper and lower case differ', () => matchCase, (v) => (matchCase = v)), toggle('Whole', 'The whole text, not a part of it', () => whole, (v) => (whole = v))),
    replaceRow,
    warn,
    count,
    list,
  );
  const opts = () => ({ whole, matchCase, ...(kind ? { kinds: [kind] } : {}) });
  const shown = () => !root.classList.contains('hidden');

  function modes() {
    const space = app.space === 'schematic' ? 'schematic' : 'board';
    const list = FIND_KINDS.filter((k) => k.space === space);
    if (!list.some((k) => k.kind === kind)) kind = '';
    kinds.replaceChildren(h('option', { value: '' }, 'Everything'), ...list.map((k) => h('option', { value: k.kind }, k.label)));
    kinds.value = kind;
    replaceRow.style.display = space === 'schematic' ? '' : 'none';
  }
  function search() {
    const keep = hits[at]?.id;
    ask(null);
    const q = query.value;
    hits = !q || !app.doc || !app.engine ? [] : app.space === 'schematic' ? findInSchematic(app.doc, app.engine, q, opts()) : findOnBoard(app.doc, app.engine, q, opts());
    at = keep ? hits.findIndex((x) => x.id === keep) : -1;
    draw();
  }
  function draw() {
    clear(list);
    const q = query.value;
    count.textContent = q ? `${at >= 0 ? `${at + 1} of ` : ''}${hits.length} found` : app.space === 'schematic' ? 'Looks on every sheet.' : 'Looks for parts, nets and texts.';
    one.disabled = all.disabled = !hits.some((x) => x.replaceable);
    let sheet: string | undefined;
    hits.slice(0, 500).forEach((x, i) => {
      if (x.sheet !== sheet) list.append(h('div', { class: 'find-sheet' }, `Sheet ${x.sheetName}`));
      sheet = x.sheet;
      list.append(h('button', { type: 'button', class: `find-hit${i === at ? ' on' : ''}`, 'data-i': i, title: `${x.text}\n${x.what}`, onclick: () => ((at = i), jump()) }, h('span', { class: 't' }, x.text), h('span', { class: 'w' }, x.what)));
    });
    if (hits.length > 500) list.append(h('div', { class: 'dim' }, `… and ${hits.length - 500} more`));
  }
  function jump() {
    const x = hits[at];
    if (!x) return;
    if (x.sheet) sch.show(x.sheet, x.uids, x.at);
    else {
      app.showOnBoard(x.uids, x.at);
      if (x.kind === 'net') app.highlightNet(x.text);
    }
    // Beside the panel, not behind it: the middle of what is free to its left.
    const wrap = root.parentElement!.getBoundingClientRect();
    const free = root.getBoundingClientRect().left - wrap.left - 60;
    if (free > 160) {
      const view = x.sheet ? sch.view : app.view;
      view.cx += ((wrap.width / 2 - 60 - free / 2) / view.scale) * (!x.sheet && app.view.flipped ? -1 : 1);
      app.requestRender();
      sch.requestRender();
    }
    for (const b of list.querySelectorAll('.find-hit')) b.classList.toggle('on', Number((b as HTMLElement).dataset.i) === at);
    list.querySelector('.find-hit.on')?.scrollIntoView({ block: 'nearest' });
    count.textContent = `${at + 1} of ${hits.length} found`;
  }
  function go(dir: number) {
    clearTimeout(timer);
    if (timer) search();
    timer = 0;
    if (!hits.length) return;
    at = at < 0 ? (dir > 0 ? 0 : hits.length - 1) : (at + dir + hits.length) % hits.length;
    jump();
  }
  /** What the replacement does to the nets, before it is made. */
  function ask(plan: ReplacePlan | null, make?: () => void) {
    clear(warn);
    warn.style.display = plan ? '' : 'none';
    if (!plan) return;
    warn.append(
      h('strong', {}, 'This changes connections:'),
      ...plan.effects.slice(0, 5).map((e) => h('div', {}, `It ${describeEffect(e)}.`)),
      plan.effects.length > 5 ? h('div', { class: 'dim' }, `… and ${plan.effects.length - 5} more`) : '',
      h('div', { class: 'find-row' }, h('button', { type: 'button', onclick: () => ask(null) }, 'Leave it'), h('button', { type: 'button', onclick: () => (ask(null), make?.()) }, 'Replace anyway')),
    );
    warn.querySelector('button')?.focus();
  }
  async function replace(every: boolean) {
    const doc = app.doc;
    const engine = app.engine;
    if (!doc || !engine) return;
    if (!every && !hits[at]?.replaceable) {
      // Nothing marked yet, or a hit that is only found: go to the next that can be replaced.
      const next = hits.findIndex((x, i) => i > at && x.replaceable);
      at = next >= 0 ? next : hits.findIndex((x) => x.replaceable);
      return jump();
    }
    const list = every ? hits : [hits[at]!];
    const q = query.value;
    try {
      const wanted = footprintsIn(replacedParts(doc, list, q, to.value, opts()));
      const resolveFootprint = await library.resolver(doc, wanted);
      if (app.doc !== doc) return;
      const plan = planReplace(doc, engine, list, q, to.value, opts(), { resolveFootprint, copper: app.copper, netlist: wanted.length ? extractNetlist(doc, engine) : null });
      if (!plan.ops.length) return app.say('Nothing to replace.');
      const make = () => {
        const n = plan.changes.length;
        const from = at;
        if (!app.apply(`Replace ${q} with ${to.value}`, plan.ops)) return;
        const board = [...doc.nodes.values()].some((x) => x.type === 'element') && plan.changes.some((c) => c.hit.kind === 'label');
        search();
        if (!every && hits.length) {
          at = Math.min(Math.max(0, hits.findIndex((x, i) => i >= from && x.id !== list[0]!.id)), hits.length - 1);
          jump();
        }
        app.say(`Replaced ${n}.${board ? ' Update PCB brings the net names to the board.' : ''}`);
      };
      if (plan.effects.length) ask(plan, make);
      else make();
    } catch (e) {
      app.say(`Nothing was replaced. ${(e as Error).message}`);
    }
  }
  function close() {
    root.classList.add('hidden');
    app.requestRender();
    sch.requestRender();
  }

  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter' && e.target === query) go(e.shiftKey ? -1 : 1);
    else if (e.key === 'Enter' && e.target === to) void replace(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  app.on('space', () => shown() && (modes(), search()));
  app.on('doc', () => shown() && search());
  // While typing goes on elsewhere the list follows, a little later.
  app.on('change', () => shown() && (clearTimeout(timer), (timer = window.setTimeout(search, 250))));
  ask(null);

  return {
    open: () => {
      root.classList.remove('hidden');
      modes();
      search();
      query.focus();
      query.select();
    },
  };
}
