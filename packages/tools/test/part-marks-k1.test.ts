/**
 * K1 (docs/09-kicad-basics.md): parts marked "do not populate", "exclude from BOM" or "exclude from position
 * files" are left out of the files for the manufacturer, the marks come in from KiCad boards and schematics,
 * follow the schematic to the board, and go back to KiCad.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildBom, kicadPcb, kicadSchematic, partMarks } from '@hassassin/core';
import { buildFab } from '@hassassin/fab';
import { newProject, openProject, runTool, type Project } from '@hassassin/tools';

const footprint = (ref: string, x: number, attr: string) => `
  (footprint "R:R0603" (layer "F.Cu") (uuid "${ref}") (at ${x} 5) (attr ${attr})
    (property "Reference" "${ref}" (at 0 -2) (layer "F.SilkS") (uuid "${ref}r") (effects (font (size 1 1) (thickness 0.15))))
    (property "Value" "10k" (at 0 2) (layer "F.Fab") (uuid "${ref}v") (effects (font (size 1 1) (thickness 0.15))))
    (pad "1" smd rect (at -1 0) (size 1 1) (layers "F.Cu" "F.Paste" "F.Mask") (uuid "${ref}a"))
    (pad "2" smd rect (at 1 0) (size 1 1) (layers "F.Cu" "F.Paste" "F.Mask") (uuid "${ref}b")))`;
/** R1 is an ordinary part; R2 not populated; R3 not in the BOM; R4 not in the position file. */
const BOARD = `(kicad_pcb (version 20241229) (generator "test") (general (thickness 1.6))
  (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user) (1 "F.Mask" user) (13 "F.Paste" user) (25 "Edge.Cuts" user) (35 "F.Fab" user))
  (net 0 "")
  (gr_rect (start 0 0) (end 40 10) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts") (uuid "e"))
  ${footprint('R1', 5, 'smd')}${footprint('R2', 12, 'smd dnp')}${footprint('R3', 19, 'smd exclude_from_bom')}${footprint('R4', 26, 'smd exclude_from_pos_files')})`;

const symbol = (ref: string, x: number, flags: string) => `
  (symbol (lib_id "D:R") (at ${x} 50 0) (unit 1) (exclude_from_sim no) ${flags} (uuid "s${ref}")
    (property "Reference" "${ref}" (at ${x} 45 0)) (property "Value" "10k" (at ${x} 55 0)) (property "Footprint" "R:R0603" (at ${x} 50 0))
    (instances (project "t" (path "/root" (reference "${ref}") (unit 1)))))`;
const SHEET = `(kicad_sch (version 20250114) (generator "test") (uuid "root") (paper "A4")
  (lib_symbols (symbol "D:R" (in_bom yes) (on_board yes) (property "Reference" "R" (at 0 0 0)) (property "Value" "R" (at 0 0 0))
    (symbol "R_1_1" (pin passive line (at 0 3.81 270) (length 1.27) (name "~") (number "1")) (pin passive line (at 0 -3.81 90) (length 1.27) (name "~") (number "2")))))
  ${symbol('R1', 50, '(in_bom yes) (on_board yes) (dnp no)')}${symbol('R2', 60, '(in_bom yes) (on_board yes) (dnp yes)')}
  ${symbol('R3', 70, '(in_bom no) (on_board yes) (dnp no)')}${symbol('R4', 80, '(in_bom yes) (on_board yes) (in_pos_files no) (dnp no)')})`;

const board = () => openProject([{ name: 't.kicad_pcb', text: BOARD }]);
const both = () => openProject([{ name: 't.kicad_pcb', text: BOARD.replace(/ dnp| exclude_from_bom| exclude_from_pos_files/g, '') }, { name: 't.kicad_sch', text: SHEET }]);
const fab = (p: Project) => {
  const r = buildFab(p.doc, p.engine, p.layers.map((l) => l.name), 't');
  const refs = (kind: string) => r.files.find((f) => f.kind === kind)!.data.trim().split('\n').slice(1);
  return { bom: refs('bom').flatMap((l) => l.split(',')[0]!.split(' ')), placement: refs('placement').map((l) => l.split(',')[0]!), readme: r.files.find((f) => f.kind === 'readme')!.data, notes: r.notes, gerber: (n: string) => r.files.find((f) => f.name.includes(n))!.data };
};
const marks = (p: Project) => Object.fromEntries(['R1', 'R2', 'R3', 'R4'].map((r) => [r, partMarks(p.doc, r)]));
const none = { dnp: false, excludeBom: false, excludePos: false };
const MARKS = { R1: none, R2: { ...none, dnp: true }, R3: { ...none, excludeBom: true }, R4: { ...none, excludePos: true } };
const pcbText = (p: Project) => kicadPcb(p.doc, p.engine, { project: 't', layers: p.layers.map((l) => l.name) }).files[0]!.text;
const schText = (p: Project) => { const r = kicadSchematic(p.doc, p.engine, { project: 't' }); return r.files.find((f) => f.name === r.root)!.text; };

describe('K1: marks on parts', () => {
  it('reads the marks of a KiCad board and leaves the parts out of the BOM and the placement file, saying so', () => {
    const p = board();
    expect(marks(p)).toEqual(MARKS);
    const f = fab(p);
    expect(f.bom).toEqual(['R1', 'R4']);
    expect(f.placement).toEqual(['R1', 'R3']);
    expect(f.readme).toMatch(/Not populated.*R2/);
    expect(f.readme).toMatch(/Left out of the BOM.*R3/);
    expect(f.readme).toMatch(/Left out of the placement file.*R4/);
    // The copper, mask and paste of the part stay.
    for (const l of ['F_Cu', 'F_Mask', 'F_Paste']) expect(f.gerber(l).match(/G36\*/g)).toHaveLength(8);
  });

  it('a board without marks says nothing about them', () => {
    const p = openProject([{ name: 't.kicad_pcb', text: BOARD.replace(/ dnp| exclude_from_bom| exclude_from_pos_files/g, '') }]);
    expect(fab(p).readme).not.toMatch(/populated|Left out/);
    expect(fab(p).bom).toEqual(['R1', 'R2', 'R3', 'R4']);
  });

  it('the panel, the tool and the ZIP list the same parts, also parts that share a reference', async () => {
    const p = board();
    const same = [...buildBom(p.doc).lines.flatMap((l) => l.refs)].sort();
    expect((await runTool(p, 'bom', {}) as { lines: { refs: string[] }[] }).lines.flatMap((l) => l.refs).sort()).toEqual(same);
    expect(fab(p).bom.sort()).toEqual(same);
    expect(buildBom(p.doc).leftOut).toEqual({ dnp: ['R2'], excluded: ['R3'] });
    const twice = openProject([{ name: 't.kicad_pcb', text: BOARD.replace('"Reference" "R4"', '"Reference" "R1"') }]);
    expect(buildBom(twice.doc).lines[0]!.qty).toBe(2);
    expect(fab(twice).bom).toEqual(['R1', 'R1']);
  });

  it('reads the marks of a KiCad schematic; Update PCB sets and clears them on the board', async () => {
    const p = both();
    expect(marks(p)).toEqual(MARKS);
    const el = (ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
    expect(el('R2').props.dnp).toBeUndefined();
    await runTool(p, 'update_pcb', {});
    expect([el('R2').props.dnp, el('R3').props.exclude_from_bom, el('R4').props.exclude_from_pos_files]).toEqual([true, true, true]);
    // Cleared on the schematic symbol only (as another editor would): the next update clears the board.
    const sym = [...p.doc.nodes.values()].find((n) => n.type === 'symbol' && n.props.ref === 'R2')!;
    p.history.apply('clear', [{ op: 'setProp', uid: sym.uid, key: 'dnp', value: null }]);
    await runTool(p, 'update_pcb', {});
    expect(partMarks(p.doc, 'R2')).toEqual(none);
    // A position mark set on the board alone (KiCad keeps it in the footprint) is not the schematic's to clear.
    p.history.apply('board', [{ op: 'setProp', uid: el('R1').uid, key: 'exclude_from_pos_files', value: true }]);
    await runTool(p, 'update_pcb', {});
    expect(partMarks(p.doc, 'R1').excludePos).toBe(true);
  });

  it('a part that comes to the board new, or changes footprint, keeps its marks', async () => {
    const p = newProject('t');
    await runTool(p, 'add_part', { kind: 'resistor', ref: 'R1', value: '10k', x: 50, y: 50 });
    await runTool(p, 'set_part_info', { ref: 'R1', dnp: true, exclude_from_bom: true, exclude_from_placement: true });
    const all = { dnp: true, excludeBom: true, excludePos: true };
    await runTool(p, 'update_pcb', {});
    const el = () => [...p.doc.nodes.values()].find((n) => n.type === 'element')!;
    expect(el().props).toMatchObject({ dnp: true, exclude_from_bom: true, exclude_from_pos_files: true });
    await runTool(p, 'assign_footprint', { ref: 'R1', footprint: 'R0805' });
    await runTool(p, 'update_pcb', {});
    expect(el().props).toMatchObject({ dnp: true, exclude_from_bom: true, exclude_from_pos_files: true });
    expect(partMarks(p.doc, 'R1')).toEqual(all);
    await runTool(p, 'set_part_info', { ref: 'R1', dnp: false, exclude_from_bom: false, exclude_from_placement: false });
    expect(partMarks(p.doc, 'R1')).toEqual(none);
    await runTool(p, 'undo', {});
    expect(partMarks(p.doc, 'R1')).toEqual(all);
  });

  it('the marks survive KiCad → here → KiCad, for the board and the schematic', () => {
    expect(marks(openProject([{ name: 't.kicad_pcb', text: pcbText(board()) }]))).toEqual(MARKS);
    const p = openProject([{ name: 't.kicad_sch', text: SHEET }]);
    expect(marks(openProject([{ name: 't.kicad_sch', text: schText(p) }]))).toEqual(MARKS);
  });

  it('the schematic export stays readable by KiCad 9 unless a part needs the KiCad 10 mark, and then says so', () => {
    const p = openProject([{ name: 't.kicad_sch', text: SHEET }]);
    expect(kicadSchematic(p.doc, p.engine, { project: 't' }).warnings.join()).toMatch(/KiCad 10.*R4/);
    const q = openProject([{ name: 't.kicad_sch', text: SHEET.replace('(in_pos_files no) ', '') }]);
    expect(schText(q)).not.toContain('in_pos_files');
    expect(kicadSchematic(q.doc, q.engine, { project: 't' }).warnings.join()).not.toMatch(/KiCad 10/);
  });
});

const CLI = '/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli';
describe.runIf(existsSync(CLI))('K1: KiCad reads the marks', () => {
  it('leaves the same parts out of its own BOM and position file', { timeout: 60_000 }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'k1-'));
    const run = (...a: string[]) => execFileSync(CLI, a, { cwd: dir, stdio: 'pipe' });
    writeFileSync(join(dir, 'b.kicad_pcb'), pcbText(board()));
    run('pcb', 'export', 'pos', '--format', 'csv', '--units', 'mm', '--exclude-dnp', '-o', 'b.csv', 'b.kicad_pcb');
    expect(readFileSync(join(dir, 'b.csv'), 'utf8').trim().split('\n').slice(1).map((l) => l.split(',')[0]!.replace(/"/g, '')).sort()).toEqual(['R1', 'R3']);
    writeFileSync(join(dir, 's.kicad_sch'), schText(openProject([{ name: 't.kicad_sch', text: SHEET }])));
    run('sch', 'export', 'bom', '--exclude-dnp', '--fields', 'Reference', '--labels', 'Refs', '-o', 's.csv', 's.kicad_sch');
    expect(readFileSync(join(dir, 's.csv'), 'utf8').replace(/"/g, '').trim().split('\n').slice(1).sort()).toEqual(['R1', 'R4']);
  });
});
