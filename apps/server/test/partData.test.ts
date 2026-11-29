/**
 * A8 (docs/06-agent-plugins.md): the datasheet form. Every value carries its page; values are checked against
 * the stored datasheet's text and those not on their page are listed; the form is kept with the part as a
 * proposal. Page texts here are made up in the shape the datasheets plugin stores them.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toFile } from '@hassassin/core';
import { checkAgainstText, newProject, numbersOn, partDataKey, readPartData, runTool, type AgentParams, type ModelCall, type PartData } from '@hassassin/tools';
import { startServer } from '../src/server.ts';

const SHA = 'ab'.repeat(32);
const PAGES = [
  'XYZ733 300-mA Low-Dropout Regulator. 1 Features: input 1.45 V to 5.5 V.',
  '6 Pin Configuration and Functions. Table 6-1. Pin Functions. NAME PIN I/O DESCRIPTION IN 1 I Input supply GND 2 — Ground EN 3 I Enable NC 4 — No connect OUT 5 O Regulated output',
  '7.1 Absolute Maximum Ratings. Voltage IN −0.3 6.0 V; EN −0.3 6.0 V. Operating junction temperature TJ −40 150 °C. 7.3 Recommended Operating Conditions VIN 1.45 5.5 V; IOUT 0 300 mA',
  'DBV (SOT-23-5) package outline. A 0.90 1.45; E 2.60 3.00; E1 1.45 1.75; D 2.75 3.05; e 0.95 BSC; b 0.30 0.50; L 0.30 0.60 mm',
  'Example board layout (DBV0005A). Land pattern: pad 1.10 × 0.60, pitch 0.95, rows 2.60 apart.',
];

const FORM = {
  mpn: 'XYZ73333DBVR',
  manufacturer: 'Test Semi',
  datasheet_sha256: SHA,
  package: { name: { value: 'SOT-23-5', page: 4 }, lead_count: { value: 5, page: 4 }, pitch: { nom: 0.95, page: 4 }, body_width: { min: 1.45, max: 1.75, page: 4 }, body_length: { min: 2.75, max: 3.05, page: 4 }, lead_span: { min: 2.6, max: 3.0, page: 4 }, lead_width: { min: 0.3, max: 0.5, page: 4 }, lead_length: { min: 0.3, max: 0.6, page: 4 } },
  pins: [
    { number: '1', name: 'IN', type: 'power_in', page: 2 },
    { number: '2', name: 'GND', type: 'power_in', page: 2 },
    { number: '3', name: 'EN', type: 'input', page: 2 },
    { number: '4', name: 'NC', type: 'no_connect', page: 2 },
    { number: '5', name: 'OUT', type: 'power_out', page: 2 },
  ],
  land_pattern: { page: 5, pad_length: 1.1, pad_width: 0.6, pitch: 0.95, row_spacing: 2.6 },
  abs_max: [{ param: 'VIN', min: -0.3, max: 6, unit: 'V', page: 3 }, { param: 'TJ', min: -40, max: 150, unit: '°C', page: 3 }],
  recommended: [{ param: 'VIN', min: 1.45, max: 5.5, unit: 'V', page: 3 }, { param: 'IOUT', min: 0, max: 300, unit: 'mA', page: 3 }],
};
const ctx = { datasheetPages: async (sha: string) => (sha === SHA ? PAGES : null) };

describe('the datasheet form (A8)', () => {
  it('reads numbers as the datasheet writes them', () => {
    expect(numbersOn('TJ −40 150 °C; .95 BSC; 3,3 V; 1,234 parts; 2.60–3.00')).toEqual([-40, 150, 0.95, 3.3, 1234, 2.6, 3]);
  });

  it('every value of a correct form is on its page; the form is kept as a proposal', async () => {
    const p = newProject('t');
    const r = (await runTool(p, 'propose_part_data', FORM, ctx)) as { state: string; check: PartData['check'] };
    expect(r.state).toBe('proposed');
    expect(r.check).toMatchObject({ against: 'datasheet text', notOnPage: [] });
    expect(r.check.values).toBeGreaterThan(30);
    const rec = p.doc.meta[partDataKey('xyz73333dbvr')] as PartData;
    expect(rec).toMatchObject({ mpn: 'XYZ73333DBVR', state: 'proposed', by: 'agent', package: { pitch: { nom: 0.95, page: 4 } }, landPattern: { page: 5, padLength: 1.1 } });
    expect(await runTool(p, 'get_part_data', { mpn: 'XYZ73333DBVR' })).toMatchObject({ pins: [{ number: '1', name: 'IN', page: 2 }, {}, {}, {}, {}] });
  });

  it('values not on the page they cite are listed', async () => {
    const p = newProject('t');
    const bad = { ...FORM, pins: FORM.pins.map((x) => (x.number === '3' ? { ...x, name: 'SHDN' } : x)), land_pattern: { ...FORM.land_pattern, pad_width: 0.65 }, abs_max: [{ ...FORM.abs_max[0], page: 1 }] };
    const r = (await runTool(p, 'propose_part_data', bad, ctx)) as { check: PartData['check']; note: string };
    expect(r.check.notOnPage).toEqual([
      { field: 'pin 3 name', value: 'SHDN', page: 2 },
      { field: 'landPattern.padWidth', value: '0.65', page: 5 },
      { field: 'absMax VIN.min', value: '-0.3', page: 1 },
      { field: 'absMax VIN.max', value: '6', page: 1 },
    ]);
    expect(r.note).toMatch(/4 value\(s\) are not on the page they cite/);
  });

  it('a value without a page, a page past the end, a duplicated pin or an unknown datasheet is refused', async () => {
    const p = newProject('t');
    await expect(runTool(p, 'propose_part_data', { ...FORM, pins: [{ number: '1', name: 'IN' }] }, ctx)).rejects.toThrow(/pins\[0\] \(1\): give the datasheet page/);
    await expect(runTool(p, 'propose_part_data', { ...FORM, land_pattern: { ...FORM.land_pattern, page: 9 } }, ctx)).rejects.toThrow(/page 9, but the datasheet has 5 pages/);
    await expect(runTool(p, 'propose_part_data', { ...FORM, pins: [...FORM.pins, FORM.pins[0]] }, ctx)).rejects.toThrow(/Pin 1 is listed twice/);
    await expect(runTool(p, 'propose_part_data', { ...FORM, datasheet_sha256: 'cd'.repeat(32) }, ctx)).rejects.toThrow(/keeps no datasheet/);
    await expect(runTool(p, 'propose_part_data', { ...FORM, package: { pitch: { page: 4 } } }, ctx)).rejects.toThrow(/package.pitch: give min, nom/);
    // Without the datasheet's text (no stored copy), it is kept but marked as not checked.
    expect(await runTool(p, 'propose_part_data', { ...FORM, datasheet_sha256: undefined, datasheet: 'https://example.com/x.pdf' })).toMatchObject({ check: { against: 'not available' } });
    expect(() => readPartData({ mpn: 'X', pins: [] }, null)).toThrow(/Give the datasheet/);
    expect(checkAgainstText(readPartData({ ...FORM }, 5), PAGES).notOnPage).toEqual([]);
  });
});

describe('the form on the server (A8)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let url = '';
  let data = '';
  let n = 0;
  const model: ModelCall = async (params: AgentParams) => {
    void params;
    n++;
    const tools = n === 1 ? [{ type: 'tool_use', id: 'tu_1', name: 'propose_part_data', input: FORM }] : [];
    return { id: `m${n}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: tools.length ? tools : [{ type: 'text', text: 'Recorded.', citations: null }], stop_reason: tools.length ? 'tool_use' : 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0 } } as never;
  };
  beforeAll(async () => {
    data = mkdtempSync(join(tmpdir(), 'hpd-'));
    srv = await startServer({ port: 0, dataDir: data, kicad: false, agentModel: model, builtinPlugins: null });
    url = `http://127.0.0.1:${srv.port}`;
  });
  afterAll(() => srv.close());

  it('checks the agent\'s form against the datasheet the project keeps, and serves its text', async () => {
    const { id, tokens } = (await (await fetch(`${url}/api/projects`, { method: 'POST', body: JSON.stringify({ name: 'D', doc: toFile(newProject('d').doc) }) })).json()) as { id: string; tokens: { edit: string; view: string } };
    // As the datasheets plugin stores it.
    const dir = join(data, 'plugin-data', 'datasheets', id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${SHA}.json`), JSON.stringify({ pages: PAGES }));
    expect(await (await fetch(`${url}/api/agent/${id}/datasheets/${SHA}?text=1&token=${tokens.view}`)).json()).toEqual({ pages: PAGES });
    n = 0;
    const ev = (await (await fetch(`${url}/api/agent/${id}?token=${tokens.edit}`, { method: 'POST', body: JSON.stringify({ prompt: 'read the datasheet', user: { name: 'Ana' } }) })).text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')) as Record<string, unknown>);
    expect(JSON.parse((ev.find((e) => e.type === 'tool_result' && e.name === 'propose_part_data') as { detail: string }).detail)).toMatchObject({ state: 'proposed', check: { against: 'datasheet text', notOnPage: [] } });
    const f = (await (await fetch(`${url}/api/projects/${id}/file?token=${tokens.edit}`)).json()) as { meta: Record<string, unknown> };
    expect(f.meta['partData:XYZ73333DBVR']).toMatchObject({ state: 'proposed', pins: [{ name: 'IN' }, {}, {}, {}, {}] });
  });
});
