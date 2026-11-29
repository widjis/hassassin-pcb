/**
 * A10 (docs/06-agent-plugins.md): the verified status. A part with an MPN is unverified until reviewed,
 * proposed while its datasheet form waits, verified once approved (by whom and when); ERC, DRC, the BOM and
 * the fabrication export list parts that are not verified; the status is a property of the part, kept in the
 * project and exported to KiCad.
 */
import { describe, expect, it } from 'vitest';
import { buildBom, kicadSchematic, partStatusOf, runDrc, runErc, unverifiedParts } from '@hassassin/core';
import { buildFab } from '@hassassin/fab';
import { newProject, partDataKey, reviewOps, runTool, type PartData, type Project } from '@hassassin/tools';

const FORM = {
  mpn: 'TST358D',
  datasheet: 'https://example.com/tst358.pdf',
  package: { name: { value: 'SOIC-8', page: 20 }, pitch: { nom: 1.27, page: 20 }, lead_span: { max: 6.2, page: 20 }, lead_length: { max: 1.27, page: 20 }, lead_width: { max: 0.51, page: 20 } },
  pins: [['1', 'OUTA'], ['2', 'INA-'], ['3', 'INA+'], ['4', 'GND'], ['5', 'INB+'], ['6', 'INB-'], ['7', 'OUTB'], ['8', 'VCC']].map(([number, name]) => ({ number: number!, name: name!, page: 3 })),
};

async function project(): Promise<Project> {
  const p = newProject('t');
  await runTool(p, 'add_part', { kind: 'ic', x: 50, y: 50, ref: 'U1', pins: 8, mpn: 'TST358D' });
  await runTool(p, 'add_part', { kind: 'resistor', x: 80, y: 50 });
  await runTool(p, 'update_pcb', {});
  return p;
}
const status = (p: Project, type: 'symbol' | 'element') => partStatusOf([...p.doc.nodes.values()].find((n) => n.type === type && (n.props.ref ?? n.name) === 'U1')!.props);
const ercKinds = (p: Project) => runErc(p.doc, p.engine).violations.filter((v) => v.kind === 'partNotVerified').map((v) => v.message);
const drcKinds = (p: Project) => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.kind === 'partNotVerified').map((v) => v.message);

describe('verified status (A10)', () => {
  it('a part with an MPN is unverified until reviewed; ERC, DRC, BOM and fab list it; generic parts without an MPN are not counted', async () => {
    const p = await project();
    expect(unverifiedParts(p.doc).map((u) => [u.ref, u.status])).toEqual([['U1', 'unverified']]);
    expect(ercKinds(p)).toEqual(['U1 (TST358D) is not verified (not reviewed): review its symbol and footprint against the datasheet']);
    expect(drcKinds(p)).toEqual(['U1 (TST358D) is not verified (not reviewed): review its footprint against the datasheet']);
    expect(buildBom(p.doc).lines.find((l) => l.refs.includes('U1'))!.issues).toContain('not verified (unverified)');
    expect(buildFab(p.doc, p.engine, p.layers.map((l) => l.name), 't').notes[0]).toBe('1 part(s) not verified: U1 (TST358D, unverified)');
  });

  it('a proposed form marks the parts proposed; approving verifies them (who, when) on schematic and board, and the warnings go', async () => {
    const p = await project();
    await runTool(p, 'propose_part_data', FORM);
    expect(status(p, 'symbol').status).toBe('proposed');
    expect(status(p, 'element').status).toBe('proposed');
    expect(ercKinds(p)[0]).toMatch(/not verified \(proposed\)/);
    p.history.apply('approve', reviewOps(p.doc, 'TST358D', 'approve', 'Ana', undefined, new Date('2026-11-29T10:00:00Z')));
    expect(status(p, 'symbol')).toEqual({ status: 'verified', text: 'verified by Ana on 2026-11-29' });
    expect(status(p, 'element').status).toBe('verified');
    expect(p.doc.meta[partDataKey('TST358D')]).toMatchObject({ state: 'verified', by: 'Ana', at: '2026-11-29T10:00:00.000Z' });
    expect(ercKinds(p)).toEqual([]);
    expect(drcKinds(p)).toEqual([]);
    expect(buildBom(p.doc).lines.find((l) => l.refs.includes('U1'))!.status).toBe('verified');
    expect(buildFab(p.doc, p.engine, p.layers.map((l) => l.name), 't').notes.some((n) => /not verified/.test(n))).toBe(false);
    // Kept in the project and exported to KiCad as a property of the symbol.
    const sch = kicadSchematic(p.doc, p.engine, { project: 't' }).files.map((f) => f.text).join('\n');
    expect(sch).toContain('(property "Verification" "verified by Ana on 2026-11-29"');
    // One undo step takes it back.
    p.history.undo();
    expect(status(p, 'symbol').status).toBe('proposed');
  });

  it('rejecting leaves the part unverified (rejected); edits approved with it are kept; a new MPN brings its own status', async () => {
    const p = await project();
    await runTool(p, 'propose_part_data', FORM);
    p.history.apply('reject', reviewOps(p.doc, 'TST358D', 'reject', 'Ana', undefined, new Date('2026-11-29T10:00:00Z')));
    expect(status(p, 'symbol')).toEqual({ status: 'unverified', text: 'rejected by Ana on 2026-11-29' });
    expect((p.doc.meta[partDataKey('TST358D')] as PartData).state).toBe('rejected');
    expect(ercKinds(p)[0]).toMatch(/rejected by Ana/);
    const edited = { ...(p.doc.meta[partDataKey('TST358D')] as PartData), pins: FORM.pins.map((x) => (x.number === '8' ? { ...x, name: 'V+' } : x)) };
    p.history.apply('approve', reviewOps(p.doc, 'TST358D', 'approve', 'Ben', edited));
    expect(p.doc.meta[partDataKey('TST358D')]).toMatchObject({ state: 'verified', by: 'Ben', pins: expect.arrayContaining([expect.objectContaining({ number: '8', name: 'V+' })]) });
    await runTool(p, 'set_part_info', { ref: 'U1', mpn: 'OTHER-1' });
    expect(status(p, 'symbol')).toEqual({ status: 'unverified', text: 'not reviewed' });
    await runTool(p, 'set_part_info', { ref: 'U1', mpn: 'TST358D' });
    expect(status(p, 'symbol').status).toBe('verified');
    // A library part without a form can be approved as it is.
    const q = await project();
    q.history.apply('approve', reviewOps(q.doc, 'TST358D', 'approve', 'Ana'));
    expect(status(q, 'symbol').status).toBe('verified');
    expect(q.doc.meta[partDataKey('TST358D')]).toBeUndefined();
  });

  it('the fab export tool lists parts that are not verified', async () => {
    const p = await project();
    const files = new Map<string, unknown>();
    const r = await runTool(p, 'export_fab', { out: '/x/fab.zip' }, { writeFile: (path, data) => void files.set(path, data) });
    expect(r).toMatchObject({ unverified: [{ ref: 'U1', mpn: 'TST358D', status: 'unverified' }] });
  });
});
