/** The review before export (docs/10, E7), with ten planted faults that were chosen before the checks were written. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { agentOpsAllowed, commentReplies, commentThreads, isFinding, reviewDesign, settleFindingOps, type DocNode, type Op, type Vec2 } from '@hassassin/core';
import { ensureGeometry, openProject, runTool, type Project } from '../src/index.ts';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));
const DIR = join(import.meta.dirname, '../../../apps/web/public/samples');
let p: Project;
beforeEach(() => {
  p = openProject([{ name: 'solar.kicad_pcb', text: readFileSync(join(DIR, 'solar.kicad_pcb'), 'utf8') }, ...readdirSync(join(DIR, 'solar-sch')).filter((f) => f.endsWith('.kicad_sch')).map((f) => ({ name: f, text: readFileSync(join(DIR, 'solar-sch', f), 'utf8') }))]);
});
const all = (type: string) => [...p.doc.nodes.values()].filter((n) => n.type === type);
const part = (ref: string): DocNode => all('element').find((n) => n.name === ref)!;
const symbol = (ref: string): DocNode => all('symbol').find((n) => String(n.props.ref ?? n.name) === ref)!;
const at = (u: string) => p.engine.get(u, 'position')!.value as Vec2;
const apply = (...ops: Op[]) => (p.history.apply('Fault', ops), p.engine.recompute());
const moveTo = (ref: string, x: number, y: number): Op => ({ op: 'setRule', uid: part(ref).uid, name: 'position', decl: { name: 'position', value: { x, y } } });
type Row = { key: string; area: string; finding: string; evidence: string; objects: string[]; state: string; comment?: number };
const look = async () => (await runTool(p, 'review_design', {})) as { findings: Row[]; notLookedAt: string[]; checks: { ercErrors: number }; noLongerFound?: unknown[] };
const post = async (a: Record<string, unknown> = { keys: ['all'] }) => (await runTool(p, 'post_findings', a)) as { posted: number; alreadyOpen: number; settledByAPerson: number };
const settle = (t: DocNode) => apply({ op: 'setProp', uid: t.uid, key: 'resolved', value: true }, ...settleFindingOps(p.doc, t));

function plant() {
  const c20 = at(part('C20').uid);
  apply(moveTo('C20', c20.x, c20.y + 8)); // 1
  apply(...['C22', 'R6', 'R11'].flatMap((r): Op[] => [{ op: 'remove', uid: part(r).uid }, { op: 'remove', uid: symbol(r).uid }])); // 2, 3, 10
  const [a, b] = part('D1').children.map((u) => p.doc.nodes.get(u)!).filter((n) => n.type === 'pad');
  apply({ op: 'setProp', uid: a!.uid, key: 'net', value: b!.props.net! }, { op: 'setProp', uid: b!.uid, key: 'net', value: a!.props.net! }); // 4
  apply(moveTo('J3', 125, 128)); // 5
  // 6: a stretch between two tracks of /SYS.
  const sys = all('net').find((n) => n.name === '/SYS')!.children.filter((u) => p.doc.nodes.get(u)!.type === 'trace');
  const k = (v: Vec2) => `${Math.round(v.x * 1e3)},${Math.round(v.y * 1e3)}`;
  const end = (u: string, e: string) => k(p.engine.get(u, e)!.value as Vec2);
  const wide = (u: string) => Number(p.engine.get(u, 'traceWidth')!.value) >= 0.3;
  const joined = (u: string, e: string) => sys.some((o) => o !== u && wide(o) && [end(o, 'start'), end(o, 'end')].includes(end(u, e)));
  const mid = sys.find((u) => wide(u) && joined(u, 'start') && joined(u, 'end'))!;
  apply({ op: 'setRule', uid: mid, name: 'traceWidth', decl: { name: 'traceWidth', value: 0.15 } });
  // 7: both references shown at one place.
  const r8 = part('R8'), r7 = part('R7');
  for (const el of [r7, r8]) {
    const t = el.children.map((u) => p.doc.nodes.get(u)!).find((n) => n.type === 'text' && String(p.engine.get(n.uid, 'text')?.value ?? n.name) === el.name)!;
    const o = at(el.uid);
    apply({ op: 'setRule', uid: t.uid, name: 'visible', decl: { name: 'visible', value: true } }, { op: 'setRule', uid: t.uid, name: 'layer', decl: { name: 'layer', value: 'F.SilkS' } }, { op: 'setRule', uid: t.uid, name: 'position', decl: { name: 'position', value: { x: 125 - o.x, y: 132 - o.y } } });
  }
  apply({ op: 'setProp', uid: part('R9').uid, key: 'Value', value: '47k' }); // 8
  for (const n of [part('R12'), symbol('R12')]) apply({ op: 'setProp', uid: n.uid, key: 'Value', value: '1M' }); // 9
}

describe('the review before export (E7)', () => {
  it('finds seven or more of ten planted faults, and nothing that is not so on the board without them', async () => {
    const before = (await look()).findings;
    // Looked at by hand: three capacitors near screws, references hidden on purpose, no part numbers,
    // and two paths behind the 2 A fuses (VBUS, BAT_CHG) at 0.2 and 0.6 mm, where 2 A wants 0.8 mm. All true.
    expect(before.map((f) => f.key.split(':')[0]).sort()).toEqual(['measure-board-stress', 'measure-board-stress', 'measure-board-stress', 'no-mpn', 'no-reference', 'supply-width', 'supply-width']);
    plant();
    const now = (await look()).findings.filter((f) => !before.some((b) => b.key === f.key));
    const hit = (check: RegExp, object: RegExp) => now.some((f) => check.test(f.key) && object.test(`${f.finding} ${f.objects.join()}`));
    const found = {
      '1 C20 far from U2': hit(/^measure-decoupling/, /C20/),
      '2 no capacitor at U3': hit(/^(measure-decoupling|no-capacitor)/, /U3/),
      '3 no pull-up on SDA': hit(/^i2c-pullup/, /SDA/),
      '4 D1 turned round': hit(/./, /D1/),
      '5 J3 in the middle': hit(/^connector-inside/, /J3/),
      '6 narrow stretch in SYS': hit(/^supply-neck/, /SYS/),
      '7 texts on each other': hit(/^text-overlap/, /R7.*R8|R8.*R7/),
      '8 R9 differs': hit(/^differs-Value/, /R9/),
      '9 divider value': hit(/./, /R12/),
      '10 gate open': hit(/^gate-open/, /Q1/),
    };
    if (process.env.REVIEW_SHOW) console.log(JSON.stringify({ found, now: now.map((f) => `${f.area}: ${f.finding} [${f.evidence}]`) }, null, 1));
    // The two nobody can see without knowing what the circuit is for; the answer says that it did not look there.
    expect(Object.entries(found).filter(([, y]) => !y).map(([n]) => n)).toEqual(['4 D1 turned round', '9 divider value']);
    expect((await look()).notLookedAt.join()).toMatch(/values, ratings, polarity/);
  });

  it('every finding has an object and evidence, and twice makes no duplicates', async () => {
    plant();
    const { findings } = await look();
    for (const f of findings) expect(f.objects.length > 0 && f.evidence.length > 10, f.key).toBe(true);
    const first = await post();
    expect(first.posted).toBe(findings.length);
    const n = commentThreads(p.doc).length;
    expect(await post()).toMatchObject({ posted: 0, alreadyOpen: findings.length });
    expect(commentThreads(p.doc)).toHaveLength(n);
    expect(commentThreads(p.doc).every((t) => isFinding(t) && t.props.agent && !commentReplies(p.doc, t).length)).toBe(true);
    // One step to take them all off again.
    p.history.undo();
    expect(commentThreads(p.doc)).toHaveLength(0);
  });

  it('what a person settled stays away until its objects change', async () => {
    await post();
    const t = commentThreads(p.doc).find((x) => String(x.props.text).includes('C22'))!;
    settle(t);
    expect((await look()).findings.find((f) => f.objects.some((o) => /C22/.test(o)) && f.area === 'Placement')!.state).toBe('settled');
    expect(await post()).toMatchObject({ posted: 0, settledByAPerson: 1 });
    // Something else moves: still settled. C22 itself moves, still too near the hole: told again.
    const r1 = at(part('R1').uid);
    apply(moveTo('R1', r1.x + 1, r1.y));
    expect((await post()).settledByAPerson).toBe(1);
    const c22 = at(part('C22').uid);
    apply(moveTo('C22', c22.x + 0.2, c22.y));
    expect(await post()).toMatchObject({ posted: 1 });
    expect(String(commentThreads(p.doc).at(-1)!.props.text)).toMatch(/settled before; its objects changed/);
  });

  it('a finding about a list of parts comes back when the list changes, not when a part moves', async () => {
    await post();
    settle(commentThreads(p.doc).find((x) => /manufacturer part number/.test(String(x.props.text)))!);
    const c = at(part('R1').uid);
    apply(moveTo('R1', c.x + 1, c.y));
    expect((await look()).findings.find((f) => f.key === 'no-mpn')!.state).toBe('settled');
    apply({ op: 'setProp', uid: part('R1').uid, key: 'MPN', value: 'RC0603FR-0710KL' });
    expect((await look()).findings.find((f) => f.key === 'no-mpn')!.state).toBe('changed');
  });

  it('takes findings of the agent only with an object and evidence, once per object and area', async () => {
    const f = { area: 'signals', text: 'R12 and R13 set the wrong level', objects: ['R12', 'R13'], evidence_kind: 'value', evidence: 'R12 is 1M, R13 is 100k: 0.33 V at the input' };
    await expect(post({ own: [{ ...f, objects: [] }] })).rejects.toThrow(/names no object/);
    await expect(post({ own: [{ ...f, evidence: '' }] })).rejects.toThrow(/no evidence/);
    await expect(post({ own: [{ ...f, evidence_kind: 'datasheet', evidence: 'the datasheet says so' }] })).rejects.toThrow(/the page/);
    await expect(post({ own: [{ ...f, evidence: 'looks wrong' }] })).rejects.toThrow(/number/);
    await expect(post({ keys: ['made-up'] })).rejects.toThrow(/Not a finding/);
    expect((await post({ own: [f] })).posted).toBe(1);
    expect(await post({ own: [{ ...f, text: 'The divider is wrong' }] })).toMatchObject({ posted: 0, alreadyOpen: 1 });
  });

  it('finds nothing untrue on a board without its schematic, and says that it is missing', () => {
    const b = openProject([{ name: 'solar.kicad_pcb', text: readFileSync(join(DIR, 'solar.kicad_pcb'), 'utf8') }]);
    const r = reviewDesign(b.doc, b.engine, b.copper);
    expect(r.findings.map((f) => f.key.split(':')[0]).sort()).toEqual(['measure-board-stress', 'measure-board-stress', 'measure-board-stress', 'no-mpn', 'no-reference', 'supply-width', 'supply-width']);
    expect(r.notLookedAt.join()).toMatch(/needs the schematic/);
  });

  it('an agent can post findings, but not undo what a person decided about one', async () => {
    await post();
    const [a, b] = commentThreads(p.doc);
    expect(agentOpsAllowed(p.doc, [{ op: 'remove', uid: a!.uid }])).toBeNull();
    settle(a!);
    expect(agentOpsAllowed(p.doc, [{ op: 'remove', uid: a!.uid }])).toMatch(/a person resolved/);
    expect(agentOpsAllowed(p.doc, [{ op: 'setData', uid: a!.uid, key: 'finding', value: null }])).toMatch(/mark of a finding/);
    expect(agentOpsAllowed(p.doc, settleFindingOps(p.doc, b!).concat({ op: 'setProp', uid: b!.uid, key: 'resolved', value: true }))).toMatch(/Only a person/);
  });

  it('says when an open finding is no longer there', async () => {
    await post();
    const c22 = at(part('C22').uid);
    apply(moveTo('C22', c22.x - 6, c22.y - 6));
    expect((await look()).noLongerFound).toHaveLength(1);
  });

  it('holds a supply to the width somebody chose for it', () => {
    const net = all('net').find((n) => n.name === '/SYS')!;
    apply({ op: 'setRule', uid: net.uid, name: 'traceWidth', decl: { name: 'traceWidth', value: 0.5 } });
    const f = reviewDesign(p.doc, p.engine, p.copper).findings.find((x) => x.key.startsWith(`supply-width:`) && x.text.startsWith('SYS'))!;
    expect(f.evidence.text).toMatch(/0\.5 mm wanted/);
  });
});
