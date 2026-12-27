/** The board on paper (docs/09, K9): choose layers, scale and paper, see the pages, save as PDF or SVG. */
import { boardPages, defaultPaperLayers, drawingsToPdf, drawingToSvg, type BoardPaperOptions, type SheetDrawing } from '@hassassin/core';
import { zip } from '@hassassin/fab';
import type { App } from '../app.ts';
import { clear, h } from './dom.ts';

const SETS: { label: string; title: string; pick: (names: string[]) => string[]; set?: Partial<{ combine: boolean; mono: boolean; drill: boolean }> }[] = [
  { label: 'Copper and silkscreen', title: 'A page for each copper and silkscreen layer', pick: defaultPaperLayers, set: { combine: false } },
  { label: 'Assembly, top', title: 'Pads, part outlines and names of the top on one page', pick: (n) => ['F.Mask', 'F.Fab', 'F.SilkS'].filter((l) => n.includes(l)), set: { combine: true } },
  { label: 'Assembly, bottom', title: 'Pads, part outlines and names of the bottom on one page, seen from below', pick: (n) => ['B.Mask', 'B.Fab', 'B.SilkS'].filter((l) => n.includes(l)), set: { combine: true } },
  { label: 'Drill map', title: 'Only the holes', pick: () => [], set: { drill: true } },
];

export function openBoardPrint(app: App): void {
  const { doc, engine } = app;
  if (!doc || !engine) return;
  const names = app.layers.map((l) => l.name);
  const start = new Set(defaultPaperLayers(names));
  const dlg = h('dialog', { class: 'annotate-dialog print-dialog', 'aria-label': 'Board on paper' });
  const boxes = names.map((l) => h('input', { type: 'checkbox', value: l, checked: start.has(l), onchange: () => render() }));
  const check = (checked: boolean) => h('input', { type: 'checkbox', checked, onchange: () => render() });
  const combine = check(false);
  const mono = check(false);
  const drill = check(true);
  const frame = check(true);
  const outline = check(true);
  const select = (opts: [string, string][]) => h('select', { onchange: () => render() }, ...opts.map(([v, t]) => h('option', { value: v }, t)));
  const scale = select([['fit', 'Fit to the page'], ['1', '1:1'], ['2', '2:1 (double)'], ['4', '4:1'], ['0.5', '1:2 (half)']]);
  scale.value = '1';
  const paper = select([['auto', 'Smallest that fits'], ...['A4', 'A3', 'A2', 'A1', 'A0'].map((k): [string, string] => [k, k])]);
  const mirror = select([['bottom', 'Bottom layers from below'], ['none', 'Everything from above'], ['all', 'Everything mirrored']]);
  const format = select([['pdf', 'PDF'], ['svg', 'SVG']]);
  const view = h('div', { class: 'print-view' });
  const caption = h('span', { class: 'dim' });
  const err = h('span', { class: 'err-text' });
  const prev = h('button', { type: 'button', title: 'Previous page', onclick: () => turn(-1) }, '‹');
  const next = h('button', { type: 'button', title: 'Next page', onclick: () => turn(1) }, '›');
  const save = h('button', { type: 'button', class: 'primary', onclick: () => write() }, 'Save');
  let pages: SheetDrawing[] = [];
  let at = 0;
  let url = '';

  const show = () => {
    clear(view);
    URL.revokeObjectURL(url);
    const d = pages[at];
    prev.disabled = at <= 0;
    next.disabled = at >= pages.length - 1;
    caption.textContent = d ? `Page ${at + 1} of ${pages.length}: ${d.name} · ${Object.entries({ A4: 297, A3: 420, A2: 594, A1: 841, A0: 1189 }).find(([, w]) => w === d.page.x)?.[0] ?? ''}` : '';
    if (!d) return;
    url = URL.createObjectURL(new Blob([drawingToSvg(d)], { type: 'image/svg+xml' }));
    view.append(h('img', { src: url, alt: `Page ${at + 1}: ${d.name}` }));
  };
  const turn = (n: number) => {
    at = Math.max(0, Math.min(pages.length - 1, at + n));
    show();
  };
  function render() {
    const opts: BoardPaperOptions = {
      layers: boxes.filter((b) => b.checked).map((b) => b.value),
      combine: combine.checked, mono: mono.checked, drillMap: drill.checked, frame: frame.checked, outline: outline.checked,
      scale: scale.value === 'fit' ? 'fit' : Number(scale.value), paper: paper.value, mirror: mirror.value as 'bottom' | 'all' | 'none',
      project: (app.fileName ?? '').replace(/\.(hpcb|kicad_pcb)$/i, ''),
    };
    try {
      pages = boardPages(doc!, engine!, names, opts);
      err.textContent = '';
    } catch (e) {
      pages = [];
      err.textContent = (e as Error).message;
    }
    at = Math.min(at, Math.max(0, pages.length - 1));
    save.disabled = !pages.length;
    show();
  }
  const write = () => {
    const base = (String(doc.meta.projectName ?? '') || (app.fileName ?? 'board').replace(/\.(hpcb|kicad_pcb)$/i, '')).replace(/[^\w.-]+/g, '_') || 'board';
    const file = (d: SheetDrawing, i: number) => `${base}-${i + 1}-${d.name.replace(/[^\w.-]+/g, '_')}.svg`;
    const [blob, name] =
      format.value === 'pdf'
        ? [new Blob([drawingsToPdf(pages, { title: base }) as BlobPart], { type: 'application/pdf' }), `${base}-board.pdf`]
        : pages.length === 1
          ? [new Blob([drawingToSvg(pages[0]!)], { type: 'image/svg+xml' }), file(pages[0]!, 0)]
          : [new Blob([zip(pages.map((d, i) => ({ name: file(d, i), data: drawingToSvg(d) }))) as BlobPart], { type: 'application/zip' }), `${base}-board-svg.zip`];
    const a = h('a', { href: URL.createObjectURL(blob), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    dlg.close();
    app.say(`Saved ${name} (${pages.length} page${pages.length === 1 ? '' : 's'})${scale.value === 'fit' ? '' : '; print it at 100 %, not "fit to page"'}`);
  };
  const pickSet = (s: (typeof SETS)[number]) => {
    const want = new Set(s.pick(names));
    for (const b of boxes) b.checked = want.has(b.value);
    combine.checked = s.set?.combine ?? combine.checked;
    drill.checked = s.set?.drill ?? false;
    at = 0;
    render();
  };
  const field = (label: string, el: HTMLElement) => h('label', { class: 'print-field' }, label, el);
  const tick = (el: HTMLElement, label: string, title = '') => h('label', { title }, el, label);
  dlg.append(
    h('h3', {}, 'Board on paper'),
    h(
      'div',
      { class: 'print-body' },
      h(
        'div',
        { class: 'print-side' },
        h('fieldset', {}, h('legend', {}, 'Start from'), h('div', { class: 'print-sets' }, ...SETS.map((s) => h('button', { type: 'button', title: s.title, onclick: () => pickSet(s) }, s.label)))),
        h('fieldset', {}, h('legend', {}, 'Layers'), h('div', { class: 'print-layers' }, ...boxes.map((b) => tick(b, b.value)))),
        h('fieldset', {}, h('legend', {}, 'Pages'), tick(combine, 'All layers on one page'), tick(drill, 'Drill map and drill list'), tick(frame, 'Border and title block', 'The fields come from the frame of the schematic'), tick(outline, 'Board outline on every page'), tick(mono, 'Black on white')),
        h('fieldset', {}, h('legend', {}, 'Size'), field('Scale', scale), field('Paper', paper), field('Seen', mirror)),
      ),
      h('div', { class: 'print-main' }, view, h('div', { class: 'print-nav' }, prev, caption, next)),
    ),
    h('div', { class: 'row' }, err, field('Format', format), h('button', { type: 'button', onclick: () => dlg.close() }, 'Cancel'), save),
  );
  dlg.addEventListener('keydown', (e) => e.stopPropagation());
  dlg.addEventListener('close', () => (URL.revokeObjectURL(url), dlg.remove()));
  document.body.append(dlg);
  render();
  dlg.showModal();
}
