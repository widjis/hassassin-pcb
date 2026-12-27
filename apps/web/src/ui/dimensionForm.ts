/** A dimension or a kept picture in the inspector (docs/09, K14). */
import { dimensionAnchors, dimensionLayout, dimensionProps, pictureSize, type DocNode, type Op, type PropValue } from '@hassassin/core';
import type { App } from '../app.ts';
import { traceKept } from './artImport.ts';
import { h } from './dom.ts';

const row = (label: string, el: HTMLElement) => [h('span', { class: 'k' }, label), el];

export function dimensionForm(app: App, n: DocNode): HTMLElement {
  const p = dimensionProps(n);
  const d = dimensionLayout(app.doc!, app.engine!, n);
  const an = dimensionAnchors(n);
  const prop = (key: string, value: PropValue | null) => void app.apply('Change dimension', [{ op: 'setProp', uid: n.uid, key, value }]);
  const text = (key: 'prefix' | 'suffix' | 'override', label: string, placeholder = '') => {
    const i = h('input', { type: 'text', value: p[key] ?? '', placeholder, 'aria-label': label, 'data-dim': key }) as HTMLInputElement;
    i.addEventListener('change', () => prop(key, i.value || null));
    return row(label, i);
  };
  const pick = (key: string, label: string, opts: [string, string][], value: string, set: (v: string) => void) => {
    const s = h('select', { 'aria-label': label, 'data-dim': key }, ...opts.map(([v, t]) => h('option', { value: v }, t))) as HTMLSelectElement;
    s.value = value;
    s.addEventListener('change', () => set(s.value));
    return row(label, s);
  };
  const size = h('input', { type: 'text', inputmode: 'decimal', value: String(app.engine!.get(n.uid, 'fontSize')?.value ?? 1), 'aria-label': 'Text height', 'data-dim': 'size' }) as HTMLInputElement;
  size.addEventListener('change', () => {
    const v = Number(size.value.replace(',', '.'));
    if (!(v > 0.1 && v <= 20)) return void app.say('Text height: from 0.1 to 20 mm');
    const rule = (name: string, value: number): Op => ({ op: 'setRule', uid: n.uid, name, decl: { name, value } });
    app.apply('Change dimension', [rule('fontSize', v), rule('strokeWidth', Math.round(v * 150) / 1000)]);
  });
  const what = (k: 'start' | 'end') => {
    const a = an[k];
    const x = a && app.node(a.uid);
    if (!x) return 'a fixed point';
    return x.type === 'pad' ? `pad ${a.ref ?? app.node(x.parent ?? '')?.name ?? ''}.${a.pad ?? x.name}` : app.engine!.get(x.uid, 'layer')?.value === 'Edge.Cuts' ? 'the board outline' : x.type === 'element' ? x.name : `a ${x.type}`;
  };
  const layers = app.layers.filter((l) => l.kind !== 'copper').map((l): [string, string] => [l.name, l.name]);
  return h('div', { class: 'part-form' },
    ...row('Measures', h('b', { 'data-dim': 'value' }, d?.text ?? '')),
    ...row('Follows', h('span', {}, `${what('start')} and ${what('end')}`)),
    ...pick('units', 'Unit', [['mm', 'mm'], ['in', 'inch'], ['mil', 'mil'], ['auto', 'as the project']], p.units, (v) => prop('units', v)),
    ...pick('precision', 'Digits', ['0', '1', '2', '3', '4', '5'].map((v) => [v, v]), String(Math.min(5, p.precision)), (v) => prop('precision', Number(v))),
    ...text('prefix', 'Before it'),
    ...text('suffix', 'After it', 'e.g.  ±0.1'),
    ...text('override', 'Text instead', 'the measured value'),
    ...pick('textMode', 'Text', [['above', 'above the line'], ['inline', 'in the line'], ...(p.textMode === 'manual' ? [['manual', 'where it was put'] as [string, string]] : [])], p.textMode, (v) => prop('textMode', v)),
    ...row('Text height (mm)', size),
    ...pick('layer', 'Layer', layers, d?.layer ?? '', (v) => (app.apply('Change dimension', [{ op: 'setRule', uid: n.uid, name: 'layer', decl: { name: 'layer', value: v } }]), app.setLayerVisible(v, true))),
  );
}

export function pictureForm(app: App, n: DocNode): HTMLElement {
  const s = pictureSize(n);
  const w = h('input', { type: 'text', inputmode: 'decimal', value: s ? String(+s.x.toFixed(3)) : '', 'aria-label': 'Width', 'data-dim': 'width' }) as HTMLInputElement;
  w.addEventListener('change', () => {
    const v = Number(w.value.replace(',', '.'));
    if (!s || !(v > 0)) return;
    app.apply('Resize picture', [{ op: 'setProp', uid: n.uid, key: 'scale', value: Math.round((Number(n.props.scale ?? 1) || 1) * (v / s.x) * 1e6) / 1e6 }]);
  });
  return h('div', { class: 'part-form' }, ...row('Width (mm)', w), ...row('Height (mm)', h('span', {}, s ? s.y.toFixed(3) : '')), h('span', {}), h('div', { class: 'unit-buttons' }, h('button', { title: 'Make filled silkscreen shapes of its dark parts', onclick: () => traceKept(app, n.uid) }, 'Turn into shapes…')));
}
