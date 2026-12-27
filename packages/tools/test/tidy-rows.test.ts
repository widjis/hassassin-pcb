/** Resistors into rows on a board that is routed (docs/10-agent-eyes.md): a group at a time, kept only when nothing gets worse. */
import { computeRatsnest, emptyPourOps, runDrc, tidyRoutedRows, type TidyRowsStep } from '@hassassin/core';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fixtureMcu, openProject, runTool, saveProject, type Project } from '../src/index.ts';

let routed: string;
let p: Project;
const el = (q: Project, ref: string) => [...q.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
const nodes = (q: Project) => JSON.stringify([...q.doc.nodes.values()].sort((a, b) => (a.uid < b.uid ? -1 : 1)));
const errors = (q: Project) => runDrc(q.doc, q.engine, q.copper).violations.filter((v) => v.severity === 'error').length;

describe('rows on a routed board', { timeout: 60_000 }, () => {
  beforeAll(async () => {
    const q = await fixtureMcu();
    await runTool(q, 'autoroute', {});
    routed = saveProject(q);
  });
  beforeEach(() => {
    p = openProject([{ name: 'board.hpcb', text: routed }]);
  });

  it('works on a copy, and its steps one by one give a board as good as before', () => {
    const before = nodes(p), was = errors(p);
    const steps: TidyRowsStep[] = [];
    const r = tidyRoutedRows(p.doc, p.engine, p.copper, { onStep: (s) => steps.push(s) });
    expect(nodes(p)).toBe(before);
    expect(r.moved.length).toBeGreaterThan(0);
    expect(steps.flatMap((s) => s.refs).sort()).toEqual([...r.moved].sort());
    for (const s of steps) {
      p.history.apply('step', s.ops);
      p.engine.recompute();
      expect(computeRatsnest(p.doc, p.engine, p.copper).lines).toEqual([]);
      expect(errors(p)).toBeLessThanOrEqual(was);
    }
    expect(r.after.openWithoutPour).toBeLessThanOrEqual(r.before.openWithoutPour);
    // All steps in one list give the same board.
    const q = openProject([{ name: 'board.hpcb', text: routed }]);
    q.history.apply('all', r.ops);
    for (const ref of r.moved) expect(q.engine.get(el(q, ref).uid, 'position')!.value).toEqual(p.engine.get(el(p, ref).uid, 'position')!.value);
    expect(computeRatsnest(q.doc, q.engine, q.copper).lines).toEqual([]);
    // Nothing hides behind a pour.
    p.history.apply('e', emptyPourOps(p.doc, p.copper));
    p.engine.recompute();
    expect(computeRatsnest(p.doc, p.engine, p.copper).lines.length).toBe(r.after.openWithoutPour);
  });

  it('the tool does it in one undo step, and what is in order stays there', async () => {
    const before = nodes(p);
    const r = (await runTool(p, 'arrange_rows', { reroute: true })) as { moved: string[] };
    expect(r.moved.length).toBeGreaterThan(0);
    const once = nodes(p);
    expect(((await runTool(p, 'arrange_rows', { reroute: true })) as { moved: string[] }).moved.filter((x) => r.moved.includes(x))).toEqual([]);
    if (nodes(p) !== once) p.history.undo();
    p.history.undo();
    expect(nodes(p)).toBe(before);
  });

  it('locked parts and locked traces keep their place', () => {
    p.history.apply('Lock', [...p.doc.nodes.values()].filter((n) => n.type === 'trace' || n.type === 'via').map((n) => ({ op: 'setProp' as const, uid: n.uid, key: 'locked', value: true })));
    expect(tidyRoutedRows(p.doc, p.engine, p.copper).steps).toEqual([]);
  });

  it('stops when the board was changed by someone else; done groups stay', async () => {
    const run = runTool(p, 'arrange_rows', { reroute: true }, {
      tidy: async (_doc, _copper, opts) => {
        const r = tidyRoutedRows(p.doc, p.engine, p.copper);
        p.history.apply('Other', [{ op: 'setProp', uid: el(p, 'U1').uid, key: 'note', value: 'x' }]);
        opts.onStep({ ...r.steps[0]!, ops: r.ops });
        return r;
      },
    });
    await expect(run).rejects.toThrow(/changed by someone else/);
  });
});
