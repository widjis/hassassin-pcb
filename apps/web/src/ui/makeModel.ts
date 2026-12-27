/** A 3D model from datasheet sizes, by hand (docs/09, "Parts without a model"); the agent uses the same tool. */
import { newUid, type DocNode } from '@hassassin/core';
import { MODEL_COLOURS, type LeadKind } from '@hassassin/fab';
import { runTool } from '@hassassin/tools';
import type { App } from '../app.ts';
import { library } from '../library.ts';
import { toolProject } from '../tools/draw.ts';
import { h } from './dom.ts';

const KINDS: [LeadKind, string][] = [['gullwing', 'Bent leads (SOIC, QFP, SOT)'], ['nolead', 'Flat terminals (QFN, DFN, LGA)'], ['chip', 'End caps (chip resistor, capacitor)'], ['ball', 'Balls (BGA)'], ['pin', 'Pins through the board'], ['none', 'Body only']];
/** Sizes asked for with each kind; the ones marked are needed. */
const LEADS: Record<LeadKind, [string, string, boolean][]> = {
  gullwing: [['span', 'Tip to tip, left to right (E)', false], ['spanY', 'Tip to tip, top to bottom', false], ['length', 'Foot length (L)', true], ['width', 'Lead width (b)', true], ['thickness', 'Lead thickness (c)', false]],
  nolead: [['length', 'Terminal length (L)', true], ['width', 'Terminal width (b)', true]],
  chip: [['length', 'End cap length', true]],
  ball: [['width', 'Ball diameter (b)', true]],
  pin: [['width', 'Pin width (b)', true], ['thickness', 'Pin thickness', false], ['below', 'Reach below the board top', false]],
  none: [],
};

export function openMakeModel(app: App, el: DocNode): void {
  const inputs = new Map<string, HTMLInputElement>();
  const field = (key: string, label: string, needed = false) => {
    const old = inputs.get(key)?.value ?? '';
    const i = h('input', { type: 'text', inputmode: 'decimal', value: old, 'data-make': key, 'aria-label': label, style: 'width:90px' }) as HTMLInputElement;
    inputs.set(key, i);
    return [h('span', { class: 'k' }, `${label}${needed ? ' *' : ''}`), i];
  };
  const kind = h('select', { 'data-make': 'kind', style: 'width:100%;min-width:0' }, ...KINDS.map(([v, t]) => h('option', { value: v }, t))) as HTMLSelectElement;
  const colour = h('select', { 'data-make': 'colour' }, ...Object.keys(MODEL_COLOURS).map((c) => h('option', { value: c }, c))) as HTMLSelectElement;
  const source = h('input', { type: 'text', placeholder: 'Datasheet, page or figure', 'data-make': 'source', style: 'width:100%;box-sizing:border-box' }) as HTMLInputElement;
  const body = h('div', { class: 'part-form', style: 'grid-template-columns:220px minmax(0,1fr)' }, ...field('w', 'Body left to right', true), ...field('d', 'Body top to bottom', true), ...field('h', 'Height, maximum (A)', true), ...field('standoff', 'Gap under the body (A1)'), h('span', { class: 'k' }, 'Colour'), colour);
  const leads = h('div', { class: 'part-form', style: 'grid-template-columns:220px minmax(0,1fr)' });
  const show = () => leads.replaceChildren(...LEADS[kind.value as LeadKind].flatMap(([k, t, n]) => field(k, t, n)));
  kind.addEventListener('change', show);
  show();
  const problem = h('p', { role: 'alert', style: 'color:var(--err);margin:0' });
  const dlg = h('dialog', { class: 'annotate-dialog', 'aria-label': '3D model from datasheet sizes' },
    h('h2', {}, `3D model of ${el.name} from its datasheet`),
    h('p', { class: 'dim' }, 'For a part that has no ready model: look in the KiCad library and at the maker first. Sizes in mm from the package drawing; the leads stand where the footprint has its pads.'),
    h('div', { class: 'part-form', style: 'grid-template-columns:auto minmax(0,1fr)' }, h('span', { class: 'k' }, 'Sizes from *'), source, h('span', { class: 'k' }, 'Leads'), kind), body, leads, problem,
    h('div', { style: 'display:flex;gap:8px;justify-content:flex-end' }, h('button', { type: 'button', onclick: () => dlg.close() }, 'Cancel'), h('button', { type: 'button', class: 'primary', 'data-make': 'ok', onclick: () => void make() }, 'Make model'))) as HTMLDialogElement;
  const make = async () => {
    const value = (k: string) => {
      const t = inputs.get(k)?.value.trim().replace(',', '.') ?? '';
      return t === '' ? undefined : Number(t);
    };
    const pick = (keys: string[]) => Object.fromEntries(keys.flatMap((k) => (value(k) === undefined ? [] : [[k, value(k)]])));
    const k = kind.value as LeadKind;
    try {
      const r = (await runTool(toolProject(app, newUid('mdl')), 'create_part_model', { ref: el.name, source: source.value, replace: true, body: { ...pick(['w', 'd', 'h', 'standoff']), colour: colour.value }, leads: { kind: k, ...pick(LEADS[k].map(([x]) => x)) } }, { library })) as { size: number[]; assumed?: string[]; problems?: string[] };
      app.history?.seal();
      dlg.close();
      app.say(`Made a model ${r.size.join(' × ')} mm.${r.assumed ? ` Assumed: ${r.assumed.join('; ')}.` : ''}${r.problems ? ` Check the sizes: ${r.problems.slice(0, 2).join('; ')}${r.problems.length > 2 ? ` and ${r.problems.length - 2} more` : ''}.` : ''}`);
      app.emit('inspect');
    } catch (e) {
      problem.textContent = (e as Error).message;
    }
  };
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
