/**
 * A9 (docs/06-agent-plugins.md): deterministic checks of a datasheet form. A correct SOIC-8 form passes every
 * check; each check has a case that fails it (the acceptance names a wrong pin count, a duplicated number, a
 * land pattern 0.2 mm off and a pin type at odds with its name).
 */
import { describe, expect, it } from 'vitest';
import { generateFootprint, type FootprintSpec } from '@hassassin/core';
import { checkPartData, newProject, pinsOfPackageName, readPartData, runTool, type PartData } from '@hassassin/tools';

const PINS = [['1', 'OUTA', 'output'], ['2', 'INA-', 'input'], ['3', 'INA+', 'input'], ['4', 'GND', 'power_in'], ['5', 'INB+', 'input'], ['6', 'INB-', 'input'], ['7', 'OUTB', 'output'], ['8', 'VCC', 'power_in']];
const INPUT = {
  mpn: 'TST358D',
  datasheet: 'https://example.com/tst358.pdf',
  package: { name: { value: 'SOIC-8', page: 20 }, lead_count: { value: 8, page: 20 }, pitch: { nom: 1.27, page: 20 }, body_width: { min: 3.8, max: 4.0, page: 20 }, body_length: { min: 4.8, max: 5.0, page: 20 }, lead_span: { min: 5.8, max: 6.2, page: 20 }, lead_length: { min: 0.4, max: 1.27, page: 20 }, lead_width: { min: 0.31, max: 0.51, page: 20 } },
  pins: PINS.map(([number, name, type]) => ({ number, name, type, page: 3 })),
  // Exactly what the leads give with create_footprint's gull-wing margins: 1.97 × 0.61, rows 4.93 apart.
  land_pattern: { page: 22, pad_length: 1.97, pad_width: 0.61, row_spacing: 4.93, pitch: 1.27 },
};
const form = (over: Record<string, unknown> = {}): PartData => ({ ...readPartData({ ...INPUT, ...over }, null), state: 'proposed', by: 'agent', at: '', check: { against: 'not available', values: 0, notOnPage: [] } });
const libSoic = (pins = 8): FootprintSpec => generateFootprint({ name: `SOIC-${pins}_3.9x4.9mm_P1.27mm`, family: 'two-row', pins, pitch: 1.27, pad: { length: 1.95, width: 0.6 }, rowSpacing: 4.95 });
const result = (f: PartData, id: string, o = {}) => checkPartData(f, o).find((c) => c.id === id)!;

describe('A9 checks', () => {
  it('a correct form passes every check it can run', () => {
    const checks = checkPartData(form(), { libraryFootprint: libSoic(), distributorPackage: 'SOIC-8' });
    expect(checks.filter((c) => c.result === 'fail')).toEqual([]);
    expect(checks.filter((c) => c.result === 'skipped').map((c) => c.id)).toEqual(['pin-names-agree']);
    expect(checks.map((c) => c.id)).toEqual(['pin-count', 'pin-numbers', 'pin-names-agree', 'supply-ground', 'pin-types', 'footprint-two-paths', 'pitch-standard', 'library-footprint', 'distributor-package', 'pin-pad', 'pad-gap', 'courtyard']);
  });

  it('package names give their pin count', () => {
    expect(pinsOfPackageName('SOT-23-5')).toEqual({ pins: 5, ep: false });
    expect(pinsOfPackageName('SOT-23')).toEqual({ pins: 3, ep: false });
    expect(pinsOfPackageName('QFN-32-1EP')).toEqual({ pins: 32, ep: true });
    expect(pinsOfPackageName('Package_SO:SOIC-8_3.9x4.9mm_P1.27mm')).toEqual({ pins: 8, ep: false });
    expect(pinsOfPackageName('DFN-6-1EP_2x2mm')).toEqual({ pins: 6, ep: true });
  });

  it('fails a wrong pin count', () => {
    const r = result(form({ pins: INPUT.pins.slice(0, 7) }), 'pin-count');
    expect(r).toMatchObject({ result: 'fail', details: ['7 pins (without the exposed pad), but SOIC-8 has 8', '7 pins, but the package drawing (p.20) says 8 leads'] });
    expect(result(form({ package: { ...INPUT.package, name: { value: 'QFN-8-1EP', page: 20 } } }), 'pin-count').details).toContain('QFN-8-1EP has an exposed pad, but the pin table has no pin for it (give its number, e.g. 9, or EP)');
  });

  it('fails a duplicated or missing number', () => {
    const dup = INPUT.pins.map((x) => (x.number === '6' ? { ...x, number: '5' } : x));
    expect(result(form({ pins: dup }), 'pin-numbers')).toMatchObject({ result: 'fail', details: ['pin 5 is listed 2 times in the table on p.3', 'numbers 6 are missing (1…8)'] });
  });

  it('fails names that differ between tables', () => {
    const r = result(form({ pins: [...INPUT.pins, { number: '1', name: 'OUT1', page: 5 }] }), 'pin-names-agree');
    expect(r).toMatchObject({ result: 'fail', details: ['pin 1: OUTA (p.3) vs OUT1 (p.5)'] });
    expect(result(form({ pins: [...INPUT.pins, { number: '8', name: 'V+', page: 5 }] }), 'pin-names-agree').result).toBe('fail');
    expect(result(form({ pins: [...INPUT.pins, { number: '8', name: 'Vcc', page: 5 }] }), 'pin-names-agree').result).toBe('pass');
  });

  it('fails a missing supply or ground', () => {
    const r = result(form({ pins: INPUT.pins.map((x) => (x.name === 'VCC' ? { ...x, name: 'X8' } : x)) }), 'supply-ground');
    expect(r).toMatchObject({ result: 'fail', details: ['no supply pin (VCC, VDD, VIN, IN …)'] });
  });

  it('fails a pin type at odds with its name', () => {
    const r = result(form({ pins: INPUT.pins.map((x) => (x.name === 'VCC' ? { ...x, type: 'output' } : x)) }), 'pin-types');
    expect(r).toMatchObject({ result: 'fail', details: ['pin 8 VCC is output, expected power_in or passive'] });
  });

  it('fails a land pattern 0.2 mm off the leads, within the tolerance passes', () => {
    const r = result(form({ land_pattern: { ...INPUT.land_pattern, pad_length: 2.17 } }), 'footprint-two-paths');
    expect(r).toMatchObject({ result: 'fail', details: ['pad length: 1.97 mm from the leads, 2.17 mm in the land pattern (p.22), 0.2 mm apart'] });
    expect(result(form({ land_pattern: { ...INPUT.land_pattern, pad_length: 2.01 } }), 'footprint-two-paths').result).toBe('pass');
    expect(result(form({ land_pattern: { ...INPUT.land_pattern, row_spacing: 5.13 } }), 'footprint-two-paths').details[0]).toMatch(/row spacing \(pad centres\): 4.93 mm from the leads, 5.13 mm/);
    expect(result(form({ land_pattern: undefined }), 'footprint-two-paths')).toMatchObject({ result: 'skipped', details: ['the datasheet gives no land pattern: only one path'] });
  });

  it('fails a library footprint or a distributor package that disagree', () => {
    expect(result(form(), 'library-footprint', { libraryFootprint: libSoic(14) })).toMatchObject({ result: 'fail', details: ['SOIC-14_3.9x4.9mm_P1.27mm has 14 numbered pads, the form 8 pins'] });
    expect(result(form(), 'distributor-package', { distributorPackage: 'TSSOP-8' })).toMatchObject({ result: 'fail', details: ['the datasheet says SOIC-8, the distributor TSSOP-8'] });
    expect(result(form(), 'distributor-package', { distributorPackage: 'SOIC-14' }).details).toContain("the distributor's SOIC-14 has 14 pins, the form 8");
  });

  it('fails pins without pads, pads too close and a courtyard that misses a pad', () => {
    const odd = INPUT.pins.map((x) => (x.number === '8' ? { ...x, number: 'X8' } : x));
    expect(result(form({ pins: odd }), 'pin-pad').details).toEqual(['pin X8 has no pad', 'pad 8 has no pin']);
    expect(result(form({ land_pattern: { ...INPUT.land_pattern, pad_width: 1.22 } }), 'pad-gap').details[0]).toMatch(/pads 1 and 2 are 0.05 mm apart \(at least 0.1\)/);
    const fp = libSoic();
    const shrunk: FootprintSpec = { ...fp, graphics: fp.graphics.map((g) => (g.kind === 'rect' && g.layer === 'F.CrtYd' ? { ...g, a: { x: -2, y: -2 }, b: { x: 2, y: 2 } } : g)) };
    expect(result(form(), 'courtyard', { footprint: shrunk }).result).toBe('fail');
  });

  it('runs when a form is proposed and again with check_part_data', async () => {
    const p = newProject('t');
    const r = (await runTool(p, 'propose_part_data', { ...INPUT, land_pattern: { ...INPUT.land_pattern, pad_length: 2.17 } })) as { checks: { failed: { check: string }[] } };
    expect(r.checks.failed.map((x) => x.check)).toEqual(['Footprint: leads and land pattern agree']);
    expect(await runTool(p, 'check_part_data', { mpn: 'TST358D', tolerance: 0.25 })).toMatchObject({ failed: [] });
    expect((p.doc.meta['partData:TST358D'] as PartData).checks!.find((c) => c.id === 'footprint-two-paths')!.result).toBe('pass');
    // The same pin in two tables (two pages) is allowed; twice in one table is refused.
    await expect(runTool(p, 'propose_part_data', { ...INPUT, pins: [...INPUT.pins, { number: '1', name: 'OUTA', page: 3 }] })).rejects.toThrow(/listed twice on page 3/);
    expect(await runTool(p, 'propose_part_data', { ...INPUT, pins: [...INPUT.pins, { number: '1', name: 'OUTA', page: 5 }] })).toMatchObject({ state: 'proposed' });
  });
});
