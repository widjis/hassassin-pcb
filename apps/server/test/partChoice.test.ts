/**
 * A6 (docs/06-agent-plugins.md): proposal and choice. propose_parts chooses the agent's recommendation under
 * Automatic / Full when it is within the project's limits, otherwise the user picks; the choice sets the
 * part's properties and is kept in the project with the candidates (without prices or stock); the server's
 * choose endpoint is for editors; the agent's choice is listed among its decisions.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toFile } from '@hassassin/core';
import { choiceOf, DEFAULT_LIMITS, limitBreaks, newProject, parseMoney, runTool, type AgentParams, type ModelCall } from '@hassassin/tools';
import { startServer } from '../src/server.ts';

const CANDS = [
  { mpn: 'TLDO-A', manufacturer: 'Test Semi', package: 'SOT-23-5', values: { 'Output voltage': '3.3 V', 'Output current': '500 mA' }, unit_price: 0.2, currency: 'USD', stock: 5000, datasheet: 'https://example.com/ds/a.pdf', datasheet_trust: 'manufacturer', product_url: 'https://example.com/p/a', distributor: 'Mouser', distributor_pn: '999-TLDO-A' },
  { mpn: 'TLDO-D', manufacturer: 'Test Semi', package: 'SOT-89-3', unit_price: 0.35, currency: 'USD', stock: 3000, unchecked: ['operating temperature'], not_taken: 'dearer, temperature range not stated' },
  { mpn: 'TLDO-F', manufacturer: 'Other Inc', package: 'SOIC-8', unit_price: 0.8, currency: 'USD', stock: 900, not_taken: 'four times the price; 40 V input not needed' },
];
const input = (over: Record<string, unknown> = {}) => ({ ref: 'U1', block: '3.3 V LDO regulator', quantity: 100, candidates: CANDS, recommended: 'TLDO-A', reason: 'cheapest at 100 pcs, every need checked', ...over });

async function project(autonomy: 'ask' | 'auto' | 'full', limits: Record<string, unknown> = {}) {
  const p = newProject('t');
  await runTool(p, 'add_part', { kind: 'ic', x: 0, y: 0, ref: 'U1', pin_names: 'IN, GND, EN, NC, OUT' });
  p.doc.meta.agentLimits = { ...DEFAULT_LIMITS, distributors: ['Mouser'], autonomy, ...limits };
  return p;
}
const props = (p: { doc: { nodes: Map<string, { type: string; props: Record<string, unknown> }> } }) => [...p.doc.nodes.values()].find((n) => n.type === 'symbol')!.props;

describe('propose_parts (A6)', () => {
  it('Automatic within the limits: the agent\'s recommendation is chosen and kept with the candidates, no prices', async () => {
    const p = await project('auto', { budgetPerPart: 'USD 0.50', minStock: 1000 });
    const r = (await runTool(p, 'propose_parts', input())) as { state: string; chosen: string; candidates: { unitPrice?: number }[] };
    expect(r).toMatchObject({ state: 'chosen', chosen: 'TLDO-A' });
    expect(r.candidates[0]!.unitPrice).toBe(0.2);
    expect(props(p)).toMatchObject({ MPN: 'TLDO-A', Manufacturer: 'Test Semi', Datasheet: 'https://example.com/ds/a.pdf', Mouser: '999-TLDO-A' });
    const rec = choiceOf(p.doc, 'U1')!;
    expect(rec).toMatchObject({ state: 'chosen', chosen: 'TLDO-A', by: 'agent', recommended: 'TLDO-A', quantity: 100 });
    expect(rec.candidates.map((c) => c.notTaken)).toEqual([undefined, 'dearer, temperature range not stated', 'four times the price; 40 V input not needed']);
    expect(JSON.stringify(rec)).not.toMatch(/unitPrice|stock|0\.2\b/);
  });

  it('Ask every time, or a recommendation outside the limits: proposed for the user to pick', async () => {
    const ask = await project('ask');
    expect(await runTool(ask, 'propose_parts', input())).toMatchObject({ state: 'proposed', note: expect.stringMatching(/End your reply now/) });
    expect(props(ask).MPN).toBeUndefined();
    expect(choiceOf(ask.doc, 'U1')).toMatchObject({ state: 'proposed' });
    const dear = await project('full', { budgetPerPart: 'USD 0.10' });
    expect(await runTool(dear, 'propose_parts', input())).toMatchObject({ state: 'proposed', breaks: ['price 0.2 USD per part is over the budget of USD 0.10'] });
    const unchecked = await project('full');
    expect(await runTool(unchecked, 'propose_parts', input({ recommended: 'TLDO-D', candidates: [{ ...CANDS[1], not_taken: undefined }, { ...CANDS[0], not_taken: 'x' }] }))).toMatchObject({ state: 'proposed', breaks: ['not checked yet: operating temperature'] });
  });

  it('refuses a proposal without reasons or with an unknown recommendation', async () => {
    const p = await project('auto');
    await expect(runTool(p, 'propose_parts', input({ candidates: CANDS.map((c) => ({ ...c, not_taken: undefined })) }))).rejects.toThrow(/Say why you did not take TLDO-D, TLDO-F/);
    await expect(runTool(p, 'propose_parts', input({ recommended: 'NOPE' }))).rejects.toThrow(/not one of the candidates/);
    await expect(runTool(p, 'propose_parts', input({ ref: 'U9' }))).rejects.toThrow(/No part U9/);
  });

  it('limits: budget, stock, lifecycle, packages, distributors', () => {
    expect(parseMoney('USD 1.50')).toEqual({ amount: 1.5, currency: 'USD' });
    expect(parseMoney('$0.5')).toEqual({ amount: 0.5, currency: 'USD' });
    expect(parseMoney('2,5 €')).toEqual({ amount: 2.5, currency: 'EUR' });
    const l = { ...DEFAULT_LIMITS, distributors: ['Mouser'], minStock: 500, avoid: ['BGA'], smallestPackage: '0402' };
    expect(limitBreaks({ mpn: 'x', manufacturer: 'm', stock: 100, lifecycle: 'Obsolete', package: 'DSBGA-4', distributor: 'Farnell' }, l, 10)).toEqual(['stock 100 is under 500', 'lifecycle: Obsolete', 'package DSBGA-4 (the project avoids BGA)', 'distributor Farnell is not one of the project\'s (Mouser)']);
    expect(limitBreaks({ mpn: 'x', manufacturer: 'm', stock: 9000, package: '0201' }, l, 10)).toEqual(['package 0201 is smaller than 0402']);
  });
});

describe('choosing on the server (A6)', () => {
  let srv: Awaited<ReturnType<typeof startServer>>;
  let url = '';
  let script: ((p: AgentParams) => { text?: string; tools?: { name: string; input: unknown }[] })[] = [];
  let n = 0;
  const model: ModelCall = async (params) => {
    const s = script[Math.min(n++, script.length - 1)]!(params);
    const content = [...(s.text ? [{ type: 'text', text: s.text, citations: null }] : []), ...(s.tools ?? []).map((t, i) => ({ type: 'tool_use', id: `tu_${n}_${i}`, name: t.name, input: t.input }))];
    return { id: `m${n}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: s.tools?.length ? 'tool_use' : 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0 } } as never;
  };
  beforeAll(async () => {
    srv = await startServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), 'hchoice-')), kicad: false, agentModel: model, builtinPlugins: null });
    url = `http://127.0.0.1:${srv.port}`;
  });
  afterAll(() => srv.close());
  const create = async (autonomy: 'ask' | 'auto') => {
    const p = await project(autonomy);
    const r = await fetch(`${url}/api/projects`, { method: 'POST', body: JSON.stringify({ name: 'C', doc: toFile(p.doc) }) });
    return (await r.json()) as { id: string; tokens: { edit: string; view: string } };
  };
  const run = async (id: string, token: string) => {
    n = 0;
    script = [() => ({ tools: [{ name: 'propose_parts', input: input() }] }), () => ({ text: 'Done.' })];
    return (await (await fetch(`${url}/api/agent/${id}?token=${token}`, { method: 'POST', body: JSON.stringify({ prompt: 'choose the regulator', user: { name: 'Ana' } }) })).text())
      .split('\n\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l.replace(/^data: /, '')) as Record<string, unknown>);
  };
  const file = async (id: string, token: string) => (await (await fetch(`${url}/api/projects/${id}/file?token=${token}`)).json()) as { meta: Record<string, unknown>; nodes: { type: string; props: Record<string, unknown> }[] };

  it('the user picks a proposed part on the card (editors only); it survives as the project\'s record', async () => {
    const { id, tokens } = await create('ask');
    const ev = await run(id, tokens.edit);
    const res = ev.find((e) => e.type === 'tool_result' && e.name === 'propose_parts') as { ok: boolean; detail: string };
    expect(res.ok).toBe(true);
    expect(JSON.parse(res.detail)).toMatchObject({ state: 'proposed', ref: 'U1', candidates: [{ mpn: 'TLDO-A', unitPrice: 0.2 }, { mpn: 'TLDO-D' }, { mpn: 'TLDO-F' }] });
    expect(ev.find((e) => e.type === 'decisions')).toBeUndefined();
    const choose = (token: string, mpn: string) => fetch(`${url}/api/agent/${id}/parts/choose?token=${token}`, { method: 'POST', body: JSON.stringify({ ref: 'U1', mpn, user: { name: 'Ana' } }) });
    expect((await choose(tokens.view, 'TLDO-D')).status).toBe(403);
    expect((await choose(tokens.edit, 'NOPE')).status).toBe(400);
    expect((await choose(tokens.edit, 'TLDO-D')).status).toBe(200);
    const f = await file(id, tokens.edit);
    expect(f.nodes.find((x) => x.type === 'symbol')!.props).toMatchObject({ MPN: 'TLDO-D', Manufacturer: 'Test Semi' });
    expect(f.meta['partChoice:U1']).toMatchObject({ state: 'chosen', chosen: 'TLDO-D', by: 'Ana', recommended: 'TLDO-A' });
  });

  it('under Automatic the agent\'s choice is listed among its decisions with the reason', async () => {
    const { id, tokens } = await create('auto');
    const ev = await run(id, tokens.edit);
    expect(ev.find((e) => e.type === 'decisions')).toMatchObject({ items: [{ kind: 'part', what: 'U1: TLDO-A (Test Semi), from 3 candidate(s)', reason: 'cheapest at 100 pcs, every need checked' }] });
    expect((await file(id, tokens.edit)).nodes.find((x) => x.type === 'symbol')!.props.MPN).toBe('TLDO-A');
  });
});
