/**
 * A7 (docs/06-agent-plugins.md): from a chosen part to a placed one. An LDO and a humidity sensor go from
 * their MPN to a library symbol (matched by family), checked pin by pin against the datasheet table, placed,
 * with the datasheet's recommended capacitors and pull-ups proposed, agreed and placed beside them; ERC is
 * clean and every recommended value carries its datasheet page. The library symbols are project parts here
 * (as a team library would hold them); the matching of KiCad names is checked directly.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toFile } from '@hassassin/core';
import { comparePins, DEFAULT_LIMITS, familyQueries, mpnMatch, newProject, packageFits, pinKey, runTool, type AgentParams, type ModelCall, type Project } from '@hassassin/tools';
import { startServer } from '../src/server.ts';

const props = (p: Project, ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'symbol' && String(n.props.ref ?? n.name) === ref)!.props;

describe('matching and checking (A7)', () => {
  it('matches an MPN to library names exactly or by family', () => {
    expect(mpnMatch('TLV75533PDBVR', 'TLV75533PDBVR')).toBe('exact');
    expect(mpnMatch('TLV755xxPDBV', 'TLV75533PDBVR')).toBe('family');
    expect(mpnMatch('AP2112K-3.3', 'AP2112K-3.3TRG1')).toBe('family');
    expect(mpnMatch('TLV755xxPDBV', 'TLV70033DDCR')).toBeNull();
    expect(mpnMatch('LM7', 'LM7805')).toBeNull();
    expect(familyQueries('TLV75533PDBVR')).toEqual(expect.arrayContaining(['TLV75533PDBVR', 'TLV75533', 'TLV755']));
  });
  it('fits footprints to packages', () => {
    expect(packageFits('Package_TO_SOT_SMD:SOT-23-5', 'SOT-23-5')).toBe(true);
    expect(packageFits('Package_TO_SOT_SMD:SOT-23-5', 'SOT-23')).toBe(false);
    expect(packageFits('Package_SO:SOIC-8_3.9x4.9mm_P1.27mm', 'SOIC-8')).toBe(true);
    expect(packageFits('Package_DFN_QFN:DFN-6-1EP_2x2mm_P0.65mm', 'DFN-6')).toBe(true);
    expect(packageFits('soic-8', 'SOIC-14')).toBe(false);
  });
  it('compares pins with the datasheet, synonyms included', () => {
    expect(pinKey('VIN')).toBe(pinKey('IN'));
    expect(pinKey('EPAD')).toBe(pinKey('PAD'));
    const c = comparePins([{ number: '1', name: 'VIN' }, { number: '2', name: 'GND' }, { number: '3', name: 'EN' }, { number: '6', name: 'X' }], [{ number: '1', name: 'IN' }, { number: '2', name: 'GND' }, { number: '3', name: 'NR' }, { number: '4', name: 'OUT' }]);
    expect(c).toEqual({ matched: 2, differ: [{ number: '3', library: 'EN', datasheet: 'NR' }], missing: [{ number: '4', name: 'OUT' }], extra: [{ number: '6', name: 'X' }] });
  });
});

/** Power-flag the rails fed from outside, then ERC. */
async function erc(p: Project) {
  return (await runTool(p, 'run_erc', {})) as { errors: number; violations: { kind: string; message: string; severity: string }[] };
}

describe('from choice to placed part (A7)', () => {
  it('LDO: family match, pins checked, placed with its recommended capacitors; ERC clean', async () => {
    const p = newProject('ldo');
    // A family symbol in the project's library (as a team library would have it).
    await runTool(p, 'create_symbol', { name: 'TLV755xxPDBV', pins: '1 IN power_in\n2 GND power_in\n3 EN input\n4 NC no_connect\n5 OUT power_out', footprint: 'Package_TO_SOT_SMD:SOT-23-5' });
    const found = (await runTool(p, 'find_library_part', { mpn: 'TLV75533PDBVR', package: 'SOT-23-5' })) as { matches: { id: string; match: string; footprintFits: boolean | null }[] };
    expect(found.matches[0]).toMatchObject({ match: 'family', footprintFits: true });
    const id = found.matches[0]!.id;
    // A table that does not agree is refused; the right one agrees.
    expect(await runTool(p, 'check_part_pins', { id, pins: '1 IN\n2 GND\n3 EN\n4 NR\n5 OUT', page: 3 })).toMatchObject({ verdict: 'differs', differ: [{ number: '4', library: 'NC', datasheet: 'NR' }] });
    expect(await runTool(p, 'check_part_pins', { id, pins: '1 IN\n2 GND\n3 EN\n4 NC\n5 OUT', page: 3 })).toMatchObject({ verdict: 'match', matched: 5 });
    await runTool(p, 'place_part', { id, x: 60, y: 50, ref: 'U1' });
    await runTool(p, 'set_part_info', { ref: 'U1', mpn: 'TLV75533PDBVR', manufacturer: 'Texas Instruments' });
    expect(await runTool(p, 'check_part_pins', { ref: 'U1', pins: '1 IN\n2 GND\n3 EN\n4 NC\n5 OUT', page: 3 })).toMatchObject({ verdict: 'match' });
    expect(props(p, 'U1').PinCheck).toBe('datasheet p.3: 5 pins match');
    // Recommended parts: proposed, refused until the user agrees, then placed and wired.
    await runTool(p, 'propose_recommended', {
      ref: 'U1',
      datasheet: 'https://www.ti.com/lit/ds/symlink/tlv755p.pdf',
      parts: [
        { role: 'input capacitor', kind: 'capacitor', value: '1u', between: ['U1.IN', 'GND'], page: 18, note: '1 µF or larger ceramic' },
        { role: 'output capacitor', kind: 'capacitor', value: '1u', between: ['U1.OUT', 'GND'], page: 18 },
      ],
    });
    await expect(runTool(p, 'place_recommended', { ref: 'U1' })).rejects.toThrow(/has not agreed/);
    const placed = (await runTool(p, 'place_recommended', { ref: 'U1', user_agreed: 'yes, place them' })) as { placed: string[] };
    expect(placed.placed).toEqual(['C1', 'C2']);
    expect(props(p, 'C1')).toMatchObject({ Value: '1u', Recommended: 'U1 datasheet p.18: input capacitor (1 µF or larger ceramic)' });
    expect(props(p, 'C2').Recommended).toBe('U1 datasheet p.18: output capacitor');
    // The rest of the regulator's wiring, as the agent would do it.
    await runTool(p, 'add_power', { pin: 'U1.3', net: '+5V' });
    await runTool(p, 'add_power', { pin: 'U1.1', net: '+5V' });
    await runTool(p, 'add_power', { pin: 'U1.1', flag: true });
    await runTool(p, 'add_power', { pin: 'U1.2', net: 'GND' });
    await runTool(p, 'add_power', { pin: 'U1.2', flag: true });
    await runTool(p, 'add_power', { pin: 'U1.5', net: '+3V3' });
    const r = await erc(p);
    expect(r.violations.filter((v) => v.severity === 'error')).toEqual([]);
    const nets = (await runTool(p, 'netlist', {})) as { name: string; pins: string[] }[];
    const net = (pin: string) => nets.find((n) => n.pins.includes(pin))?.name;
    expect(net('C1.1')).toBe(net('U1.1'));
    expect(net('C2.1')).toBe(net('U1.5'));
    expect(net('C1.2')).toBe('GND');
    expect(await runTool(p, 'place_recommended', { ref: 'U1', user_agreed: 'again' }).catch((e) => (e as Error).message)).toMatch(/placed already/);
  });

  it('humidity sensor: placed with its decoupling capacitor and I²C pull-ups; ERC clean', async () => {
    const p = newProject('rh');
    await runTool(p, 'create_symbol', { name: 'SHT40-AD1B', pins: '1 SDA bidirectional\n2 SCL input\n3 VDD power_in\n4 VSS power_in', footprint: 'Sensor_Humidity:Sensirion_DFN-4_1.5x1.5mm_P0.8mm_SHT4x_NoCentralPad' });
    const found = (await runTool(p, 'find_library_part', { mpn: 'SHT40-AD1B-R2', package: 'DFN-4' })) as { matches: { id: string; match: string }[] };
    expect(found.matches[0]).toMatchObject({ match: 'family' });
    expect(await runTool(p, 'check_part_pins', { id: found.matches[0]!.id, pin_list: [{ number: '1', name: 'SDA' }, { number: '2', name: 'SCL' }, { number: '3', name: 'VDD' }, { number: '4', name: 'VSS' }], page: 6 })).toMatchObject({ verdict: 'match' });
    await runTool(p, 'place_part', { id: found.matches[0]!.id, x: 60, y: 50, ref: 'U2' });
    await runTool(p, 'propose_recommended', {
      ref: 'U2',
      datasheet: 'sensirion SHT4x datasheet',
      parts: [
        { role: 'decoupling capacitor', kind: 'capacitor', value: '100n', between: ['U2.VDD', 'GND'], page: 7 },
        { role: 'SDA pull-up', kind: 'resistor', value: '10k', between: ['U2.SDA', '+3V3'], page: 7 },
        { role: 'SCL pull-up', kind: 'resistor', value: '10k', between: ['U2.SCL', '+3V3'], page: 7 },
      ],
    });
    const placed = (await runTool(p, 'place_recommended', { ref: 'U2', user_agreed: 'ok' })) as { placed: string[] };
    expect(placed.placed).toEqual(['C1', 'R1', 'R2']);
    for (const r of placed.placed) expect(String(props(p, r).Recommended)).toMatch(/^U2 datasheet p\.7: /);
    await runTool(p, 'add_power', { pin: 'U2.3', net: '+3V3' });
    await runTool(p, 'add_power', { pin: 'U2.3', flag: true });
    await runTool(p, 'add_power', { pin: 'U2.4', net: 'GND' });
    await runTool(p, 'add_power', { pin: 'U2.4', flag: true });
    await runTool(p, 'add_label', { pin: 'U2.1', name: 'SDA' });
    await runTool(p, 'add_label', { pin: 'U2.2', name: 'SCL' });
    const r = await erc(p);
    expect(r.violations.filter((v) => v.severity === 'error')).toEqual([]);
  });

  it('a pin end that the part does not have is refused, and a value needs its page', async () => {
    const p = newProject('x');
    await runTool(p, 'add_part', { kind: 'ic', x: 50, y: 50, ref: 'U1', pin_names: ['IN', 'GND', 'OUT'] });
    await expect(runTool(p, 'propose_recommended', { ref: 'U1', datasheet: 'd', parts: [{ role: 'c', kind: 'capacitor', value: '1u', between: ['U1.VCC', 'GND'], page: 3 }] })).rejects.toThrow(/U1 has no pin VCC/);
    await expect(runTool(p, 'propose_recommended', { ref: 'U1', datasheet: 'd', parts: [{ role: 'c', kind: 'capacitor', value: '1u', between: ['U1.IN', 'GND'], page: 0 }] })).rejects.toThrow(/page/);
  });
});

describe('agreeing on the card (A7)', () => {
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
    srv = await startServer({ port: 0, dataDir: mkdtempSync(join(tmpdir(), 'hrec-')), kicad: false, agentModel: model, builtinPlugins: null });
    url = `http://127.0.0.1:${srv.port}`;
  });
  afterAll(() => srv.close());

  it('the card\'s agreement lets place_recommended run; viewers cannot agree', async () => {
    const p = newProject('c');
    await runTool(p, 'add_part', { kind: 'ic', x: 50, y: 50, ref: 'U1', pin_names: ['IN', 'GND', 'OUT'] });
    p.doc.meta.agentLimits = { ...DEFAULT_LIMITS, autonomy: 'auto' };
    const { id, tokens } = (await (await fetch(`${url}/api/projects`, { method: 'POST', body: JSON.stringify({ name: 'C', doc: toFile(p.doc) }) })).json()) as { id: string; tokens: { edit: string; view: string } };
    const run = async (prompt: string, steps: typeof script) => {
      n = 0;
      script = steps;
      return (await (await fetch(`${url}/api/agent/${id}?token=${tokens.edit}`, { method: 'POST', body: JSON.stringify({ prompt, user: { name: 'Ana' } }) })).text()).split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')) as Record<string, unknown>);
    };
    const ev = await run('add the datasheet capacitors', [() => ({ tools: [{ name: 'propose_recommended', input: { ref: 'U1', datasheet: 'ds', parts: [{ role: 'input capacitor', kind: 'capacitor', value: '1u', between: ['U1.IN', 'GND'], page: 9 }] } }] }), () => ({ text: 'Waiting for you.' })]);
    expect(JSON.parse((ev.find((e) => e.type === 'tool_result' && e.name === 'propose_recommended') as { detail: string }).detail)).toMatchObject({ ref: 'U1', state: 'proposed', parts: [{ value: '1u', page: 9 }] });
    const agree = (token: string) => fetch(`${url}/api/agent/${id}/parts/recommended?token=${token}`, { method: 'POST', body: JSON.stringify({ ref: 'U1', decision: 'accept', user: { name: 'Ana' } }) });
    expect((await agree(tokens.view)).status).toBe(403);
    expect((await agree(tokens.edit)).status).toBe(200);
    const ev2 = await run('Place the recommended parts for U1.', [() => ({ tools: [{ name: 'place_recommended', input: { ref: 'U1' } }] }), () => ({ text: 'Placed.' })]);
    expect(ev2.find((e) => e.type === 'tool_result' && e.name === 'place_recommended')).toMatchObject({ ok: true });
    const f = (await (await fetch(`${url}/api/projects/${id}/file?token=${tokens.edit}`)).json()) as { meta: Record<string, unknown>; nodes: { type: string; props: Record<string, unknown> }[] };
    expect(f.meta['recommended:U1']).toMatchObject({ state: 'placed', by: 'Ana', placed: ['C1'] });
    expect(f.nodes.find((x) => x.type === 'symbol' && x.props.ref === 'C1')!.props.Recommended).toBe('U1 datasheet p.9: input capacitor');
  });
});
