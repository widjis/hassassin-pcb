/**
 * Placement measures (docs/10, E3) on made-up layouts: pads are squares of known size at round places, so every
 * value below is worked out by hand in its comment.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { comparePlacement, farads, hullArea, MEASURES, measurePlacement, ohms, partInfos, treeLength, watts, type Doc, type MeasureId, type StyleEngine } from '@hassassin/core';
import { board, CU, two, type PartSpec } from './placementBoard.ts';

const report = (b: { doc: Doc; engine: StyleEngine }) => measurePlacement(b.doc, b.engine, CU);
const only = (b: { doc: Doc; engine: StyleEngine }, id: MeasureId) => report(b).measurements.filter((m) => m.measure === id);

const mcu = (at: [number, number]): PartSpec => ({
  ref: 'U1', at, lib: 'MCU_Test:X', pins: [
    { no: '1', at: [-3, 0], net: 'VDD', name: 'VDD', type: 'power_in' }, { no: '2', at: [3, 0], net: 'GND', name: 'VSS', type: 'power_in' },
    { no: '3', at: [-3, 3], net: 'XI', name: 'XTAL1', type: 'input' }, { no: '4', at: [-3, 6], net: 'XO', name: 'XTAL2', type: 'output' }],
});
const buck = (at: [number, number]): PartSpec => ({
  ref: 'U2', at, lib: 'Regulator_Switching:X', pins: [
    { no: '1', at: [0, 0], net: 'VIN', name: 'VIN', type: 'power_in' }, { no: '2', at: [0, 2], net: 'GND', name: 'GND', type: 'power_in' }, { no: '3', at: [4, 0], net: 'SW', name: 'SW', type: 'power_out' },
    { no: '4', at: [4, 2], net: 'FB', name: 'FB', type: 'input' }, { no: '5', at: [4, 4], net: 'BST', name: 'BOOT', type: 'passive' }],
});

describe('placement measures', () => {
  it('decoupling: pin to pad, edge to edge; the small capacitor counts, the farthest pin decides', () => {
    // Pin 1 at x 17 (edge 16.5); C1 pad 1 at 13 → its edge 13.5: 3 mm. C2 (10 µF) is nearer but bulk.
    const parts = [mcu([20, 20]), two('C1', [12, 20], '100n', 'GND', 'VDD'), two('C2', [14.5, 22], '10u', 'GND', 'VDD')];
    expect(only(board([50, 40], parts), 'decoupling')).toMatchObject([{ value: 3, unit: 'mm', what: 'U1 VDD to C1', objects: [{ name: 'U1.1' }, { name: 'C1.2' }] }]);
    // Without the small one the large one counts: pad at 15.5, 22 → 0.5 mm aside, 1 mm below: hypot(0.5, 1).
    expect(only(board([50, 40], [parts[0]!, parts[2]!]), 'decoupling')[0]!.value).toBeCloseTo(Math.hypot(0.5, 1), 3);
    // On the other side of the board it says so; with no capacitor it is named, not measured.
    expect(only(board([50, 40], [parts[0]!, { ...parts[1]!, back: true }]), 'decoupling')[0]!.note).toMatch(/both sides/);
    const none = report(board([50, 40], [mcu([20, 20])]));
    expect(none.measurements.some((m) => m.measure === 'decoupling')).toBe(false);
    expect(none.notMeasured).toContain('U1: its supply VDD has no ceramic capacitor to ground');
  });

  it('converter: loop area, bootstrap, feedback, sensitive net to switching', () => {
    // U2 at 20,20: VIN 20,20 · GND 20,22 · SW 24,20 · FB 24,22 · BOOT 24,24, all 1 × 1.
    const parts = [buck([20, 20]), two('C1', [17, 21], '10u', 'VIN', 'GND', { pins: [{ no: '1', at: [0, -1], net: 'VIN' }, { no: '2', at: [0, 1], net: 'GND' }] }), two('C2', [28, 24], '100n', 'BST', 'SW'),
      two('R1', [30, 22], '10k', 'FB', 'GND'), two('R2', [33, 22], '30k', 'FB', 'VOUT'), two('L1', [30, 14], '10u', 'SW', 'VOUT')];
    const b = board([60, 40], parts, { VOUT: { netClass: 'power' } });
    // Pads at x 17 and 20, y 20 and 22: a box from 16.5 to 20.5 and 19.5 to 22.5 = 4 × 3.
    expect(only(b, 'hot-loop')).toMatchObject([{ value: 12, unit: 'mm²', what: 'U2 input loop with C1' }]);
    // BOOT edge 24.5 to C2 pad edge 26.5.
    expect(only(b, 'bootstrap')).toMatchObject([{ value: 2 }]);
    // FB edge 24.5; R1 pad 28.5, R2 pad 31.5 (the farther).
    expect(only(b, 'feedback')).toMatchObject([{ value: 7, what: 'U2 FB to R2' }]);
    // FB pads: U2.4, R1.1 (29,22), R2.1 (32,22). Loud: U2.3 (24,20), C2.2 (29,24), L1.1 and body of L1 (y up to 14.5). R1.1 to C2.2: 1 mm.
    expect(only(b, 'sensitive')).toMatchObject([{ value: 1, better: 'higher' }]);
    // The same area when the capacitor lies in line with the pins but far away: it grows with the distance.
    const line = [buck([20, 20]), two('C1', [20, 10], '10u', 'VIN', 'GND', { pins: [{ no: '1', at: [0, 1], net: 'VIN' }, { no: '2', at: [0, -1], net: 'GND' }] })];
    // y from 8.5 to 22.5, 1 wide.
    expect(only(board([60, 40], line), 'hot-loop')[0]!.value).toBe(14);
  });

  it('converter with a diode: the diode belongs to the loop', () => {
    const parts = [buck([20, 20]), two('C1', [30, 21], '10u', 'VOUT', 'GND', { pins: [{ no: '1', at: [0, -1], net: 'VOUT' }, { no: '2', at: [0, 1], net: 'GND' }] }), two('D1', [27, 20], 'SS34', 'SW', 'VOUT')];
    // SW 24,20 · GND 20,22 · D1 26,20 and 28,20 · C1 30,20 and 30,22. Outline: (23.5,19.5) (30.5,19.5) (30.5,22.5) (19.5,22.5) (19.5,21.5).
    // Shoelace by hand: trapezium 19.5–22.5 is 11 × 3 = 33 less the corner triangle (19.5,19.5)(23.5,19.5)(19.5,21.5) = 4 → 29.
    expect(only(board([60, 40], parts), 'hot-loop')).toMatchObject([{ value: 29, what: 'U2 output loop with C1 and D1' }]);
  });

  it('crystal and its load capacitors', () => {
    const parts = [mcu([20, 20]), two('Y1', [10, 24.5], '16MHz', 'XI', 'XO', { pins: [{ no: '1', at: [0, -1.5], net: 'XI' }, { no: '2', at: [0, 1.5], net: 'XO' }] }), two('C1', [7, 23], '18p', 'GND', 'XI'), two('C2', [6, 26], '18p', 'GND', 'XO')];
    const b = board([50, 40], parts);
    // Pins at 17 (edge 16.5), crystal pads at 10 (edge 10.5): 6 on both.
    expect(only(b, 'crystal')).toMatchObject([{ value: 6, what: 'Y1 to U1' }]);
    // C1 pad 2 at 8 (edge 8.5) to 9.5: 1; C2 pad 2 at 7: 2.
    expect(only(b, 'crystal-load').map((m) => m.value).sort()).toEqual([1, 2]);
    expect(partInfos(b.doc).filter((p) => p.kind === 'load-capacitor').map((p) => p.ref)).toEqual(['C1', 'C2']);
  });

  it('heat: only where a loss is stated', () => {
    const parts = [two('Q1', [10, 10], 'X', 'A', 'B', { props: { PowerLoss: '0.8 W' } }), { ref: 'U1', at: [30, 10], lib: 'Sensor_Temperature:X', pins: [{ no: '1', at: [0, 0], net: 'S' }] } as PartSpec, two('C1', [10, 20], '220u', 'V', 'GND', { foot: 'Capacitor_SMD:CP_Elec_6.3x7.7' })];
    const m = only(board([50, 40], parts), 'heat');
    // Q1 body to x 11.5; sensor from 29.5: 18. Down: 10.5 to 19.5: 9.
    expect(m.map((x) => [x.what, x.value])).toEqual([['Q1 (0.8 W) to U1', 18], ['Q1 (0.8 W) to C1', 9]]);
    expect(report(board([50, 40], [{ ...parts[0]!, props: {} }, parts[1]!])).notMeasured.join()).toMatch(/no part states its loss/);
    expect([watts('350 mW'), watts('0,8W'), watts(2), watts('hot')]).toEqual([expect.closeTo(0.35, 9), 0.8, 2, null]);
  });

  it('connectors: distance to the edge, and the way they open', () => {
    const j = (at: [number, number], rot = 0, more: Partial<PartSpec> = {}): PartSpec => ({ ref: 'J1', at, rot, foot: 'Connector_Test:X', pins: [{ no: '1', at: [0, 0], net: 'A' }], body: [-6, -1, 1, 1], ...more });
    // Body from x -6: at 8 it starts at 2. It reaches past its pad to the left, where the edge is.
    const b = board([50, 40], [j([8, 20])]);
    expect(only(b, 'connector-edge')).toMatchObject([{ value: 2 }]);
    expect(only(b, 'connector-facing')).toMatchObject([{ value: 0, note: expect.stringContaining('estimated') }]);
    // Turned round it opens to the board; near the top edge it opens sideways.
    expect(only(board([50, 40], [j([3, 20], 180)]), 'connector-facing')[0]!.value).toBe(180);
    expect(only(board([50, 40], [j([25, 3])]), 'connector-facing')[0]!.value).toBe(90);
    // Over the edge counts as at the edge. A vertical header is not judged; Faces says it when the shape does not.
    expect(only(board([50, 40], [j([4, 20])]), 'connector-edge')[0]!.value).toBe(0);
    expect(only(board([50, 40], [j([8, 20], 0, { body: [-1, -1, 1, 1] })]), 'connector-facing')).toEqual([]);
    expect(only(board([50, 40], [j([8, 20], 90, { body: [-1, -1, 1, 1], props: { Faces: 90 } })]), 'connector-facing')[0]!.value).toBeCloseTo(0, 6);
  });

  it('protection, gates, shunts, stress and radio modules', () => {
    const pin = (ref: string, at: [number, number], net: string, foot: string, more: Partial<PartSpec> = {}): PartSpec => ({ ref, at, foot, pins: [{ no: '1', at: [0, 0], net }], ...more });
    const chip = (at: [number, number], net: string): PartSpec => ({ ref: 'U1', at, lib: 'MCU_Test:X', pins: [{ no: '1', at: [0, 0], net, name: 'PA0', type: 'bidirectional' }, ...[2, 3, 4, 5].map((n) => ({ no: String(n), at: [10, n * 2] as [number, number], net: '' }))] });
    // Connector edge 5.5; D1 pad 8.5–9.5: 3. U1 edge 19.5: 10 from D1. Share 30 %.
    const esd = board([60, 40], [pin('J1', [5, 20], 'IO', 'Connector_Test:X'), two('D1', [10, 20], 'ESD5V', 'IO', 'GND', { lib: 'Power_Protection:X' }), chip([20, 20], 'IO')]);
    expect(only(esd, 'esd')).toMatchObject([{ value: 3, what: 'D1 to J1' }]);
    expect(only(esd, 'esd-share')).toMatchObject([{ value: 30, what: 'D1: J1 against U1' }]);
    // Through a gate resistor: driver output 10.5 to the gate 19.5.
    const drv: PartSpec = { ref: 'U2', at: [10, 10], lib: 'Driver_FET:X', pins: [{ no: '1', at: [0, 0], net: 'OUTA', name: 'OUTA', type: 'output' }] };
    const gate = board([60, 40], [drv, two('R1', [14, 10], '4R7', 'OUTA', 'G1'), { ref: 'Q1', at: [20, 10], lib: 'Transistor_FET:X', pins: [{ no: '1', at: [0, 0], net: 'G1', name: 'G' }, { no: '2', at: [2, 0], net: 'D', name: 'D' }] }]);
    expect(only(gate, 'gate')).toMatchObject([{ value: 9, what: 'U2 to Q1' }]);
    // Shunt pad 11.5 to the sense pin 13.5.
    const amp: PartSpec = { ref: 'U3', at: [14, 10], lib: 'Amplifier_Current:X', pins: [{ no: '1', at: [0, 0], net: 'IS', name: 'IN+', type: 'input' }, ...[2, 3, 4, 5].map((n) => ({ no: String(n), at: [n, 5] as [number, number], net: '' }))] };
    expect(only(board([60, 40], [two('R9', [10, 10], '10m', 'LOAD', 'IS'), amp]), 'shunt')).toMatchObject([{ value: 2, what: 'R9 to U3' }]);
    // C1 body from x 8.5: 8.5 to the edge; H1 ends at 7: 1.5. The nearer one counts. Electrolytic ones are left out.
    const cap = two('C1', [10, 20], '100n', 'A', 'B');
    expect(only(board([60, 40], [cap, two('C2', [30, 20], '100u', 'A', 'B', { foot: 'Capacitor_SMD:CP_Elec_5x5' })]), 'board-stress')).toMatchObject([{ value: 8.5, what: 'C1 to the board edge' }]);
    expect(only(board([60, 40], [cap, pin('H1', [6.5, 20], '', 'MountingHole:X')]), 'board-stress')).toMatchObject([{ value: 1.5, what: 'C1 to H1' }]);
    expect(only(board([60, 40], [pin('U4', [30, 3], 'A', 'RF_Module:X')]), 'antenna-edge')).toMatchObject([{ value: 2.5 }]);
  });

  it('lengths of critical nets, and how a pair differs', () => {
    const p = (ref: string, x: number, y: number, net: string): PartSpec => ({ ref, at: [x, y], pins: [{ no: '1', at: [0, 0], net }] });
    const b = board([50, 40], [p('J1', 0, 0, 'USB_D+'), p('U1', 10, 0, 'USB_D+'), p('U3', 10, 5, 'USB_D+'), p('J2', 0, 10, 'USB_D-'), p('U2', 12, 10, 'USB_D-'), p('R1', 1, 30, 'LED'), p('R2', 9, 30, 'LED')]);
    expect(Object.fromEntries(only(b, 'net-length').map((m) => [m.what, m.value]))).toEqual({ 'USB_D- (diff-pair)': 12, 'USB_D+ (diff-pair)': 15 });
    expect(only(b, 'pair-mismatch')).toMatchObject([{ value: 3 }]);
    expect(treeLength([{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: 3, y: 5 }])).toBe(6);
    expect(hullArea([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }, { x: 2, y: 1 }])).toBe(12);
  });

  it('room round fine-pitch parts, between blocks, and how full the board is', () => {
    const fine: PartSpec = { ref: 'U1', at: [20, 20], sheet: 'A', pins: [0, 1, 2, 3, 4, 5].map((i) => ({ no: String(i + 1), at: [i * 0.5, 0], net: '', size: 0.25 })) };
    const b = board([50, 40], [fine, two('R1', [26, 20], '1k', 'A', 'B', { sheet: 'A' }), two('R2', [40, 20], '1k', 'A', 'B', { sheet: 'B' }), two('R3', [21, 21], '1k', 'A', 'B', { sheet: 'B', back: true })]);
    // U1 ends at 22.625; R1 starts at 24.5. R1 ends at 27.5; R2 starts at 38.5.
    expect(only(b, 'room')).toMatchObject([{ value: 1.875, what: 'U1 to R1' }]);
    expect(only(b, 'block-gap')).toMatchObject([{ value: 11, what: 'sheet A to sheet B' }]);
    // Top: 2.75 × 0.25 + 2 × 3 × 1 = 6.6875 of 2000 mm²; bottom: 3.
    expect(only(b, 'board-fill').map((m) => m.value)).toEqual([0.334, 0.15]);
  });

  it('a move reports exactly the measures it changes', () => {
    const parts = (x: number): PartSpec[] => [mcu([20, 20]), two('C1', [x, 20], '100n', 'GND', 'VDD'), { ref: 'J1', at: [5, 35], foot: 'Connector_Test:X', pins: [{ no: '1', at: [0, 0], net: 'VDD' }] }];
    const before = report(board([50, 40], parts(12)));
    const change = comparePlacement(before, report(board([50, 40], parts(14))));
    expect(change.map(({ measure, before: a, after, change: c }) => [measure, a, after, c])).toEqual([['decoupling', 3, 1, 'better'], ['board-stress', 10.5, 12.5, 'better']]);
    expect(comparePlacement(before, before)).toEqual([]);
    expect(comparePlacement(before, report(board([50, 40], parts(12).filter((p) => p.ref !== 'J1')))).map((c) => [c.measure, c.change])).toEqual([['board-fill', 'better'], ['connector-edge', 'gone']]);
  });

  it('reads values as people write them', () => {
    expect(['100n 50V', '4u7', '0.1uF', '10u / 16V X7R', '22pF', 'DNP'].map(farads)).toEqual([1e-7, 4.7e-6, 1e-7, 1e-5, 2.2e-11, null].map((x) => (x === null ? null : expect.closeTo(x, 15))));
    expect(['4k7', '4.70k / 1%', '10m', 'R010', '100R', '0.05', '1M'].map(ohms)).toEqual([4700, 4700, 0.01, 0.01, 100, 0.05, 1e6].map((x) => expect.closeTo(x, 6)));
  });
});

it('the work agreement has the same definitions', () => {
  const doc = readFileSync(new URL('../../../docs/10-agent-eyes.md', import.meta.url), 'utf8');
  for (const m of Object.values(MEASURES)) expect(doc).toContain(`| ${m.title} | ${m.unit} | ${m.better} | ${m.definition} |`);
});
