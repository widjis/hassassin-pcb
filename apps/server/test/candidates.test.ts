/**
 * A5 (docs/06-agent-plugins.md): candidates from the requirements. The three example blocks of the
 * acceptance (3.3 V regulator for 300 mA, USB-C ESD protection, I²C humidity sensor) against a made-up
 * Mouser (fictional parts in Mouser's format; Mouser's terms forbid recording its data), through the plugin's
 * find_candidates. Every listed value meets the hard needs; changing a need changes the list; needs the data
 * does not state are marked unchecked, never assumed.
 */
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkNeed, keywordFor, parseQuantities, rankCandidates, type Candidate, type CandidatePart } from '@hassassin/core';
import { McpClient } from '../src/plugins.ts';

const PLUGIN = join(import.meta.dirname, '..', '..', '..', 'plugins', 'mouser', 'server.ts');

/** A made-up part in Mouser's format. */
const mp = (mpn: string, attrs: Record<string, string>, over: Record<string, unknown> = {}) => ({
  ManufacturerPartNumber: mpn,
  Manufacturer: 'Test Semi',
  Description: 'Test part',
  MouserPartNumber: `999-${mpn}`,
  AvailabilityInStock: '5000',
  Min: '1',
  Mult: '1',
  DataSheetUrl: `https://example.com/ds/${mpn}.pdf`,
  ProductDetailUrl: `https://example.com/p/${mpn}`,
  ProductAttributes: Object.entries(attrs).map(([AttributeName, AttributeValue]) => ({ AttributeName, AttributeValue })),
  PriceBreaks: [{ Quantity: 1, Price: '$0.50', Currency: 'USD' }, { Quantity: 100, Price: '$0.30', Currency: 'USD' }],
  ...over,
});
const price = (p1: string, p100: string) => ({ PriceBreaks: [{ Quantity: 1, Price: p1, Currency: 'USD' }, { Quantity: 100, Price: p100, Currency: 'USD' }] });

const LDO = [
  mp('TLDO-A', { 'Output Voltage': '3.3 V', 'Output Current': '500 mA', 'Input Voltage, Max': '6 V', 'Minimum Operating Temperature': '- 40 C', 'Maximum Operating Temperature': '+ 125 C', 'Package / Case': 'SOT-23-5' }, price('$0.40', '$0.20')),
  mp('TLDO-B', { 'Output Voltage': '3.3 V', 'Output Current': '200 mA', 'Input Voltage, Max': '6 V', 'Package / Case': 'SOT-23-5' }),
  mp('TLDO-C', { 'Output Voltage': '1.8 V', 'Output Current': '500 mA', 'Input Voltage, Max': '6 V', 'Package / Case': 'SOT-23-5' }),
  // Temperatures not given: kept, marked unchecked.
  mp('TLDO-D', { 'Output Voltage': '3.3 V', 'Output Current': '300 mA', 'Input Voltage, Max': '16 V', 'Package / Case': 'SOT-89-3' }, price('$0.60', '$0.35')),
  mp('TLDO-E', { 'Output Voltage': '3.3 V', 'Output Current': '1 A', 'Input Voltage, Max': '6 V', 'Package / Case': 'SOT-223' }, { LifecycleStatus: 'Obsolete' }),
  mp('TLDO-F', { 'Output Voltage': '3.3 V', 'Output Current': '500 mA', 'Input Voltage, Max': '40 V', 'Minimum Operating Temperature': '- 40 C', 'Maximum Operating Temperature': '+ 125 C', 'Package / Case': 'SOIC-8' }, price('$1.10', '$0.80')),
  // Output current only in the description (one current, so it can be read there).
  mp('TLDO-G', { 'Output Voltage': '3.3 V', 'Input Voltage, Max': '5.5 V', 'Package / Case': 'SOT-23-5' }, { Description: 'LDO Voltage Regulators 3.3V 300mA low IQ' }),
];
const ESD = [
  mp('TESD-1', { 'Vrwm - Reverse Working Voltage': '5 V', 'Ct - Capacitance': '0.5 pF', 'Number of Channels': '4 Channel', 'Package / Case': 'SOT-23-6' }),
  mp('TESD-2', { 'Vrwm - Reverse Working Voltage': '3.3 V', 'Ct - Capacitance': '0.4 pF', 'Number of Channels': '4 Channel', 'Package / Case': 'SOT-23-6' }),
  mp('TESD-3', { 'Vrwm - Reverse Working Voltage': '5 V', 'Ct - Capacitance': '12 pF', 'Number of Channels': '2 Channel', 'Package / Case': 'SOD-323' }),
  mp('TESD-4', { 'Vrwm - Reverse Working Voltage': '5.5 V', 'Ct - Capacitance': '0.3 pF', 'Number of Channels': '2 Channel', 'Package / Case': 'DSBGA-4' }),
  mp('TESD-5', { 'Vrwm - Reverse Working Voltage': '5 V', 'Ct - Capacitance': '0.8 pF', 'Number of Channels': '2 Channel', 'Package / Case': 'SOT-23-3' }, { AvailabilityInStock: '20' }),
];
const RH = [
  mp('TRH-1', { 'Interface Type': 'I2C', 'Accuracy - Humidity': '+/- 2 %RH', 'Supply Voltage - Min': '1.08 V', 'Supply Voltage - Max': '3.6 V', 'Minimum Operating Temperature': '- 40 C', 'Maximum Operating Temperature': '+ 125 C', 'Package / Case': 'DFN-4' }),
  mp('TRH-2', { 'Interface Type': 'Analog', 'Accuracy - Humidity': '+/- 3 %RH', 'Supply Voltage - Min': '2.3 V', 'Supply Voltage - Max': '5.5 V', 'Package / Case': 'SIP-3' }),
  mp('TRH-3', { 'Interface Type': 'I2C', 'Accuracy - Humidity': '+/- 4.5 %RH', 'Supply Voltage - Min': '1.71 V', 'Supply Voltage - Max': '3.6 V', 'Package / Case': 'LGA-6' }),
  // Accuracy not stated, interface only in the description.
  mp('TRH-4', { 'Supply Voltage - Min': '1.8 V', 'Supply Voltage - Max': '3.6 V', 'Minimum Operating Temperature': '- 40 C', 'Maximum Operating Temperature': '+ 85 C', 'Package / Case': 'DFN-6' }, { Description: 'Humidity sensor digital I2C output' }),
  mp('TRH-5', { 'Interface Type': 'I2C', 'Accuracy - Humidity': '+/- 1.5 %RH', 'Supply Voltage - Min': '3.6 V', 'Supply Voltage - Max': '5.5 V', 'Package / Case': 'DFN-4' }),
];

let fake: Server;
let base = '';
const keywords: string[] = [];
beforeAll(async () => {
  fake = createServer((req, res) => {
    let s = '';
    req.on('data', (d) => (s += d));
    req.on('end', () => {
      const kw = String(JSON.parse(s || '{}').SearchByKeywordRequest?.keyword ?? '');
      keywords.push(kw);
      const parts = /ldo|regulator/i.test(kw) ? LDO : /esd/i.test(kw) ? ESD : /humidity/i.test(kw) ? RH : [];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ Errors: [], SearchResults: { NumberOfResult: parts.length, Parts: parts } }));
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(fake.address() as { port: number }).port}`;
});
afterAll(() => fake.close());

const find = async (args: Record<string, unknown>) => {
  const c = new McpClient(process.execPath, [PLUGIN], { MOUSER_ENDPOINT: base, MOUSER_API_KEY: 'test-key' });
  try {
    await c.start();
    const r = await c.callTool('find_candidates', args);
    if (r.isError) throw new Error(r.text);
    return JSON.parse(r.text) as { keyword: string; needs: string[]; considered: number; dropped: number; droppedBy: Record<string, number>; candidates: Candidate[]; note?: string };
  } finally {
    c.close();
  }
};
const mpns = (r: { candidates: Candidate[] }) => r.candidates.map((c) => c.mpn);
/** Every need a candidate lists as checked must be met; nothing hard may be failed. */
const allMet = (r: { candidates: Candidate[] }) => {
  for (const c of r.candidates) for (const n of c.needs) expect(n.status === 'met' || n.status === 'unchecked' || !n.hard, `${c.mpn}: ${n.need} = ${n.value}`).toBe(true);
};

describe('reading values (A5)', () => {
  it('parses quantities with units and prefixes', () => {
    expect(parseQuantities('3.3 V', 'V')).toEqual([3.3]);
    expect(parseQuantities('500 mA', 'A')).toEqual([0.5]);
    expect(parseQuantities('- 40 C', 'C')).toEqual([-40]);
    expect(parseQuantities('+125 °C', 'C')).toEqual([125]);
    expect(parseQuantities('0.5 pF', 'F')[0]).toBeCloseTo(0.5e-12);
    expect(parseQuantities('1.4 V to 6 V', 'V')).toEqual([1.4, 6]);
  });
  it('a value the data does not state is unchecked, an ambiguous description is not read', () => {
    const p: CandidatePart = { source: 'Mouser Electronics', mpn: 'X', manufacturer: 'M', description: 'LDO 3.3V 500mA, 1uA IQ', parameters: {}, package: null, lifecycle: null, stock: null, priceBreaks: [], datasheetUrl: null, productUrl: null };
    expect(checkNeed(p, { param: 'output_current', op: 'at_least', value: 0.3 })).toMatchObject({ status: 'met', value: '500 mA', from: 'Mouser Electronics description' });
    // The output voltage is never read from a description (input and output voltages look alike).
    expect(checkNeed(p, { param: 'output_voltage', op: 'equals', value: 3.3 }).status).toBe('unchecked');
    expect(checkNeed({ ...p, description: 'LDO 3.3V 500mA 50mA' }, { param: 'output_current', op: 'at_least', value: 0.3 }).status).toBe('unchecked');
    expect(checkNeed({ ...p, parameters: { 'Output Voltage': '1.2 V to 5 V Adj' } }, { param: 'output_voltage', op: 'equals', value: 3.3 }).status).toBe('met');
  });
  it('builds search words from the block and its needs', () => {
    expect(keywordFor('3.3 V LDO regulator', [{ param: 'output_voltage', op: 'equals', value: 3.3 }, { param: 'output_current', op: 'at_least', value: 0.3 }])).toBe('LDO regulator 3.3V 300mA');
    expect(keywordFor('USB-C ESD protection', [])).toBe('USB ESD protection');
    expect(keywordFor('humidity sensor', [{ param: 'interface', op: 'includes', value: 'I2C' }])).toBe('humidity sensor I2C');
  });
});

describe('find_candidates for the three example blocks (A5)', () => {
  const ldoNeeds = [
    { param: 'output_voltage', op: 'equals', value: 3.3 },
    { param: 'output_current', op: 'at_least', value: 0.3 },
    { param: 'input_voltage_max', op: 'at_least', value: 5.5 },
    { param: 'temperature', op: 'covers', value: [-20, 70] },
  ];

  it('3.3 V regulator for 300 mA: hard needs met on every listed value, inactive parts out, unchecked marked', async () => {
    const r = await find({ block: '3.3 V LDO regulator', needs: ldoNeeds, quantity: 100 });
    expect(r.keyword).toBe('LDO regulator 3.3V 300mA');
    expect(r.needs).toEqual(['output voltage = 3.3 V', 'output current ≥ 300 mA', 'maximum input voltage ≥ 5.5 V', 'operating temperature covers -20 °C … 70 °C']);
    expect(mpns(r).sort()).toEqual(['TLDO-A', 'TLDO-D', 'TLDO-F', 'TLDO-G']);
    allMet(r);
    expect(r.droppedBy).toMatchObject({ 'output current ≥ 300 mA': 1, 'output voltage = 3.3 V': 1, lifecycle: 1 });
    // The cheapest at 100 pcs with every need checked comes first.
    expect(r.candidates[0]!.mpn).toBe('TLDO-A');
    expect(r.candidates[0]).toMatchObject({ unitPrice: 0.2, totalPrice: 20, currency: 'USD', unchecked: [] });
    const a = r.candidates[0]!.needs.find((n) => n.need.startsWith('output voltage'))!;
    expect(a).toMatchObject({ status: 'met', value: '3.3 V', from: 'Mouser Electronics parameter "Output Voltage"' });
    const d = r.candidates.find((c) => c.mpn === 'TLDO-D')!;
    expect(d.unchecked).toEqual(['operating temperature covers -20 °C … 70 °C']);
    expect(r.note).toMatch(/check them in the datasheet/);
    const g = r.candidates.find((c) => c.mpn === 'TLDO-G')!;
    expect(g.needs.find((n) => n.need.startsWith('output current'))).toMatchObject({ status: 'met', from: 'Mouser Electronics description' });
  });

  it('changing a need changes the list: 24 V input leaves only the 40 V part', async () => {
    const r = await find({ block: '3.3 V LDO regulator', needs: ldoNeeds.map((n) => (n.param === 'input_voltage_max' ? { ...n, value: 24 } : n)), quantity: 100 });
    expect(mpns(r)).toEqual(['TLDO-F']);
    allMet(r);
    expect(r.droppedBy['maximum input voltage ≥ 24 V']).toBe(6);
  });

  it('USB-C ESD protection: working voltage, capacitance, channels; the project\'s avoided packages and stock', async () => {
    const needs = [
      { param: 'working_voltage', op: 'at_least', value: 5 },
      { param: 'capacitance', op: 'at_most', value: 1e-12 },
      { param: 'channels', op: 'at_least', value: 2 },
    ];
    const r = await find({ block: 'USB-C ESD protection', needs, quantity: 50, need_stock: true, avoid_packages: ['BGA'] });
    expect(mpns(r)).toEqual(['TESD-1']);
    allMet(r);
    expect(r.droppedBy).toMatchObject({ 'working voltage ≥ 5 V': 1, 'capacitance ≤ 1 pF': 1, 'avoided package': 1, stock: 1 });
    // Without the stock need the low-stock part comes back, ranked below the one in stock.
    const r2 = await find({ block: 'USB-C ESD protection', needs, quantity: 50, avoid_packages: ['BGA'] });
    expect(mpns(r2)).toEqual(['TESD-1', 'TESD-5']);
  });

  it('I²C humidity sensor: interface, accuracy, supply and temperature', async () => {
    const needs = [
      { param: 'interface', op: 'includes', value: 'I2C' },
      { param: 'humidity_accuracy', op: 'at_most', value: 3 },
      { param: 'supply_voltage', op: 'covers', value: [3.3, 3.3] },
      { param: 'temperature', op: 'covers', value: [-20, 70] },
    ];
    const r = await find({ block: 'I2C humidity sensor', needs, quantity: 10, prefer_manufacturers: ['Test Semi'] });
    expect(mpns(r)).toEqual(['TRH-1', 'TRH-4']);
    allMet(r);
    expect(r.candidates[1]!.unchecked).toEqual(['humidity accuracy ≤ 3%']);
    expect(r.candidates[1]!.needs[0]).toMatchObject({ status: 'met', value: 'I2C', from: 'Mouser Electronics description' });
    expect(r.droppedBy).toMatchObject({ 'interface includes I2C': 1, 'humidity accuracy ≤ 3%': 1, 'supply voltage covers 3.3 V … 3.3 V': 1 });
    // A soft need ranks instead of dropping.
    const soft = await find({ block: 'I2C humidity sensor', needs: needs.map((n) => (n.param === 'humidity_accuracy' ? { ...n, hard: false } : n)), quantity: 10 });
    expect(mpns(soft)).toContain('TRH-3');
  });

  it('ranking follows the priorities: reuse of a part already in the design', () => {
    const part = (mpn: string, price: number): CandidatePart => ({ source: 'S', mpn, manufacturer: 'M', description: '', parameters: { 'Package / Case': 'SOT-23-5' }, package: 'SOT-23-5', lifecycle: null, stock: 10000, priceBreaks: [{ qty: 1, price, currency: 'USD' }], datasheetUrl: 'x', productUrl: null });
    const parts = [part('CHEAP', 0.1), part('REUSED', 0.2)];
    expect(rankCandidates(parts, [], { quantity: 10 }).candidates[0]!.mpn).toBe('CHEAP');
    const r = rankCandidates(parts, [], { quantity: 10, inDesign: { mpns: ['REUSED'] }, priorities: { reuse: 3 } });
    expect(r.candidates[0]).toMatchObject({ mpn: 'REUSED', why: expect.arrayContaining(['already in the design']) });
    // Passives smaller than the project allows are dropped.
    const small = rankCandidates([{ ...part('R0201', 0.01), parameters: { 'Package / Case': '0201 (0603 metric)' } }, part('OK', 0.02)], [], { quantity: 10, smallestPackage: '0402' });
    expect(small.candidates.map((c) => c.mpn)).toEqual(['OK']);
  });
});
