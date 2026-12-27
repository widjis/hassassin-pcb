/** Comments that belong to objects (docs/10, E1). */
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { attachOps, commentsContainer, commentThreads, CommentView, genericFootprint, History, newThreadOps, parseDoc, stringifyDoc, type DocNode, type Op, type RuleValue, type Vec2 } from '@hassassin/core';
import { ensureComments, opsAllowed } from '@hassassin/sync';
import { beforeAll, describe, expect, it } from 'vitest';
import { ensureGeometry, newProject, runTool, type Project } from '../src/index.ts';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));

async function circuit(): Promise<Project> {
  const p = newProject('c');
  ensureComments(p.doc);
  await runTool(p, 'set_board_outline', { width: 60, height: 40 });
  await runTool(p, 'add_part', { kind: 'resistor', x: 50, y: 50, value: '1k', footprint: 'chip-0805' });
  await runTool(p, 'add_part', { kind: 'capacitor', x: 80, y: 50, value: '100n', footprint: 'chip-0805' });
  await runTool(p, 'connect_pins', { from: 'R1.1', to: 'C1.1', net: 'SIG' }).catch(async () => runTool(p, 'connect_pins', { from: 'R1.1', to: 'C1.1' }));
  await runTool(p, 'update_pcb', {});
  await runTool(p, 'move_part', { ref: 'R1', x: 110, y: 115 });
  await runTool(p, 'move_part', { ref: 'C1', x: 130, y: 115 });
  return p;
}
const el = (p: Project, ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
const view = (p: Project) => new CommentView(p.doc, p.engine, p.copper);
function comment(p: Project, n: DocNode[], at: Vec2, text = 'Too far', space: 'layout' | 'schematic' = 'layout', sheet?: string): DocNode {
  const t = newThreadOps(p.doc, { space, ...(sheet ? { sheet } : {}), ...at }, n.map((x) => view(p).anchor(x, at)), { text, author: 'Ana' });
  p.history.apply('Comment', t.ops);
  return p.doc.nodes.get(t.uid)!;
}
const state = (p: Project, t: DocNode) => view(p).state(p.doc.nodes.get(t.uid)!);
const at = (p: Project, t: DocNode, space = 'layout') => state(p, t).places.find((x) => x.space === space);
const near = (a: Vec2 | undefined, x: number, y: number) => {
  expect(a?.x).toBeCloseTo(x, 4);
  expect(a?.y).toBeCloseTo(y, 4);
};

const lay = (p: Project, net: string, y: number) => {
  const n = [...p.doc.nodes.values()].find((x) => x.type === 'net' && x.name === net)!;
  const rule = (name: string, value: RuleValue) => ({ name, value });
  p.history.apply('Trace', [{ op: 'add', parent: n.uid, index: 0, tree: { nodes: [{ uid: `tr${y}`, type: 'trace', name: '', props: {}, rules: [rule('start', { x: 110, y }), rule('end', { x: 130, y }), rule('layer', 'F.Cu')], parent: n.uid, children: [] }] } }]);
};

describe('a thread follows its object', () => {
  it('moves, turns and changes side with a part; shows at its symbol too', async () => {
    const p = await circuit();
    const t = comment(p, [el(p, 'R1')], { x: 111, y: 115.5 });
    near(at(p, t), 111, 115.5);
    await runTool(p, 'move_part', { ref: 'R1', x: 120, y: 120 });
    near(at(p, t), 121, 120.5);
    // Counter-clockwise on screen, y down: (1, 0.5) goes to (0.5, -1).
    await runTool(p, 'move_part', { ref: 'R1', x: 120, y: 120, rotation: 90 });
    near(at(p, t), 120.5, 119);
    await runTool(p, 'move_part', { ref: 'R1', x: 120, y: 120, rotation: 0 });
    // Turned over, a pad and the pin beside it stay together.
    const pad = p.doc.nodes.get(el(p, 'R1').children.find((u) => p.doc.nodes.get(u)?.props.number === '2')!)!;
    const onPad = comment(p, [pad], { x: 0, y: 0 });
    const beside = comment(p, [el(p, 'R1')], { x: at(p, onPad)!.x, y: at(p, onPad)!.y + 1 });
    await runTool(p, 'flip_part', { refs: ['R1'] });
    const [a, b] = [at(p, onPad)!, at(p, beside)!];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(1, 4);
    const sch = at(p, t, 'schematic')!;
    const sym = [...p.doc.nodes.values()].find((n) => n.type === 'symbol' && String(n.props.ref ?? n.name) === 'R1')!;
    const pos = p.engine.get(sym.uid, 'position')!.value as Vec2;
    near(sch, pos.x, pos.y);
    expect(state(p, onPad).objects[0]!.name).toBe('pad 2 of R1');
    expect(at(p, onPad, 'schematic')).toBeDefined();
  });

  it('stays where it was when the part goes, says so, comes back with undo, and can be attached again', async () => {
    const p = await circuit();
    const t = comment(p, [el(p, 'R1')], { x: 111, y: 115 });
    await runTool(p, 'move_part', { ref: 'R1', x: 118, y: 112 });
    p.history.apply('Delete', [{ op: 'remove', uid: el(p, 'R1').uid }]);
    expect(state(p, t)).toMatchObject({ attached: 'none', gone: ['R1'], objects: [] });
    near(at(p, t), 119, 112);
    p.history.undo();
    expect(state(p, t).attached).toBe('objects');
    near(at(p, t), 119, 112);
    expect(p.doc.nodes.get(t.uid)!.props.x).toBe(111);
    p.history.redo();
    const c1 = el(p, 'C1');
    p.history.apply('Attach', attachOps(p.doc.nodes.get(t.uid)!, { space: 'layout', x: 130, y: 115 }, [view(p).anchor(c1)]));
    expect(state(p, t)).toMatchObject({ attached: 'objects', gone: [] });
    near(at(p, t), 130, 115);
  });

  it('keeps along a trace, falls back to the net when it is routed again', async () => {
    const p = await circuit();
    const net = view(p).netOf(p.doc.nodes.get(el(p, 'R1').children.find((u) => p.doc.nodes.get(u)?.props.net)!)!)!;
    lay(p, net, 110);
    const tr = [...p.doc.nodes.values()].find((n) => n.type === 'trace')!;
    const t = comment(p, [tr], { x: 115, y: 110.3 });
    near(at(p, t), 115, 110);
    p.history.apply('Drag', (['start', 'end'] as const).map((k): Op => ({ op: 'setRule', uid: tr.uid, name: k, decl: { name: k, value: { x: k === 'start' ? 110 : 130, y: 108 } } })));
    near(at(p, t), 115, 108);
    p.history.apply('Unroute', [{ op: 'remove', uid: tr.uid }]);
    expect(state(p, t)).toMatchObject({ attached: 'net', objects: [] });
    expect(state(p, t).gone[0]).toContain(net);
    lay(p, net, 106);
    near(at(p, t), 115, 106);
    // Its net shows in the schematic as well.
    expect(at(p, t, 'schematic')).toBeDefined();
  });

  it('holds several objects; Update PCB with another footprint keeps it on the part', async () => {
    const p = await circuit();
    const t = comment(p, [el(p, 'R1'), el(p, 'C1')], { x: 111, y: 115 });
    expect(state(p, t).objects.map((o) => o.name)).toEqual(['R1', 'C1']);
    expect(genericFootprint('chip-0603')).toBeTruthy();
    await runTool(p, 'assign_footprint', { ref: 'R1', footprint: 'chip-0603' });
    await runTool(p, 'update_pcb', {});
    expect(state(p, t)).toMatchObject({ attached: 'objects', gone: [] });
    near(at(p, t), 111, 115);
    p.history.apply('Delete', [{ op: 'remove', uid: el(p, 'R1').uid }]);
    expect(state(p, t)).toMatchObject({ attached: 'objects', gone: ['R1'], objects: [{ name: 'C1' }] });
  });

  it('leaves old comments the points they were, also after saving', async () => {
    const p = await circuit();
    const c = commentsContainer(p.doc)!;
    const props = { text: 'Old', author: 'Bo', color: '#123456', createdAt: '2026-11-01T00:00:00Z', resolved: false, blocking: true, space: 'layout', x: 5, y: 6 };
    new History(p.doc).apply('x', [{ op: 'add', parent: c.uid, index: 0, tree: { nodes: [{ uid: 'old1', type: 'comment', name: '', props, rules: [], parent: c.uid, children: [] }] } }]);
    const doc = parseDoc(stringifyDoc(p.doc));
    expect(commentThreads(doc)[0]!.props).toEqual(props);
    p.engine.recompute();
    expect(state(p, p.doc.nodes.get('old1')!)).toEqual({ places: [{ space: 'layout', x: 5, y: 6 }], attached: 'point', objects: [], gone: [] });
  });
});

describe('who may do what', () => {
  it('a commenter writes, settles and attaches, but changes no words of others and nothing else', async () => {
    const p = await circuit();
    const theirs = comment(p, [el(p, 'R1')], { x: 111, y: 115 });
    const c = commentsContainer(p.doc)!;
    const mine = newThreadOps(p.doc, { space: 'layout', x: 1, y: 1 }, [], { text: 'Hi', author: 'Kim', role: 'comment' });
    expect(opsAllowed('comment', p.doc, mine.ops)).toBeNull();
    // Passing for an editor, also in a reply inside the thread, is refused.
    expect(opsAllowed('comment', p.doc, newThreadOps(p.doc, { space: 'layout', x: 1, y: 1 }, [], { text: 'Hi', author: 'Kim' }).ops)).toMatch(/say so/);
    const add = mine.ops[0] as Extract<Op, { op: 'add' }>;
    const fake: DocNode = { uid: 'fk', type: 'comment', name: '', props: { text: 'go', author: 'Ana' }, rules: [], parent: mine.uid, children: [] };
    expect(opsAllowed('comment', p.doc, [{ ...add, tree: { nodes: [{ ...add.tree.nodes[0]!, children: ['fk'] }, fake] } }])).toMatch(/say so/);
    p.history.apply('c', mine.ops);
    expect(opsAllowed('comment', p.doc, [{ op: 'setProp', uid: mine.uid, key: 'role', value: null }])).toMatch(/cannot be changed/);
    expect(opsAllowed('comment', p.doc, [{ op: 'setProp', uid: mine.uid, key: 'text', value: 'Hello' }])).toBeNull();
    expect(opsAllowed('comment', p.doc, [{ op: 'setProp', uid: theirs.uid, key: 'text', value: 'x' }])).toMatch(/own/);
    expect(opsAllowed('comment', p.doc, [{ op: 'remove', uid: theirs.uid }])).toMatch(/own/);
    expect(opsAllowed('comment', p.doc, [{ op: 'setProp', uid: theirs.uid, key: 'resolved', value: true }])).toBeNull();
    expect(opsAllowed('comment', p.doc, attachOps(theirs, { space: 'layout', x: 0, y: 0 }, []))).toBeNull();
    expect(opsAllowed('comment', p.doc, [{ op: 'setData', uid: el(p, 'R1').uid, key: 'anchors', value: [] }])).toMatch(/only change comments/);
    expect(opsAllowed('view', p.doc, mine.ops)).toMatch(/view/);
    expect(c.children).toHaveLength(2);
  });
});
