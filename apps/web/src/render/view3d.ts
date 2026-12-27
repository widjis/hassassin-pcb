/**
 * 3D board view (three.js): the board outline extruded to its stackup thickness with
 * drilled holes, copper pads and traces on both sides, and each component with its 3D model
 * (K13: from KiCad's installation or the project), or as a box sized from its courtyard
 * until the model is there, or when there is none.
 */
import { col } from '../theme/theme.ts';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { boardOutline, modelPlacement, modelsOf, MODEL_PREFIX, padGeom, partPlacement, simpleBody, stackupOf, type Vec2 } from '@hassassin/core';
import { readModel } from '@hassassin/tools';
import type { App } from '../app.ts';
import { library } from '../library.ts';
import type { ModelReply } from '../modelWorker.ts';

const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);

/** Geometries of a model by the file it came from; null when it cannot be read. */
type Shape = { geo: THREE.BufferGeometry; mat: THREE.Material }[] | null;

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

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);
    this.renderer.setClearColor(col.sky3d);
    host.append(this.renderer.domElement);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.addEventListener('change', () => this.request());
    this.scene.add(new THREE.AmbientLight(col.light3d, 0.55));
    const sun = new THREE.DirectionalLight(col.light3d, 1.6);
    sun.position.set(80, -120, 200);
    this.scene.add(sun);
    const back = new THREE.DirectionalLight(col.light3d, 0.5);
    back.position.set(-80, 120, -200);
    this.scene.add(back);
    this.scene.add(this.group);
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
    this.renderer.setClearColor(col.sky3d);
    this.request();
  }

  request() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
    });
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
      return (
        r.mesh?.parts.map((p) => {
          const flat = new THREE.BufferGeometry();
          flat.setAttribute('position', new THREE.BufferAttribute(p.positions, 3));
          // Round where the surface is round, sharp at its edges.
          const geo = p.positions.length < 900_000 ? mergeVertices(toCreasedNormals(flat, 0.6)) : flat;
          if (geo === flat) geo.computeVertexNormals();
          return { geo, mat: new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...p.color, THREE.SRGBColorSpace), roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide }) };
        }) ?? null
      );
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
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        (m.material as THREE.Material | undefined)?.dispose?.();
      });
    }
    const doc = app.doc;
    const engine = app.engine;
    if (!doc || !engine) return;
    const outline = boardOutline(doc, engine).loops;
    if (!outline.length) return;
    const st = stackupOf(doc, app.copper);
    const T = st.thickness;
    const P = (p: Vec2) => new THREE.Vector2(p.x, -p.y);

    // Board with holes (outline cutouts + drills).
    const shape = new THREE.Shape(outline[0]!.map(P));
    for (const cut of outline.slice(1)) shape.holes.push(new THREE.Path(cut.map(P)));
    const drills: { c: Vec2; r: number }[] = [];
    const pads: { pts: Vec2[]; top: boolean; bottom: boolean }[] = [];
    for (const n of doc.nodes.values()) {
      if (n.type === 'pad') {
        const g = padGeom(doc, engine, n, app.copper);
        if (!g) continue;
        if (g.hole) drills.push({ c: g.center, r: Math.min(g.hole.x, g.hole.y) / 2 });
        const top = g.layers.includes(app.copper[0]!);
        const bottom = g.layers.includes(app.copper[app.copper.length - 1]!);
        if (top || bottom) pads.push({ pts: g.outline, top, bottom });
      } else if (n.type === 'via') {
        const c = vec(engine.get(n.uid, 'position')?.value);
        const h = Number(engine.get(n.uid, 'viaHole')?.value ?? 0.3);
        if (c) drills.push({ c, r: h / 2 });
      }
    }
    for (const d of drills.slice(0, 4000)) {
      const path = new THREE.Path();
      path.absarc(d.c.x, -d.c.y, Math.max(0.05, d.r), 0, Math.PI * 2, true);
      shape.holes.push(path);
    }
    const flex = st.layers.some((l) => l.flex);
    const boardGeo = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 12 });
    boardGeo.translate(0, 0, -T);
    const boardMesh = new THREE.Mesh(boardGeo, new THREE.MeshStandardMaterial({ color: flex ? col.flex3d : col.mask3d, roughness: 0.7, metalness: 0.05 }));
    this.group.add(boardMesh);

    // Copper: pads (gold, as after ENIG) and traces on outer layers.
    const gold = new THREE.MeshStandardMaterial({ color: col.gold3d, roughness: 0.35, metalness: 0.8 });
    const cuTop = new THREE.MeshStandardMaterial({ color: col.trace3d, roughness: 0.5, metalness: 0.3 });
    const flat = (pts: Vec2[], z: number, mat: THREE.Material) => {
      const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(P)));
      g.translate(0, 0, z);
      this.group.add(new THREE.Mesh(g, mat));
    };
    for (const p of pads) {
      if (p.top) flat(p.pts, 0.02, gold);
      if (p.bottom) flat(p.pts, -T - 0.02, gold);
    }
    for (const n of doc.nodes.values()) {
      if (n.type !== 'trace') continue;
      const layer = String(engine.get(n.uid, 'layer')?.value ?? '');
      const top = layer === app.copper[0];
      if (!top && layer !== app.copper[app.copper.length - 1]) continue;
      const a = vec(engine.get(n.uid, 'start')?.value);
      const b = vec(engine.get(n.uid, 'end')?.value);
      const w = Number(engine.get(n.uid, 'traceWidth')?.value ?? 0.25);
      if (!a || !b) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const geo = new THREE.PlaneGeometry(len + w, w);
      const m = new THREE.Mesh(geo, cuTop);
      m.position.set((a.x + b.x) / 2, -(a.y + b.y) / 2, top ? 0.012 : -T - 0.012);
      m.rotation.z = -Math.atan2(b.y - a.y, b.x - a.x);
      if (!top) m.rotation.x = Math.PI;
      this.group.add(m);
    }

    // Component bodies.
    const body = new THREE.MeshStandardMaterial({ color: col.body3d, roughness: 0.6 });
    const light = new THREE.MeshStandardMaterial({ color: col.terminal3d, roughness: 0.5 });
    for (const el of doc.nodes.values()) {
      if (el.type !== 'element') continue;
      const at = partPlacement(engine, el, T);
      if (!at) continue;
      let shown = false;
      for (const ref of modelsOf(el).models) {
        const shape = this.shape(app, ref.file);
        if (!shape) continue;
        shown = true;
        const m = modelPlacement(at, ref);
        const holder = new THREE.Group();
        holder.matrixAutoUpdate = false;
        holder.matrix.set(m[0]!, m[1]!, m[2]!, m[3]!, m[4]!, m[5]!, m[6]!, m[7]!, m[8]!, m[9]!, m[10]!, m[11]!, 0, 0, 0, 1);
        if (ref.scale) holder.matrix.scale(new THREE.Vector3(...ref.scale));
        for (const x of shape) holder.add(new THREE.Mesh(x.geo, x.mat));
        this.group.add(holder);
      }
      if (shown) continue;
      const b = simpleBody(doc, engine, el, app.copper, T);
      if (!b) continue;
      const mat = /0201|0402|0603|0805|1206|chip|c_|r_/i.test(String(el.props.Footprint ?? '')) ? light : body;
      const geo = new THREE.BoxGeometry(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
      const m = new THREE.Mesh(geo, mat);
      m.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
      this.group.add(m);
    }

    if (!this.framed) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of outline[0]!) (x0 = Math.min(x0, p.x)), (y0 = Math.min(y0, p.y)), (x1 = Math.max(x1, p.x)), (y1 = Math.max(y1, p.y));
      const cx = (x0 + x1) / 2;
      const cy = -(y0 + y1) / 2;
      const size = Math.max(x1 - x0, y1 - y0);
      this.controls.target.set(cx, cy, 0);
      this.camera.position.set(cx + size * 0.3, cy - size * 1.6, size * 1.3);
      this.camera.far = size * 20;
      this.camera.updateProjectionMatrix();
      this.controls.update();
      this.framed = true;
    }
    this.request();
  }
}
