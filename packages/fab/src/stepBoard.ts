/**
 * The board with its parts as a STEP file (AP214) for a mechanical CAD program (docs/09-kicad-basics.md, K13).
 * The board is a solid made here from its outline, cut-outs and part holes. A part's model is put in as it
 * came, once, and placed as often as it is used; a part without a model is a plain box, or left out.
 */
import {
  boardOutline,
  collectCopper,
  collectHoles,
  difference,
  fromIPath,
  groupRings,
  hasClipper,
  modelPlacement,
  modelsOf,
  offsetLine,
  partPlacement,
  pointInPolygon,
  segSegDist,
  simpleBody,
  stackupOf,
  toIAreas,
  toIPath,
  union,
  type Doc,
  type Placement,
  type StyleEngine,
  type Vec2,
  type Vec3,
} from '@hassassin/core';
import { parseStep, partOf, Ref, renumber, stepData, type StepFile, type StepValue } from './stepText.ts';

export interface StepBoardOptions {
  copper: string[];
  name: string;
  /** Text of a model file by the name the part gives it; null when it cannot be had. */
  models: Map<string, string | null>;
  /** Boxes for parts without a model (default true). */
  boxes?: boolean;
  /** Time in the header (ISO); now by default. */
  time?: string;
}
export interface StepBoardResult {
  text: string;
  /** Parts shown with their model, as a box, and not at all. */
  withModel: string[];
  asBox: string[];
  leftOut: string[];
  warnings: string[];
}

const r = (v: number) => {
  const s = (Math.abs(v) < 5e-10 ? 0 : v).toFixed(9).replace(/0+$/, '');
  return s === '-0.' ? '0.' : s;
};
/** Text as Part 21 wants it: quotes doubled, other alphabets as code points. */
const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/[^\x20-\x7e]+/g, (m) => `\\X2\\${[...Array(m.length).keys()].map((i) => m.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('')}\\X0\\`)}'`;
const show = (v: StepValue): string =>
  v === null ? '$' : v instanceof Ref ? `#${v.id}` : Array.isArray(v) ? `(${v.map(show).join(',')})` : typeof v === 'number' ? (Number.isInteger(v) ? `${v}.` : String(v).toUpperCase()) : typeof v === 'string' ? (/^\.[A-Z_0-9]+\.$/.test(v) ? v : `'${v.replace(/'/g, "''")}'`) : `${v.type}(${v.args.map(show).join(',')})`;

export class Out {
  lines: string[] = [];
  /** Where what is written now stands; null for the file's own axes. */
  frame: Placement | null = null;
  last = 0;
  add(text: string): string {
    this.lines.push(`#${++this.last}=${text};`);
    return `#${this.last}`;
  }
  pt(q: Vec3) {
    const m = this.frame;
    const p = m ? [0, 4, 8].map((i) => m[i]! * q[0] + m[i + 1]! * q[1] + m[i + 2]! * q[2] + m[i + 3]!) : q;
    return this.add(`CARTESIAN_POINT('',(${p.map(r).join(',')}))`);
  }
  dir(q: Vec3) {
    const m = this.frame;
    const p = m ? [0, 4, 8].map((i) => m[i]! * q[0] + m[i + 1]! * q[1] + m[i + 2]! * q[2]) : q;
    return this.add(`DIRECTION('',(${p.map(r).join(',')}))`);
  }
  axis(o: Vec3, z: Vec3, x: Vec3) {
    return this.add(`AXIS2_PLACEMENT_3D('',${this.pt(o)},${this.dir(z)},${this.dir(x)})`);
  }
  vertex(p: Vec3) {
    return this.add(`VERTEX_POINT('',${this.pt(p)})`);
  }
  line(va: string, vb: string, a: Vec3, b: Vec3) {
    const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d);
    const c = this.add(`LINE('',${this.pt(a)},${this.add(`VECTOR('',${this.dir([d[0] / l, d[1] / l, d[2] / l])},1.)`)})`);
    return this.add(`EDGE_CURVE('',${va},${vb},${c},.T.)`);
  }
  loop(edges: [string, boolean][]) {
    return this.add(`EDGE_LOOP('',(${edges.map(([e, f]) => this.add(`ORIENTED_EDGE('',*,*,${e},${f ? '.T.' : '.F.'})`)).join(',')}))`);
  }
  face(loops: string[], surface: string, same = true) {
    return this.add(`ADVANCED_FACE('',(${loops.map((l, i) => this.add(`${i ? 'FACE_BOUND' : 'FACE_OUTER_BOUND'}('',${l},.T.)`)).join(',')}),${surface},${same ? '.T.' : '.F.'})`);
  }
}

const twice = (p: Vec2[]) => p.reduce((s, a, i) => s + a.x * p[(i + 1) % p.length]!.y - p[(i + 1) % p.length]!.x * a.y, 0);

/** A slab between two heights: rings with y up (the first is the outside), and round holes. */
export function slab(o: Out, rings: Vec2[][], holes: { c: Vec2; r: number }[], z0: number, z1: number): string {
  const faces: string[] = [];
  const top: string[] = [];
  const bottom: string[] = [];
  rings.forEach((ring, k) => {
    // The outside runs against the clock, holes with it: the material is on the left.
    const pts = twice(ring) > 0 === (k === 0) ? ring : [...ring].reverse();
    const n = pts.length;
    const at = (i: number, z: number): Vec3 => [pts[i % n]!.x, pts[i % n]!.y, z];
    const vt = pts.map((_, i) => o.vertex(at(i, z1)));
    const vb = pts.map((_, i) => o.vertex(at(i, z0)));
    const et = pts.map((_, i) => o.line(vt[i]!, vt[(i + 1) % n]!, at(i, z1), at(i + 1, z1)));
    const eb = pts.map((_, i) => o.line(vb[i]!, vb[(i + 1) % n]!, at(i, z0), at(i + 1, z0)));
    const up = pts.map((_, i) => o.line(vb[i]!, vt[i]!, at(i, z0), at(i, z1)));
    for (let i = 0; i < n; i++) {
      const [a, b] = [at(i, z0), at(i + 1, z0)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const d: Vec3 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, 0];
      const loop = o.loop([[eb[i]!, true], [up[(i + 1) % n]!, true], [et[i]!, false], [up[i]!, false]]);
      faces.push(o.face([loop], o.add(`PLANE('',${o.axis(a, [d[1], -d[0], 0], d)})`)));
    }
    top.push(o.loop(et.map((e) => [e, true])));
    bottom.push(o.loop([...eb].reverse().map((e) => [e, false])));
  });
  for (const h of holes) {
    const [a, b]: Vec3[] = [[h.c.x + h.r, h.c.y, z0], [h.c.x + h.r, h.c.y, z1]];
    const [va, vb] = [o.vertex(a!), o.vertex(b!)];
    const round = (v: string, z: number) => o.add(`EDGE_CURVE('',${v},${v},${o.add(`CIRCLE('',${o.axis([h.c.x, h.c.y, z], [0, 0, 1], [1, 0, 0])},${r(h.r)})`)},.T.)`);
    const [ea, eb] = [round(va, z0), round(vb, z1)];
    const seam = o.line(va, vb, a!, b!);
    faces.push(o.face([o.loop([[seam, true], [eb, true], [seam, false], [ea, false]])], o.add(`CYLINDRICAL_SURFACE('',${o.axis([h.c.x, h.c.y, z0], [0, 0, 1], [1, 0, 0])},${r(h.r)})`), false));
    top.push(o.loop([[eb, false]]));
    bottom.push(o.loop([[ea, true]]));
  }
  faces.push(o.face(top, o.add(`PLANE('',${o.axis([0, 0, z1], [0, 0, 1], [1, 0, 0])})`)));
  faces.push(o.face(bottom, o.add(`PLANE('',${o.axis([0, 0, z0], [0, 0, -1], [1, 0, 0])})`)));
  return o.add(`MANIFOLD_SOLID_BREP('',${o.add(`CLOSED_SHELL('',(${faces.join(',')}))`)})`);
}

/** An upright cylinder. */
export function rod(o: Out, c: Vec2, radius: number, z0: number, z1: number): string {
  const [a, b]: Vec3[] = [[c.x + radius, c.y, z0], [c.x + radius, c.y, z1]];
  const [va, vb] = [o.vertex(a!), o.vertex(b!)];
  const round = (v: string, z: number) => o.add(`EDGE_CURVE('',${v},${v},${o.add(`CIRCLE('',${o.axis([c.x, c.y, z], [0, 0, 1], [1, 0, 0])},${r(radius)})`)},.T.)`);
  const [ea, eb] = [round(va, z0), round(vb, z1)];
  const seam = o.line(va, vb, a!, b!);
  const faces = [
    o.face([o.loop([[ea, true], [seam, true], [eb, false], [seam, false]])], o.add(`CYLINDRICAL_SURFACE('',${o.axis([c.x, c.y, z0], [0, 0, 1], [1, 0, 0])},${r(radius)})`)),
    o.face([o.loop([[eb, true]])], o.add(`PLANE('',${o.axis([c.x, c.y, z1], [0, 0, 1], [1, 0, 0])})`)),
    o.face([o.loop([[ea, false]])], o.add(`PLANE('',${o.axis([c.x, c.y, z0], [0, 0, -1], [1, 0, 0])})`)),
  ];
  return o.add(`MANIFOLD_SOLID_BREP('',${o.add(`CLOSED_SHELL('',(${faces.join(',')}))`)})`);
}

/** What every file begins with: the kind of product, the units, and helpers for products and colours. */
export function begin(o: Out) {
  const context = o.add("APPLICATION_CONTEXT('automotive_design')");
  o.add(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${context})`);
  const forProduct = o.add(`PRODUCT_CONTEXT('',${context},'mechanical')`);
  const forDesign = o.add(`PRODUCT_DEFINITION_CONTEXT('part definition',${context},'design')`);
  const mm = o.add('(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.))');
  const rad = o.add('(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.))');
  const sr = o.add('(NAMED_UNIT(*)SI_UNIT($,.STERADIAN.)SOLID_ANGLE_UNIT())');
  const near = o.add(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-5),${mm},'distance_accuracy_value','')`);
  const space = o.add(`(GEOMETRIC_REPRESENTATION_CONTEXT(3)GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${near}))GLOBAL_UNIT_ASSIGNED_CONTEXT((${mm},${rad},${sr}))REPRESENTATION_CONTEXT('',''))`);
  const product = (name: string) => {
    const p = o.add(`PRODUCT(${q(name)},${q(name)},'',(${forProduct}))`);
    o.add(`PRODUCT_RELATED_PRODUCT_CATEGORY('part',$,(${p}))`);
    return o.add(`PRODUCT_DEFINITION('design','',${o.add(`PRODUCT_DEFINITION_FORMATION('','',${p})`)},${forDesign})`);
  };
  const defined = (def: string, rep: string) => o.add(`SHAPE_DEFINITION_REPRESENTATION(${o.add(`PRODUCT_DEFINITION_SHAPE('','',${def})`)},${rep})`);
  const styles: string[] = [];
  const paint = (solid: string, rgb: Vec3) => {
    const c = o.add(`FILL_AREA_STYLE('',(${o.add(`FILL_AREA_STYLE_COLOUR('',${o.add(`COLOUR_RGB('',${rgb.map(r).join(',')})`)})`)}))`);
    const side = o.add(`SURFACE_SIDE_STYLE('',(${o.add(`SURFACE_STYLE_FILL_AREA(${c})`)}))`);
    styles.push(o.add(`STYLED_ITEM('color',(${o.add(`PRESENTATION_STYLE_ASSIGNMENT((${o.add(`SURFACE_STYLE_USAGE(.BOTH.,${side})`)}))`)}),${solid})`));
  };
  return { product, defined, paint, styles, space };
}

/** The whole file round its entities. */
export const stepFileText = (o: Out, name: string, about: string, time?: string) => [
  'ISO-10303-21;',
  'HEADER;',
  `FILE_DESCRIPTION((${q(about)}),'2;1');`,
  `FILE_NAME(${q(`${name}.step`)},'${(time ?? new Date().toISOString()).slice(0, 19)}',(''),(''),'Hassassin PCB','Hassassin PCB','');`,
  "FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));",
  'ENDSEC;',
  'DATA;',
  ...o.lines,
  'ENDSEC;',
  'END-ISO-10303-21;',
  '',
].join('\n');

export function boardStep(doc: Doc, engine: StyleEngine, opts: StepBoardOptions): StepBoardResult {
  const outline = boardOutline(doc, engine).loops;
  if (!outline[0]) throw new Error('The board has no closed outline on Edge.Cuts, so it has no shape to write.');
  if (!hasClipper()) throw new Error('The geometry engine is not loaded yet.');
  const thickness = stackupOf(doc, opts.copper).thickness;
  const warnings: string[] = [];
  const o = new Out();
  const { product, defined, paint, styles, space } = begin(o);

  interface Shape {
    def: string;
    rep: string;
    axis: string;
    /** The axis' own place in the shape, when it is not at the origin. */
    frame: Placement | null;
  }
  const own = (name: string, make: () => string, rgb: Vec3): Shape => {
    const def = product(name);
    const axis = o.axis([0, 0, 0], [0, 0, 1], [1, 0, 0]);
    const solid = make();
    paint(solid, rgb);
    const rep = o.add(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(${axis},${solid}),${space})`);
    defined(def, rep);
    return { def, rep, axis, frame: null };
  };

  // ---- the board: a hole alone is a true cylinder; one that meets another or the edge is cut out as a polygon
  const Y = (p: Vec2): Vec2 => ({ x: p.x, y: -p.y });
  const { plated, unplated } = collectHoles(collectCopper(doc, engine, opts.copper).filter((s) => s.kind === 'pad'));
  const loops = outline.map((l) => l.map(Y));
  const holes = [...plated, ...unplated].map((h) => ({ c: Y(h.c), a: Math.max(h.size.x, h.size.y) / 2, b: Math.min(h.size.x, h.size.y) / 2, turn: ((h.rot + (h.size.y > h.size.x ? 90 : 0)) * Math.PI) / 180 })).filter((h) => h.b > 0);
  const edges = loops.flatMap((l) => l.map((p, i) => [p, l[(i + 1) % l.length]!] as const));
  const alone = holes.filter((h, i) => h.a - h.b < 1e-6 && pointInPolygon(h.c, loops[0]!) && !loops.slice(1).some((l) => pointInPolygon(h.c, l)) && edges.every(([p, s]) => segSegDist(h.c, h.c, p, s) > h.a + 0.001) && holes.every((k, j) => i === j || Math.hypot(k.c.x - h.c.x, k.c.y - h.c.y) > k.a + h.a + 0.001));
  const slots = holes.filter((h) => !alone.includes(h)).map((h) => {
    const d = { x: Math.cos(h.turn) * (h.a - h.b), y: Math.sin(h.turn) * (h.a - h.b) };
    return offsetLine(toIPath(h.a - h.b < 1e-6 ? [h.c] : [{ x: h.c.x - d.x, y: h.c.y - d.y }, { x: h.c.x + d.x, y: h.c.y + d.y }]), h.b);
  });
  const cut = union([...toIAreas(loops.slice(1)), ...slots.flat()]);
  const pieces = cut.length ? groupRings(difference(toIAreas([loops[0]!]), cut)) : [[loops[0]!]];
  const placed: { name: string; shape: Shape; at: Placement | null }[] = [];
  pieces.forEach((rings, i) => {
    const inIt = alone.filter((h) => pointInPolygon(h.c, rings[0]!));
    placed.push({ name: pieces.length > 1 ? `Board ${i + 1}` : 'Board', at: null, shape: own(pieces.length > 1 ? `${opts.name} board ${i + 1}` : `${opts.name} board`, () => slab(o, rings, inIt.map((h) => ({ c: h.c, r: h.a })), -thickness, 0), [0.12, 0.42, 0.23]) });
  });

  // ---- parts
  const ready = new Map<string, Shape[] | null>();
  const bring = (file: string): Shape[] | null => {
    if (ready.has(file)) return ready.get(file)!;
    let got: Shape[] | null = null;
    const text = opts.models.get(file);
    if (text)
      try {
        got = embed(o, text);
      } catch (e) {
        warnings.push(`${file.split('/').pop()}: ${(e as Error).message}`);
      }
    ready.set(file, got);
    return got;
  };
  const withModel: string[] = [];
  const asBox: string[] = [];
  const leftOut: string[] = [];
  const scaled = new Set<string>();
  for (const el of doc.nodes.values()) {
    if (el.type !== 'element') continue;
    const at = partPlacement(engine, el, thickness);
    if (!at) continue;
    let shown = false;
    for (const m of modelsOf(el).models) {
      const shapes = bring(m.file);
      if (!shapes?.length) continue;
      shown = true;
      if (m.scale?.some((x) => Math.abs(x - 1) > 1e-6)) scaled.add(el.name);
      shapes.forEach((shape) => placed.push({ name: el.name, shape, at: modelPlacement(at, m) }));
    }
    if (shown) {
      withModel.push(el.name);
      continue;
    }
    const box = simpleBody(doc, engine, el, opts.copper, thickness);
    if (!box) continue;
    if (opts.boxes === false) {
      leftOut.push(el.name);
      continue;
    }
    asBox.push(el.name);
    const [a, b] = [box.min, box.max];
    placed.push({ name: el.name, at: null, shape: own(`${el.name} (simple body)`, () => slab(o, [[{ x: a[0], y: a[1] }, { x: b[0], y: a[1] }, { x: b[0], y: b[1] }, { x: a[0], y: b[1] }]], [], a[2], b[2]), [0.2, 0.2, 0.22]) });
  }
  if (scaled.size) warnings.push(`Written at their own size, without the scale set for them: ${[...scaled].join(', ')}.`);

  // ---- the assembly
  const root = product(opts.name);
  const home = o.axis([0, 0, 0], [0, 0, 1], [1, 0, 0]);
  const spots = placed.map((p) => {
    const m = p.at && p.shape.frame ? mulPlacement(p.at, p.shape.frame) : (p.at ?? p.shape.frame);
    return m ? o.axis([m[3]!, m[7]!, m[11]!], [m[2]!, m[6]!, m[10]!], [m[0]!, m[4]!, m[8]!]) : home;
  });
  const rootRep = o.add(`SHAPE_REPRESENTATION('',(${[...new Set([home, ...spots])].join(',')}),${space})`);
  defined(root, rootRep);
  placed.forEach((p, i) => {
    const use = o.add(`NEXT_ASSEMBLY_USAGE_OCCURRENCE('${i + 1}',${q(p.name)},'',${root},${p.shape.def},$)`);
    const how = o.add(`ITEM_DEFINED_TRANSFORMATION('','',${p.shape.axis},${spots[i]})`);
    const rel = o.add(`(REPRESENTATION_RELATIONSHIP('','',${p.shape.rep},${rootRep})REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION(${how})SHAPE_REPRESENTATION_RELATIONSHIP())`);
    o.add(`CONTEXT_DEPENDENT_SHAPE_REPRESENTATION(${rel},${o.add(`PRODUCT_DEFINITION_SHAPE('Placement','Placement of an item',${use})`)})`);
  });
  o.add(`MECHANICAL_DESIGN_GEOMETRIC_PRESENTATION_REPRESENTATION('',(${styles.join(',')}),${space})`);

  const text = stepFileText(o, opts.name, `${opts.name}: board with parts`, opts.time);
  return { text, withModel, asBox, leftOut, warnings };
}

const mulPlacement = (a: Placement, b: Placement): Placement => {
  const out: Placement = [];
  for (let i = 0; i < 3; i++) for (let c = 0; c < 4; c++) out.push(a[i * 4]! * b[c]! + a[i * 4 + 1]! * b[4 + c]! + a[i * 4 + 2]! * b[8 + c]! + (c === 3 ? a[i * 4 + 3]! : 0));
  return out;
};

/** Put a model file's own entities in, and find the products at its top. */
function embed(o: Out, text: string): { def: string; rep: string; axis: string; frame: Placement | null }[] {
  const f: StepFile = parseStep(text);
  const inner = new Set<number>();
  for (const e of f.values()) {
    const child = partOf(e, 'NEXT_ASSEMBLY_USAGE_OCCURRENCE')?.args[4];
    if (child instanceof Ref) inner.add(child.id);
  }
  const tops: { def: number; rep: number }[] = [];
  for (const e of f.values()) {
    const s = partOf(e, 'SHAPE_DEFINITION_REPRESENTATION')?.args;
    const def = s?.[0] instanceof Ref ? partOf(f.get(s[0].id), 'PRODUCT_DEFINITION_SHAPE')?.args[2] : undefined;
    if (s?.[1] instanceof Ref && def instanceof Ref && partOf(f.get(def.id), 'PRODUCT_DEFINITION', 'PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS') && !inner.has(def.id)) tops.push({ def: def.id, rep: s[1].id });
  }
  if (!tops.length) throw new Error('the file names no product with a shape.');
  const by = o.last;
  const max = [...f.keys()].reduce((a, b) => Math.max(a, b), 0);
  let data = renumber(stepData(text), by);
  o.last = by + max;
  const vec = (v: StepValue | undefined, type: string, d: Vec3): Vec3 => (v instanceof Ref ? (partOf(f.get(v.id), type)?.args[1] as Vec3 | undefined) ?? d : d);
  const extra: string[] = [];
  const out = tops.map(({ def, rep }) => {
    const e = f.get(rep)!;
    const items = (e.length === 1 ? e[0]!.args[1] : partOf(e, 'REPRESENTATION')?.args[1]) as StepValue[];
    const has = items.find((x): x is Ref => x instanceof Ref && !!partOf(f.get(x.id), 'AXIS2_PLACEMENT_3D'));
    if (has) {
      const a = partOf(f.get(has.id), 'AXIS2_PLACEMENT_3D')!.args;
      const c = vec(a[1], 'CARTESIAN_POINT', [0, 0, 0]);
      const unit = (v: Vec3): Vec3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
      const z = unit(vec(a[2], 'DIRECTION', [0, 0, 1]));
      const x0 = vec(a[3], 'DIRECTION', Math.abs(z[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
      const k = x0[0] * z[0] + x0[1] * z[1] + x0[2] * z[2];
      const x = unit([x0[0] - k * z[0], x0[1] - k * z[1], x0[2] - k * z[2]]);
      const y: Vec3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
      const frame = [x[0], y[0], z[0], c[0], x[1], y[1], z[1], c[1], x[2], y[2], z[2], c[2]];
      return { def: `#${def + by}`, rep: `#${rep + by}`, axis: `#${has.id + by}`, frame: frame.every((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) < 1e-12) ? null : frame };
    }
    // Without a placement of its own to hold it by, the shape gets one at its origin.
    const n = o.last + 1;
    o.last += 4;
    extra.push(`#${n}=CARTESIAN_POINT('',(0.,0.,0.));`, `#${n + 1}=DIRECTION('',(0.,0.,1.));`, `#${n + 2}=DIRECTION('',(1.,0.,0.));`, `#${n + 3}=AXIS2_PLACEMENT_3D('',#${n},#${n + 1},#${n + 2});`);
    if (e.length !== 1) throw new Error('its shape has no placement.');
    const args = [e[0]!.args[0]!, [new Ref(n + 3 - by), ...items], ...e[0]!.args.slice(2)];
    data = data.replace(new RegExp(`#${rep + by}\\s*=\\s*${e[0]!.type}\\s*\\((?:'(?:[^']|'')*'|[^;'])*;`), () => renumber(`#${rep}=${e[0]!.type}(${args.map(show).join(',')});`, by));
    return { def: `#${def + by}`, rep: `#${rep + by}`, axis: `#${n + 3}`, frame: null };
  });
  o.lines.push(data, ...extra);
  return out;
}
