/** Made-up boards for the placement tests: pads are squares, 1 mm unless said, at the places given. */
import { addNode, createDoc, StyleEngine, systemDefaults, type Doc, type Vec2 } from '@hassassin/core';

export const CU = ['F.Cu', 'B.Cu'];
export interface PinSpec { no: string; at: [number, number]; net: string; name?: string; type?: string; size?: number }
export interface PartSpec { ref: string; at: [number, number]; value?: string; lib?: string; foot?: string; rot?: number; props?: Record<string, string | number>; pins: PinSpec[]; back?: boolean; body?: [number, number, number, number]; sheet?: string }

export function board(size: [number, number], parts: PartSpec[], nets: Record<string, Record<string, string>> = {}): { doc: Doc; engine: StyleEngine } {
  const doc = createDoc();
  doc.rulesets = systemDefaults();
  const layout = addNode(doc, doc.rootId, { type: 'layout', name: 'Board' });
  let k = 0;
  const node = (parent: string, type: Parameters<typeof addNode>[2]['type'], name: string, props: Record<string, never> | Record<string, string | number>, rules: Record<string, unknown> = {}) =>
    addNode(doc, parent, { uid: `${type}${k++}`, type, name, props, rules: Object.entries(rules).map(([n, value]) => ({ name: n, value: value as Vec2 })) } as never);
  const [w, h] = size;
  const c: Vec2[] = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  c.forEach((p, i) => node(layout.uid, 'line', '', {}, { layer: 'Edge.Cuts', start: p, end: c[(i + 1) % 4]! }));
  const sheets = new Map<string, string>();
  const names = new Set<string>();
  for (const p of parts) {
    const el = node(layout.uid, 'element', p.ref, { Value: p.value ?? '', ...(p.foot ? { Footprint: p.foot } : {}), ...p.props }, { position: { x: p.at[0], y: p.at[1] }, rotation: p.rot ?? 0, side: p.back ? 'bottom' : 'top' }) as unknown as { uid: string };
    for (const q of p.pins) {
      names.add(q.net);
      node(el.uid, 'pad', q.no, { number: q.no, net: q.net }, { position: { x: q.at[0], y: q.at[1] }, size: { x: q.size ?? 1, y: q.size ?? 1 }, padShape: 'rect', padType: 'smd', layers: [p.back ? 'B.Cu' : 'F.Cu'] });
    }
    if (p.body) node(el.uid, 'line', '', {}, { layer: 'F.CrtYd', start: { x: p.body[0], y: p.body[1] }, end: { x: p.body[2], y: p.body[3] } });
    const sh = p.sheet ?? 'Main';
    if (!sheets.has(sh)) sheets.set(sh, (node(doc.rootId, 'sheet', sh, {}) as unknown as { uid: string }).uid);
    const sym = node(sheets.get(sh)!, 'symbol', p.ref, { ref: p.ref, Value: p.value ?? '', ...(p.lib ? { libId: p.lib } : {}) }, { position: { x: 0, y: 0 } }) as unknown as { uid: string };
    for (const q of p.pins) node(sym.uid, 'pin', q.no, { number: q.no, pinName: q.name ?? '', pinType: q.type ?? 'passive' });
  }
  for (const n of names) if (n) node(doc.rootId, 'net', n, nets[n] ?? {});
  return { doc, engine: new StyleEngine(doc) };
}
export const two = (ref: string, at: [number, number], value: string, a: string, b: string, more: Partial<PartSpec> = {}): PartSpec => ({ ref, at, value, pins: [{ no: '1', at: [-1, 0], net: a }, { no: '2', at: [1, 0], net: b }], ...more });
