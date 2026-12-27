/** K10 (docs/09-kicad-basics.md): the table of parts. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { annotateOps, extractNetlist, planSync, type DocNode } from '@hassassin/core';
import { editsByHeader, newProject, openProject, partEditOps, partTable, readCells, readCsv, runTool, writeCells, type Project } from '@hassassin/tools';

const solar = () => openProject([{ name: 'solar.kicad_pcb', text: readFileSync(new URL('../../../apps/web/public/samples/solar.kicad_pcb', import.meta.url), 'utf8') }]);
const dump = (p: Project) => JSON.stringify([...p.doc.nodes.values()].sort((a, b) => a.uid.localeCompare(b.uid)).map((n) => ({ ...n, props: Object.fromEntries(Object.entries(n.props).sort()) })));
const element = (p: Project, ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
const symbol = (p: Project, ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'symbol' && n.props.ref === ref)!;
const pads = (p: Project, el: DocNode) => el.children.map((c) => p.doc.nodes.get(c)!).filter((n) => n.type === 'pad');
const texts = (p: Project, el: DocNode) => el.children.map((c) => p.doc.nodes.get(c)!).filter((n) => n.type === 'text').map((n) => n.rules.find((r) => r.name === 'text')!.value);

/** Twenty resistors in a chain, on the schematic and the board. */
async function chain(n = 20): Promise<Project> {
  const p = newProject('chain');
  for (let i = 1; i <= n; i++) await runTool(p, 'add_part', { kind: 'resistor', ref: `R${i}`, value: '1k', x: 20 + (i % 10) * 20, y: 20 + Math.floor(i / 10) * 30 });
  for (const s of [...p.doc.nodes.values()].filter((x) => x.type === 'symbol')) p.history.apply('fp', [{ op: 'setProp', uid: s.uid, key: 'Footprint', value: 'chip-0805' }]);
  for (let i = 1; i < n; i++) await runTool(p, 'connect_pins', { from: `R${i}.2`, to: `R${i + 1}.1` });
  await runTool(p, 'update_pcb', {});
  return p;
}

describe('K10: the table of parts', () => {
  it('changes value and footprint of 20 parts on both sides in one undo step', async () => {
    const p = await chain();
    const before = dump(p);
    const nets = [...extractNetlist(p.doc, p.engine).byPin].sort();
    const net = pads(p, element(p, 'R5')).map((x) => [x.props.number, x.props.net]);
    const at = element(p, 'R5').rules.find((r) => r.name === 'position')!.value;
    const steps = (p.history as unknown as { undoStack: unknown[] }).undoStack.length;
    const refs = Array.from({ length: 20 }, (_, i) => `R${i + 1}`);
    const r = (await runTool(p, 'edit_parts', { changes: [{ refs, set: { value: '4k7', Footprint: 'chip-0603', Tolerance: '1%' } }] })) as { parts: string[]; changed: number };
    expect(r.parts).toHaveLength(20);
    expect(r.changed).toBe(60);
    for (const ref of refs) {
      for (const n of [symbol(p, ref), element(p, ref)]) expect([n.props.Value, n.props.Footprint, n.props.Tolerance]).toEqual(['4k7', 'chip-0603', '1%']);
      const size = pads(p, element(p, ref))[0]!.rules.find((x) => x.name === 'size')!.value as { y: number };
      expect(size.y).toBeLessThan(1.2);
    }
    expect(pads(p, element(p, 'R5')).map((x) => [x.props.number, x.props.net])).toEqual(net);
    expect(element(p, 'R5').rules.find((x) => x.name === 'position')!.value).toEqual(at);
    expect([...extractNetlist(p.doc, p.engine).byPin].sort()).toEqual(nets);
    // Nothing is left for Update PCB to do.
    expect(planSync(p.doc, p.engine, extractNetlist(p.doc, p.engine), { copper: p.copper }).ops).toEqual([]);
    expect((p.history as unknown as { undoStack: unknown[] }).undoStack.length).toBe(steps + 1);
    p.history.undo();
    expect(dump(p)).toBe(before);
    p.history.redo();
    expect(element(p, 'R20').props.Value).toBe('4k7');
  });

  it('references: two parts swap theirs, the silkscreen follows, a used one is refused', async () => {
    const p = await chain(4);
    const [a, b] = [element(p, 'R1').uid, element(p, 'R2').uid];
    const before = dump(p);
    await runTool(p, 'edit_parts', { csv: 'Reference;Value\nR1;10k\n' });
    const { rows } = partTable(p.doc);
    const { ops } = partEditOps(p.doc, [{ row: rows[0]!, key: 'ref', value: 'R2' }, { row: rows[1]!, key: 'ref', value: 'R1' }]);
    p.history.apply('swap', ops);
    expect([p.doc.nodes.get(a)!.name, p.doc.nodes.get(b)!.name]).toEqual(['R2', 'R1']);
    expect(texts(p, p.doc.nodes.get(a)!)).toContain('R2');
    expect(texts(p, p.doc.nodes.get(a)!)).not.toContain('R1');
    expect(symbol(p, 'R2').props.Value).toBe('10k');
    p.history.undo();
    p.history.undo();
    expect(dump(p)).toBe(before);
    await expect(runTool(p, 'edit_parts', { changes: [{ refs: ['R1'], set: { Reference: 'R3' } }] })).rejects.toThrow(/R3 is already used/);
    await expect(runTool(p, 'edit_parts', { changes: [{ refs: ['R1', 'R9'], set: { Value: '1' } }] })).rejects.toThrow(/No part R9/);
    await expect(runTool(p, 'edit_parts', { changes: [{ refs: ['R1', 'R2'], set: { Value: '5', Footprint: 'nothing-like-this' } }] })).rejects.toThrow(/not found/);
    await expect(runTool(p, 'edit_parts', { changes: [{ refs: ['R1'], set: { dnp: 'maybe' } }] })).rejects.toThrow(/not yes or no/);
    expect(dump(p)).toBe(before);
    // Annotate moves the text on the board too.
    p.history.apply('gap', partEditOps(p.doc, [{ row: partTable(p.doc).rows[3]!, key: 'ref', value: 'R9' }]).ops);
    p.history.apply('annotate', annotateOps(p.doc, p.engine, { mode: 'reset' }).ops);
    for (const el of [...p.doc.nodes.values()].filter((n) => n.type === 'element')) expect(texts(p, el)).toContain(el.name);
  });

  it('a board without a schematic: marks, properties and a footprint in place, other parts untouched', async () => {
    const p = solar();
    const { rows } = partTable(p.doc);
    const caps = rows.filter((r) => /^C\d+$/.test(r.ref)).slice(0, 2).map((r) => r.ref);
    const others = () => JSON.stringify([...p.doc.nodes.values()].filter((n) => !caps.includes(n.name) && !caps.includes(p.doc.nodes.get(n.parent ?? '')?.name ?? '')));
    const rest = others();
    const nets = caps.map((c) => pads(p, element(p, c)).map((x) => x.props.net).sort());
    await runTool(p, 'edit_parts', { changes: [{ refs: caps, set: { dnp: true, Footprint: 'chip-1206', Note: 'by hand' } }] });
    expect(others()).toBe(rest);
    expect(caps.map((c) => pads(p, element(p, c)).map((x) => x.props.net).sort())).toEqual(nets);
    expect(element(p, caps[0]!).props).toMatchObject({ dnp: true, Footprint: 'chip-1206', Note: 'by hand' });
    expect(partTable(p.doc).columns.map((c) => c.key)).toContain('Note');
    expect(() => partEditOps(p.doc, [{ row: partTable(p.doc).rows[0]!, key: 'Footprint', value: '' }])).toThrow(/only on the board/);
  });

  it('reads and writes spreadsheets: quotes, commas in a value, groups of references', async () => {
    expect(readCells('a\t"x ""1""\ny"\n\tb\n')).toEqual([['a', 'x "1"\ny'], ['', 'b']]);
    expect(readCells('10uF, 16V\n100nF')).toEqual([['10uF, 16V'], ['100nF']]);
    expect(readCsv('\uFEFFReference;Value\r\nR1;"1,5k"\r\n')).toEqual([['Reference', 'Value'], ['R1', '1,5k']]);
    const p = await chain(5);
    const files = new Map<string, string>();
    await runTool(p, 'edit_parts', { changes: [{ refs: ['R2'], set: { Description: 'thin film, "precise"', MPN: 'X-1' } }] });
    await runTool(p, 'export_parts', { out: 'p.csv' }, { writeFile: (path: string, d: Uint8Array | string) => void files.set(path, String(d)) });
    const csv = files.get('p.csv')!;
    const { rows, columns } = partTable(p.doc);
    expect(csv.split('\n')[0]).toMatch(/^Reference,Value,Footprint,MPN,Manufacturer,/);
    // What was written reads back as the same table: nothing to change.
    const same = editsByHeader(rows, columns, readCsv(csv));
    expect(same.unknown).toEqual([]);
    expect(partEditOps(p.doc, same.edits).ops).toEqual([]);
    const r = editsByHeader(rows, columns, readCsv('Designators,Qty,Tolerance,Value\n"R1, R3 R77",2,5%,2k2\n'));
    expect(r.unknown).toEqual(['R77']);
    expect(r.ignored).toEqual(['Qty']);
    p.history.apply('import', partEditOps(p.doc, r.edits).ops);
    expect([symbol(p, 'R3').props.Tolerance, element(p, 'R1').props.Value]).toEqual(['5%', '2k2']);
    expect(writeCells(columns.slice(0, 2), rows.slice(0, 1), { sep: '\t', header: false })).toBe('R1\t1k');
  });

  it('shows what the board still has when it differs, and stays quick with 500 parts', async () => {
    const p = await chain(3);
    p.history.apply('v', [{ op: 'setProp', uid: symbol(p, 'R1').uid, key: 'Value', value: '9k' }]);
    expect(partTable(p.doc).rows[0]).toMatchObject({ ref: 'R1', cells: { Value: '9k' }, board: { Value: '1k' } });
    const comps = p.doc.nodes.get(element(p, 'R1').parent!)!;
    p.history.apply('many', Array.from({ length: 500 }, (_, i) => ({ op: 'add' as const, parent: comps.uid, index: 0, tree: { nodes: [{ uid: `x${i}`, type: 'element' as const, name: `X${i}`, props: { Value: String(i), Footprint: 'chip-0603' }, rules: [], parent: comps.uid, children: [] }] } })));
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) partTable(p.doc);
    expect((performance.now() - t0) / 10).toBeLessThan(60);
    expect(partTable(p.doc).rows.slice(-1)[0]!.ref).toBe('X499');
  });
});
