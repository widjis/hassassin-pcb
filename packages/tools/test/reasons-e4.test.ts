/** Reasons for a position (docs/10, E4). */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { agentOpsAllowed, copyBoardItems, footprintFromElement, footprintSwapOps, newReasonId, pasteBoardOps, reasonsOf, reasonStates, setReasonsOp, type DocNode, type PlaceReason } from '@hassassin/core';
import { openProject, runTool, saveProject, type Project } from '@hassassin/tools';

const DIR = join(import.meta.dirname, '../../../apps/web/public/samples');
let p: Project;
beforeEach(() => {
  p = openProject([{ name: 'solar.kicad_pcb', text: readFileSync(join(DIR, 'solar.kicad_pcb'), 'utf8') }, ...readdirSync(join(DIR, 'solar-sch')).filter((f) => f.endsWith('.kicad_sch')).map((f) => ({ name: f, text: readFileSync(join(DIR, 'solar-sch', f), 'utf8') }))]);
});
const part = (ref: string, q = p): DocNode => [...q.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
const at = (ref: string) => p.engine.get(part(ref).uid, 'position')!.value as { x: number; y: number };
const state = (ref: string) => reasonStates(p.doc, p.engine, p.copper, { el: part(ref).uid });
const reason = (o: Partial<PlaceReason> = {}): PlaceReason => ({ id: newReasonId(), text: 'Near its pin', source: 'owner', ...o });
const near = { ref: 'C20', text: 'Supply capacitor right at the pin', measure: 'decoupling', source: 'rule', source_ref: 'decoupling' };

describe('reasons for a position (E4)', () => {
  it('a move breaks a reason, and moving back mends it', async () => {
    const set = (await runTool(p, 'set_reason', near)) as { state: string; measured: string };
    expect(set.state).toBe('kept');
    expect(set.measured).toMatch(/at most 5 mm/);
    const was = at('C20');
    const moved = (await runTool(p, 'move_part', { ref: 'C20', x: was.x, y: was.y + 8 })) as { reasonsBroken?: { part: string }[] };
    expect(moved.reasonsBroken).toMatchObject([{ part: 'C20', state: 'broken' }]);
    expect((await runTool(p, 'run_drc', {})) as object).toMatchObject({ reasonsBroken: [{ part: 'C20' }] });
    const back = (await runTool(p, 'move_part', { ref: 'C20', x: was.x, y: was.y })) as { reasonsBroken?: unknown; reasonsKeptAgain?: string[] };
    expect(back.reasonsBroken).toBeUndefined();
    expect(back.reasonsKeptAgain).toHaveLength(1);
    expect(state('C20')[0]!.state).toBe('kept');
  });

  it('a note is never shown as checked, and a source has to be named', async () => {
    const r = (await runTool(p, 'set_reason', { ref: 'J1', text: 'The cable comes from the left', source: 'project', source_ref: 'Enclosure drawing' })) as { state: string; measured: string };
    expect(r).toMatchObject({ state: 'note', measured: 'a note, not measured' });
    await expect(runTool(p, 'set_reason', { ...near, source_ref: 'nothing' })).rejects.toThrow(/No placement rule/);
    await expect(runTool(p, 'set_reason', { ...near, source: 'datasheet', source_ref: 'TPS54331' })).rejects.toThrow(/page/);
    await expect(runTool(p, 'set_reason', { ...near, source: 'comment' })).rejects.toThrow(/comment thread/);
    await expect(runTool(p, 'set_reason', { ...near, measure: 'crystal', source: 'project', source_ref: 'x' })).rejects.toThrow(/not measured on C20/);
  });

  it('measures the distance to a part, and says when that part is gone', async () => {
    await runTool(p, 'set_reason', { ref: 'C20', text: 'Beside the regulator', measure: 'distance', to: 'U2', at_most: 5, source: 'project', source_ref: 'x' });
    expect(state('C20')[0]).toMatchObject({ state: 'kept', unit: 'mm' });
    p.history.apply('Remove', [{ op: 'remove', uid: part('U2').uid }]);
    p.engine.recompute();
    expect(state('C20')[0]!.state).toBe('lost');
    p.history.undo();
    p.engine.recompute();
    expect(state('C20')[0]!.state).toBe('kept');
  });

  it('stays through another footprint, a copy, undo and the file', () => {
    const list = [reason({ measure: 'distance', to: part('U2').uid, limit: 5 }), reason({ text: 'note' })];
    p.history.apply('Reason', [setReasonsOp(part('C20'), list)]);
    const saved = openProject([{ name: 'a.hpcb', text: saveProject(p) }]);
    expect(reasonsOf(part('C20', saved))).toEqual(list);
    // Copied with the regulator the distance is to its copy; copied alone it is a note.
    const copy = (refs: string[]) => {
      const c = pasteBoardOps(p.doc, p.engine, p.copper, copyBoardItems(p.doc, p.engine, p.copper, refs.map((r) => part(r).uid))!, { x: 60, y: 0 });
      const nodes = c.ops.flatMap((o) => (o.op === 'add' ? o.tree.nodes : []));
      return { nodes, el: nodes.find((n) => n.type === 'element' && reasonsOf(n).length)! };
    };
    const both = copy(['C20', 'U2']);
    const to = reasonsOf(both.el)[0]!.to!;
    expect(to).not.toBe(part('U2').uid);
    expect(both.nodes.some((n) => n.uid === to)).toBe(true);
    expect(reasonsOf(both.el)[0]!.id).not.toBe(list[0]!.id);
    expect(reasonsOf(copy(['C20']).el)[0]!.measure).toBeUndefined();
    const fp = footprintFromElement(p.doc, p.engine, part('C20').uid, p.copper)!;
    p.history.apply('Swap', footprintSwapOps(p.doc, part('C20'), { ...fp, name: 'Other:C' }, { ref: 'C20', value: '1u' }));
    expect(reasonsOf(part('C20'))).toEqual(list);
    p.history.undo();
    p.history.undo();
    expect(reasonsOf(part('C20'))).toEqual([]);
  });

  it('an agent changes only its own reasons', async () => {
    const person = reason();
    p.history.apply('Reason', [setReasonsOp(part('C20'), [person])]);
    expect(agentOpsAllowed(p.doc, [setReasonsOp(part('C20'), [])])).toMatch(/Only a person/);
    expect(agentOpsAllowed(p.doc, [setReasonsOp(part('C20'), [person, reason()])])).toMatch(/has to say so/);
    await expect(runTool(p, 'remove_reason', { ref: 'C20', id: person.id })).rejects.toThrow(/Only a person/);
    const r = (await runTool(p, 'set_reason', { ref: 'C20', text: 'mine', source: 'project', source_ref: 'x' })) as { id: string };
    await runTool(p, 'remove_reason', { ref: 'C20', id: r.id });
    expect(reasonsOf(part('C20'))).toEqual([person]);
  });

  it('links the comment that led to it', async () => {
    const c = (await runTool(p, 'add_comment', { targets: ['C20'], text: 'Too far away' })) as Record<string, unknown>;
    const id = String(c.id ?? (c.comment as { id?: string } | undefined)?.id);
    const r = (await runTool(p, 'set_reason', { ref: 'C20', text: 'Asked for in a comment', source: 'comment', thread: id })) as { thread?: string };
    expect(r.thread).toBe(id);
  });
});
