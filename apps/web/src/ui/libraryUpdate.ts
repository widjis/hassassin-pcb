/** Placed parts against the library (docs/09, K16): what differs, and a choice of parts to update. */
import { newUid } from '@hassassin/core';
import { runTool } from '@hassassin/tools';
import type { App } from '../app.ts';
import { library } from '../library.ts';
import { toolProject } from '../tools/draw.ts';
import { h } from './dom.ts';

interface Found {
  compared: number;
  differ: { ref: string; footprint: string; changes: string[]; locked?: boolean }[];
  notInLibrary?: string[];
}

export async function openLibraryUpdate(app: App, refs?: string[]): Promise<void> {
  if (!app.doc) return;
  app.say('Comparing with the library…');
  let found: Found;
  try {
    found = (await runTool(toolProject(app, newUid('cmp')), 'compare_library', refs ? { refs } : {}, { library })) as Found;
  } catch (e) {
    return app.say((e as Error).message);
  }
  app.say('');
  const picks = new Map<string, HTMLInputElement>();
  const ok = h('button', { type: 'button', class: 'primary', 'data-library': 'update' }) as HTMLButtonElement;
  const chosen = () => [...picks].filter(([, i]) => i.checked).map(([r]) => r);
  const count = () => {
    const n = chosen().length;
    ok.textContent = n ? `Update ${n} part${n > 1 ? 's' : ''}` : 'Update';
    ok.disabled = !n;
  };
  // Parts of one footprint with the same differences stand together.
  const groups = new Map<string, Found['differ']>();
  for (const d of found.differ) {
    const k = JSON.stringify([d.footprint, d.changes]);
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  const list = [...groups.values()].map((g) => {
    const boxes = g.map((d) => {
      const i = h('input', { type: 'checkbox', 'data-ref': d.ref, onchange: count }) as HTMLInputElement;
      i.checked = !!refs;
      picks.set(d.ref, i);
      return h('label', { style: 'display:inline-flex;gap:4px;align-items:center' }, i, d.ref, d.locked ? h('span', { class: 'dim' }, 'locked') : null);
    });
    const all = h('button', { type: 'button', class: 'link', onclick: () => {
      const on = !g.every((d) => picks.get(d.ref)!.checked);
      g.forEach((d) => (picks.get(d.ref)!.checked = on));
      count();
    } }, 'all / none');
    return h('section', { style: 'border-top:1px solid var(--line);padding:8px 0;display:grid;gap:4px' },
      h('div', { style: 'overflow-wrap:anywhere' }, h('b', {}, g[0]!.footprint), g.length > 1 ? ' ' : null, g.length > 1 ? all : null),
      h('div', { style: 'display:flex;flex-wrap:wrap;gap:4px 12px' }, ...boxes),
      h('ul', { style: 'margin:0;padding-left:18px' }, ...g[0]!.changes.map((c) => h('li', {}, c))));
  });
  const same = found.compared - found.differ.length;
  const dlg = h('dialog', { class: 'annotate-dialog', 'aria-label': 'Update from the library' },
    h('h2', {}, 'Update from the library'),
    h('p', { class: 'dim' }, found.differ.length ? 'These parts differ from their library part. A chosen part takes the pads, drawings and 3D model of the library; place, nets, traces, reference and value stay.' : `${same === 1 ? 'The part is' : `All ${same} parts are`} as in the library.`),
    h('div', { style: 'max-height:50vh;overflow:auto' }, ...list),
    found.differ.length && same ? h('p', { class: 'dim' }, `${same} more ${same === 1 ? 'part is' : 'parts are'} as in the library.`) : null,
    found.notInLibrary?.length ? h('p', { class: 'dim', style: 'overflow-wrap:anywhere' }, `Not in the library here: ${found.notInLibrary.join(', ')}.`) : null,
    h('div', { style: 'display:flex;gap:8px;justify-content:flex-end' }, h('button', { type: 'button', onclick: () => dlg.close() }, found.differ.length ? 'Cancel' : 'Close'), found.differ.length ? ok : null)) as HTMLDialogElement;
  ok.addEventListener('click', async () => {
    const names = chosen();
    dlg.close();
    try {
      const r = (await runTool(toolProject(app, newUid('lib')), 'update_from_library', { refs: names }, { library })) as { updated: string[]; backToProposed?: string[] };
      app.emit('parts');
      app.say(`Updated ${r.updated.join(', ')}.${r.backToProposed ? ` To be checked again: ${r.backToProposed.join(', ')}.` : ''} Look at Review: traces do not follow a pad that moved.`);
    } catch (e) {
      app.say((e as Error).message);
    }
    app.history?.seal();
  });
  dlg.addEventListener('close', () => dlg.remove());
  count();
  document.body.append(dlg);
  dlg.showModal();
}
