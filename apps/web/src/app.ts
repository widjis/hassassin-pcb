/**
 * Application state: the document, its style engine, history, scene and view.
 * Every edit goes through `apply()` (→ History → ops), never by mutating the doc.
 */
import { col } from './theme/theme.ts';
import { parse, readable, REVIEW_COLOR, USER_COLORS } from './theme/palette.ts';
import { postFindingOps, reviewNow } from '@hassassin/tools';
import { settleFindingOps, hasReasons, isBroken, reasonStates, type ReasonState, type WaivedViolation,
  computeRatsnest,
  copperLayersOps,
  copperNames,
  createDoc,
  extractNetlist,
  fpKey,
  hasClipper,
  planSync,
  pinPadCheck,
  runErc,
  systemDefaults,
  boardItemsInRect,
  BOX_KINDS,
  isBoardMovable,
  mapFills,
  emptiedGroupsOps,
  freeToMove,
  groupMembers,
  groupOps,
  topGroup,
  ungroupOps,
  withGroups,
  dimensionLayout,
  dimensionPoints,
  dimensionProps,
  type DimensionProps,
  fromBase64,
  heightThrough,
  pictureBox,
  pictureData,
  pictureInfo,
  releaseAnchorsOps,
  movablePoints,
  rotateSelectionOps,
  unrouteOps,
  type UnrouteScope,
  netColorMap,
  netColorMode,
  autoNetColorOps,
  setClassColorOp,
  setNetColorModeOp,
  setNetColorOps,
  type NetColorMode,
  type SignalClass,
  alignPartsMoves,
  flipPartOps,
  lockOps,
  setLayoutGridOp,
  type AlignMode,
  copyBoardItems,
  matchingBlocks,
  pasteBoardOps,
  replicateLayoutOps,
  type BoardClip,
  rotationAbout,
  rubberbandOps,
  rubberbandPlan,
  selectionCentre,
  type RubberbandPlan,
  type BoxKind,
  arcPoints,
  type ErcViolation,
  type Netlist,
  History,
  planPours,
  refillOps,
  runDrc,
  type DrcResult,
  type Violation,
  newUid,
  parseDoc,
  querySelectorAll,
  snapToGrid,
  stringifyDoc,
  StyleEngine,
  type ApplyResult,
  type Doc,
  type DocNode,
  type Op,
  type Ratsnest,
  type Ruleset,
  type RouteSnapshot,
  type Vec2,
  throughViaOps,
  importReportMessage,
} from '@hassassin/core';
import { importKicadPcb, importKicadSchematic, type LayerInfo } from '@hassassin/kicad-import';
import { DEFAULT_LAYERS, newProject } from '@hassassin/tools';
import { buildFab, fabZip } from '@hassassin/fab';
import { withLabelsOps, attachOps, canComment, commentsContainer, commentThreads, CommentView, newThreadOps, replyOps, type CommentPlace, type ThreadState } from '@hassassin/core';
import { ensureComments, opsAllowed, type SyncClient, type SyncTarget } from '@hassassin/sync';
import { layerColor, layerCss, type RGBA } from './render/colors.ts';
import { GLRenderer, screenToWorld, worldToScreen, type View } from './render/gl.ts';
import { HOLES, highlightTris, netColorTris, SceneCache } from './render/scene.ts';
import { RouteTool } from './tools/route.ts';
import { DrawTool } from './tools/draw.ts';
import { MeasureTool } from './tools/measure.ts';
import type { DrcReply, DrcRequest } from './drcWorker.ts';
import { circle, polyline } from './render/geometry.ts';
import { library } from './library.ts';

export type Inspected = { kind: 'node'; uid: string } | { kind: 'ruleset'; id: string } | { kind: 'none' };
export type Mode = 'select' | 'route' | 'draw' | 'measure';
type Event = 'opened' | 'parts' | 'doc' | 'change' | 'selection' | 'layers' | 'rules' | 'query' | 'view' | 'inspect' | 'mode' | 'status' | 'drc' | 'space' | 'sheet' | 'collab' | 'presence' | 'comments';
export type Space = 'layout' | 'schematic';

/** Up to this many open connections, each is drawn large enough to be found on a routed board. */
const FEW_OPEN = 25;

const DEFAULT_HIDDEN = new Set(['paste', 'mask', 'adhesive', 'courtyard', 'fab', 'user']);
const DELETABLE = new Set(['element', 'via', 'trace', 'line', 'arc', 'circle', 'polygon', 'rectangle', 'text', 'dimension', 'image', 'fill', 'zone']);

interface MoveState {
  start: Vec2;
  key: string;
  last: Vec2;
  items: { uid: string; rules: Record<string, Vec2 | Vec2[]>; fills?: unknown }[];
  /** A dimension dragged alone: its line or its text moves, not what it measures. */
  dim?: string;
  dim0?: DimensionProps;
  /** Traces that follow the moved parts and vias (P2). */
  rubber: RubberbandPlan;
  /** Uids whose copper is checked for shorts while dragging. */
  watch: Set<string>;
  checked: number;
}

export class App {
  doc: Doc | null = null;
  engine: StyleEngine | null = null;
  history: History | null = null;
  layers: LayerInfo[] = [];
  copper: string[] = [];
  scene: SceneCache | null = null;
  ratsnest: Ratsnest = { lines: [], nets: [], unroutedNets: 0 };
  drc: DrcResult | null = null;
  erc: { violations: ErcViolation[]; waived: WaivedViolation[]; netlist: Netlist } | null = null;
  space: Space = 'layout';
  /** Live collaboration session, when the project is opened from a server. */
  collab: SyncClient | null = null;
  /** Id and key of the project on the server, for links to what the server keeps of it. */
  projectAuth: () => { id: string; token: string } | null = () => null;
  /** Next canvas click places a comment. */
  commentMode = false;
  /** Opens the comment box for objects (set by main). */
  /** Show a comment thread in its panel and on the canvas. */
  openComment: ((c: DocNode) => void) | null = null;
  /** Reasons for a position that no longer hold (docs/10, E4). */
  brokenReasons: ReasonState[] = [];
  commentOn: ((uids: string[], screen: { x: number; y: number }) => void) | null = null;
  focusedComment: string | null = null;
  focusedViolation: string | null = null;
  private drcTimer = 0;
  /** DRC runs in a Web Worker (P12); one run at a time, asked again when the board changed meanwhile. */
  private drcWorker: Worker | null | undefined;
  private drcJob: { seq: number; version: number } | null = null;
  private drcAgain = false;
  private drcSeq = 0;
  visible = new Set<string>();
  selection = new Set<string>();
  queryMatches = new Set<string>();
  netHighlight = new Set<string>();
  queryError: string | null = null;
  inspected: Inspected = { kind: 'none' };
  view: View = { cx: 0, cy: 0, scale: 10, flipped: false };
  mode: Mode = 'select';
  activeLayer = 'F.Cu';
  /** The Autoroute button's own run is going on. */
  autorouting = false;
  hoverUid: string | null = null;
  cursor: Vec2 = { x: 0, y: 0 };
  message = '';
  stats: Record<string, number> = {};
  fileName = '';
  /** Send a message to the agent as the user (set by the Agent tab; used by the AI Full wizard, A14). */
  agentStart: ((prompt: string) => void) | null = null;
  /** Asks the agent to work on comment threads (set by the Agent panel). */
  /** Ask the agent for the review before export (docs/10, E7). */
  agentReview: (() => void) | null = null;
  agentComments: ((uids: string[]) => void) | null = null;
  dirty = false;
  readonly route: RouteTool;
  /** Drawing tools on the board (P6). */
  readonly drawing: DrawTool;
  /** The measure tool, and the clearance readout of two selected objects (P7). */
  readonly measure: MeasureTool;

  private listeners = new Map<Event, Set<() => void>>();
  private frame = 0;
  /** Counts document changes (caches keyed on the board, e.g. the route tool's obstacles, use it). */
  docVersion = 0;
  /** Copper layers with a live autorouter preview drawn (P4); empty when none. */
  private livePreview: string[] = [];
  private move: MoveState | null = null;
  readonly renderer: GLRenderer;

  readonly glCanvas: HTMLCanvasElement;
  readonly overlay: HTMLCanvasElement;

  constructor(glCanvas: HTMLCanvasElement, overlay: HTMLCanvasElement) {
    this.glCanvas = glCanvas;
    this.overlay = overlay;
    this.renderer = new GLRenderer(glCanvas);
    this.route = new RouteTool(this);
    this.drawing = new DrawTool(this);
    this.measure = new MeasureTool(this);
    new ResizeObserver(() => {
      this.holdView();
      this.requestRender();
    }).observe(glCanvas);
  }

  /** Where the canvas was on the page when the view was last set for it. */
  private viewRect: { left: number; top: number; w: number; h: number } | null = null;

  /**
   * Keep the board where it is on the screen when a panel opens or closes beside it. Without this the click
   * that selects a thin line opens the inspector, the board moves from under the pointer, and the release of
   * the button lands on nothing.
   */
  holdView(): void {
    const b = this.glCanvas.getBoundingClientRect();
    if (!b.width || !b.height) return; // hidden: the schematic or 3D is in front
    const now = { left: b.left, top: b.top, w: b.width, h: b.height };
    const old = this.viewRect;
    this.viewRect = now;
    if (!old) return;
    const dx = (now.left + now.w / 2 - old.left - old.w / 2) / this.view.scale;
    this.view.cx += this.view.flipped ? -dx : dx;
    this.view.cy += (now.top + now.h / 2 - old.top - old.h / 2) / this.view.scale;
    if (dx) this.emit('view');
  }

  on(ev: Event, fn: () => void): void {
    let s = this.listeners.get(ev);
    if (!s) this.listeners.set(ev, (s = new Set()));
    s.add(fn);
  }
  emit(ev: Event): void {
    this.listeners.get(ev)?.forEach((f) => f());
  }
  say(msg: string): void {
    this.message = msg;
    this.emit('status');
  }

  node(uid: string): DocNode | undefined {
    return this.doc?.nodes.get(uid);
  }

  // ---------- loading & saving ----------
  /** Open several files at once: a board and/or schematics (first .kicad_sch named like the board is the root). */
  loadProject(files: { name: string; text: string }[]): void {
    const pcb = files.find((f) => /\.kicad_pcb$/i.test(f.name));
    const hpcb = files.find((f) => /\.hpcb$/i.test(f.name));
    const schs = files.filter((f) => /\.kicad_sch$/i.test(f.name));
    if (hpcb) return this.load(hpcb.text, hpcb.name);
    let doc: Doc;
    let layers: LayerInfo[];
    let stats: Record<string, number> = {};
    let name = 'project';
    let warnings: string[] = [];
    if (pcb) {
      const res = importKicadPcb(pcb.text, pcb.name);
      doc = res.doc;
      layers = res.layers;
      stats = res.stats;
      warnings = res.warnings.map((w) => w.message);
      name = pcb.name.replace(/\.kicad_pcb$/i, '');
    } else {
      doc = createDoc(systemDefaults());
      layers = DEFAULT_LAYERS;
      doc.meta.layers = layers;
    }
    if (schs.length) {
      const map: Record<string, string> = {};
      for (const f of schs) map[f.name] = f.text;
      const referenced = new Set<string>();
      for (const f of schs) for (const m of f.text.matchAll(/\(property "Sheet ?file" "([^"]+)"/g)) referenced.add(m[1]!.split('/').pop()!);
      const root = schs.find((f) => pcb && f.name === pcb.name.replace(/\.kicad_pcb$/i, '.kicad_sch')) ?? schs.find((f) => !referenced.has(f.name)) ?? schs[0]!;
      const r = importKicadSchematic({ files: map, root: root.name }, doc);
      warnings.push(...r.warnings);
      if (!pcb) name = root.name.replace(/\.kicad_sch$/i, '');
    }
    const left = importReportMessage(doc, 6);
    if (left) warnings.unshift(left);
    this.setDoc(doc, layers, name, stats);
    if (schs.length && !pcb) this.setSpace('schematic');
    if (warnings.length) this.say(warnings.join(' · '));
  }

  /** A new project with 2, 4, 6 or 8 copper layers. */
  newProject(copper = 2): void {
    const { doc, layers } = newProject('untitled', copper);
    this.setDoc(doc, layers, 'untitled', {});
    this.setSpace('schematic');
    this.say('New project: add parts with A, draw wires with W, then “Update PCB”.');
  }

  setSpace(space: Space): void {
    if (this.space === space) return;
    this.space = space;
    if (space === 'schematic') this.route.cancel();
    this.emit('space');
    this.requestRender();
  }

  /** Push the schematic into the board as one undo step (footprints come from the library). */
  async syncToPcb(): Promise<void> {
    if (!this.doc || !this.engine) return;
    const doc = this.doc;
    if (![...doc.nodes.values()].some((n) => n.type === 'sheet')) return this.say('There is no schematic to update from.');
    const names = [...doc.nodes.values()].filter((n) => n.type === 'symbol' && !n.props.power && n.props.Footprint).map((n) => String(n.props.Footprint));
    this.say('Updating board…');
    const resolveFootprint = await library.resolver(doc, names);
    if (this.doc !== doc || !this.engine) return;
    const nl = extractNetlist(doc, this.engine);
    const { ops, report } = planSync(doc, this.engine, nl, { resolveFootprint, copper: this.copper });
    if (!ops.length) return this.say('The board already matches the schematic.');
    const keep: Op[] = [];
    for (const n of new Set(names)) {
      const fp = resolveFootprint(n);
      if (fp && fp.source !== 'generic' && !doc.meta[fpKey(n)]) keep.push({ op: 'setMeta', key: fpKey(n), value: { ...fp, name: n } });
    }
    this.apply('Update PCB from schematic', [...keep, ...ops]);
    const parts = [
      report.componentsAdded.length && `${report.componentsAdded.length} part(s) added`,
      report.footprintsChanged.length && `${report.footprintsChanged.length} footprint(s) replaced`,
      report.footprintsMissing.length && `${report.footprintsMissing.length} footprint(s) not found (placeholders)`,
      report.propChanges && `${report.propChanges} propert${report.propChanges === 1 ? 'y' : 'ies'} copied`,
      report.padChanges && `${report.padChanges} pad net(s) changed`,
      report.netsRenamed.length && `${report.netsRenamed.length} net(s) renamed`,
      report.netsCreated.length && `${report.netsCreated.length} net(s) created`,
      report.netsRemoved.length && `${report.netsRemoved.length} empty net(s) removed`,
      report.onlyOnPcb.length && `${report.onlyOnPcb.length} board-only part(s) kept (${report.onlyOnPcb.slice(0, 4).join(', ')})`,
    ].filter(Boolean);
    // Pin ↔ pad check (S20): the details are in Review (ERC).
    const pp = pinPadCheck(doc, { resolve: resolveFootprint });
    if (pp.length) parts.push(`pins and pads differ on ${pp.map((f) => f.ref).slice(0, 4).join(', ')}${pp.length > 4 ? ' …' : ''} (see Review)`);
    this.say(`Board updated: ${parts.join(' · ')}.`);
  }

  load(text: string, fileName: string): void {
    let doc: Doc;
    let layers: LayerInfo[];
    let stats: Record<string, number> = {};
    const warnings: string[] = [];
    if (/\.hpcb$/i.test(fileName) || text.trimStart().startsWith('{')) {
      doc = parseDoc(text);
      layers = (doc.meta.layers as LayerInfo[]) ?? [];
    } else {
      const res = importKicadPcb(text, fileName);
      doc = res.doc;
      layers = res.layers;
      stats = res.stats;
      const left = importReportMessage(doc, 6);
      warnings.push(...(left ? [left] : []), ...res.warnings.map((w) => w.message));
    }
    this.setDoc(doc, layers, fileName.replace(/\.(kicad_pcb|hpcb)$/i, ''), stats);
    if (warnings.length) this.say(warnings.join(' · '));
  }

  /** Swap in a new copy of the document (from the server) without resetting the view. */
  replaceDoc(doc: Doc, name?: string): void {
    const layers = (doc.meta.layers as LayerInfo[] | undefined) ?? this.layers;
    this.setDoc(doc, layers.length ? layers : DEFAULT_LAYERS, name ?? this.fileName, this.stats, true);
  }

  /** The adapter the collaboration client uses to read and update this app. */
  syncTarget(): SyncTarget {
    return {
      doc: () => this.doc!,
      history: () => this.history!,
      replace: (d) => this.replaceDoc(d),
      changed: (res) => this.applyChange(res, true),
    };
  }

  private setDoc(doc: Doc, layers: LayerInfo[], name: string, stats: Record<string, number>, keepView = false): void {
    // A project opened or created here (not a copy from the server): listeners leave the previous project
    // first, before this document takes the old one's place, and then open this one on the local server.
    if (!keepView) this.emit('opened');
    const keep = keepView && this.doc ? { view: { ...this.view }, space: this.space, visible: new Set(this.visible), selection: [...this.selection] } : null;
    // As the server keeps it, so an opened document and its local project (D1) are the same from the start.
    ensureComments(doc);
    this.doc = doc;
    this.layers = layers;
    this.copper = layers.filter((l) => l.kind === 'copper').map((l) => l.name);
    this.activeLayer = this.copper[0] ?? 'F.Cu';
    this.fileName = name;
    this.stats = stats;
    this.visible = new Set([...layers.filter((l) => !DEFAULT_HIDDEN.has(l.kind)).map((l) => l.name), HOLES]);
    this.selection.clear();
    this.queryMatches.clear();
    this.netHighlight.clear();
    this.inspected = { kind: 'none' };
    this.mode = 'select';
    this.space = [...doc.nodes.values()].some((n) => n.type === 'layout') ? 'layout' : 'schematic';
    this.route.cancel();
    this.docVersion++;
    this.engine = new StyleEngine(doc);
    this.history = new History(doc);
    this.history.onChange((res, kind) => kind !== 'remote' && this.applyChange(res, false));
    this.scene = new SceneCache(doc, this.engine, this.copper);
    if (keep) {
      this.view = keep.view;
      this.space = keep.space;
      this.visible = keep.visible;
      for (const u of keep.selection) if (doc.nodes.has(u)) this.selection.add(u);
    }
    this.uploadLayers(true);
    this.updateRatsnest();
    this.drc = null;
    this.runDrcSoon(50);
    this.dirty = false;
    if (!keep) this.fit();
    this.emit('doc');
    this.emit('mode');
    this.emit('comments');
  }

  serialize(): string {
    if (!this.doc) throw new Error('No document');
    return stringifyDoc(this.doc);
  }

  // ---------- editing ----------
  apply(label: string, ops: Op[], mergeKey?: string): boolean {
    if (!this.history || !ops.length || !this.doc) return false;
    if (this.collab) {
      const why = opsAllowed(this.collab.role, this.doc, ops);
      if (why) {
        this.say(why);
        return false;
      }
    }
    try {
      this.history.apply(label, this.engine ? withLabelsOps(this.doc, this.engine, this.copper, ops) : ops, mergeKey);
      return true;
    } catch (e) {
      this.say(`Could not ${label.toLowerCase()}: ${(e as Error).message}`);
      return false;
    }
  }

  undo(): void {
    const e = this.history?.undo();
    this.say(e ? `Undid: ${e.label}` : 'Nothing to undo');
  }
  redo(): void {
    const e = this.history?.redo();
    this.say(e ? `Redid: ${e.label}` : 'Nothing to redo');
  }

  /** React to a document change (local edit, or `remote` from collaborators). */
  applyChange(res: ApplyResult, remote: boolean): void {
    if (!this.doc || !this.engine || !this.scene) return;
    this.docVersion++;
    if (remote && this.move) this.endMove();
    this.engine.recompute();
    if (this.layersChanged()) this.scene.setCopper(this.copper);
    else if (res.global) this.scene.rebuildAll();
    else this.scene.update(res.touched);
    for (const u of [...this.selection]) if (!this.doc.nodes.has(u)) this.selection.delete(u);
    if (this.inspected.kind === 'node' && !this.doc.nodes.has(this.inspected.uid)) this.inspected = { kind: 'none' };
    this.uploadLayers(false);
    this.updateRatsnest();
    this.runDrcSoon();
    if (this.queryText) this.runQuery(this.queryText);
    if (!this.collab || this.collab.project?.local || this.collab.project?.disk?.file) this.dirty = true;
    this.emit('change');
    if ([...res.touched].some((u) => this.doc!.nodes.get(u)?.type === 'comment') || res.global) this.emit('comments');
    if (res.global) this.emit('rules');
    this.emit('inspect');
  }

  /** Take the board's layers from the document again when an edit (here, an undo, or someone else) changed them (K5). */
  private layersChanged(): boolean {
    const now = this.doc?.meta.layers as LayerInfo[] | undefined;
    if (!now?.length || now === this.layers) return false;
    const had = new Set(this.layers.map((l) => l.name));
    if (now.length === had.size && now.every((l) => had.has(l.name))) return ((this.layers = now), false);
    this.layers = now;
    this.copper = now.filter((l) => l.kind === 'copper').map((l) => l.name);
    for (const l of now) if (!had.has(l.name) && !DEFAULT_HIDDEN.has(l.kind)) this.visible.add(l.name);
    for (const l of had) if (!now.some((x) => x.name === l)) this.visible.delete(l);
    if (!this.copper.includes(this.activeLayer)) {
      this.route.cancel();
      this.activeLayer = this.copper[0] ?? 'F.Cu';
    }
    this.emit('layers');
    this.emit('mode');
    return true;
  }

  /** Change the number of copper layers (K5). Refused, with what is in the way, while a layer that goes is used. */
  setCopperLayers(count: number): boolean {
    if (!this.doc || !this.engine || count === this.copper.length) return false;
    const r = copperLayersOps(this.doc, this.engine, this.layers, copperNames(count));
    if (r.held.length) return (this.say(`${r.held.join('; ')}. Move or remove it first; the layers stay as they are.`), false);
    const limits = this.doc.meta.agentLimits as Record<string, unknown> | undefined;
    // The person decided: the agent's limit on layers is this number now.
    if (limits?.layers) r.ops.push({ op: 'setMeta', key: 'agentLimits', value: { ...limits, layers: count } });
    const key = newUid('layers');
    if (!this.apply(`${count} copper layers`, r.ops, key)) return false;
    if (r.refill && this.poursFilled()) this.refillPours({ mergeKey: key, quiet: true });
    this.history?.seal();
    this.say(`The board has ${count} copper layers now.${r.added.length ? ` New: ${r.added.join(', ')}.` : ''}`);
    return true;
  }

  private uploadLayers(force: boolean): void {
    if (!this.scene) return;
    const { layers, changed } = this.scene.layers();
    if (!changed && !force) return;
    this.renderer.clearLayers();
    this.netColorKeys = [];
    for (const [k, v] of layers) this.renderer.setLayer(k, v);
    this.refreshHighlights();
    this.refreshNetColors(force);
  }

  // ---------- copper coloured by net (P17) ----------
  /** Batches of net-coloured copper: key, copper layer and colour. */
  private netColorKeys: { key: string; layer: string; color: string }[] = [];
  private netColorTimer = 0;
  /** Net name → colour, for the ratsnest. */
  netColors = new Map<string, string>();

  setNetColorMode(mode: NetColorMode): void {
    if (!this.doc) return;
    this.apply('Net colour mode', [setNetColorModeOp(mode)]);
    this.refreshNetColors(true);
  }

  setNetColor(net: string, color: string | null): void {
    if (!this.doc) return;
    this.apply(color ? `Colour ${net}` : `Clear colour of ${net}`, setNetColorOps(this.doc, net, color));
    this.refreshNetColors(true);
  }

  setClassColor(cls: SignalClass, color: string | null): void {
    if (!this.doc) return;
    this.apply(`Colour class ${cls}`, [setClassColorOp(this.doc, cls, color)]);
    this.refreshNetColors(true);
  }

  /** "Colour every net": palette colours for the nets with none; the copper shows them (P17). */
  colourEveryNet(): void {
    if (!this.doc) return;
    const ops = autoNetColorOps(this.doc);
    if (netColorMode(this.doc) !== 'net') ops.push(setNetColorModeOp('net'));
    if (!ops.length) return this.say('Every net has a colour already.');
    this.apply('Colour every net', ops);
    this.refreshNetColors(true);
  }

  /** Rebuild the net-coloured copper (soon, unless `now`): after edits it waits a moment, so drags stay quick. */
  refreshNetColors(now = false): void {
    clearTimeout(this.netColorTimer);
    if (!now) {
      this.netColorTimer = window.setTimeout(() => this.refreshNetColors(true), 120);
      return;
    }
    if (!this.doc || !this.engine) return;
    for (const k of this.netColorKeys) this.renderer.setLayer(k.key, new Float32Array());
    this.netColorKeys = [];
    const mode = netColorMode(this.doc);
    this.netColors = mode === 'layer' ? new Map() : netColorMap(this.doc);
    if (mode === 'net') {
      for (const [k, tris] of netColorTris(this.doc, this.engine, this.copper, this.netColors)) {
        const [layer, color] = k.split('|') as [string, string];
        const key = `__nc:${k}`;
        this.renderer.setLayer(key, new Float32Array(tris));
        this.netColorKeys.push({ key, layer, color });
      }
    }
    this.requestRender();
  }

  private updateRatsnest(): void {
    if (!this.doc || !this.engine) return;
    this.ratsnest = computeRatsnest(this.doc, this.engine, this.copper);
    this.requestRender();
  }

  /** World bounding box of an object (components: all their shapes). */
  boxFor(uid: string): { minX: number; minY: number; maxX: number; maxY: number } | null {
    if (!this.scene || !this.doc) return null;
    const want = new Set<string>([uid]);
    const n = this.doc.nodes.get(uid);
    if (n?.type === 'element') for (const c of n.children) want.add(c);
    let b: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
    for (const pk of this.scene.pick) {
      if (!want.has(pk.uid)) continue;
      b = b ? { minX: Math.min(b.minX, pk.box.minX), minY: Math.min(b.minY, pk.box.minY), maxX: Math.max(b.maxX, pk.box.maxX), maxY: Math.max(b.maxY, pk.box.maxY) } : { ...pk.box };
    }
    return b;
  }

  /** Comment thread whose pin is under the screen point, if any. */
  commentAt(space: Space, sheet: string | undefined, sx: number, sy: number, toScreen: (p: Vec2) => Vec2): DocNode | null {
    for (const c of this.comments()) {
      const at = c.props.resolved ? undefined : this.commentPlace(c, space, sheet);
      if (!at) continue;
      const q = toScreen(at);
      if (Math.hypot(q.x + 9 - sx, q.y - 9 - sy) < 12) return c;
    }
    return null;
  }

  // ---------- comments ----------
  comments(): DocNode[] {
    return this.doc ? commentThreads(this.doc) : [];
  }

  private commentCache: { version: number; doc: Doc; view: CommentView; states: Map<string, ThreadState> } | null = null;
  private commentsNow() {
    if (!this.doc || !this.engine) return null;
    if (this.commentCache?.version !== this.docVersion || this.commentCache.doc !== this.doc) this.commentCache = { version: this.docVersion, doc: this.doc, view: new CommentView(this.doc, this.engine, this.copper), states: new Map() };
    return this.commentCache;
  }
  /** Names and places of commented objects in the document as it is now. */
  commentView(): CommentView | null {
    return this.commentsNow()?.view ?? null;
  }
  commentState(c: DocNode): ThreadState {
    const now = this.commentsNow();
    if (!now) return { places: [], attached: 'point', objects: [], gone: [] };
    let s = now.states.get(c.uid);
    if (!s) now.states.set(c.uid, (s = now.view.state(c)));
    return s;
  }
  commentPlace(c: DocNode, space: Space, sheet?: string): CommentPlace | undefined {
    return this.commentState(c).places.find((p) => p.space === space && (space !== 'schematic' || p.sheet === sheet));
  }

  /** What someone writes here carries their name, and that they may only comment when that is so. */
  private commentText(text: string, author: string, color: string) {
    return { text, author, color, role: this.collab?.role === 'comment' ? ('comment' as const) : ('edit' as const) };
  }

  addComment(at: CommentPlace & { w?: number; h?: number }, uids: string[], text: string, author: string, color: string, blocking = false): void {
    if (!this.doc || !commentsContainer(this.doc)) return this.say('Comments need the local server (pnpm run server).');
    const view = this.commentView()!;
    const anchors = uids.map((u) => this.node(u)).filter(canComment).map((n) => view.anchor(n, at));
    const t = newThreadOps(this.doc, at, anchors, { ...this.commentText(text, author, color), blocking });
    if (this.apply('Comment', t.ops)) this.focusedComment = t.uid;
    this.emit('comments');
  }

  /** Let a thread hold on to the selected objects from now on. */
  attachComment(c: DocNode): void {
    const view = this.commentView();
    const nodes = [...this.selection].map((u) => this.node(u)).filter(canComment);
    if (!view || !nodes.length) return this.say('Select the object the comment is about first.');
    const probe: DocNode = { ...c, data: { anchors: nodes.map((n) => view.anchor(n)) }, props: { ...c.props, space: this.space === 'schematic' ? 'schematic' : 'layout' } };
    const at = view.state(probe).places[0];
    if (at && this.apply('Attach comment', attachOps(c, at, nodes.map((n) => view.anchor(n))))) this.say(`The comment is on ${nodes.map((n) => view.describe(n)).join(', ')} now.`);
  }

  /** Look through the design and put what is found on it as comments, once each. */
  reviewDesign(): { found: number; posted: number; open: number; settled: number; notLookedAt: string[] } | null {
    if (!this.doc || !this.engine) return null;
    if (!commentsContainer(this.doc)) return (this.say('Comments need the local server (pnpm run server).'), null);
    const p = { doc: this.doc, engine: this.engine, copper: this.copper };
    const { states, notLookedAt } = reviewNow(p);
    const { ops, threads } = postFindingOps(p, states, { text: '', author: 'Design review', color: REVIEW_COLOR });
    if (ops.length) this.apply('Findings of the review', ops);
    this.emit('comments');
    const count = (s: string) => states.filter((x) => x.state === s).length;
    return { found: states.length, posted: threads.length, open: count('open'), settled: count('settled'), notLookedAt };
  }

  reply(threadUid: string, text: string, author: string, color: string): void {
    const t = this.node(threadUid);
    if (!t) return;
    // Someone answered the agent's answer: the thread is open again.
    const again: Op[] = t.props.answered ? [{ op: 'setProp', uid: t.uid, key: 'answered', value: null }] : [];
    this.apply('Reply', [...replyOps(t, this.commentText(text, author, color)).ops, ...again]);
  }

  setCommentProp(uid: string, key: string, value: string | boolean | null): void {
    const t = this.node(uid);
    // A settled finding stays away until its objects change from what they are now (docs/10, E7).
    const settle = key === 'resolved' && value && t && this.collab?.role !== 'comment' ? settleFindingOps(this.doc!, t) : [];
    this.apply(key === 'resolved' ? (value ? 'Resolve comment' : 'Reopen comment') : 'Edit comment', [{ op: 'setProp', uid, key, value }, ...settle]);
  }

  // ---------- checks, pours, fabrication ----------
  runDrcSoon(delay = 400): void {
    clearTimeout(this.drcTimer);
    this.drcTimer = window.setTimeout(() => {
      if (this.move) return this.runDrcSoon(delay);
      this.runDrcNow();
    }, delay);
  }

  runDrcNow(): void {
    if (!this.doc || !this.engine) return;
    const hasSch = [...this.doc.nodes.values()].some((n) => n.type === 'sheet');
    this.erc = hasSch ? runErc(this.doc, this.engine) : null;
    const worker = this.drcWorkerOf();
    if (!worker) return this.setDrc(runDrc(this.doc, this.engine, this.copper, { ratsnest: this.ratsnest }));
    // The schematic check is shown at once; the board check follows from the worker.
    this.emit('drc');
    if (this.drcJob) return void (this.drcAgain = true);
    this.drcJob = { seq: ++this.drcSeq, version: this.docVersion };
    worker.postMessage({ seq: this.drcJob.seq, doc: stringifyDoc(this.doc), copper: this.copper } satisfies DrcRequest);
  }

  private drcWorkerOf(): Worker | null {
    if (this.drcWorker !== undefined) return this.drcWorker;
    try {
      const w = new Worker(new URL('./drcWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<DrcReply>) => this.onDrcReply(e.data);
      w.onerror = () => {
        // No worker after all: check on the main thread from now on.
        w.terminate();
        this.drcWorker = null;
        this.drcJob = null;
        this.runDrcNow();
      };
      this.drcWorker = w;
    } catch {
      this.drcWorker = null;
    }
    return this.drcWorker;
  }

  private onDrcReply(m: DrcReply): void {
    const job = this.drcJob;
    if (!job || m.seq !== job.seq) return;
    this.drcJob = null;
    // The board changed while it was checked: check the new one (the old result would point at old copper).
    if (this.drcAgain || job.version !== this.docVersion) {
      this.drcAgain = false;
      return this.runDrcNow();
    }
    if ('error' in m) {
      this.say(`Design rule check failed: ${m.error}`);
      if (this.doc && this.engine) this.setDrc(runDrc(this.doc, this.engine, this.copper, { ratsnest: this.ratsnest }));
      return;
    }
    this.setDrc(m.result);
  }

  private setDrc(r: DrcResult): void {
    this.drc = r;
    this.checkReasons();
    if (this.focusedViolation && !r.violations.some((v) => v.id === this.focusedViolation) && !this.erc?.violations.some((v) => v.id === this.focusedViolation)) this.focusedViolation = null;
    this.emit('drc');
    this.requestRender();
  }

  /** Measure the reasons for positions again, and say it when a change broke one. */
  private checkReasons(): void {
    const had = this.reasonsOfDoc === this.doc ? new Set(this.brokenReasons.map((s) => s.reason.id)) : null;
    this.brokenReasons = this.doc && this.engine && hasReasons(this.doc) ? reasonStates(this.doc, this.engine, this.copper).filter(isBroken) : [];
    this.reasonsOfDoc = this.doc;
    const now = had ? this.brokenReasons.filter((s) => !had.has(s.reason.id)) : [];
    if (now.length) this.say(`${now[0]!.el.name} no longer stands where its reason wants it: ${now[0]!.reason.text}${now.length > 1 ? ` (and ${now.length - 1} more, see Review)` : ''}`);
  }
  private reasonsOfDoc: Doc | null = null;

  /** Create pours requested by net rules, then refill every pour — one undo step. */
  /**
   * Fill the copper pours again. With `mergeKey` the refill joins the undo step that key belongs to (the
   * autorouter refills in its own step); `quiet` leaves the status line to the caller. Returns the number
   * of pours.
   */
  refillPours(opts: { mergeKey?: string; quiet?: boolean } = {}): number {
    if (!this.doc || !this.engine) return 0;
    if (!hasClipper()) return (this.say('The geometry engine is still loading; try again in a moment.'), 0);
    const key = opts.mergeKey ?? newUid('pour');
    const plan = planPours(this.doc, this.engine, this.copper);
    if (plan.length) this.apply('Refill pours', plan, key);
    const { ops, ms, pours } = refillOps(this.doc, this.engine, this.copper);
    if (!pours) {
      this.history?.seal();
      if (!opts.quiet) this.say('No pours yet. Select a net and set its “Pour layers” rule (e.g. F.Cu B.Cu), then refill.');
      return 0;
    }
    if (!this.apply('Refill pours', ops, key)) return 0;
    this.history?.seal();
    if (!opts.quiet) this.say(`Refilled ${pours} pour${pours > 1 ? 's' : ''} in ${Math.round(ms)} ms.`);
    return pours;
  }

  /** Whether some pour holds copper (edits refill then; unfilled pours stay unfilled until B, as KiCad). */
  poursFilled(): boolean {
    if (!this.doc) return false;
    for (const n of this.doc.nodes.values()) if (n.type === 'fill' && Object.values((n.data?.fills ?? {}) as Record<string, unknown[]>).some((l) => l.length)) return true;
    return false;
  }

  /**
   * Take the copper out of the pours, keeping their outlines and rules (KiCad "Unfill All Zones" Ctrl+B,
   * EAGLE RIPUP @): the selected pours, or every pour when none is selected. B fills them again.
   */
  unfillPours(): number {
    if (!this.doc) return 0;
    const all = [...this.doc.nodes.values()].filter((n) => n.type === 'fill');
    const sel = all.filter((n) => this.selection.has(n.uid));
    const pick = (sel.length ? sel : all).filter((n) => Object.values((n.data?.fills ?? {}) as Record<string, unknown[]>).some((l) => l.length));
    if (!pick.length) return (this.say(all.length ? 'The pours are already unfilled. B fills them.' : 'No pours on the board.'), 0);
    // Refused (a view-only link, say): apply has said why; do not claim it was done.
    if (!this.apply('Unfill pours', pick.map((n) => ({ op: 'setData', uid: n.uid, key: 'fills', value: {} }) as Op))) return 0;
    this.history?.seal();
    this.say(`Unfilled ${pick.length} pour${pick.length > 1 ? 's' : ''}${sel.length ? ' (selected)' : ''}; outlines kept. B fills them again.`);
    return pick.length;
  }

  /** Make blind, buried and micro vias go through the whole board (K2): one undo step with the pours. */
  convertVias(uids: string[]): void {
    const key = newUid('vias');
    if (!uids.length || !this.apply(`Make ${uids.length} via${uids.length === 1 ? '' : 's'} through`, throughViaOps(uids, this.copper), key)) return;
    if (this.poursFilled()) this.refillPours({ mergeKey: key, quiet: true });
    this.history?.seal();
    this.say(`${uids.length} via${uids.length === 1 ? ' goes' : 's go'} through the whole board now. Review shows what the holes hit.`);
  }

  exportFab(): { blob: Blob; name: string; notes: string[] } | null {
    if (!this.doc || !this.engine) return null;
    const r = buildFab(this.doc, this.engine, this.layers.map((l) => l.name), this.fileName || 'board');
    const bytes = fabZip(r);
    return { blob: new Blob([bytes as BlobPart], { type: 'application/zip' }), name: `${this.fileName || 'board'}-fab.zip`, notes: r.notes };
  }

  focusViolation(v: Violation): void {
    this.focusedViolation = v.id;
    this.view.cx = v.at.x;
    this.view.cy = v.at.y;
    this.view.scale = Math.max(this.view.scale, 40);
    this.select(v.uids.filter((u) => this.doc?.nodes.has(u)));
    this.focusedViolation = v.id;
    this.emit('view');
    this.emit('drc');
    this.requestRender();
  }

  /** Select something and bring it to the middle of the board. */
  showOnBoard(uids: string[], at?: Vec2): void {
    const found = uids.filter((u) => this.doc?.nodes.has(u));
    const p = at ?? (this.engine?.get(found[0] ?? '', 'position')?.value as Vec2 | undefined);
    this.setSpace('layout');
    if (p) {
      this.view.cx = p.x;
      this.view.cy = p.y;
      this.view.scale = Math.max(this.view.scale, 20);
    }
    this.select(found);
    this.emit('view');
    this.requestRender();
  }

  /** Apply a change to the project rulesets as one undoable step. */
  updateRulesets(label: string, mutate: (rulesets: Ruleset[]) => void): void {
    if (!this.doc) return;
    const next = structuredClone(this.doc.rulesets);
    mutate(next);
    this.apply(label, [{ op: 'setRulesets', rulesets: next }]);
  }

  gridStep(): number {
    const v = this.doc ? this.engine?.get(this.doc.rootId, 'gridSpacing')?.value : undefined;
    return typeof v === 'number' && v > 0 ? v : 0.5;
  }

  movable(uid: string): boolean {
    const n = this.node(uid);
    return !!n && !!this.doc && isBoardMovable(this.doc, n);
  }

  beginMove(world: Vec2, key?: string): void {
    if (!this.doc) return;
    const items: MoveState['items'] = [];
    for (const uid of freeToMove(this.doc, [...this.selection])) {
      const n = this.doc.nodes.get(uid);
      if (!n || !isBoardMovable(this.doc, n)) continue;
      const rules = movablePoints(this.engine!, n);
      if (Object.keys(rules).length) items.push({ uid, rules, ...(n.type === 'fill' && n.data?.fills ? { fills: structuredClone(n.data.fills) } : {}) });
    }
    if (!items.length) {
      if ([...this.selection].some((u) => topGroup(this.doc!, u) && this.movable(u))) this.say('Something in this group is locked, so the group stays (K unlocks).');
      return;
    }
    const only = items.length === 1 && !key ? this.node(items[0]!.uid) : undefined;
    const dim = only?.type === 'dimension' && dimensionProps(only).kind !== 'center' ? only.uid : undefined;
    // Rubber-banding (P2): traces on the pads of moved parts / on moved vias follow; traces in the
    // selection move with it.
    const moved = items.filter((it) => ['element', 'via'].includes(this.node(it.uid)!.type)).map((it) => it.uid);
    const skip = new Set(items.filter((it) => this.node(it.uid)!.type === 'trace').map((it) => it.uid));
    const rubber = rubberbandPlan(this.doc, this.engine!, this.copper, moved, skip);
    const watch = new Set([...items.map((it) => it.uid), ...rubber.items.map((r) => r.uid)]);
    for (const it of items) for (const c of this.node(it.uid)!.children) watch.add(c);
    this.move = { ...(dim ? { dim, dim0: dimensionProps(only!) } : {}), start: world, last: { x: 0, y: 0 }, key: key ?? newUid('mv'), items, rubber, watch, checked: 0 };
    this.moveClash = false;
  }

  get moving(): boolean {
    return !!this.move;
  }

  dragMove(world: Vec2, snap: boolean): void {
    const m = this.move;
    if (!m) return;
    let d = { x: world.x - m.start.x, y: world.y - m.start.y };
    if (snap) d = snapToGrid(d, this.gridStep());
    if (d.x === m.last.x && d.y === m.last.y) return;
    m.last = d;
    if (m.dim) return this.dragDimension(m.dim, m.dim0!, world, d, m.key);
    const ops: Op[] = [];
    const by = (v: Vec2) => ({ x: v.x + d.x, y: v.y + d.y });
    for (const it of m.items) {
      for (const [k, v] of Object.entries(it.rules)) ops.push({ op: 'setRule', uid: it.uid, name: k, decl: { name: k, value: Array.isArray(v) ? v.map(by) : by(v) } });
      if (it.fills) ops.push({ op: 'setData', uid: it.uid, key: 'fills', value: mapFills(it.fills, by) });
    }
    ops.push(...rubberbandOps(m.rubber, by));
    this.apply('Move', ops, m.key);
    // A move that would make a short or break clearance shows red while dragging (P2), checked now and then.
    const now = performance.now();
    if (now - m.checked > 150 && this.doc && this.engine) {
      m.checked = now;
      this.moveClash = runDrc(this.doc, this.engine, this.copper, { skipFills: true }).violations.some((v) => (v.kind === 'short' || v.kind === 'clearance') && v.uids.some((u) => m.watch.has(u)));
    }
    this.say(`Δ ${d.x.toFixed(3)}, ${d.y.toFixed(3)} mm`);
  }

  private dragDimension(uid: string, was: DimensionProps, world: Vec2, d: Vec2, key: string): void {
    const n = this.node(uid);
    const pts = n && dimensionPoints(this.doc!, this.engine!, n);
    if (!pts) return;
    const set = (k: string, value: number | string): Op => ({ op: 'setProp', uid, key: k, value });
    if (was.kind === 'aligned' || was.kind === 'orthogonal') {
      const at = snapToGrid(world, this.gridStep() / 2);
      const height = heightThrough(was, pts.a, pts.b, at);
      this.apply('Move dimension', [set('height', height)], key);
      this.say(`${dimensionLayout(this.doc!, this.engine!, n)?.text ?? ''} · line ${Math.abs(height).toFixed(2)} mm away`);
    } else this.apply('Move dimension', [set('textDx', (was.textDx ?? 0) + d.x), set('textDy', (was.textDy ?? 0) + d.y), set('textMode', 'manual')], key);
  }

  /** Kept pictures, decoded once. */
  private pictures = new Map<string, { image: string; img: HTMLImageElement }>();

  /** Kept pictures (K14) lie faintly under everything, to draw over. */
  private drawPictures(ctx: CanvasRenderingContext2D, S: (p: Vec2) => Vec2): void {
    if (!this.doc || !this.engine) return;
    for (const n of this.doc.nodes.values()) {
      if (n.type !== 'image' || !this.visible.has(String(this.engine.get(n.uid, 'layer')?.value ?? 'Dwgs.User'))) continue;
      const box = pictureBox(this.engine, n);
      const d = pictureData(n);
      if (!box || !d) continue;
      let p = this.pictures.get(n.uid);
      if (p?.image !== d.image) {
        p = { image: d.image, img: new Image() };
        p.img.onload = () => this.requestRender();
        p.img.src = `data:image/${pictureInfo(fromBase64(d.image))?.type ?? 'png'};base64,${d.image}`;
        this.pictures.set(n.uid, p);
      }
      if (!p.img.complete || !p.img.naturalWidth) continue;
      const [a, b, , e] = box.map(S) as [Vec2, Vec2, Vec2, Vec2];
      ctx.save();
      ctx.globalAlpha = 0.45;
      const k = ctx.getTransform().a;
      ctx.setTransform((k * (b.x - a.x)) / d.w, (k * (b.y - a.y)) / d.w, (k * (e.x - a.x)) / d.h, (k * (e.y - a.y)) / d.h, k * a.x, k * a.y);
      ctx.drawImage(p.img, 0, 0, d.w, d.h);
      ctx.restore();
    }
  }

  endMove(): void {
    const m = this.move;
    if (m && this.doc && (m.last.x || m.last.y)) {
      // The traces that followed are laid again at 45° from their fixed ends, in the same undo step.
      const d = m.last;
      const fix = rubberbandOps(m.rubber, (v: Vec2) => ({ x: v.x + d.x, y: v.y + d.y }), { fix45: true, doc: this.doc });
      if (fix.length) this.apply('Move', fix, m.key);
      // Pours are filled again around the moved copper, in the same undo step.
      if (this.poursFilled()) this.refillPours({ mergeKey: m.key, quiet: true });
      if (this.moveClash) this.say('This move makes a short or breaks clearance (see Review).');
    }
    if (m) this.history?.seal();
    this.move = null;
    this.moveClash = false;
    this.requestRender();
  }

  /** The part being dragged touches other copper (P2). */
  moveClash = false;

  // ---------- copy / paste / duplicate on the board (P3) ----------
  /** The last board copy (this window). */
  boardClip: BoardClip | null = null;
  /** A paste following the mouse until a click places it. */
  pasting = false;

  copyBoard(): boolean {
    if (!this.doc || !this.engine) return false;
    const clip = copyBoardItems(this.doc, this.engine, this.copper, this.selection);
    if (!clip) return (this.say('Select parts, traces, vias, pours or graphics to copy.'), false);
    this.boardClip = clip;
    const parts = clip.items.filter((i) => i.place === 'part').length;
    this.say(`Copied ${clip.items.length} item${clip.items.length > 1 ? 's' : ''}${parts ? ` (${parts} part${parts > 1 ? 's' : ''})` : ''}. Cmd/Ctrl+V pastes at the cursor.`);
    return true;
  }

  /** Paste the board copy at the cursor; it follows the mouse until a click (Esc takes it back). */
  pasteBoard(): void {
    if (!this.doc || !this.engine || !this.boardClip) return this.say('Nothing copied yet (Cmd/Ctrl+C on the board).');
    if (this.pasting) this.endPaste();
    const at = snapToGrid(this.cursor, this.gridStep());
    const r = pasteBoardOps(this.doc, this.engine, this.copper, this.boardClip, at);
    const key = newUid('paste');
    if (!this.apply('Paste', r.ops, key)) return;
    this.select(r.uids);
    this.beginMove(at, key);
    this.pasting = true;
    const named = r.refs.map(([a, b]) => `${a}→${b}`).join(' ');
    this.say(`Pasted${named ? ` ${named}` : ''}${r.matched.length ? ` (${r.matched.join(', ')} from the schematic)` : ''}${r.skipped ? `; ${r.skipped} copper item(s) left out (their parts have no nets)` : ''}. Move and click to place; Esc takes it back.`);
  }

  endPaste(cancel = false): void {
    if (!this.pasting) return;
    this.pasting = false;
    this.endMove();
    if (cancel) this.undo();
  }

  duplicateBoard(): void {
    if (this.copyBoard()) this.pasteBoard();
  }

  /** Lay out the other blocks of the schematic made of the selected parts like them (P3). */
  replicateSelection(): void {
    if (!this.doc || !this.engine) return;
    const refs = [...this.selection].map((u) => this.node(u)).filter((n) => n?.type === 'element').map((n) => n!.name);
    if (refs.length < 2) return this.say('Select the parts of a laid-out block (at least two) to replicate it.');
    const blocks = matchingBlocks(this.doc, this.engine, refs);
    if (!blocks.length) return this.say('No other block in the schematic is made of the same parts.');
    const key = newUid('rep');
    const done: string[] = [];
    for (const b of blocks) {
      const r = replicateLayoutOps(this.doc, this.engine, this.copper, refs, b.refs);
      if (r.error) return this.say(`Cannot replicate onto ${b.block}: ${r.error}`);
      this.apply('Replicate layout', r.ops, key);
      done.push(`${b.block} (${r.pairs.map((x) => x[1]).join(' ')})`);
    }
    if (this.poursFilled()) this.refillPours({ mergeKey: key, quiet: true });
    this.history?.seal();
    this.say(`Replicated onto ${done.join('; ')}.`);
  }

  /**
   * R / Shift+R: one part turns in place; a selection of several items (parts, traces, vias, pours,
   * graphics) turns as a group about its centre (P1). One undo step either way.
   */
  rotateSelection(deg: number): void {
    if (!this.engine || !this.doc) return;
    const sel = [...this.selection];
    const ops: Op[] = [];
    let f: ((p: Vec2) => Vec2) | null = null;
    if (sel.length === 1 && this.node(sel[0]!)?.type === 'element') {
      const uid = sel[0]!;
      if (this.node(uid)!.props.locked) return this.say('The part is locked (K unlocks it).');
      const cur = Number(this.engine.get(uid, 'rotation')?.value ?? 0);
      ops.push({ op: 'setRule', uid, name: 'rotation', decl: { name: 'rotation', value: (((cur + deg) % 360) + 360) % 360 } });
      const at = this.engine.get(uid, 'position')?.value as Vec2 | undefined;
      if (at) f = rotationAbout(at, deg);
    } else {
      ops.push(...rotateSelectionOps(this.doc, this.engine, this.copper, sel, deg));
      const c = selectionCentre(this.doc, this.engine, this.copper, sel);
      if (c) f = rotationAbout(c, deg);
    }
    if (!ops.length) return this.say('Select a component (or a group of items) to rotate it.');
    // Traces on the turned parts' pads follow (P2), laid again at 45°.
    if (f) {
      const moved = sel.filter((u) => ['element', 'via'].includes(this.node(u)?.type ?? ''));
      const skip = new Set(sel.filter((u) => this.node(u)?.type === 'trace'));
      ops.push(...rubberbandOps(rubberbandPlan(this.doc, this.engine, this.copper, moved, skip), f, { fix45: true, doc: this.doc }));
    }
    const key = newUid('rot');
    if (!this.apply('Rotate', ops, key)) return;
    if (this.poursFilled()) this.refillPours({ mergeKey: key, quiet: true });
    this.history?.seal();
  }

  // ---------- unrouting (EAGLE RIPUP, KiCad Unroute Selected) ----------
  /** The next box in select mode unroutes what it touches instead of selecting. */
  unrouteBoxPending = false;

  /** Take traces and vias off; pours refilled in the same undo step. */
  unroute(scope: UnrouteScope, what: string): void {
    if (!this.doc || !this.engine) return;
    const r = unrouteOps(this.doc, this.engine, this.copper, scope);
    if (!r.ops.length) return this.say(r.locked ? `Nothing to unroute: ${r.locked} locked item(s) stay.` : `Nothing routed in ${what}.`);
    const key = newUid('unroute');
    if (!this.apply(`Unroute ${what}`, r.ops, key)) return;
    if (this.poursFilled()) this.refillPours({ mergeKey: key, quiet: true });
    this.history?.seal();
    this.select([...this.selection].filter((u) => this.doc!.nodes.has(u)));
    const nets = r.nets.length > 3 ? `${r.nets.length} nets` : r.nets.join(', ');
    this.say(`Unrouted ${what}: ${r.traces} trace(s), ${r.vias} via(s) on ${nets}${r.locked ? `; ${r.locked} locked kept` : ''}. Cmd/Ctrl+Z brings it back.`);
  }

  /** U: the selected traces and vias, and the copper attached to the selected parts' pads. */
  unrouteSelection(): void {
    if (!this.selection.size) return this.say('Select traces, vias or parts to unroute (U), or use Unroute ▾.');
    this.unroute({ kind: 'items', uids: [...this.selection] }, 'the selection');
  }

  /** The nets of the selection: of selected traces, vias, pads, pours, and of the pads of selected parts. */
  selectionNets(): string[] {
    const nets = new Set<string>();
    for (const u of this.selection) {
      const n = this.node(u);
      if (n?.type === 'element') for (const c of n.children) {
        const net = this.netOf(c);
        if (net && !net.startsWith('unconnected-')) nets.add(net);
      }
      else {
        const net = this.netOf(u);
        if (net) nets.add(net);
      }
    }
    return [...nets];
  }

  /** Shift+U: every trace and via of the selection's nets (EAGLE RIPUP signal). */
  unrouteSelectedNets(): void {
    const nets = this.selectionNets();
    if (!nets.length) return this.say('Select something on the nets to unroute (Shift+U).');
    this.unroute({ kind: 'nets', nets }, nets.length === 1 ? nets[0]! : `${nets.length} nets`);
  }

  unrouteAll(keepPoured: boolean): void {
    this.unroute({ kind: 'all', keepPoured }, keepPoured ? 'everything but the poured nets' : 'everything');
  }

  /** Arm the area unroute: the next drag on the board in select mode. */
  armUnrouteArea(): void {
    this.setMode('select');
    this.unrouteBoxPending = true;
    this.say('Drag a box over the copper to unroute (Esc cancels).');
  }

  unrouteRect(a: { x: number; y: number }, b: { x: number; y: number }): void {
    this.unrouteBoxPending = false;
    const p = this.toWorld(a.x, a.y);
    const q = this.toWorld(b.x, b.y);
    this.unroute({ kind: 'area', rect: { minX: Math.min(p.x, q.x), minY: Math.min(p.y, q.y), maxX: Math.max(p.x, q.x), maxY: Math.max(p.y, q.y) } }, 'the area');
  }

  /** The selection box being drawn, in screen pixels (P1). */
  selBox: { a: { x: number; y: number }; b: { x: number; y: number } } | null = null;

  /** F: flip the selected parts to the other side (P5); the traces on their pads follow. */
  flipSelection(): boolean {
    if (!this.doc || !this.engine) return false;
    const parts = [...this.selection].filter((u) => this.node(u)?.type === 'element');
    if (!parts.length) return false;
    const key = newUid('flip');
    if (this.selection.size > 1 && parts.some((u) => topGroup(this.doc!, u))) return this.say('Flipping its parts one by one would take the group apart. Ungroup it first (Ctrl+Shift+G).'), false;
    const locked = parts.filter((u) => this.node(u)!.props.locked);
    for (const u of parts.filter((x) => !locked.includes(x))) {
      const at = this.engine.get(u, 'position')?.value as Vec2;
      const plan = rubberbandPlan(this.doc, this.engine, this.copper, [u]);
      this.apply('Flip', [...flipPartOps(this.doc, this.engine, u), ...rubberbandOps(plan, (p: Vec2) => ({ x: 2 * at.x - p.x, y: p.y }), { fix45: true, doc: this.doc })], key);
    }
    if (this.poursFilled()) this.refillPours({ mergeKey: key, quiet: true });
    this.history?.seal();
    this.say(locked.length ? `${locked.length} locked part(s) left as they are.` : `Flipped ${parts.length} part${parts.length > 1 ? 's' : ''}.`);
    this.emit('inspect');
    return true;
  }

  /** K: lock the selection, or unlock it when everything in it is locked (P5). */
  toggleLock(): void {
    if (!this.doc) return;
    const sel = [...this.selection];
    const allLocked = sel.length > 0 && sel.every((u) => this.node(u)?.props.locked);
    const ops = lockOps(this.doc, sel, !allLocked);
    if (!ops.length) return this.say('Select parts, traces, vias, pours or graphics to lock them.');
    this.apply(allLocked ? 'Unlock' : 'Lock', ops);
    this.say(`${allLocked ? 'Unlocked' : 'Locked'} ${ops.length} item${ops.length > 1 ? 's' : ''}.`);
    this.emit('inspect');
  }

  /** Align or spread the selected parts (P5), traces following each part. One undo step. */
  alignSelection(mode: AlignMode): void {
    if (!this.doc || !this.engine) return;
    const moves = alignPartsMoves(this.doc, this.engine, this.copper, [...this.selection], mode);
    if (!moves.length) return this.say(mode.startsWith('distribute') ? 'Select three or more unlocked parts to spread them.' : 'Select two or more unlocked parts to align them (parts in a group stay).');
    const key = newUid('align');
    for (const m of moves) {
      const from = this.engine.get(m.uid, 'position')?.value as Vec2;
      const plan = rubberbandPlan(this.doc, this.engine, this.copper, [m.uid]);
      const d = { x: m.to.x - from.x, y: m.to.y - from.y };
      this.apply('Align', [{ op: 'setRule', uid: m.uid, name: 'position', decl: { name: 'position', value: m.to } }, ...rubberbandOps(plan, (p: Vec2) => ({ x: p.x + d.x, y: p.y + d.y }), { fix45: true, doc: this.doc })], key);
    }
    if (this.poursFilled()) this.refillPours({ mergeKey: key, quiet: true });
    this.history?.seal();
  }

  /** Set the layout grid (P5), one undo step. */
  setLayoutGrid(mm: number): void {
    if (!this.doc) return;
    this.apply('Layout grid', [setLayoutGridOp(this.doc, mm)]);
    this.say(`Layout grid ${mm} mm.`);
  }

  /** What a box selection picks (P1): kinds of item, and the active copper layer only or every layer. */
  boxFilter: { kinds: Set<BoxKind>; activeOnly: boolean } = { kinds: new Set(BOX_KINDS), activeOnly: false };

  /** Select what a box between two screen points picks: left to right fully inside, right to left touching. */
  boxSelect(a: { x: number; y: number }, b: { x: number; y: number }, additive: boolean): void {
    if (!this.doc || !this.engine) return;
    const p = this.toWorld(a.x, a.y);
    const q = this.toWorld(b.x, b.y);
    const r = { minX: Math.min(p.x, q.x), minY: Math.min(p.y, q.y), maxX: Math.max(p.x, q.x), maxY: Math.max(p.y, q.y) };
    // On screen, left to right; a board seen from the bottom is mirrored, so compare screen x.
    const mode = b.x >= a.x ? 'inside' : 'touch';
    const f = this.boxFilter;
    const side = (l: string) => {
      if (!f.activeOnly) return true;
      const pre = this.activeLayer.split('.')[0];
      return l === this.activeLayer || (!l.endsWith('.Cu') && l.startsWith(`${pre}.`));
    };
    const picked = boardItemsInRect(this.doc, this.engine, this.copper, r, mode, { kinds: [...f.kinds], layer: (l) => this.visible.has(l) && side(l) });
    const whole = withGroups(this.doc, picked);
    if (additive) this.select(whole.filter((u) => !this.selection.has(u)), true);
    else this.select(whole);
    this.say(picked.length ? `${picked.length} item${picked.length > 1 ? 's' : ''} selected · drag to move · R rotate · Del delete` : 'Nothing in the box.');
  }

  deleteSelection(): void {
    if (!this.doc) return;
    const ops: Op[] = [];
    const sel = [...this.selection];
    const set = new Set(sel);
    for (const uid of sel) {
      const n = this.node(uid);
      if (!n || !DELETABLE.has(n.type)) continue;
      // Skip children of something that is also being deleted.
      let p = n.parent;
      let covered = false;
      while (p) {
        if (set.has(p)) covered = true;
        p = this.node(p)?.parent ?? null;
      }
      if (!covered) ops.push({ op: 'remove', uid });
    }
    ops.unshift(...releaseAnchorsOps(this.doc!, this.engine!, ops.flatMap((o) => (o.op === 'remove' ? [o.uid] : []))));
    ops.unshift(...emptiedGroupsOps(this.doc!, ops.flatMap((o) => (o.op === 'remove' ? [o.uid] : []))));
    const count = ops.filter((o) => o.op === 'remove').length;
    if (!count) return this.say('Nothing deletable is selected (pads and nets cannot be deleted here).');
    // Without an outline or cut-out the pours have another shape (K6): filled again in the same undo step.
    const edge = ops.some((o) => o.op === 'remove' && this.engine?.get(o.uid, 'layer')?.value === 'Edge.Cuts');
    const key = newUid('del');
    if (this.apply(`Delete ${count} item${count > 1 ? 's' : ''}`, ops, key) && edge && this.poursFilled()) this.refillPours({ mergeKey: key, quiet: true });
    this.history?.seal();
    this.select([]);
  }

  setMode(mode: Mode): void {
    if (this.mode === mode) return;
    if (mode !== 'route') this.route.cancel();
    if (mode !== 'draw') this.drawing.cancel();
    if (mode !== 'measure') this.measure.cancel();
    this.mode = mode;
    this.say(mode === 'route' ? `Route (${this.route.mode}): click a pad, via or trace to start. Right button = corners (45°, 90°, rounded, free), / = posture, M = mode, W = width, V = via, Esc = stop.` : '');
    this.emit('mode');
    this.requestRender();
  }

  toggleActiveLayer(): void {
    if (this.copper.length < 2) return;
    const i = this.copper.indexOf(this.activeLayer);
    this.activeLayer = this.copper[(i + 1) % this.copper.length]!;
    this.route.layerChanged();
    this.emit('mode');
  }

  // ---------- layers ----------
  drawOrder(): string[] {
    const names = this.layers.map((l) => l.name);
    const front = (n: string) => n.startsWith('F.');
    const back = (n: string) => n.startsWith('B.');
    const near = this.view.flipped ? back : front;
    const far = this.view.flipped ? front : back;
    const nearCu = this.view.flipped ? 'B.Cu' : 'F.Cu';
    const farCu = this.view.flipped ? 'F.Cu' : 'B.Cu';
    const inner = this.copper.filter((c) => c !== 'F.Cu' && c !== 'B.Cu');
    if (!this.view.flipped) inner.reverse();
    const farOther = names.filter((n) => far(n) && n !== farCu);
    const nearOther = names.filter((n) => near(n) && n !== nearCu);
    const rest = names.filter((n) => !front(n) && !back(n) && !inner.includes(n));
    // The active routing layer is drawn on top of the other copper.
    const cu = [farCu, ...inner, nearCu].filter((l) => l !== this.activeLayer || this.mode !== 'route');
    if (this.mode === 'route') cu.push(this.activeLayer);
    return [...farOther, ...cu, HOLES, ...nearOther, ...rest];
  }

  setLayerVisible(name: string, on: boolean): void {
    if (on) this.visible.add(name);
    else this.visible.delete(name);
    this.refreshHighlights();
    this.emit('layers');
  }

  // ---------- view ----------
  size(): { w: number; h: number } {
    return { w: this.glCanvas.clientWidth || 800, h: this.glCanvas.clientHeight || 600 };
  }

  toWorld(sx: number, sy: number): Vec2 {
    const { w, h } = this.size();
    return screenToWorld(this.view, w, h, sx, sy);
  }

  fit(): void {
    this.viewRect = null; // set for the size it has now
    this.holdView();
    const b = this.scene?.bbox;
    const { w, h } = this.size();
    if (!b || !Number.isFinite(b.minX)) return;
    const bw = Math.max(1, b.maxX - b.minX);
    const bh = Math.max(1, b.maxY - b.minY);
    this.view.cx = (b.minX + b.maxX) / 2;
    this.view.cy = (b.minY + b.maxY) / 2;
    this.view.scale = Math.min(w / bw, h / bh) * 0.88;
    this.requestRender();
    this.emit('view');
  }

  flip(): void {
    this.viewFrom(this.view.flipped ? 'top' : 'bottom');
  }

  /** Look at the board from the top, or from the bottom: mirrored, as the board turned over in the hand. */
  viewFrom(side: 'top' | 'bottom'): void {
    if ((side === 'bottom') === this.view.flipped) return;
    this.view.flipped = side === 'bottom';
    // The outer layer now in front is the one worked on; an inner layer, or a trace being drawn, keeps its own.
    const [top, bottom] = [this.copper[0], this.copper[this.copper.length - 1]];
    const [far, near] = this.view.flipped ? [top, bottom] : [bottom, top];
    if (near && this.activeLayer === far && this.mode !== 'route') {
      this.activeLayer = near;
      this.emit('mode');
    }
    this.requestRender();
    this.emit('view');
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    const before = this.toWorld(sx, sy);
    this.view.scale = Math.max(0.5, Math.min(4000, this.view.scale * factor));
    const after = this.toWorld(sx, sy);
    this.view.cx += before.x - after.x;
    this.view.cy += before.y - after.y;
    this.requestRender();
    this.emit('view');
  }

  panBy(dxPx: number, dyPx: number): void {
    this.view.cx -= (this.view.flipped ? -dxPx : dxPx) / this.view.scale;
    this.view.cy -= dyPx / this.view.scale;
    this.requestRender();
  }

  // ---------- picking & selection ----------
  /** The raw shape under the cursor (pad, trace, via, graphic), or null. */
  pickRaw(p: Vec2, filter?: (uid: string) => boolean): { uid: string; anchor?: Vec2 } | null {
    if (!this.scene) return null;
    const tol = 3 / this.view.scale;
    const nearSide = this.view.flipped ? 'B.' : 'F.';
    let best: { uid: string; anchor?: Vec2; score: number } | null = null;
    for (const pk of this.scene.pick) {
      if (p.x < pk.box.minX - tol || p.x > pk.box.maxX + tol || p.y < pk.box.minY - tol || p.y > pk.box.maxY + tol) continue;
      if (!pk.layers.some((l) => this.visible.has(l))) continue;
      if (filter && !filter(pk.uid)) continue;
      if (!pk.hit(p, tol)) continue;
      const area = (pk.box.maxX - pk.box.minX) * (pk.box.maxY - pk.box.minY);
      const side = pk.layers.some((l) => l === this.activeLayer) && this.mode === 'route' ? 2 : pk.layers.some((l) => l.startsWith(nearSide)) ? 1 : 0;
      const score = side * 1000 + pk.priority * 100 - Math.min(99, area);
      if (!best || score > best.score) best = { uid: pk.uid, score, ...(pk.anchor ? { anchor: pk.anchor } : {}) };
    }
    return best;
  }

  pickAt(sx: number, sy: number, deep: boolean): string | null {
    if (!this.doc) return null;
    const hit = this.pickRaw(this.toWorld(sx, sy));
    if (!hit) return null;
    if (deep) return hit.uid;
    let n = this.doc.nodes.get(hit.uid);
    while (n) {
      if (n.type === 'element') return n.uid;
      n = n.parent ? this.doc.nodes.get(n.parent) : undefined;
    }
    return hit.uid;
  }

  /** Net name a node belongs to (pads by property, tracks/vias/pours by parent net). */
  netOf(uid: string): string | null {
    const n = this.node(uid);
    if (!n) return null;
    if (n.type === 'pad') return typeof n.props.net === 'string' && n.props.net ? n.props.net : null;
    if (n.type === 'net') return n.name;
    const p = n.parent ? this.node(n.parent) : undefined;
    return p?.type === 'net' && p.name !== '(no net)' ? p.name : null;
  }

  netNode(name: string): DocNode | undefined {
    if (!this.doc) return undefined;
    for (const n of this.doc.nodes.values()) if (n.type === 'net' && n.name === name) return n;
    return undefined;
  }

  select(uids: string[], additive = false): void {
    if (!additive) this.selection.clear();
    for (const u of uids) {
      if (additive && this.selection.has(u)) this.selection.delete(u);
      else this.selection.add(u);
    }
    const last = uids[uids.length - 1];
    this.inspected = this.selection.size && last ? { kind: 'node', uid: last } : { kind: 'none' };
    this.refreshHighlights();
    this.emit('selection');
    this.emit('inspect');
  }

  /** A click on an item: an item of a group selects the whole group (K15). */
  selectItem(uid: string, additive = false): void {
    const g = this.doc && this.movable(uid) ? topGroup(this.doc, uid) : undefined;
    if (!g) return this.select([uid], additive);
    this.select(groupMembers(this.doc!, g.uid), additive);
    if (additive) return;
    this.inspected = { kind: 'node', uid: g.uid };
    this.emit('inspect');
  }

  /** Ctrl+G: the selected items become one group. */
  groupSelection(): void {
    const board = this.doc && [...this.doc.nodes.values()].find((n) => n.type === 'container' && n.name === 'Board');
    if (!board) return;
    const uids = [...this.selection].filter((u) => this.movable(u));
    const units = new Set(uids.map((u) => topGroup(this.doc!, u)?.uid ?? u));
    if (units.size < 2) return this.say(uids.length > 1 ? 'This is a group already.' : 'Select two or more items to group them.');
    const g = groupOps(this.doc!, board.uid, uids);
    this.apply('Group', g.ops);
    this.history?.seal();
    this.selectItem(uids[0]!);
    this.say(`Grouped ${g.members} items. A click selects them all; a double-click picks one.`);
  }

  /** Ctrl+Shift+G: take the selected groups apart. */
  ungroupSelection(): void {
    if (!this.doc) return;
    const r = ungroupOps(this.doc, this.selection);
    if (!r.groups) return this.say('Nothing selected is in a group.');
    const sel = [...this.selection];
    this.apply('Ungroup', r.ops);
    this.history?.seal();
    this.select(sel);
    this.say(`Took ${r.groups === 1 ? 'the group' : `${r.groups} groups`} apart.`);
  }

  /** Outlines drawn faintly on the board: where the copies of an array will be. */
  ghosts: Vec2[][] = [];

  inspectRuleset(id: string): void {
    this.inspected = { kind: 'ruleset', id };
    const rs = this.doc && [...this.doc.rulesets, ...this.doc.defaults].find((r) => r.id === id);
    if (rs) this.runQuery(rs.selector, false);
    this.emit('inspect');
  }

  /** ` (KiCad's Highlight Net): the net of the copper under the cursor; again on the same net clears it. */
  private highlighted: string | null = null;
  highlightNetAtCursor(): void {
    const hit = this.pickRaw(this.cursor, (u) => !!this.netOf(u));
    const net = hit ? this.netOf(hit.uid) : null;
    this.highlighted = net && net !== this.highlighted ? net : null;
    this.highlightNet(this.highlighted);
    this.say(this.highlighted ? `Net ${this.highlighted} highlighted (\` again clears)` : 'Highlight cleared.');
  }

  highlightNet(net: string | null): void {
    this.netHighlight.clear();
    if (net && this.doc) {
      const nn = this.netNode(net);
      if (nn) this.netHighlight.add(nn.uid);
      for (const n of this.doc.nodes.values()) if (n.type === 'pad' && n.props.net === net) this.netHighlight.add(n.uid);
    }
    this.refreshHighlights();
  }

  // ---------- selector query ----------
  queryText = '';
  runQuery(text: string, remember = true): void {
    if (remember) this.queryText = text;
    this.queryMatches.clear();
    this.queryError = null;
    if (this.doc && text.trim()) {
      try {
        for (const n of querySelectorAll(this.doc, text)) this.queryMatches.add(n.uid);
      } catch (e) {
        this.queryError = (e as Error).message;
      }
    }
    this.refreshHighlights();
    this.emit('query');
  }

  refreshHighlights(): void {
    if (!this.doc || !this.engine) return;
    const vis = (l: string) => this.visible.has(l);
    this.renderer.setLayer('__sel', highlightTris(this.doc, this.engine, this.selection, this.copper, vis));
    this.renderer.setLayer('__query', highlightTris(this.doc, this.engine, this.queryMatches, this.copper, vis));
    this.renderer.setLayer('__net', highlightTris(this.doc, this.engine, this.netHighlight, this.copper, vis));
    this.requestRender();
  }

  /**
   * Live preview of the autorouter (P4): the routes it holds right now, drawn faint above the board.
   * Nothing on the board changes; `null` removes the overlay.
   */
  setLivePreview(snap: RouteSnapshot | null): void {
    for (const l of this.livePreview) this.renderer.setLayer(`__live:${l}`, new Float32Array());
    this.livePreview = [];
    if (snap) {
      const per = new Map<string, number[]>();
      const tris = (l: string) => per.get(l) ?? per.set(l, []).get(l)!;
      for (const t of snap.traces) polyline(tris(t.layer), t.mid ? arcPoints(t.a, t.mid, t.b) : [t.a, t.b], t.w, false);
      for (const v of snap.vias) for (const l of this.copper) circle(tris(l), v.at, v.d / 2);
      for (const [l, arr] of per) {
        this.renderer.setLayer(`__live:${l}`, new Float32Array(arr));
        this.livePreview.push(l);
      }
    }
    this.requestRender();
  }

  // ---------- drawing ----------
  requestRender(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw(): void {
    const order: { key: string; color: RGBA }[] = [];
    for (const key of this.drawOrder().filter((n) => this.visible.has(n))) {
      order.push({ key, color: layerColor(key) as RGBA });
      // Net-coloured copper right above its layer; the layers other than the active one dimmed (P17).
      for (const k of this.netColorKeys) {
        if (k.layer !== key) continue;
        const [r, g, b] = parse(readable(k.color, col.canvasBg));
        order.push({ key: k.key, color: [r, g, b, key === this.activeLayer ? 0.92 : 0.45] });
      }
    }
    order.push(
      { key: '__net', color: parse(col.netGlow) },
      { key: '__query', color: parse(col.queryGlow) },
      // A move that clashes with other copper shows the selection red (P2).
      { key: '__sel', color: this.move && this.moveClash ? parse(col.clashGlow) : parse(col.selectionGlow) },
      { key: '__shove', color: parse(col.shoveGlow) },
      { key: '__preview', color: this.route.dragColor ?? this.route.previewColor() },
    );
    for (const l of this.livePreview) {
      if (!this.visible.has(l)) continue;
      const c = layerColor(l);
      order.splice(order.length - 5, 0, { key: `__live:${l}`, color: [c[0], c[1], c[2], 0.45] });
    }
    this.renderer.draw(this.view, order, parse(col.canvasBg));
    this.drawOverlay();
  }

  private drawOverlay(): void {
    const c = this.overlay;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { w, h } = this.size();
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!this.scene) return;
    const S = (p: Vec2) => worldToScreen(this.view, w, h, p.x, p.y);

    this.drawPictures(ctx, S);
    // Texts
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const s = this.view.scale;
    for (const t of this.scene.texts) {
      if (t.kind === 'padNumber' ? s < 18 || !this.visible.has(t.layer) : !this.visible.has(t.layer)) continue;
      const px = t.size * s;
      if (px < 5) continue;
      const p = S(t.pos);
      if (p.x < -200 || p.y < -200 || p.x > w + 200 || p.y > h + 200) continue;
      ctx.save();
      ctx.translate(p.x, p.y);
      let rot = (-t.rot * Math.PI) / 180;
      if (this.view.flipped) rot = -rot;
      if (Math.cos(rot) < -0.01) rot += Math.PI;
      ctx.rotate(rot);
      ctx.font = `${t.kind === 'padNumber' ? 600 : 500} ${px.toFixed(1)}px ui-monospace, Menlo, monospace`;
      if (t.kind === 'padNumber') {
        // A dark edge, so the number reads on copper of any colour.
        ctx.lineWidth = Math.min(3, px / 5);
        ctx.lineJoin = 'round';
        ctx.strokeStyle = col.padTextHalo;
        ctx.strokeText(t.text, 0, 0);
        ctx.fillStyle = col.padText;
      } else ctx.fillStyle = layerCss(t.layer);
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }

    // Ratsnest (in its net's colour when nets are coloured, P17)
    ctx.lineWidth = 1;
    ctx.strokeStyle = col.ratsnest;
    ctx.beginPath();
    const coloured: typeof this.ratsnest.lines = [];
    // Few left on a board that has copper: thin lines get lost on the pours, so each is drawn to be found.
    const last = this.ratsnest.lines.length <= FEW_OPEN && this.ratsnest.lines.length > 0 && this.mode !== 'route' && [...this.doc!.nodes.values()].some((n) => n.type === 'trace');
    for (const l of last ? [] : this.ratsnest.lines) {
      // While routing, the lines from the route's own copper give way to the live one (drawn by the router).
      if (this.mode === 'route' && this.route.replacesRat(l)) continue;
      if (this.netColors.has(l.net)) {
        coloured.push(l);
        continue;
      }
      const a = S(l.a);
      const b = S(l.b);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    for (const l of coloured) {
      const a = S(l.a);
      const b = S(l.b);
      ctx.strokeStyle = readable(this.netColors.get(l.net)!, col.canvasBg);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    if (last)
      for (const [colour, extra] of [[col.ratsnestHalo, 3], [undefined, 0]] as const)
        for (const l of this.ratsnest.lines) {
          const a = S(l.a);
          const b = S(l.b);
          ctx.strokeStyle = colour ?? col.ratsnestOpen;
          ctx.lineWidth = 2 + extra;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          for (const q of [a, b]) ctx.moveTo(q.x + 6, q.y), ctx.arc(q.x, q.y, 6, 0, Math.PI * 2);
          ctx.stroke();
        }

    // DRC markers (unrouted connections are already shown by the ratsnest)
    if (this.drc) {
      for (const v of this.drc.violations) {
        if (v.kind === 'unrouted' || v.kind === 'noOutline') continue;
        const p = S(v.at);
        if (p.x < -20 || p.y < -20 || p.x > w + 20 || p.y > h + 20) continue;
        const focus = v.id === this.focusedViolation;
        const r = focus ? 11 : 6;
        ctx.lineWidth = focus ? 2.5 : 1.5;
        ctx.strokeStyle = v.severity === 'error' ? col.drcError : col.drcWarning;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.moveTo(p.x - r * 0.6, p.y - r * 0.6);
        ctx.lineTo(p.x + r * 0.6, p.y + r * 0.6);
        ctx.moveTo(p.x + r * 0.6, p.y - r * 0.6);
        ctx.lineTo(p.x - r * 0.6, p.y + r * 0.6);
        ctx.stroke();
      }
    }

    // Comment pins and collaborators
    drawComments(ctx, this, 'layout', undefined, S);
    if (this.collab) {
      for (const p of this.collab.peers.values()) {
        for (const uid of p.selection) {
          const b = this.boxFor(uid);
          if (!b) continue;
          const a = S({ x: b.minX, y: b.minY });
          const c = S({ x: b.maxX, y: b.maxY });
          ctx.strokeStyle = readable(p.user.color, col.canvasBg);
          ctx.lineWidth = 1.5;
          ctx.strokeRect(Math.min(a.x, c.x) - 2, Math.min(a.y, c.y) - 2, Math.abs(c.x - a.x) + 4, Math.abs(c.y - a.y) + 4);
        }
        if (p.cursor?.space === 'layout') drawPeerCursor(ctx, S(p.cursor), p.user.name, p.user.color, p.user.kind === 'agent');
      }
    }

    if (this.ghosts.length) {
      ctx.save();
      ctx.strokeStyle = col.boxTouch;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const g of this.ghosts) (g.map(S).forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y))), ctx.closePath());
      ctx.stroke();
      ctx.restore();
    }
    // A frame round each selected group.
    for (const g of new Set([...this.selection].map((u) => topGroup(this.doc!, u)?.uid))) {
      const m = g ? groupMembers(this.doc!, g) : [];
      if (!g || !m.every((u) => this.selection.has(u))) continue;
      const bs = m.map((u) => this.boxFor(u)).filter((b) => !!b);
      if (!bs.length) continue;
      const a = S({ x: Math.min(...bs.map((b) => b.minX)), y: Math.min(...bs.map((b) => b.minY)) });
      const c = S({ x: Math.max(...bs.map((b) => b.maxX)), y: Math.max(...bs.map((b) => b.maxY)) });
      ctx.save();
      ctx.strokeStyle = col.boxInside;
      ctx.setLineDash([7, 4]);
      ctx.strokeRect(Math.min(a.x, c.x) - 5, Math.min(a.y, c.y) - 5, Math.abs(c.x - a.x) + 10, Math.abs(c.y - a.y) + 10);
      ctx.restore();
    }
    // Routing cursor
    this.route.drawOverlay(ctx, S);
    this.drawing.drawOverlay(ctx, S);
    this.measure.drawOverlay(ctx, S);
    // Selection box (P1): blue and solid left to right (inside), green and dashed right to left (touching).
    if (this.selBox) {
      const { a, b } = this.selBox;
      const touch = b.x < a.x;
      ctx.save();
      ctx.fillStyle = touch ? col.boxTouchFill : col.boxInsideFill;
      ctx.strokeStyle = touch ? col.boxTouch : col.boxInside;
      ctx.lineWidth = 1;
      if (touch) ctx.setLineDash([5, 4]);
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.strokeRect(Math.min(a.x, b.x) + 0.5, Math.min(a.y, b.y) + 0.5, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      ctx.restore();
    }
  }
}


/** Speech-bubble pins for unresolved comments in one space (and sheet). */
export function drawComments(ctx: CanvasRenderingContext2D, app: App, space: Space, sheet: string | undefined, S: (p: Vec2) => Vec2): void {
  const all = app.comments();
  all.forEach((c, i) => {
    const at = c.props.resolved ? undefined : app.commentPlace(c, space, sheet);
    if (!at) return;
    const p = S(at);
    const focused = app.focusedComment === c.uid;
    ctx.save();
    if (c.props.w && c.props.h && app.commentState(c).attached === 'point') {
      const q = S({ x: at.x + Number(c.props.w), y: at.y + Number(c.props.h) });
      ctx.strokeStyle = String(c.props.color ?? USER_COLORS[0]);
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(Math.min(p.x, q.x), Math.min(p.y, q.y), Math.abs(q.x - p.x), Math.abs(q.y - p.y));
      ctx.setLineDash([]);
    }
    // What it was on is gone: a paler pin.
    if (app.commentState(c).attached === 'none') ctx.globalAlpha = 0.55;
    ctx.translate(p.x, p.y);
    ctx.fillStyle = String(c.props.color ?? USER_COLORS[0]);
    ctx.strokeStyle = focused ? col.pinRingFocus : col.pinRing;
    ctx.lineWidth = focused ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(4, -6);
    ctx.arc(9, -9, 9, Math.PI * 0.75, Math.PI * 0.75 + Math.PI * 2 - 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = col.userInk;
    ctx.font = '600 10px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), 9, -9);
    if (c.props.blocking) {
      ctx.fillStyle = col.drcError;
      ctx.beginPath();
      ctx.arc(16, -16, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  });
}

/** A collaborator's pointer with a name tag. */
export function drawPeerCursor(ctx: CanvasRenderingContext2D, p: Vec2, name: string, color: string, agent: boolean): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.fillStyle = color;
  ctx.strokeStyle = col.pinRing;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 15);
  ctx.lineTo(4, 11);
  ctx.lineTo(8, 18);
  ctx.lineTo(10, 17);
  ctx.lineTo(6, 10);
  ctx.lineTo(11, 10);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.font = '600 11px system-ui';
  const label = agent ? `⚙ ${name}` : name;
  const w = ctx.measureText(label).width + 10;
  ctx.fillRect(12, 14, w, 17);
  ctx.fillStyle = col.userInk;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 17, 23);
  ctx.restore();
}
