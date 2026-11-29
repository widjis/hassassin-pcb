/**
 * A11 (docs/06-agent-plugins.md): the datasheet benchmark's measures and the gate for automatic proposals.
 * The KiCad libraries are not needed here: the known-good part is a small SOIC-8 built in the test, the
 * same shape the benchmark reads from the library. `apps/cli/bench/datasheets.ts` runs the real set.
 */
import { describe, expect, it } from 'vitest';
import { generateFootprint, type PartDef } from '@hassassin/core';
import {
  automaticFor,
  checkPartData,
  clearedFamilies,
  compareMutations,
  compareWithBaseline,
  familyTable,
  landOf,
  MUTATIONS,
  mutate,
  mutationTable,
  newProject,
  packageFamily,
  sameFunction,
  packageNameOf,
  pinsOfPackageName,
  runTool,
  scoreForm,
  syntheticForm,
  truthOf,
  type PartData,
} from '@hassassin/tools';

const PINS: [string, string, string][] = [['1', 'A0', 'input'], ['2', 'A1', 'input'], ['3', 'A2', 'input'], ['4', 'GND', 'power_in'], ['5', 'SDA', 'bidirectional'], ['6', 'SCL', 'input'], ['7', 'WP', 'input'], ['8', 'VCC', 'power_in']];
const part: PartDef = { id: 'kicad:Memory_EEPROM:TST24C', name: 'TST24C', prefix: 'U', units: [{ graphics: [], pins: PINS.map(([number, name, type]) => ({ number, name, type, at: { x: 0, y: 0 }, angle: 0, length: 2.54 })) }] };
const FP = 'Package_SO:SOIC-8_3.9x4.9mm_P1.27mm';
const fp = generateFootprint({ name: 'SOIC-8_3.9x4.9mm_P1.27mm', family: 'two-row', pins: 8, pitch: 1.27, pad: { length: 1.95, width: 0.6 }, rowSpacing: 4.95 });
const truth = truthOf('TST24C', part, fp, FP);

describe('A11 datasheet benchmark', () => {
  it('names families and package names from footprints', () => {
    expect(packageFamily(FP)).toBe('SOIC/TSSOP');
    expect(packageFamily('Package_DFN_QFN:QFN-32-1EP_5x5mm_P0.5mm_EP3.1x3.1mm')).toBe('QFN/DFN');
    expect(packageFamily('Package_BGA:Texas_DSBGA-6_0.9x1.4mm_Layout2x3_P0.5mm')).toBe('BGA');
    expect(packageFamily('Resistor_SMD:R_0603_1608Metric')).toBe('two-terminal');
    expect(packageFamily('RF_Module:ESP32-WROOM-32')).toBe('module');
    expect(packageFamily('Connector_JST:JST_PH_B2B-PH-K_1x02_P2.00mm_Vertical')).toBe('connector');
    expect(packageFamily('SOT-23-5')).toBe('SOT');
    expect(packageNameOf('Package_DFN_QFN:QFN-32-1EP_5x5mm_P0.5mm_EP3.1x3.1mm')).toBe('QFN-32-1EP');
    expect(packageNameOf('Package_TO_SOT_SMD:SOT-23')).toBe('SOT-23');
    // Module names carry no pin count; small SOT packages do.
    expect(pinsOfPackageName('ESP32-WROOM-32')).toBeNull();
    expect(pinsOfPackageName('SOT-563')).toEqual({ pins: 6, ep: false });
  });

  it('a synthetic form of a known-good part is exact, passes every check, and rests on both footprint paths', () => {
    expect(landOf(truth)).toEqual({ family: 'two-row', pitch: 1.27, padLength: 1.95, padWidth: 0.6, rowSpacing: 4.95 });
    const f = syntheticForm(truth);
    const s = scoreForm(truth, f, 'correct');
    expect(s).toMatchObject({ pinMapExact: true, wrong: false, flagged: false, onePath: false, pads: { built: 'land', diffs: [] } });
    expect(s.pads.maxPosError).toBeLessThanOrEqual(0.001);
    expect(checkPartData(f).find((c) => c.id === 'footprint-two-paths')?.result).toBe('pass');
  });

  it('each mistake makes the form wrong; the checks catch all but the swapped names and the one-path footprint', () => {
    const f = syntheticForm(truth);
    const scores = MUTATIONS.map(({ kind }) => mutate(f, kind)).flatMap((g, i) => (g ? [scoreForm(truth, g, MUTATIONS[i]!.kind)] : []));
    // No exposed pad on a SOIC-8: that mistake does not apply.
    expect(mutate(f, 'no-ep')).toBeNull();
    expect(scores.every((s) => s.wrong)).toBe(true);
    const caught = Object.fromEntries(scores.map((s) => [s.variant, s.flagged]));
    expect(caught).toEqual({ 'swap-names': false, 'drop-pin': true, 'dup-number': true, 'wrong-type': true, 'pad-width': true, 'row-spacing': true, pitch: true, 'span-no-land': false });
    expect(scores.find((s) => s.variant === 'pitch')!.failedChecks).toContain('pitch-standard');
    expect(scores.find((s) => s.variant === 'span-no-land')!.onePath).toBe(true);
    const table = mutationTable(scores);
    expect(table.find((r) => r.kind === 'swap-names')).toMatchObject({ wrong: 1, caught: 0, escaped: 1, escapedOnePath: 0, escapedParts: ['TST24C'] });
    expect(table.find((r) => r.kind === 'span-no-land')).toMatchObject({ escaped: 1, escapedOnePath: 1 });
  });

  it('a recorded form is scored against the library part: pin map, pad errors, A8 values on their pages', () => {
    const f = syntheticForm(truth);
    const read: PartData = { ...f, pins: f.pins.map((p) => (p.number === '6' ? { ...p, name: 'SDA' } : p.number === '5' ? { ...p, name: 'SCL' } : p)) };
    const s = scoreForm(truth, read, 'recorded', { pages: ['', '', 'Pin table: A0 A1 A2 GND SDA SCL WP VCC'] });
    expect(s.pinMapExact).toBe(false);
    expect(s.pinDiffs).toEqual(['pin 5: SCL, library SDA', 'pin 6: SDA, library SCL']);
    expect(s.wrong && !s.flagged).toBe(true);
    // The package values cite pages 1, 20 and 21, which this datasheet text does not hold.
    expect(s.notOnPage).toBeGreaterThan(0);
    const rows = familyTable([s, scoreForm(truth, f, 'recorded')]);
    expect(rows).toEqual([{ family: 'SOIC/TSSOP', parts: 2, pinMapExact: 1, footprintBuilt: 2, maxPosError: 0, maxSizeError: 0, flagged: 0, wrong: 1, wrongPassed: 1, wrongPassedOnePath: 0 }]);
    expect(clearedFamilies(rows)).toEqual([]);
    expect(clearedFamilies(familyTable([scoreForm(truth, f, 'recorded')]), 1)).toEqual(['SOIC/TSSOP']);
    // Too few parts to clear a family by default.
    expect(clearedFamilies(familyTable([scoreForm(truth, f, 'recorded')]))).toEqual([]);
  });

  it('fit mode: the same function under another name is right, another function is wrong', () => {
    for (const [a, b] of [['Gate', 'G'], ['PF0-OSC_IN', 'PF0'], ['VOUT', 'VO'], ['/HOLD or /RESET (IO3)', '~{HOLD}/~{RESET}/IO_{3}'], ['nRST', '~{RST}'], ['VSS_1', 'VSS'], ['3V3', 'VDD'], ['+IN A', '+'], ['PPAD', 'GND']] as [string, string][]) expect(sameFunction(a, b), `${a} / ${b}`).toBe(true);
    for (const [a, b] of [['PB0', 'PC4'], ['SDA', 'SCL'], ['N.C.', 'GND'], ['IO19', 'USB_D-']] as [string, string][]) expect(sameFunction(a, b), `${a} / ${b}`).toBe(false);
    const f = syntheticForm(truth);
    const renamed: PartData = { ...f, pins: f.pins.map((p) => (p.number === '8' ? { ...p, name: 'VDD', type: 'passive' } : p)) };
    expect(scoreForm(truth, renamed, 'recorded', { mode: 'fit' })).toMatchObject({ pinMapExact: true, typeDiffs: ['pin 8 VCC: passive, library power_in'] });
    expect(scoreForm(truth, renamed, 'recorded').pinMapExact).toBe(false);
  });

  it('holds a release when a family got worse than the baseline', () => {
    const base = familyTable([scoreForm(truth, syntheticForm(truth), 'correct')]);
    expect(compareWithBaseline(base, base)).toEqual([]);
    const worse = base.map((r) => ({ ...r, wrongPassed: 1, pinMapExact: 0, maxPosError: 0.2 }));
    expect(compareWithBaseline(worse, base)).toEqual(['SOIC/TSSOP: 1 wrong but passed (was 0)', 'SOIC/TSSOP: pin map exact 0/1 (was 1/1)', 'SOIC/TSSOP: pad position error 0.2 mm (was 0)']);
    expect(compareWithBaseline([], base)).toEqual(['SOIC/TSSOP: not measured in this run']);
    expect(compareMutations([{ kind: 'pitch', escaped: 2 }], [{ kind: 'pitch', escaped: 0 }])).toEqual(['pitch: 2 wrong but passed (was 0)']);
    expect(compareMutations([{ kind: 'pitch', escaped: 0 }], [{ kind: 'pitch', escaped: 0 }])).toEqual([]);
  });

  it('automatic only for a cleared family with every check passed, both paths and the values on their pages', () => {
    const f = syntheticForm(truth);
    const checked: PartData = { ...f, checks: checkPartData(f), check: { against: 'datasheet text', values: 30, notOnPage: [] } };
    expect(automaticFor(checked)).toEqual({ automatic: false, family: 'SOIC/TSSOP', reasons: ['the SOIC/TSSOP family is not cleared by the datasheet benchmark yet'] });
    expect(automaticFor(checked, ['SOIC/TSSOP'])).toEqual({ automatic: true, family: 'SOIC/TSSOP', reasons: [] });
    const onePath = mutate(f, 'span-no-land')!;
    expect(automaticFor({ ...onePath, checks: checkPartData(onePath), check: checked.check }, ['SOIC/TSSOP']).reasons).toEqual(['the footprint rests on one path only (lead dimensions and land pattern not both given)']);
    expect(automaticFor({ ...checked, check: { against: 'not available', values: 0, notOnPage: [] } }, ['SOIC/TSSOP']).reasons).toEqual(['the values were not checked against the datasheet text']);
  });

  it('propose_part_data tells the agent to ask the user while the family is not cleared', async () => {
    const p = newProject('bench');
    const r = (await runTool(p, 'propose_part_data', {
      mpn: 'TST24C',
      datasheet: 'https://example.com/tst24c.pdf',
      package: { name: { value: 'SOIC-8', page: 1 } },
      pins: PINS.map(([number, name, type]) => ({ number, name, type, page: 1 })),
    })) as { automatic: boolean; ask_user?: string };
    expect(r.automatic).toBe(false);
    expect(r.ask_user).toMatch(/^Ask the user to confirm the values before you build the symbol and footprint from this form: the SOIC\/TSSOP family is not cleared/);
  });
});
