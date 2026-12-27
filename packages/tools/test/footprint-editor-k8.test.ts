/**
 * K8 (docs/09-kicad-basics.md): the footprint editor's engine. A USB-C receptacle is drawn by hand from the
 * recommended layout in its drawing (GCT USB4105, revision B4), with pads of two widths, plated slots of two
 * lengths and two locating holes; placed, exported and compared in KiCad. Then saving: the chosen copies
 * follow, nets and board settings stay, verified parts are proposed again.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  addFootprintItems, changeGraphics, changePads, describePinPad, emptyFootprint, footprintCentre, footprintFromElement, footprintHandles, footprintIssues, footprintItemBox, footprintItems, footprintItemsAt, footprintItemsIn, fpKey, generateFootprint, kicadPcb,
  moveFootprintHandle, moveFootprintItems, nextPadNumber, padHole, pinPadCheck, placedCopies, placePartOps, removeFootprintItems, renumberPads, repeatFootprintItems, rotateFootprintItems, sameFootprint, saveFootprintOps, setFootprintOrigin, stepPadNumber, symbolPart, verificationOps,
  type FootprintSpec, type FpItem, type FpPad, type Op, type PinRow, type Vec2,
} from '@hassassin/core';
import { buildFab } from '@hassassin/fab';
import { parseKicadFootprint } from '@hassassin/kicad-import';
import { newProject, openProject, runTool, type Project } from '@hassassin/tools';

const NAME = 'usb4105';
const smd = (number: string, x: number, y: number, w: number, h: number): FpPad => ({ number, at: { x, y }, size: { x: w, y: h }, shape: 'rect', type: 'smd', layers: ['F.Cu', 'F.Paste', 'F.Mask'] });
const pads = (fp: FootprintSpec, n: string) => fp.pads.filter((p) => p.number === n);

/** As a person draws it: from the front shell slots, the drawing's own reference line; origin moved at the end. */
function usb4105(): FootprintSpec {
  let fp = emptyFootprint(NAME);
  const add = (p: FpPad) => {
    const r = addFootprintItems(fp, { pads: [p] });
    fp = r.fp;
    return r.ids;
  };
  // 12 lands, 1.15 long, ending 4.18 behind the front slots: eight 0.30 wide at 0.50, four 0.60 wide.
  const y = -4.18 - 1.15 / 2;
  const small = add(smd('1', -1.75, y, 0.3, 1.15));
  const row = repeatFootprintItems(fp, small, { count: 7, step: { x: 0.5, y: 0 }, numberStep: 1 });
  fp = row.fp;
  ['B8', 'A5', 'B7', 'A6', 'A7', 'B6', 'A8', 'B5'].forEach((number, i) => (fp = changePads(fp, [[...small, ...row.ids][i]!], { number })));
  // Each wide land carries two contacts: one pad for each, at the same place.
  for (const [a, b, x] of [['A1', 'B12', -3.2], ['A4', 'B9', -2.4], ['B4', 'A9', 2.4], ['B1', 'A12', 3.2]] as const) (add(smd(a, x, y, 0.6, 1.15)), add(smd(b, x, y, 0.6, 1.15)));
  // Shell: 1.00 × 2.10 with a 0.60 × 1.70 slot at the back, 1.00 × 1.80 with 0.60 × 1.40 in front.
  for (const x of [-4.32, 4.32]) {
    const back = add(smd('SH', x, -4.18, 1, 2.1));
    fp = changePads(fp, back, { type: 'through', shape: 'oval', drill: { x: 0.6, y: 1.7 } });
    const front = add(smd('SH', x, 0, 1, 1.8));
    fp = changePads(fp, front, { type: 'through', shape: 'oval', drill: { x: 0.6, y: 1.4 } });
  }
  for (const x of [-2.89, 2.89]) {
    const hole = add(smd('', x, -3.68, 0.65, 0.65));
    fp = changePads(fp, hole, { type: 'npth', shape: 'circle', drill: 0.65 });
  }
  fp = addFootprintItems(fp, {
    graphics: [
      { kind: 'rect', layer: 'F.Fab', w: 0.1, a: { x: -4.47, y: -4.75 }, b: { x: 4.47, y: 2.6 } },
      { kind: 'rect', layer: 'F.CrtYd', w: 0.05, a: { x: -5.07, y: -5.6 }, b: { x: 5.07, y: 2.85 } },
      { kind: 'line', layer: 'F.SilkS', w: 0.12, a: { x: -4.57, y: -2.7 }, b: { x: -4.57, y: -1.3 } },
      { kind: 'line', layer: 'F.SilkS', w: 0.12, a: { x: 4.57, y: -2.7 }, b: { x: 4.57, y: -1.3 } },
    ],
  }).fp;
  const ref = fp.graphics.findIndex((g) => g.kind === 'text' && g.text === '%R');
  fp = changeGraphics(fp, [`g${ref}`], { x: 0, y: -6.5 });
  return fp;
}

const ROWS: PinRow[] = [
  ...['A1', 'A12', 'B1', 'B12'].map((n) => ({ number: n, name: 'GND', type: 'power_in' as const })),
  ...['A4', 'A9', 'B4', 'B9'].map((n) => ({ number: n, name: 'VBUS', type: 'passive' as const })),
  ...([['A5', 'CC1'], ['B5', 'CC2'], ['A6', 'D+'], ['B6', 'D+'], ['A7', 'D-'], ['B7', 'D-'], ['A8', 'SBU1'], ['B8', 'SBU2'], ['SH', 'SHIELD']] as const).map(([number, name]) => ({ number, name, type: 'passive' as const })),
];

const save = (p: Project, fp: FootprintSpec, o: { copies?: string[]; ref?: string; before?: FootprintSpec } = {}) => {
  const r = saveFootprintOps(p.doc, p.engine, fp, { copper: p.copper, ...o });
  p.history.apply('Footprint', r.ops);
  return r;
};
const el = (p: Project, ref: string) => [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref)!;
const kids = (p: Project, ref: string, type = 'pad') => el(p, ref).children.map((c) => p.doc.nodes.get(c)!).filter((n) => n.type === type);
const rule = (n: { rules: { name: string; value: unknown }[] }, name: string) => n.rules.find((r) => r.name === name)?.value;

async function connector(): Promise<Project> {
  const p = newProject('usb');
  const sheet = [...p.doc.nodes.values()].find((n) => n.type === 'sheet')!;
  const part = symbolPart({ name: 'USB4105-GF-A', prefix: 'J', footprint: NAME, rows: ROWS, properties: { MPN: 'USB4105-GF-A' } });
  p.history.apply('Place', placePartOps(p.doc, sheet.uid, part, { x: 50.8, y: 50.8 }).ops);
  // Placed before its footprint is known: a stand-in, which takes the drawing on saving.
  await runTool(p, 'update_pcb', {});
  expect(el(p, 'J1').props.placeholder).toBe(true);
  save(p, usb4105(), { ref: 'J1', copies: [el(p, 'J1').uid] });
  expect([el(p, 'J1').props.placeholder, el(p, 'J1').props.Footprint]).toEqual([undefined, NAME]);
  await runTool(p, 'set_board_outline', { x: 0, y: 0, width: 40, height: 30 });
  await runTool(p, 'move_part', { ref: 'J1', x: 20, y: 15 });
  return p;
}

describe('K8: drawing a footprint', () => {
  it('a connector from its drawing: sizes and positions of every land, slot and hole', () => {
    const fp = usb4105();
    expect(fp.pads).toHaveLength(22);
    const xs = ['A1', 'A4', 'B8', 'A5', 'B7', 'A6', 'A7', 'B6', 'A8', 'B5', 'B4', 'B1'].map((n) => pads(fp, n)[0]!.at.x);
    expect(xs).toEqual([-3.2, -2.4, -1.75, -1.25, -0.75, -0.25, 0.25, 0.75, 1.25, 1.75, 2.4, 3.2]);
    // The drawing's overall dimensions: 6.40, 4.80, 3.50, 8.64 and 5.78.
    const span = (a: FpPad, b: FpPad) => +(b.at.x - a.at.x).toFixed(3);
    expect([span(pads(fp, 'A1')[0]!, pads(fp, 'A12')[0]!), span(pads(fp, 'A4')[0]!, pads(fp, 'A9')[0]!), span(pads(fp, 'B8')[0]!, pads(fp, 'B5')[0]!)]).toEqual([6.4, 4.8, 3.5]);
    expect(pads(fp, 'SH').map((p) => [p.at.x, p.at.y, p.size.x, p.size.y, padHole(p)])).toEqual([
      [-4.32, -4.18, 1, 2.1, { x: 0.6, y: 1.7 }], [-4.32, 0, 1, 1.8, { x: 0.6, y: 1.4 }], [4.32, -4.18, 1, 2.1, { x: 0.6, y: 1.7 }], [4.32, 0, 1, 1.8, { x: 0.6, y: 1.4 }],
    ]);
    // Only the lands with two contacts are worth a look; nothing is wrong or missing.
    const issues = footprintIssues(fp);
    expect(issues.map((i) => i.message)).toEqual([['A1', 'B12'], ['A4', 'B9'], ['B4', 'A9'], ['B1', 'A12']].map(([a, b]) => `Pad ${a} and pad ${b} overlap: right only when both are on the same net`));
    // Moving the origin moves everything alike.
    const c = footprintCentre(fp);
    const moved = setFootprintOrigin(fp, c);
    expect(footprintCentre(moved)).toEqual({ x: 0, y: 0 });
    expect(sameFootprint(setFootprintOrigin(moved, { x: -c.x, y: -c.y }), fp)).toBe(true);
  });

  it('finds what is wrong', () => {
    const say = (f: FootprintSpec) => footprintIssues(f).map((i) => `${i.severity[0]} ${i.message}`);
    expect(say(emptyFootprint('x'))).toEqual(['e There are no pads', 'w There is no courtyard, so parts can be placed over this one']);
    const base = usb4105();
    const at = (n: string) => `p${base.pads.findIndex((p) => p.number === n)}` as FpItem;
    expect(say(changePads(base, [at('SH')], { drill: { x: 1, y: 1.7 } }))[0]).toBe('e The hole of pad SH is as large as its copper');
    expect(say(changePads(base, [at('SH')], { drill: null }))[0]).toBe('e Pad SH needs a hole');
    expect(say(changePads(base, [at('A5')], { w: 0 }))[0]).toBe('e Pad A5 has no size');
    expect(say(changePads(base, [at('A5')], { number: '' })).join()).toContain('cannot be connected');
    expect(say(moveFootprintItems(base, [at('A5')], { x: 0, y: -3 })).join()).toContain('Pad A5 reaches out of the courtyard');
    expect(say(moveFootprintItems(base, [at('A1'), at('B12')], { x: 0.3, y: 0.8 })).join()).toMatch(/e Pad A1 and the hole at -2\.89, -3\.68 overlap/);
    const line = addFootprintItems(base, { graphics: [{ kind: 'line', layer: 'F.SilkS', w: 0.12, a: { x: -4, y: -4.7 }, b: { x: 4, y: -4.7 } }] });
    expect(say(line.fp).join()).toMatch(/Silkscreen runs over \d+ pads/);
    expect(say(removeFootprintItems(base, footprintItems(base).filter((id) => id[0] === 'g'))).join()).toMatch(/no courtyard.*reference \(%R\)/);
  });

  it('selecting, handles, turning, numbering', () => {
    const fp = usb4105();
    const id = (n: string) => `p${fp.pads.findIndex((p) => p.number === n)}` as FpItem;
    expect(footprintItemsAt(fp, { x: 0.25, y: -4.7 }, 0.05)[0]).toBe(id('A7'));
    // Between the lines of the body there is nothing to take; on its line there is.
    expect(footprintItemsAt(fp, { x: 0, y: -1.5 }, 0.05)).toEqual([]);
    expect(footprintItemsAt(fp, { x: 3, y: 2.6 }, 0.05)).toHaveLength(1);
    expect(footprintItemsIn(fp, { minX: -2, minY: -6, maxX: 2, maxY: -4 })).toHaveLength(8);
    // A quarter turn counter-clockwise takes the back row to the left.
    const turned = rotateFootprintItems(fp, footprintItems(fp), 90, { x: 0, y: 0 });
    const a1 = turned.pads[Number(id('A1').slice(1))]!;
    expect([a1.at, a1.rot]).toEqual([{ x: -4.755, y: 3.2 }, 90]);
    expect(sameFootprint(rotateFootprintItems(turned, footprintItems(fp), 270, { x: 0, y: 0 }), { ...fp, graphics: rotateFootprintItems(turned, footprintItems(fp), 270, { x: 0, y: 0 }).graphics })).toBe(true);
    expect(footprintItemBox(turned, id('A1'))).toMatchObject({ minX: expect.closeTo(-5.33, 3), maxY: expect.closeTo(3.5, 3) });
    // Dragging a pad's corner keeps its centre, also when it is turned.
    const wide = moveFootprintHandle(fp, id('A5'), 1, { x: -1.05, y: -5.4 }).pads[Number(id('A5').slice(1))]!;
    expect([wide.at.x, wide.size]).toEqual([-1.25, { x: 0.4, y: 1.29 }]);
    expect(footprintHandles(turned, id('A5'))).toHaveLength(4);
    expect(['7', 'B8', 'GND', 'A09'].map((n) => stepPadNumber(n, 1))).toEqual(['8', 'B9', 'GND', 'A10']);
    const three = ['1', '2', '5'].reduce((f, n) => addFootprintItems(f, { pads: [smd(n, 0, 0, 1, 1)] }).fp, emptyFootprint('n'));
    expect(nextPadNumber(three)).toBe('6');
    expect(renumberPads(three, ['p2', 'p0', 'p1'], 'B1').pads.map((p) => p.number)).toEqual(['B2', 'B3', 'B1']);
  });
});

describe('K8: placing, exporting, saving', () => {
  it('the pin ↔ pad check runs against the new footprint, also before it is placed', async () => {
    const p = await connector();
    expect(pinPadCheck(p.doc, { ref: 'J1' })).toEqual([]);
    const fp = p.doc.meta[fpKey(NAME)] as FootprintSpec;
    const wrong = changePads(fp, [`p${fp.pads.findIndex((q) => q.number === 'A5')}`], { number: 'A55' });
    expect(pinPadCheck(p.doc, { ref: 'J1', use: wrong })).toHaveLength(1);
    save(p, wrong, { copies: [el(p, 'J1').uid] });
    expect(pinPadCheck(p.doc, { ref: 'J1' }).flatMap(describePinPad).join()).toMatch(/pin A5 has no pad.*pad A55 has no symbol pin/s);
  });

  it('slots reach the drill files', async () => {
    const p = await connector();
    const fab = buildFab(p.doc, p.engine, p.layers.map((l) => l.name), 'usb');
    const text = fab.files.map((f) => (typeof f.data === 'string' ? f.data : '')).join('\n');
    expect(text.match(/G85/g)).toHaveLength(4);
    // The back left slot: 0.6 wide, its ends 1.1 apart around (20 − 4.32, 15 − 4.18).
    expect(text).toMatch(/X15\.680Y-(10\.270|11\.370)G85X15\.680Y-(11\.370|10\.270)/);
  });

  it('chosen copies follow, on either side; the others, nets, rules and moved texts stay', async () => {
    const p = newProject('two');
    const land = (w: number) => generateFootprint({ name: 'land', family: 'pads', pads: [{ number: '1', x: -1, y: 0, w, h: 1 }, { number: '2', x: 1, y: 0.5, w: 1, h: 1 }] });
    p.history.apply('fp', [{ op: 'setMeta', key: fpKey('land'), value: land(1) }]);
    for (let i = 0; i < 3; i++) await runTool(p, 'add_part', { kind: 'resistor', x: i * 25.4, y: 0, footprint: 'land', properties: { MPN: 'X1' } });
    for (const r of ['R1', 'R2', 'R3']) await runTool(p, 'assign_footprint', { ref: r, footprint: 'land', update: false });
    await runTool(p, 'update_pcb', {});
    for (const [i, r] of ['R1', 'R2', 'R3'].entries()) await runTool(p, 'move_part', { ref: r, x: 10 + i * 10, y: 10, rotation: 90 });
    await runTool(p, 'flip_part', { refs: ['R2'] });
    const refText = (r: string) => kids(p, r, 'text').find((n) => rule(n, 'text') === r)!;
    p.history.apply('board', [
      { op: 'setProp', uid: kids(p, 'R1')[0]!.uid, key: 'net', value: 'N1' },
      { op: 'setRule', uid: kids(p, 'R1')[0]!.uid, name: 'thermalGap', decl: { name: 'thermalGap', value: 0.7 } },
      { op: 'setRule', uid: refText('R1').uid, name: 'position', decl: { name: 'position', value: { x: 5, y: 5 } } },
    ] as Op[]);
    expect(placedCopies(p.doc, 'land').map((c) => `${c.ref} ${c.side}`)).toEqual(['R1 top', 'R2 bottom', 'R3 top']);
    const uids = kids(p, 'R1').map((n) => n.uid);
    const before = p.doc.meta[fpKey('land')] as FootprintSpec;
    const after = addFootprintItems(changePads(before, ['p0'], { w: 1.4 }), { pads: [smd('3', 3, 0, 1, 1)] }).fp;
    save(p, after, { before, copies: [el(p, 'R1').uid, el(p, 'R2').uid] });

    const sizes = (r: string) => kids(p, r).map((n) => [n.props.number, (rule(n, 'position') as Vec2).x, (rule(n, 'size') as Vec2).x]);
    expect(sizes('R1')).toEqual([['1', -1, 1.4], ['2', 1, 1], ['3', 3, 1]]);
    // On the bottom the footprint is mirrored top to bottom, as in KiCad's files: x stays.
    expect(sizes('R2')).toEqual([['1', -1, 1.4], ['2', 1, 1], ['3', 3, 1]]);
    expect(kids(p, 'R2').map((n) => rule(n, 'layers'))).toEqual(Array(3).fill(['B.Cu', 'B.Paste', 'B.Mask']));
    expect(sizes('R3')).toEqual([['1', -1, 1], ['2', 1, 1]]);
    const pad1 = kids(p, 'R1')[0]!;
    expect([pad1.uid, pad1.props.net, rule(pad1, 'thermalGap')]).toEqual([uids[0], 'N1', 0.7]);
    expect(rule(refText('R1'), 'position')).toEqual({ x: 5, y: 5 });
    expect([rule(el(p, 'R1'), 'rotation'), rule(el(p, 'R2'), 'side')]).toEqual([90, 'bottom']);
    // Read back from the board, from either side, it is the same footprint.
    for (const r of ['R2', 'R3']) {
      const back = footprintFromElement(p.doc, p.engine, el(p, r).uid, p.copper)!;
      expect(back.pads.map((q) => [q.number, q.at, q.size, q.layers])).toEqual((r === 'R2' ? after : before).pads.map((q) => [q.number, q.at, q.size, q.layers]));
      expect(back.graphics.filter((g) => g.kind === 'text' && g.text === '%R')).toHaveLength(1);
    }
    // One undo step brings all of it back.
    p.history.undo();
    expect(sizes('R1')).toEqual([['1', -1, 1], ['2', 1, 1]]);
    expect(kids(p, 'R1').map((n) => n.uid)).toEqual(uids);
  });

  it('a new footprint from the schematic keeps a part on the bottom there', async () => {
    const p = newProject('b');
    await runTool(p, 'add_part', { kind: 'diode', x: 0, y: 0 });
    await runTool(p, 'update_pcb', {});
    await runTool(p, 'flip_part', { refs: ['D1'] });
    await runTool(p, 'assign_footprint', { ref: 'D1', footprint: 'sma' });
    expect(kids(p, 'D1').map((n) => [n.props.number, (rule(n, 'position') as Vec2).x, (rule(n, 'layers') as string[])[0]])).toEqual([['1', -2, 'B.Cu'], ['2', 2, 'B.Cu']]);
  });

  it('a verified part is proposed again when its footprint changes, and only then', async () => {
    const p = await connector();
    const verify = () => p.history.apply('ok', [...verificationOps(p.doc, 'USB4105-GF-A', 'verified by Ana on 2026-12-01'), { op: 'setMeta', key: 'partData:USB4105-GF-A', value: { mpn: 'USB4105-GF-A', state: 'verified', by: 'Ana' } }]);
    const status = () => [el(p, 'J1').props.Verification, (p.doc.meta['partData:USB4105-GF-A'] as { state: string }).state];
    verify();
    const fp = p.doc.meta[fpKey(NAME)] as FootprintSpec;
    expect(save(p, { ...fp, description: 'USB-C receptacle' }).proposed).toEqual([]);
    expect(status()).toEqual(['verified by Ana on 2026-12-01', 'verified']);
    expect(save(p, moveFootprintItems(fp, ['p0'], { x: 0.1, y: 0 })).proposed).toEqual(['USB4105-GF-A']);
    expect(status()).toEqual(['proposed', 'proposed']);
    // The same through the agent's tool, which can replace a footprint too.
    verify();
    const r = (await runTool(p, 'create_footprint', { name: NAME, family: 'pads', pads: [{ number: 'A1', x: 0, y: 0, w: 1, h: 1 }] })) as { backToProposed: string[] };
    expect(r.backToProposed).toEqual(['USB4105-GF-A']);
    expect(status()).toEqual(['proposed', 'proposed']);
  });

  it('saved under a new name, only the chosen copy changes over, in the schematic too', async () => {
    const p = await connector();
    const fp = { ...(p.doc.meta[fpKey(NAME)] as FootprintSpec), name: 'usb4105-long' };
    save(p, fp, { copies: [el(p, 'J1').uid] });
    const sym = [...p.doc.nodes.values()].find((n) => n.type === 'symbol' && n.props.ref === 'J1')!;
    expect([sym.props.Footprint, el(p, 'J1').props.Footprint]).toEqual(['usb4105-long', 'usb4105-long']);
    expect(p.doc.meta[fpKey(NAME)]).toBeTruthy();
    expect(kids(p, 'J1')).toHaveLength(22);
  });
});

const KICAD = '/Applications/KiCad/KiCad.app/Contents';
const CLI = [`${KICAD}/MacOS/kicad-cli`, '/usr/bin/kicad-cli', '/usr/local/bin/kicad-cli'].find((x) => existsSync(x));
describe.runIf(!!CLI)('K8 against KiCad (kicad-cli)', { timeout: 60_000 }, () => {
  it('the exported connector: KiCad reads the same pads and slots, and drills them', async () => {
    const p = await connector();
    // The lands with two contacts are one net each, as on every board with this connector.
    p.history.apply('nets', kids(p, 'J1').filter((n) => /^[AB](1|12|4|9)$/.test(String(n.props.number))).map((n) => ({ op: 'setProp', uid: n.uid, key: 'net', value: /[49]$/.test(String(n.props.number)) ? 'VBUS' : 'GND' })) as Op[]);
    const dir = mkdtempSync(join(tmpdir(), 'hk8-'));
    try {
      const r = kicadPcb(p.doc, p.engine, { project: 'usb', layers: p.layers.map((l) => l.name) });
      for (const f of r.files) writeFileSync(join(dir, f.name), f.text);
      execFileSync(CLI!, ['pcb', 'export', 'drill', '--excellon-units', 'mm', '--excellon-oval-format', 'route', '-o', `${dir}/`, join(dir, r.board)], { stdio: 'ignore' });
      execFileSync(CLI!, ['pcb', 'export', 'gerbers', '--layers', 'F.Cu', '--no-protel-ext', '-o', `${dir}/`, join(dir, r.board)], { stdio: 'ignore' });
      execFileSync(CLI!, ['pcb', 'drc', '--format', 'json', '--severity-error', '-o', join(dir, 'drc.json'), join(dir, r.board)], { stdio: 'ignore' });
      const drill = readFileSync(join(dir, 'usb.drl'), 'utf8');
      // Four routed slots, 0.6 wide, and the two 0.65 holes at (20 ± 2.89, 15 − 3.68).
      expect(drill.match(/G01/g)?.length).toBeGreaterThanOrEqual(4);
      expect(drill).toMatch(/C0\.600/);
      expect(drill).toMatch(/C0\.650/);
      expect(drill).toMatch(/X17\.11Y-11\.32/);
      expect(drill).toMatch(/X22\.89Y-11\.32/);
      const gerber = readFileSync(join(dir, 'usb-F_Cu.gbr'), 'utf8');
      const flashes = new Set([...gerber.matchAll(/X(-?\d+)Y(-?\d+)D03/g)].map((m) => `${+(Number(m[1]) / 1e6 - 20).toFixed(3)},${+(-Number(m[2]) / 1e6 - 15).toFixed(3)}`));
      for (const q of usb4105().pads.filter((x) => x.type === 'smd')) expect(flashes, `pad ${q.number}`).toContain(`${q.at.x},${q.at.y}`);
      const drc = JSON.parse(readFileSync(join(dir, 'drc.json'), 'utf8')) as { violations: { type: string; description: string }[] };
      // The maker's own layout leaves 0.175 and 0.21 mm between the wide lands and a locating hole; KiCad's default asks
      // for 0.25. Nothing else, and the figures show both programs have the same geometry.
      for (const v of drc.violations) expect(v).toMatchObject({ type: 'hole_clearance', description: expect.stringMatching(/actual 0\.(1751|2099) mm/) });
      // And back into the project, pad for pad.
      const again = openProject([{ name: 'usb.kicad_pcb', text: readFileSync(join(dir, r.board), 'utf8') }]);
      const key = (f: FootprintSpec) => f.pads.map((q) => JSON.stringify([q.number, q.at, q.size, q.shape, q.type, padHole(q)])).sort();
      expect(key(footprintFromElement(again.doc, again.engine, el(again, 'J1').uid, again.copper)!)).toEqual(key(usb4105()));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // Read while the test runs, never copied: the same receptacle in the KiCad libraries.
  const LIB = `${KICAD}/SharedSupport/footprints/Connector_USB.pretty/USB_C_Receptacle_GCT_USB4105-xx-A_16P_TopMnt_Horizontal.kicad_mod`;
  it.runIf(existsSync(LIB))('agrees with the KiCad library on numbers, slots and positions', () => {
    const lib = parseKicadFootprint(readFileSync(LIB, 'utf8'));
    const ours = usb4105();
    const d = { x: pads(lib, 'A6')[0]!.at.x - pads(ours, 'A6')[0]!.at.x, y: pads(lib, 'A6')[0]!.at.y - pads(ours, 'A6')[0]!.at.y };
    for (const q of ours.pads.filter((x) => x.type === 'smd')) {
      const m = pads(lib, q.number)[0]!;
      expect(m, q.number).toBeTruthy();
      expect(Math.hypot(m.at.x - d.x - q.at.x, m.at.y - d.y - q.at.y), q.number).toBeLessThan(0.06);
      expect([m.size.x, m.size.y], q.number).toEqual([q.size.x, q.size.y]);
    }
    for (const q of ours.pads.filter((x) => x.type !== 'smd')) {
      const m = lib.pads.filter((x) => x.drill !== undefined).sort((a, b) => Math.hypot(a.at.x - d.x - q.at.x, a.at.y - d.y - q.at.y) - Math.hypot(b.at.x - d.x - q.at.x, b.at.y - d.y - q.at.y))[0]!;
      expect(Math.hypot(m.at.x - d.x - q.at.x, m.at.y - d.y - q.at.y)).toBeLessThan(0.06);
      expect(padHole(m)).toEqual(padHole(q));
    }
  });
});
