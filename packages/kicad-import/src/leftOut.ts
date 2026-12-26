/**
 * Counts what a KiCad file holds that the importers do not read (K3). Kinds that are read, and kinds that
 * carry nothing a user drew, are named here; anything else is reported, also kinds this code does not know.
 */
import type { Doc, ImportReport, LeftOutItem } from '@hassassin/core';
import { child, children, flag, head, isList, num, str, type SList } from './sexpr.ts';

const set = (s: string) => new Set(s.split(/\s+/));

const DRAWN = 'line rect circle arc poly text'.split(' ');
const READ = {
  board: set(`version host generator generator_version general paper page title_block layers setup net footprint module
    segment arc via zone embedded_fonts ${DRAWN.map((k) => `gr_${k}`).join(' ')}`),
  part: set(`version generator generator_version at attr descr tags layer uuid tstamp tedit path property sheetname sheetfile units
    embedded_fonts pad duplicate_pad_numbers_are_jumpers placed autoplace_cost90 autoplace_cost180 private_layers locked
    net_tie_pad_groups zone solder_mask_margin solder_paste_margin solder_paste_ratio solder_paste_margin_ratio clearance zone_connect
    thermal_width thermal_gap ${DRAWN.map((k) => `fp_${k}`).join(' ')}`),
  sheet: set(`version host generator generator_version uuid paper page title_block lib_symbols symbol_instances sheet_instances embedded_fonts
    symbol wire bus bus_entry label global_label hierarchical_label junction no_connect text sheet`),
};

/** Names for kinds that are not read. */
const NAME: Record<string, string> = {
  gr_curve: 'Bézier curve', fp_curve: 'Bézier curve', gr_text_box: 'text box', fp_text_box: 'text box', text_box: 'text box',
  generated: 'length-tuning pattern', model: '3D model link', embedded_files: 'embedded file', net_class: 'net class', property: 'text variable',
  dimension: 'dimension', image: 'image', group: 'group', target: 'target', table: 'table', point: 'point', barcode: 'barcode',
  polyline: 'drawn shape', rectangle: 'drawn shape', circle: 'drawn shape', arc: 'drawn shape', bezier: 'drawn shape',
  netclass_flag: 'net class flag', directive_label: 'net class flag', rule_area: 'rule area', bus_alias: 'bus alias',
};

const MADE_LAYER = /\.(Cu|SilkS|Mask|Paste)$|^Edge\.Cuts$/;
const layersIn = (e: SList): string[] => [child(e, 'layer')?.[1], ...(child(e, 'layers') ?? []).slice(1)].map((x) => str(x) ?? '');
const isMade = (e: SList) => layersIn(e).some((l) => MADE_LAYER.test(l));
const mm = (v: number) => `${+v.toFixed(4)} mm`;

/** `(tenting front back)`, `(tenting (front yes) (back no))` or `(tenting none)`. */
function sides(l: SList): 'both' | 'front only' | 'back only' | 'none' {
  const f = flag(l, 'front');
  const b = flag(l, 'back');
  return f && b ? 'both' : f ? 'front only' : b ? 'back only' : 'none';
}

export class LeftOut {
  private items = new Map<string, LeftOutItem>();
  private values: ImportReport['values'] = [];
  private where: 'board' | 'schematic';

  constructor(where: 'board' | 'schematic') {
    this.where = where;
  }

  item(what: string, opts: { made?: boolean; minor?: boolean } = {}): void {
    const i = this.items.get(what) ?? { what, count: 0, in: this.where };
    i.count++;
    if (opts.made) i.made = true;
    if (opts.minor) i.minor = true;
    this.items.set(what, i);
  }

  value(name: string, value: string, on: string, minor = false): void {
    const same = this.values.find((v) => v.name === name && v.value === value && v.on === on);
    if (same) same.count++;
    else this.values.push({ name, value, on, count: 1, ...(minor ? { minor } : {}) });
  }

  /** Children of a list that are of no kind the importer reads. */
  unread(l: SList, of: keyof typeof READ): void {
    for (const e of l) {
      const h = isList(e) ? head(e) : undefined;
      if (!h || READ[of].has(h)) continue;
      const name = NAME[h] ?? `“${h}” item`;
      // The traces of a tuning pattern are read; only its settings are not.
      this.item(name, { made: h !== 'generated' && isMade(e as SList), minor: h === 'model' });
    }
  }

  /** Add to the project's report (a board and its schematic share one). */
  save(doc: Doc): void {
    if (!this.items.size && !this.values.length) return;
    const old = doc.meta.importReport as ImportReport | undefined;
    doc.meta.importReport = { items: [...(old?.items ?? []), ...this.items.values()], values: [...(old?.values ?? []), ...this.values] };
  }

  titleBlock(root: SList, read: string[] = []): void {
    const t = child(root, 'title_block');
    if (t?.some((e) => isList(e) && !read.includes(head(e) ?? '') && e.slice(1).some((x) => typeof x === 'object' && !isList(x) && !!str(x)?.trim()))) this.item('title block');
  }

  /** Margins and pour settings that parts and pads can carry. Zero is what is made here. */
  private margins(e: SList, on: string): void {
    const n = (k: string) => num(child(e, k)?.[1]);
    const mask = n('solder_mask_margin');
    if (mask) this.value('solder mask margin', mm(mask), on);
    const paste = n('solder_paste_margin');
    if (paste) this.value('solder paste margin', mm(paste), on);
    const ratio = n('solder_paste_margin_ratio') ?? n('solder_paste_ratio');
    if (ratio) this.value('solder paste margin ratio', String(ratio), on);
    for (const [k, name] of [['clearance', 'clearance'], ['thermal_width', 'thermal spoke width'], ['thermal_bridge_width', 'thermal spoke width'], ['thermal_gap', 'thermal gap']] as const) {
      const v = n(k);
      if (v) this.value(name, mm(v), on, true);
    }
    const zc = n('zone_connect');
    if (zc !== undefined) this.value('pour connection', ['none', 'thermal spokes', 'solid', 'spokes on through-hole pads only'][zc] ?? String(zc), on, true);
  }

  setup(root: SList): void {
    const s = child(root, 'setup');
    if (!s) return;
    const n = (k: string) => num(child(s, k)?.[1]);
    if (child(s, 'stackup')) this.item('stackup');
    const len = (k: string, name: string) => n(k) && this.value(name, mm(n(k)!), 'board');
    len('pad_to_mask_clearance', 'solder mask margin');
    len('solder_mask_min_width', 'solder mask minimum width');
    len('pad_to_paste_clearance', 'solder paste margin');
    if (n('pad_to_paste_clearance_ratio')) this.value('solder paste margin ratio', String(n('pad_to_paste_clearance_ratio')), 'board');
    this.viaFinish(s, 'board');
  }

  /** Vias are always tented here, and never filled, plugged or capped. */
  private viaFinish(e: SList, on: string): void {
    const tent = child(e, 'tenting');
    if (tent && sides(tent) !== 'both') this.value('via tenting', sides(tent), on);
    for (const k of ['covering', 'plugging'] as const) {
      const c = child(e, k);
      if (c && sides(c) !== 'none') this.value(`via ${k}`, sides(c), on);
    }
    for (const k of ['capping', 'filling'] as const) if (str(child(e, k)?.[1]) === 'yes') this.value(`via ${k}`, 'yes', on);
  }

  part(fp: SList): void {
    this.unread(fp, 'part');
    if (flag(fp, 'locked')) this.item('lock mark');
    if (child(fp, 'net_tie_pad_groups')) this.item('net tie');
    this.margins(fp, 'part');
    for (const z of children(fp, 'zone')) {
      const ko = child(z, 'keepout');
      if (!ko) this.item('copper area inside a footprint', { made: true });
      // An area that forbids parts keeps their pads out too.
      else if (str(child(ko, 'pads')?.[1]) === 'not_allowed' && str(child(ko, 'footprints')?.[1]) !== 'not_allowed') this.item('keep-out of pads');
    }
    // Of a part's own texts only the reference is drawn; the others are kept as its properties.
    for (const t of children(fp, 'property').concat(children(fp, 'fp_text').filter((x) => str(x[1]) === 'value'))) {
      const hidden = flag(t, 'hide') || flag(child(t, 'effects') ?? [], 'hide');
      if (str(t[1]) === 'Reference' || hidden || !str(t[2])?.trim() || !isMade(t)) continue;
      this.item('value or field printed on the board', { made: true });
    }
  }

  pad(p: SList): void {
    this.margins(p, 'pad');
    if (child(p, 'chamfer') && (num(child(p, 'chamfer_ratio')?.[1]) ?? 0) > 0) this.item('pad with cut corners', { made: true });
    const off = child(child(p, 'drill') ?? [], 'offset');
    if (off && (num(off[1]) || num(off[2]))) this.item('pad with its hole off centre', { made: true });
    if (child(p, 'padstack')) this.item('pad with its own shape per layer', { made: true });
    if (flag(p, 'remove_unused_layers')) this.item('pad without copper on unused layers', { made: true });
    const die = num(child(p, 'die_length')?.[1]);
    if (die) this.value('length inside the package', mm(die), 'pad', true);
    const prims = (child(p, 'primitives') ?? []).filter((e): e is SList => isList(e) && /^gr_/.test(head(e) ?? ''));
    if (prims.length > 1 || (prims[0] && head(prims[0]) !== 'gr_poly')) this.item('custom pad of several shapes', { made: true });
    for (const g of prims) this.curved(g);
  }

  via(v: SList): void {
    if (flag(v, 'locked')) this.item('lock mark');
    if (child(v, 'padstack')) this.item('via with its own size per layer', { made: true });
    if (flag(v, 'remove_unused_layers')) this.item('via without copper on unused layers', { made: true });
    for (const k of ['backdrill', 'tertiary_drill']) if (child(v, k)) this.item('via with a second drill', { made: true });
    this.viaFinish(v, 'via');
  }

  /** A trace, or a drawing on copper, that is also on the mask layer. */
  track(t: SList): void {
    if (flag(t, 'locked')) this.item('lock mark');
    this.openInMask(t);
  }
  private openInMask(e: SList): void {
    const ls = (child(e, 'layers') ?? []).slice(1).map((x) => str(x) ?? '');
    if (ls.length > 1 && ls.some((l) => l.endsWith('.Mask'))) this.item('copper left open in the solder mask', { made: true });
  }

  private curved(e: SList): void {
    if (children(child(e, 'pts') ?? [], 'arc').length) this.item('outline with curves, taken over as straight lines', { made: true });
  }

  graphic(g: SList, kind: string): void {
    this.openInMask(g);
    if (kind === 'poly') this.curved(g);
    if (kind !== 'text' || flag(g, 'hide') || flag(child(g, 'effects') ?? [], 'hide')) return;
    const made = isMade(g);
    const fx = child(g, 'effects') ?? [];
    if ((child(g, 'layer') ?? []).slice(2).some((x) => str(x) === 'knockout')) this.item('knockout text', { made });
    if (child(child(fx, 'font') ?? [], 'face')) this.item('text in a special font', { made });
    if ((child(fx, 'justify') ?? []).slice(1).some((x) => ['top', 'bottom'].includes(str(x) ?? ''))) this.item('text aligned to its top or bottom', { made });
  }

  zone(z: SList): void {
    const ko = child(z, 'keepout');
    const on = ko ? 'keep-out area' : 'pour';
    if (flag(z, 'locked')) this.item('lock mark');
    const polys = children(z, 'polygon');
    if (polys.length > 1) this.item(`${on} of several outlines`, { made: true });
    for (const p of polys) this.curved(p);
    if (ko && str(child(ko, 'pads')?.[1]) === 'not_allowed') this.item('keep-out of pads');
    if (str(child(child(z, 'placement') ?? [], 'enabled')?.[1]) === 'yes') this.item('placement area');
    if (ko) return;
    const f = child(z, 'fill') ?? [];
    if (str(child(f, 'mode')?.[1]) === 'hatch') this.value('pour fill', 'hatch', on);
    const smooth = str(child(f, 'smoothing')?.[1]);
    if (smooth && smooth !== 'none') this.value('pour corners', smooth, on);
    const n = (l: SList, k: string) => num(child(l, k)?.[1]);
    if (n(z, 'min_thickness')) this.value('minimum width', mm(n(z, 'min_thickness')!), on, true);
    if (n(f, 'thermal_gap')) this.value('thermal gap', mm(n(f, 'thermal_gap')!), on, true);
    const isl = n(f, 'island_removal_mode');
    if (isl) this.value('islands', isl === 1 ? 'kept' : `kept from ${n(f, 'island_area_min') ?? 0} mm²`, on, true);
    if (str(child(z, 'connect_pads')?.[1]) === 'thru_hole_only') this.value('pour connection', 'spokes on through-hole pads only', on, true);
  }

  // ---- schematic ----

  symbol(s: SList): void {
    if (str(child(s, 'on_board')?.[1]) === 'no') this.item('symbol marked “not on the board”');
    if ((num(child(s, 'body_style')?.[1]) ?? num(child(s, 'convert')?.[1]) ?? 1) > 1) this.item('symbol in its alternate body style');
    for (const p of children(s, 'pin')) if (child(p, 'alternate')) this.item('pin set to an alternate function');
  }

  sheet(s: SList): void {
    const is = (k: string, v: string) => str(child(s, k)?.[1]) === v;
    if (is('dnp', 'yes')) this.item('sheet marked “not populated”');
    if (is('in_bom', 'no')) this.item('sheet marked “not in the BOM”');
    if (is('on_board', 'no')) this.item('sheet marked “not on the board”');
  }

  private symbols = new Set<string>();
  /** Drawings of library symbols that are not read; a symbol used on several sheets counts once. */
  library(defs: SList[]): void {
    for (const d of defs) {
      const name = str(d[1]) ?? '';
      if (this.symbols.has(name)) continue;
      this.symbols.add(name);
      for (const u of children(d, 'symbol')) {
        for (const e of u) {
          const h = isList(e) ? head(e) : undefined;
          if (h === 'bezier') this.item('Bézier curve in a symbol');
          else if (h === 'text_box') this.item('text box in a symbol');
        }
      }
    }
  }
}
