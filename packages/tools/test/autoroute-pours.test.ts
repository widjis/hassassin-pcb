import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, expect, it } from 'vitest';
import { collectCopper, computeRatsnest } from '@hassassin/core';
import { ensureGeometry, newProject, runTool } from '../src/index.ts';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));

it('the pieces of one pour are islands of their own: what the router calls connected is connected (docs/10, E5)', async () => {
  const p = newProject('pieces');
  const net = async (name: string, ...pins: string[]) => {
    for (const pin of pins) await runTool(p, 'add_label', { pin, name, global: true });
  };
  for (let i = 0; i < 2; i++) await runTool(p, 'add_part', { kind: 'resistor', value: '1k', x: i * 20, y: 0 });
  await net('GND', 'R1.1', 'R2.1');
  await net('A', 'R1.2');
  await net('B', 'R2.2');
  await runTool(p, 'update_pcb', {});
  await runTool(p, 'set_board_outline', { x: 100, y: 100, width: 30, height: 20 });
  await runTool(p, 'move_part', { ref: 'R1', x: 107, y: 110 });
  await runTool(p, 'move_part', { ref: 'R2', x: 123, y: 110 });
  // A wall on the top layer cuts the top pour in two; the bottom pour is whole.
  const a = [...p.doc.nodes.values()].find((n) => n.type === 'net' && n.name === 'A')!;
  p.history.apply('Wall', [{ op: 'add', parent: a.uid, index: a.children.length, tree: { nodes: [{ uid: 'trwall', type: 'trace', name: '', props: {}, rules: [{ name: 'start', value: { x: 115, y: 100.4 } }, { name: 'end', value: { x: 115, y: 119.6 } }, { name: 'layer', value: 'F.Cu' }], parent: a.uid, children: [] }] } }]);
  await runTool(p, 'set_rule', { target: 'net#GND', rule: 'pourLayers', value: 'F.Cu B.Cu' });
  await runTool(p, 'refill_pours', {});
  const top = collectCopper(p.doc, p.engine, p.copper).filter((c) => c.kind === 'fill' && c.net === 'GND' && c.layer === 'F.Cu');
  expect(top.length).toBe(2);
  const open = () => computeRatsnest(p.doc, p.engine, p.copper).lines.filter((l) => l.net === 'GND').length;
  expect(open()).toBeGreaterThan(0);
  const r = (await runTool(p, 'autoroute', { nets: ['GND'] })) as { failed: unknown[]; vias: number };
  await runTool(p, 'refill_pours', {});
  expect(r.failed).toHaveLength(0);
  expect(r.vias).toBeGreaterThan(0);
  expect(open()).toBe(0);
});
