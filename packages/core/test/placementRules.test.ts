/** The placement rulebook (docs/10, E3a): sources, a passing and a failing layout for every limit, and what goes first. */
import { describe, expect, it } from 'vitest';
import { COMPONENT_KINDS, compareJudged, isComponentKind, MEASURES, PLACEMENT_RULES, placementReport, placementSettings, placementSettingsOp, rulesForPart, History, type ComponentKind, type Judged, type Op } from '@hassassin/core';
import { board, CU, two, type PartSpec } from './placementBoard.ts';

type B = ReturnType<typeof board>;
const judged = (b: B) => placementReport(b.doc, b.engine, CU).measurements;
const apply = (b: B, ...ops: Op[]) => new History(b.doc).apply('Settings', ops);
const by = (b: B, rule: string): Judged[] => judged(b).filter((m) => m.verdict?.rule === rule);

const chip = (x: number, more: Partial<PartSpec> = {}): PartSpec => ({ ref: 'U1', at: [x, 20], lib: 'MCU_Test:X', pins: [{ no: '1', at: [0, 0], net: 'VDD', name: 'VDD', type: 'power_in' }, { no: '2', at: [3, 0], net: 'GND', name: 'GND', type: 'power_in' }, { no: '3', at: [0, 4], net: 'XI', name: 'XIN', type: 'input' }, { no: '4', at: [0, 6], net: 'IO', name: 'PA0', type: 'bidirectional' }, { no: '5', at: [3, 6], net: 'D-', name: 'DM', type: 'bidirectional' }], ...more });
const one = (ref: string, at: [number, number], net: string, foot: string): PartSpec => ({ ref, at, foot, pins: [{ no: '1', at: [0, 0], net }] });
const usb = (y: number): PartSpec => ({ ref: 'J1', at: [2, 20], foot: 'Connector_USB:USB_X', pins: [{ no: '1', at: [0, 0], net: 'D+' }, { no: '2', at: [0, y], net: 'D-' }] });

/** For every rule with a limit: a layout just inside it and one just outside. */
const LAYOUTS: Record<string, [good: PartSpec[], bad: PartSpec[]]> = {
  // Capacitor pad edge at x + 1.5, pin edge at 29.5: gaps 5 and 5.1.
  decoupling: [[chip(30), two('C1', [23, 20], '100n', 'GND', 'VDD')], [chip(30), two('C1', [22.9, 20], '100n', 'GND', 'VDD')]],
  'gate-supply': [[chip(30, { lib: 'Driver_FET:X' }), two('C1', [27, 20], '100n', 'GND', 'VDD')], [chip(30, { lib: 'Driver_FET:X' }), two('C1', [26.9, 20], '100n', 'GND', 'VDD')]],
  // Body from x - 1.5.
  'ceramic-stress': [[two('C1', [6.5, 20], '100n', 'A', 'B')], [two('C1', [6.4, 20], '100n', 'A', 'B')]],
  // Crystal pad edge x + 0.5 to 29.5.
  'crystal-near': [[chip(30), one('Y1', [17, 24], 'XI', 'Crystal:X')], [chip(30), one('Y1', [16.9, 24], 'XI', 'Crystal:X')]],
  // Protection pad 9–10: 7 from the connector (edge 2.0) ... chip at 7 or nearer.
  'esd-first': [
    [one('J1', [5, 26], 'IO', 'Connector_Test:X'), two('D1', [14, 26], 'X', 'IO', 'GND', { lib: 'Power_Protection:X' }), chip(21)],
    [one('J1', [5, 26], 'IO', 'Connector_Test:X'), two('D1', [14, 26], 'X', 'IO', 'GND', { lib: 'Power_Protection:X' }), chip(20.8)],
  ],
  'usb-match': [
    [usb(6), one('TP1', [12, 20], 'D+', 'TestPoint:X'), one('TP2', [15.8, 26], 'D-', 'TestPoint:X')],
    [usb(6), one('TP1', [12, 20], 'D+', 'TestPoint:X'), one('TP2', [15.9, 26], 'D-', 'TestPoint:X')],
  ],
  'antenna-edge': [[one('U9', [30, 1], 'A', 'RF_Module:X')], [one('U9', [30, 1.1], 'A', 'RF_Module:X')]],
  // Q1 body to 11.5; sensor from x - 0.5.
  'sensor-heat': [
    [two('Q1', [10, 20], 'X', 'A', 'B', { props: { PowerLoss: 1 } }), one('U8', [19.6, 20], 'S', 'Sensor_Temperature:X')],
    [two('Q1', [10, 20], 'X', 'A', 'B', { props: { PowerLoss: 1 } }), one('U8', [19.5, 20], 'S', 'Sensor_Temperature:X')],
  ],
};

describe('placement rulebook', () => {
  it('every rule has kinds, words and an opened source', () => {
    expect(new Set(PLACEMENT_RULES.map((r) => r.id)).size).toBe(PLACEMENT_RULES.length);
    for (const r of PLACEMENT_RULES) {
      expect(r.sources.length, r.id).toBeGreaterThan(0);
      for (const s of r.sources) expect(s.title.length > 5 && s.at.length > 3 && /^https:\/\//.test(s.url), r.id).toBe(true);
      for (const k of r.kinds ?? []) expect(isComponentKind(k), `${r.id} ${k}`).toBe(true);
      expect(r.rule.length > 20 && r.why.length > 20, r.id).toBe(true);
      if (r.limit !== undefined) expect(r.measure, r.id).toBeDefined();
      if (r.measure) expect(MEASURES[r.measure], r.id).toBeDefined();
    }
    // The kinds the work agreement names all have a rule of their own.
    const need: ComponentKind[] = ['bulk-capacitor', 'decoupling-capacitor', 'linear-regulator', 'switching-regulator', 'crystal', 'microcontroller', 'usb-connector', 'connector', 'esd', 'antenna', 'radio-module', 'analog', 'sensor', 'shunt', 'mosfet', 'gate-driver', 'charger', 'fuse', 'relay', 'mounting-hole'];
    for (const k of need) expect(PLACEMENT_RULES.some((r) => r.kinds?.includes(k)), k).toBe(true);
  });

  it('every limit has a layout that passes and one that fails', () => {
    expect(Object.keys(LAYOUTS).sort()).toEqual(PLACEMENT_RULES.filter((r) => r.limit !== undefined).map((r) => r.id).sort());
    for (const [id, [good, bad]] of Object.entries(LAYOUTS)) {
      expect(by(board([60, 40], good), id).map((m) => m.verdict!.ok), `${id} passes`).toEqual([true]);
      expect(by(board([60, 40], bad), id).map((m) => m.verdict!.ok), `${id} fails`).toEqual([false]);
    }
  });

  it('the more specific limit wins, and the others are named', () => {
    const b = board([60, 40], LAYOUTS.decoupling![0]);
    const u1 = [...b.doc.nodes.values()].find((n) => n.name === 'U1' && n.type === 'element')!.uid;
    const verdict = () => judged(b).find((m) => m.measure === 'decoupling')!;
    expect(verdict().verdict).toMatchObject({ ok: true, limit: 5, level: 'general', source: expect.stringContaining('SLVA959B') });
    apply(b, placementSettingsOp(b.doc, { limits: { decoupling: 4 } }));
    expect(verdict().verdict).toMatchObject({ ok: false, limit: 4, level: 'project' });
    apply(b, placementSettingsOp(b.doc, { own: [{ id: 'a', part: u1, measure: 'decoupling', limit: 6, source: 'X datasheet, page 24', level: 'datasheet' }] }));
    expect(verdict()).toMatchObject({ verdict: { ok: true, limit: 6, level: 'datasheet', source: 'X datasheet, page 24' }, overrides: ['decoupling (project): 4 mm'] });
    expect(rulesForPart(b.doc, { uid: u1, kind: 'microcontroller' }).map((r) => r.level).slice(0, 3)).toEqual(['datasheet', 'project', 'kind']);
    // Switched off, and back to an empty setting.
    apply(b, placementSettingsOp(b.doc, { own: [], limits: {}, off: ['decoupling'] }));
    expect(verdict().verdict).toBeUndefined();
    apply(b, placementSettingsOp(b.doc, { off: [] }));
    expect(b.doc.meta.placementRules ?? null).toBeNull();
    b.doc.meta.placementRules = { off: 'x', limits: { decoupling: 'far' }, own: [{ id: 1 }, null] };
    expect(placementSettings(b.doc)).toEqual({ off: [], limits: {}, own: [] });
  });

  it('an unknown kind gets the general rules only', () => {
    expect(rulesForPart(board([10, 10], []).doc, { kind: 'unknown' }).every((r) => r.level === 'general')).toBe(true);
    expect(Object.keys(COMPONENT_KINDS)).toContain('unknown');
  });

  it('a change says when a limit is broken', () => {
    const at = (b: B) => placementReport(b.doc, b.engine, CU);
    const c = compareJudged(at(board([60, 40], LAYOUTS.decoupling![0])), at(board([60, 40], LAYOUTS.decoupling![1])));
    expect(c.find((x) => x.measure === 'decoupling')).toMatchObject({ change: 'worse', limit: { value: 5, before: true, after: false, rule: 'decoupling' } });
  });
});
