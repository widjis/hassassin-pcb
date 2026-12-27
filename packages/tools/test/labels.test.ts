import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bodyBox, boxDistance, labelBox, labelOwners, polesOf, runDrc } from '@hassassin/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { openProject, runTool, type Project } from '../src/index.ts';

const SOLAR = readFileSync(join(import.meta.dirname, '../../../apps/web/public/samples/solar.kicad_pcb'), 'utf8');
let p: Project;
const el = (ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
const label = (text: string) => [...p.doc.nodes.values()].find((n) => n.type === 'text' && p.engine.get(n.uid, 'text')?.value === text)!;
const pos = (uid: string) => p.engine.get(uid, 'position')!.value as { x: number; y: number };
const found = () => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => /^(label|textUnder|silkOver)/.test(v.kind));
const move = (ref: string, x: number, y: number, rotation?: number) => runTool(p, 'move_part', { ref, x, y, ...(rotation === undefined ? {} : { rotation }) });

describe('labels and the parts they are about', () => {
  beforeEach(() => {
    p = openProject([{ name: 'solar.kicad_pcb', text: SOLAR }]);
  });

  it('knows a label by the reference, value or net it names, and leaves titles alone', () => {
    const owners = Object.fromEntries([...labelOwners(p.doc, p.engine)].map(([u, e]) => [String(p.engine.get(u, 'text')!.value), e.name]));
    expect(owners).toEqual({ 'PV 1+ 2-': 'J1', NTC: 'J3', L1: 'L1', U2: 'U2', 'UPDI 3V': 'J4', U3: 'U3', U4: 'U4', 'BAT 1+ 2-': 'J2', 'JP1 OPEN': 'JP1' });
    expect(found()).toEqual([]);
  });

  it('a label beside its part goes along with it, in one undo step', async () => {
    const t = label('NTC').uid, a = pos(t), j = pos(el('J3').uid);
    await move('J3', j.x + 4, j.y + 1);
    expect(pos(t)).toEqual({ x: a.x + 4, y: a.y + 1 });
    await runTool(p, 'undo', {});
    expect([pos(t), pos(el('J3').uid)]).toEqual([a, j]);
  });

  it('a label left behind is reported with the part it stands beside, and put back', async () => {
    const t = label('BAT 1+ 2-').uid;
    p.history.apply('Leave it behind', [{ op: 'setRule', uid: t, name: 'position', decl: { name: 'position', value: { x: 140, y: 133 } } }]);
    p.engine.recompute();
    expect(found().map((v) => v.message)).toContainEqual(expect.stringMatching(/"BAT 1\+ 2-" is about J2, but stands [\d.]+ mm away from it, beside \w+/));
    await runTool(p, 'tidy_texts', {});
    expect(found().filter((v) => v.uids.includes(t))).toEqual([]);
    const own = [...labelOwners(p.doc, p.engine)].filter(([, e]) => e.name === 'J2').map(([u]) => u);
    for (const u of own) expect(boxDistance(labelBox(p.doc, p.engine, p.doc.nodes.get(u)!)!, bodyBox(p.doc, p.engine, el('J2'), p.copper))).toBeLessThanOrEqual(3);
  });

  it('+ and - the wrong way round are an error; each mark goes to its own pole', async () => {
    // Lying along the top edge with pin 1 on the right, "1+ 2-" reads reversed.
    p.history.apply('Turn', [{ op: 'setRule', uid: el('J2').uid, name: 'rotation', decl: { name: 'rotation', value: 180 } }, { op: 'setRule', uid: el('J2').uid, name: 'position', decl: { name: 'position', value: { x: 137, y: 105.6 } } }]);
    p.engine.recompute();
    const poles = () => polesOf(p.doc, p.engine, el('J2'), p.copper)!;
    const bad = () => found().filter((v) => v.kind === 'labelPoles');
    const lies = Math.abs(poles().plus.x - poles().minus.x) > Math.abs(poles().plus.y - poles().minus.y);
    expect(lies).toBe(true);
    const reversed = poles().plus.x > poles().minus.x;
    p.history.apply('Text', [{ op: 'setRule', uid: label('BAT 1+ 2-').uid, name: 'text', decl: { name: 'text', value: reversed ? 'BAT 1+ 2-' : 'BAT 2- 1+' } }]);
    p.engine.recompute();
    expect(bad().map((v) => v.severity)).toEqual(['error']);
    const r = (await runTool(p, 'tidy_texts', {})) as { noRoom: string[] };
    expect(r.noRoom).toEqual([]);
    expect(bad()).toEqual([]);
    for (const [mark, pole, other] of [['+', poles().plus, poles().minus], ['-', poles().minus, poles().plus]] as const) {
      const n = [...p.doc.nodes.values()].find((x) => x.type === 'text' && x.props.labelFor === 'J2' && p.engine.get(x.uid, 'text')!.value === mark)!;
      const d = (q: { x: number; y: number }) => Math.hypot(pos(n.uid).x - q.x, pos(n.uid).y - q.y);
      expect(d(pole)).toBeLessThan(d(other));
    }
    // The marks swapped by hand: found again.
    const [a, b] = ['+', '-'].map((m) => [...p.doc.nodes.values()].find((x) => x.type === 'text' && x.props.labelFor === 'J2' && p.engine.get(x.uid, 'text')!.value === m)!);
    const [pa, pb] = [pos(a!.uid), pos(b!.uid)];
    p.history.apply('Swap', [{ op: 'setRule', uid: a!.uid, name: 'position', decl: { name: 'position', value: pb } }, { op: 'setRule', uid: b!.uid, name: 'position', decl: { name: 'position', value: pa } }]);
    p.engine.recompute();
    expect(bad()).toHaveLength(2);
  });

  it('add_text takes the part a text is about, and refuses one that is not there', async () => {
    const at = pos(el('J3').uid);
    const r = (await runTool(p, 'add_text', { text: 'SENSOR', x: at.x + 20, y: at.y, for: 'J3' })) as { uid: string };
    expect(found().filter((v) => v.kind === 'labelAway').map((v) => v.uids[0])).toEqual([r.uid]);
    await expect(runTool(p, 'add_text', { text: 'X', x: 120, y: 110, for: 'J99' })).rejects.toThrow(/J99/);
  });
});
