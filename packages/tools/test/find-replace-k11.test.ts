/** K11 (docs/09-kicad-basics.md): find and replace. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractNetlist, newUid, type DocNode, type Netlist } from '@hassassin/core';
import { findInSchematic, findOnBoard, newProject, openProject, planReplace, replaceIn, runTool, type Project } from '@hassassin/tools';

const nl = (p: Project) => extractNetlist(p.doc, p.engine);
const groups = (n: Netlist) => n.nets.map((x) => x.pins.map((q) => `${q.ref}.${q.pin}`).sort().join(' ')).sort();
const netWith = (p: Project, pin: string) => nl(p).nets.find((n) => n.pins.some((q) => `${q.ref}.${q.pin}` === pin))!;
const find = (p: Project, q: string, o = {}) => findInSchematic(p.doc, p.engine, q, o);
const dump = (p: Project) => JSON.stringify([...p.doc.nodes.values()].map((n) => [n.uid, n.name, Object.entries(n.props).sort(), n.data ?? null]));

/** Three sheets; on each a resistor whose pin 1 has the global label SENSE_A and pin 2 a local one. */
function three(): Project {
  const p = newProject('three');
  const root = [...p.doc.nodes.values()].find((n) => n.type === 'sheet')!;
  const sheets = [root.uid];
  for (const name of ['Power', 'Analog']) {
    const block = newUid('blk');
    const sheet = newUid('sh');
    const nodes: DocNode[] = [
      { uid: block, type: 'block', name, props: {}, rules: [{ name: 'position', value: { x: 100, y: 20 + sheets.length * 40 } }, { name: 'size', value: { x: 25.4, y: 20.32 } }], parent: root.uid, children: [sheet] },
      { uid: sheet, type: 'sheet', name, props: {}, rules: [], parent: block, children: [] },
    ];
    p.history.apply('sheet', [{ op: 'add', parent: root.uid, index: 0, tree: { nodes } }]);
    sheets.push(sheet);
  }
  sheets.forEach((sheet, i) => {
    const sym = newUid('sym');
    const at = { x: 50.8, y: 50.8 };
    const pin = (n: string, y: number): DocNode => ({ uid: newUid('pin'), type: 'pin', name: n, props: { number: n, pinName: n === '1' ? 'IN_SENSE' : '~', pinType: 'passive' }, rules: [{ name: 'position', value: { x: 0, y } }], parent: sym, children: [] });
    const pins = [pin('1', -2.54), pin('2', 2.54)];
    const label = (name: string, kind: string, y: number): DocNode => ({ uid: newUid('lbl'), type: 'label', name, props: { kind }, rules: [{ name: 'position', value: { x: at.x, y: at.y + y } }], parent: sheet, children: [] });
    const add = (nodes: DocNode[]) => p.history.apply('add', [{ op: 'add', parent: sheet, index: 0, tree: { nodes } }]);
    add([{ uid: sym, type: 'symbol', name: `R${i + 1}`, props: { ref: `R${i + 1}`, Value: '10k', Footprint: 'chip-0603', Note: 'sense resistor' }, rules: [{ name: 'position', value: at }], parent: sheet, children: pins.map((x) => x.uid) }, ...pins]);
    add([label('SENSE_A', 'global', -2.54)]);
    add([label(i === 0 ? 'SENSE_B' : 'OUT', 'local', 2.54)]);
  });
  return p;
}

describe('K11: find and replace', () => {
  it('finds every kind of text on every sheet, with its place', () => {
    const p = three();
    expect(find(p, 'sense_a').map((x) => `${x.kind} ${x.sheetName}`).sort()).toEqual([`label ${find(p, 'R1')[0]!.sheetName}`, 'label Analog', 'label Power'].sort());
    const kinds = (q: string, o = {}) => find(p, q, o).map((x) => x.kind).sort();
    expect(kinds('SENSE')).toEqual(['label', 'label', 'label', 'label', 'pin', 'pin', 'pin', 'property', 'property', 'property']);
    expect(kinds('SENSE', { matchCase: true })).toEqual(['label', 'label', 'label', 'label', 'pin', 'pin', 'pin']);
    expect(kinds('SENSE', { whole: true })).toEqual([]);
    expect(kinds('R2')).toEqual(['reference']);
    expect(kinds('10k', { kinds: ['value'] })).toEqual(['value', 'value', 'value']);
    expect(kinds('Analog')).toEqual(['title']);
    const pin = find(p, 'IN_SENSE')[0]!;
    expect([pin.what, pin.at, pin.replaceable]).toEqual(['R1.1', { x: 50.8, y: 48.26 }, false]);
    expect(find(p, '')).toEqual([]);
  });

  it('a net renamed on three sheets keeps the same pins, in one undo step', async () => {
    const p = three();
    const before = nl(p);
    const was = dump(p);
    expect(netWith(p, 'R1.1').pins).toHaveLength(3);
    const r = (await runTool(p, 'replace_text', { find: 'SENSE_A', replace: 'VSENSE', kinds: ['label'] })) as { count: number; applied: boolean };
    expect(r).toMatchObject({ applied: true, count: 3 });
    expect(groups(nl(p))).toEqual(groups(before));
    expect(netWith(p, 'R3.1').name).toBe('VSENSE');
    p.history.undo();
    expect(dump(p)).toBe(was);
  });

  it('says first when labels would join two nets, or split one, and changes nothing until told', async () => {
    const p = three();
    const was = dump(p);
    // On the root sheet pin 2 gets the name of pin 1: two nets become one.
    const labels = find(p, 'SENSE_', { kinds: ['label'] });
    const b = labels.filter((x) => x.text === 'SENSE_B');
    p.history.apply('second', [{ op: 'setProp', uid: b[0]!.uid, key: 'kind', value: 'global' }]);
    const plan = planReplace(p.doc, p.engine, b, 'SENSE_B', 'SENSE_A');
    expect(plan.effects).toEqual([{ kind: 'joins', nets: ['SENSE_A', 'SENSE_B'], into: 'SENSE_A' }]);
    await expect(runTool(p, 'replace_text', { find: 'SENSE_B', replace: 'SENSE_A' })).rejects.toThrow(/joins SENSE_A and SENSE_B into one net/);
    expect(netWith(p, 'R1.2').name).toBe('SENSE_B');
    await runTool(p, 'replace_text', { find: 'SENSE_B', replace: 'SENSE_A', allow_net_changes: true });
    expect(netWith(p, 'R1.2').pins).toHaveLength(4);
    p.history.undo();
    p.history.undo();
    expect(dump(p)).toBe(was);
    // Only one of the three labels: that sheet leaves the net.
    const one = find(p, 'SENSE_A').filter((x) => x.sheetName === 'Power');
    expect(planReplace(p.doc, p.engine, one, 'SENSE_A', 'ELSE').effects).toMatchObject([{ kind: 'splits', into: 'SENSE_A' }]);
    expect(() => planReplace(p.doc, p.engine, one, 'SENSE_A', '')).toThrow(/without a name/);
    expect(dump(p)).toBe(was);
  });

  it('values and properties go to the board too; notes, titles and power ports change what they show', async () => {
    const p = three();
    await runTool(p, 'update_pcb', {});
    const r = (await runTool(p, 'replace_text', { find: '10k', replace: '12k', dry_run: true })) as { applied: boolean; count: number };
    expect(r).toMatchObject({ applied: false, count: 3 });
    await runTool(p, 'replace_text', { find: '10k', replace: '12k' });
    const all = (type: string) => [...p.doc.nodes.values()].filter((n) => n.type === type);
    expect([...all('symbol'), ...all('element')].map((n) => n.props.Value)).toEqual(Array(6).fill('12k'));
    await runTool(p, 'replace_text', { find: '0603', replace: '0805', kinds: ['property'] });
    expect(all('element').map((n) => n.props.Footprint)).toEqual(Array(3).fill('chip-0805'));
    await expect(runTool(p, 'replace_text', { find: '0805', replace: '9999' })).rejects.toThrow(/not found.*Nothing was changed/);
    await runTool(p, 'add_power', { pin: 'R1.2', net: '+3V3' });
    await runTool(p, 'replace_text', { find: '+3V3', replace: 'GND', allow_net_changes: true });
    const port = all('symbol').find((n) => n.props.power)!;
    expect([port.props.Value, p.doc.nodes.get(port.children[0]!)!.name]).toEqual(['GND', 'GND']);
    await runTool(p, 'replace_text', { find: 'Analog', replace: 'Filter' });
    expect([...all('block'), ...all('sheet')].filter((n) => n.name === 'Filter')).toHaveLength(2);
    await expect(runTool(p, 'replace_text', { find: 'Filter', replace: 'Power' })).rejects.toThrow(/already/);
    expect(replaceIn('A+b a+B', 'a+b', '$&')).toBe('$& $&');
  });

  it('on the board: parts by any property, nets, texts where they stand', () => {
    const p = openProject([{ name: 'solar.kicad_pcb', text: readFileSync(new URL('../../../apps/web/public/samples/solar.kicad_pcb', import.meta.url), 'utf8') }]);
    const on = (q: string, o = {}) => findOnBoard(p.doc, p.engine, q, o);
    expect(on('U3', { whole: true, kinds: ['part'] })).toMatchObject([{ kind: 'part', text: 'U3' }]);
    const net = on('/GND', { whole: true, kinds: ['net'] });
    expect(net).toHaveLength(1);
    expect(net[0]!.what).toMatch(/^\d+ pads$/);
    const t = on('solar mppt', { kinds: ['text'] });
    expect(t).toMatchObject([{ kind: 'text', what: 'F.SilkS' }]);
    expect(on('zzzz')).toEqual([]);
  });
});
