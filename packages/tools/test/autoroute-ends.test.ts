/** Connections the router called made, or gave up on, because of what lies at their ends (docs/10, E5). */
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { computeRatsnest, padGeom, planAutoroute, pointInPolygon, runDrc } from '@hassassin/core';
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
});
