import {
  canComment,
  formatRuleValue,
  parseRuleValue,
  parseSelector,
  RULE_DEFS,
  type Computed,
  type DocNode,
  type RuleDecl,
  type Ruleset,
} from '@hassassin/core';
import type { App } from '../app.ts';
import { footprintFromElement, fpKey, genericFootprint, PART_MARKS, partDefOf, partMarks, placeUnitOps, renameRefOps, setPartMarkOps, setPartPropsOps, switchUnitOps, unitLetter, unitsOf, type FootprintSpec, type Op } from '@hassassin/core';
import { library } from '../library.ts';
import { clear, h } from './dom.ts';
import { openLibraryUpdate } from './libraryUpdate.ts';
import { groupForm } from './arrayForm.ts';
import { dimensionForm, pictureForm } from './dimensionForm.ts';
import { partModelForm } from './partModel.ts';
import { whyHere } from './reasonsPanel.ts';
import { kindForm } from './placementPanel.ts';
import { openSymbolEditor } from './symbolEditor.ts';
import { openFootprintEditor } from './footprintEditor.ts';
import { openFootprintGenerator } from './footprintGen.ts';

const ORDER = [...RULE_DEFS.keys()];
const label = (name: string) => RULE_DEFS.get(name)?.label ?? name;
const TYPE_NAME: Partial<Record<DocNode['type'], string>> = {
  element: 'Component', pad: 'Pad', trace: 'Trace', via: 'Via', net: 'Net', fill: 'Copper pour', zone: 'Keep-out zone',
  layout: 'Board', container: 'Folder', text: 'Text', line: 'Line', arc: 'Arc', circle: 'Circle', polygon: 'Polygon', rectangle: 'Rectangle', dimension: 'Dimension', image: 'Picture', group: 'Group', root: 'Project',
};

/** "Add a rule" row shared by rulesets and objects. */
function ruleAdder(onAdd: (decl: RuleDecl) => void): HTMLElement {
  const pick = h('select', {});
  for (const d of RULE_DEFS.values()) if (d.kind !== 'points') pick.append(h('option', { value: d.name }, d.label));
  pick.value = 'traceWidth';
  const val = h('input', { placeholder: 'e.g. 0.4mm', spellcheck: 'false' });
  const imp = h('input', { type: 'checkbox', title: '!important', style: 'width:auto' });
  const err = h('div', { class: 'err-text' });
  const help = h('div', { class: 'dim', style: 'font-size:11.5px' }, RULE_DEFS.get(pick.value)?.help ?? '');
  pick.addEventListener('change', () => (help.textContent = RULE_DEFS.get(pick.value)?.help ?? ''));
  const add = () => {
    try {
      const value = parseRuleValue(pick.value, val.value);
      onAdd({ name: pick.value, value, ...(imp.checked ? { important: true } : {}) });
    } catch (e) {
      err.textContent = (e as Error).message;
    }
  };
  val.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  return h(
    'div',
    { style: 'display:flex;flex-direction:column;gap:4px' },
    h('div', { class: 'editable add-rule' }, pick, val, h('button', { onclick: add }, 'Set')),
    h('label', { class: 'dim', style: 'display:flex;gap:6px;align-items:center;font-size:12px' }, imp, 'Mark as !important'),
    help,
    err,
  );
}

/**
 * The inspector shows the selected object or ruleset. With nothing selected it hides
 * (onShown(false)) and the board summary and shortcuts go to helpRoot instead.
 */
export function mountInspector(app: App, root: HTMLElement, helpRoot: HTMLElement, onShown: (shown: boolean) => void): void {
  let mode: 'computed' | 'specified' = 'computed';

  const unit = () => {
    const u = app.engine?.get(app.doc?.rootId ?? '', 'displayUnit')?.value;
    return typeof u === 'string' ? u : 'mm';
  };

  const sourceLine = (c: Computed) => {
    const s = c.source;
    const tags: (HTMLElement | string)[] = [];
    if (s.important) tags.push(h('span', { class: 'tag important' }, '!important'));
    if (s.kind === 'object') tags.push(h('span', { class: 'tag object' }, 'this object'));
    if (s.kind === 'ruleset' || s.kind === 'default') {
      tags.push(h('span', { class: `tag ${s.kind}` }, s.kind === 'default' ? 'default' : 'ruleset'));
      tags.push(h('a', { onclick: () => s.rulesetId && app.inspectRuleset(s.rulesetId) }, s.rulesetName ?? ''), ` · ${s.selector ?? ''}`);
    }
    if (s.kind === 'inherited') {
      const from = s.fromUid ? app.node(s.fromUid) : undefined;
      tags.push(h('span', { class: 'tag inherited' }, 'inherited'), 'from ', h('a', { onclick: () => s.fromUid && app.select([s.fromUid]) }, from?.name || from?.type || '?'));
      if (s.rulesetName) tags.push(` (${s.rulesetName} default)`);
    }
    return h('div', { class: 'src' }, ...tags);
  };

  /** What the manufacturer's files leave out (K1): one box per mark, for the whole part. */
  const marksEl = (ref: string) => {
    const box = h('div', { class: 'part-marks' });
    const now = partMarks(app.doc!, ref);
    for (const m of PART_MARKS) {
      const input = h('input', { type: 'checkbox' }) as HTMLInputElement;
      input.checked = now[m.key];
      input.addEventListener('change', () => {
        const ops = setPartMarkOps(app.doc!, ref, m.prop, input.checked);
        if (!ops.length || !app.apply(`${m.label}: ${ref} ${input.checked ? 'on' : 'off'}`, ops)) render();
      });
      box.append(h('label', { title: m.help }, input, ` ${m.label}`));
    }
    return box;
  };

  /** Editable part properties of a schematic symbol (all units and the board component follow). */
  const partForm = (n: DocNode) => {
    const ref = String(n.props.ref ?? n.name);
    const form = h('div', { class: 'part-form' });
    const commit = (label: string, make: () => Op[]) => {
      try {
        const ops = make();
        if (ops.length) app.apply(label, ops);
        render();
      } catch (e) {
        app.say((e as Error).message);
        render();
      }
    };
    const field = (title: string, key: string, onSave: (v: string) => void) => {
      const input = h('input', { type: 'text', value: String(n.props[key] ?? ''), 'aria-label': title }) as HTMLInputElement;
      const save = () => {
        const v = input.value.trim();
        if (v !== String(n.props[key] ?? '')) onSave(v);
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') input.blur();
        else if (e.key === 'Escape') ((input.value = String(n.props[key] ?? '')), input.blur());
      });
      input.addEventListener('change', save);
      form.append(h('label', { class: 'k' }, title), input);
    };
    const doc = app.doc!;
    field('Reference', 'ref', (v) => commit(`Rename ${ref} to ${v}`, () => renameRefOps(doc, ref, v)));
    for (const [title, key] of [['Value', 'Value'], ['MPN', 'MPN'], ['Manufacturer', 'Manufacturer'], ['Datasheet', 'Datasheet'], ['Mechanical pads', 'MechanicalPads']] as const)
      field(title, key, (v) => commit(`${title} of ${ref}`, () => setPartPropsOps(doc, ref, { [key]: v || null })));
    // The footprint lives on the symbols; Update PCB swaps it on the board.
    field('Footprint', 'Footprint', (v) =>
      commit(`Footprint of ${ref}`, () => [...doc.nodes.values()].filter((x) => x.type === 'symbol' && String(x.props.ref ?? x.name) === ref).map((x): Op => ({ op: 'setProp', uid: x.uid, key: 'Footprint', value: v || null }))),
    );
    // The datasheet the project keeps (datasheets plugin, A3): opened from the server, also offline.
    const sha = String(n.props.DatasheetSha256 ?? '');
    if (/^[0-9a-f]{64}$/i.test(sha) && app.projectAuth())
      form.append(
        h('label', { class: 'k' }, 'Stored datasheet'),
        h('a', { href: `/api/agent/${app.projectAuth()!.id}/datasheets/${sha.toLowerCase()}?token=${encodeURIComponent(app.projectAuth()!.token)}`, target: '_blank', rel: 'noopener', title: `SHA-256 ${sha}` }, `Open the stored copy ↗`),
      );
    form.append(h('span', { class: 'k' }, 'Production'), marksEl(ref));
    // Multi-unit parts: which unit this symbol is, and the units not placed yet (S12).
    const st = unitsOf(doc, n);
    if (st) {
      const current = Number(n.props.unit ?? 1) || 1;
      const sel = h('select', { 'aria-label': 'Unit' }) as HTMLSelectElement;
      for (const u of st.units) {
        const o = h('option', { value: String(u.unit) }, `${u.label}${u.placed && u.unit !== current ? ' · placed' : ''}`) as HTMLOptionElement;
        o.disabled = u.placed && u.unit !== current;
        o.selected = u.unit === current;
        sel.append(o);
      }
      sel.addEventListener('change', () => commit(`Switch ${ref} to unit ${unitLetter(Number(sel.value))}`, () => switchUnitOps(doc, app.engine!, n.uid, Number(sel.value))));
      form.append(h('label', { class: 'k' }, 'Unit'), sel);
      const missing = st.units.filter((u) => !u.placed);
      if (missing.length) {
        const row = h('div', { class: 'unit-buttons' });
        for (const u of missing)
          row.append(
            h('button', {
              title: `Place unit ${u.label} of ${ref} next to the placed units`,
              onclick: () => {
                try {
                  const r = placeUnitOps(doc, app.engine!, ref, u.unit);
                  if (app.apply(`Place unit ${unitLetter(u.unit)} of ${ref}`, r.ops)) app.select([r.uid]);
                } catch (e) {
                  app.say((e as Error).message);
                }
              },
            }, `Place ${u.label}`),
          );
        form.append(h('label', { class: 'k' }, 'Not placed'), row);
      }
    }
    // Footprint generator (S19): make one for this part, or edit the generated one it uses.
    const fpName = String(n.props.Footprint ?? '');
    const genFp = fpName ? (doc.meta[`fp:${fpName}`] as FootprintSpec | undefined) : undefined;
    form.append(
      h('label', { class: 'k' }, 'Land pattern'),
      h('div', { class: 'unit-buttons' },
        h('button', { title: 'Generate a footprint from datasheet dimensions and use it for this part', onclick: () => openFootprintGenerator(app, { ref }) }, 'New footprint…'),
        genFp?.generator ? h('button', { title: `Change the dimensions ${fpName} was generated from`, onclick: () => openFootprintGenerator(app, { fp: genFp, ref }) }, 'Change dimensions…') : null,
        h('button', { title: fpName ? `Draw on ${fpName}: pads, slots, lines, texts` : 'Draw a footprint by hand for this part', onclick: () => void editFootprint(fpName, ref) }, fpName ? 'Edit footprint…' : 'Draw footprint…'),
      ),
    );
    const def = partDefOf(doc, n);
    if (def) form.append(h('label', { class: 'k' }, 'Symbol'), h('button', { title: 'Change pins, sides and units; every placed copy follows', onclick: () => openSymbolEditor(app, { def }) }, 'Edit symbol…'));
    return h('div', {}, h('strong', {}, 'Part'), form, h('div', { class: 'dim', style: 'font-size:11.5px;margin:-4px 0 8px' }, 'Changes apply to every unit and to the board component; a new footprint reaches the board on Update PCB.'));
  };

  /** The drawing editor on a part's footprint: the project's, a generic or library one, or as it lies on the board. */
  const editFootprint = async (name: string, ref: string, uid = '') => {
    const doc = app.doc;
    if (!doc || !app.engine) return;
    const el = uid || [...doc.nodes.values()].find((x) => x.type === 'element' && x.name === ref && !x.props.placeholder)?.uid || '';
    const own = name ? ((doc.meta[fpKey(name)] as FootprintSpec | undefined) ?? genericFootprint(name)) : null;
    const fp = own ?? (el ? footprintFromElement(doc, app.engine, el, app.copper) : null) ?? (name ? await library.getFootprint(doc, name) : null);
    if (app.doc !== doc) return;
    if (name && !fp) return app.say(`Footprint “${name}” was not found, so there is nothing to edit.`);
    openFootprintEditor(app, { fp: fp && name ? { ...fp, name } : fp, ref });
  };

  const renderNode = (n: DocNode) => {
    const engine = app.engine!;
    const box = h('div', { class: 'insp' });
    box.append(h('div', {}, h('div', { class: 'kind' }, TYPE_NAME[n.type] ?? n.type), h('h2', {}, n.name || TYPE_NAME[n.type] || n.type)));
    if (app.collab && app.collab.role !== 'view' && canComment(n)) {
      const all = app.selection.has(n.uid) ? [...app.selection].filter((u) => canComment(app.node(u))) : [n.uid];
      const uids = all.length > 1 && n.type !== 'symbol' ? [n.uid, ...all.filter((u) => u !== n.uid)] : [n.uid];
      box.append(h('button', { type: 'button', class: 'comment-on', onclick: (e: MouseEvent) => app.commentOn?.(uids, { x: e.clientX - 340, y: e.clientY }) }, uids.length > 1 ? `Comment on these ${uids.length}…` : 'Comment…'));
    }

    const isPart = n.type === 'symbol' && !n.props.power;
    if (isPart) box.append(partForm(n));
    const EDITED = new Set(['ref', 'Value', 'MPN', 'Manufacturer', 'Footprint', 'Datasheet', 'MechanicalPads', 'PartKind']);
    // The marks of K1 have their own boxes, on the symbol and on the board component.
    if (n.type === 'element') box.append(h('div', { class: 'part-form' }, h('span', { class: 'k' }, 'Footprint'), h('div', { class: 'unit-buttons' }, h('button', { title: 'Draw on the footprint: pads, slots, lines, texts', onclick: () => void editFootprint(String(n.props.Footprint ?? ''), n.name, n.uid) }, 'Edit footprint…'), h('button', { title: 'What differs from the library part, and taking it over', onclick: () => void openLibraryUpdate(app, [n.name]) }, 'Compare…'))));
    if (n.type === 'element') box.append(h('div', { class: 'part-form' }, h('span', { class: 'k' }, 'Production'), marksEl(n.name)), partModelForm(app, n));
    if (isPart || n.type === 'element') box.append(kindForm(app, n) ?? '');
    if (n.type === 'element') box.append(whyHere(app, n, () => render()));
    const MARKS = new Set<string>(isPart || n.type === 'element' ? PART_MARKS.map((m) => m.prop) : []);
    if (n.type === 'dimension') box.append(dimensionForm(app, n));
    if (n.type === 'group') box.append(groupForm(app, n));
    if (n.type === 'image') box.append(pictureForm(app, n));
    const props = Object.entries(n.type === 'dimension' ? {} : n.props).filter(([k, v]) => v !== '' && !MARKS.has(k) && k !== 'group' && !(isPart && EDITED.has(k)));
    const kv = h('div', { class: 'kv' });
    if (n.type === 'net' && app.doc) {
      let pads = 0;
      for (const x of app.doc.nodes.values()) if (x.type === 'pad' && x.props.net === n.name) pads++;
      const count = (t: string) => n.children.filter((c) => app.node(c)?.type === t).length;
      const st = app.ratsnest.nets.find((x) => x.net === n.name);
      props.push(['Pads', pads], ['Traces', count('trace')], ['Vias', count('via')], ['Pours', count('fill')], ['Status', st && st.islands > 1 ? `${st.islands - 1} connection(s) missing` : 'fully connected']);
    }
    if (n.type !== 'net') {
      const net = app.netOf(n.uid);
      if (net && n.type !== 'pad') props.unshift(['Net', net]);
    }
    for (const [k, v] of props) kv.append(h('div', { class: 'k', title: k }, k), h('div', { class: 'v' }, String(v)));
    kv.append(h('div', { class: 'k' }, 'UID'), h('div', { class: 'v dim', style: 'font-size:11px' }, n.uid));
    box.append(kv);
    // Board items (P5): flip a part to the other side; lock or unlock.
    if (['element', 'trace', 'via', 'fill', 'dimension', 'image'].includes(n.type) || (n.type === 'zone' && app.node(n.parent ?? '')?.type !== 'element')) {
      const side = String(engine.get(n.uid, 'side')?.value ?? 'top');
      box.append(
        h(
          'div',
          { style: 'display:flex;gap:6px;flex-wrap:wrap' },
          n.type === 'element' ? h('button', { title: 'Flip the part to the other side of the board (F)', onclick: () => (app.select([n.uid]), app.flipSelection()) }, side === 'bottom' ? 'Flip to top' : 'Flip to bottom') : null,
          h('button', { title: 'Locked items are not moved by dragging, rotating, the autoplacer or a shove (K)', onclick: () => (app.select([n.uid]), app.toggleLock()) }, n.props.locked ? 'Unlock' : 'Lock'),
        ),
      );
    }

    const seg = h(
      'div',
      { class: 'seg' },
      h('button', { class: mode === 'computed' ? 'on' : '', onclick: () => ((mode = 'computed'), render()) }, 'Computed'),
      h('button', { class: mode === 'specified' ? 'on' : '', onclick: () => ((mode = 'specified'), render()) }, 'Specified'),
    );
    box.append(h('div', { style: 'display:flex;justify-content:space-between;align-items:center' }, h('strong', {}, 'Layout rules'), seg));

    const list = h('div', { class: 'rules' });
    const u = unit();
    if (mode === 'computed') {
      const computed = engine.of(n.uid);
      const names = [...computed.keys()].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
      for (const name of names) {
        const c = computed.get(name)!;
        list.append(h('div', { class: 'rule' }, h('span', { class: 'label' }, label(name)), h('span', { class: 'val' }, formatRuleValue(name, c.value, u)), sourceLine(c)));
      }
      if (!names.length) list.append(h('div', { class: 'dim' }, 'No rules apply.'));
      box.append(list);
    } else {
      for (const r of n.rules) {
        list.append(
          h(
            'div',
            { class: 'rule' },
            h('span', { class: 'label' }, label(r.name), r.important ? ' !important' : ''),
            h(
              'span',
              { class: 'val' },
              formatRuleValue(r.name, r.value, u),
              h('button', { style: 'margin-left:6px;padding:0 6px', title: 'Remove from this object', onclick: () => app.apply(`Remove ${label(r.name)}`, [{ op: 'setRule', uid: n.uid, name: r.name, decl: null }]) }, '×'),
            ),
          ),
        );
      }
      if (!n.rules.length) list.append(h('div', { class: 'dim' }, 'Nothing set directly on this object.'));
      box.append(list, h('div', { class: 'dim', style: 'font-size:11.5px' }, 'Set a rule on this object only (beats rulesets unless they are !important):'));
      box.append(ruleAdder((decl) => app.apply(`Set ${label(decl.name)}`, [{ op: 'setRule', uid: n.uid, name: decl.name, decl }])));
    }
    return box;
  };

  const renderRuleset = (rs: Ruleset) => {
    const engine = app.engine!;
    const editable = rs.origin === 'project';
    const edit = (lbl: string, fn: (r: Ruleset) => void) =>
      app.updateRulesets(lbl, (list) => {
        const r = list.find((x) => x.id === rs.id);
        if (r) fn(r);
      });
    const m = engine.rulesetMatches().find((x) => x.ruleset.id === rs.id);
    const box = h('div', { class: 'insp' });
    box.append(h('div', {}, h('div', { class: 'kind' }, editable ? 'Ruleset' : 'Default ruleset'), h('h2', {}, rs.name)));
    if (rs.description) box.append(h('div', { class: 'dim' }, rs.description));

    const kv = h('div', { class: 'kv editable' });
    if (editable) {
      const name = h('input', { value: rs.name, spellcheck: 'false' });
      name.addEventListener('change', () => edit('Rename ruleset', (r) => (r.name = name.value.trim() || r.name)));
      kv.append(h('div', { class: 'k' }, 'Name'), name);
    }
    const sel = h('input', { value: rs.selector, spellcheck: 'false', disabled: !editable });
    const selErr = h('div', { class: 'err-text' }, m?.error ?? '');
    sel.addEventListener('input', () => {
      try {
        parseSelector(sel.value);
        sel.classList.remove('bad');
        selErr.textContent = '';
        app.runQuery(sel.value, false);
      } catch (e) {
        sel.classList.add('bad');
        selErr.textContent = (e as Error).message;
      }
    });
    sel.addEventListener('change', () => {
      edit('Change selector', (r) => (r.selector = sel.value.trim()));
      app.inspectRuleset(rs.id);
    });
    kv.append(h('div', { class: 'k' }, 'Selector'), h('div', {}, sel, selErr));
    kv.append(h('div', { class: 'k' }, 'Matches'), h('div', {}, m?.error ? 'selector error' : `${m?.count ?? 0} objects (highlighted)`));
    if (editable) {
      const en = h('input', { type: 'checkbox', style: 'width:auto' });
      en.checked = rs.enabled;
      en.addEventListener('change', () => edit(en.checked ? 'Enable ruleset' : 'Disable ruleset', (r) => (r.enabled = en.checked)));
      kv.append(h('div', { class: 'k' }, 'Enabled'), h('div', {}, en));
    }
    box.append(kv);

    box.append(h('strong', {}, 'Rules'));
    const list = h('div', { class: 'rules' });
    const u = unit();
    rs.rules.forEach((r, i) => {
      list.append(
        h(
          'div',
          { class: 'rule' },
          h('span', { class: 'label' }, label(r.name), r.important ? ' !important' : ''),
          h(
            'span',
            { class: 'val' },
            formatRuleValue(r.name, r.value, u),
            editable ? h('button', { style: 'margin-left:6px;padding:0 6px', title: 'Remove', onclick: () => edit('Remove rule', (x) => x.rules.splice(i, 1)) }, '×') : null,
          ),
        ),
      );
    });
    if (!rs.rules.length) list.append(h('div', { class: 'dim' }, 'No rules yet.'));
    box.append(list);

    if (editable) {
      box.append(
        ruleAdder((decl) =>
          edit(`Set ${label(decl.name)}`, (r) => {
            const i = r.rules.findIndex((x) => x.name === decl.name);
            if (i >= 0) r.rules[i] = decl;
            else r.rules.push(decl);
          }),
        ),
        h(
          'button',
          {
            style: 'align-self:flex-start;color:var(--danger)',
            onclick: () => {
              app.inspected = { kind: 'none' };
              app.runQuery('', false);
              app.updateRulesets('Delete ruleset', (list) => {
                const i = list.findIndex((x) => x.id === rs.id);
                if (i >= 0) list.splice(i, 1);
              });
            },
          },
          'Delete ruleset',
        ),
      );
    }
    return box;
  };

  const renderNone = () => {
    const box = h('div', { class: 'insp' });
    if (!app.doc) {
      box.append(h('div', { class: 'empty' }, 'Open a board, then click anything to inspect it.'));
      return box;
    }
    box.append(h('div', {}, h('div', { class: 'kind' }, 'Board'), h('h2', {}, app.fileName)));
    const kv = h('div', { class: 'kv' });
    const count = (t: string) => {
      let c = 0;
      for (const n of app.doc!.nodes.values()) if (n.type === t) c++;
      return c;
    };
    for (const [k, v] of [
      ['Components', count('element')], ['Pads', count('pad')], ['Nets', count('net')], ['Traces', count('trace')],
      ['Vias', count('via')], ['Pours', count('fill')], ['Copper layers', app.copper.length], ['Unrouted nets', app.ratsnest.unroutedNets],
      ['Missing connections', app.ratsnest.lines.length],
    ] as const) kv.append(h('div', { class: 'k' }, k), h('div', { class: 'v' }, String(v)));
    box.append(kv);
    box.append(
      app.space === 'schematic'
        ? h(
            'div',
            { class: 'dim', style: 'font-size:12px;line-height:1.6' },
            h('b', {}, 'Select'), ' click · Shift+click add · drag on empty sheet for a box (left→right: inside, right→left: touching)', h('br', {}),
            h('b', {}, 'Edit'), ' drag to move (a lone wire segment: neighbours stretch) · R rotate · X / Y mirror · Del delete · W wire (may end on a wire) · L label · A part', h('br', {}),
            h('b', {}, 'Copy'), ' Cmd/Ctrl+C copy · Cmd/Ctrl+V paste · Cmd/Ctrl+D duplicate (click to drop, Esc cancels)', h('br', {}),
            h('b', {}, 'Sheet'), ' T note at cursor · G titled box around the selection · Frame… title block · double-click a note or box title to edit', h('br', {}),
            h('b', {}, 'View'), ' middle drag or Space+drag to pan · two-finger scroll pans · wheel or pinch zooms · Home fit', h('br', {}),
            h('b', {}, 'History'), ' Cmd/Ctrl+Z undo · Shift+Cmd/Ctrl+Z redo · Cmd/Ctrl+S save',
          )
        : h(
            'div',
            { class: 'dim', style: 'font-size:12px;line-height:1.6' },
            h('b', {}, 'Select'), ' click · Cmd/Ctrl+click for a pad · drag on empty board for a box (left to right: inside; right to left: touching; Shift adds; Pick ▾ sets what it picks) · drag to move (a single trace: drag the segment sideways) · R rotate · Del delete', h('br', {}),
            h('b', {}, 'Route'), ' X · click a pad to start · right button: corners (45°, 90°, rounded, free) · M mode (walkaround / shove / free) · W / Shift+W width · V via · Shift+V via size · / corner · Esc stop · L switch layer', h('br', {}),
            h('b', {}, 'View'), ' middle drag or Space+drag to pan · two-finger scroll pans · wheel or pinch zooms · F flips the selected parts (or the view) · K lock · Q measure (two selected objects show their clearance) · Home fit', h('br', {}),
            h('b', {}, 'Edit'), ' Cmd/Ctrl+C copy · V paste (follows the mouse, click to place) · D duplicate · Cmd/Ctrl+Z undo · Shift+Cmd/Ctrl+Z redo · Cmd/Ctrl+S save', h('br', {}),
            h('b', {}, 'All shortcuts'), ' press ? (or Cmd/Ctrl+F1)',
          ),
    );
    return box;
  };

  const renderHelp = () => {
    clear(helpRoot);
    helpRoot.append(renderNone());
  };
  (helpRoot as HTMLElement & { refresh?: () => void }).refresh = renderHelp;

  let shown: boolean | null = null;
  const render = () => {
    clear(root);
    const i = app.inspected;
    let box: HTMLElement | null = null;
    if (i.kind === 'node') {
      const n = app.node(i.uid);
      if (n) box = renderNode(n);
    } else if (i.kind === 'ruleset') {
      const rs = app.doc && [...app.doc.rulesets, ...app.doc.defaults].find((r) => r.id === i.id);
      if (rs) box = renderRuleset(rs);
    }
    if (box) root.append(box);
    if (shown !== !!box) onShown((shown = !!box));
    renderHelp();
  };
  app.on('doc', render);
  app.on('inspect', render);
  app.on('space', render);
  render();
}
