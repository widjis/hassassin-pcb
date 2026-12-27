/** The 3D model of a part in the inspector (docs/09, K13): which file, a file of one's own, and where it sits. */
import { kicadModelPath, KICAD_MODELS, modelsOf, projectModels, type DocNode, type ModelRef, type Op, type Vec3 } from '@hassassin/core';
import { readModel, storeModelOps } from '@hassassin/tools';
import type { App } from '../app.ts';
import { library } from '../library.ts';
import { h } from './dom.ts';
import { openMakeModel } from './makeModel.ts';

const short = (file: string) => file.replace(/^project:/, '').replace(/^.*[\\/]/, '');

export function partModelForm(app: App, el: DocNode): HTMLElement {
  const { models, guessed } = modelsOf(el);
  const m = models[0];
  const set = (label: string, value: ModelRef[] | null, extra: Op[] = []) => void app.apply(label, [...extra, { op: 'setData', uid: el.uid, key: 'models', value }]);
  const change = (patch: Partial<ModelRef>) => set(`3D model of ${el.name}`, [{ ...m!, ...patch }, ...models.slice(1)]);

  const status = h('span', { class: 'dim', style: 'font-size:11.5px' });
  if (m && app.doc)
    void readModel(app.doc, library, m.file).then((t) => {
      if (!t) status.textContent = kicadModelPath(m.file) ? 'Not in the KiCad libraries here: shown as a box' : 'This file cannot be opened from here: shown as a box';
    });
  const pick = h('input', { type: 'file', accept: '.step,.stp', hidden: true, 'data-model': 'file' }) as HTMLInputElement;
  pick.addEventListener('change', async () => {
    const f = pick.files?.[0];
    if (!f) return;
    try {
      const { file, ops } = await storeModelOps(f.name, await f.text());
      set(`3D model of ${el.name}`, [{ file }], ops);
    } catch (e) {
      app.say((e as Error).message);
    }
  });
  const from = h('select', { title: 'Where the model comes from', 'data-model': 'from' }) as HTMLSelectElement;
  const add = (v: string, t: string) => from.append(h('option', { value: v }, t));
  add('auto', 'As the footprint');
  if (m && !guessed) add('own', short(m.file));
  for (const n of app.doc ? projectModels(app.doc) : []) if (m?.file !== `project:${n}` || guessed) add(`project:${n}`, n);
  add('path', 'KiCad library file…');
  add('file', 'STEP file…');
  add('make', 'Make from datasheet sizes…');
  add('none', 'Plain box');
  from.value = guessed ? 'auto' : m ? 'own' : 'none';
  const shown = from.value;
  from.addEventListener('change', () => {
    const v = from.value;
    from.value = shown;
    if (v === 'auto') return set(`3D model of ${el.name}`, null);
    if (v === 'none') return set(`3D model of ${el.name}`, []);
    if (v === 'file') return pick.click();
    if (v === 'make') return openMakeModel(app, el);
    if (v.startsWith('project:')) return set(`3D model of ${el.name}`, [{ file: v }]);
    if (v === 'path') {
      const now = m ? (kicadModelPath(m.file) ?? '') : '';
      const p = prompt('File in the KiCad 3D library, e.g. Package_SO.3dshapes/SOIC-8_3.9x4.9mm_P1.27mm.step', now)?.trim();
      if (!p) return;
      const file = p.startsWith('$') ? p : KICAD_MODELS + p;
      void readModel(app.doc!, library, file).then((t) => (t ? set(`3D model of ${el.name}`, [{ file }]) : app.say(`No 3D model ${p} in the KiCad libraries here.`)));
    }
  });
  const three = (key: 'offset' | 'rotate', unit: string) =>
    h('div', { class: 'unit-buttons' }, ...(['x', 'y', 'z'] as const).map((axis, i) => {
      const box = h('input', { type: 'text', value: String(m?.[key]?.[i] ?? 0), style: 'width:52px', title: `${axis} in ${unit}`, 'aria-label': `3D model ${key} ${axis}`, 'data-model': `${key}-${axis}` }) as HTMLInputElement;
      box.addEventListener('change', () => {
        const v = Number(box.value.replace(',', '.'));
        if (!Number.isFinite(v)) return void (box.value = String(m?.[key]?.[i] ?? 0));
        const next = [...(m?.[key] ?? [0, 0, 0])] as Vec3;
        next[i] = v;
        change({ [key]: next });
      });
      return box;
    }));
  return h('div', { class: 'part-form' },
    h('span', { class: 'k' }, '3D model'), h('div', { class: 'unit-buttons' }, from, pick),
    ...(m && guessed ? [h('span', {}), h('span', { class: 'dim', style: 'font-size:11.5px;overflow-wrap:anywhere' }, short(m.file))] : []),
    ...(m ? [h('span', { class: 'k' }, 'Offset (mm)'), three('offset', 'mm'), h('span', { class: 'k' }, 'Turned (°)'), three('rotate', 'degrees'), h('span', {}), status] : []));
}
