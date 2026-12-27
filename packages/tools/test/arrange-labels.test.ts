import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arrangeLabels, bodyBox, boxDistance, labelBox, ownership, referenceText, runDrc } from '@hassassin/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { openProject, runTool, type Project } from '../src/index.ts';

const SOLAR = readFileSync(join(import.meta.dirname, '../../../apps/web/public/samples/solar.kicad_pcb'), 'utf8');
let p: Project;
const el = (ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
const refOf = (ref: string) => referenceText(p.doc, p.engine, el(ref))!;
const found = (kind: RegExp) => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => kind.test(v.kind));
type Result = { placed: number; noRoom: string[]; onVia: string[] };

describe('arrange_labels: all references placed together', { timeout: 30_000 }, () => {
  beforeEach(() => {
    p = openProject([{ name: 'solar.kicad_pcb', text: SOLAR }]);
  });

  it('shows the references clear of parts, pads and each other, in one undo step', async () => {
    const before = found(/^(silkOverPad|textUnderPart|label)/).length;
    const r = (await runTool(p, 'arrange_labels', {})) as Result;
    expect(r.placed).toBeGreaterThan(40);
    expect(found(/^(silkOverPad|textUnderPart|label)/).length).toBeLessThanOrEqual(before);
    expect(found(/^labelUnclear/)).toEqual([]);
    const shown = [...p.doc.nodes.values()].filter((n) => n.type === 'element').flatMap((e) => {
      const t = referenceText(p.doc, p.engine, e);
      const box = t && labelBox(p.doc, p.engine, t);
      return box ? [{ ref: e.name, box, layer: String(p.engine.get(t.uid, 'layer')!.value) }] : [];
    });
    for (const a of shown) for (const b of shown) if (a.ref < b.ref && a.layer === b.layer) expect([a.ref, b.ref, boxDistance(a.box, b.box) > 0.1]).toEqual([a.ref, b.ref, true]);
    // A second run finds nothing better.
    expect(arrangeLabels(p.doc, p.engine, p.copper).ops).toEqual([]);
    await runTool(p, 'undo', {});
    expect(p.engine.get(refOf('C10').uid, 'visible')?.value).toBe(false);
  });

  it('a part without a clear place is hidden and named, a locked text stays, refs limits the run', async () => {
    const t = refOf('R5');
    p.history.apply('lock', [{ op: 'setProp', uid: t.uid, key: 'locked', value: true }]);
    const r = (await runTool(p, 'arrange_labels', { refs: ['R5', 'R6'] })) as Result;
    expect(r.placed + r.noRoom.length).toBe(1);
    // Letters larger than any room beside a capacitor.
    const big = (await runTool(p, 'arrange_labels', { refs: ['C10'], size: 5, min_size: 5 })) as Result;
    expect(big).toMatchObject({ placed: 0, noRoom: ['C10'] });
    expect(p.engine.get(refOf('C10').uid, 'visible')?.value).toBe(false);
    await expect(async () => runTool(p, 'arrange_labels', { size: 0.1 })).rejects.toThrow('0.3 to 5');
  });

  it('a reference nearer to another part of its kind is reported', async () => {
    await runTool(p, 'arrange_labels', {});
    const other = bodyBox(p.doc, p.engine, el('C16'), p.copper);
    const box = { minX: other.minX, minY: other.minY - 1, maxX: other.maxX, maxY: other.minY - 0.1 };
    expect(ownership(box, bodyBox(p.doc, p.engine, el('C7'), p.copper), 'C7', [{ ref: 'C16', box: other }]).margin).toBeLessThan(0);
    const shown = [...p.doc.nodes.values()].filter((n) => n.type === 'element' && /^C\d/.test(n.name) && labelBox(p.doc, p.engine, refOf(n.name))).map((n) => n.name);
    const layer = (ref: string) => p.engine.get(refOf(ref).uid, 'layer')!.value;
    const a = shown[0]!, b = shown.filter((x) => layer(x) === layer(a)).at(-1)!;
    const t = refOf(a), s = refOf(b);
    const at = (u: string, k: string) => p.engine.get(u, k)!.value;
    // The first one's label goes where the other one's stands.
    const to = labelBox(p.doc, p.engine, s)!, from = labelBox(p.doc, p.engine, t)!;
    const rot = ((Number(p.engine.get(el(a).uid, 'rotation')?.value ?? 0) || 0) * Math.PI) / 180;
    const d = { x: to.minX - from.minX, y: to.minY - from.minY }, q = at(t.uid, 'position') as { x: number; y: number };
    const local = { x: q.x + d.x * Math.cos(rot) - d.y * Math.sin(rot), y: q.y + d.x * Math.sin(rot) + d.y * Math.cos(rot) };
    p.history.apply('wrong', [{ op: 'setRule', uid: t.uid, name: 'position', decl: { name: 'position', value: local } }]);
    p.engine.recompute();
    expect(found(/^labelUnclear/).map((v) => v.message)).toContainEqual(expect.stringMatching(new RegExp(`"${a}" stands nearer to C\\d+ than to ${a} itself`)));
  });
});
