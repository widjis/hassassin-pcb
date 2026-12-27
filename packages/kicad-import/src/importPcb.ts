/**
 * Convert a KiCad board file (.kicad_pcb, format versions 2021+) into our document tree.
 * The file format is read from KiCad's public file-format documentation and from
 * looking at files; no KiCad code is used.
 *
 * Coordinates stay in millimetres, Y pointing down (same as the file).
 */
import {
  addNode,
  createDoc,
  nonThroughVias,
  partialViaText,
  StyleEngine,
  systemDefaults,
  type Doc,
  type DocNode,
  DIMENSION_KINDS,
  type DimensionKind,
  type DimensionProps,
  dimensionNode,
  fromBase64,
  layoutDimension,
  pictureInfo,
  type NodeType,
  type PropValue,
  type RuleDecl,
  toLocal,
  type Vec2,
} from '@hassassin/core';
import { forbiddenIn, modelRefs, openingRules, padsForbidden } from './importLib.ts';
import { LeftOut } from './leftOut.ts';
import { child, children, flag, head, isList, num, parseSExpr, str, type SList } from './sexpr.ts';

export type LayerKind = 'copper' | 'silk' | 'mask' | 'paste' | 'fab' | 'courtyard' | 'edge' | 'adhesive' | 'user';

export interface LayerInfo {
  name: string;
  /** Position in the file's layer list (front-to-back for copper). */
  index: number;
  kind: LayerKind;
  side: 'front' | 'back' | 'inner' | 'none';
  userName?: string;
}

export interface ImportWarning {
  message: string;
}

export interface ImportResult {
  doc: Doc;
  layers: LayerInfo[];
  warnings: ImportWarning[];
  stats: Record<string, number>;
}

function layerKind(name: string): LayerKind {
  if (name.endsWith('.Cu')) return 'copper';
  if (name.endsWith('.SilkS')) return 'silk';
  if (name.endsWith('.Mask')) return 'mask';
  if (name.endsWith('.Paste')) return 'paste';
  if (name.endsWith('.Fab')) return 'fab';
  if (name.endsWith('.CrtYd')) return 'courtyard';
  if (name === 'Edge.Cuts') return 'edge';
  if (name.endsWith('.Adhes')) return 'adhesive';
  return 'user';
}

function layerSide(name: string): LayerInfo['side'] {
  if (name.startsWith('F.')) return 'front';
  if (name.startsWith('B.')) return 'back';
  if (/^In\d+\.Cu$/.test(name)) return 'inner';
  return 'none';
}

const xy = (l: SList | undefined): Vec2 | undefined => {
  if (!l) return undefined;
  const x = num(l[1]);
  const y = num(l[2]);
  return x === undefined || y === undefined ? undefined : { x, y };
};

const rule = (name: string, value: RuleDecl['value']): RuleDecl => ({ name, value });

function strokeWidth(l: SList): number | undefined {
  return num(child(child(l, 'stroke') ?? [], 'width')?.[1]) ?? num(child(l, 'width')?.[1]);
}

function isFilled(l: SList): boolean {
  const f = str(child(l, 'fill')?.[1]);
  return f === 'solid' || f === 'yes';
}

function pts(l: SList | undefined): Vec2[] {
  if (!l) return [];
  const out: Vec2[] = [];
  for (const e of l) {
    if (isList(e) && head(e) === 'xy') {
      const p = xy(e);
      if (p) out.push(p);
    } else if (isList(e) && head(e) === 'arc') {
      // Arc inside a polygon outline: keep its three points; good enough for display.
      for (const k of ['start', 'mid', 'end']) {
        const p = xy(child(e, k));
        if (p) out.push(p);
      }
    }
  }
  return out;
}

function guessNetClass(name: string): string | undefined {
  const base = name.split('/').pop() ?? name;
  if (/^(A|D|P|S)?GND|^VSS|^0V$/i.test(base)) return 'ground';
  if (/^(\+|-)?\d+V\d*|^V(CC|DD|IN|BAT|BUS|SYS|OUT|LOGIC)|^VBAT|^PWR|^\+/i.test(base)) return 'power';
  return undefined;
}

export function importKicadPcb(text: string, fileName = 'board.kicad_pcb'): ImportResult {
  const root = parseSExpr(text);
  if (head(root) !== 'kicad_pcb') throw new Error('Not a KiCad board file (expected "(kicad_pcb ...").');

  const warnings: ImportWarning[] = [];
  const stats: Record<string, number> = { footprints: 0, pads: 0, traces: 0, arcs: 0, vias: 0, zones: 0, graphics: 0, texts: 0, nets: 0 };
  const left = new LeftOut('board');
  left.unread(root, 'board');
  left.titleBlock(root, ['title']);
  left.setup(root);
  const doc = createDoc(systemDefaults());
  doc.meta.source = fileName;
  doc.meta.kicadVersion = str(child(root, 'version')?.[1]);

  // Layers.
  const layers: LayerInfo[] = [];
  const layerList = child(root, 'layers');
  if (layerList) {
    for (const e of layerList.slice(1)) {
      if (!isList(e)) continue;
      const name = str(e[1]);
      if (!name) continue;
      const userName = str(e[3]);
      layers.push({ name, index: layers.length, kind: layerKind(name), side: layerSide(name), ...(userName ? { userName } : {}) });
    }
  }
  const copper = layers.filter((l) => l.kind === 'copper').map((l) => l.name);
  doc.meta.layers = layers;

  const expandLayers = (names: string[]): string[] => {
    const out = new Set<string>();
    for (const n of names) {
      if (n === '*.Cu') copper.forEach((c) => out.add(c));
      else if (n === 'F&B.Cu') ['F.Cu', 'B.Cu'].forEach((c) => out.add(c));
      else if (n.startsWith('*.')) ['F', 'B'].forEach((s) => out.add(`${s}${n.slice(1)}`));
      else out.add(n);
    }
    return [...out];
  };
  const layersOf = (l: SList): string[] => expandLayers((child(l, 'layers') ?? []).slice(1).map((e) => str(e) ?? '').filter(Boolean));

  const title = str(child(child(root, 'title_block') ?? [], 'title')?.[1]);
  const layout = addNode(doc, doc.rootId, {
    type: 'layout',
    name: title || fileName.replace(/\.kicad_pcb$/i, ''),
    props: { Thickness: num(child(child(root, 'general') ?? [], 'thickness')?.[1]) ?? 1.6 },
  });
  const openings = (e: SList, onBoard = false): RuleDecl[] => Object.entries(openingRules(e, onBoard)).map(([k, v]) => rule(k, v));
  /** Vias in the solder mask (K12): KiCad 9 lists the covered sides, KiCad 10 says yes or no per side ("none" = as the board). */
  const viaMask = (e: SList, above: string): string => {
    const t = child(e, 'tenting');
    if (!t) return above;
    const covered = (side: 'front' | 'back', open: string) => {
      const v = str(child(t, side)?.[1]);
      return v === 'none' ? !(above === 'open' || above === open) : v !== undefined ? v === 'yes' : t.slice(1).some((x) => !isList(x) && str(x) === side);
    };
    const [f, b] = [covered('front', 'open-top'), covered('back', 'open-bottom')];
    return f && b ? 'covered' : f ? 'open-bottom' : b ? 'open-top' : 'open';
  };
  const setup = child(root, 'setup') ?? [];
  layout.rules.push(...openings(setup, true));
  const web = num(child(setup, 'solder_mask_min_width')?.[1]);
  if (web) layout.rules.push(rule('maskBridgeMin', web));
  const boardVias = viaMask(setup, 'covered');
  if (boardVias !== 'covered') layout.rules.push(rule('viaMask', boardVias));
  const board = addNode(doc, layout.uid, { type: 'container', name: 'Board' });
  const comps = addNode(doc, layout.uid, { type: 'container', name: 'Components' });
  const netsC = addNode(doc, layout.uid, { type: 'container', name: 'Nets' });
  const zonesC = addNode(doc, layout.uid, { type: 'container', name: 'Keep-out zones' });

  // Nets: older files declare (net <code> "name") at top level and refer by code.
  const netByCode = new Map<string, string>();
  for (const n of children(root, 'net')) {
    const code = str(n[1]);
    const name = str(n[2]);
    if (code !== undefined && name !== undefined) netByCode.set(code, name);
  }
  const netNodes = new Map<string, DocNode>();
  const netName = (l: SList): string | undefined => {
    const n = child(l, 'net');
    if (!n) return undefined;
    const a = n[1];
    const b = n[2];
    let name: string | undefined;
    if (b !== undefined) name = str(b);
    else if (a !== undefined && typeof a !== 'string') name = str(a); // quoted -> name
    else if (a !== undefined) name = netByCode.get(str(a)!) ?? str(a);
    return name || undefined;
  };
  const netNode = (name: string): DocNode => {
    let n = netNodes.get(name);
    if (!n) {
      const cls = guessNetClass(name);
      n = addNode(doc, netsC.uid, { type: 'net', name, props: cls ? { netClass: cls } : {} });
      netNodes.set(name, n);
      stats.nets!++;
    }
    return n;
  };
  for (const name of netByCode.values()) if (name) netNode(name);

  const uidOf = (l: SList): string | undefined => str(child(l, 'uuid')?.[1]) ?? str(child(l, 'tstamp')?.[1]);

  /** Graphics (fp_* or gr_*) -> node, transformed by `tf`. */
  const addGraphic = (parentUid: string, g: SList, kind: string, tf: (p: Vec2) => Vec2, rotOffset: number) => {
    // Copper that is also open in the solder mask is written as (layers "F.Cu" "F.Mask").
    const layer = str(child(g, 'layer')?.[1]) ?? layersOf(g)[0];
    if (!layer) return;
    left.graphic(g, kind);
    const common: RuleDecl[] = [rule('layer', layer)];
    const w = strokeWidth(g);
    if (w !== undefined) common.push(rule('strokeWidth', w));
    if (isFilled(g)) common.push(rule('filled', true));
    const id = uidOf(g);
    const mk = (type: NodeType, rules: RuleDecl[], name = '') =>
      addNode(doc, parentUid, { ...(id ? { uid: id } : {}), type, name, rules: [...common, ...rules] });

    const P = (k: string) => {
      const p = xy(child(g, k));
      return p ? tf(p) : undefined;
    };
    switch (kind) {
      case 'line': {
        const s = P('start');
        const e = P('end');
        if (s && e) mk('line', [rule('start', s), rule('end', e)]);
        break;
      }
      case 'rect': {
        const s = xy(child(g, 'start'));
        const e = xy(child(g, 'end'));
        if (s && e) {
          const corners = [s, { x: e.x, y: s.y }, e, { x: s.x, y: e.y }].map(tf);
          mk('rectangle', [rule('points', corners)]);
        }
        break;
      }
      case 'circle': {
        const c = xy(child(g, 'center'));
        const e = xy(child(g, 'end'));
        if (c && e) mk('circle', [rule('center', tf(c)), rule('radius', Math.hypot(e.x - c.x, e.y - c.y))]);
        break;
      }
      case 'arc': {
        const s = P('start');
        const m = P('mid');
        const e = P('end');
        if (s && m && e) mk('arc', [rule('start', s), rule('mid', m), rule('end', e)]);
        else left.item('arc in the old form', { made: /\.(Cu|SilkS|Mask|Paste)$|^Edge/.test(layer) });
        break;
      }
      case 'poly': {
        const p = pts(child(g, 'pts')).map(tf);
        if (p.length >= 2) mk('polygon', [rule('points', p)]);
        break;
      }
      case 'text': {
        const at = child(g, 'at');
        const p = xy(at);
        if (!p) return;
        const effects = child(g, 'effects') ?? [];
        const font = child(effects, 'font');
        const size = child(font ?? [], 'size');
        const thick = num(child(font ?? [], 'thickness')?.[1]);
        const justify = child(effects, 'justify') ?? [];
        const jx = justify.slice(1).map((x) => str(x)).find((x) => x === 'left' || x === 'right');
        const text = g[0] && str(g[0]) === 'property' ? str(g[2]) : str(g[0]) === 'fp_text' ? str(g[2]) : str(g[1]);
        if (!text) return;
        const node = mk(
          'text',
          [
            rule('position', tf(p)),
            rule('rotation', (num(at?.[3]) ?? 0) + rotOffset),
            rule('text', text),
            ...(num(size?.[1]) !== undefined ? [rule('fontSize', num(size?.[1])!)] : []),
            // Stroke width and alignment of the text (P13; mirroring follows the layer side).
            ...(thick !== undefined && thick > 0 ? [rule('strokeWidth', thick)] : []),
            ...(jx ? [rule('justify', jx)] : []),
          ],
          text,
        );
        if (flag(g, 'hide') || flag(child(g, 'effects') ?? [], 'hide')) node.rules.push(rule('visible', false));
        stats.texts!++;
        return;
      }
    }
    stats.graphics!++;
  };

  /** A dimension (K14): its points and its look; the lines and the text are worked out again. */
  const readDimension = (g: SList): boolean => {
    const kind = str(child(g, 'type')?.[1]) as DimensionKind;
    const [a, b] = pts(child(g, 'pts'));
    const layer = str(child(g, 'layer')?.[1]);
    if (!DIMENSION_KINDS.includes(kind) || !a || !b || !layer) return false;
    const format = child(g, 'format') ?? [];
    const style = child(g, 'style') ?? [];
    const text = child(g, 'gr_text');
    const font = child(child(text ?? [], 'effects') ?? [], 'font') ?? [];
    const f = (l: SList, k: string) => num(child(l, k)?.[1]);
    const own = str(child(format, 'override_value')?.[1]);
    // KiCad puts the unit after a text of one's own too.
    const unit = ['in', 'mils', 'mm'][f(format, 'units') ?? 2] ?? 'mm';
    const over = own ? own + (['', ` ${unit}`, ` (${unit})`][f(format, 'units_format') ?? 1] ?? '') : own;
    const mode = kind === 'leader' || kind === 'radial' ? 2 : f(style, 'text_position_mode') ?? 0;
    const props: DimensionProps = {
      kind,
      height: f(g, 'height') ?? 0,
      ...(kind === 'orthogonal' ? { vertical: f(g, 'orientation') === 1 } : {}),
      ...(kind === 'radial' ? { leader: f(g, 'leader_length') ?? 3 } : {}),
      units: (['in', 'mil', 'mm', 'auto'] as const)[f(format, 'units') ?? 2] ?? 'mm',
      unitText: (['none', 'plain', 'brackets'] as const)[f(format, 'units_format') ?? 1] ?? 'plain',
      precision: f(format, 'precision') ?? 4,
      trimZeros: flag(format, 'suppress_zeroes'),
      ...(str(child(format, 'prefix')?.[1]) ? { prefix: str(child(format, 'prefix')?.[1])! } : {}),
      ...(str(child(format, 'suffix')?.[1]) ? { suffix: str(child(format, 'suffix')?.[1])! } : {}),
      ...(over ? { override: over } : {}),
      arrow: f(style, 'arrow_length') ?? 1.27,
      ...(str(child(style, 'arrow_direction')?.[1]) === 'inward' ? { arrowsIn: true } : {}),
      extPast: f(style, 'extension_height') ?? 0,
      extGap: f(style, 'extension_offset') ?? 0,
      textMode: (['above', 'inline', 'manual'] as const)[mode] ?? 'above',
      ...(kind === 'leader' ? { frame: (['none', 'rectangle', 'circle', 'rounded'] as const)[f(style, 'text_frame') ?? 0] ?? 'none' } : {}),
    };
    const size = f(font, 'size') ?? 1;
    const width = f(style, 'thickness') ?? f(font, 'thickness') ?? 0.15;
    const at = xy(child(text ?? [], 'at'));
    if (at && !flag(style, 'keep_text_aligned')) props.textAngle = num(child(text!, 'at')?.[3]) ?? 0;
    if (at && mode === 2) {
      const d = layoutDimension({ props, a, b, layer, size, width });
      const from = kind === 'leader' ? b : kind === 'radial' ? d.lb : { x: (d.la.x + d.lb.x) / 2, y: (d.la.y + d.lb.y) / 2 };
      props.textDx = Math.round((at.x - from.x) * 1e6) / 1e6;
      props.textDy = Math.round((at.y - from.y) * 1e6) / 1e6;
    }
    const { parent: _p, children: _c, ...node } = dimensionNode(board.uid, { at: a, what: 'free' }, { at: b, what: 'free' }, props, { layer, size, width, ...(uidOf(g) ? { uid: uidOf(g)! } : {}), locked: flag(g, 'locked') });
    addNode(doc, board.uid, node);
    return true;
  };

  /** A picture on the board (K14): kept with its file, as something to draw over. */
  const readImage = (g: SList): boolean => {
    const at = xy(child(g, 'at'));
    const layer = str(child(g, 'layer')?.[1]) ?? 'Dwgs.User';
    const image = (child(g, 'data') ?? []).slice(1).map((x) => str(x) ?? '').join('');
    const info = at && pictureInfo(fromBase64(image));
    if (!at || !info) return false;
    const scale = num(child(g, 'scale')?.[1]);
    addNode(doc, board.uid, {
      ...(uidOf(g) ? { uid: uidOf(g)! } : {}),
      type: 'image',
      name: 'Picture',
      props: { ...(scale && scale !== 1 ? { scale } : {}), ...(flag(g, 'locked') ? { locked: true } : {}) },
      rules: [rule('position', at), rule('layer', layer)],
      data: { image, w: info.w, h: info.h, dpi: info.dpi },
    });
    return true;
  };

  const graphicKind: Record<string, string> = {
    fp_line: 'line', gr_line: 'line', fp_rect: 'rect', gr_rect: 'rect', fp_circle: 'circle', gr_circle: 'circle',
    fp_arc: 'arc', gr_arc: 'arc', fp_poly: 'poly', gr_poly: 'poly', fp_text: 'text', gr_text: 'text',
  };

  // Footprints.
  for (const fp of children(root, 'footprint').concat(children(root, 'module'))) {
    stats.footprints!++;
    left.part(fp);
    const at = child(fp, 'at');
    const origin = xy(at) ?? { x: 0, y: 0 };
    const rot = num(at?.[3]) ?? 0;
    const fpLayer = str(child(fp, 'layer')?.[1]) ?? 'F.Cu';
    const props: Record<string, PropValue> = { Footprint: str(fp[1]) ?? '' };
    let reference = '';
    for (const p of children(fp, 'property')) {
      const k = str(p[1]);
      const v = str(p[2]);
      if (!k || v === undefined) continue;
      if (k === 'Reference') reference = v;
      else props[k] = v;
    }
    for (const t of children(fp, 'fp_text')) {
      if (str(t[1]) === 'reference') reference ||= str(t[2]) ?? '';
      if (str(t[1]) === 'value' && props.Value === undefined) props.Value = str(t[2]) ?? '';
    }
    const descr = str(child(fp, 'descr')?.[1]);
    if (descr) props.Description = descr;
    // Marks for the files of the manufacturer (K1); KiCad 5 called parts left out of both "virtual".
    const attrs = (child(fp, 'attr') ?? []).slice(1).map((a) => str(a));
    if (attrs.includes('dnp')) props.dnp = true;
    if (attrs.includes('exclude_from_bom') || attrs.includes('virtual')) props.exclude_from_bom = true;
    if (attrs.includes('exclude_from_pos_files') || attrs.includes('virtual')) props.exclude_from_pos_files = true;

    const models = modelRefs(fp);
    const el = addNode(doc, comps.uid, {
      ...(uidOf(fp) ? { uid: uidOf(fp)! } : {}),
      type: 'element',
      name: reference || `?${stats.footprints}`,
      props,
      rules: [rule('position', origin), rule('rotation', rot), rule('side', fpLayer.startsWith('B.') ? 'bottom' : 'top'), ...openings(fp)],
      ...(models.length ? { data: { models } } : {}),
    });
    // Footprint children keep the file's footprint-local coordinates; rotations are
    // stored relative to the component so that moving/rotating it carries them along.
    const tf = (p: Vec2) => p;

    for (const e of fp) {
      if (!isList(e)) continue;
      const h = head(e)!;
      if (h === 'pad') {
        stats.pads!++;
        left.pad(e);
        const padAt = child(e, 'at');
        const local = xy(padAt) ?? { x: 0, y: 0 };
        const size = xy(child(e, 'size')) ?? { x: 0, y: 0 };
        const typeRaw = str(e[2]) ?? 'smd';
        const shape = str(e[3]) ?? 'rect';
        const padType = typeRaw === 'thru_hole' ? 'through' : typeRaw === 'np_thru_hole' ? 'npth' : typeRaw === 'connect' ? 'edge' : 'smd';
        const shapeMap: Record<string, string> = { circle: 'circle', rect: 'rect', roundrect: 'roundrect', oval: 'oval', trapezoid: 'trapezoid', custom: 'custom' };
        const rules: RuleDecl[] = [
          rule('position', local),
          // The angle in the file is the pad's on the board; KiCad leaves out zero, also in a turned part.
          rule('rotation', (num(padAt?.[3]) ?? 0) - rot),
          rule('size', size),
          rule('padShape', shapeMap[shape] ?? 'rect'),
          rule('padType', padType),
          rule('layers', layersOf(e)),
          ...openings(e),
        ];
        const rr = num(child(e, 'roundrect_rratio')?.[1]);
        if (rr !== undefined) rules.push(rule('cornerRatio', rr));
        const drill = child(e, 'drill');
        if (drill) {
          if (str(drill[1]) === 'oval') {
            const a = num(drill[2]) ?? 0;
            rules.push(rule('holeSize', { x: a, y: num(drill[3]) ?? a }));
          } else {
            const d = num(drill[1]);
            if (d !== undefined) rules.push(rule('holeSize', d));
          }
        }
        if (shape === 'custom') {
          const prims: Vec2[][] = [];
          for (const gp of children(child(e, 'primitives') ?? [], 'gr_poly')) {
            // primitives are relative to the pad centre, in the pad's own frame
            const ring = pts(child(gp, 'pts'));
            if (ring.length >= 3) prims.push(ring);
          }
          if (prims.length) rules.push(rule('points', prims[0]!));
        }
        const net = netName(e);
        const padProps: Record<string, PropValue> = { number: str(e[1]) ?? '' };
        if (net) {
          padProps.net = net;
          netNode(net);
        }
        addNode(doc, el.uid, { ...(uidOf(e) ? { uid: uidOf(e)! } : {}), type: 'pad', name: str(e[1]) ?? '', props: padProps, rules });
      } else if (h === 'property' && str(e[1]) === 'Reference') {
        addGraphic(el.uid, e, 'text', tf, -rot);
      } else if (h === 'zone' && child(e, 'keepout')) {
        // A keep-out area of the part. KiCad writes its outline in board coordinates, unlike the part's pads.
        const zoneLayers = child(e, 'layers') ? layersOf(e) : [str(child(e, 'layer')?.[1]) ?? 'F.Cu'];
        const f = { origin, rot, elementUid: el.uid };
        const points = pts(child(child(e, 'polygon') ?? [], 'pts')).map((p) => toLocal(f, p)).map((p) => ({ x: Math.round(p.x * 1e6) / 1e6, y: Math.round(p.y * 1e6) / 1e6 }));
        if (points.length >= 3) addNode(doc, el.uid, { ...(uidOf(e) ? { uid: uidOf(e)! } : {}), type: 'zone', name: str(child(e, 'name')?.[1]) ?? '', props: padsForbidden(e) ? { padsForbidden: true } : {}, rules: [rule('layers', zoneLayers), rule('points', points), rule('keepoutOf', forbiddenIn(e))] });
      } else if (graphicKind[h] && h !== 'fp_text') {
        addGraphic(el.uid, e, graphicKind[h]!, tf, -rot);
      } else if (h === 'fp_text' && str(e[1]) !== 'value') {
        addGraphic(el.uid, e, 'text', tf, -rot);
      }
    }
  }

  // Board-level graphics.
  for (const e of root) {
    if (!isList(e)) continue;
    const h = head(e)!;
    if (h.startsWith('gr_') && graphicKind[h]) addGraphic(board.uid, e, graphicKind[h]!, (p) => p, 0);
    else if (h === 'dimension') {
      if (readDimension(e)) stats.graphics!++;
      else left.item('dimension');
    } else if (h === 'image') {
      if (readImage(e)) stats.graphics!++;
      else left.item('image');
    }
  }

  // Tracks and vias.
  for (const e of root) {
    if (!isList(e)) continue;
    const h = head(e);
    if (h !== 'segment' && h !== 'arc' && h !== 'via') continue;
    const net = netName(e);
    const parent = net ? netNode(net) : netNode('(no net)');
    const id = uidOf(e);
    if (h === 'via') {
      stats.vias!++;
      left.via(e);
      const rules: RuleDecl[] = [rule('position', xy(child(e, 'at')) ?? { x: 0, y: 0 }), rule('layers', layersOf(e))];
      const size = num(child(e, 'size')?.[1]);
      const drill = num(child(e, 'drill')?.[1]);
      if (size !== undefined) rules.push(rule('viaDiameter', size));
      if (drill !== undefined) rules.push(rule('viaHole', drill));
      const kind = str(e[1]);
      if (kind === 'blind' || kind === 'buried' || kind === 'micro') rules.push(rule('viaKind', kind));
      const vm = viaMask(e, boardVias);
      if (vm !== boardVias) rules.push(rule('viaMask', vm));
      addNode(doc, parent.uid, { ...(id ? { uid: id } : {}), type: 'via', rules });
    } else {
      h === 'arc' ? stats.arcs!++ : stats.traces!++;
      left.track(e);
      const rules: RuleDecl[] = [
        rule('start', xy(child(e, 'start')) ?? { x: 0, y: 0 }),
        rule('end', xy(child(e, 'end')) ?? { x: 0, y: 0 }),
        rule('layer', str(child(e, 'layer')?.[1]) ?? layersOf(e).find((l) => copper.includes(l)) ?? 'F.Cu'),
      ];
      const w = num(child(e, 'width')?.[1]);
      if (w !== undefined) rules.push(rule('traceWidth', w));
      if (h === 'arc') {
        const m = xy(child(e, 'mid'));
        if (m) rules.push(rule('mid', m));
      }
      addNode(doc, parent.uid, { ...(id ? { uid: id } : {}), type: 'trace', rules });
    }
  }

  // Zones. Teardrop zones are left out: our teardrops are made from the `teardrops` rule (P14), linked to
  // their trace and pad, and come back on the next refill once the rule is set.
  let teardropZones = 0;
  for (const z of children(root, 'zone')) {
    if (child(child(z, 'attr') ?? [], 'teardrop')) {
      teardropZones++;
      continue;
    }
    stats.zones!++;
    left.zone(z);
    const net = netName(z);
    const zoneLayers = child(z, 'layers') ? layersOf(z) : [str(child(z, 'layer')?.[1]) ?? 'F.Cu'];
    const outline = pts(child(child(z, 'polygon') ?? [], 'pts'));
    // Each filled polygon is one ring (KiCad joins holes into the outline).
    const fills: Record<string, Vec2[][][]> = {};
    for (const fpoly of children(z, 'filled_polygon')) {
      const layer = str(child(fpoly, 'layer')?.[1]) ?? zoneLayers[0] ?? 'F.Cu';
      (fills[layer] ??= []).push([pts(child(fpoly, 'pts'))]);
    }
    const isKeepout = !!child(z, 'keepout') || !net;
    const name = str(child(z, 'name')?.[1]) ?? '';
    const rules: RuleDecl[] = [rule('layers', zoneLayers), rule('points', outline)];
    const connect = child(z, 'connect_pads');
    const zc = num(child(connect ?? [], 'clearance')?.[1]);
    if (zc !== undefined) rules.push(rule('keepOut', { all: zc, byType: {} }));
    const mode = connect ? str(connect[1]) : undefined;
    if (mode === 'yes') rules.push(rule('thermalRelief', 'solid'));
    else if (mode === 'no') rules.push(rule('thermalRelief', 'none'));
    // Pour priority, and what a keep-out area forbids (P6).
    const prio = num(child(z, 'priority')?.[1]);
    if (prio !== undefined && prio !== 0) rules.push(rule('pourPriority', prio));
    if (child(z, 'keepout')) rules.push(rule('keepoutOf', forbiddenIn(z)));
    const zfill = child(z, 'fill');
    const bridge = num(child(zfill ?? [], 'thermal_bridge_width')?.[1]);
    if (bridge !== undefined) rules.push(rule('thermalSpokeWidth', bridge));
    addNode(doc, isKeepout ? zonesC.uid : netNode(net!).uid, {
      ...(uidOf(z) ? { uid: uidOf(z)! } : {}),
      type: isKeepout ? 'zone' : 'fill',
      name,
      rules,
      data: { fills },
    });
  }

  // Groups last: their members are known now. Members that were not read are left out, and groups of nothing else.
  const groups = root.filter((e): e is SList => isList(e) && head(e) === 'group');
  const groupIds = new Set(groups.map((g) => uidOf(g)).filter((u): u is string => !!u && !doc.nodes.has(u)));
  const membersOf = (g: SList) => (child(g, 'members') ?? []).slice(1).map((m) => str(m) ?? '');
  for (const g of groups) {
    const id = uidOf(g);
    if (id && groupIds.has(id) && membersOf(g).some((m) => doc.nodes.has(m) || groupIds.has(m))) addNode(doc, board.uid, { uid: id, type: 'group', name: str(g[1]) ?? '' });
    else left.item('group');
  }
  for (const g of groups) for (const m of membersOf(g)) if (doc.nodes.get(uidOf(g)!)?.type === 'group' && doc.nodes.has(m) && m !== uidOf(g)) doc.nodes.get(m)!.props.group = uidOf(g)!;

  left.save(doc);
  if (teardropZones) warnings.push({ message: `Left out ${teardropZones} teardrop zone${teardropZones === 1 ? '' : 's'}; set the teardrops rule (Board panel, set_teardrops) to make teardrops again.` });
  const partial = nonThroughVias(doc, new StyleEngine(doc), copper);
  if (partial.length) warnings.push({ message: `${partialViaText(partial, 3)}. No fabrication files can be made until they are through vias (Review, or convert_vias).` });
  if (!stats.footprints && !stats.traces) warnings.push({ message: 'The board has no footprints or tracks.' });
  return { doc, layers, warnings, stats };
}
