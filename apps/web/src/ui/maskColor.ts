/** The colour of the solder mask: a row of swatches (the 3D view and the Board panel). It belongs to the project. */
import { MASK_COLORS, maskColorOf, stackupOf, type MaskColor } from '@hassassin/core';
import type { App } from '../app.ts';
import { MASKS_3D } from '../theme/palette.ts';
import { h } from './dom.ts';

const nameOf = (c: MaskColor) => c[0]!.toUpperCase() + c.slice(1);

export function maskSwatches(app: App): HTMLElement {
  const doc = app.doc;
  // Without a choice a rigid board is green; the amber cover of a flex board is none of these.
  const now = doc ? (maskColorOf(doc) ?? (stackupOf(doc, app.copper).layers.some((l) => l.flex) ? undefined : 'green')) : 'green';
  return h(
    'div',
    { class: 'mask-swatches', role: 'group', 'aria-label': 'Solder mask colour' },
    ...MASK_COLORS.map((c) => {
      const b = h('button', {
        class: c === now ? 'on' : '',
        title: `${nameOf(c)} solder mask${c === 'white' ? ', black silkscreen' : ''}. Choose the same colour when you order: Gerber files do not hold it.`,
        'aria-label': nameOf(c),
        'aria-pressed': String(c === now),
        onclick: () => app.doc && app.apply('Solder mask colour', [{ op: 'setMeta', key: 'maskColor', value: c }]),
      });
      b.style.setProperty('--swatch', MASKS_3D[c].trace);
      return b;
    }),
  );
}
