/**
 * 3D board view (three.js). The board is its outline extruded to the stackup thickness, with its holes; on
 * each side lie the layers as they are made: copper (traces, pads, pours) under the solder mask, bare and
 * gold where the mask is open, and the silkscreen. They are the shapes of the layout view, so they stay
 * sharp at any distance. Parts have their 3D model (K13: from KiCad's installation or the project), or a box
 * sized from their courtyard until the model is there, or when there is none; they can be left out of view.
 */
import { copperSpan } from './scene.ts';
import { padSolder, pinIn, pinSolder, type Surface } from './solder.ts';
import { eyeFor, FACES, viewCube, type Face } from './viewCube.ts';
import { MASKS_3D } from '../theme/palette.ts';
import { col } from '../theme/theme.ts';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boardOutline, maskColorOf, modelPlacement, modelsOf, MODEL_PREFIX, padGeom, padOpening, padOutline, partPlacement, place, simpleBody, stackupOf, viaOpenOn, type DocNode, type Vec2 } from '@hassassin/core';
import { readModel } from '@hassassin/tools';
import type { App } from '../app.ts';
import { library } from '../library.ts';
import type { ModelReply } from '../modelWorker.ts';

const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);

/** The flat top of a dark body, where a chip carries its marking (model coordinates, mm). */
interface Top {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  z: number;
}
/** Geometries of a model by the file it came from; null when it cannot be read. */
type Shape = { parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[]; top: Top | null } | null;

/** What a colour of a model stands for: models name colours only, and bare metal is light grey or gold. */
function materialFor(c: [number, number, number]): THREE.MeshStandardMaterial {
  const hi = Math.max(...c);
  const lo = Math.min(...c);
  const grey = hi - lo < 0.12;
  const metal = (grey && hi > 0.6 && hi < 0.87) || (hi > 0.75 && c[0] > c[1] && c[1] > c[2] && c[0] - c[2] > 0.25 && c[1] / c[0] > 0.75);
  return new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...c, THREE.SRGBColorSpace), roughness: metal ? 0.28 : hi < 0.35 ? 0.62 : 0.5, metalness: metal ? 0.9 : 0, side: THREE.DoubleSide });
}

/** The top face of a model's dark parts, when it is flat and large enough to be printed on. */
function topOf(parts: { positions: Float32Array; color: [number, number, number] }[]): Top | null {
  const dark = parts.filter((p) => Math.max(...p.color) < 0.35);
  let z = -Infinity;
  for (const p of dark) for (let i = 2; i < p.positions.length; i += 3) z = Math.max(z, p.positions[i]!);
  if (!Number.isFinite(z)) return null;
  const t: Top = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, z };
  let area = 0;
  for (const { positions: q } of dark)
    for (let i = 0; i + 8 < q.length; i += 9) {
      if (Math.min(q[i + 2]!, q[i + 5]!, q[i + 8]!) < z - 0.02) continue;
      area += Math.abs((q[i + 3]! - q[i]!) * (q[i + 7]! - q[i + 1]!) - (q[i + 6]! - q[i]!) * (q[i + 4]! - q[i + 1]!)) / 2;
      for (const k of [0, 3, 6]) (t.x0 = Math.min(t.x0, q[i + k]!)), (t.x1 = Math.max(t.x1, q[i + k]!)), (t.y0 = Math.min(t.y0, q[i + k + 1]!)), (t.y1 = Math.max(t.y1, q[i + k + 1]!));
    }
  return area > 0.5 * (t.x1 - t.x0) * (t.y1 - t.y0) ? t : null;
}

/** What is printed on a part: the value of chips and transistors. */
function markingOf(el: DocNode): string {
  if (!/^(U|IC|Q|VR|REG)\d/i.test(el.name)) return '';
  const v = String(el.props.Value || el.props.MPN || '').trim();
  return v === '~' ? '' : v.slice(0, 18);
}

/** Marks in the stencil: where the solder mask is open, and where there is a hole. */
const OPEN = 1;
const HOLE = 2;

export class Board3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
  private controls: OrbitControls;
  private group = new THREE.Group();
  private host: HTMLElement;
  private frame = 0;
  private resize: ResizeObserver;
  private framed = false;
  private shapes = new Map<string, Shape | Promise<Shape>>();
  private worker: Worker | null = null;
  private waiting = new Map<number, (r: ModelReply) => void>();
  private asked = 0;
  private later = 0;
  private parts = new THREE.Group();
  private sun: THREE.DirectionalLight;
  private ground: THREE.Mesh;
  private size = 100;
  private cube = viewCube(
    (f) => this.lookFrom(f),
    (dx, dy) => this.orbit(dx, dy),
  );
  private turning = 0;
  /** Joints of each part, kept until the part, its pads or the board's thickness change. */
  private soldered = new Map<string, { key: string; F: Surface[]; B: Surface[] }>();

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, stencil: true });
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Nothing moves but the eye: shadows are worked out again only when the board changes.
    this.renderer.shadowMap.autoUpdate = false;
    host.append(this.renderer.domElement);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener('change', () => this.request());
    // A hand on the board stops a turn that is under way.
    this.controls.addEventListener('start', () => cancelAnimationFrame(this.turning));
    host.append(this.cube.el);
    // A lit room all round, which metal and the glossy mask reflect; the sun gives the shadows.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
    this.scene.environmentRotation.set(Math.PI / 2, 0, 0);
    this.scene.environmentIntensity = 0.5;
    pmrem.dispose();
    this.sun = new THREE.DirectionalLight(col.light3d, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.radius = 5;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    const back = new THREE.DirectionalLight(col.light3d, 2);
    back.position.set(-80, 120, -200);
    this.scene.add(back);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.28 }));
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this.retheme();
    this.scene.add(this.group, this.parts);
    this.resize = new ResizeObserver(() => this.fitSize());
    this.resize.observe(host);
    this.fitSize();
  }

  private fitSize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.request();
  }

  /** The background follows the theme; the board's materials do not change. */
  retheme() {
    // Lighter towards the top, as a photographer's backdrop.
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 256;
    const g = c.getContext('2d')!;
    const fade = g.createLinearGradient(0, 0, 0, 256);
    fade.addColorStop(0, col.sky3dHigh);
    fade.addColorStop(1, col.sky3d);
    g.fillStyle = fade;
    g.fillRect(0, 0, 2, 256);
    (this.scene.background as THREE.Texture | null)?.dispose();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = t;
    this.request();
  }

  request() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw() {
    // The layers lie some hundredths of a millimetre apart: the nearest distance follows the eye, so that depth is fine enough.
    const d = this.camera.position.distanceTo(this.controls.target);
    this.camera.near = Math.max(0.2, d - this.size * 1.5, d / 60);
    this.camera.far = d + this.size * 6;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    this.cube.turn(this.camera.matrixWorldInverse.elements);
  }

  /** Where the eye is, seen from the point looked at: distance, turn round z and tilt from it (see viewCube.ts). */
  private eye() {
    const v = this.camera.position.clone().sub(this.controls.target);
    const d = v.length();
    return { d, tilt: Math.acos(Math.max(-1, Math.min(1, v.z / d))), turn: Math.atan2(v.x, -v.y) };
  }

  private setEye(d: number, turn: number, tilt: number) {
    const at = this.controls.target;
    const e = eyeFor(turn, tilt);
    this.camera.position.set(at.x + e.x * d, at.y + e.y * d, at.z + e.z * d);
    this.controls.update();
    this.request();
  }

  /** The cube is dragged: the board turns with it, a quarter turn for about 100 px. */
  private orbit(dx: number, dy: number) {
    cancelAnimationFrame(this.turning);
    const { d, turn, tilt } = this.eye();
    this.setEye(d, turn - dx * 0.015, tilt - dy * 0.015);
  }

  /** Turn the view to a face of the cube, the short way round, keeping the distance. */
  lookFrom(face: Face) {
    cancelAnimationFrame(this.turning);
    const { turn, tilt } = FACES[face];
    const { d, tilt: tilt0, turn: turn0 } = this.eye();
    const round = Math.atan2(Math.sin(turn - turn0), Math.cos(turn - turn0));
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 380;
    const t0 = performance.now();
    const step = () => {
      const k = ms ? Math.min(1, (performance.now() - t0) / ms) : 1;
      const s = k * k * (3 - 2 * k);
      this.setEye(d, turn0 + round * s, tilt0 + (tilt - tilt0) * s);
      if (k < 1) this.turning = requestAnimationFrame(step);
    };
    step();
  }

  /** The board with its parts, or bare. */
  get showParts() {
    return this.parts.visible;
  }
  set showParts(on: boolean) {
    this.parts.visible = on;
    this.renderer.shadowMap.needsUpdate = true;
    this.request();
  }

  /** What is in view as a PNG, twice as fine as the screen. */
  async picture(): Promise<Blob | null> {
    const ratio = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(Math.min(4, ratio * 2));
    this.fitSize();
    this.draw();
    const blob = new Promise<Blob | null>((ok) => this.renderer.domElement.toBlob(ok, 'image/png'));
    this.renderer.setPixelRatio(ratio);
    this.fitSize();
    return blob;
  }

  /** Shapes of a model file: at once when they are there, else null and the view is built again when they come. */
  private shape(app: App, file: string): Shape {
    const doc = app.doc!;
    // A file kept in the project can be replaced by another of the same name.
    const data = file.startsWith('project:') ? String(doc.meta[MODEL_PREFIX + file.slice(8)] ?? '') : '';
    const key = data ? `${file}#${data.length}#${data.slice(-24)}` : file;
    const had = this.shapes.get(key);
    if (had !== undefined) return had instanceof Promise ? null : had;
    const load = async (): Promise<Shape> => {
      const text = await readModel(doc, library, file).catch(() => null);
      if (!text) return null;
      if (!this.worker) {
        this.worker = new Worker(new URL('../modelWorker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (e: MessageEvent<ModelReply>) => {
          this.waiting.get(e.data.id)?.(e.data);
          this.waiting.delete(e.data.id);
        };
      }
      const id = ++this.asked;
      const r = await new Promise<ModelReply>((ok) => {
        this.waiting.set(id, ok);
        this.worker!.postMessage({ id, text });
      });
      if (!r.mesh) return null;
      const parts = r.mesh.parts.map((p) => {
        const flat = new THREE.BufferGeometry();
        flat.setAttribute('position', new THREE.BufferAttribute(p.positions, 3));
        // Round where the surface is round, sharp at its edges.
        const geo = p.positions.length < 900_000 ? mergeVertices(toCreasedNormals(flat, 0.6)) : flat;
        if (geo === flat) geo.computeVertexNormals();
        return { geo, mat: materialFor(p.color) };
      });
      return { parts, top: topOf(r.mesh.parts) };
    };
    const coming = load().catch((): Shape => null);
    this.shapes.set(key, coming);
    void coming.then((sh) => {
      this.shapes.set(key, sh);
      if (!sh) return;
      clearTimeout(this.later);
      this.later = window.setTimeout(() => this.build(app), 60);
    });
    return null;
  }

  dispose() {
    this.worker?.terminate();
    clearTimeout(this.later);
    this.resize.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Rebuild the model from the document. */
  build(app: App) {
    for (const c of [...this.group.children, ...this.parts.children]) {
      c.removeFromParent();
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        for (const x of [m.material ?? []].flat()) ((x as THREE.MeshStandardMaterial).map?.dispose(), x.dispose());
      });
    }
    const doc = app.doc;
    const engine = app.engine;
    this.renderer.shadowMap.needsUpdate = true;
    if (!doc || !engine) return this.request();
    for (const uid of this.soldered.keys()) if (!doc.nodes.has(uid)) this.soldered.delete(uid);
    const outline = boardOutline(doc, engine).loops;
    if (!outline.length) return this.request();
    const st = stackupOf(doc, app.copper);
    const T = st.thickness;
    const P = (p: Vec2) => new THREE.Vector2(p.x, -p.y);

    // Board with holes (outline cutouts + drills).
    const shape = new THREE.Shape(outline[0]!.map(P));
    for (const cut of outline.slice(1)) shape.holes.push(new THREE.Path(cut.map(P)));
    const copperTop = app.copper[0]!;
    const copperBottom = app.copper[app.copper.length - 1]!;
    // Holes that are open on the finished board; a via under the mask is closed.
    const holes: Vec2[][] = [];
    const barrels: { c: Vec2; r: number }[] = [];
    // Holes under the mask, per side: they show as dents. Traces end in the middle of a via, over its hole.
    const covered: Record<'F' | 'B', Vec2[][]> = { F: [], B: [] };
    for (const n of doc.nodes.values()) {
      if (n.type === 'pad') {
        const g = padGeom(doc, engine, n, app.copper);
        if (!g?.hole) continue;
        const round = g.hole.x === g.hole.y;
        holes.push(padOutline(round ? 'circle' : 'oval', g.hole, 0.5).map((p) => place(p, g.center, g.rot)));
        if (round && engine.get(n.uid, 'padType')?.value !== 'npth') barrels.push({ c: g.center, r: g.hole.x / 2 });
      } else if (n.type === 'via') {
        const c = vec(engine.get(n.uid, 'position')?.value);
        const d = Number(engine.get(n.uid, 'viaHole')?.value ?? 0.3);
        if (!c) continue;
        const hole = padOutline('circle', { x: d, y: d }, 0.5).map((p) => ({ x: p.x + c.x, y: p.y + c.y }));
        if (!viaOpenOn(engine, n.uid, 'F.Mask') && !viaOpenOn(engine, n.uid, 'B.Mask')) {
          const raw = engine.get(n.uid, 'layers')?.value;
          const span = copperSpan((Array.isArray(raw) ? (raw as string[]) : []).flatMap((l) => (l === '*' ? app.copper : [l])), app.copper);
          if (span.includes(copperTop)) covered.F.push(hole);
          if (span.includes(copperBottom)) covered.B.push(hole);
          continue;
        }
        holes.push(hole);
        barrels.push({ c, r: d / 2 });
      }
    }
    for (const h of holes.slice(0, 4000)) shape.holes.push(new THREE.Path(h.map(P)));
    // A colour someone chose holds for a flex board as well; without one its cover is amber, and a rigid board green.
    const flex = st.layers.some((l) => l.flex);
    const chosen = maskColorOf(doc);
    const paint = flex && !chosen ? { mask: col.flex3d, trace: col.flexTrace3d, silk: MASKS_3D.green.silk } : MASKS_3D[chosen ?? 'green'];
    const boardGeo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 12 });
    boardGeo.translate(0, 0, -T);
    const coat = { roughness: 0.55, metalness: 0, envMapIntensity: 0.55, clearcoat: 0.22, clearcoatRoughness: 0.3 };
    const board = new THREE.Mesh(boardGeo, [new THREE.MeshPhysicalMaterial({ color: paint.mask, ...coat }), new THREE.MeshStandardMaterial({ color: flex ? col.flex3d : col.core3d, roughness: 0.8 })]);
    board.castShadow = board.receiveShadow = true;
    this.group.add(board);

    // The layers of both sides, one just above the other. The mask's openings and the holes are marked in the
    // stencil first: copper is bare in an opening, nothing is drawn over a hole, and no legend on bare copper.
    const drawn = app.scene?.layers().layers;
    const side = (up: boolean) => {
      let step = 0;
      const sheet = (tris: ArrayLike<number> | undefined, mat: THREE.Material, where: number | null, mark = 0) => {
        if (!tris?.length) return;
        step++;
        const z = up ? step * 0.004 : -T - step * 0.004;
        const pos = new Float32Array((tris.length / 2) * 3);
        for (let i = 0, o = 0; i + 5 < tris.length; i += 6) {
          // All triangles face away from the board.
          const ccw = (tris[i + 2]! - tris[i]!) * (tris[i + 5]! - tris[i + 1]!) - (tris[i + 4]! - tris[i]!) * (tris[i + 3]! - tris[i + 1]!) < 0;
          for (const k of ccw === up ? [0, 2, 4] : [0, 4, 2]) (pos[o++] = tris[i + k]!), (pos[o++] = -tris[i + k + 1]!), (pos[o++] = z);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        const nrm = new Float32Array(pos.length);
        for (let i = 2; i < nrm.length; i += 3) nrm[i] = up ? 1 : -1;
        geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
        mat.stencilWrite = true;
        mat.stencilRef = mark || (where ?? 0);
        mat.stencilFunc = where === null ? THREE.AlwaysStencilFunc : THREE.EqualStencilFunc;
        if (mark) {
          mat.stencilZPass = THREE.ReplaceStencilOp;
          mat.colorWrite = false;
          mat.depthWrite = false;
        }
        const m = new THREE.Mesh(geo, mat);
        m.receiveShadow = !mark;
        m.renderOrder = step;
        this.group.add(m);
      };
      const s = up ? 'F' : 'B';
      const copper = drawn?.get(up ? copperTop : copperBottom);
      const open = drawn?.get(`${s}.Mask`);
      const fan = (rings: Vec2[][]) => rings.flatMap((h) => h.slice(2).flatMap((p, i) => [h[0]!.x, h[0]!.y, h[i + 1]!.x, h[i + 1]!.y, p.x, p.y]));
      const cut = fan(holes);
      sheet(open, new THREE.MeshBasicMaterial(), null, OPEN);
      sheet(cut, new THREE.MeshBasicMaterial(), null, HOLE);
      sheet(copper, new THREE.MeshPhysicalMaterial({ color: paint.trace, ...coat }), 0);
      sheet(fan(covered[s]), new THREE.MeshPhysicalMaterial({ color: paint.mask, ...coat }), 0);
      sheet(open, new THREE.MeshStandardMaterial({ color: flex ? col.flex3d : col.core3d, roughness: 0.8 }), OPEN);
      sheet(copper, new THREE.MeshStandardMaterial({ color: col.gold3d, roughness: 0.3, metalness: 0.9 }), OPEN);
      sheet(drawn?.get(`${s}.SilkS`), new THREE.MeshStandardMaterial({ color: paint.silk, roughness: 0.7 }), 0);
    };
    side(true);
    side(false);

    // The plated walls of round holes.
    if (barrels.length) {
      const tube = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).rotateX(Math.PI / 2);
      const walls = new THREE.InstancedMesh(tube, new THREE.MeshStandardMaterial({ color: col.gold3d, roughness: 0.35, metalness: 0.9, side: THREE.DoubleSide }), barrels.length);
      const m = new THREE.Matrix4();
      barrels.forEach((b, i) => walls.setMatrixAt(i, m.makeScale(b.r * 0.995, b.r * 0.995, T).setPosition(b.c.x, -b.c.y, -T / 2)));
      this.group.add(walls);
    }

    /** The marking on the top of a body, along its longer side. */
    const mark = (text: string, t: Top): THREE.Mesh | null => {
      const w = t.x1 - t.x0;
      const h = t.y1 - t.y0;
      const long = Math.max(w, h);
      const short = Math.min(w, h);
      if (!text || long < 2 || short < 1) return null;
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = Math.max(32, Math.round((512 * short) / long));
      const g = c.getContext('2d')!;
      const font = (px: number) => (g.font = `500 ${px}px ui-monospace, Menlo, monospace`);
      font(100);
      const px = Math.min(c.height * 0.34, (100 * c.width * 0.74) / g.measureText(text).width);
      font(px);
      g.fillStyle = col.marking3d;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, c.width / 2, c.height / 2);
      const map = new THREE.CanvasTexture(c);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(long, short), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.position.set((t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2, t.z + 0.01);
      if (h > w) m.rotation.z = Math.PI / 2;
      m.receiveShadow = true;
      return m;
    };
    const solid = (m: THREE.Mesh) => ((m.castShadow = m.receiveShadow = true), m);

    // Solder joints, worked out from the leads of the parts; they come and go with the parts.
    const joints: Record<'F' | 'B', Surface[]> = { F: [], B: [] };
    const padsOf = new Map<string, DocNode[]>();
    for (const n of doc.nodes.values()) {
      if (n.type !== 'pad') continue;
      let el = n.parent ? doc.nodes.get(n.parent) : undefined;
      while (el && el.type !== 'element') el = el.parent ? doc.nodes.get(el.parent) : undefined;
      if (el) padsOf.set(el.uid, [...(padsOf.get(el.uid) ?? []), n]);
    }
    const solder = (el: DocNode, solids: { id: string; geo: THREE.BufferGeometry; matrix: THREE.Matrix4; metal: boolean }[]) => {
      const partSide = engine.get(el.uid, 'side')?.value === 'bottom' ? 'B' : 'F';
      const wet = (padsOf.get(el.uid) ?? []).flatMap((pad) => {
        const g = padGeom(doc, engine, pad, app.copper);
        if (!g || (g.hole && engine.get(pad.uid, 'padType')?.value === 'npth')) return [];
        const on = (['F', 'B'] as const).filter((s) => g.layers.includes(s === 'F' ? copperTop : copperBottom) && padOpening(doc, engine, pad, `${s}.${g.hole ? 'Mask' : 'Paste'}`, app.copper).length);
        return on.length ? [{ g, on }] : [];
      });
      const key = JSON.stringify([T, partSide, solids.map((x) => [x.id, x.matrix.elements]), wet.map((w) => [w.on, w.g.outline, w.g.hole])]);
      const had = this.soldered.get(el.uid);
      if (had?.key === key) return void (joints.F.push(...had.F), joints.B.push(...had.B));
      const made: { key: string; F: Surface[]; B: Surface[] } = { key, F: [], B: [] };
      this.soldered.set(el.uid, made);
      // The triangles near the board, in board coordinates; heights are counted from each side's copper.
      const metal: number[] = [];
      const other: number[] = [];
      const v = new THREE.Vector3();
      for (const x of solids) {
        const pos = x.geo.getAttribute('position');
        const idx = x.geo.getIndex();
        const to = x.metal ? metal : other;
        const count = idx ? idx.count : pos.count;
        const p = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(x.matrix);
          (p[i * 3] = v.x), (p[i * 3 + 1] = -v.y), (p[i * 3 + 2] = v.z);
        }
        for (let i = 0; i + 2 < count; i += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => (idx ? idx.getX(i + k) : i + k) * 3) as [number, number, number];
          if (Math.min(p[a + 2]!, p[b + 2]!, p[c + 2]!) > 2 || Math.max(p[a + 2]!, p[b + 2]!, p[c + 2]!) < -T - 2) continue;
          for (const k of [a, b, c]) to.push(p[k]!, p[k + 1]!, p[k + 2]!);
        }
      }
      const below = (q: number[]) => q.map((z, i) => (i % 3 === 2 ? -T - z : z));
      const seen: Record<'F' | 'B', { metal: number[]; other: number[] } | null> = { F: { metal, other }, B: null };
      const leads = (s: 'F' | 'B') => (seen[s] ??= { metal: below(metal), other: below(other) });
      for (const { g, on } of wet)
        for (const s of on) {
          const { metal: m, other: o } = leads(s);
          const r = g.hole ? Math.min(g.hole.x, g.hole.y) / 2 : 0;
          const pin = g.hole && (pinIn(g.center, r, m) ?? pinIn(g.center, r, o));
          const joint = g.hole ? pin && pinSolder(g.outline, g.center, pin, s === partSide) : padSolder(g.outline, m, o);
          if (joint) made[s].push(joint);
        }
      joints.F.push(...made.F);
      joints.B.push(...made.B);
    };

    // Component bodies.
    const body = new THREE.MeshStandardMaterial({ color: col.body3d, roughness: 0.6 });
    const light = new THREE.MeshStandardMaterial({ color: col.terminal3d, roughness: 0.5 });
    for (const el of doc.nodes.values()) {
      if (el.type !== 'element') continue;
      const at = partPlacement(engine, el, T);
      if (!at) continue;
      let shown = false;
      const solids: Parameters<typeof solder>[1] = [];
      for (const ref of modelsOf(el).models) {
        const shape = this.shape(app, ref.file);
        if (!shape) continue;
        shown = true;
        const m = modelPlacement(at, ref);
        const holder = new THREE.Group();
        holder.matrixAutoUpdate = false;
        holder.matrix.set(m[0]!, m[1]!, m[2]!, m[3]!, m[4]!, m[5]!, m[6]!, m[7]!, m[8]!, m[9]!, m[10]!, m[11]!, 0, 0, 0, 1);
        if (ref.scale) holder.matrix.scale(new THREE.Vector3(...ref.scale));
        for (const x of shape.parts) {
          holder.add(solid(new THREE.Mesh(x.geo, x.mat)));
          solids.push({ id: x.geo.uuid, geo: x.geo, matrix: holder.matrix, metal: (x.mat as THREE.MeshStandardMaterial).metalness > 0.5 });
        }
        const label = shape.top && mark(markingOf(el), shape.top);
        if (label) holder.add(label);
        this.parts.add(holder);
      }
      if (shown) {
        solder(el, solids);
        continue;
      }
      const b = simpleBody(doc, engine, el, app.copper, T);
      if (!b) continue;
      const mat = /0201|0402|0603|0805|1206|chip|c_|r_/i.test(String(el.props.Footprint ?? '')) ? light : body;
      const [w, d, h] = [0, 1, 2].map((i) => b.max[i]! - b.min[i]!) as [number, number, number];
      const m = solid(new THREE.Mesh(new RoundedBoxGeometry(w, d, h, 2, Math.min(w, d, h) * 0.08), mat));
      m.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
      this.parts.add(m);
      m.updateMatrix();
      solder(el, [{ id: `box ${w} ${d} ${h}`, geo: m.geometry, matrix: m.matrix, metal: false }]);
      if (at && b.min[2] > -T / 2 && mat === body) {
        const label = mark(markingOf(el), { x0: b.min[0], y0: b.min[1], x1: b.max[0], y1: b.max[1], z: b.max[2] });
        if (label) this.parts.add(label);
      }
    }

    for (const s of ['F', 'B'] as const) {
      const all = joints[s];
      if (!all.length) continue;
      const pos = new Float32Array(all.reduce((n, j) => n + j.points.length, 0));
      const idx: number[] = [];
      let o = 0;
      for (const j of all) {
        const base = o / 3;
        for (let i = 0; i < j.points.length; i += 3) (pos[o++] = j.points[i]!), (pos[o++] = -j.points[i + 1]!), (pos[o++] = s === 'F' ? 0.012 + j.points[i + 2]! : -T - 0.012 - j.points[i + 2]!);
        for (const i of j.index) idx.push(base + i);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      this.parts.add(solid(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col.solder3d, roughness: 0.36, metalness: 0.95, side: THREE.DoubleSide }))));
    }

    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of outline[0]!) (x0 = Math.min(x0, p.x)), (y0 = Math.min(y0, p.y)), (x1 = Math.max(x1, p.x)), (y1 = Math.max(y1, p.y));
    const cx = (x0 + x1) / 2;
    const cy = -(y0 + y1) / 2;
    const size = Math.max(x1 - x0, y1 - y0);
    this.size = size;
    this.sun.position.set(cx - size * 0.7, cy + size * 0.9, size * 2);
    this.sun.target.position.set(cx, cy, 0);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -size * 0.95;
    cam.right = cam.top = size * 0.95;
    cam.near = size * 0.5;
    cam.far = size * 4;
    cam.updateProjectionMatrix();
    this.ground.scale.set(size * 5, size * 5, 1);
    this.ground.position.set(cx, cy, -T - Math.max(3, size * 0.05));
    if (!this.framed) {
      this.controls.target.set(cx, cy, 0);
      this.camera.position.set(cx + size * 0.3, cy - size * 1.6, size * 1.3);
      this.controls.update();
      this.framed = true;
    }
    this.request();
  }
}
