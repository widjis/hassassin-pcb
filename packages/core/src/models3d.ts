/**
 * 3D models of parts (docs/09-kicad-basics.md, K13): which file shows a part and where it stands. The 3D view
 * and the STEP file both take it from here. Axes: x to the right, y up on the board, z away from the top side;
 * z = 0 is the top of the board. The files stay where they are: KiCad's in its installation, the user's own in
 * the project (`meta['model:<name>']`).
 */
import { componentExtent } from './autoplace.ts';
import { kicadFootprintFor } from './footprints.ts';
import type { Doc, DocNode, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';

export type Vec3 = [number, number, number];
export interface ModelRef {
  /** As KiCad writes it (`${KICAD9_3DMODEL_DIR}/Lib.3dshapes/Name.step`), or `project:<name>`. */
  file: string;
  /** Millimetres, degrees (KiCad's directions) and factors along x, y and z of the footprint. */
  offset?: Vec3;
  rotate?: Vec3;
  scale?: Vec3;
}

export const MODEL_PREFIX = 'model:';
export const projectModels = (doc: Doc): string[] => Object.keys(doc.meta).filter((k) => k.startsWith(MODEL_PREFIX)).map((k) => k.slice(MODEL_PREFIX.length));

/** KiCad's folder of 3D models, as its files name it. */
export const KICAD_MODELS = '${KICAD9_3DMODEL_DIR}/';
/** Path under KiCad's folder of 3D models; null for a file that is not from there. */
export function kicadModelPath(file: string): string | null {
  const m = /^(?:\$\{(?:KICAD\d*_3DMODEL_DIR|KISYS3DMOD)\}|\$\((?:KICAD\d*_3DMODEL_DIR|KISYS3DMOD)\))[\\/](.+)$/.exec(file);
  const path = m?.[1]!.replace(/\\/g, '/');
  // KiCad's own library has STEP files only since version 9; older boards name the VRML file next to it.
  return path && !path.split('/').includes('..') ? path.replace(/\.(wrl|stp)$/i, '.step') : null;
}

/** The models of a part: its own, else the one KiCad has for its footprint, by name. */
export function modelsOf(el: DocNode): { models: ModelRef[]; guessed: boolean } {
  const own = el.data?.models as ModelRef[] | undefined;
  if (Array.isArray(own)) return { models: own, guessed: false };
  const fp = String(el.props.Footprint ?? '');
  const name = fp.includes(':') ? fp : kicadFootprintFor(fp, /^[A-Za-z]+/.exec(el.name)?.[0] ?? '');
  const m = /^([^:/\\]+):([^:/\\]+)$/.exec(name ?? '');
  return { models: m ? [{ file: `${KICAD_MODELS}${m[1]}.3dshapes/${m[2]}.step` }] : [], guessed: true };
}

/** Rows of a rotation and a shift: x' = m[0]x + m[1]y + m[2]z + m[3], and so on. */
export type Placement = number[];
const mul = (a: Placement, b: Placement): Placement => {
  const out: Placement = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out.push(a[r * 4]! * b[c]! + a[r * 4 + 1]! * b[4 + c]! + a[r * 4 + 2]! * b[8 + c]! + (c === 3 ? a[r * 4 + 3]! : 0));
  return out;
};
const turn = (axis: 0 | 1 | 2, deg: number): Placement => {
  const quarter = ((deg % 360) + 360) % 360;
  // Whole quarters exactly, so that a part turned by 90° has no dust in its numbers.
  const [c, s] = quarter % 90 === 0 ? ([[1, 0], [0, 1], [-1, 0], [0, -1]] as const)[quarter / 90]! : [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  if (axis === 0) return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0];
  if (axis === 1) return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0];
  return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0];
};
const shift = (v: Vec3): Placement => [1, 0, 0, v[0], 0, 1, 0, v[1], 0, 0, 1, v[2]];

/** Where a part stands: its footprint's frame on the board. */
export function partPlacement(engine: StyleEngine, el: DocNode, thickness: number): Placement | null {
  const at = engine.get(el.uid, 'position')?.value as Vec2 | undefined;
  if (!at || typeof at !== 'object') return null;
  const rot = Number(engine.get(el.uid, 'rotation')?.value ?? 0) || 0;
  const bottom = engine.get(el.uid, 'side')?.value === 'bottom';
  const m = mul(shift([at.x, -at.y, bottom ? -thickness : 0]), turn(2, rot));
  return bottom ? mul(m, turn(0, 180)) : m;
}

/** Where a model stands on the board, without its scale. */
export function modelPlacement(part: Placement, ref: ModelRef): Placement {
  const [x, y, z] = ref.rotate ?? [0, 0, 0];
  return [shift(ref.offset ?? [0, 0, 0]), turn(2, -z), turn(1, -y), turn(0, -x)].reduce(mul, part);
}

/** Rough height of a body from the footprint's name (mm); 0 for a bare hole. */
export function bodyHeight(footprint: string): number {
  const s = footprint.toLowerCase();
  if (/header|pinheader|pin_header/.test(s)) return 8.5;
  if (/terminal|screw/.test(s)) return 10;
  if (/usb|jack|barrel/.test(s)) return 3.5;
  if (/dip|to-220|to220/.test(s)) return 3.5;
  if (/hole|mounting/.test(s)) return 0;
  if (/0201|0402/.test(s)) return 0.35;
  if (/0603/.test(s)) return 0.5;
  if (/0805|1206|1210|chip/.test(s)) return 0.7;
  if (/qfn|dfn|son/.test(s)) return 0.9;
  if (/sot|sod|tssop|msop/.test(s)) return 1.1;
  if (/soic|so-|sop/.test(s)) return 1.6;
  if (/sma|smb|smc|to-252|dpak|sot-223/.test(s)) return 2.3;
  if (/inductor|l_|cd54|ihlp/.test(s)) return 3;
  return 1.5;
}

/** A box that stands in for a part without a model, sized from its courtyard. */
export function simpleBody(doc: Doc, engine: StyleEngine, el: DocNode, copper: string[], thickness: number): { min: Vec3; max: Vec3 } | null {
  const height = bodyHeight(String(el.props.Footprint ?? ''));
  const pos = engine.get(el.uid, 'position')?.value as Vec2 | undefined;
  if (!height || !pos) return null;
  const e = componentExtent(doc, engine, el, copper);
  const [w, d] = [(e.maxX - e.minX) * 0.85, (e.maxY - e.minY) * 0.85];
  if (!(w > 0 && d > 0)) return null;
  const [cx, cy] = [pos.x + (e.minX + e.maxX) / 2, -(pos.y + (e.minY + e.maxY) / 2)];
  const z = engine.get(el.uid, 'side')?.value === 'bottom' ? -thickness - height : 0;
  return { min: [cx - w / 2, cy - d / 2, z], max: [cx + w / 2, cy + d / 2, z + height] };
}
