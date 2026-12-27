/**
 * Fabrication package: Gerbers, drill files, BOM and pick-and-place, bundled as a ZIP.
 */
import { viaOpenOn, buildBom, nonThroughVias, partEntries, partialViaText, unverifiedParts } from '@hassassin/core';
import { collectCopper, collectHoles, drawingsOnCopper, type Doc, type StyleEngine, type Vec2 } from '@hassassin/core';
import { excellon } from './excellon.ts';
import { copperGerber, graphicsGerber, padLayerGerber, type GerberLayerSpec } from './gerber.ts';
import { zip } from './zip.ts';

export { crc32, zip } from './zip.ts';
export { copperGerber, graphicsGerber, padLayerGerber } from './gerber.ts';
export { collectHoles } from '@hassassin/core';
export { excellon } from './excellon.ts';
export { meshStep, type StepMesh } from './stepMesh.ts';
export { LEAD_KINDS, MODEL_COLOURS, partModelStep, type LeadKind, type ModelSolid, type PartModelResult, type PartModelSpec } from './partModel.ts';
export { boardStep, type StepBoardOptions, type StepBoardResult } from './stepBoard.ts';

export interface FabFile {
  name: string;
  data: string;
  kind: 'gerber' | 'drill' | 'bom' | 'placement' | 'readme';
}

export interface FabResult {
  files: FabFile[];
  notes: string[];
}

const csv = (rows: (string | number)[][]) =>
  rows.map((r) => r.map((c) => (typeof c === 'number' ? String(c) : /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n') + '\n';

const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '_');
const layerFile = (l: string) => l.replace(/[^A-Za-z0-9]+/g, '_');

/** The BOM of one board: the same lines as the Parts panel and the `bom` tool. */
export function bomCsv(doc: Doc): string {
  return csv([['Designators', 'Qty', 'Value', 'Footprint', 'MPN', 'Manufacturer'], ...buildBom(doc).lines.map((l) => [l.refs.join(' '), l.qty, l.value, l.footprint, l.mpn, l.manufacturer])]);
}

export function placementCsv(doc: Doc, engine: StyleEngine): string {
  const rows: (string | number)[][] = [['Designator', 'Value', 'Footprint', 'X (mm)', 'Y (mm)', 'Rotation', 'Side']];
  for (const { ref, marks, element: n } of partEntries(doc).sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }))) {
    if (!n || marks.dnp || marks.excludePos) continue;
    const p = engine.get(n.uid, 'position')?.value as Vec2 | undefined;
    if (!p) continue;
    const rot = Number(engine.get(n.uid, 'rotation')?.value ?? 0);
    const side = String(engine.get(n.uid, 'side')?.value ?? 'top');
    rows.push([n.name, String(n.props.Value ?? ''), String(n.props.Footprint ?? ''), Number(p.x.toFixed(4)), Number((-p.y).toFixed(4)), Number(rot.toFixed(2)), side]);
  }
  return csv(rows);
}

/** What the BOM and the placement file leave out, or list without a place on the board (K1). */
function leftOutNotes(doc: Doc): string[] {
  const parts = partEntries(doc);
  const refs = (f: (p: (typeof parts)[number]) => boolean) => parts.filter(f).map((p) => p.ref).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join(', ');
  return (
    [
      ['Not populated (DNP), left out of the BOM and the placement file on purpose', refs((p) => p.marks.dnp)],
      ['Left out of the BOM on purpose', refs((p) => !p.marks.dnp && p.marks.excludeBom)],
      ['Left out of the placement file on purpose', refs((p) => !p.marks.dnp && p.marks.excludePos)],
      ['In the BOM but not on the board (run Update PCB)', refs((p) => !p.element && !p.marks.dnp && !p.marks.excludeBom)],
    ] as const
  ).flatMap(([text, list]) => (list ? [`${text}: ${list}`] : []));
}

/** The board cannot be made as drawn from the files written here; the message says why. */
export class FabRefused extends Error {}

export function buildFab(doc: Doc, engine: StyleEngine, layerNames: string[], title: string): FabResult {
  const copper = layerNames.filter((l) => l.endsWith('.Cu'));
  // One drill file goes through the whole board: a blind via in it would be drilled through every layer (K2).
  const partial = nonThroughVias(doc, engine, copper);
  if (partial.length) throw new FabRefused(`No fabrication files were made: ${partialViaText(partial)}. Change them to through vias first.`);
  const shapes = collectCopper(doc, engine, copper);
  const input = { doc, engine, shapes, title };
  const base = safe(title || 'board');
  const files: FabFile[] = [];
  const notes: string[] = [];
  const has = (l: string) => layerNames.includes(l);
  // Parts whose symbol and footprint nobody verified against the datasheet (A10) are listed first.
  const unverified = unverifiedParts(doc);
  if (unverified.length) notes.push(`${unverified.length} part(s) not verified: ${unverified.map((u) => `${u.ref} (${u.mpn}, ${u.status})`).join(', ')}`);

  notes.push(...leftOutNotes(doc));

  copper.forEach((l, i) => {
    const pos = i === 0 ? 'Top' : i === copper.length - 1 ? 'Bot' : 'Inr';
    const spec: GerberLayerSpec = { layer: l, fileFunction: `Copper,L${i + 1},${pos}` };
    files.push({ name: `${base}-${layerFile(l)}.gbr`, data: copperGerber(input, spec), kind: 'gerber' });
  });
  for (const [l, fn] of [
    ['F.Mask', 'Soldermask,Top'],
    ['B.Mask', 'Soldermask,Bot'],
    ['F.Paste', 'Paste,Top'],
    ['B.Paste', 'Paste,Bot'],
  ] as const) {
    if (has(l)) files.push({ name: `${base}-${layerFile(l)}.gbr`, data: padLayerGerber(input, { layer: l, fileFunction: fn, polarity: l.endsWith('Mask') ? 'Negative' : 'Positive' }, copper), kind: 'gerber' });
  }
  for (const [l, fn] of [
    ['F.SilkS', 'Legend,Top'],
    ['B.SilkS', 'Legend,Bot'],
    ['Edge.Cuts', 'Profile,NP'],
  ] as const) {
    if (has(l)) files.push({ name: `${base}-${layerFile(l)}.gbr`, data: graphicsGerber(input, { layer: l, fileFunction: fn }, l === 'Edge.Cuts' ? 0.1 : 0.15), kind: 'gerber' });
  }

  const holes = collectHoles(shapes);
  files.push({ name: `${base}-PTH.drl`, data: excellon(holes.plated, true, title), kind: 'drill' });
  if (holes.unplated.length) files.push({ name: `${base}-NPTH.drl`, data: excellon(holes.unplated, false, title), kind: 'drill' });
  files.push({ name: `${base}-BOM.csv`, data: bomCsv(doc), kind: 'bom' });
  files.push({ name: `${base}-placement.csv`, data: placementCsv(doc, engine), kind: 'placement' });

  const onCopper = drawingsOnCopper(doc, engine, copper);
  if (onCopper.length) notes.unshift(`Not in the Gerbers: drawings and texts on copper layers (${onCopper.map((x) => `${x.layer}: ${x.count}`).join(', ')}). Only pads, tracks, vias and pours are written as copper.`);
  const vias = [...doc.nodes.values()].filter((n) => n.type === 'via');
  const [top, bottom] = ['F.Mask', 'B.Mask'].map((l) => vias.filter((v) => viaOpenOn(engine, v.uid, l)).length);
  notes.push(top || bottom ? `Vias open in the solder mask: ${top} on top, ${bottom} on the bottom, of ${vias.length}. The others are tented (covered).` : 'Vias are tented (covered by solder mask).');
  files.push({
    name: 'README.txt',
    kind: 'readme',
    data: [
      `${title} — fabrication files from Hassassin PCB`,
      `Generated ${new Date().toISOString()}`,
      'Units: millimetres. Gerber RS-274X with X2 attributes, format 4.6. Drill: Excellon, metric.',
      `Copper layers: ${copper.length}. Plated holes: ${holes.plated.length}. Non-plated holes: ${holes.unplated.length}.`,
      ...notes.map((n) => `Note: ${n}`),
      '',
    ].join('\n'),
  });
  return { files, notes };
}

export function fabZip(r: FabResult): Uint8Array {
  return zip(r.files.map((f) => ({ name: f.name, data: f.data })));
}
