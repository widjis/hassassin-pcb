/** Placement tools (docs/10, E3 and E3a) on the solar board. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { partInfos } from '@hassassin/core';
import { openProject, runTool, type Project } from '@hassassin/tools';

const DIR = join(import.meta.dirname, '../../../apps/web/public/samples');
let p: Project;
beforeEach(() => {
  p = openProject([{ name: 'solar.kicad_pcb', text: readFileSync(join(DIR, 'solar.kicad_pcb'), 'utf8') }, ...readdirSync(join(DIR, 'solar-sch')).filter((f) => f.endsWith('.kicad_sch')).map((f) => ({ name: f, text: readFileSync(join(DIR, 'solar-sch', f), 'utf8') }))]);
});
type Row = { measure: string; what: string; value: number; ok?: boolean };
const report = async (a = {}) => (await runTool(p, 'placement_report', a)) as { measures: Row[]; leftOut?: string; overLimit: number };

describe('placement tools', () => {
  it('knows what every part of the solar board is', () => {
    const kinds = Object.fromEntries(partInfos(p.doc).map((x) => [x.ref, x.kind]));
    expect(Object.values(kinds)).not.toContain('unknown');
    expect(kinds).toMatchObject({ U1: 'charger', U2: 'linear-regulator', U3: 'microcontroller', U4: 'analog', C1: 'bootstrap-capacitor', C2: 'bootstrap-capacitor', C10: 'decoupling-capacitor', L1: 'inductor', J1: 'connector', JP1: 'jumper', H1: 'mounting-hole' });
  });

  it('reports the whole board, a part and a block', async () => {
    const all = await report();
    expect(all.measures.find((m) => m.what === 'U1 PMID to C10')).toMatchObject({ value: 0.74, ok: true });
    expect(all.leftOut).toMatch(/capacitors are far enough/);
    const u2 = await report({ refs: ['U2'] });
    expect(u2.measures.length).toBeGreaterThan(1);
    expect(u2.measures.every((m) => /U2|SYS|VLOGIC/.test(m.what))).toBe(true);
    await expect(report({ block: 'Nowhere' })).rejects.toThrow(/Blocks:/);
    expect((await report({ block: 'Power converter' })).measures.length).toBeGreaterThan(3);
  });

  it('a move, a flip and undo report what changed', async () => {
    const before = await report({ measures: ['decoupling'] });
    const c20 = [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === 'C20')!;
    const at = p.engine.get(c20.uid, 'position')!.value as { x: number; y: number };
    const r = (await runTool(p, 'move_part', { ref: 'C20', x: at.x, y: at.y + 8 })) as { placement: { worse: number; changed: { measure: string; what: string; now?: string }[] } };
    expect(r.placement.worse).toBeGreaterThan(0);
    expect(r.placement.changed[0]).toMatchObject({ measure: 'Decoupling distance', what: 'U2 SYS to C20', now: 'over its limit' });
    p.history.undo();
    expect(await report({ measures: ['decoupling'] })).toEqual(before);
    const f = (await runTool(p, 'flip_part', { refs: ['C20'] })) as { placement: { changed: unknown[] } };
    expect(Array.isArray(f.placement.changed)).toBe(true);
  });

  it('gives the rules of parts and takes a datasheet limit only with its page', async () => {
    const r = (await runTool(p, 'placement_rules', { refs: ['U1', 'C10', 'C16'] })) as { parts: { parts: string[]; kind: string; rules: { id: string; source: string }[] }[] };
    expect(r.parts.map((x) => x.kind)).toEqual(expect.arrayContaining(['battery charger', 'decoupling capacitor']));
    expect(r.parts.find((x) => x.parts.includes('C10'))!.parts).toContain('C16');
    expect(r.parts.find((x) => x.parts.includes('U1'))!.rules.map((x) => x.id)).toContain('converter-input');
    expect(await runTool(p, 'placement_rules', {})).toMatchObject({ kinds: { charger: 'U1' } });
    await expect(runTool(p, 'set_placement_limit', { ref: 'U1', measure: 'decoupling', limit: 1, source: 'I think so' })).rejects.toThrow(/page/);
    const l = (await runTool(p, 'set_placement_limit', { ref: 'U1', measure: 'decoupling', limit: 1, source: 'BQ25798 datasheet, page 139' })) as { measures: (Row & { level: string; goesBefore?: string[] })[] };
    expect(l.measures.find((m) => m.what === 'U1 REGN to C19')).toMatchObject({ ok: false, level: 'datasheet', goesBefore: ['decoupling (general): 5 mm'] });
    await runTool(p, 'set_placement_limit', { ref: 'U1', measure: 'decoupling', remove: true });
    expect((await report({ refs: ['C19'], measures: ['decoupling'] })).measures[0]).toMatchObject({ ok: true });
  });
});
