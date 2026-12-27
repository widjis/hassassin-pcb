/** Connections the router called made, or gave up on, because of what lies at their ends (docs/10, E5). */
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { computeRatsnest, emptyPourOps, measurePlacement, netSignals, padGeom, planAutoroute, planCheckedRoute, pointInPolygon, reviewDesign, runDrc } from '@hassassin/core';
import { ensureGeometry, newProject, runTool, type Project } from '../src/index.ts';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));

const net = async (p: Project, name: string, ...pins: string[]) => {
  for (const pin of pins) await runTool(p, 'add_label', { pin, name, global: true });
};
const board = async (p: Project, places: Record<string, unknown>[]) => {
  await runTool(p, 'update_pcb', {});
  await runTool(p, 'set_board_outline', { x: 100, y: 100, width: 30, height: 20 });
  for (const a of places) await runTool(p, 'move_part', a);
};
const open = (p: Project, name: string) => computeRatsnest(p.doc, p.engine, p.copper).lines.filter((l) => l.net === name).length;
const pad = (p: Project, pin: string) => {
  const [ref, no] = pin.split('.');
  return [...p.doc.nodes.values()].find((n) => n.type === 'pad' && n.name === no && p.doc.nodes.get(n.parent!)?.name === ref && p.doc.nodes.get(n.parent!)?.type === 'element')!;
};
type Routed = { failed: { reason: string }[]; vias: number };

describe('what lies at the ends of a connection', () => {
  it('a pad on top and a pad under it on the bottom are not connected until a via joins them', async () => {
    const p = newProject('stacked');
    for (let i = 0; i < 2; i++) await runTool(p, 'add_part', { kind: 'resistor', value: '1k', x: i * 20, y: 0 });
    await net(p, 'A', 'R1.1', 'R2.1');
    await board(p, [{ ref: 'R1', x: 110, y: 110 }, { ref: 'R2', x: 110, y: 110 }]);
    await runTool(p, 'flip_part', { refs: ['R2'] });
    // The lower one so that its pad 1 lies under the upper one's.
    const g = (pin: string) => padGeom(p.doc, p.engine, pad(p, pin), p.copper)!;
    const [over, under] = [g('R1.1').center, g('R2.1').center];
    await runTool(p, 'move_part', { ref: 'R2', x: 110 + over.x - under.x, y: 110 + over.y - under.y });
    expect(pointInPolygon(g('R1.1').center, g('R2.1').outline)).toBe(true);
    const line = computeRatsnest(p.doc, p.engine, p.copper).lines.find((l) => l.net === 'A')!;
    expect([line.aLayers, line.bLayers].flat().sort()).toEqual(['B.Cu', 'F.Cu']);
    const r = (await runTool(p, 'autoroute', {})) as Routed;
    expect(r.failed).toHaveLength(0);
    expect(r.vias).toBe(1);
    expect(open(p, 'A')).toBe(0);
  });

  it('a pad with a bump is as wide as it is where the trace leaves it, not as wide as its box', async () => {
    const p = newProject('bump');
    await runTool(p, 'add_part', { kind: 'ic', pins: 24, x: 60, y: 0, package: 'qfn-24-4x4-p0.4' });
    await runTool(p, 'add_part', { kind: 'connector', pins: 4, x: 0, y: 0 });
    await net(p, 'S', 'U1.3', 'J1.1');
    await board(p, [{ ref: 'U1', x: 120, y: 110 }, { ref: 'J1', x: 106, y: 110 }]);
    for (const target of ['net', 'pad', 'trace', 'via']) await runTool(p, 'set_rule', { target, rule: 'keepOut', value: '0.15mm' });
    await runTool(p, 'set_rule', { target: 'net', rule: 'traceWidth', value: '0.3mm' });
    const n = pad(p, 'U1.3');
    const b = (p.engine.get(n.uid, 'size')!.value as { x: number }).x / 2;
    const h = 0.1;
    // The bump sits at the end towards the chip; the clearance beside it is too small for a full-width trace.
    const points = [{ x: -b, y: -h }, { x: b - 0.1, y: -h }, { x: b - 0.1, y: -0.16 }, { x: b, y: -0.16 }, { x: b, y: 0.16 }, { x: b - 0.1, y: 0.16 }, { x: b - 0.1, y: h }, { x: -b, y: h }];
    p.history.apply('Bump', [{ op: 'setRule', uid: n.uid, name: 'padShape', decl: { name: 'padShape', value: 'custom' } }, { op: 'setRule', uid: n.uid, name: 'points', decl: { name: 'points', value: points } }]);
    p.engine.recompute();
    const { report } = planAutoroute(p.doc, p.engine, p.copper);
    expect(report.failed).toEqual([]);
    expect(report.routed).toHaveLength(1);
  });

  it('a fan-out stub that runs right into the next pad of its net is written to the board', async () => {
    const p = newProject('near');
    await runTool(p, 'add_part', { kind: 'ic', pins: 24, x: 60, y: 0, package: 'qfn-24-4x4-p0.5' });
    await runTool(p, 'add_part', { kind: 'capacitor', x: 0, y: 0, package: 'chip-0603' });
    await net(p, 'V', 'U1.3', 'C1.2');
    await board(p, [{ ref: 'U1', x: 120, y: 110 }, { ref: 'C1', x: 110, y: 110 }]);
    const a = padGeom(p.doc, p.engine, pad(p, 'U1.3'), p.copper)!;
    const c = padGeom(p.doc, p.engine, pad(p, 'C1.2'), p.copper)!;
    const left = Math.min(...a.outline.map((q) => q.x));
    const right = Math.max(...c.outline.map((q) => q.x));
    await runTool(p, 'move_part', { ref: 'C1', x: 110 + (left - 0.4 - right), y: 110 + (a.center.y - c.center.y) });
    expect(open(p, 'V')).toBe(1);
    const r = (await runTool(p, 'autoroute', {})) as Routed;
    expect(r.failed).toHaveLength(0);
    expect(open(p, 'V')).toBe(0);
  });

  it('a pour cut in two by a new trace is joined again in the same run', async () => {
    const p = newProject('cut');
    for (let i = 0; i < 4; i++) await runTool(p, 'add_part', { kind: 'resistor', value: '1k', x: i * 20, y: 0 });
    await net(p, 'GND', 'R1.1', 'R2.1');
    await net(p, 'A', 'R3.1', 'R4.1');
    await board(p, [{ ref: 'R1', x: 106, y: 110 }, { ref: 'R2', x: 124, y: 110 }, { ref: 'R3', x: 115, y: 101 }, { ref: 'R4', x: 115, y: 119 }]);
    await runTool(p, 'set_rule', { target: 'net#GND', rule: 'pourLayers', value: 'F.Cu' });
    await runTool(p, 'refill_pours', {});
    expect(open(p, 'GND')).toBe(0);
    const r = (await runTool(p, 'autoroute', {})) as Routed;
    expect(r.failed).toHaveLength(0);
    await runTool(p, 'refill_pours', {});
    expect(open(p, 'A')).toBe(0);
    expect(open(p, 'GND')).toBe(0);
    expect(r.vias).toBeGreaterThan(0);
    expect(runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.severity === 'error' && v.kind !== 'unrouted' && /trace|via/i.test(v.message))).toEqual([]);
  });

  it('pour last: with the pours emptied, ground is routed as traces, and the pours are put back', async () => {
    const p = newProject('last');
    for (let i = 0; i < 2; i++) await runTool(p, 'add_part', { kind: 'resistor', value: '1k', x: i * 20, y: 0 });
    await net(p, 'GND', 'R1.1', 'R2.1');
    await board(p, [{ ref: 'R1', x: 106, y: 110 }, { ref: 'R2', x: 124, y: 110 }]);
    await runTool(p, 'set_rule', { target: 'net#GND', rule: 'pourLayers', value: 'F.Cu B.Cu' });
    await runTool(p, 'refill_pours', {});
    const fills = () => JSON.stringify([...p.doc.nodes.values()].filter((n) => n.type === 'fill').map((n) => n.data?.fills));
    const before = fills();
    // The pour joins both pads already: routed over it, there is nothing to do.
    expect(planCheckedRoute(p.doc, p.engine, p.copper, {}, { pourLast: false }).report.routed).toHaveLength(0);
    const plan = planCheckedRoute(p.doc, p.engine, p.copper, {}, { pourLast: true });
    expect(plan.report.routed.map((r) => r.net)).toEqual(['GND']);
    expect(fills()).toBe(before);
  });

  it('an inner-layer pour is a plane and stays while routing', () => {
    const p = newProject('plane');
    const fills = { 'F.Cu': [1], 'In1.Cu': [2], 'B.Cu': [3] };
    const root = [...p.doc.nodes.values()].find((n) => !n.parent)!;
    p.history.apply('Pour', [{ op: 'add', parent: root.uid, index: 0, tree: { nodes: [{ uid: 'f1', type: 'fill', name: '', parent: root.uid, children: [], props: {}, rules: [], data: { fills } }] } }]);
    expect(emptyPourOps(p.doc, ['F.Cu', 'In1.Cu', 'In2.Cu', 'B.Cu'])).toEqual([{ op: 'setData', uid: 'f1', key: 'fills', value: { 'In1.Cu': [2] } }]);
  });
});

describe('the DRC finds what is not visible on the board', () => {
  it('an open connection names its two pads; a net that goes a long way round is a warning', async () => {
    const p = newProject('found');
    for (let i = 0; i < 2; i++) await runTool(p, 'add_part', { kind: 'resistor', value: '1k', x: i * 20, y: 0 });
    await net(p, 'A', 'R1.1', 'R2.1');
    await board(p, [{ ref: 'R1', x: 106, y: 103 }, { ref: 'R2', x: 110, y: 103 }]);
    const of = (kind: string) => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.kind === kind);
    const v = of('unrouted')[0]!;
    expect(v.message).toMatch(/R1\.1/);
    expect(v.message).toMatch(/R2\.1/);
    expect([...v.uids].sort()).toEqual([pad(p, 'R1.1').uid, pad(p, 'R2.1').uid].sort());
    const [a, b] = ['R1.1', 'R2.1'].map((x) => padGeom(p.doc, p.engine, pad(p, x), p.copper)!.center) as [{ x: number; y: number }, { x: number; y: number }];
    const draw = (pts: { x: number; y: number }[]) => {
      const parent = [...p.doc.nodes.values()].find((n) => n.type === 'net' && n.name === 'A')!.uid;
      p.history.apply('Draw', pts.slice(1).map((q, i) => ({ op: 'add' as const, parent, index: 0, tree: { nodes: [{ uid: `t${pts.length}${i}`, type: 'trace' as const, name: '', parent, children: [], props: {}, rules: [{ name: 'start', value: pts[i]! }, { name: 'end', value: q }, { name: 'layer', value: 'F.Cu' }] }] } })));
      p.engine.recompute();
    };
    draw([a, { x: a.x, y: 116 }, { x: b.x, y: 116 }, b]);
    expect(of('unrouted')).toEqual([]);
    expect(of('detour').map((x) => x.severity)).toEqual(['warning']);
    await runTool(p, 'autoroute', {});
    for (const n of [...p.doc.nodes.values()].filter((x) => x.type === 'trace')) p.history.apply('Off', [{ op: 'remove', uid: n.uid }]);
    p.engine.recompute();
    draw([a, b]);
    expect(of('detour')).toEqual([]);
  });
});

describe('decisions a person sees at once', () => {
  it('a text under a part is reported and moved to a free spot; the part\'s own texts are not its business', async () => {
    const p = newProject('texts');
    await runTool(p, 'add_part', { kind: 'connector', pins: 4, x: 0, y: 0 });
    await net(p, 'A', 'J1.1');
    await board(p, [{ ref: 'J1', x: 115, y: 110 }]);
    const root = [...p.doc.nodes.values()].find((n) => !n.parent)!;
    p.history.apply('Text', [{ op: 'add', parent: root.uid, index: 0, tree: { nodes: [{ uid: 'label', type: 'text', name: '', parent: root.uid, children: [], props: {}, rules: [{ name: 'text', value: 'BATTERY' }, { name: 'position', value: { x: 115, y: 110 } }, { name: 'layer', value: 'F.SilkS' }] }] } }]);
    p.engine.recompute();
    const hidden = () => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.kind === 'textUnderPart');
    expect(hidden().map((v) => v.message)).toEqual([expect.stringMatching(/"BATTERY" lies under J1/)]);
    const r = (await runTool(p, 'tidy_texts', {})) as { moved: { text: string }[]; noRoom: string[] };
    expect([r.moved.map((m) => m.text), r.noRoom]).toEqual([['BATTERY'], []]);
    expect(hidden()).toEqual([]);
    expect(runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.kind === 'silkOverPad')).toEqual([]);
  });

  it('a resistor lying the wrong way is measured, with the angle that is better', async () => {
    const p = newProject('turn');
    for (let i = 0; i < 3; i++) await runTool(p, 'add_part', { kind: 'resistor', value: '1k', x: i * 20, y: 0 });
    await net(p, 'A', 'R1.1', 'R2.1');
    await net(p, 'B', 'R1.2', 'R3.1');
    // R2 is to the right of R1 and R3 to its left: pad 1 of R1 faces away from R2.
    await board(p, [{ ref: 'R1', x: 115, y: 110 }, { ref: 'R2', x: 124, y: 110 }, { ref: 'R3', x: 106, y: 110 }]);
    const turn = () => measurePlacement(p.doc, p.engine, p.copper).measurements.filter((m) => m.measure === 'turn' && m.what.startsWith('R1 '));
    expect(turn()).toHaveLength(1);
    expect(turn()[0]!.note).toMatch(/^at 180°/);
    await runTool(p, 'move_part', { ref: 'R1', x: 115, y: 110, rotation: 180 });
    expect(turn()).toEqual([]);
  });

  it('a fuse says how wide its path is; a resistor on that path hangs on by a thin branch', async () => {
    const p = newProject('width');
    await runTool(p, 'add_part', { kind: 'connector', pins: 2, x: 0, y: 0 });
    await runTool(p, 'add_part', { kind: 'resistor', value: '2A / 16V', x: 20, y: 0, ref: 'F1' });
    await runTool(p, 'add_part', { kind: 'resistor', value: '100k', x: 40, y: 0, ref: 'R1' });
    await net(p, 'BAT', 'J1.1', 'F1.1', 'R1.1');
    await board(p, [{ ref: 'J1', x: 106, y: 110 }, { ref: 'F1', x: 124, y: 110 }, { ref: 'R1', x: 115, y: 104 }]);
    const s = netSignals(p.doc).find((x) => x.net === 'BAT')!;
    expect([s.current, s.currentFrom]).toEqual([2, 'fuse F1 2A']);
    await runTool(p, 'classify_nets', { apply: true });
    await runTool(p, 'autoroute', {});
    expect(open(p, 'BAT')).toBe(0);
    const widths = new Set([...p.doc.nodes.values()].filter((n) => n.type === 'trace').map((n) => Number(p.engine.get(n.uid, 'traceWidth')!.value)));
    expect(widths.has(0.8)).toBe(true);
    expect(widths.has(0.25)).toBe(true);
    const thin = () => reviewDesign(p.doc, p.engine, p.copper).findings.filter((f) => f.key.startsWith('supply-width'));
    expect(thin()).toEqual([]);
    for (const n of [...p.doc.nodes.values()].filter((x) => x.type === 'trace')) p.history.apply('Thin', [{ op: 'setRule', uid: n.uid, name: 'traceWidth', decl: { name: 'traceWidth', value: 0.25 } }]);
    p.engine.recompute();
    // Also where the thin way leads through the pad of the resistor.
    expect(thin()[0]!.text).toMatch(/2 A needs \(fuse F1 2A\)/);
  });
});
