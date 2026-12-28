/**
 * Tool definitions: one list, used by the CLI, the MCP server and the in-app agent.
 * Every write goes through the project's History (so it is undoable and, when the
 * project is live, shared with collaborators).
 */
import {
  arrayTransforms,
  placedDifference,
  updateFromLibraryOps,
  extractNetlist as netlistOf,
  mapFills,
  kicadModelPath,
  footprintFromElement,
  movablePoints,
  rotationAbout,
  selectionCentre,
  emptiedGroupsOps,
  groupMembers,
  groupOf,
  groupOps,
  isBoardMovable,
  rotateSelectionOps,
  topGroup,
  ungroupOps,
  withGroups,
  type ArraySpec,
  addNode,
  anchorPoint,
  arcPoints as curvePoints,
  boardSideAnchor,
  createDoc,
  dimensionLayout,
  dimensionAnchors,
  dimensionNode,
  dimensionProps,
  fracturePolygon,
  fromBase64,
  heightThrough,
  nodeCorners,
  outlineMove,
  pictureInfo,
  pointInPolygon,
  releaseAnchorsOps,
  StyleEngine,
  toBase64,
  tracePicture,
  unverifiedParts,
  verificationOps,
  type DimensionProps,
  type DimensionSnap,
} from '@hassassin/core';
import { DXF_UNITS, joinEnds, parseDxf, shapesBox, type DxfShape } from './dxf.ts';
import { decodePng } from './png.ts';
import {
  unrouteOps,
  type UnrouteScope,
  autoNetColorOps,
  netColorMap,
  netColorMode,
  setClassColorOp,
  setNetColorModeOp,
  setNetColorOps,
  type NetColorMode,
  clearanceBetween,
  alignPartsMoves,
  flipPartOps,
  layoutGrid,
  LAYOUT_GRIDS,
  lockOps,
  setLayoutGridOp,
  copyBoardItems,
  matchingBlocks,
  pasteBoardOps,
  replicateLayoutOps,
  partTransform,
  rubberbandOps,
  rubberbandPlan,
  footprintNodes,
  KEEPOUT_DEFAULT,
  planShove,
  routeWorld,
  walkaround,
  segmentHit,
  planDragSegment,
  pinPadCheck,
  planBackAnnotation,
  describeBackChange,
  swapGroups,
  partDefOf,
  ercSettings,
  defaultPinLevel,
  setPinLevelOp,
  setErcSeverityOp,
  setErcOptionOp,
  waiveOp,
  unwaiveOp,
  waiveDrcOp,
  projectRuleOp,
  teardropOps,
  stitchOps,
  TEARDROP_MODES,
  unwaiveDrcOp,
  drcWaivers,
  ERC_PIN_TYPES,
  ERC_LABEL,
  type ErcLevel,
  type PinType,
  type ErcSeverityOverride,
  busMembers,
  addBusOps,
  addBusEntryOp,
  busEntryAt,
  kicadNetlist,
  kicadSchematic,
  kicadPcb,
  describePinPad,
  generateFootprint,
  genericFootprint,
  type FootprintParams,
  parsePinTable,
  pinTypeFrom,
  buildSymbolUnits,
  symbolPart,
  updatePlacedSymbolsOps,
  PIN_SIDES,
  type PinRow,
  type PinSide,
  type PinLayout,
  type PinOrder,
  placedUnits,
  unitsOf,
  unitLetter,
  unitLabel,
  switchUnitOps,
  placeUnitOps,
  SHEET_PIN_SHAPES,
  type SheetPinShape,
  addHierLabelOp,
  addSubSheetOps,
  blockOfSheet,
  sheetOfBlock,
  boardPages,
  defaultPaperLayers,
  drawingsToPdf,
  drawingToSvg,
  type SheetDrawing,
  schematicPdf,
  exportSheets,
  schematicSvgs,
  moveSymbolsOps,
  toggleMirror,
  type Mirror,
  boardOutline,
  cutoutProblems,
  parsePoints,
  addPowerPortOp,
  isGroundNet,
  symbolFrame,
  symToSheet,
  COPPER_COUNTS,
  copperLayersOps,
  copperNames,
  copperOrderProblem,
  copperStackOf,
  defaultStackup,
  diffImpedance,
  diffPairs,
  withCoupling,
  impedance,
  lengthGroups,
  lineGeometry,
  netLengths,
  netSignals,
  planSignalClasses,
  isSignalClass,
  isSignalInterface,
  SIGNAL_CLASSES,
  SIGNAL_INTERFACES,
  planTune,
  planCheckedRoute,
  MASK_COLORS,
  maskColorOf,
  checkAutoroute,
  stringifyDoc,
  type CheckedRoute,
  planTidyTexts,
  ratsnestHpwl,
  arrangeLabels,
  fitPanel,
  panelOf,
  PanelProblem,
  planPanel,
  PANEL_METHODS,
  PANEL_RAILS,
  PANEL_SLOTS,
  type PanelSettings,
  arrangeRows,
  tidyRoutedRows,
  type TidyRowsOptions,
  type TidyRowsResult,
  type TidyRowsStep,
  type AutorouteOptions,
  ROUTE_STAGES,
  stageName,
  type RouteProgress,
  type RouteStage,
  autorouteSummary,
  stackupOf,
  widthForImpedance,
  type Stackup,
  planAutoplace,
  planAutoroute,
  addSymbolOp,
  applyOffersOps,
  buildBom,
  partMarks,
  nonThroughVias,
  importReport,
  importReportLines,
  throughViaOps,
  setPartMarkOps,
  fpKey,
  genericPart,
  parseOffersCsv,
  placePartOps,
  saveFootprintOps,
  setPartPropsOps,
  storePartOps,
  type FootprintSpec,
  type Offer,
  computeRatsnest,
  dist,
  extractNetlist,
  formatRuleValue,
  makeSymbol,
  markNoConnectOps,
  newUid,
  padGeom,
  PART_KINDS,
  parseRuleValue,
  pinPoint,
  planPours,
  planSync,
  querySelectorAll,
  refillOps,
  route45,
  RULE_DEFS,
  runDrc,
  runErc,
  sheetOf,
  sheetPath,
  type DocNode,
  type Op,
  type PartKind,
  type RuleDecl,
  type Vec2,
  copyItems,
  pasteOps,
  withJunctionsOps,
  withLabelsOps,
  renameRefOps,
  annotateOps,
  routeWirePath,
  routeConnection,
  wirePathOps,
  pinGridOrigin,
  symbolPinLocals,
  tidyWiresOps,
  schematicGrid,
  setSchematicGridOp,
  PIN_GRIDS,
  WIRE_GRIDS,
  alignOps,
  placeRelativeOps,
  type AlignMode,
  type Side,
  compactBlocksOps,
  setSheetFrameOps,
  localDate,
  sheetFrame,
  addNoteOp,
  addGroupBoxOp,
  groupBoxAround,
  sheetBlocks,
} from '@hassassin/core';
import { buildFab, FabRefused, fabZip, LEAD_KINDS, MODEL_COLOURS, partModelStep, zip, type PartModelResult, type PartModelSpec } from '@hassassin/fab';
import { findingStates, REVIEW_AREAS, agentOpsAllowed, newReasonId, PLACEMENT_RULES, isBroken, reasonsOf, reasonStates, setReasonsOp, type PlaceReason, MEASURES, type ComponentKind, type MeasureId, schematicBlocks, canComment, commentsContainerOps, commentThreads, CommentView, newThreadOps, replyOps, type CommentPlace } from '@hassassin/core';
import { KICAD_MODELS, modelsOf, projectModels, type Vec3 } from '@hassassin/core';
import { boardStepFile, readModel, storeModelOps } from './models.ts';
import { computeGates, SPEC_FIELDS, type Spec } from './gates.ts';
import { aiFlowOf, limitsOf, nextStage, STAGE_TITLES, type AiFlow } from './aiFlow.ts';
import { choiceKey, chooseOps, limitBreaks, type ChoiceCandidate, type ChoiceOffer, type PartChoice } from './partChoice.ts';
import { checkPartData } from './partChecks.ts';
import { automaticFor } from './partBench.ts';
import { ownFinding, placeForComments, postFindingOps, reviewAnswer, reviewNow } from './reviewTools.ts';
import { viewBoard, viewSheet } from './viewBoard.ts';
import { showReason, datasheetLimitOp, KIND_IDS, placementList, rulesList, watchPlacement } from './placementTools.ts';
import { commentCounts, describeThread, isWaiting } from './comments.ts';
import { choicesOf } from './partChoice.ts';
import { editsByHeader, footprintsIn, partEditOps, partTable, readCsv, writeCells, type PartEdit } from './partTable.ts';
import { describeEffect, FIND_KINDS, findInSchematic, findOnBoard, planReplace, replacedParts, type FindKind } from './findReplace.ts';
import { checkAgainstText, partDataKey, PartDataError, readPartData, verificationFor, type PartData } from './partData.ts';
import { comparePins, familyQueries, isPowerNet, mpnMatch, packageFits, pinKey, recommendedKey, type Recommended, type RecommendedPart } from './partPlacement.ts';
import { checkGate, GateError } from './agentGate.ts';
import type { Project } from './project.ts';
import { Library } from './library.ts';
import { parseKicadFootprint, parseKicadSymbolLib } from '@hassassin/kicad-import';

export interface ToolContext {
  writeFile?: (path: string, data: Uint8Array | string) => Promise<void> | void;
  readFile?: (path: string) => Promise<string>;
  /** A file that is not text (a picture). */
  readBytes?: (path: string) => Promise<Uint8Array>;
  /** Extra part/footprint sources (installed KiCad libraries, team library…). */
  library?: Library;
  /** Progress of a long tool (autoroute): one line now and then, e.g. "Routing: 27/32 connections, round 2 · 1 s". */
  onProgress?: (line: string) => void;
  /**
   * Work out a route somewhere else than here (a thread), so that the caller stays reachable and can show the routes
   * held so far. Gets the board as text; nothing is applied. Without it the route is worked out in place.
   */
  route?: (doc: string, copper: string[], opts: AutorouteOptions, onCheck: () => void) => Promise<CheckedRoute>;
  /** The same for resistors into rows on a routed board; `onStep` puts a finished group on the board and throws to stop. */
  tidy?: (doc: string, copper: string[], opts: Omit<TidyRowsOptions, 'onStep'> & { onStep: (s: TidyRowsStep) => void }) => Promise<TidyRowsResult>;
  /** False: whoever asks cannot take pictures; `view_board` answers with the measures instead. */
  pictures?: boolean;
  /** The text of each page of a datasheet the project keeps (A3), by its SHA-256; null when it is not kept. */
  datasheetPages?: (sha256: string) => Promise<string[] | null>;
}

const DEFAULT_LIBRARY = new Library();
const libOf = (ctx: ToolContext) => ctx.library ?? DEFAULT_LIBRARY;

/** Schematic → PCB update with footprints resolved through the library. */
export async function syncPcb(p: Project, ctx: ToolContext) {
  const names = [...p.doc.nodes.values()].filter((n) => n.type === 'symbol' && !n.props.power && n.props.Footprint).map((n) => String(n.props.Footprint));
  const resolveFootprint = await libOf(ctx).resolver(p.doc, names);
  const { ops, report } = planSync(p.doc, p.engine, extractNetlist(p.doc, p.engine), { resolveFootprint, copper: p.copper });
  // Keep a copy of every library footprint the board now uses, so the project stays self-contained.
  const keep: Op[] = [];
  for (const n of new Set(names)) {
    const fp = resolveFootprint(n);
    if (fp && fp.source !== 'generic' && !p.doc.meta[fpKey(n)]) keep.push({ op: 'setMeta', key: fpKey(n), value: { ...fp, name: n } });
  }
  apply(p, 'Update PCB from schematic', [...keep, ...ops]);
  // Pin ↔ pad check (S20) on what the board now holds.
  const pinPad = pinPadCheck(p.doc, { resolve: resolveFootprint }).flatMap(describePinPad);
  return { changed: ops.length > 0, ...report, netsRenamed: report.netsRenamed.map(([a, b]) => `${a} → ${b}`), ...(pinPad.length ? { pinPad } : {}) };
}

function parsePrices(v: unknown): { qty: number; price: number }[] {
  if (Array.isArray(v)) return v.map((x) => ({ qty: num((x as { qty: unknown }).qty, 'qty'), price: num((x as { price: unknown }).price, 'price') }));
  return String(v ?? '')
    .split(/[,;\s]+/)
    .filter(Boolean)
    .map((pair) => {
      const [q, pr] = pair.split(/[:@=]/);
      return { qty: num(q, 'qty'), price: num(pr, 'price') };
    });
}

type Schema = { type: string; description?: string; enum?: readonly string[]; items?: Schema; properties?: Record<string, Schema>; required?: string[] };

export interface ToolDef {
  name: string;
  description: string;
  mutates: boolean;
  input: { type: 'object'; properties: Record<string, Schema>; required?: string[] };
  run: (p: Project, args: Record<string, unknown>, ctx: ToolContext) => unknown | Promise<unknown>;
}

export class ToolError extends Error {}

// ---------------------------------------------------------------- helpers

const str = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !v.trim()) throw new ToolError(`"${name}" must be a non-empty string`);
  return v.trim();
};
const num = (v: unknown, name: string): number => {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ToolError(`"${name}" must be a number`);
  return n;
};
const optNum = (v: unknown, name: string) => (v === undefined || v === null || v === '' ? undefined : num(v, name));
const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);

function apply(p: Project, label: string, ops: Op[], mergeKey?: string): void {
  if (!ops.length) return;
  // Comments of people are theirs, whatever the tool (docs/10, E2).
  const why = agentOpsAllowed(p.doc, ops);
  if (why) throw new ToolError(why);
  // An agent's change past a gate (A13) waits for the user's OK.
  checkGate(p, label, ops);
  // Schematic edits also add / remove junction dots where wires meet.
  p.history.apply(label, withLabelsOps(p.doc, p.engine, p.copper, withJunctionsOps(p.doc, p.engine, ops)), mergeKey);
}

export function summarize(p: Project, n: DocNode) {
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(n.props)) if (v !== '' && k !== 'element') props[k] = v;
  const out: Record<string, unknown> = { uid: n.uid, type: n.type, name: n.name, props };
  if (n.type === 'element' || n.type === 'symbol' || n.type === 'via') {
    const pos = vec(p.engine.get(n.uid, 'position')?.value);
    if (pos) out.position = { x: +pos.x.toFixed(4), y: +pos.y.toFixed(4) };
    const rot = p.engine.get(n.uid, 'rotation')?.value;
    if (typeof rot === 'number') out.rotation = rot;
  }
  if (n.type === 'trace' || n.type === 'via' || n.type === 'fill') {
    const parent = n.parent ? p.doc.nodes.get(n.parent) : undefined;
    if (parent?.type === 'net') out.net = parent.name;
  }
  if (n.type === 'symbol' || n.type === 'label' || n.type === 'wire') {
    const sh = sheetOf(p.doc, n);
    if (sh) out.sheet = sheetPath(p.doc, sh);
  }
  return out;
}

/** "R1" (part), "R1.2" (pin/pad), a uid, or a selector like "net[netClass=power] > trace". */
/** True when a pasted item (uids in `fresh`) lands on a pin, wire end or wire of the rest of the sheet. */
function copyTouches(p: Project, sheetUid: string, fresh: Set<string>): boolean {
  const pts = { old: [] as Vec2[], new: [] as Vec2[] };
  const segs = { old: [] as [Vec2, Vec2][], new: [] as [Vec2, Vec2][] };
  for (const c of p.doc.nodes.get(sheetUid)?.children ?? []) {
    const n = p.doc.nodes.get(c);
    if (!n) continue;
    const side = fresh.has(n.uid) ? 'new' : 'old';
    if (n.type === 'wire') {
      const a = vec(p.engine.get(n.uid, 'start')?.value), b = vec(p.engine.get(n.uid, 'end')?.value);
      if (a && b) (segs[side].push([a, b]), pts[side].push(a, b));
    } else if (n.type === 'symbol') {
      for (const k of n.children) {
        const pn = p.doc.nodes.get(k);
        const local = pn?.type === 'pin' ? vec(p.engine.get(pn.uid, 'position')?.value) : undefined;
        if (local) pts[side].push(symToSheet(symbolFrame(p.engine, n.uid), local));
      }
    } else if (n.type === 'label' || n.type === 'junction') {
      const at = vec(p.engine.get(n.uid, 'position')?.value);
      if (at) pts[side].push(at);
    }
  }
  const onSeg = (q: Vec2, [a, b]: [Vec2, Vec2]) =>
    Math.min(a.x, b.x) - 1e-3 <= q.x && q.x <= Math.max(a.x, b.x) + 1e-3 && Math.min(a.y, b.y) - 1e-3 <= q.y && q.y <= Math.max(a.y, b.y) + 1e-3 &&
    Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) < 1e-3;
  return pts.new.some((q) => segs.old.some((sg) => onSeg(q, sg)) || pts.old.some((r) => Math.abs(r.x - q.x) < 1e-3 && Math.abs(r.y - q.y) < 1e-3)) || pts.old.some((q) => segs.new.some((sg) => onSeg(q, sg)));
}

/** Symbol uids (first unit of each) for a list of references, in the given order. */
function symbolsByRefs(p: Project, refs: string): string[] {
  const out: string[] = [];
  for (const r of refs.split(/[,\s]+/).filter(Boolean)) {
    const n = [...p.doc.nodes.values()].find((x) => x.type === 'symbol' && (String(x.props.ref ?? x.name) === r || x.uid === r));
    if (!n) throw new ToolError(`No schematic symbol ${r}`);
    if (!out.includes(n.uid)) out.push(n.uid);
  }
  return out;
}

/** Apply a move-type edit only if every connection stays as it was. */
const drcErrorCount = (p: Project) => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.severity === 'error' && v.kind !== 'unrouted').length;

/**
 * Add `extra` mm to a net with a serpentine (P10, `planTune`): the first candidate that adds no DRC error
 * is kept, the others are undone. `partner`: the other half of a pair, so bumps go away from it.
 */
function tuneNet(p: Project, net: string, extra: number, opts: { partner?: string; amplitude?: number } = {}): { added: number } | { error: string } {
  const plan = planTune(p.doc, p.engine, net, extra, opts);
  if (!plan.candidates.length) return { error: plan.error ?? 'No trace to tune' };
  const before = drcErrorCount(p);
  for (const c of plan.candidates) {
    apply(p, `Tune length ${net}`, c.ops);
    if (drcErrorCount(p) <= before) return { added: c.added };
    p.history.undo();
  }
  return { error: 'A serpentine on any straight trace of the net would break clearance; move nearby copper or tune it by hand.' };
}

/** Delay per mm (ps) of a net's routed copper, when the stackup gives delays. */
const psPerMm = (l: { length: number; delay?: number } | undefined) => (l && l.delay !== undefined && l.length > 0 ? l.delay / l.length : undefined);

/**
 * Tune differential pairs whose skew is over their limit (rule diffSkewMaxPs, else diffSkewMax compared in
 * time with the pair's delay per mm), or every pair with `all`: the shorter half in time gets a serpentine
 * on the side away from its partner, so both halves arrive together.
 */
function tunePairs(p: Project, opts: { all?: boolean; nets?: string[] } = {}) {
  const ruleOf = (net: string, name: string) => {
    const n = [...p.doc.nodes.values()].find((x) => x.type === 'net' && x.name === net);
    const v = n ? p.engine.get(n.uid, name)?.value : undefined;
    return typeof v === 'number' && v > 0 ? v : undefined;
  };
  const st = stackupOf(p.doc, p.copper);
  const out: { pair: string; skew: number; skewPs?: number; limit?: string; tuned?: string; added?: number; after?: number; afterPs?: number; status: string }[] = [];
  for (const d of diffPairs(netLengths(p.doc, p.engine, st))) {
    if (opts.nets && !opts.nets.includes(d.p) && !opts.nets.includes(d.n)) continue;
    const lens = netLengths(p.doc, p.engine, st);
    const lp = lens.find((l) => l.net === d.p), ln = lens.find((l) => l.net === d.n);
    const k = psPerMm(lp) !== undefined && psPerMm(ln) !== undefined ? (psPerMm(lp)! + psPerMm(ln)!) / 2 : undefined;
    const minOf = (name: string) => [ruleOf(d.p, name), ruleOf(d.n, name)].filter((v): v is number => v !== undefined).reduce((a, b) => Math.min(a, b), Infinity);
    const limPs = Number.isFinite(minOf('diffSkewMaxPs')) ? minOf('diffSkewMaxPs') : undefined;
    const limMm = Number.isFinite(minOf('diffSkewMax')) ? minOf('diffSkewMax') : undefined;
    const limit = limPs !== undefined ? `${limPs} ps` : limMm !== undefined ? `${limMm} mm` : undefined;
    const row = { pair: d.name, skew: d.skew, ...(d.skewPs !== undefined ? { skewPs: d.skewPs } : {}), ...(limit ? { limit } : {}) };
    // Mismatch in time when the stackup gives delays, else in length.
    const inTime = d.skewPs !== undefined && k !== undefined;
    const over = limPs !== undefined && inTime ? d.skewPs! > limPs : limMm !== undefined ? (inTime ? d.skewPs! > limMm * k! : d.skew > limMm) : !!opts.all;
    if (!over && !(opts.all && d.skew > 0.02)) {
      out.push({ ...row, status: limit ? 'within the limit' : 'no limit set' });
      continue;
    }
    const pShort = inTime ? lp!.delay! < ln!.delay! : lp!.length < ln!.length;
    const [short, long] = pShort ? [lp!, ln!] : [ln!, lp!];
    const extra = inTime ? (long.delay! - short.delay!) / psPerMm(short)! : long.length - short.length;
    const r = tuneNet(p, short.net, extra, { partner: long.net });
    if ('error' in r) {
      out.push({ ...row, tuned: short.net, status: r.error });
      continue;
    }
    const after = diffPairs(netLengths(p.doc, p.engine, st)).find((x) => x.p === d.p && x.n === d.n)!;
    out.push({ ...row, tuned: short.net, added: r.added, after: after.skew, ...(after.skewPs !== undefined ? { afterPs: after.skewPs } : {}), status: 'tuned' });
  }
  return out;
}

/**
 * Tune length-match groups (net property lengthGroup): every net slower than the group's slowest net by
 * more than the tolerance (rule lengthMatchPs, else lengthMatch compared in time with the net's delay per
 * mm; with `all` and no rule, 0.05 mm) gets a serpentine up to it. The halves of a pair in the group get
 * their bumps away from their partner.
 */
function tuneGroups(p: Project, opts: { all?: boolean; groups?: string[] } = {}) {
  const ruleOf = (net: string, name: string) => {
    const n = [...p.doc.nodes.values()].find((x) => x.type === 'net' && x.name === net);
    const v = n ? p.engine.get(n.uid, name)?.value : undefined;
    return typeof v === 'number' && v > 0 ? v : undefined;
  };
  const st = stackupOf(p.doc, p.copper);
  const partnerOf = new Map<string, string>();
  for (const d of diffPairs(netLengths(p.doc, p.engine, st))) partnerOf.set(d.p, d.n).set(d.n, d.p);
  const out: { group: string; spread: number; spreadPs?: number; limit?: string; target: string; nets: { net: string; before: number; after?: number; added?: number; status: string }[]; afterSpread?: number; afterSpreadPs?: number; status: string }[] = [];
  for (const g0 of lengthGroups(netLengths(p.doc, p.engine, st).filter((l) => l.segments))) {
    if (opts.groups && !opts.groups.includes(g0.group)) continue;
    const lens = () => netLengths(p.doc, p.engine, st).filter((l) => l.group === g0.group && l.segments);
    const ls = lens();
    const inTime = ls.every((l) => psPerMm(l) !== undefined);
    const time = (l: { length: number; delay?: number }) => (inTime ? l.delay! : l.length);
    const slowest = ls.reduce((a, b) => (time(b) > time(a) ? b : a));
    const minOf = (name: string) => ls.map((l) => ruleOf(l.net, name)).filter((v): v is number => v !== undefined).reduce((a, b) => Math.min(a, b), Infinity);
    const limPs = Number.isFinite(minOf('lengthMatchPs')) ? minOf('lengthMatchPs') : undefined;
    const limMm = Number.isFinite(minOf('lengthMatch')) ? minOf('lengthMatch') : undefined;
    const limit = limPs !== undefined ? `${limPs} ps` : limMm !== undefined ? `${limMm} mm` : undefined;
    const row = { group: g0.group, spread: g0.spread, ...(g0.spreadPs !== undefined ? { spreadPs: g0.spreadPs } : {}), ...(limit ? { limit } : {}), target: slowest.net };
    if (!limit && !opts.all) {
      out.push({ ...row, nets: [], status: 'no limit set (rule lengthMatch or lengthMatchPs, or all=true)' });
      continue;
    }
    // Allowed lag of a net behind the slowest one, in the group's unit (ps or mm).
    const lag = (l: { length: number; delay?: number }) =>
      limPs !== undefined && inTime ? limPs : (limMm ?? 0.05) * (inTime ? psPerMm(l)! : 1);
    const nets: { net: string; before: number; after?: number; added?: number; status: string }[] = [];
    for (const l of ls) {
      if (l.net === slowest.net) continue;
      const behind = time(slowest) - time(l);
      if (behind <= lag(l)) {
        nets.push({ net: l.net, before: l.length, status: 'within the limit' });
        continue;
      }
      const extra = inTime ? behind / psPerMm(l)! : behind;
      const partner = partnerOf.get(l.net);
      const r = tuneNet(p, l.net, extra, partner ? { partner } : {});
      const now = lens().find((x) => x.net === l.net);
      nets.push('error' in r ? { net: l.net, before: l.length, status: r.error } : { net: l.net, before: l.length, after: now?.length, added: r.added, status: 'tuned' });
    }
    const g1 = lengthGroups(lens()).find((x) => x.group === g0.group)!;
    const left = nets.filter((n) => n.status !== 'tuned' && n.status !== 'within the limit').length;
    out.push({ ...row, nets, afterSpread: g1.spread, ...(g1.spreadPs !== undefined ? { afterSpreadPs: g1.spreadPs } : {}), status: left ? `${left} net(s) could not be tuned` : nets.some((n) => n.status === 'tuned') ? 'tuned' : 'within the limit' });
  }
  return out;
}

function applyKeepingConnections(p: Project, label: string, ops: Op[]): void {
  if (!ops.length) return;
  const before = groupsOf(p);
  apply(p, label, ops);
  if (JSON.stringify(groupsOf(p)) !== JSON.stringify(before)) {
    p.history.undo();
    throw new ToolError(`${label} would change connections (pins or wires would land on other nets). Make room first, or move the parts one by one with move_symbol.`);
  }
}

/** Connectivity as sorted pin groups ("R1.1 C1.1"), nets with one pin left out. */
function groupsOf(p: Project): string[] {
  return extractNetlist(p.doc, p.engine).nets.map((n) => n.pins.map((x) => `${x.ref}.${x.pin}`).sort().join(' ')).filter((g0) => g0.includes(' ')).sort();
}

export function resolveTargets(p: Project, target: string): DocNode[] {
  const t = target.trim();
  const byUid = p.doc.nodes.get(t) ?? (t.startsWith('#') ? p.doc.nodes.get(t.slice(1)) : undefined);
  if (byUid) return [byUid];
  // A list of uids / refs / pins ("tr1, tr2", "R1 R2 C3", "#tr1, #tr2"): the union.
  if (/[,\s]/.test(t) && !/[[\]>:()*=]/.test(t)) {
    const parts = t.split(/[,\s]+/).filter(Boolean);
    const out: DocNode[] = [];
    let all = true;
    for (const part of parts) {
      const one = p.doc.nodes.get(part) ?? (part.startsWith('#') ? p.doc.nodes.get(part.slice(1)) : undefined);
      if (one) out.push(one);
      else if (/^[A-Za-z#_]*[A-Za-z]+\d+[A-Za-z]?(\.[\w+~-]+)?$/.test(part)) {
        const hits = resolveTargets(p, part);
        if (hits.length) out.push(...hits);
        else all = false;
      } else all = false;
    }
    if (all && out.length) return [...new Map(out.map((n) => [n.uid, n])).values()];
  }
  if (/^[A-Za-z#_]*[A-Za-z]+\d+[A-Za-z]?$/.test(t)) {
    const hits = [...p.doc.nodes.values()].filter((n) => (n.type === 'element' || n.type === 'symbol') && (n.name === t || n.props.ref === t));
    if (hits.length) return hits;
  }
  const pin = /^([A-Za-z#_]*[A-Za-z]+\d+[A-Za-z]?)\.([\w+~-]+)$/.exec(t);
  if (pin) {
    const out: DocNode[] = [];
    for (const n of p.doc.nodes.values()) {
      if ((n.type === 'pad' || n.type === 'pin') && String(n.props.number ?? n.name) === pin[2]) {
        const parent = n.parent ? p.doc.nodes.get(n.parent) : undefined;
        if (parent && (parent.name === pin[1] || parent.props.ref === pin[1])) out.push(n);
      }
    }
    return out; // looks like REF.PIN: never fall through to selector parsing
  }
  try {
    return querySelectorAll(p.doc, t);
  } catch (e) {
    const quoted = quoteSelectorIds(t);
    const hint = quoted !== t ? ` Names with ( ) : , or spaces must be quoted: ${quoted}` : '';
    throw new ToolError(`"${t}" is not a part, pin, uid or valid selector: ${(e as Error).message}.${hint}`);
  }
}

/** Quote every #id in a selector that holds characters the bare form does not allow, e.g. net#Net-(U1-SW1) → net#"Net-(U1-SW1)". */
export function quoteSelectorIds(sel: string): string {
  return sel.replace(/#(?!["'])([^\s>,[\]"']+)/g, (m, id: string) => (/[():*=]/.test(id) ? `#"${id}"` : m));
}

/** The copper layers named in a tool argument (default every copper layer). */
function boardLayersArg(p: Project, v: unknown): string[] {
  if (v === undefined || v === null || v === '' || v === '*' || String(v).toLowerCase() === 'all') return [...p.copper];
  const ls = String(v).split(/[\s,]+/).filter(Boolean);
  const bad = ls.filter((l) => !p.copper.includes(l));
  if (bad.length) throw new ToolError(`Unknown copper layer ${bad.join(', ')}. Layers: ${p.copper.join(', ')}`);
  return ls;
}

/** An outline from tool arguments: points ("x y, …") or a rectangle (x, y top-left, width, height). */
/** A rectangle's corners, rounded with radius `radius` (at most half a side). */
function roundedRect(x: number, y: number, w: number, h: number, radius: number): Vec2[] {
  const r = Math.min(radius, w / 2, h / 2);
  if (!(r > 0.01)) return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  const pts: Vec2[] = [];
  const corner = (cx: number, cy: number, from: number) => {
    for (let k = 0; k <= 8; k++) {
      const t = ((from + (k / 8) * 90) * Math.PI) / 180;
      const q = { x: +(cx + Math.cos(t) * r).toFixed(4), y: +(cy + Math.sin(t) * r).toFixed(4) };
      // Half-round ends: the last point of one corner is the first of the next.
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(last.x - q.x, last.y - q.y) > 1e-6) pts.push(q);
    }
  };
  corner(x + r, y + r, 180);
  corner(x + w - r, y + r, 270);
  corner(x + w - r, y + h - r, 0);
  corner(x + r, y + h - r, 90);
  if (Math.hypot(pts[0]!.x - pts[pts.length - 1]!.x, pts[0]!.y - pts[pts.length - 1]!.y) < 1e-6) pts.pop();
  return pts;
}

/** Whether some pour holds copper: then it is filled again when the board under it changes. */
const poursFilled = (p: Project) => [...p.doc.nodes.values()].some((n) => n.type === 'fill' && Object.values((n.data?.fills ?? {}) as Record<string, unknown[]>).some((l) => l.length));

function outlineArg(a: Record<string, unknown>, required: boolean): Vec2[] | undefined {
  if (typeof a.points === 'string' && a.points.trim()) {
    const pts = parsePoints(a.points);
    if (!pts) throw new ToolError('points: at least three "x y" pairs in mm, e.g. "100 100, 140 100, 140 130"');
    return pts;
  }
  if (a.width !== undefined || a.height !== undefined || a.x !== undefined) {
    const x = num(a.x, 'x');
    const y = num(a.y, 'y');
    const w = num(a.width, 'width');
    const h = num(a.height, 'height');
    if (w <= 0 || h <= 0) throw new ToolError('width and height must be positive');
    return [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
  }
  if (required) throw new ToolError('Give the area: points, or x, y, width and height.');
  return undefined;
}

/** A container of the layout by name (created with the returned ops when missing), and where to add into it. */
function layoutContainer(p: Project, name: string): { uid: string; index: number; ops: Op[] } {
  const layout = [...p.doc.nodes.values()].find((n) => n.type === 'layout');
  if (!layout) throw new ToolError('The project has no board yet.');
  const c = layout.children.map((u) => p.doc.nodes.get(u)!).find((n) => n?.type === 'container' && n.name === name);
  if (c) return { uid: c.uid, index: c.children.length, ops: [] };
  const uid = newUid('ct');
  return { uid, index: 0, ops: [{ op: 'add', parent: layout.uid, index: layout.children.length, tree: { nodes: [{ uid, type: 'container', name, props: {}, rules: [], parent: layout.uid, children: [] }] } }] };
}

/**
 * A new board outline in place of the old one, as one undo step: cut-outs stay (all but those `dropCutout`
 * names), dimensions of the board go with its sides, and filled pours are filled again. Returns the number of cut-outs kept.
 */
function replaceOutline(p: Project, label: string, board: DocNode, nodes: DocNode[], dropCutout?: (n: DocNode) => boolean): number {
  const ops: Op[] = [];
  const old = boardOutline(p.doc, p.engine);
  const cuts = new Set(old.uids.slice(1).flat());
  // Before there was an outline, the cut-outs are known by their mark only.
  for (const n of p.doc.nodes.values()) if (n.props.cutout === true) cuts.add(n.uid);
  const gone: string[] = [];
  let kept = 0;
  for (const n of p.doc.nodes.values()) {
    if (!['line', 'arc', 'circle', 'polygon', 'rectangle'].includes(n.type)) continue;
    if (p.engine.get(n.uid, 'layer')?.value !== 'Edge.Cuts') continue;
    const parent = n.parent ? p.doc.nodes.get(n.parent) : undefined;
    if (parent?.type === 'element') continue; // cut-outs belonging to parts stay
    if (cuts.has(n.uid) && !dropCutout?.(n)) {
      // Marked from now on: the new board may be the smaller loop.
      if (n.props.cutout !== true) ops.push({ op: 'setProp', uid: n.uid, key: 'cutout', value: true });
      kept++;
      continue;
    }
    gone.push(n.uid);
  }
  ops.push(...releaseAnchorsOps(p.doc, p.engine, gone, outlineMove(old.loops[0] ?? [], nodeCorners(nodes.filter((n) => n.props.cutout !== true)))));
  for (const uid of gone) ops.push({ op: 'remove', uid });
  const at = board.children.filter((c) => !gone.includes(c)).length;
  nodes.forEach((n, i) => ops.push({ op: 'add', parent: board.uid, index: at + i, tree: { nodes: [n] } }));
  const key = newUid('edge');
  apply(p, label, ops, key);
  if (poursFilled(p)) apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops, key);
  p.history.seal();
  return kept;
}

const r5 = (q: Vec2): Vec2 => ({ x: Math.round(q.x * 1e5) / 1e5, y: Math.round(q.y * 1e5) / 1e5 });

/** The drawing nodes of a DXF's shapes. */
function shapeNodes(shapes: DxfShape[], move: (q: Vec2) => Vec2, parent: string, layer: string, width: number, props: DocNode['props'] = {}): DocNode[] {
  const f = (q: Vec2) => r5(move(q));
  const node = (type: DocNode['type'], rules: RuleDecl[]): DocNode => ({ uid: newUid('gr'), type, name: '', props: { ...props }, rules: [...rules, { name: 'layer', value: layer }, { name: 'strokeWidth', value: width }], parent, children: [] });
  return shapes.flatMap((s): DocNode[] => {
    if (s.k === 'line') return [node('line', [{ name: 'start', value: f(s.a) }, { name: 'end', value: f(s.b) }])];
    if (s.k === 'arc') return [node('arc', [{ name: 'start', value: f(s.a) }, { name: 'mid', value: f(s.m) }, { name: 'end', value: f(s.b) }])];
    if (s.k === 'circle') return [node('circle', [{ name: 'center', value: f(s.c) }, { name: 'radius', value: Math.round(s.r * 1e5) / 1e5 }])];
    if (s.closed && s.pts.length > 2) return [node('polygon', [{ name: 'points', value: s.pts.map(f) }])];
    return s.pts.slice(1).map((b, i) => node('line', [{ name: 'start', value: f(s.pts[i]!) }, { name: 'end', value: f(b) }]));
  });
}

/** Placed parts (all, or by reference) and their library footprints. */
async function libraryParts(p: Project, refs: unknown, ctx: ToolContext) {
  const want = refs === undefined ? null : (Array.isArray(refs) ? refs : String(refs).split(/[,\s]+/)).map(String).filter(Boolean);
  const all = [...p.doc.nodes.values()].filter((n) => n.type === 'element' && !n.props.placeholder);
  const parts = want ? want.map((r) => {
    const el = all.find((n) => n.name === r || n.uid === r);
    if (!el) throw new ToolError(`No part ${r} on the board`);
    return el;
  }) : all;
  return { parts, resolve: await libOf(ctx).libraryResolver(p.doc, parts.map((n) => String(n.props.Footprint ?? ''))) };
}

/** Board items by targets (uids, references, selectors), each with the rest of its group. */
function boardItems(p: Project, v: unknown): string[] {
  const list = (Array.isArray(v) ? v : [v]).map((t) => str(t, 'targets'));
  const byName = (t: string) => [...p.doc.nodes.values()].filter((n) => n.type === 'group' && n.name && n.name === t);
  const hits = list.flatMap((t) => {
    const g = byName(t);
    const h = g.length ? g : resolveTargets(p, t);
    if (!h.length) throw new ToolError(`Nothing on the board matches "${t}".`);
    return h;
  });
  const out = withGroups(p.doc, hits.map((n) => n.uid)).filter((u) => isBoardMovable(p.doc, p.doc.nodes.get(u)!));
  if (!out.length) throw new ToolError('No parts, traces, vias, pours or drawings of the board among the targets.');
  return out;
}

const nameItem = (n: DocNode) => (n.type === 'element' ? n.name : `${n.type} ${n.uid}`);

/** The layer for drawings that are not made: the drawing layer where the project has one, else the assembly drawing. */
const notesLayer = (p: Project) => (p.layers.some((l) => l.name === 'Dwgs.User') ? 'Dwgs.User' : 'F.Fab');

/** A point of a dimension from a tool argument. */
function dimensionPoint(p: Project, v: unknown, name: string): DimensionSnap {
  const t = str(v, name).trim();
  const side = /^board[:.\s](left|right|top|bottom)$/i.exec(t);
  if (side) {
    const s = boardSideAnchor(p.doc, p.engine, side[1]!.toLowerCase() as 'left');
    if (!s) throw new ToolError(`${name}: the board has no closed outline yet.`);
    return s;
  }
  const xy = /^\(?\s*(-?[\d.]+)\s*[,\s]\s*(-?[\d.]+)\s*\)?$/.exec(t);
  if (xy) return { at: { x: Number(xy[1]), y: Number(xy[2]) }, what: 'free' };
  const end = /^(.+):(start|end|mid|center|\d+)$/.exec(t);
  const n = resolveTargets(p, end && p.doc.nodes.has(end[1]!) ? end[1]! : t).find((x) => ['element', 'pad', 'via'].includes(x.type) || (end && x.uid === end[1]));
  const anchor = n && (end && n.uid === end[1] ? (/^\d/.test(end[2]!) ? { uid: n.uid, i: Number(end[2]) } : { uid: n.uid, key: end[2]! }) : { uid: n.uid, ...(n.type === 'pad' && n.parent ? { ref: p.doc.nodes.get(n.parent)!.name, pad: String(n.props.number ?? n.name) } : {}) });
  const at = anchor && anchorPoint(p.doc, p.engine, anchor);
  if (!at) throw new ToolError(`${name}: "${t}" is not a point. Give a pad (U1.3), a part (H1), a via, board:left, board:right, board:top, board:bottom, a drawing's end (uid:start) or "x y" in mm.`);
  return { at, what: 'centre', anchor };
}

const DIMENSION_LOOK = {
  layer: { type: 'string' }, size: { type: 'number', description: 'Text height, mm' }, units: { type: 'string', enum: ['mm', 'in', 'mil'] }, precision: { type: 'number', description: 'Digits after the point, 0-5' },
  prefix: { type: 'string' }, suffix: { type: 'string', description: 'e.g. " ±0.1"' }, text: { type: 'string', description: 'In place of the measured value; "" measures again' }, text_place: { type: 'string', enum: ['above', 'inline'] },
};
function dimensionLook(p: Project, a: Record<string, unknown>): { props: Partial<DimensionProps>; layer?: string; size?: number } {
  const props: Partial<DimensionProps> = {};
  if (a.units !== undefined) {
    if (!['mm', 'in', 'mil'].includes(String(a.units))) throw new ToolError('units: mm, in or mil');
    props.units = a.units as DimensionProps['units'];
  }
  const d = optNum(a.precision, 'precision');
  if (d !== undefined) {
    if (d < 0 || d > 5 || d % 1) throw new ToolError('precision: a whole number from 0 to 5');
    props.precision = d;
  }
  if (typeof a.prefix === 'string') props.prefix = a.prefix;
  if (typeof a.suffix === 'string') props.suffix = a.suffix;
  if (typeof a.text === 'string') props.override = a.text;
  if (a.text_place !== undefined) {
    if (a.text_place !== 'above' && a.text_place !== 'inline') throw new ToolError('text_place: above or inline');
    props.textMode = a.text_place;
  }
  const size = optNum(a.size, 'size');
  if (size !== undefined && !(size > 0.1 && size <= 20)) throw new ToolError('size: a text height from 0.1 to 20 mm');
  const layer = typeof a.layer === 'string' && a.layer ? a.layer : undefined;
  if (layer && !p.layers.some((l) => l.name === layer)) throw new ToolError(`Unknown layer ${layer}. Layers: ${p.layers.map((l) => l.name).join(', ')}`);
  return { props, ...(layer ? { layer } : {}), ...(size ? { size } : {}) };
}
function describeDimension(p: Project, uid: string) {
  const n = p.doc.nodes.get(uid)!;
  const d = dimensionLayout(p.doc, p.engine, n);
  const an = dimensionAnchors(n);
  const of = (k: 'start' | 'end') => {
    const x = an[k] && p.doc.nodes.get(an[k]!.uid);
    return x ? (x.type === 'pad' ? `${an[k]!.ref ?? ''}.${an[k]!.pad ?? x.name}` : x.type === 'element' ? x.name : p.engine.get(x.uid, 'layer')?.value === 'Edge.Cuts' ? 'board outline' : `${x.type} ${x.uid}`) : null;
  };
  return { uid, kind: dimensionProps(n).kind, layer: d?.layer, text: d?.text, mm: d && Math.round(d.length * 1e4) / 1e4, from: d?.a, to: d?.b, follows: [of('start'), of('end')] };
}

/** The next free reference with this prefix (H1, H2 …). */
function nextRef(p: Project, prefix: string): string {
  const used = new Set([...p.doc.nodes.values()].filter((n) => n.type === 'element').map((n) => n.name));
  let i = 1;
  while (used.has(`${prefix}${i}`)) i++;
  return `${prefix}${i}`;
}

/** Place a part that exists only on the board (mounting hole, fiducial). */
function placeBoardOnly(p: Project, fp: FootprintSpec, ref: string, at: Vec2, net: string | null, value: string) {
  if ([...p.doc.nodes.values()].some((n) => n.type === 'element' && n.name === ref)) throw new ToolError(`${ref} is already on the board`);
  const comps = layoutContainer(p, 'Components');
  const nodes = footprintNodes(fp, { ref, value, copper: p.copper, position: at, props: { boardOnly: true }, netOf: () => net });
  nodes[0]!.parent = comps.uid;
  apply(p, `Add ${ref}`, [...comps.ops, { op: 'add', parent: comps.uid, index: comps.index, tree: { nodes } }]);
  return { ref, footprint: fp.name, at, ...(net ? { net } : {}) };
}

function one(p: Project, target: string, type?: DocNode['type']): DocNode {
  const hits = resolveTargets(p, target).filter((n) => !type || n.type === type);
  if (!hits.length) throw new ToolError(`Nothing matches "${target}"${type ? ` (looking for a ${type})` : ''}`);
  return hits[0]!;
}

/** A sheet pin written "Block:PIN" (block name or sub-sheet path, then the pin name). */
function sheetPinOf(p: Project, ref: string): { pin: DocNode; at: Vec2; sheet: DocNode } | null {
  const m = /^(.+):([^:]+)$/.exec(ref.trim());
  if (!m) return null;
  const want = m[1]!.replace(/^\/|\/$/g, '');
  const blocks = [...p.doc.nodes.values()].filter((n) => n.type === 'block' && (n.name === want || sheetPath(p.doc, sheetOfBlock(p.doc, n) ?? n).replace(/^\/|\/$/g, '') === want));
  if (!blocks.length) return null;
  const block = blocks[0]!;
  const pin = block.children.map((c) => p.doc.nodes.get(c)).find((n) => n?.type === 'sheetPin' && n.name === m[2]);
  if (!pin) {
    const names = block.children.map((c) => p.doc.nodes.get(c)).filter((n) => n?.type === 'sheetPin').map((n) => n!.name);
    throw new ToolError(`Block ${block.name} has no sheet pin "${m[2]}"${names.length ? ` (it has ${names.join(', ')})` : ''}. Sheet pins appear when you add hierarchical labels inside the sub-sheet (add_label kind=hier).`);
  }
  const at = vec(p.engine.get(pin.uid, 'position')?.value);
  const sheet = block.parent ? p.doc.nodes.get(block.parent) : undefined;
  if (!at || sheet?.type !== 'sheet') throw new ToolError(`Sheet pin ${ref} has no position`);
  return { pin, at, sheet };
}

function pinOf(p: Project, ref: string): { pin: DocNode; at: Vec2; sheet: DocNode } {
  const sp = sheetPinOf(p, ref);
  if (sp) return sp;
  const pin = one(p, ref, 'pin');
  const at = pinPoint(p.doc, p.engine, pin);
  const sheet = sheetOf(p.doc, pin);
  if (!at || !sheet) throw new ToolError(`Pin ${ref} has no position`);
  return { pin, at, sheet };
}

/** "U1.IN" → "U1.1" (a pin given by name), "U1.3" as it is; throws when the part has no such pin. */
function pinByName(p: Project, end: string): string {
  const [ref, pin] = [end.slice(0, end.indexOf('.')), end.slice(end.indexOf('.') + 1)];
  const syms = [...p.doc.nodes.values()].filter((n) => n.type === 'symbol' && String(n.props.ref ?? n.name) === ref);
  if (!syms.length) throw new ToolError(`No part ${ref}`);
  const pins = syms.flatMap((s) => s.children.map((c) => p.doc.nodes.get(c)!).filter((n) => n?.type === 'pin'));
  if (pins.some((n) => String(n.props.number ?? n.name) === pin)) return `${ref}.${pin}`;
  const byName = pins.filter((n) => pinKey(String(n.props.pinName ?? '')) === pinKey(pin));
  if (byName.length === 1) return `${ref}.${String(byName[0]!.props.number ?? byName[0]!.name)}`;
  throw new ToolError(byName.length ? `${ref} has several pins named ${pin}: give the number.` : `${ref} has no pin ${pin} (pins: ${pins.map((n) => `${n.props.number} ${n.props.pinName ?? ''}`.trim()).join(', ')}).`);
}

/** The middle of a placed symbol's pins (for placing parts around it). */
function symbolCenter(p: Project, ref: string): Vec2 {
  const pts = [...p.doc.nodes.values()]
    .filter((n) => n.type === 'pin' && n.parent && String(p.doc.nodes.get(n.parent)?.props.ref ?? p.doc.nodes.get(n.parent)?.name) === ref)
    .map((n) => pinPoint(p.doc, p.engine, n))
    .filter((v): v is Vec2 => !!v);
  if (!pts.length) throw new ToolError(`No part ${ref}`);
  return { x: pts.reduce((s, v) => s + v.x, 0) / pts.length, y: pts.reduce((s, v) => s + v.y, 0) / pts.length };
}

/** A9 checks for a form, with a library footprint of its package and the distributor's package when known. */
async function runPartChecks(p: Project, rec: PartData, ctx: ToolContext, tolerance?: number, footprint?: FootprintSpec | null) {
  const pkg = rec.package?.name?.value ?? '';
  let libraryFootprint: FootprintSpec | null = null;
  if (pkg) {
    const lib = libOf(ctx);
    for (const f of await lib.searchFootprints(p.doc, pkg.replace(/-/g, ' '), 40).catch(() => [])) {
      if (f.source === 'project' || !packageFits(f.name, pkg)) continue;
      libraryFootprint = await lib.getFootprint(p.doc, f.name).catch(() => null);
      if (libraryFootprint) break;
    }
  }
  const distributorPackage = choicesOf(p.doc).flatMap((c) => c.candidates).find((c) => c.mpn.toUpperCase() === rec.mpn.toUpperCase() && c.package)?.package ?? null;
  return checkPartData(rec, { libraryFootprint, distributorPackage, ...(tolerance !== undefined ? { tolerance } : {}), ...(footprint ? { footprint } : {}) });
}

function summarizeChecks(checks: NonNullable<PartData['checks']>) {
  return {
    passed: checks.filter((c) => c.result === 'pass').length,
    failed: checks.filter((c) => c.result === 'fail').map((c) => ({ check: c.label, details: c.details })),
    skipped: checks.filter((c) => c.result === 'skipped').map((c) => `${c.label}: ${c.details[0]}`),
  };
}

/** "B" / "b" / "2" → 2, checked against the number of units. */
function parseUnit(v: string, count: number): number {
  const t = v.trim().replace(/\s*\(power\)$/i, '');
  let n = /^\d+$/.test(t) ? Number(t) : 0;
  if (!n && /^[A-Za-z]+$/.test(t)) for (const ch of t.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  if (!(n >= 1 && n <= count)) throw new ToolError(`Unit "${v}" does not exist; this part has ${Array.from({ length: count }, (_, i) => unitLetter(i + 1)).join(', ')}`);
  return n;
}

function unitReport(p: Project, ref: string) {
  const any = [...placedUnits(p.doc, ref).values()][0]?.[0];
  const st = any ? unitsOf(p.doc, any) : null;
  return { ref, units: st?.units.map((u) => ({ unit: u.label, placed: u.placed })) ?? [] };
}

function sheetByName(p: Project, name?: unknown): DocNode {
  const sheets = [...p.doc.nodes.values()].filter((n) => n.type === 'sheet');
  if (!sheets.length) throw new ToolError('The project has no schematic yet (use new_project, or import a .kicad_sch).');
  if (typeof name === 'string' && name.trim()) {
    const s = sheets.find((x) => x.name === name || sheetPath(p.doc, x) === name);
    if (!s) throw new ToolError(`No sheet "${name}". Sheets: ${sheets.map((x) => sheetPath(p.doc, x)).join(', ')}`);
    return s;
  }
  return sheets[0]!;
}

function checks(p: Project) {
  const ratsnest = computeRatsnest(p.doc, p.engine, p.copper);
  const hasSch = [...p.doc.nodes.values()].some((n) => n.type === 'sheet');
  return { ratsnest, erc: hasSch ? runErc(p.doc, p.engine) : null, drc: runDrc(p.doc, p.engine, p.copper, { ratsnest }) };
}

function countBy<T extends { kind: string }>(list: T[]) {
  const by: Record<string, number> = {};
  for (const v of list) by[v.kind] = (by[v.kind] ?? 0) + 1;
  return by;
}

const TARGET: Schema = { type: 'string', description: 'A part ("R1"), a pin/pad ("R1.2"), a uid, or a CSS-like selector (e.g. "net[netClass=power] > trace")' };

// ---------------------------------------------------------------- tools

export const TOOLS: ToolDef[] = [
  {
    name: 'project_status',
    description: 'Overview of the project: counts, layers, sheets, check results, the signal class of each net that is not general (and how many are not applied yet), and the stage gates (requirements → schematic → components → layout → review → fabrication). Start here.',
    mutates: false,
    input: { type: 'object', properties: {} },
    run: (p) => {
      const nodes = [...p.doc.nodes.values()];
      const count = (t: string) => nodes.filter((n) => n.type === t).length;
      const c = checks(p);
      return {
        name: p.name,
        counts: { parts: count('element'), symbols: nodes.filter((n) => n.type === 'symbol' && !n.props.power).length, pads: count('pad'), nets: count('net'), traces: count('trace'), vias: count('via'), pours: count('fill'), sheets: count('sheet') },
        copperLayers: p.copper,
        schematicGrid: schematicGrid(p.doc),
        layoutGrid: layoutGrid(p.doc, p.engine),
        board: (() => {
          const loop = boardOutline(p.doc, p.engine).loops[0];
          if (!loop) return 'no outline';
          const xs = loop.map((q) => q.x);
          const ys = loop.map((q) => q.y);
          return { width: +(Math.max(...xs) - Math.min(...xs)).toFixed(2), height: +(Math.max(...ys) - Math.min(...ys)).toFixed(2), minX: +Math.min(...xs).toFixed(2), minY: +Math.min(...ys).toFixed(2), points: loop.length };
        })(),
        sheets: nodes.filter((n) => n.type === 'sheet').map((s) => sheetPath(p.doc, s)),
        checks: {
          erc: c.erc ? countBy(c.erc.violations) : 'no schematic',
          drc: countBy(c.drc.violations),
          unroutedConnections: c.ratsnest.lines.length,
        },
        ...(commentThreads(p.doc).length ? { comments: commentCounts(p.doc) } : {}),
        gates: computeGates({ doc: p.doc, erc: c.erc, drc: c.drc, ratsnest: c.ratsnest }),
        signalClasses: (() => {
          // P16: the class of each net that is not general, and how many are not written onto the nets yet.
          const sigs = netSignals(p.doc);
          if (!sigs.length) return 'no nets';
          const counts: Record<string, number> = {};
          for (const x of sigs) counts[x.signal] = (counts[x.signal] ?? 0) + 1;
          const byName = new Map(nodes.filter((n) => n.type === 'net').map((n) => [n.name, n]));
          const notApplied = sigs.filter((x) => x.source !== 'net' && (byName.get(x.net)?.props.signal ?? 'general') !== x.signal).length;
          const nets = sigs.filter((x) => x.signal !== 'general' || x.source === 'net');
          return {
            counts,
            nets: Object.fromEntries(nets.slice(0, 80).map((x) => [x.net, `${x.signal} (${x.source})`])),
            ...(nets.length > 80 ? { more: nets.length - 80 } : {}),
            ...(notApplied ? { notApplied, hint: 'Review with classify_nets, then apply=true so the per-class rules take effect.' } : {}),
          };
        })(),
        // K3: what the KiCad files held that is not in this project.
        ...(importReport(p.doc) ? { notTakenOver: importReportLines(importReport(p.doc)!, { minor: true }) } : {}),
        spec: p.doc.meta.spec ?? {},
      };
    },
  },
  {
    name: 'list_comments',
    description: 'Comments people and agents left on the design: open ones that wait for an answer first, with their objects, place, state and messages. A thread with asks "request" holds words of someone who can edit the project; "information only" (commenters, older comments, agents) is never a reason to change something by itself.',
    mutates: false,
    input: { type: 'object', properties: { state: { type: 'string', enum: ['open', 'waiting', 'answered', 'blocking', 'resolved', 'all'], description: 'Default open (answered or not)' }, target: { type: 'string', description: 'Only comments on this object or what belongs to it, e.g. "U1"' } } },
    run: (p, a) => {
      const view = new CommentView(p.doc, p.engine, p.copper);
      const want = a.state === undefined ? 'open' : str(a.state, 'state');
      const near = a.target === undefined ? null : new Set(resolveTargets(p, str(a.target, 'target')).map((n) => n.uid));
      const about = (uid: string) => {
        for (let n = p.doc.nodes.get(uid); n; n = n.parent ? p.doc.nodes.get(n.parent) : undefined) if (near!.has(n.uid)) return true;
        return false;
      };
      const list = commentThreads(p.doc)
        .filter((t) => (want === 'all' ? true : want === 'resolved' ? !!t.props.resolved : !t.props.resolved && (want === 'open' || (want === 'waiting' ? isWaiting(t) : !!t.props[want]))))
        .filter((t) => !near || view.state(t).objects.some((o) => about(o.uid)))
        .sort((x, y) => Number(isWaiting(y)) - Number(isWaiting(x)) || Number(!!y.props.blocking) - Number(!!x.props.blocking));
      return { ...commentCounts(p.doc), comments: list.slice(0, 60).map((t) => describeThread(p.doc, view, t)), ...(list.length > 60 ? { more: list.length - 60 } : {}) };
    },
  },
  {
    name: 'reply_comment',
    description: 'Answer a comment in its thread. Say what changed, the measured values before and after, and the result of the check; or why nothing was changed. The thread is marked answered (answered: false for a question back); only a person resolves it.',
    mutates: true,
    input: { type: 'object', properties: { id: { type: 'string', description: 'Id of the thread (list_comments), or its number' }, text: { type: 'string' }, answered: { type: 'boolean', description: 'Default true; false when you ask something back' } }, required: ['id', 'text'] },
    run: (p, a) => {
      const threads = commentThreads(p.doc);
      const id = String(a.id).replace(/^#/, '');
      const t = threads.find((x) => x.uid === id) ?? (/^\d+$/.test(id) ? threads[Number(id) - 1] : undefined);
      if (!t) throw new ToolError(`There is no comment ${id}; see list_comments.`);
      const text = str(a.text, 'text').trim();
      if (!text) throw new ToolError('The reply has no text.');
      const answered = a.answered !== false;
      apply(p, 'Reply to a comment', [...replyOps(t, { text, author: p.author ?? 'AI agent', color: '#b48cff', agent: true }).ops, ...((t.props.answered ?? null) === (answered || null) ? [] : [{ op: 'setProp', uid: t.uid, key: 'answered', value: answered || null } as Op])]);
      return { comment: threads.indexOf(t) + 1, id: t.uid, state: t.props.resolved ? 'resolved' : answered ? 'answered' : 'open' };
    },
  },
  {
    name: 'add_comment',
    description: 'Leave a comment for the people working on the design, on objects (targets) or at a place. Use it for something they should decide or look at, not for a report of your own work.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        text: { type: 'string' },
        targets: { type: 'array', items: { type: 'string' }, description: 'What it is about: "C5", "U1.3", "net#VCC", uids' },
        x: { type: 'number', description: 'Without targets: the place on the board (mm)' },
        y: { type: 'number' },
        blocking: { type: 'boolean', description: 'The review stays open until a person resolves it' },
      },
      required: ['text'],
    },
    run: (p, a) => {
      const text = str(a.text, 'text').trim();
      if (!text) throw new ToolError('The comment has no text.');
      const nodes = (Array.isArray(a.targets) ? a.targets : a.targets === undefined ? [] : [a.targets]).map((t) => one(p, String(t))).filter(canComment);
      const view = new CommentView(p.doc, p.engine, p.copper);
      const anchors = nodes.map((n) => view.anchor(n));
      let at: CommentPlace;
      if (nodes.length) {
        const sheet = sheetOf(p.doc, nodes[0]!);
        const probe = { ...nodes[0]!, type: 'comment' as const, props: { space: sheet ? 'schematic' : 'layout' }, data: { anchors } };
        const s = view.state(probe).places[0];
        if (!s) throw new ToolError('That object has no place to comment on.');
        at = s;
      } else {
        if (a.x === undefined || a.y === undefined) throw new ToolError('Give targets, or x and y of a place on the board.');
        at = { space: 'layout', x: num(a.x, 'x'), y: num(a.y, 'y') };
      }
      // A project that was never on a server has no place for comments yet.
      const make = commentsContainerOps(p.doc);
      if (make.length) apply(p, 'Comments', make);
      const t = newThreadOps(p.doc, at, anchors, { text, author: p.author ?? 'AI agent', color: '#b48cff', agent: true, blocking: a.blocking === true });
      apply(p, 'Comment', t.ops);
      return { comment: commentThreads(p.doc).length, id: t.uid, on: nodes.map((n) => view.describe(n)) };
    },
  },
  {
    name: 'query',
    description: 'Find objects with a CSS-like selector. Types: element (PCB part), pad, trace, via, fill (pour), net, symbol, pin, wire, label, sheet. Examples: "element", "#U1", "net[netClass=ground]", "net#GND > trace", "symbol[Value^=10k]", "pad[net=GND]". Quote names with ( ) : , or spaces, as KiCad net names often have: net#"Net-(U1-SW1)" > trace, pad[net="Net-(R1-Pad2)"].',
    mutates: false,
    input: { type: 'object', properties: { selector: { type: 'string', description: 'Selector' }, limit: { type: 'number', description: 'Max results (default 100)' } }, required: ['selector'] },
    run: (p, a) => {
      const all = resolveTargets(p, str(a.selector, 'selector'));
      const limit = optNum(a.limit, 'limit') ?? 100;
      return { total: all.length, results: all.slice(0, limit).map((n) => summarize(p, n)) };
    },
  },
  {
    name: 'inspect',
    description: 'Everything about one object: properties, children, and every computed layout rule with WHERE the value comes from (object, ruleset, inherited from a parent, or default).',
    mutates: false,
    input: { type: 'object', properties: { target: TARGET }, required: ['target'] },
    run: (p, a) => {
      const n = one(p, str(a.target, 'target'));
      const rules: Record<string, unknown> = {};
      for (const [name, c] of p.engine.of(n.uid)) {
        rules[name] = {
          value: formatRuleValue(name, c.value),
          source: c.source.kind + (c.source.important ? ' !important' : '') + (c.source.rulesetName ? ` (${c.source.rulesetName}: ${c.source.selector})` : '') + (c.source.fromUid ? ` from ${p.doc.nodes.get(c.source.fromUid)?.name || c.source.fromUid}` : ''),
        };
      }
      const children = n.children.map((u) => p.doc.nodes.get(u)!).filter(Boolean);
      return {
        ...summarize(p, n),
        specified: Object.fromEntries(n.rules.map((r) => [r.name, formatRuleValue(r.name, r.value) + (r.important ? ' !important' : '')])),
        computed: rules,
        children: children.length > 40 ? { count: children.length, first: children.slice(0, 40).map((c) => ({ uid: c.uid, type: c.type, name: c.name })) } : children.map((c) => ({ uid: c.uid, type: c.type, name: c.name, ...(c.props.net ? { net: c.props.net } : {}) })),
      };
    },
  },
  {
    name: 'list_parts',
    description: 'All parts with reference, value, footprint, MPN, board position/side, whether they appear in the schematic and on the board, and marks (not populated, left out of BOM or placement).',
    mutates: false,
    input: { type: 'object', properties: {} },
    run: (p) => {
      const parts = new Map<string, Record<string, unknown>>();
      for (const n of p.doc.nodes.values()) {
        if (n.type === 'symbol' && !n.props.power) {
          const ref = String(n.props.ref ?? n.name);
          const x = parts.get(ref) ?? { ref };
          Object.assign(x, { value: n.props.Value ?? x.value, inSchematic: true, sheet: sheetPath(p.doc, sheetOf(p.doc, n)!) });
          parts.set(ref, x);
        } else if (n.type === 'element') {
          const x = parts.get(n.name) ?? { ref: n.name };
          const pos = vec(p.engine.get(n.uid, 'position')?.value);
          Object.assign(x, {
            value: x.value ?? n.props.Value,
            footprint: n.props.Footprint,
            mpn: n.props.MPN ?? n.props['Manufacturer Part Number'] ?? n.props.LCSC,
            onBoard: true,
            placeholderFootprint: !!n.props.placeholder,
            position: pos && { x: +pos.x.toFixed(3), y: +pos.y.toFixed(3) },
            rotation: p.engine.get(n.uid, 'rotation')?.value,
            side: p.engine.get(n.uid, 'side')?.value,
          });
          parts.set(n.name, x);
        }
      }
      for (const [ref, x] of parts) {
        const m = partMarks(p.doc, ref);
        if (m.dnp) x.dnp = true;
        if (m.excludeBom) x.excludedFromBom = true;
        if (m.excludePos) x.excludedFromPlacement = true;
      }
      return [...parts.values()].sort((a, b) => String(a.ref).localeCompare(String(b.ref), undefined, { numeric: true }));
    },
  },
  {
    name: 'netlist',
    description: 'The schematic netlist: every net with its pins (REF.PIN) and how the name was chosen.',
    mutates: false,
    input: { type: 'object', properties: { filter: { type: 'string', description: 'Only nets whose name contains this text' } } },
    run: (p, a) => {
      const nl = extractNetlist(p.doc, p.engine);
      const f = typeof a.filter === 'string' ? a.filter.toLowerCase() : '';
      return nl.nets.filter((n) => !f || n.name.toLowerCase().includes(f)).map((n) => ({ name: n.name, pins: n.pins.map((x) => `${x.ref}.${x.pin}`) }));
    },
  },
  {
    name: 'run_erc',
    description: 'Electrical rule check of the schematic (unconnected pins, pin types that should not meet, undriven power, dangling wires/labels, duplicate references, buses). Uses the project\'s ERC settings (set_erc_rule, set_erc_check, set_erc_option). Each violation has an id; waive_violation accepts one with a reason, and waived ones are listed apart.',
    mutates: false,
    input: { type: 'object', properties: { limit: { type: 'number', description: 'Max violations listed (default 50)' } } },
    run: (p, a) => {
      const r = runErc(p.doc, p.engine);
      const limit = optNum(a.limit, 'limit') ?? 50;
      return {
        errors: r.violations.filter((v) => v.severity === 'error').length,
        warnings: r.violations.filter((v) => v.severity === 'warning').length,
        byKind: countBy(r.violations),
        violations: r.violations.slice(0, limit).map((v) => ({ id: v.id, kind: v.kind, severity: v.severity, message: v.message, at: v.at })),
        ...(r.waived.length ? { waived: r.waived.map((v) => ({ id: v.id, kind: v.kind, message: v.message, reason: v.waiver.reason, ...(v.waiver.by ? { by: v.waiver.by } : {}) })) } : {}),
      };
    },
  },
  {
    name: 'set_erc_rule',
    description: `Change the ERC pin-type matrix of this project: how a pin of type pin_a connected to a pin of type pin_b is reported (ok, warning, error, or default). Types: ${ERC_PIN_TYPES.join(', ')}. The defaults match KiCad's.`,
    mutates: true,
    input: { type: 'object', properties: { pin_a: { type: 'string', enum: [...ERC_PIN_TYPES] }, pin_b: { type: 'string', enum: [...ERC_PIN_TYPES] }, level: { type: 'string', enum: ['ok', 'warning', 'error', 'default'] } }, required: ['pin_a', 'pin_b', 'level'] },
    run: (p, a) => {
      const A = str(a.pin_a, 'pin_a') as PinType;
      const B = str(a.pin_b, 'pin_b') as PinType;
      if (!ERC_PIN_TYPES.includes(A) || !ERC_PIN_TYPES.includes(B)) throw new ToolError(`Pin types are ${ERC_PIN_TYPES.join(', ')}`);
      const level = str(a.level, 'level');
      if (!['ok', 'warning', 'error', 'default'].includes(level)) throw new ToolError('level must be ok, warning, error or default');
      apply(p, `ERC: ${A} + ${B}`, [setPinLevelOp(p.doc, A, B, level === 'default' ? null : (level as ErcLevel))]);
      return { [`${A} + ${B}`]: ercSettings(p.doc).level(A, B), default: defaultPinLevel(A, B) };
    },
  },
  {
    name: 'set_erc_check',
    description: `Change how one ERC check reports in this project: error, warning, ignore (not reported), or default. Checks: ${Object.keys(ERC_LABEL).join(', ')}.`,
    mutates: true,
    input: { type: 'object', properties: { check: { type: 'string', enum: Object.keys(ERC_LABEL) }, level: { type: 'string', enum: ['error', 'warning', 'ignore', 'default'] } }, required: ['check', 'level'] },
    run: (p, a) => {
      const check = str(a.check, 'check');
      if (!(check in ERC_LABEL)) throw new ToolError(`Checks are ${Object.keys(ERC_LABEL).join(', ')}`);
      const level = str(a.level, 'level');
      if (!['error', 'warning', 'ignore', 'default'].includes(level)) throw new ToolError('level must be error, warning, ignore or default');
      apply(p, `ERC: ${check} ${level}`, [setErcSeverityOp(p.doc, check, level === 'default' ? null : (level as ErcSeverityOverride))]);
      return { check, level };
    },
  },
  {
    name: 'set_erc_option',
    description: 'ERC options of this project. power_symbols_need_source: treat every power symbol (GND, +3V3 …) as a power input, so its net needs a power output or a PWR_FLAG, as KiCad does (default off).',
    mutates: true,
    input: { type: 'object', properties: { power_symbols_need_source: { type: 'boolean' } }, required: ['power_symbols_need_source'] },
    run: (p, a) => {
      if (typeof a.power_symbols_need_source !== 'boolean') throw new ToolError('power_symbols_need_source must be true or false');
      apply(p, 'ERC option', [setErcOptionOp(p.doc, 'powerSymbolsNeedSource', a.power_symbols_need_source)]);
      return { power_symbols_need_source: a.power_symbols_need_source };
    },
  },
  {
    name: 'waive_violation',
    description: 'Accept one ERC or DRC violation (its id from run_erc or run_drc) with a reason; it no longer counts as a problem, and Review lists it as waived with the reason. Only waive what is intended, never to hide a mistake.',
    mutates: true,
    input: { type: 'object', properties: { id: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'reason'] },
    run: (p, a, ctx) => {
      const id = str(a.id, 'id');
      const reason = str(a.reason, 'reason').trim();
      if (!reason) throw new ToolError('A waiver needs a reason');
      const hasSch = [...p.doc.nodes.values()].some((n) => n.type === 'sheet');
      const v = hasSch ? runErc(p.doc, p.engine).violations.find((x) => x.id === id) : undefined;
      if (v) {
        apply(p, `Waive ${v.kind}`, [waiveOp(p.doc, id, reason, undefined, v.message)]);
        return { waived: id, check: 'erc', kind: v.kind, message: v.message, reason };
      }
      const d = runDrc(p.doc, p.engine, p.copper).violations.find((x) => x.id === id);
      if (d?.kind === 'viaNotThrough') throw new ToolError('This cannot be waived: no fabrication files can be made with such a via. Change it with convert_vias.');
      if (!d) throw new ToolError(`No current ERC or DRC violation with id ${id} (run_erc and run_drc list them)`);
      apply(p, `Waive ${d.kind}`, [waiveDrcOp(p.doc, id, reason, undefined, d.message)]);
      return { waived: id, check: 'drc', kind: d.kind, message: d.message, reason };
    },
  },
  {
    name: 'unwaive_violation',
    description: 'Remove a waiver, so the violation counts again.',
    mutates: true,
    input: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    run: (p, a) => {
      const id = str(a.id, 'id');
      if (ercSettings(p.doc).waivers[id]) apply(p, 'Remove waiver', [unwaiveOp(p.doc, id)]);
      else if (drcWaivers(p.doc)[id]) apply(p, 'Remove waiver', [unwaiveDrcOp(p.doc, id)]);
      else throw new ToolError(`No waiver for ${id}`);
      return { unwaived: id };
    },
  },
  {
    name: 'run_drc',
    description: 'Design rule check of the board (shorts, clearance, edge clearance, copper outside the board, trace width, hole size, annular ring, hole-to-hole distance, vias not through the whole board, courtyard overlap, keep-out areas, unrouted connections; warnings for silkscreen over pads, texts hidden under a part, traces with an unconnected end, nets that go a long way round, vias not connected on two layers, parts outside the board). Limits come from the layout rules (annularRingMin, holeToHoleMin, silkClearance …). Each violation has an id; waive_violation accepts one with a reason, and waived ones are listed apart.',
    mutates: false,
    input: { type: 'object', properties: { limit: { type: 'number', description: 'Max violations listed (default 50)' } } },
    run: (p, a) => {
      const r = runDrc(p.doc, p.engine, p.copper);
      const why = reasonStates(p.doc, p.engine, p.copper).filter(isBroken);
      const limit = optNum(a.limit, 'limit') ?? 50;
      return {
        errors: r.violations.filter((v) => v.severity === 'error').length,
        byKind: countBy(r.violations),
        ...(why.length ? { reasonsBroken: why.map(showReason) } : {}),
        violations: r.violations.slice(0, limit).map((v) => ({ id: v.id, kind: v.kind, severity: v.severity, message: v.message, layer: v.layer, at: { x: +v.at.x.toFixed(3), y: +v.at.y.toFixed(3) }, objects: v.uids })),
        ...(r.waived.length ? { waived: r.waived.map((v) => ({ id: v.id, kind: v.kind, message: v.message, reason: v.waiver.reason, ...(v.waiver.by ? { by: v.waiver.by } : {}) })) } : {}),
      };
    },
  },
  {
    name: 'list_rules',
    description: 'All layout rules that can be set (name, kind, whether it inherits, allowed values), plus the project rulesets and the built-in defaults.',
    mutates: false,
    input: { type: 'object', properties: {} },
    run: (p) => ({
      rules: [...RULE_DEFS.values()].filter((d) => d.kind !== 'points').map((d) => ({ name: d.name, label: d.label, kind: d.kind, inheritable: d.inheritable, ...(d.options ? { options: d.options } : {}), help: d.help })),
      rulesets: p.doc.rulesets.map((r) => ({ id: r.id, name: r.name, selector: r.selector, enabled: r.enabled, rules: r.rules.map((x) => `${x.name}: ${formatRuleValue(x.name, x.value)}${x.important ? ' !important' : ''}`) })),
      defaults: p.doc.defaults.map((r) => ({ name: r.name, selector: r.selector, rules: r.rules.map((x) => `${x.name}: ${formatRuleValue(x.name, x.value)}`) })),
    }),
  },
  // ---------------------------------------------------------------- writes
  {
    name: 'set_rule',
    description: 'Set a layout rule. scope="ruleset" (default) creates/updates a project ruleset whose selector is `target`, so it applies to everything matching now and later; scope="object" sets it directly on each matched object. Values take units, e.g. traceWidth "0.4mm", keepOut "0.2mm fill(0.5mm)", pourLayers "F.Cu B.Cu".',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        target: TARGET,
        rule: { type: 'string', description: 'Rule name, e.g. traceWidth, keepOut, viaDiameter, pourLayers, padShape (see list_rules)' },
        value: { type: 'string', description: 'Value with units' },
        scope: { type: 'string', enum: ['ruleset', 'object'] },
        important: { type: 'boolean', description: 'Mark !important (beats object-specific values)' },
        ruleset_name: { type: 'string', description: 'Name for the ruleset (scope=ruleset)' },
      },
      required: ['target', 'rule', 'value'],
    },
    run: (p, a) => {
      const target = str(a.target, 'target');
      const rule = str(a.rule, 'rule');
      if (!RULE_DEFS.has(rule)) throw new ToolError(`Unknown rule "${rule}". Use list_rules.`);
      let value;
      try {
        value = parseRuleValue(rule, String(a.value));
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      const decl: RuleDecl = { name: rule, value, ...(a.important ? { important: true } : {}) };
      if (a.scope === 'object') {
        const nodes = resolveTargets(p, target);
        if (!nodes.length) throw new ToolError(`Nothing matches "${target}"`);
        apply(p, `Set ${rule}`, nodes.map((n) => ({ op: 'setRule', uid: n.uid, name: rule, decl })));
        return { set: rule, value: formatRuleValue(rule, value), objects: nodes.length };
      }
      const selector = /^[A-Za-z]+\d+$/.test(target) ? `#${target}` : target;
      const matched = resolveTargets(p, selector).length;
      const next = structuredClone(p.doc.rulesets);
      const name = typeof a.ruleset_name === 'string' && a.ruleset_name.trim() ? a.ruleset_name.trim() : `Rule: ${selector}`;
      let rs = next.find((r) => r.selector === selector && (r.name === name || !a.ruleset_name));
      if (!rs) next.push((rs = { id: newUid('rs'), name, selector, rules: [], enabled: true, origin: 'project' }));
      const i = rs.rules.findIndex((r) => r.name === rule);
      if (i >= 0) rs.rules[i] = decl;
      else rs.rules.push(decl);
      apply(p, `Set ${rule}`, [{ op: 'setRulesets', rulesets: next }]);
      return {
        ruleset: rs.name,
        selector,
        set: rule,
        value: formatRuleValue(rule, value),
        currentlyMatches: matched,
        ...(matched ? {} : { warning: 'Nothing matches this selector yet; the ruleset will apply to matching objects added later.' }),
      };
    },
  },
  {
    name: 'set_property',
    description: 'Set a property on parts/symbols (e.g. Value, MPN, Manufacturer, Footprint, Datasheet). Applies to the symbol and its board part when given a reference like "R1".',
    mutates: true,
    input: { type: 'object', properties: { target: TARGET, key: { type: 'string' }, value: { type: 'string', description: 'New value; empty string removes it' } }, required: ['target', 'key', 'value'] },
    run: (p, a) => {
      const nodes = resolveTargets(p, str(a.target, 'target'));
      if (!nodes.length) throw new ToolError(`Nothing matches "${a.target}"`);
      const key = str(a.key, 'key');
      const v = String(a.value ?? '');
      apply(p, `Set ${key}`, nodes.map((n) => ({ op: 'setProp', uid: n.uid, key, value: v === '' ? null : v })));
      return { updated: nodes.map((n) => n.name || n.uid), key, value: v };
    },
  },
  {
    name: 'finish_stage',
    description: 'AI Full projects (docs/06 A14): end the current stage and wait for the user\'s go-ahead. Give a short summary of what you did in the stage and what is still open or needs their decision. After calling it, end your reply; never start the next stage yourself.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        stage: { type: 'string', enum: ['requirements', 'schematic', 'components', 'layout', 'review'], description: 'The stage you finished (the current one)' },
        summary: { type: 'string', description: 'What you did in this stage, in a few lines' },
        open: { type: 'string', description: 'What is still open or needs the user\'s decision (empty if nothing)' },
      },
      required: ['stage', 'summary'],
    },
    run: (p, a) => {
      const f = aiFlowOf(p.doc);
      if (!f || f.mode !== 'full') throw new ToolError('This project is not in AI Full mode; there are no stages to finish.');
      const stage = str(a.stage, 'stage');
      if (stage !== f.stage) throw new ToolError(`The current stage is ${STAGE_TITLES[f.stage]}, not ${stage}. Finish ${STAGE_TITLES[f.stage]} first; the user starts the next stage.`);
      const next = nextStage(f.stage);
      const value: AiFlow = { ...f, waiting: true, summary: str(a.summary, 'summary').slice(0, 2000), ...(typeof a.open === 'string' && a.open.trim() ? { open: a.open.trim().slice(0, 1000) } : { open: undefined }), ...(next ? {} : { done: true }) };
      if (!value.open) delete value.open;
      apply(p, `Finish stage ${STAGE_TITLES[f.stage]}`, [{ op: 'setMeta', key: 'aiFlow', value: value as unknown as Record<string, unknown> }]);
      return { waiting: true, finished: f.stage, next: next ?? null, note: next ? `Stop here: the user decides when the ${STAGE_TITLES[next]} stage starts.` : 'Every stage is done.' };
    },
  },
  {
    name: 'set_spec',
    description: `Fill in the project requirements. Fields: ${SPEC_FIELDS.map((f) => `${f.key} (${f.label}${f.required ? ', required' : ''})`).join('; ')}.`,
    mutates: true,
    input: { type: 'object', properties: Object.fromEntries(SPEC_FIELDS.map((f) => [f.key, { type: 'string', description: f.hint }])) },
    run: (p, a) => {
      const next: Spec = { ...((p.doc.meta.spec ?? {}) as Spec) };
      let n = 0;
      for (const f of SPEC_FIELDS) if (typeof a[f.key] === 'string') ((next[f.key] = String(a[f.key])), n++);
      if (!n) throw new ToolError('Give at least one requirement field.');
      apply(p, 'Edit requirements', [{ op: 'setMeta', key: 'spec', value: next }]);
      return { spec: next };
    },
  },
  {
    name: 'add_part',
    description: `Place a schematic symbol. kind: ${PART_KINDS.map((k) => k.kind).join(', ')}. Positions are in mm on the sheet; the part snaps so its pins land on the pin grid (see project_status, default 2.54 mm). Returns the new reference; then connect it with connect_pins / add_label and call update_pcb.`,
    mutates: true,
    input: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: PART_KINDS.map((k) => k.kind) },
        value: { type: 'string', description: 'e.g. "10k", "100n", "ESP32-C3"' },
        pins: { type: 'number', description: 'Pin count (connector / ic)' },
        pin_names: { type: 'array', items: { type: 'string' }, description: 'Pin names in pin-number order (ic / connector)' },
        x: { type: 'number' },
        y: { type: 'number' },
        sheet: { type: 'string', description: 'Sheet name or path (default: root)' },
        ref: { type: 'string', description: 'Reference to use (default: next free)' },
        mpn: { type: 'string' },
        package: { type: 'string', description: 'Footprint (default per kind, e.g. chip-0603, soic-8; any name search_footprints returns)' },
        pin_layout: { type: 'string', enum: ['package', 'auto', 'table'], description: 'ic: where pins go. package (default): first half down the left, second half up the right, as on the package; auto: supplies on top, grounds at the bottom, inputs left, outputs right; table: the sides in pin_sides' },
        pin_sides: { type: 'array', items: { type: 'string', enum: ['left', 'right', 'top', 'bottom'] }, description: 'ic: side of each pin in pin-number order (with pin_layout table)' },
      },
      required: ['kind', 'x', 'y'],
    },
    run: (p, a) => {
      const kind = str(a.kind, 'kind') as PartKind;
      if (!PART_KINDS.some((k) => k.kind === kind)) throw new ToolError(`Unknown kind "${kind}"`);
      const sheet = sheetByName(p, a.sheet);
      const spec = makeSymbol(kind, { ...(a.pins ? { pins: num(a.pins, 'pins') } : {}), ...(typeof a.value === 'string' ? { value: a.value } : {}), ...(Array.isArray(a.pin_names) ? { pinNames: a.pin_names.map(String) } : {}) });
      // Pin sides for an IC (S16): same rules as the symbol editor.
      const layout = typeof a.pin_layout === 'string' ? a.pin_layout : Array.isArray(a.pin_sides) ? 'table' : 'package';
      if (kind === 'ic' && layout !== 'package') {
        if (!['auto', 'table'].includes(layout)) throw new ToolError('pin_layout must be package, auto or table');
        const sides = Array.isArray(a.pin_sides) ? a.pin_sides.map(String) : [];
        const rows: PinRow[] = spec.pins.map((q, i) => {
          const side = sides[i];
          if (side !== undefined && !(PIN_SIDES as readonly string[]).includes(side)) throw new ToolError(`pin_sides[${i}] must be left, right, top or bottom`);
          return { number: q.number, name: q.name, type: pinTypeFrom('', q.name), ...(side ? { side: side as PinSide } : {}) };
        });
        const u = buildSymbolUnits(rows, { layout: layout as PinLayout })[0]!;
        spec.pins = u.pins;
        spec.graphics = u.graphics;
      }
      // Pins land on the 2.54 mm grid, so wires to other parts can run straight.
      const at = pinGridOrigin({ x: num(a.x, 'x'), y: num(a.y, 'y') }, spec.pins.map((q) => q.at), 0, 'none', schematicGrid(p.doc).pin);
      const ref = typeof a.ref === 'string' && a.ref.trim() ? a.ref.trim() : undefined;
      if (ref && resolveTargets(p, ref).length) throw new ToolError(`Reference ${ref} is already used`);
      const { op, uid } = addSymbolOp(p.doc, sheet.uid, spec, at, ref);
      const ops: Op[] = [op];
      if (typeof a.mpn === 'string') ops.push({ op: 'setProp', uid, key: 'MPN', value: a.mpn });
      const gp = genericPart(kind, { ...(a.pins ? { pins: num(a.pins, 'pins') } : {}) });
      ops.push({ op: 'setProp', uid, key: 'Footprint', value: typeof a.package === 'string' && a.package.trim() ? a.package.trim() : gp.footprint! });
      apply(p, `Add ${spec.prefix}`, ops);
      const sym = p.doc.nodes.get(uid)!;
      return {
        ref: sym.name,
        uid,
        sheet: sheetPath(p.doc, sheet),
        pins: sym.children.map((c) => p.doc.nodes.get(c)!).map((pin) => {
          const pt = pinPoint(p.doc, p.engine, pin)!;
          return { pin: `${sym.name}.${pin.props.number}`, name: pin.props.pinName, at: { x: +pt.x.toFixed(2), y: +pt.y.toFixed(2) } };
        }),
      };
    },
  },
  {
    name: 'move_symbol',
    description: 'Move, rotate or mirror a schematic symbol; wires on its pins follow (bent to stay at right angles), and short stubs to power symbols / labels move along with their symbols, so connections never break. Positions in mm; the part is snapped so its pins land on the pin grid of the project (default 2.54 mm) (line up connected pins on the same row / column for straight wires). mirror: "h" flips left↔right, "v" flips top↔bottom (toggles). unit selects one unit of a multi-unit part (default: all units move by the same offset).',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, rotation: { type: 'number', description: 'degrees, counter-clockwise' }, mirror: { type: 'string', enum: ['h', 'v'] }, unit: { type: 'number' } }, required: ['ref'] },
    run: (p, a) => {
      const ref = str(a.ref, 'ref');
      let syms = [...p.doc.nodes.values()].filter((n) => n.type === 'symbol' && String(n.props.ref ?? n.name) === ref);
      if (a.unit !== undefined) syms = syms.filter((n) => Number(n.props.unit ?? 1) === num(a.unit, 'unit'));
      if (!syms.length) throw new ToolError(`No schematic symbol ${ref}${a.unit !== undefined ? ` unit ${a.unit}` : ''}`);
      const g = schematicGrid(p.doc).wire;
      const first = vec(p.engine.get(syms[0]!.uid, 'position')?.value)!;
      const tx = optNum(a.x, 'x');
      const ty = optNum(a.y, 'y');
      const dx = tx === undefined ? 0 : Math.round(tx / g) * g - first.x;
      const dy = ty === undefined ? 0 : Math.round(ty / g) * g - first.y;
      const moves = syms.map((s) => {
        const at = vec(p.engine.get(s.uid, 'position')?.value)!;
        let rotation = Number(p.engine.get(s.uid, 'rotation')?.value ?? 0) || 0;
        let mirror = (p.engine.get(s.uid, 'mirror')?.value as Mirror) ?? 'none';
        const rot = optNum(a.rotation, 'rotation');
        if (rot !== undefined) rotation = ((rot % 360) + 360) % 360;
        if (a.mirror === 'h' || a.mirror === 'v') ({ rotation, mirror } = toggleMirror(rotation, mirror, a.mirror));
        return { uid: s.uid, position: { x: at.x + dx, y: at.y + dy }, rotation, mirror };
      });
      // Connections must stay exactly as they were: refuse a spot where pins or wires would land on other nets.
      const partition = () => extractNetlist(p.doc, p.engine).nets.map((n) => n.pins.map((x) => `${x.ref}.${x.pin}`).sort().join(' ')).filter((g0) => g0.includes(' ')).sort();
      const before = partition();
      apply(p, `Move ${ref}`, moveSymbolsOps(p.doc, p.engine, moves, { pinGrid: true }));
      const after = partition();
      if (JSON.stringify(after) !== JSON.stringify(before)) {
        p.history.undo();
        const joined = after.filter((g0) => !before.includes(g0));
        throw new ToolError(`Moving ${ref} there would change connections (${joined.map((g0) => `[${g0}]`).join(', ') || 'a net would split'}): its pins or wires would land on other wires or pins. Choose a spot with free space around it.`);
      }
      return { ref, units: syms.length, position: { x: +(first.x + dx).toFixed(3), y: +(first.y + dy).toFixed(3) }, connections: 'unchanged' };
    },
  },
  {
    name: 'connect_pins',
    description: 'Draw a schematic wire between two pins on the same sheet, e.g. from "R1.2" to "D1.2" (a sub-sheet block pin is written "Block:NAME"). This is the normal way to connect parts: wires make the schematic easy to read and trace. The wire is routed at right angles around part bodies and never touches pins or wires of other nets (as few bends as practical); if no clean path exists the call fails and suggests labels. Place parts so their connected pins are close and aligned. Use add_label only for long-distance or cross-sheet signals, and add_power for GND/supply rails.',
    mutates: true,
    input: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' } }, required: ['from', 'to'] },
    run: (p, a) => {
      const A = pinOf(p, str(a.from, 'from'));
      const B = pinOf(p, str(a.to, 'to'));
      if (A.sheet.uid !== B.sheet.uid) throw new ToolError('Pins are on different sheets. Inside a sub-sheet use add_label kind=hier, then wire the block pin ("Block:NAME") on the parent sheet; or use global labels.');
      const path = routeConnection(p.doc, p.engine, A.sheet.uid, A.at, B.at);
      if (!path)
        throw new ToolError(
          `No clean wire path from ${a.from} to ${a.to}: every route would cross a part body or touch another net. Move the parts closer / clear the way (move_symbol), or connect them with net labels instead (add_label with the same name on both pins).`,
        );
      apply(p, 'Connect pins', wirePathOps(p.doc, A.sheet.uid, path));
      const net = extractNetlist(p.doc, p.engine).byPin.get(String(a.from));
      return { connected: [a.from, a.to], net, bends: path.length - 2 };
    },
  },
  {
    name: 'add_power',
    description: 'Connect a pin to a power net with a proper power symbol and a short wire: ground symbol for GND-type nets (hangs below), supply symbol for rails like +3V3, +5V, +20V, VBAT (stands above). Power symbols with the same name are connected everywhere, so use this (not labels) for every power connection. flag=true adds a PWR_FLAG instead, to mark a net that is powered from a connector or other passive pin (clears "power input not driven" in ERC).',
    mutates: true,
    input: { type: 'object', properties: { pin: { type: 'string', description: 'e.g. "U1.8"' }, net: { type: 'string', description: 'e.g. "GND", "+3V3", "+5V"' }, flag: { type: 'boolean' } }, required: ['pin'] },
    run: (p, a) => {
      const P = pinOf(p, str(a.pin, 'pin'));
      const flag = !!a.flag;
      const net = flag ? 'PWR_FLAG' : str(a.net, 'net');
      // Outward direction of the pin (away from the symbol body).
      const sym = p.doc.nodes.get(P.pin.parent!)!;
      const f = symbolFrame(p.engine, sym.uid);
      const local = vec(p.engine.get(P.pin.uid, 'position')?.value)!;
      const ang = ((Number(p.engine.get(P.pin.uid, 'rotation')?.value ?? 0) || 0) * Math.PI) / 180;
      const len = Number(p.engine.get(P.pin.uid, 'pinLength')?.value ?? 2.54) || 2.54;
      const body = symToSheet(f, { x: local.x + Math.cos(ang) * len, y: local.y - Math.sin(ang) * len });
      const ox = P.at.x - body.x;
      const oy = P.at.y - body.y;
      const out = Math.abs(ox) > Math.abs(oy) ? { x: Math.sign(ox), y: 0 } : { x: 0, y: Math.sign(oy) || 1 };
      // A flag points the same way as the rail it marks (down on ground nets, up on supplies).
      const down = isGroundNet(flag ? (extractNetlist(p.doc, p.engine).byPin.get(String(a.pin)) ?? '') : net);
      const g = 2.54;
      // Spots already taken by power symbols on this sheet: step further out instead of stacking.
      const taken: Vec2[] = [];
      for (const c of P.sheet.children) {
        const n = p.doc.nodes.get(c);
        if (n?.type === 'symbol' && n.props.power) {
          const q = vec(p.engine.get(n.uid, 'position')?.value);
          if (q) taken.push(q);
        }
      }
      const free = (q: Vec2) => !taken.some((t) => Math.hypot(t.x - q.x, t.y - q.y) < 1);
      let path: Vec2[] = [];
      let port: Vec2 = P.at;
      for (let k = 1; k <= 8; k++) {
        // A straight stub out of the pin, in the pin's own direction (no jog); if the spot is
        // taken by another power symbol, the stub gets longer instead.
        const p1 = { x: P.at.x + out.x * g * k, y: P.at.y + out.y * g * k };
        path = [P.at, p1];
        port = p1;
        if (free(port)) break;
      }
      const ops: Op[] = [];
      for (let i = 0; i + 1 < path.length; i++) {
        ops.push({ op: 'add', parent: P.sheet.uid, index: P.sheet.children.length + i, tree: { nodes: [{ uid: newUid('w'), type: 'wire', name: '', props: {}, rules: [{ name: 'start', value: path[i]! }, { name: 'end', value: path[i + 1]! }], parent: P.sheet.uid, children: [] }] } });
      }
      const { op, ref } = addPowerPortOp(p.doc, P.sheet.uid, net, port, { flag, down });
      ops.push(op);
      apply(p, flag ? 'Add PWR_FLAG' : `Add ${net} symbol`, ops);
      return { pin: a.pin, symbol: ref, net: flag ? extractNetlist(p.doc, p.engine).byPin.get(String(a.pin)) : net };
    },
  },
  {
    name: 'add_bus',
    description: 'Draw a bus and name it: name is a vector such as DATA[0..7] (members DATA0 … DATA7) or a group such as I2C{SDA SCL} (members I2C.SDA, I2C.SCL). points: the corners, e.g. "10,20 60,20" (mm, on the grid). A wire belongs to a member through a net label with the member\'s name, as in KiCad; pins: optional list of pins ("U1.3 U1.4 …") that get those member labels in order. kind: local (default), global (members connect across sheets) or hier (inside a sub-sheet: a bus sheet pin appears on the block; on the parent, a bus touching that pin joins member by member, in order). Add bus entries with add_bus_entry where wires meet the bus.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Bus name, e.g. DATA[0..7] or I2C{SDA SCL}' },
        points: { type: 'string', description: 'Corners: "x,y x,y …" (a list of {x, y} also works)' },
        pins: { type: 'string', description: 'Pins to label with the members, in order: "U1.3 U1.4"' },
        kind: { type: 'string', enum: ['local', 'global', 'hier'] },
        sheet: { type: 'string' },
      },
      required: ['name', 'points'],
    },
    run: (p, a) => {
      const name = str(a.name, 'name');
      const members = busMembers(name);
      if (!members) throw new ToolError(`"${name}" is not a bus name: use a vector such as DATA[0..7] or a group such as I2C{SDA SCL}`);
      const pts: Vec2[] = Array.isArray(a.points)
        ? (a.points as unknown[]).map((q) => vec(q)).filter((q): q is Vec2 => !!q)
        : String(a.points ?? '')
            .trim()
            .split(/[\s;]+/)
            .filter(Boolean)
            .map((t) => t.split(',').map(Number))
            .filter((xy) => xy.length === 2 && xy.every(Number.isFinite))
            .map(([x, y]) => ({ x: x!, y: y! }));
      if (pts.length < 2) throw new ToolError('points needs at least two corners, e.g. "10,20 60,20"');
      const sheet = sheetByName(p, a.sheet);
      const kind = a.kind === undefined ? 'local' : String(a.kind);
      if (!['local', 'global', 'hier'].includes(kind)) throw new ToolError('kind must be local, global or hier');
      const bus = addBusOps(sheet, pts);
      const ops: Op[] = [...bus.ops];
      const at = pts[0]!;
      if (kind === 'hier') {
        if (!blockOfSheet(p.doc, sheet)) throw new ToolError('A hierarchical bus belongs inside a sub-sheet (add_sheet); use kind=global between top-level sheets.');
        const h = addHierLabelOp(sheet, name, at, 'bidirectional');
        ops.push({ ...h.op, index: sheet.children.length + ops.length } as Op);
      } else {
        ops.push({ op: 'add', parent: sheet.uid, index: sheet.children.length + ops.length, tree: { nodes: [{ uid: newUid('lbl'), type: 'label', name, props: { kind }, rules: [{ name: 'position', value: at }, { name: 'rotation', value: 0 }], parent: sheet.uid, children: [] }] } });
      }
      apply(p, `Add bus ${name}`, ops);
      const pinList = Array.isArray(a.pins) ? (a.pins as unknown[]).map(String) : typeof a.pins === 'string' ? a.pins.split(/[\s,]+/).filter(Boolean) : [];
      if (pinList.length > members.length) throw new ToolError(`${pinList.length} pins but ${name} has only ${members.length} members`);
      const labelled: string[] = [];
      for (const [i, pin] of pinList.entries()) {
        const P = pinOf(p, pin);
        apply(p, `Label ${pin} ${members[i]}`, [{ op: 'add', parent: P.sheet.uid, index: P.sheet.children.length, tree: { nodes: [{ uid: newUid('lbl'), type: 'label', name: members[i]!, props: { kind: 'local' }, rules: [{ name: 'position', value: P.at }, { name: 'rotation', value: 0 }], parent: P.sheet.uid, children: [] }] } }]);
        labelled.push(`${pin}=${members[i]}`);
      }
      return { bus: name, members, segments: bus.uids.length, ...(labelled.length ? { labelled } : {}) };
    },
  },
  {
    name: 'add_bus_entry',
    description: 'Add a bus entry next to a bus: x, y is a point beside the bus where the wire should leave (within 2.54 mm of it). Returns the entry\'s wire end; label the wire there with a member name of the bus (add_label on the pin it reaches), as in KiCad.',
    mutates: true,
    input: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, sheet: { type: 'string' } }, required: ['x', 'y'] },
    run: (p, a) => {
      const sheet = sheetByName(p, a.sheet);
      const at = { x: num(a.x, 'x'), y: num(a.y, 'y') };
      const g = busEntryAt(p.doc, p.engine, sheet, at, schematicGrid(p.doc).wire);
      if (!g) throw new ToolError(`No bus within 2.54 mm of ${at.x}, ${at.y} on this sheet`);
      const r = addBusEntryOp(sheet, g.at, g.size);
      apply(p, 'Add bus entry', [r.op]);
      return { entry: r.uid, onBus: g.at, wireEnd: { x: g.at.x + g.size.x, y: g.at.y + g.size.y } };
    },
  },
  {
    name: 'add_label',
    description: 'Attach a net label to a pin (e.g. pin "U1.3", name "SDA"). kind: local (default; same name on one sheet connects), global (connects across all sheets), or hier (hierarchical: inside a sub-sheet; a sheet pin of the same name appears on the sub-sheet block, and you wire that pin on the parent sheet with connect_pins "Block:NAME"). shape (hier only): input, output, bidirectional, tri_state or passive (default). Use labels only for signals that travel far or between sheets/blocks; wire nearby pins with connect_pins, and use add_power (not labels) for GND and supply rails.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        pin: { type: 'string' },
        name: { type: 'string' },
        kind: { type: 'string', enum: ['local', 'global', 'hier'] },
        shape: { type: 'string', enum: [...SHEET_PIN_SHAPES] },
        global: { type: 'boolean', description: 'Same as kind=global' },
      },
      required: ['pin', 'name'],
    },
    run: (p, a) => {
      const P = pinOf(p, str(a.pin, 'pin'));
      const name = str(a.name, 'name');
      const kind = a.kind === undefined ? (a.global ? 'global' : 'local') : String(a.kind);
      if (!['local', 'global', 'hier'].includes(kind)) throw new ToolError('kind must be local, global or hier');
      if (kind === 'hier') {
        const block = blockOfSheet(p.doc, P.sheet);
        if (!block) throw new ToolError(`Pin ${a.pin} is on a top-level sheet; hierarchical labels belong inside a sub-sheet (add_sheet). Use kind=global to connect across top-level sheets.`);
        const shape = a.shape === undefined ? 'passive' : String(a.shape);
        if (!(SHEET_PIN_SHAPES as readonly string[]).includes(shape)) throw new ToolError(`shape must be one of ${SHEET_PIN_SHAPES.join(', ')}`);
        apply(p, 'Add hierarchical label', [addHierLabelOp(P.sheet, name, P.at, shape as SheetPinShape).op]);
        const sp = block.children.map((c) => p.doc.nodes.get(c)).find((n) => n?.type === 'sheetPin' && n.name === name);
        const at = sp ? vec(p.engine.get(sp.uid, 'position')?.value) : undefined;
        return { pin: a.pin, net: extractNetlist(p.doc, p.engine).byPin.get(String(a.pin)), sheetPin: `${block.name}:${name}`, ...(at ? { sheetPinAt: at } : {}) };
      }
      apply(p, 'Add label', [{ op: 'add', parent: P.sheet.uid, index: P.sheet.children.length, tree: { nodes: [{ uid: newUid('lbl'), type: 'label', name, props: { kind }, rules: [{ name: 'position', value: P.at }, { name: 'rotation', value: 0 }], parent: P.sheet.uid, children: [] }] } }]);
      return { pin: a.pin, net: extractNetlist(p.doc, p.engine).byPin.get(String(a.pin)) };
    },
  },
  {
    name: 'mark_no_connect',
    description: 'Mark pins as left open on purpose (the X on a pin, as in KiCad), or take the marks off with remove=true. A marked pin has no "not connected" error in run_erc. Only for pins the datasheet says may stay open: do not use it to silence ERC on a pin that needs a connection. Refused for a connected pin, and then nothing is marked. Wiring a marked pin takes its mark off.',
    mutates: true,
    input: { type: 'object', properties: { pins: { type: 'array', items: { type: 'string' }, description: 'e.g. ["U1.12", "U1.13"]' }, remove: { type: 'boolean' } }, required: ['pins'] },
    run: (p, a) => {
      const names = (Array.isArray(a.pins) ? a.pins.map(String) : typeof a.pins === 'string' ? a.pins.split(/[\s,]+/) : []).filter(Boolean);
      if (!names.length) throw new ToolError('Give `pins`, e.g. ["U1.12"].');
      const uids = names.map((n) => {
        const { pin } = pinOf(p, n);
        if (pin.type !== 'pin') throw new ToolError(`${n} is a pin of a sub-sheet block; only pins of parts can be marked.`);
        return pin.uid;
      });
      const r = markNoConnectOps(p.doc, p.engine, uids, a.remove !== true);
      if (r.refused.length) throw new ToolError(`Not marked: ${r.refused.map((x) => `${x.pin} ${x.why}`).join('; ')}.`);
      apply(p, a.remove === true ? 'Remove no-connect' : 'Mark as not connected', r.ops);
      return a.remove === true ? { unmarked: r.changed } : { marked: r.changed, ...(r.changed.length < uids.length ? { already: uids.length - r.changed.length } : {}) };
    },
  },
  {
    name: 'add_sheet',
    description: 'Add a hierarchical sub-sheet: a block on a sheet (top-left x, y in mm; default size 30 x 20 mm, it grows with its pins) with a new empty sheet inside, reached as sheet "/Name/". Place parts there with sheet="Name", connect its signals to the parent with add_label kind=hier inside, then wire the block pins "Name:SIGNAL" on the parent sheet with connect_pins. Use sub-sheets to split a large design into blocks (power, MCU, sensors…).',
    mutates: true,
    input: { type: 'object', properties: { name: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, sheet: { type: 'string', description: 'Parent sheet (default: root)' } }, required: ['name', 'x', 'y'] },
    run: (p, a) => {
      const parent = sheetByName(p, a.sheet);
      let r;
      try {
        r = addSubSheetOps(p.doc, parent, str(a.name, 'name'), { x: num(a.x, 'x'), y: num(a.y, 'y') }, { x: optNum(a.width, 'width') ?? 30.48, y: optNum(a.height, 'height') ?? 20.32 });
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      apply(p, 'Add sub-sheet', r.ops);
      const sheet = p.doc.nodes.get(r.sheet)!;
      return { sheet: sheetPath(p.doc, sheet), block: r.block, parent: sheetPath(p.doc, parent) };
    },
  },
  {
    name: 'swap_pads',
    description: 'On the board, swap the nets of two pads of one component (a pin swap), for example two equivalent GPIOs or the two ends of a resistor, to make routing easier. Only pads in a group the part allows: its swapGroups property (e.g. "1 2; 3 4 5", set with set_property) or both pads of a two-pin passive part. Traces stay where they are, so reroute them; then back_annotate writes the swap into the schematic.',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, a: { type: 'string', description: 'Pad number' }, b: { type: 'string', description: 'Pad number' } }, required: ['ref', 'a', 'b'] },
    run: (p, a) => {
      const ref = str(a.ref, 'ref');
      const [x, y] = [str(a.a, 'a'), str(a.b, 'b')];
      const el = [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref);
      if (!el) throw new ToolError(`No component ${ref} on the board`);
      const syms = [...p.doc.nodes.values()].filter((n) => n.type === 'symbol' && String(n.props.ref ?? n.name) === ref);
      const groups = swapGroups(p.doc, syms, el);
      if (!groups.some((g) => g.includes(x) && g.includes(y))) throw new ToolError(`${ref} does not allow swapping pads ${x} and ${y}${groups.length ? ` (allowed: ${groups.map((g) => g.join(' ')).join('; ')})` : '; set its swapGroups property first, e.g. "1 2"'}`);
      const pad = (n: string) => el.children.map((c) => p.doc.nodes.get(c)).find((q) => q?.type === 'pad' && String(q.props.number ?? q.name) === n);
      const px = pad(x);
      const py = pad(y);
      if (!px || !py) throw new ToolError(`${ref} has no pad ${!px ? x : y}`);
      apply(p, `Swap ${ref} pads ${x} and ${y}`, [
        { op: 'setProp', uid: px.uid, key: 'net', value: (py.props.net as string) ?? null },
        { op: 'setProp', uid: py.uid, key: 'net', value: (px.props.net as string) ?? null },
      ]);
      return { ref, [x]: py.props.net ?? null, [y]: px.props.net ?? null, note: 'Reroute the traces of these pads; back_annotate updates the schematic.' };
    },
  },
  {
    name: 'swap_gates',
    description: 'On the board, swap two identical units (gates) of a multi-unit part, e.g. two NAND gates of U3: the pads of unit_a take the nets of unit_b and the other way round. Then back_annotate swaps the units in the schematic.',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, unit_a: { type: 'number' }, unit_b: { type: 'number' } }, required: ['ref', 'unit_a', 'unit_b'] },
    run: (p, a) => {
      const ref = str(a.ref, 'ref');
      const ua = num(a.unit_a, 'unit_a');
      const ub = num(a.unit_b, 'unit_b');
      const sym = [...p.doc.nodes.values()].find((n) => n.type === 'symbol' && String(n.props.ref ?? n.name) === ref);
      const def = sym ? partDefOf(p.doc, sym) : null;
      if (!def) throw new ToolError(`${ref} has no stored part definition, so its units are unknown`);
      const A = def.units[ua - 1];
      const B = def.units[ub - 1];
      if (!A || !B || ua === ub) throw new ToolError(`${ref} has units 1 … ${def.units.length}; give two different ones`);
      const same = A.pins.length === B.pins.length && A.pins.every((q, i) => q.name === B.pins[i]!.name && q.type === B.pins[i]!.type);
      if (!same) throw new ToolError(`Units ${ua} and ${ub} of ${ref} are not identical gates, so they cannot be swapped`);
      const el = [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref);
      if (!el) throw new ToolError(`No component ${ref} on the board`);
      const pad = (n: string) => el.children.map((c) => p.doc.nodes.get(c)).find((q) => q?.type === 'pad' && String(q.props.number ?? q.name) === n);
      const ops: Op[] = [];
      A.pins.forEach((qa, i) => {
        const pa = pad(qa.number);
        const pb = pad(B.pins[i]!.number);
        if (!pa || !pb) return;
        ops.push({ op: 'setProp', uid: pa.uid, key: 'net', value: (pb.props.net as string) ?? null }, { op: 'setProp', uid: pb.uid, key: 'net', value: (pa.props.net as string) ?? null });
      });
      apply(p, `Swap ${ref} gates ${ua} and ${ub}`, ops);
      return { ref, swapped: [ua, ub], pads: ops.length, note: 'Reroute the traces of these pads; back_annotate updates the schematic.' };
    },
  },
  {
    name: 'back_annotate',
    description: 'Update the schematic from the board (the reverse of update_pcb): references renamed on the board, pin swaps within a part\'s swap groups and gate swaps are written into the schematic. Differences that are none of these are listed and left alone. apply: false to only preview.',
    mutates: true,
    input: { type: 'object', properties: { apply: { type: 'boolean', description: 'Default true; false to preview' } } },
    run: (p, a) => {
      const r = planBackAnnotation(p.doc, p.engine);
      if (a.apply !== false && r.ops.length) apply(p, 'Update schematic from PCB', r.ops);
      return { changes: r.changes.map(describeBackChange), applied: a.apply !== false && r.ops.length > 0, ...(r.unexplained.length ? { unexplained: r.unexplained } : {}) };
    },
  },
  {
    name: 'update_pcb',
    description: 'Push the schematic into the board: pad nets, net renames (routed copper follows), new parts placed next to the board with their footprint from the library (placeholder if unknown), changed footprints rebuilt in place, part properties (Value, MPN…) copied. Board-only parts are kept.',
    mutates: true,
    input: { type: 'object', properties: {} },
    run: (p, _a, ctx) => syncPcb(p, ctx),
  },
  {
    name: 'set_schematic_grid',
    description: `Set the schematic grid of the project. pin: the step in which parts move (${PIN_GRIDS.join(' / ')} mm; default 2.54). The first pin of a part lands on it; since symbol pins are spaced in 2.54 mm steps, every pin stays on the 2.54 mm lattice either way, so wires can run straight. wire: where wire corners and free points snap (${WIRE_GRIDS.join(' / ')} mm, not coarser than pin). Parts already placed are not moved; run tidy_wires or move_symbol to line them up.`,
    mutates: true,
    input: { type: 'object', properties: { pin: { type: 'number' }, wire: { type: 'number' } }, required: ['pin'] },
    run: (p, a) => {
      let op;
      try {
        op = setSchematicGridOp(num(a.pin, 'pin'), optNum(a.wire, 'wire'));
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      apply(p, 'Schematic grid', [op]);
      return schematicGrid(p.doc);
    },
  },
  {
    name: 'align',
    description: 'Align schematic parts (refs, e.g. "C1 C2 C3") by their outlines: left, right, top, bottom, centerX (same vertical axis), centerY (same row), or spread them evenly: distributeX / distributeY (first and last stay). Wires follow; pins stay on the pin grid; refused if a connection would change.',
    mutates: true,
    input: { type: 'object', properties: { refs: { type: 'string' }, mode: { type: 'string', enum: ['left', 'right', 'top', 'bottom', 'centerX', 'centerY', 'distributeX', 'distributeY'] } }, required: ['refs', 'mode'] },
    run: (p, a) => {
      const uids = symbolsByRefs(p, str(a.refs, 'refs'));
      const ops = alignOps(p.doc, p.engine, uids, str(a.mode, 'mode') as AlignMode);
      applyKeepingConnections(p, `Align ${a.mode}`, ops);
      return { aligned: uids.length, mode: a.mode, connections: 'unchanged' };
    },
  },
  {
    name: 'place_relative',
    description: 'Put schematic parts in a row next to an anchor part: side below / above / left / right of the anchor, gap mm from its outline (default 2 pin-grid steps), spacing mm between parts (default 1 step), in the given order, centred on the anchor. Example: decoupling capacitors below U1. Wires follow; refused if a connection would change. Use it to build compact blocks.',
    mutates: true,
    input: { type: 'object', properties: { anchor: { type: 'string' }, refs: { type: 'string' }, side: { type: 'string', enum: ['below', 'above', 'left', 'right'] }, gap: { type: 'number' }, spacing: { type: 'number' } }, required: ['anchor', 'refs', 'side'] },
    run: (p, a) => {
      const anchor = symbolsByRefs(p, str(a.anchor, 'anchor'))[0];
      if (!anchor) throw new ToolError(`No schematic symbol ${a.anchor}`);
      const uids = symbolsByRefs(p, str(a.refs, 'refs')).filter((u) => u !== anchor);
      const gap = optNum(a.gap, 'gap');
      const spacing = optNum(a.spacing, 'spacing');
      const ops = placeRelativeOps(p.doc, p.engine, anchor, uids, str(a.side, 'side') as Side, { ...(gap !== undefined ? { gap } : {}), ...(spacing !== undefined ? { spacing } : {}) });
      applyKeepingConnections(p, `Place next to ${a.anchor}`, ops);
      return { placed: uids.length, anchor: a.anchor, side: a.side, connections: 'unchanged' };
    },
  },
  {
    name: 'compact_blocks',
    description: 'Make the schematic compact: groups of parts joined by wires (with their power symbols and labels, and anything placed right next to them) are moved as a whole and packed into rows in reading order, gap mm apart (default 7.62). Connections never change. Run it when every block is wired and ERC is clean, then run tidy_wires.',
    mutates: true,
    input: { type: 'object', properties: { sheet: { type: 'string', description: 'Sheet name or path (default: every sheet)' }, gap: { type: 'number' } } },
    run: (p, a) => {
      const sheets = [...p.doc.nodes.values()].filter((n) => n.type === 'sheet' && (typeof a.sheet !== 'string' || !a.sheet.trim() || n.name === a.sheet.trim() || sheetPath(p.doc, n) === a.sheet.trim()));
      if (!sheets.length) throw new ToolError(`No sheet ${String(a.sheet)}`);
      const gap = optNum(a.gap, 'gap');
      const report: { sheet: string; groups: number; moved: number; areaBefore: number; areaAfter: number }[] = [];
      for (const sh of sheets) {
        const r = compactBlocksOps(p.doc, p.engine, sh.uid, { ...(gap !== undefined ? { gap } : {}) });
        apply(p, 'Compact blocks', r.ops);
        report.push({ sheet: sheetPath(p.doc, sh), groups: r.blocks, moved: r.moved, areaBefore: Math.round(r.areaBefore), areaAfter: Math.round(r.areaAfter) });
      }
      return { sheets: report, connections: 'unchanged' };
    },
  },
  {
    name: 'set_sheet_frame',
    description: 'Give a schematic sheet a drawing frame with a title block (title, revision, date, author, sheet n / m). size: auto (smallest paper that holds the sheet; default), A4, A3, A2, A1, A0, or none to remove it. The frame is centred on what is drawn. Fields you leave out keep their value; title defaults to the project name.',
    mutates: true,
    input: { type: 'object', properties: { sheet: { type: 'string' }, size: { type: 'string' }, title: { type: 'string' }, project: { type: 'string' }, revision: { type: 'string' }, date: { type: 'string', description: 'e.g. 2026-11-12' }, author: { type: 'string' } } },
    run: (p, a) => {
      const sheet = sheetByName(p, a.sheet);
      const opt = (k: string) => (typeof a[k] === 'string' ? (a[k] as string) : undefined);
      let r;
      try {
        r = setSheetFrameOps(p.doc, p.engine, sheet, {
          ...(opt('size') ? { size: opt('size')! } : {}),
          ...(opt('title') !== undefined ? { title: opt('title')! } : !sheet.props.title ? { title: p.name.replace(/\.hpcb$/i, '') } : {}),
          ...(opt('revision') !== undefined ? { revision: opt('revision')! } : {}),
          ...(opt('date') !== undefined ? { date: opt('date')! } : !sheet.props.date ? { date: localDate() } : {}),
          ...(opt('project') !== undefined ? { project: opt('project')! } : !p.doc.meta.projectName ? { project: p.name.replace(/\.hpcb$/i, '') } : {}),
          ...(opt('author') !== undefined ? { author: opt('author')! } : {}),
        });
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      apply(p, 'Sheet frame', r.ops);
      const f = sheetFrame(p.doc, sheet);
      return { sheet: sheetPath(p.doc, sheet), size: r.size, ...(f ? { fields: f.fields } : {}), ...(r.fits ? {} : { warning: 'The drawing is larger than the biggest paper; consider compact_blocks or more sheets.' }) };
    },
  },
  {
    name: 'add_note',
    description: 'Put a free text note on a schematic sheet (top-left corner at x, y mm; "\\n" for new lines), e.g. design decisions, calculations or assembly hints. size = text height in mm (default 1.5).',
    mutates: true,
    input: { type: 'object', properties: { text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, size: { type: 'number' }, sheet: { type: 'string' } }, required: ['text', 'x', 'y'] },
    run: (p, a) => {
      const sheet = sheetByName(p, a.sheet);
      const text = str(a.text, 'text').replace(/\\n/g, '\n');
      const { op, uid } = addNoteOp(sheet, text, { x: num(a.x, 'x'), y: num(a.y, 'y') }, optNum(a.size, 'size') ?? 1.5);
      apply(p, 'Add note', [op]);
      return { uid };
    },
  },
  {
    name: 'add_group_box',
    description: 'Draw a titled box around a block on a schematic sheet, e.g. "Power 20 V → 5 V", "MCU", "Sensors". Give refs (the parts of the block; their wires and power symbols are included) to size it automatically, or x, y, width, height in mm.',
    mutates: true,
    input: { type: 'object', properties: { title: { type: 'string' }, refs: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' }, sheet: { type: 'string' } }, required: ['title'] },
    run: (p, a) => {
      let rect;
      let sheet = sheetByName(p, a.sheet);
      if (typeof a.refs === 'string' && a.refs.trim()) {
        const uids = symbolsByRefs(p, a.refs);
        const first = p.doc.nodes.get(uids[0]!)!;
        sheet = sheetOf(p.doc, first) ?? sheet;
        // The block = these parts plus the wires and power symbols joined to them.
        const block = sheetBlocks(p.doc, p.engine, sheet.uid).filter((b) => b.items.some((u) => uids.includes(u)));
        const items = new Set<string>(uids);
        for (const b of block) for (const u of b.items) {
          const n = p.doc.nodes.get(u);
          if (n && (n.type !== 'symbol' || n.props.power || uids.includes(u))) items.add(u);
        }
        rect = groupBoxAround(p.doc, p.engine, items);
      } else {
        const x = num(a.x, 'x'), y = num(a.y, 'y');
        rect = { minX: x, minY: y, maxX: x + num(a.width, 'width'), maxY: y + num(a.height, 'height') };
      }
      if (!rect) throw new ToolError('Nothing to put a box around');
      const { op, uid } = addGroupBoxOp(sheet, str(a.title, 'title'), rect);
      apply(p, 'Add group box', [op]);
      return { uid, box: { x: rect.minX, y: rect.minY, width: +(rect.maxX - rect.minX).toFixed(2), height: +(rect.maxY - rect.minY).toFixed(2) } };
    },
  },
  {
    name: 'tidy_wires',
    description: 'Straighten schematic wiring: wires that bend between two points are re-routed (for example sliding a T along the wire it joins), and where only a small part is off by a grid step or two (a divider, a pull-up), that part is moved so the pins line up. Connections never change. Run it after wiring a block. move_parts: false only re-routes.',
    mutates: true,
    input: { type: 'object', properties: { sheet: { type: 'string', description: 'Sheet name or path (default: every sheet)' }, move_parts: { type: 'boolean' } } },
    run: (p, a) => {
      const sheets = [...p.doc.nodes.values()].filter((n) => n.type === 'sheet' && (typeof a.sheet !== 'string' || !a.sheet.trim() || n.name === a.sheet.trim() || sheetPath(p.doc, n) === a.sheet.trim()));
      if (!sheets.length) throw new ToolError(`No sheet ${String(a.sheet)}`);
      const report: { sheet: string; bendsBefore: number; bendsAfter: number; rerouted: number; moved: string[] }[] = [];
      for (const sh of sheets) {
        const r = tidyWiresOps(p.doc, p.engine, sh.uid, { ...(a.move_parts === false ? { moveParts: false } : {}) });
        apply(p, 'Tidy wires', r.ops);
        report.push({ sheet: sheetPath(p.doc, sh), bendsBefore: r.before, bendsAfter: r.after, rerouted: r.rerouted, moved: r.moved });
      }
      return { sheets: report, connections: 'unchanged' };
    },
  },
  {
    name: 'annotate',
    description: 'Renumber part references per prefix in reading order (sheet by sheet, top to bottom, then left to right). mode "keep" (default) only numbers parts without a number ("R?") or with a duplicate reference; "reset" renumbers every part in scope from 1. sheet limits it to one sheet (name or path). Board components are renamed with their symbols; run update_pcb afterwards to rename the nets (routed copper follows).',
    mutates: true,
    input: { type: 'object', properties: { mode: { type: 'string', enum: ['keep', 'reset'] }, sheet: { type: 'string' }, power: { type: 'boolean', description: 'Also renumber power symbols (#PWR); default true' } } },
    run: (p, a) => {
      let sheet: string | undefined;
      if (typeof a.sheet === 'string' && a.sheet.trim()) {
        const want = a.sheet.trim();
        const sh = [...p.doc.nodes.values()].find((n) => n.type === 'sheet' && (n.name === want || n.uid === want || sheetPath(p.doc, n) === want));
        if (!sh) throw new ToolError(`No sheet ${want}`);
        sheet = sh.uid;
      }
      const mode = a.mode === 'reset' ? 'reset' : 'keep';
      const res = annotateOps(p.doc, p.engine, { mode, ...(sheet ? { sheet } : {}), ...(a.power === false ? { power: false } : {}) });
      apply(p, `Annotate (${mode})`, res.ops);
      return { mode, renamed: res.renames.length, renames: Object.fromEntries(res.renames), next: res.renames.length ? 'Run update_pcb so the board nets follow the new names.' : 'Nothing to renumber.' };
    },
  },
  {
    name: 'duplicate',
    description: 'Copy schematic parts (by reference, e.g. "R1 C3 U2") with the wires between them and the power symbols / labels on those wires, and place the copy dx, dy mm away. The copy gets the next free references; its internal connections are kept, it does not connect to anything else. Refused if the copy would land on existing pins or wires.',
    mutates: true,
    input: { type: 'object', properties: { refs: { type: 'string', description: 'References or uids, space / comma separated' }, dx: { type: 'number' }, dy: { type: 'number' } }, required: ['refs'] },
    run: (p, a) => {
      const wanted = str(a.refs, 'refs').split(/[,\s]+/).filter(Boolean);
      const syms = [...p.doc.nodes.values()].filter((n) => n.type === 'symbol' && (wanted.includes(String(n.props.ref ?? n.name)) || wanted.includes(n.uid)));
      if (!syms.length) throw new ToolError(`No schematic symbols ${wanted.join(', ')}`);
      const sheet = sheetOf(p.doc, syms[0]!);
      if (!sheet) throw new ToolError('Symbol is not on a sheet');
      const items = new Set(syms.map((n) => n.uid));
      // Wires reachable from the parts' pins, and power symbols / labels at their ends.
      const pts: Vec2[] = [];
      for (const s0 of syms) for (const c of s0.children) {
        const pn = p.doc.nodes.get(c);
        const local = pn?.type === 'pin' ? vec(p.engine.get(pn.uid, 'position')?.value) : undefined;
        if (local) pts.push(symToSheet(symbolFrame(p.engine, s0.uid), local));
      }
      const near = (q: Vec2) => pts.some((r) => Math.abs(r.x - q.x) < 1e-3 && Math.abs(r.y - q.y) < 1e-3);
      const sheetKids = sheet.children.map((c) => p.doc.nodes.get(c)!).filter(Boolean);
      for (let grew = true; grew; ) {
        grew = false;
        for (const w of sheetKids) {
          if (w.type !== 'wire' || items.has(w.uid)) continue;
          const s1 = vec(p.engine.get(w.uid, 'start')?.value), e1 = vec(p.engine.get(w.uid, 'end')?.value);
          if (s1 && e1 && (near(s1) || near(e1))) (items.add(w.uid), pts.push(s1, e1), (grew = true));
        }
      }
      for (const n of sheetKids) {
        if (items.has(n.uid)) continue;
        if (n.type === 'label' || n.type === 'junction' || n.type === 'noconnect') {
          const at = vec(p.engine.get(n.uid, 'position')?.value);
          if (at && near(at)) items.add(n.uid);
        } else if (n.type === 'symbol' && n.props.power) {
          const lbl = n.children.map((c) => p.doc.nodes.get(c)).find((k) => k?.type === 'label');
          const at = lbl ? vec(p.engine.get(lbl.uid, 'position')?.value) : undefined;
          if (at && near(at)) items.add(n.uid);
        }
      }
      const clip = copyItems(p.doc, p.engine, items);
      if (!clip) throw new ToolError('Nothing to copy');
      // Whole pin-grid steps, so copied pins stay on the pin grid.
      const g = schematicGrid(p.doc).pin;
      const dx = Math.round((optNum(a.dx, 'dx') ?? 25.4) / g) * g;
      const dy = Math.round((optNum(a.dy, 'dy') ?? 0) / g) * g;
      const before = groupsOf(p);
      const res = pasteOps(p.doc, sheet.uid, clip, { x: dx, y: dy });
      apply(p, `Duplicate ${wanted.join(' ')}`, res.ops);
      // The originals keep exactly their connections, and the copy only meets them through
      // named nets (power symbols, labels), never by touching pins or wires.
      const fresh = new Set(res.refs.values());
      const isNew = (pin: string) => fresh.has(pin.split('.')[0]!);
      const nets = extractNetlist(p.doc, p.engine).nets.map((n) => ({ named: n.named, pins: n.pins.map((x) => `${x.ref}.${x.pin}`).sort() }));
      const touches = nets.some((n) => n.named === 'auto' && n.pins.some(isNew) && !n.pins.every(isNew)) || copyTouches(p, sheet.uid, new Set(res.ops.flatMap((o) => (o.op === 'add' ? o.tree.nodes.map((x) => x.uid) : []))));
      const oldOnly = nets.map((n) => n.pins.filter((x) => !isNew(x)).join(' ')).filter((g0) => g0.includes(' ')).sort();
      if (touches || JSON.stringify(oldOnly) !== JSON.stringify(before)) {
        p.history.undo();
        throw new ToolError(`The copy would land on existing pins or wires at dx ${dx.toFixed(2)}, dy ${dy.toFixed(2)} mm. Choose an offset with free space.`);
      }
      return { refs: Object.fromEntries(res.refs), items: res.uids.length, offset: { dx: +dx.toFixed(3), dy: +dy.toFixed(3) } };
    },
  },
  {
    name: 'placement_report',
    description: 'How good the placement is, measured: distance of decoupling capacitors to the supply pins they serve, area of switching loops, crystals, feedback parts, distance of sensitive nets to switching ones, heat, connectors and the board edge, lengths of critical nets, room round fine-pitch parts and between blocks. Every value comes with its definition and the objects it was taken from; a verdict only where there is a target, which names its source. Without a target the value has no verdict: do not invent one. Read it before and after placing parts.',
    mutates: false,
    input: {
      type: 'object',
      properties: {
        refs: { type: 'array', items: { type: 'string' }, description: 'Only measures that involve these parts' },
        block: { type: 'string', description: 'Only parts of this schematic block (name of a group box or sheet)' },
        measures: { type: 'array', items: { type: 'string', enum: Object.keys(MEASURES) }, description: 'Only these measures' },
        definitions: { type: 'boolean', description: 'Also the definition of each measure in the list' },
      },
    },
    run: (p, a) => {
      let refs = Array.isArray(a.refs) ? a.refs.map((r) => one(p, String(r), 'element').name) : undefined;
      if (a.block !== undefined) {
        const want = str(a.block, 'block').toLowerCase();
        const all = schematicBlocks(p.doc, p.engine, [...p.doc.nodes.values()].filter((n) => n.type === 'element').map((n) => n.name));
        const names = [...new Set([...all.values()].map((v) => v.split('#')[0]!))];
        const inBlock = [...all].filter(([, v]) => [want, `sheet ${want}`].includes(v.split('#')[0]!.toLowerCase())).map(([r]) => r);
        if (!inBlock.length) throw new ToolError(names.length ? `No block "${a.block}". Blocks: ${names.join(', ')}.` : 'This design has no blocks: group boxes, or more than one sheet.');
        refs = refs ? refs.filter((r) => inBlock.includes(r)) : inBlock;
      }
      return placementList(p, { ...(refs ? { refs } : {}), ...(Array.isArray(a.measures) ? { measures: a.measures.map(String) } : {}), definitions: a.definitions === true });
    },
  },
  {
    name: 'placement_rules',
    description: 'The rulebook of placement: what to do with each kind of part and why, how it is checked, how strict it is, and the source. Read the rules of the parts at hand (refs) before you place them, not the whole book; without arguments: which kinds are in the design. The first rule in a list goes before the later ones (datasheet of the part, then this project, then its kind, then general). Name the rule you followed; where two disagree, say so.',
    mutates: false,
    input: { type: 'object', properties: { refs: { type: 'array', items: { type: 'string' }, description: 'Parts, e.g. ["U1", "C3"]' }, kind: { type: 'string', enum: KIND_IDS } } },
    run: (p, a) => {
      if (a.kind !== undefined && !KIND_IDS.includes(String(a.kind))) throw new ToolError(`No kind "${a.kind}". Kinds: ${KIND_IDS.join(', ')}.`);
      return rulesList(p, { ...(Array.isArray(a.refs) ? { refs: a.refs.map((r) => one(p, String(r), 'element').name) } : {}), ...(a.kind !== undefined ? { kind: a.kind as ComponentKind } : {}) });
    },
  },
  {
    name: 'set_placement_limit',
    description: 'Record a placement limit that the datasheet of one part states ("C_IN within 3 mm of VIN"), so that placement_report judges the part by it. Only with the document and page it stands on; it goes before every other rule. Switching a rule off or changing its limit for the project is up to the user (Board panel, Placement rules).',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, measure: { type: 'string', enum: Object.keys(MEASURES) }, limit: { type: 'number', description: 'In the unit of the measure (mm, mm², %, °)' }, source: { type: 'string', description: 'Datasheet and page, e.g. "TPS54331 datasheet, page 24"' }, remove: { type: 'boolean', description: 'Take the limit away again' } }, required: ['ref', 'measure'] },
    run: (p, a) => {
      const el = one(p, str(a.ref, 'ref'), 'element');
      const measure = str(a.measure, 'measure') as MeasureId;
      if (!Object.hasOwn(MEASURES, measure)) throw new ToolError(`No measure "${measure}". Measures: ${Object.keys(MEASURES).join(', ')}.`);
      if (a.remove === true) apply(p, `Placement limit of ${el.name}`, [datasheetLimitOp(p, el.uid, measure, null, '')]);
      else {
        const limit = num(a.limit, 'limit');
        if (limit < 0) throw new ToolError('A limit is 0 or more.');
        const source = a.source === undefined ? '' : str(a.source, 'source').trim();
        if (!/\b(p\.?|page|pages|section|table|figure|fig\.?)\s*\d/i.test(source)) throw new ToolError('Give the document and the page the limit stands on, e.g. "TPS54331 datasheet, page 24". A limit without a source is not recorded.');
        apply(p, `Placement limit of ${el.name}`, [datasheetLimitOp(p, el.uid, measure, limit, source)]);
      }
      return placementList(p, { refs: [el.name], measures: [measure] });
    },
  },
  {
    name: 'view_board',
    description: 'A picture (PNG) of the board, or of a schematic sheet, with a ruler in mm in the coordinates the other tools use. Use it for what figures miss: how the blocks follow each other, tidiness, texts that cover something. Decide about a distance or a rule on the values of placement_report and run_drc, never on what the picture seems to show. Default: the whole board from above with copper, silkscreen, missing connections, references and marks (errors of the check, open comments, reasons that no longer hold; `marks` in the answer says what each number is). refs: these parts with their surroundings. area: a rectangle.',
    mutates: false,
    input: {
      type: 'object',
      properties: {
        what: { type: 'string', enum: ['board', 'schematic'], description: 'Default board; sheet alone also means schematic' },
        sheet: { type: 'string', description: 'Schematic sheet, name or path (default: the sheet of refs, else the first)' },
        refs: { type: 'array', items: { type: 'string' }, description: 'Parts to look at' },
        around: { type: 'number', description: 'Room round the parts in mm (default 5, schematic 12)' },
        area: { type: 'array', items: { type: 'number' }, description: '[x0, y0, x1, y1] in mm' },
        layers: { type: 'array', items: { type: 'string' }, description: 'Default: all copper, silkscreen of the side looked at, outline' },
        from_below: { type: 'boolean' }, ratsnest: { type: 'boolean' }, references: { type: 'boolean' }, marks: { type: 'boolean' },
        width: { type: 'number', description: 'Longest edge in pixels, 300 to 1568 (default 1200)' },
      },
    },
    run: async (p, a, ctx) => {
      if (ctx.pictures === false) return { note: 'You cannot take pictures here, so there is none. These are the measures of the placement instead.', ...placementList(p, Array.isArray(a.refs) ? { refs: a.refs.map(String) } : {}) };
      const on = (v: unknown) => (v === undefined ? undefined : v === true || v === 'true');
      const list = (v: unknown) => (v === undefined ? undefined : (Array.isArray(v) ? v : String(v).split(',')).map((x) => String(x).trim()).filter(Boolean));
      const schematic = a.what === 'schematic' || (a.what === undefined && a.sheet !== undefined);
      if (a.what !== undefined && a.what !== 'board' && a.what !== 'schematic') throw new ToolError('what is board or schematic.');
      const names = list(a.refs);
      const refs = names?.map((r) => one(p, r, schematic ? 'symbol' : 'element'));
      const area = list(a.area)?.map(Number);
      if (area && (area.length !== 4 || area.some((v) => !Number.isFinite(v)) || Math.abs(area[2]! - area[0]!) < 0.5 || Math.abs(area[3]! - area[1]!) < 0.5)) throw new ToolError('area is [x0, y0, x1, y1] in mm, at least 0.5 mm each way.');
      const layers = list(a.layers);
      const known = new Set(p.layers.map((l) => l.name));
      const wrong = layers?.filter((l) => !known.has(l));
      if (wrong?.length) throw new ToolError(`No layer ${wrong.join(', ')}. Layers: ${[...known].join(', ')}`);
      let sheet = a.sheet === undefined ? undefined : str(a.sheet, 'sheet');
      if (schematic && !sheet && refs?.length) for (let n: DocNode | undefined = refs[0]; n; n = n.parent ? p.doc.nodes.get(n.parent) : undefined) if (n.type === 'sheet') { sheet = n.uid; break; }
      const o = { sheet, refs, area: area ? { x0: area[0]!, y0: area[1]!, x1: area[2]!, y1: area[3]! } : undefined, layers, around: optNum(a.around, 'around'), width: optNum(a.width, 'width'), below: on(a.from_below), ratsnest: on(a.ratsnest), references: on(a.references), marks: on(a.marks) };
      try {
        return await (schematic ? viewSheet(p, o) : viewBoard(p, o));
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
    },
  },
  {
    name: 'review_design',
    description: 'The review before export: what the program finds by itself in power, protection, decoupling, signals, connectors, placement, routing, texts and fabrication, each finding with its objects and its evidence, whether a comment stands for it already (state new, open, settled by a person, or changed since), and what was not looked at. Changes nothing; post_findings writes the comments.',
    mutates: false,
    input: { type: 'object', properties: {} },
    run: (p) => reviewAnswer(p),
  },
  {
    name: 'post_findings',
    description: 'Put findings of the review on the design as comments, on their objects. keys: findings of review_design ("all" for every one). own: findings of yours, each with area, text, objects and evidence (a value from a tool, a rule, or a datasheet with its page); without an object or evidence it is refused. What has a comment already, or was settled by a person and did not change, is not posted again.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        keys: { type: 'array', items: { type: 'string' }, description: 'Keys from review_design, or ["all"]' },
        own: {
          type: 'array',
          items: {
            type: 'object',
            properties: { area: { type: 'string', enum: Object.keys(REVIEW_AREAS) }, text: { type: 'string' }, objects: { type: 'array', items: { type: 'string' } }, evidence_kind: { type: 'string', enum: ['value', 'rule', 'datasheet'] }, evidence: { type: 'string' } },
            required: ['area', 'text', 'objects', 'evidence_kind', 'evidence'],
          },
        },
      },
    },
    run: (p, a) => {
      const keys = (Array.isArray(a.keys) ? a.keys : a.keys === undefined ? [] : [a.keys]).map(String);
      const own = Array.isArray(a.own) ? (a.own as Record<string, unknown>[]) : [];
      if (!keys.length && !own.length) throw new ToolError('Give keys (from review_design, or ["all"]) or findings of your own.');
      let mine;
      try {
        mine = own.map((o) => ownFinding(o, (r) => one(p, r)));
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      const { states } = reviewNow(p);
      const wrong = keys.filter((k) => k !== 'all' && !states.some((s) => s.finding.key === k));
      if (wrong.length) throw new ToolError(`Not a finding of review_design now: ${wrong.join('; ')}`);
      const make = placeForComments(p);
      if (make.length) apply(p, 'Comments', make);
      const chosen = [...states.filter((s) => keys.includes('all') || keys.includes(s.finding.key)), ...findingStates(p.doc, mine)];
      const { ops, threads } = postFindingOps(p, chosen, { text: '', author: p.author ?? 'AI agent', color: '#b48cff' });
      if (ops.length) apply(p, 'Findings of the review', ops);
      return { posted: threads.length, alreadyOpen: chosen.filter((s) => s.state === 'open').length, settledByAPerson: chosen.filter((s) => s.state === 'settled').length };
    },
  },
  {
    name: 'list_reasons',
    description: 'Why parts stand where they stand: each reason with its limit, the value measured now and its source, broken ones first. Read it before you move a part that has some.',
    mutates: false,
    input: { type: 'object', properties: { ref: { type: 'string', description: 'Only this part' } } },
    run: (p, a) => {
      const el = a.ref === undefined ? undefined : one(p, str(a.ref, 'ref'), 'element').uid;
      const list = reasonStates(p.doc, p.engine, p.copper, el ? { el } : {});
      const rank = { broken: 0, lost: 0, kept: 1, note: 2 };
      return { reasons: list.sort((x, y) => rank[x.state] - rank[y.state]).map(showReason) };
    },
  },
  {
    name: 'set_reason',
    description: 'Write down why a part stands where it does, when you placed it there on purpose. Give what checks it: a placement measure (as in placement_report), or the distance to another part (`to`), with a limit; without a limit the one of the rule is taken. A reason that cannot be measured is kept as a note. The source: "rule" with the id from placement_rules, "datasheet" with document and page, "comment" with the thread, or "project" with the requirement. The user sees it as "Why here", and is warned when a later move breaks it.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        ref: { type: 'string' }, text: { type: 'string', description: 'One sentence, in plain words' },
        measure: { type: 'string', enum: ['distance', ...Object.keys(MEASURES)] }, to: { type: 'string', description: 'For distance: the other part' },
        at_most: { type: 'number' }, at_least: { type: 'number' },
        source: { type: 'string', enum: ['rule', 'datasheet', 'comment', 'project'] }, source_ref: { type: 'string', description: 'Rule id, document and page, or the requirement' }, thread: { type: 'string', description: 'Id of the comment thread that led to it' },
      },
      required: ['ref', 'text', 'source'],
    },
    run: (p, a) => {
      const el = one(p, str(a.ref, 'ref'), 'element');
      const source = str(a.source, 'source');
      if (!['rule', 'datasheet', 'comment', 'project'].includes(source)) throw new ToolError('source is rule, datasheet, comment or project.');
      const refText = a.source_ref === undefined ? '' : str(a.source_ref, 'source_ref').trim();
      const rule = source === 'rule' ? PLACEMENT_RULES.find((r) => r.id === refText) : undefined;
      if (source === 'rule' && !rule) throw new ToolError(`No placement rule "${refText}". placement_rules lists them for a part.`);
      if (source === 'datasheet' && !/\b(p\.?|page|pages|section|table|figure|fig\.?)\s*\d/i.test(refText)) throw new ToolError('Give the document and the page in source_ref, e.g. "TPS54331 datasheet, page 24".');
      if (source === 'project' && !refText) throw new ToolError('Say in source_ref which requirement it is.');
      const thread = a.thread === undefined ? undefined : commentThreads(p.doc).find((t, i) => t.uid === a.thread || String(i + 1) === String(a.thread))?.uid;
      if ((source === 'comment' || a.thread !== undefined) && !thread) throw new ToolError('Give the comment thread it came from (list_comments).');
      const measure = (a.measure === undefined ? undefined : str(a.measure, 'measure')) as PlaceReason['measure'];
      if (measure && measure !== 'distance' && !Object.hasOwn(MEASURES, measure)) throw new ToolError(`No measure "${measure}".`);
      const to = measure === 'distance' ? one(p, str(a.to, 'to'), 'element') : undefined;
      if (to === el) throw new ToolError('The other part is the part itself.');
      const max = optNum(a.at_most, 'at_most'), min = optNum(a.at_least, 'at_least');
      if (max !== undefined && min !== undefined) throw new ToolError('Give at_most or at_least, not both.');
      const r: PlaceReason = { id: newReasonId(), text: str(a.text, 'text').trim(), source: source as PlaceReason['source'], ...(refText ? { ref: refText } : {}), ...(thread ? { thread } : {}), by: p.author ?? 'Agent', agent: true, at: new Date().toISOString() };
      if (measure) {
        r.measure = measure;
        if (to) r.to = to.uid;
        const now = measure === 'distance' ? [] : placementList(p, { refs: [el.name], measures: [measure] }).measures;
        if (measure !== 'distance' && !now.length) throw new ToolError(`${measure} is not measured on ${el.name} now. placement_report with refs ["${el.name}"] shows what is.`);
        const limit = max ?? min ?? now.find((m) => m.limit !== undefined)?.limit;
        if (limit === undefined) throw new ToolError('This measure has no limit in the rules: give at_most or at_least, or leave the measure out to keep the reason as a note.');
        r.limit = limit;
        if (max !== undefined || min !== undefined) r.op = max !== undefined ? 'max' : 'min';
      }
      // The same check once more replaces the agent's earlier one; what a person wrote stays.
      const rest = reasonsOf(el).filter((x) => !(x.agent && (x.text === r.text || (r.measure && x.measure === r.measure && x.to === r.to))));
      apply(p, `Reason of ${el.name}`, [setReasonsOp(el, [...rest, r])]);
      return showReason(reasonStates(p.doc, p.engine, p.copper, { el: el.uid }).find((x) => x.reason.id === r.id)!);
    },
  },
  {
    name: 'remove_reason',
    description: 'Take one of your own reasons off a part (id from list_reasons). What a person wrote stays.',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, id: { type: 'string' } }, required: ['ref', 'id'] },
    run: (p, a) => {
      const el = one(p, str(a.ref, 'ref'), 'element');
      const r = reasonsOf(el).find((x) => x.id === a.id);
      if (!r) throw new ToolError(`${el.name} has no reason "${a.id}".`);
      if (!r.agent) throw new ToolError('Only a person removes a reason that a person gave.');
      apply(p, `Reason of ${el.name}`, [setReasonsOp(el, reasonsOf(el).filter((x) => x !== r))]);
      return { removed: r.text };
    },
  },
  {
    name: 'move_part',
    description: 'Place a board part: position in mm (board coordinates, Y down) and optional rotation in degrees (counter-clockwise). Traces that end on its pads follow it, laid again at 45° from their other end (keep_traces: false leaves them where they are).',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, rotation: { type: 'number' }, keep_traces: { type: 'boolean', description: 'Default true: traces follow the part' } }, required: ['ref', 'x', 'y'] },
    run: (p, a) => {
      const el = one(p, str(a.ref, 'ref'), 'element');
      if (el.props.locked) throw new ToolError(`${el.name} is locked; unlock it first (lock with locked: false).`);
      const p0 = vec(p.engine.get(el.uid, 'position')?.value) ?? { x: 0, y: 0 };
      const r0 = Number(p.engine.get(el.uid, 'rotation')?.value ?? 0);
      const p1 = { x: num(a.x, 'x'), y: num(a.y, 'y') };
      const ops: Op[] = [{ op: 'setRule', uid: el.uid, name: 'position', decl: { name: 'position', value: p1 } }];
      const rot = optNum(a.rotation, 'rotation');
      const r1 = rot !== undefined ? ((rot % 360) + 360) % 360 : r0;
      if (rot !== undefined) ops.push({ op: 'setRule', uid: el.uid, name: 'rotation', decl: { name: 'rotation', value: r1 } });
      let followed = 0;
      if (a.keep_traces !== false) {
        const plan = rubberbandPlan(p.doc, p.engine, p.copper, [el.uid]);
        followed = plan.items.length;
        ops.push(...rubberbandOps(plan, partTransform(p0, r0, p1, r1), { fix45: true, doc: p.doc }));
      }
      const placed = watchPlacement(p);
      apply(p, 'Move part', ops);
      const g = topGroup(p.doc, el.uid);
      return { ...summarize(p, el), tracesFollowed: followed, ...placed(), ...(g ? { note: `${el.name} is in group ${g.name || g.uid}; only the part moved. move_items moves the whole group.` } : {}) };
    },
  },
  {
    name: 'route',
    description: 'Lay copper between two pads of the same net (e.g. from "R1.2" to "D1.2") as a 45° path, with optional waypoints. Width comes from the net rules unless given. mode: "none" (default; the plain path, run_drc afterwards), "walkaround" (the path goes around other nets\' copper and their clearance; fails, saying where it stopped, when there is no way on this layer) or "shove" (other nets\' traces in the way are pushed aside; fails when they cannot move).',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        from: { type: 'string' },
        to: { type: 'string' },
        layer: { type: 'string', description: 'Copper layer (default F.Cu)' },
        width: { type: 'string', description: 'Optional width, e.g. "0.4mm"' },
        waypoints: { type: 'array', items: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } }, description: 'Optional intermediate points (mm)' },
        mode: { type: 'string', enum: ['none', 'walkaround', 'shove'], description: 'How other copper is treated (default none)' },
      },
      required: ['from', 'to'],
    },
    run: (p, a) => {
      const pa = one(p, str(a.from, 'from'), 'pad');
      const pb = one(p, str(a.to, 'to'), 'pad');
      const net = pa.props.net;
      if (!net || net !== pb.props.net) throw new ToolError(`${a.from} (${net ?? 'no net'}) and ${a.to} (${pb.props.net ?? 'no net'}) are not on the same net.`);
      const netNode = [...p.doc.nodes.values()].find((n) => n.type === 'net' && n.name === net);
      if (!netNode) throw new ToolError(`Net ${net} has no net object; run update_pcb first.`);
      const layer = typeof a.layer === 'string' ? a.layer : p.copper[0]!;
      if (!p.copper.includes(layer)) throw new ToolError(`Unknown copper layer ${layer}. Layers: ${p.copper.join(', ')}`);
      const ga = padGeom(p.doc, p.engine, pa, p.copper)!;
      const gb = padGeom(p.doc, p.engine, pb, p.copper)!;
      const pts: Vec2[] = [ga.center, ...((Array.isArray(a.waypoints) ? a.waypoints : []) as Vec2[]).map((w) => ({ x: num(w.x, 'x'), y: num(w.y, 'y') })), gb.center];
      const extra: RuleDecl[] = [];
      if (typeof a.width === 'string') {
        try {
          extra.push({ name: 'traceWidth', value: parseRuleValue('traceWidth', a.width) });
        } catch (e) {
          throw new ToolError((e as Error).message);
        }
      }
      const mode = a.mode === undefined ? 'none' : str(a.mode, 'mode');
      if (!['none', 'walkaround', 'shove'].includes(mode)) throw new ToolError('mode must be none, walkaround or shove');
      const width = (extra[0]?.value as number | undefined) ?? undefined;
      const path: Vec2[] = [pts[0]!];
      if (mode === 'walkaround') {
        const w = routeWorld(p.doc, p.engine, p.copper, String(net), width !== undefined ? { width } : {});
        for (let i = 0; i + 1 < pts.length; i++) {
          const r = walkaround(w, layer, path[path.length - 1]!, pts[i + 1]!, { budgetMs: 3000 });
          path.push(...r.path.slice(1));
          if (!r.reached) {
            const end = path[path.length - 1]!;
            const why = segmentHit(w, layer, end, pts[i + 1]!);
            throw new ToolError(`No way around on ${layer}: the path stops at (${end.x.toFixed(3)}, ${end.y.toFixed(3)})${why?.net ? `, blocked by ${why.net}` : why?.uid === 'edge' ? ', at the board edge' : ''}. Try another layer, a waypoint, mode "shove", or a via.`);
          }
        }
      } else for (let i = 0; i + 1 < pts.length; i++) path.push(...route45(pts[i]!, pts[i + 1]!, true).slice(1));
      const ops: Op[] = [];
      for (let i = 0; i + 1 < path.length; i++) {
        if (dist(path[i]!, path[i + 1]!) < 1e-6) continue;
        ops.push({ op: 'add', parent: netNode.uid, index: netNode.children.length + i, tree: { nodes: [{ uid: newUid('tr'), type: 'trace', name: '', props: {}, rules: [{ name: 'start', value: path[i]! }, { name: 'end', value: path[i + 1]! }, { name: 'layer', value: layer }, ...extra], parent: netNode.uid, children: [] }] } });
      }
      const segments = ops.length;
      let shoved: string[] = [];
      if (mode === 'shove') {
        const traces = path.slice(1).map((b, i) => ({ layer, a: path[i]!, b, width: width ?? (Number(p.engine.get(netNode.uid, 'traceWidth')?.value ?? 0.25)) }));
        const r = planShove(p.doc, p.engine, p.copper, { net: String(net), traces });
        if (r.error) throw new ToolError(`Cannot shove: ${r.error}. Try mode "walkaround", waypoints or another layer.`);
        ops.push(...r.ops);
        shoved = r.nets;
      }
      apply(p, 'Route', ops);
      const st = computeRatsnest(p.doc, p.engine, p.copper).nets.find((n) => n.net === net);
      return { net, segments, layer, mode, ...(mode === 'shove' ? { shoved } : {}), points: path.map((q) => ({ x: +q.x.toFixed(4), y: +q.y.toFixed(4) })), netFullyConnected: st ? st.islands <= 1 : true };
    },
  },
  {
    name: 'drag_trace',
    description: 'Move one straight trace segment sideways by offset mm (positive: to the left of its start → end): the segments joined to its ends stretch and keep their angles, an end on a pad or via gets a 45° piece. mode "walkaround" (default) stops the drag at other copper (the offset applied is returned), "shove" pushes other traces aside, "none" moves it as asked.',
    mutates: true,
    input: { type: 'object', properties: { trace: { type: 'string', description: 'Trace uid or selector' }, offset: { type: 'number' }, mode: { type: 'string', enum: ['none', 'walkaround', 'shove'] } }, required: ['trace', 'offset'] },
    run: (p, a) => {
      const t = one(p, str(a.trace, 'trace'), 'trace');
      const net = p.doc.nodes.get(t.parent!)?.name ?? '';
      const mode = a.mode === undefined ? 'walkaround' : str(a.mode, 'mode');
      if (!['none', 'walkaround', 'shove'].includes(mode)) throw new ToolError('mode must be none, walkaround or shove');
      const world = mode === 'walkaround' ? routeWorld(p.doc, p.engine, p.copper, net, { width: Number(p.engine.get(t.uid, 'traceWidth')?.value ?? 0.25) }) : undefined;
      const plan = planDragSegment(p.doc, p.engine, p.copper, t.uid, num(a.offset, 'offset'), world ? { world } : {});
      if (plan.error) throw new ToolError(`Cannot drag: ${plan.error}`);
      const ops = [...plan.ops];
      if (mode === 'shove') {
        const r = planShove(p.doc, p.engine, p.copper, { net, traces: plan.pieces.map((q) => ({ layer: q.layer, a: q.a, b: q.b, width: q.w })) });
        if (r.error) throw new ToolError(`Cannot shove: ${r.error}`);
        ops.push(...r.ops);
      }
      apply(p, 'Drag trace', ops);
      return { net, offset: plan.offset, segments: plan.pieces.length };
    },
  },
  {
    name: 'get_board_outline',
    description: 'The board shape: bounding box, size, area, and the outline points (simplified to at most max_points, default 64, within 0.05 mm where possible), plus cut-outs and mounting holes. Use it to see where parts fit before placing them.',
    mutates: false,
    input: { type: 'object', properties: { max_points: { type: 'number' } } },
    run: (p, a) => {
      const o = boardOutline(p.doc, p.engine);
      const loop = o.loops[0];
      if (!loop) throw new ToolError('The board has no closed outline yet (use set_board_outline).');
      const max = Math.max(4, Math.min(2000, optNum(a.max_points, 'max_points') ?? 64));
      const simplify = (pts: Vec2[], tol: number): Vec2[] => {
        if (pts.length < 3) return pts;
        const seg = (q: Vec2, s0: Vec2, s1: Vec2) => {
          const dx = s1.x - s0.x;
          const dy = s1.y - s0.y;
          const l = dx * dx + dy * dy || 1e-12;
          const t = Math.max(0, Math.min(1, ((q.x - s0.x) * dx + (q.y - s0.y) * dy) / l));
          return Math.hypot(q.x - (s0.x + t * dx), q.y - (s0.y + t * dy));
        };
        const keep = new Uint8Array(pts.length);
        keep[0] = keep[pts.length - 1] = 1;
        const stack: [number, number][] = [[0, pts.length - 1]];
        while (stack.length) {
          const [i0, i1] = stack.pop()!;
          let best = -1;
          let bd = tol;
          for (let i = i0 + 1; i < i1; i++) {
            const d = seg(pts[i]!, pts[i0]!, pts[i1]!);
            if (d > bd) (bd = d), (best = i);
          }
          if (best >= 0) (keep[best] = 1), stack.push([i0, best], [best, i1]);
        }
        return pts.filter((_, i) => keep[i]);
      };
      // Split the closed loop at its farthest point pair so the simplification keeps both ends.
      const closed = [...loop, loop[0]!];
      let tol = 0.05;
      let pts = simplify(closed, tol).slice(0, -1);
      while (pts.length > max && tol < 50) pts = simplify(closed, (tol *= 1.6)).slice(0, -1);
      const xs = loop.map((q) => q.x);
      const ys = loop.map((q) => q.y);
      let area = 0;
      for (let i = 0; i < loop.length; i++) {
        const q = loop[i]!;
        const r = loop[(i + 1) % loop.length]!;
        area += q.x * r.y - r.x * q.y;
      }
      const holes = [...p.doc.nodes.values()]
        .filter((n) => n.type === 'element' && n.children.some((c) => p.engine.get(c, 'padType')?.value === 'npth' || /^H\d+$/.test(n.name)))
        .map((n) => ({ ref: n.name, at: vec(p.engine.get(n.uid, 'position')?.value) }));
      return {
        bbox: { minX: +Math.min(...xs).toFixed(3), minY: +Math.min(...ys).toFixed(3), maxX: +Math.max(...xs).toFixed(3), maxY: +Math.max(...ys).toFixed(3) },
        width: +(Math.max(...xs) - Math.min(...xs)).toFixed(3),
        height: +(Math.max(...ys) - Math.min(...ys)).toFixed(3),
        areaMm2: +Math.abs(area / 2).toFixed(1),
        pointsInFile: loop.length,
        tolerance: +tol.toFixed(3),
        points: pts.map((q) => [+q.x.toFixed(3), +q.y.toFixed(3)]),
        cutouts: o.loops.slice(1).map((l, i) => {
          const cx = l.map((q) => q.x);
          const cy = l.map((q) => q.y);
          const minX = Math.min(...cx), minY = Math.min(...cy);
          return { uids: o.uids[i + 1], x: +minX.toFixed(3), y: +minY.toFixed(3), width: +(Math.max(...cx) - minX).toFixed(3), height: +(Math.max(...cy) - minY).toFixed(3) };
        }),
        mountingHoles: holes,
      };
    },
  },
  {
    name: 'set_board_outline',
    description: 'Set the board shape (Edge.Cuts): a rectangle of width × height mm (top-left corner at x, y; defaults keep the current top-left), optionally with rounded corners (corner_radius), or any polygon via points ("x y, x y, …" in mm). Replaces the existing outline; cut-outs (add_cutout) stay. Then move parts inside (auto_place) before routing.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        width: { type: 'number', description: 'mm' },
        height: { type: 'number', description: 'mm' },
        x: { type: 'number', description: 'Left edge, mm' },
        y: { type: 'number', description: 'Top edge, mm' },
        corner_radius: { type: 'number', description: 'mm (rectangle only)' },
        points: { type: 'string', description: 'Custom polygon, e.g. "100 100, 172 100, 172 179, 100 179"' },
      },
    },
    run: (p, a) => {
      const layout = [...p.doc.nodes.values()].find((n) => n.type === 'layout');
      if (!layout) throw new ToolError('The project has no board yet.');
      const board = layout.children.map((c) => p.doc.nodes.get(c)!).find((n) => n?.type === 'container' && n.name === 'Board') ?? layout;
      const old = boardOutline(p.doc, p.engine).loops[0];
      let x0 = 100;
      let y0 = 100;
      if (old) (x0 = Math.min(...old.map((q) => q.x))), (y0 = Math.min(...old.map((q) => q.y)));
      let pts: Vec2[];
      if (typeof a.points === 'string' && a.points.trim()) {
        const parsed = parsePoints(a.points);
        if (!parsed) throw new ToolError('points: give at least three "x y" pairs in mm, e.g. "100 100, 172 100, 172 179, 100 179".');
        pts = parsed;
      } else {
        const w = num(a.width, 'width');
        const hgt = num(a.height, 'height');
        if (w < 5 || hgt < 5 || w > 1000 || hgt > 1000) throw new ToolError('width and height must be between 5 and 1000 mm');
        const x = optNum(a.x, 'x') ?? x0;
        const y = optNum(a.y, 'y') ?? y0;
        pts = roundedRect(x, y, w, hgt, optNum(a.corner_radius, 'corner_radius') ?? 0);
      }
      const node: DocNode = { uid: newUid('gr'), type: 'polygon', name: 'Board outline', props: {}, rules: [{ name: 'layer', value: 'Edge.Cuts' }, { name: 'points', value: pts }, { name: 'strokeWidth', value: 0.1 }], parent: board.uid, children: [] };
      const cutoutsKept = replaceOutline(p, 'Set board outline', board, [node]);
      const xs = pts.map((q) => q.x);
      const ys = pts.map((q) => q.y);
      const outside = [...p.doc.nodes.values()].filter((n) => n.type === 'element').filter((el) => {
        const q = vec(p.engine.get(el.uid, 'position')?.value);
        return q && (q.x < Math.min(...xs) || q.x > Math.max(...xs) || q.y < Math.min(...ys) || q.y > Math.max(...ys));
      }).length;
      return { outline: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys), width: +(Math.max(...xs) - Math.min(...xs)).toFixed(3), height: +(Math.max(...ys) - Math.min(...ys)).toFixed(3) }, points: pts.length, partsOutside: outside, ...(cutoutsKept ? { cutoutsKept, violations: cutoutProblems(p.doc, p.engine).map((c) => c.message) } : {}) };
    },
  },
  {
    name: 'add_cutout',
    description: 'Cut a hole or slot in the board (Edge.Cuts, inside the outline), e.g. for a display cable, an isolation slot or a part that sits through the board: a rectangle (x, y = top-left, width, height, optional corner_radius), a circle (x, y = centre, diameter) or points ("x y, x y, …"), in mm. Copper, pours and parts keep the board edge clearance from it. A milled inside corner is round: give corner_radius 0.5 or more unless the corner may be cut wider. It must lie inside the board and not touch the edge or another cut-out (listed in `violations`). For screws use add_mounting_hole. delete removes it by uid; get_board_outline lists them.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' },
        corner_radius: { type: 'number', description: 'mm (rectangle only)' },
        diameter: { type: 'number', description: 'mm: a circle with its centre at x, y' },
        points: { type: 'string' },
      },
    },
    run: (p, a) => {
      const uid = newUid('cut');
      const layer = { name: 'layer', value: 'Edge.Cuts' };
      const stroke = { name: 'strokeWidth', value: 0.1 };
      let type: 'circle' | 'polygon' = 'polygon';
      let shape: { name: string; value: number | Vec2 | Vec2[] }[];
      const d = optNum(a.diameter, 'diameter');
      if (d !== undefined) {
        if (d < 0.2) throw new ToolError('diameter must be at least 0.2 mm.');
        type = 'circle';
        shape = [{ name: 'center', value: { x: num(a.x, 'x'), y: num(a.y, 'y') } }, { name: 'radius', value: d / 2 }];
      } else {
        if (!(typeof a.points === 'string' && a.points.trim()) && (a.width === undefined || a.height === undefined)) throw new ToolError('Give the cut-out: x, y, width and height, or x, y (centre) and diameter, or points.');
        let pts = outlineArg(a, true)!;
        const r = optNum(a.corner_radius, 'corner_radius') ?? 0;
        if (r > 0 && !(typeof a.points === 'string' && a.points.trim())) pts = roundedRect(num(a.x, 'x'), num(a.y, 'y'), num(a.width, 'width'), num(a.height, 'height'), r);
        const size = (k: 'x' | 'y') => Math.max(...pts.map((q) => q[k])) - Math.min(...pts.map((q) => q[k]));
        if (size('x') < 0.2 || size('y') < 0.2) throw new ToolError('A cut-out must be at least 0.2 mm wide and high.');
        shape = [{ name: 'points', value: pts }];
      }
      const parent = layoutContainer(p, 'Board');
      const key = newUid('cut');
      apply(p, 'Add cut-out', [...parent.ops, { op: 'add', parent: parent.uid, index: parent.index, tree: { nodes: [{ uid, type, name: 'Cut-out', props: { cutout: true }, rules: [layer, ...shape, stroke], parent: parent.uid, children: [] }] } }], key);
      // Pours give way at once.
      if (poursFilled(p)) apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops, key);
      p.history.seal();
      const drc = runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.kind === 'cutout' || v.kind === 'outsideBoard' || (v.kind === 'partOutsideBoard' && /cut-out/.test(v.message)) || (v.kind === 'edgeClearance' && v.severity === 'error'));
      return { uid, violations: drc.map((v) => v.message) };
    },
  },
  {
    name: 'auto_place',
    description: 'Move parts onto the board automatically: a greedy start (connected parts near each other), then an improvement pass (simulated annealing: moves, swaps, 90° turns) that shortens the total ratsnest (half-perimeter per net), keeps courtyards apart and on the board, keeps the parts of a schematic block (group box, or sheet when there are several) together, puts each decoupling capacitor (a C on a supply and ground shared with one IC) next to that IC\'s supply pin and moves it with the IC, and puts connectors with the part property placeAtEdge against the board edge, facing out. Locked parts stay. By default only parts that are not on the board yet (e.g. new parts parked beside it); `refs` to choose, `all` to re-place everything not locked. improve=false keeps the greedy start only; `seed`, `iterations` (moves per run) and `restarts` (runs, default 3) tune the pass. Reports the ratsnest before and after, the decoupling pairs, the blocks and the edge connectors. A starting point to refine.',
    mutates: true,
    input: { type: 'object', properties: { refs: { type: 'array', items: { type: 'string' } }, all: { type: 'boolean' }, spacing: { type: 'number', description: 'mm between parts (default 0.5)' }, improve: { type: 'boolean' }, rows: { type: 'boolean', description: 'Resistors in rows by function (default true)' }, seed: { type: 'number' }, iterations: { type: 'number' }, restarts: { type: 'number' } } },
    run: (p, a, ctx) => {
      const say = ctx.onProgress;
      let last = -1;
      const { ops, report } = planAutoplace(p.doc, p.engine, p.copper, {
        ...(say ? { onProgress: (q: { run: number; runs: number; done: number }) => { const pct = Math.floor(q.done * 10) * 10; if (pct !== last) (last = pct), say(`Placing: run ${q.run}/${q.runs}, ${pct} %`); } } : {}),
        ...(Array.isArray(a.refs) ? { refs: a.refs.map(String) } : {}),
        ...(a.all ? { all: true } : {}),
        ...(a.spacing !== undefined ? { spacing: num(a.spacing, 'spacing') } : {}),
        ...(a.improve === false || a.improve === 'false' ? { improve: false } : {}),
        ...(a.seed !== undefined ? { seed: num(a.seed, 'seed') } : {}),
        ...(a.iterations !== undefined ? { iterations: num(a.iterations, 'iterations') } : {}),
        ...(a.restarts !== undefined ? { restarts: num(a.restarts, 'restarts') } : {}),
      });
      const placed = watchPlacement(p);
      const key = newUid('apl');
      apply(p, 'Auto-place parts', ops, key);
      // Resistors among them in rows by function, unless told where the search ends.
      const rows = ops.length && a.improve !== false && a.improve !== 'false' && a.rows !== false ? arrangeRows(p.doc, p.engine, p.copper, { refs: report.placed.map((x) => x.ref), gap: optNum(a.spacing, 'spacing') ?? 0.5 }) : null;
      if (rows?.ops.length) {
        apply(p, 'Auto-place parts', rows.ops, key);
        if (report.ratsnest) report.ratsnest.improved = Math.round(ratsnestHpwl(p.doc, p.engine, p.copper) * 100) / 100;
        for (const x of report.placed) if (rows.moved.includes(x.ref)) {
          const uid = one(p, x.ref, 'element').uid;
          x.at = p.engine.get(uid, 'position')!.value as Vec2;
          x.rotation = Number(p.engine.get(uid, 'rotation')?.value ?? 0) || 0;
        }
      }
      // Parts now lie where a text was: the text gives way, in the same undo step.
      const texts = ops.length ? planTidyTexts(p.doc, p.engine, p.copper) : null;
      if (texts?.ops.length) apply(p, 'Auto-place parts', texts.ops, key);
      return { ...report, ...(rows?.moved.length ? { resistorRows: rows.rows.filter((x) => x.refs.length > 1).map((x) => `${x.refs.join(' ')} (${x.role})`) } : {}), ...(texts?.moved.length ? { textsMoved: texts.moved.map((m) => m.text) } : {}), ...(texts?.noRoom.length ? { textsHidden: texts.noRoom } : {}), ...placed() };
    },
  },
  {
    name: 'autoroute',
    description: 'Route unrouted connections automatically (grid maze router, 45° traces, through vias, each net\'s width and clearance kept, rip-up and retry when connections block each other). What counts is what is open once the pours are filled round the new traces: that is routed again, and if something stays open the whole board is routed a second time with the pours of the outer layers emptied and filled last; the result with fewer open connections is kept (inner-layer pours are planes and stay). `nets` limits it to some nets, `layers` to some copper layers, `rounds` sets the rip-up rounds (1 = no rip-up). Layers have a preferred direction (rule routeDirection: top horizontal, next vertical; runs against it cost direction_cost times more, default 1.5), traces keep some air from other nets where there is room (proximity_cost), and routing goes in stages, as a person does it (order=staged, the default): critical (switch nodes, bootstrap and input capacitors, pairs, clocks, nets with rule autoPlacePriority), power, short and easy (one layer, nearly straight), those that need a bend or a via, long ones, ground last, which the pours complete. A later stage may move what an earlier one laid but not make it longer, and a pin with one way out left goes before the trace that would close it. until=power (or another stage) stops after that stage, to look at it or correct it by hand; run again to go on; what is laid by then stays where it is, so a run in parts can leave a few connections open that one run would close. order=short or order=difficulty routes all together. `stages` tells how many each stage laid; stagesDropped: all together left fewer open and was kept. A connection that runs into routes of other nets first tries to shove them aside (walked round it, clearance and connections kept) before they are ripped up (shove=false turns it off). Differential pairs (nets with a diffGap, from classify_nets) are routed together first: one path split into two traces at the pair width and gap, 45° turns, vias side by side, mirrored 45° breakouts (pairs=false routes them one by one); afterwards a pair over its skew limit (diffSkewMax) is tuned with a serpentine on its shorter half (tune=false leaves it), and pairs whose halves run apart longer than diffUncoupledMax are listed as uncoupledOver. Dense fine-pitch parts (QFN, QFP, TSSOP) are fanned out first: each pin leaves its pad row with a straight stub and routing starts at the stub\'s end (fanout=false turns it off). With plane_gap_cost (or rule planeGapCost on a net, e.g. high-speed) traces prefer to run over a pour on the neighbouring layer, not over gaps in it or over traces that cut it. Connections it cannot finish are listed with the reason; it never forces a route and never moves copper that was on the board before. Before applying, the result is checked with DRC (pours refilled for the check): a connection whose new copper causes an error is left out and listed with reason "DRC: …" (check=false skips this). Run refill_pours afterwards. Then run_drc: "unrouted" lists what is still open.',
    mutates: true,
    input: { type: 'object', properties: { nets: { type: 'array', items: { type: 'string' } }, layers: { type: 'array', items: { type: 'string' }, description: 'Copper layers to route on (default: all)' }, grid: { type: 'number', description: 'Grid pitch mm (default from board size)' }, via_cost: { type: 'number', description: 'Via cost in grid steps for every net (default: rule viaCost, else 4 mm of trace)' }, rounds: { type: 'number', description: 'Rip-up and retry rounds (default 30; 1 = route once)' }, directions: { type: 'object', description: 'Preferred direction per copper layer, e.g. {"F.Cu":"horizontal","B.Cu":"vertical"} (default: rule routeDirection)' }, direction_cost: { type: 'number', description: 'Cost factor of a step against a layer direction (default 1.5; 1 = off)' }, proximity_cost: { type: 'number', description: 'Cost per step next to other nets (default 0.3; 0 = off)' }, order: { type: 'string', enum: ['staged', 'short', 'difficulty'], description: 'Default staged' }, until: { type: 'string', enum: [...ROUTE_STAGES], description: 'With staged: stop after this stage' }, fanout: { type: 'boolean', description: 'Fan out fine-pitch parts first with straight stubs (default true)' }, plane_gap_cost: { type: 'number', description: 'Cost per step over a gap in the pour on a neighbouring layer (default: rule planeGapCost, else 0 = off)' }, check: { type: 'boolean', description: 'Check the result with DRC (pours refilled) and leave out connections that cause errors (default true)' }, shove: { type: 'boolean', description: 'Push routes in the way aside before ripping them up (default true)' }, pairs: { type: 'boolean', description: 'Route differential pairs together (default true)' }, tune: { type: 'boolean', description: 'Tune pairs over their skew limit afterwards (default true)' }, time_limit: { type: 'number', description: 'Stop after this many seconds (default 60 in stages, else 30); connections not tried are listed as "time limit"' } } },
    run: async (p, a, ctx) => {
      const t0 = Date.now();
      const say = ctx.onProgress;
      const opts: AutorouteOptions = { ...(say ? { onProgress: (q: RouteProgress) => say(`Routing${q.stage ? ` (${stageName(q.stage)})` : ''}: ${q.routed}/${q.total} connections, round ${q.round + 1} · ${Math.round((Date.now() - t0) / 1000)} s`) } : {}), ...(Array.isArray(a.nets) ? { nets: a.nets.map(String) } : {}), ...(Array.isArray(a.layers) ? { layers: a.layers.map(String) } : {}), ...(a.grid !== undefined ? { grid: num(a.grid, 'grid') } : {}), ...(a.via_cost !== undefined ? { viaCost: num(a.via_cost, 'via_cost') } : {}), ...(a.rounds !== undefined ? { rounds: Math.max(1, Math.round(num(a.rounds, 'rounds'))) } : {}), ...(a.time_limit !== undefined ? { timeLimitMs: Math.max(1, num(a.time_limit, 'time_limit')) * 1000 } : {}),
        ...(a.directions && typeof a.directions === 'object' ? { directions: Object.fromEntries(Object.entries(a.directions as Record<string, unknown>).map(([k, v]) => [k, v === 'horizontal' || v === 'vertical' ? v : 'any'] as const)) } : {}),
        ...(a.direction_cost !== undefined ? { directionCost: Math.max(1, num(a.direction_cost, 'direction_cost')) } : {}),
        ...(a.proximity_cost !== undefined ? { proximityCost: Math.max(0, num(a.proximity_cost, 'proximity_cost')) } : {}),
        ...(a.order === 'short' || a.order === 'difficulty' || a.order === 'staged' ? { order: a.order } : {}),
        ...(ROUTE_STAGES.some((s) => s === a.until) ? { until: a.until as RouteStage } : {}),
        ...(a.fanout === false || a.fanout === 'false' ? { fanout: false } : {}),
        ...(a.plane_gap_cost !== undefined ? { planeGapCost: Math.max(0, num(a.plane_gap_cost, 'plane_gap_cost')) } : {}),
        ...(a.shove === false || a.shove === 'false' ? { shove: false } : {}),
        ...(a.pairs === false || a.pairs === 'false' ? { pairs: false } : {}),
      };
      // P8g: the plan is checked with DRC (pours refilled) before it is applied; connections whose copper
      // causes an error are left out and reported as not routed.
      // What the refilled pours leave open is routed again.
      const onCheck = () => say?.('Checking the result with DRC…');
      let checked: CheckedRoute;
      if (a.check === false || a.check === 'false') checked = { ...planAutoroute(p.doc, p.engine, p.copper, opts), removed: 0, checkMs: 0 };
      else if (!ctx.route) checked = planCheckedRoute(p.doc, p.engine, p.copper, opts, { onCheck });
      else {
        const before = stringifyDoc(p.doc);
        checked = await ctx.route(before, p.copper, opts, onCheck);
        // Others can edit a live board meanwhile: the plan is held against the board as it is now.
        if (stringifyDoc(p.doc) !== before) {
          try {
            const again = checkAutoroute(p.doc, p.engine, p.copper, checked);
            checked = { ...again, removed: checked.removed + again.removed, checkMs: checked.checkMs + again.checkMs };
          } catch {
            throw new ToolError('The board changed while it was routed and the routes no longer fit on it, so nothing was applied. Run autoroute again.');
          }
        }
      }
      const { ops, report } = checked;
      apply(p, 'Autoroute', ops);
      // P10: pairs over their skew limit are tuned afterwards (tune=false leaves them).
      const tuned = a.tune === false || a.tune === 'false' ? [] : tunePairs(p).filter((x) => x.tuned);
      // Pairs whose halves run apart for longer than diffUncoupledMax (mostly the breakouts at the pads).
      const uncoupledOver = withCoupling(p.doc, p.engine, diffPairs(netLengths(p.doc, p.engine, stackupOf(p.doc, p.copper))))
        .filter((d) => d.uncoupled !== undefined && d.uncoupledMax !== undefined && d.uncoupled > d.uncoupledMax + 1e-3)
        .map((d) => ({ pair: d.name, uncoupled: d.uncoupled!, max: d.uncoupledMax!, hint: 'Halves run apart longer than diffUncoupledMax: move the pads closer to the pair, or route the breakout by hand.' }));
      return { ...autorouteSummary(report), checked: checked.checkMs > 0, removedByDrc: checked.removed, checkMs: checked.checkMs, ...(tuned.length ? { tuned } : {}), ...(uncoupledOver.length ? { uncoupledOver } : {}) };
    },
  },
  {
    name: 'get_stackup',
    description: 'The board stackup (copper, dielectric and mask layers with thickness, material, Er), and for each copper layer whether traces are microstrip or stripline.',
    mutates: false,
    input: { type: 'object', properties: {} },
    run: (p) => {
      const st = stackupOf(p.doc, p.copper);
      return { ...st, custom: !!p.doc.meta.stackup, maskColor: maskColorOf(p.doc) ?? null, traces: p.copper.map((l) => ({ layer: l, ...lineGeometry(st, l) })) };
    },
  },
  {
    name: 'set_stackup',
    description: 'Set the number of copper layers and the stackup. `copper_layers` (2, 4, 6 or 8) changes the board: new inner layers go above B.Cu, plated holes and keep-outs on every layer follow, and a layer that holds copper cannot be taken away (the answer says what is on it). `thickness` (mm) and `flex` (polyimide) choose a preset for those layers. Or give the full `layers` list, top to bottom [{name, kind: copper|dielectric|mask, thickness (mm), material, er, flex}]: the board gets exactly its copper layers (F.Cu, In1.Cu …, B.Cu). More layers cost more to make: stay within the project\'s limit unless the user agrees. On four layers and more, give GND an inner plane with rule pourLayers.',
    mutates: true,
    input: { type: 'object', properties: { copper_layers: { type: 'number', description: '2, 4, 6 or 8' }, mask_color: { type: 'string', enum: [...MASK_COLORS], description: 'Colour of the solder mask, for the 3D view and as a note for the order; Gerber files do not hold it. Alone it leaves the stackup as it is.' }, thickness: { type: 'number' }, flex: { type: 'boolean' }, layers: { type: 'array', items: { type: 'object' } } } },
    run: (p, a) => {
      if (a.mask_color !== undefined) {
        const color = MASK_COLORS.find((c) => c === a.mask_color);
        if (!color) throw new ToolError(`mask_color must be one of ${MASK_COLORS.join(', ')}.`);
        apply(p, 'Solder mask colour', [{ op: 'setMeta', key: 'maskColor', value: color }]);
        if (['copper_layers', 'thickness', 'flex', 'layers'].every((k) => a[k] === undefined)) return { ...stackupOf(p.doc, p.copper), copperLayers: p.copper, maskColor: color };
      }
      let st: Stackup | undefined;
      let next = p.copper;
      if (Array.isArray(a.layers) && a.layers.length) {
        const layers = (a.layers as Record<string, unknown>[]).map((l) => ({ name: String(l.name), kind: (['copper', 'dielectric', 'mask'].includes(String(l.kind)) ? l.kind : 'dielectric') as 'copper', thickness: num(l.thickness, 'thickness'), ...(l.material ? { material: String(l.material) } : {}), ...(l.er !== undefined ? { er: num(l.er, 'er') } : {}), ...(l.flex ? { flex: true } : {}) }));
        st = { layers, thickness: +layers.reduce((s, l) => s + l.thickness, 0).toFixed(3) };
        next = copperStackOf(st);
        const problem = copperOrderProblem(next);
        if (problem) throw new ToolError(problem);
      } else {
        const n = optNum(a.copper_layers, 'copper_layers');
        if (n !== undefined && !COPPER_COUNTS.includes(n)) throw new ToolError('copper_layers must be 2, 4, 6 or 8.');
        const t = optNum(a.thickness, 'thickness');
        if (n !== undefined && n !== p.copper.length) next = copperNames(n);
        const now = stackupOf(p.doc, p.copper);
        // Only the number of layers given: the stackup follows it and keeps its thickness.
        if (n === undefined || t !== undefined || a.flex !== undefined) st = defaultStackup(next, t ?? (n === undefined ? 1.6 : now.thickness), { flex: a.flex === undefined && n !== undefined ? now.layers.some((l) => l.flex) : !!a.flex });
      }
      const r = copperLayersOps(p.doc, p.engine, p.layers, next, st);
      if (r.held.length) throw new ToolError(`These layers still hold something, so nothing was changed. ${r.held.join('; ')}. Move or remove it first.`);
      const key = newUid('layers');
      apply(p, r.added.length || r.removed.length ? `${next.length} copper layers` : 'Set stackup', r.ops, key);
      if (r.refill) apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops, key);
      p.history.seal();
      return { ...stackupOf(p.doc, p.copper), copperLayers: p.copper, ...(r.added.length ? { added: r.added } : {}), ...(r.removed.length ? { removed: r.removed } : {}) };
    },
  },
  {
    name: 'impedance',
    description: 'Controlled impedance from the stackup: give `width` (and `gap` for a differential pair) to get the impedance, or `target` ohms (and `gap`) to get the width. Closed-form estimates (±5–10 %); confirm with the fabricator for production.',
    mutates: false,
    input: { type: 'object', properties: { layer: { type: 'string', description: 'Copper layer, default F.Cu' }, width: { type: 'number' }, gap: { type: 'number' }, target: { type: 'number' } } },
    run: (p, a) => {
      const layer = typeof a.layer === 'string' && a.layer ? a.layer : p.copper[0]!;
      const g = lineGeometry(stackupOf(p.doc, p.copper), layer);
      if (!g) throw new ToolError(`No copper layer ${layer} in the stackup`);
      const gap = optNum(a.gap, 'gap');
      const target = optNum(a.target, 'target');
      if (target !== undefined) {
        const w = widthForImpedance(g, target, gap);
        return { layer, geometry: g, target, ...(gap !== undefined ? { gap } : {}), width: w, ...(w === null ? { note: 'Target is out of reach on this layer with this stackup' } : {}) };
      }
      const w = optNum(a.width, 'width') ?? 0.25;
      return { layer, geometry: g, width: w, z0: +impedance(g, w).toFixed(1), ...(gap !== undefined ? { gap, zdiff: +diffImpedance(g, w, gap).toFixed(1) } : {}) };
    },
  },
  {
    name: 'net_lengths',
    description: 'Routed length and delay (ps, from each layer\'s propagation delay in the stackup) per net, differential pairs (partner set with set_pin_signal pair, or found by name: X_P/X_N, X+/X-, DP/DM) with their skew in length and time and, for pairs with a gap (diffGap), the length run side by side (coupled) and the longer half\'s length apart from its partner (uncoupled, against the rule diffUncoupledMax as uncoupledMax), and length-match groups (net property lengthGroup) with their spread in length and time.',
    mutates: false,
    input: { type: 'object', properties: { filter: { type: 'string' } } },
    run: (p, a) => {
      const all = netLengths(p.doc, p.engine, stackupOf(p.doc, p.copper));
      const f = typeof a.filter === 'string' ? a.filter.toLowerCase() : '';
      const cls = new Map(netSignals(p.doc).map((s) => [s.net, s.signal]));
      return { nets: all.filter((l) => !f || l.net.toLowerCase().includes(f)).filter((l) => l.segments).map((l) => ({ ...l, signal: cls.get(l.net) ?? 'general' })), pairs: withCoupling(p.doc, p.engine, diffPairs(all)), groups: lengthGroups(all) };
    },
  },
  {
    name: 'classify_nets',
    description: `Signal class of every net (P16): ${SIGNAL_CLASSES.join(', ')}. A net takes the strictest class of its pins: a pin's \`signal\` property (set_pin_signal) or else a guess from pin, net and part names (CLK, XTAL, FB, SW/LX, RF/ANT, USB/ETH, X_P/X_N pairs, crystals, a converter's inductor). A class set by hand on the net wins. Lists each net with its class, source (net / pin / guess / default) and reason, for review. apply=true writes the classes onto the nets (property signal), so the default rulesets net[signal=…] set width, clearance, via cost, corner style and plane-gap cost for the autorouter; classes set by hand are kept. Where a current or voltage is given (set_pin_signal), it also writes the net's traceWidth from the current (IPC-2221, outer copper, 10 °C rise) and keepOut from the voltage (IPC-2221 spacing, uncoated outer layer); a traceWidth / keepOut set by hand on the net is kept and listed under "kept".`,
    mutates: true,
    input: { type: 'object', properties: { apply: { type: 'boolean', description: 'Write the classes onto the nets (default false: only list them)' }, filter: { type: 'string' } } },
    run: (p, a) => {
      const all = netSignals(p.doc);
      const f = typeof a.filter === 'string' ? a.filter.toLowerCase() : '';
      const list = all.filter((s) => !f || s.net.toLowerCase().includes(f));
      let rules: unknown[] = [];
      if (a.apply === true) {
        const st = stackupOf(p.doc, p.copper);
        const top = st.layers.find((l) => l.kind === 'copper');
        const plan = planSignalClasses(p.doc, { stackup: st, engine: p.engine, ...(top ? { copperMm: top.thickness, layer: top.name } : {}), ...(f ? { nets: list.map((x) => x.net) } : {}) });
        if (plan.ops.length) apply(p, 'Classify nets', plan.ops);
        rules = plan.rules;
      }
      const counts: Record<string, number> = {};
      for (const s of list) counts[s.signal] = (counts[s.signal] ?? 0) + 1;
      return { applied: a.apply === true, counts, nets: list, ...(rules.length ? { rules } : {}) };
    },
  },
  {
    name: 'set_pin_signal',
    description: `Set what a pin needs from the layout (P16): signal = ${SIGNAL_CLASSES.join(' | ')}, or "" to remove it; current (A) and voltage (V) the pin carries, impedance (Ω, single-ended target: classify_nets sets the width from the stackup's outer layer), frequency (MHz; from 50 MHz the net is at least high-speed) and interface (${Object.keys(SIGNAL_INTERFACES).join(', ')}: makes it a diff-pair with the preset's differential impedance, for P10). For a net (net=true) also pair (the other half of a differential pair, when the names do not show it) and length_group (length-match group) (0 or "" removes; from 1 A / 50 V the net is at least high-current / high-voltage, and classify_nets sizes width and clearance from them). target = a part ("U1", every pin), a pin ("U1.12"), or a net with net=true (the net's class, set by hand, overrides its pins). Sets the board pad and the schematic pin. Then run classify_nets with apply=true.`,
    mutates: true,
    input: { type: 'object', properties: { target: { type: 'string' }, signal: { type: 'string', enum: [...SIGNAL_CLASSES, ''] }, current: { type: 'number', description: 'Amps' }, voltage: { type: 'number', description: 'Volts' }, impedance: { type: 'number', description: 'Ohms, single-ended' }, frequency: { type: 'number', description: 'MHz' }, interface: { type: 'string', enum: [...Object.keys(SIGNAL_INTERFACES), ''] }, pair: { type: 'string', description: 'Net: the partner net of a differential pair' }, length_group: { type: 'string', description: 'Net: length-match group' }, net: { type: 'boolean', description: 'target is a net name' } }, required: ['target'] },
    run: (p, a) => {
      const target = str(a.target, 'target');
      const hasSig = a.signal !== undefined;
      const sig = String(a.signal ?? '');
      if (sig && !isSignalClass(sig)) throw new ToolError(`Unknown signal class "${sig}"; use one of ${SIGNAL_CLASSES.join(', ')}`);
      const current = optNum(a.current, 'current');
      const voltage = optNum(a.voltage, 'voltage');
      const imp = optNum(a.impedance, 'impedance');
      const freq = optNum(a.frequency, 'frequency');
      const iface = a.interface === undefined ? undefined : String(a.interface);
      if (iface && !isSignalInterface(iface)) throw new ToolError(`Unknown interface "${iface}"; use one of ${Object.keys(SIGNAL_INTERFACES).join(', ')}`);
      const pair = a.pair === undefined ? undefined : String(a.pair);
      const group = a.length_group === undefined ? undefined : String(a.length_group);
      if ((pair !== undefined || group !== undefined) && a.net !== true) throw new ToolError('`pair` and `length_group` belong to a net: give net=true.');
      if (!hasSig && [current, voltage, imp, freq, iface, pair, group].every((v) => v === undefined)) throw new ToolError('Give `signal` or a parameter (current, voltage, impedance, frequency, interface, pair, length_group).');
      const ops: Op[] = [];
      const hit: string[] = [];
      const params = (uid: string) => {
        if (current !== undefined) ops.push({ op: 'setProp', uid, key: 'signalCurrent', value: current > 0 ? current : null });
        if (voltage !== undefined) ops.push({ op: 'setProp', uid, key: 'signalVoltage', value: voltage > 0 ? voltage : null });
        if (imp !== undefined) ops.push({ op: 'setProp', uid, key: 'signalImpedance', value: imp > 0 ? imp : null });
        if (freq !== undefined) ops.push({ op: 'setProp', uid, key: 'signalFrequency', value: freq > 0 ? freq : null });
        if (iface !== undefined) ops.push({ op: 'setProp', uid, key: 'signalInterface', value: iface || null });
      };
      if (a.net === true) {
        const n = [...p.doc.nodes.values()].find((x) => x.type === 'net' && x.name === target);
        if (!n) throw new ToolError(`No net ${target}`);
        if (hasSig) ops.push({ op: 'setProp', uid: n.uid, key: 'signal', value: sig || null }, { op: 'setProp', uid: n.uid, key: 'signalSource', value: sig ? 'net' : null });
        params(n.uid);
        if (pair !== undefined) {
          const other = pair ? [...p.doc.nodes.values()].find((x) => x.type === 'net' && x.name === pair) : undefined;
          if (pair && !other) throw new ToolError(`No net ${pair}`);
          ops.push({ op: 'setProp', uid: n.uid, key: 'pairWith', value: pair || null });
          if (other) ops.push({ op: 'setProp', uid: other.uid, key: 'pairWith', value: n.name });
          else for (const x of p.doc.nodes.values()) if (x.type === 'net' && x.props.pairWith === n.name) ops.push({ op: 'setProp', uid: x.uid, key: 'pairWith', value: null });
        }
        if (group !== undefined) ops.push({ op: 'setProp', uid: n.uid, key: 'lengthGroup', value: group || null });
        hit.push(n.name);
      } else {
        const dot = target.lastIndexOf('.');
        const [ref, pin] = dot > 0 ? [target.slice(0, dot), target.slice(dot + 1)] : [target, undefined];
        for (const n of p.doc.nodes.values()) {
          if (n.type !== 'pad' && n.type !== 'pin') continue;
          const parent = n.parent ? p.doc.nodes.get(n.parent) : undefined;
          if (!parent || parent.name !== ref || (parent.type !== 'element' && parent.type !== 'symbol')) continue;
          const num = String(n.props.number ?? n.name);
          if (pin !== undefined && num !== pin) continue;
          if (hasSig) ops.push({ op: 'setProp', uid: n.uid, key: 'signal', value: sig || null });
          params(n.uid);
          hit.push(`${ref}.${num}${n.type === 'pin' ? ' (schematic)' : ''}`);
        }
        if (!hit.length) throw new ToolError(`No pin or pad matches "${target}"`);
      }
      apply(p, `Set signal ${target}`, ops);
      return { updated: hit, ...(hasSig ? { signal: sig || null } : {}), ...(current !== undefined ? { current } : {}), ...(voltage !== undefined ? { voltage } : {}), ...(imp !== undefined ? { impedance: imp } : {}), ...(freq !== undefined ? { frequency: freq } : {}), ...(iface !== undefined ? { interface: iface || null } : {}), ...(pair !== undefined ? { pair: pair || null } : {}), ...(group !== undefined ? { length_group: group || null } : {}), next: 'Run classify_nets with apply=true to update the nets.' };
    },
  },
  {
    name: 'tune_length',
    description: 'Lengthen a net with a serpentine: to `target` mm, or to match the net `match` (in time when the stackup gives delays, e.g. the other half of a differential pair; its bumps then go away from that net). Bumps are rectangles with 45° chamfered corners on the longest straight trace that can take them, next to the bend, at most `amplitude` high (rule tuneAmplitude, default 1.5 mm) with legs tuneSpacing apart (default 3 × width). A candidate that would cause DRC errors is undone and the next tried.',
    mutates: true,
    input: { type: 'object', properties: { net: { type: 'string' }, target: { type: 'number' }, match: { type: 'string' }, amplitude: { type: 'number', description: 'Max bump height mm (default rule tuneAmplitude, else 1.5)' } }, required: ['net'] },
    run: (p, a) => {
      const net = str(a.net, 'net');
      const st = stackupOf(p.doc, p.copper);
      const lens = netLengths(p.doc, p.engine, st);
      const cur = lens.find((l) => l.net === net);
      if (!cur) throw new ToolError(`No net ${net}`);
      const m = typeof a.match === 'string' ? lens.find((l) => l.net === a.match) : undefined;
      if (typeof a.match === 'string' && !m) throw new ToolError(`No net ${a.match}`);
      const t = optNum(a.target, 'target');
      if (t === undefined && !m) throw new ToolError('Give `target` (mm) or `match` (a net name).');
      const k = psPerMm(cur);
      const extra = t !== undefined ? t - cur.length : m!.delay !== undefined && cur.delay !== undefined && k ? (m!.delay - cur.delay) / k : m!.length - cur.length;
      const r = tuneNet(p, net, extra, { ...(m ? { partner: m.net } : {}), ...(a.amplitude !== undefined ? { amplitude: num(a.amplitude, 'amplitude') } : {}) });
      if ('error' in r) throw new ToolError(r.error);
      const after = netLengths(p.doc, p.engine, st).find((l) => l.net === net)!;
      return { net, before: cur.length, after: after.length, added: r.added, ...(t !== undefined ? { target: t } : { match: m!.net, matchLength: m!.length }), ...(after.delay !== undefined ? { delay: after.delay } : {}), ...(m?.delay !== undefined ? { matchDelay: m.delay } : {}) };
    },
  },
  {
    name: 'tune_pairs',
    description: 'Tune differential pairs whose intra-pair skew is over their limit (rule diffSkewMaxPs, else diffSkewMax; an interface preset sets it, USB 2.0 1.27 mm), compared in time with each layer\'s propagation delay: the shorter half gets a serpentine with 45° corners on the side away from its partner. all=true tunes every pair with a skew over 0.02 mm. Returns each pair with its skew before and after, or why it was left.',
    mutates: true,
    input: { type: 'object', properties: { all: { type: 'boolean' }, nets: { type: 'array', items: { type: 'string' } } } },
    run: (p, a) => ({ pairs: tunePairs(p, { all: a.all === true || a.all === 'true', ...(Array.isArray(a.nets) ? { nets: a.nets.map(String) } : {}) }) }),
  },
  {
    name: 'tune_groups',
    description: 'Tune length-match groups (net property lengthGroup, set with set_pin_signal length_group): every net that lags the group\'s slowest net by more than the tolerance (rule lengthMatchPs, else lengthMatch, compared in time with each layer\'s propagation delay) gets a serpentine with 45° corners up to it; halves of a differential pair keep their bumps away from their partner. all=true tunes groups with no rule to within 0.05 mm. Returns each group with its spread before and after and every net\'s result.',
    mutates: true,
    input: { type: 'object', properties: { all: { type: 'boolean' }, groups: { type: 'array', items: { type: 'string' } } } },
    run: (p, a) => ({ groups: tuneGroups(p, { all: a.all === true || a.all === 'true', ...(Array.isArray(a.groups) ? { groups: a.groups.map(String) } : {}) }) }),
  },
  {
    name: 'delete',
    description: 'Delete objects: traces, vias, wires, labels, power symbols, parts (schematic symbols or board components), graphics, pours. `target` is a part ("R3"), a pin/pad is not deletable, a uid, a list of uids/refs separated by commas, or a selector ("net#GND > via", "trace[layer=B.Cu]"). purge_disabled=true removes every object whose `enabled` rule is false (leftovers from earlier edits). Structural objects (board, sheets, nets that still hold copper) are never deleted.',
    mutates: true,
    input: { type: 'object', properties: { target: TARGET, purge_disabled: { type: 'boolean' } } },
    run: (p, a) => {
      const DELETABLE = new Set(['trace', 'via', 'wire', 'label', 'junction', 'noconnect', 'symbol', 'element', 'text', 'line', 'circle', 'arc', 'polygon', 'rectangle', 'dimension', 'image', 'fill', 'zone', 'group']);
      let hits: DocNode[] = [];
      if (typeof a.target === 'string' && a.target.trim()) hits.push(...resolveTargets(p, a.target));
      if (a.purge_disabled) for (const n of p.doc.nodes.values()) if (p.engine.get(n.uid, 'enabled')?.value === false) hits.push(n);
      if (!hits.length) throw new ToolError(typeof a.target === 'string' ? `Nothing matches "${a.target}"` : 'Give `target` and/or purge_disabled=true.');
      const refused = hits.filter((n) => !DELETABLE.has(n.type) || (n.type === 'label' && n.parent && p.doc.nodes.get(n.parent)?.type === 'symbol'));
      hits = hits.filter((n) => !refused.includes(n));
      // Remove each subtree once: skip anything inside another selected object.
      const chosen = new Set(hits.map((n) => n.uid));
      const insideChosen = (n: DocNode) => {
        for (let q = n.parent ? p.doc.nodes.get(n.parent) : undefined; q; q = q.parent ? p.doc.nodes.get(q.parent) : undefined) if (chosen.has(q.uid)) return true;
        return false;
      };
      const top = [...new Map(hits.map((n) => [n.uid, n])).values()].filter((n) => !insideChosen(n));
      const byType: Record<string, number> = {};
      for (const n of top) byType[n.type] = (byType[n.type] ?? 0) + 1;
      const edge = top.some((n) => p.engine.get(n.uid, 'layer')?.value === 'Edge.Cuts');
      const key = newUid('del');
      apply(p, `Delete ${top.length} object(s)`, [...releaseAnchorsOps(p.doc, p.engine, top.map((n) => n.uid)), ...emptiedGroupsOps(p.doc, top.map((n) => n.uid)), ...top.map((n) => ({ op: 'remove', uid: n.uid }) as Op)], key);
      // Without the cut-out (or outline) the pours have another shape (K6).
      if (edge && poursFilled(p)) apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops, key);
      p.history.seal();
      return { deleted: top.length, byType, ...(refused.length ? { notDeleted: [...new Set(refused.map((n) => n.type))].map((t) => `${t} (structural or part of a symbol)`) } : {}) };
    },
  },
  {
    name: 'unroute',
    description: 'Take routed copper (traces and vias) off the board, as EAGLE RIPUP / KiCad Unroute Selected. Give one of: targets (traces, vias or parts by uid, reference or selector; a part stands for the copper attached to its pads, followed up to other parts\' pads), nets (every trace and via of those nets), area {x, y, width, height} (what touches it), or all: true (with except: nets to keep, keep_poured: true keeps the nets that have a pour, e.g. ground). Locked copper stays. Pours are refilled afterwards.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        targets: { type: 'array', items: { type: 'string' } },
        nets: { type: 'array', items: { type: 'string' } },
        area: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } } },
        all: { type: 'boolean' },
        except: { type: 'array', items: { type: 'string' } },
        keep_poured: { type: 'boolean' },
      },
    },
    run: (p, a) => {
      let scope: UnrouteScope;
      if (Array.isArray(a.targets)) scope = { kind: 'items', uids: a.targets.map(String).flatMap((t) => resolveTargets(p, t).map((n) => n.uid)) };
      else if (Array.isArray(a.nets)) {
        const known = new Set([...p.doc.nodes.values()].filter((n) => n.type === 'net').map((n) => n.name));
        const bad = a.nets.map(String).filter((n) => !known.has(n));
        if (bad.length) throw new ToolError(`No such net: ${bad.join(', ')}`);
        scope = { kind: 'nets', nets: a.nets.map(String) };
      } else if (a.area && typeof a.area === 'object') {
        const r = a.area as Record<string, unknown>;
        const x = num(r.x, 'area.x'), y = num(r.y, 'area.y'), w = num(r.width, 'area.width'), h = num(r.height, 'area.height');
        scope = { kind: 'area', rect: { minX: Math.min(x, x + w), minY: Math.min(y, y + h), maxX: Math.max(x, x + w), maxY: Math.max(y, y + h) } };
      } else if (a.all === true) scope = { kind: 'all', ...(Array.isArray(a.except) ? { except: a.except.map(String) } : {}), keepPoured: a.keep_poured === true };
      else throw new ToolError('Give targets, nets, area or all: true.');
      const r = unrouteOps(p.doc, p.engine, p.copper, scope);
      apply(p, 'Unroute', r.ops);
      if (r.ops.length && [...p.doc.nodes.values()].some((n) => n.type === 'fill')) apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops);
      return { traces: r.traces, vias: r.vias, nets: r.nets, lockedKept: r.locked, unroutedConnections: computeRatsnest(p.doc, p.engine, p.copper).lines.length };
    },
  },
  {
    name: 'set_net_color',
    description: 'Copper coloured by net (P17, as KiCad net colours / Easy-PC net colours): give a net (net) or a signal class (class: power, ground, rf …) a colour "#rrggbb", or null to clear it; mode "net" (copper of coloured nets in their colour), "ratsnest" (only the unrouted connections) or "layer" (layer colours); auto: true gives every net without a colour one from a palette. Several can be given at once.',
    mutates: true,
    input: { type: 'object', properties: { net: { type: 'string' }, class: { type: 'string' }, color: { type: 'string', description: '#rrggbb, or "none" to clear' }, mode: { type: 'string', enum: ['net', 'ratsnest', 'layer'] }, auto: { type: 'boolean' } } },
    run: (p, a) => {
      const ops: Op[] = [];
      const color = typeof a.color === 'string' ? (a.color === 'none' ? null : a.color) : undefined;
      try {
        if (typeof a.net === 'string') ops.push(...setNetColorOps(p.doc, a.net, color ?? null));
        if (typeof a.class === 'string') {
          if (!isSignalClass(a.class)) throw new Error(`class must be one of ${SIGNAL_CLASSES.join(', ')}`);
          ops.push(setClassColorOp(p.doc, a.class, color ?? null));
        }
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      if (a.mode !== undefined) {
        if (!['net', 'ratsnest', 'layer'].includes(String(a.mode))) throw new ToolError('mode: net, ratsnest or layer');
        ops.push(setNetColorModeOp(a.mode as NetColorMode));
      }
      apply(p, 'Net colours', ops);
      if (a.auto === true) apply(p, 'Colour every net', autoNetColorOps(p.doc));
      return { mode: netColorMode(p.doc), colours: Object.fromEntries(netColorMap(p.doc)) };
    },
  },
  {
    name: 'measure',
    description: 'Measure on the board (P7): the distance and Δx / Δy between two points (from / to as {x, y} in mm), or the clearance between two objects (a, b: pads like "R1.2", parts, trace or via uids): the edge-to-edge gap, where it is and the clearance they need.',
    mutates: false,
    input: { type: 'object', properties: { from: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } }, to: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } }, a: { type: 'string' }, b: { type: 'string' } } },
    run: (p, a) => {
      if (typeof a.a === 'string' && typeof a.b === 'string') {
        // A board object: a pad first ("R1.2" is also a schematic pin), then a part, a trace or a via.
        const board = (t: string) => {
          const hits = resolveTargets(p, t);
          const n = hits.find((x) => x.type === 'pad') ?? hits.find((x) => ['element', 'trace', 'via', 'fill'].includes(x.type));
          if (!n) throw new ToolError(`No pad, part, trace, via or pour matches "${t}"`);
          return n.uid;
        };
        const ua = board(a.a);
        const ub = board(a.b);
        const c = clearanceBetween(p.doc, p.engine, p.copper, ua, ub);
        if (!c) throw new ToolError(`${a.a} and ${a.b} share no copper layer`);
        return { clearance: c.gap, required: c.required, ok: c.gap + 1e-6 >= c.required, layer: c.layer, between: [c.a, c.b].map((q) => ({ x: +q.x.toFixed(4), y: +q.y.toFixed(4) })) };
      }
      const f = a.from as { x?: unknown; y?: unknown } | undefined;
      const t = a.to as { x?: unknown; y?: unknown } | undefined;
      if (!f || !t) throw new ToolError('Give from and to points, or a and b objects.');
      const P = { x: num(f.x, 'from.x'), y: num(f.y, 'from.y') };
      const Q = { x: num(t.x, 'to.x'), y: num(t.y, 'to.y') };
      return { distance: +Math.hypot(Q.x - P.x, Q.y - P.y).toFixed(4), dx: +(Q.x - P.x).toFixed(4), dy: +(Q.y - P.y).toFixed(4) };
    },
  },
  {
    name: 'flip_part',
    description: 'Flip board parts to the other side (P5): pads, silkscreen, courtyard and fabrication graphics mirror to the bottom (or back to the top), the rotation turns the other way, and the 3D view, Gerbers and pick-and-place follow. Traces on their pads follow (an SMD pad on the other copper layer needs routing again).',
    mutates: true,
    input: { type: 'object', properties: { refs: { type: 'array', items: { type: 'string' } } }, required: ['refs'] },
    run: (p, a) => {
      const refs = (Array.isArray(a.refs) ? a.refs : []).map(String);
      const placed = watchPlacement(p);
      const out: Record<string, string> = {};
      for (const r of refs) {
        const el = one(p, r, 'element');
        if (el.props.locked) throw new ToolError(`${el.name} is locked`);
        const at = vec(p.engine.get(el.uid, 'position')?.value) ?? { x: 0, y: 0 };
        const plan = rubberbandPlan(p.doc, p.engine, p.copper, [el.uid]);
        apply(p, `Flip ${el.name}`, [...flipPartOps(p.doc, p.engine, el.uid), ...rubberbandOps(plan, (q) => ({ x: 2 * at.x - q.x, y: q.y }), { fix45: true, doc: p.doc })]);
        out[el.name] = String(p.engine.get(el.uid, 'side')?.value ?? 'top');
      }
      return { side: out, ...placed() };
    },
  },
  {
    name: 'lock',
    description: 'Lock (or with locked: false unlock) board items by reference, uid or selector: locked parts, traces and vias are not moved by dragging, rotating, move_part, the autoplacer or a shove (P5).',
    mutates: true,
    input: { type: 'object', properties: { targets: { type: 'array', items: { type: 'string' } }, locked: { type: 'boolean' } }, required: ['targets'] },
    run: (p, a) => {
      const uids = (Array.isArray(a.targets) ? a.targets : []).map(String).flatMap((t) => resolveTargets(p, t).map((n) => n.uid));
      const ops = lockOps(p.doc, uids, a.locked !== false);
      apply(p, a.locked === false ? 'Unlock' : 'Lock', ops);
      return { changed: ops.length, locked: a.locked !== false };
    },
  },
  {
    name: 'set_layout_grid',
    description: `Set the layout grid where parts, traces and drawings snap (P5), e.g. "0.25mm", "25mil", 0.1 (mm). Common steps: ${LAYOUT_GRIDS.map((g) => g.label).join(', ')}.`,
    mutates: true,
    input: { type: 'object', properties: { grid: { type: 'string' } }, required: ['grid'] },
    run: (p, a) => {
      let mm: number;
      try {
        mm = parseRuleValue('gridSpacing', String(a.grid)) as number;
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      if (!(mm > 0.001 && mm <= 10)) throw new ToolError('grid: between 0.001 and 10 mm');
      apply(p, 'Layout grid', [setLayoutGridOp(p.doc, mm)]);
      return { layoutGrid: mm };
    },
  },
  {
    name: 'align_parts',
    description: 'Align or spread board parts by their outlines (P5): mode left, right, top, bottom, centerX (one column), centerY (one row), distributeX or distributeY (even gaps, three or more parts). Traces on their pads follow. Locked parts stay.',
    mutates: true,
    input: { type: 'object', properties: { refs: { type: 'array', items: { type: 'string' } }, mode: { type: 'string', enum: ['left', 'right', 'top', 'bottom', 'centerX', 'centerY', 'distributeX', 'distributeY'] } }, required: ['refs', 'mode'] },
    run: (p, a) => {
      const uids = (Array.isArray(a.refs) ? a.refs : []).map(String).map((r) => one(p, r, 'element').uid);
      const moves = alignPartsMoves(p.doc, p.engine, p.copper, uids, str(a.mode, 'mode') as AlignMode);
      for (const m of moves) {
        const from = vec(p.engine.get(m.uid, 'position')?.value) ?? { x: 0, y: 0 };
        const d = { x: m.to.x - from.x, y: m.to.y - from.y };
        const plan = rubberbandPlan(p.doc, p.engine, p.copper, [m.uid]);
        apply(p, 'Align parts', [{ op: 'setRule', uid: m.uid, name: 'position', decl: { name: 'position', value: m.to } }, ...rubberbandOps(plan, (q) => ({ x: q.x + d.x, y: q.y + d.y }), { fix45: true, doc: p.doc })]);
      }
      return { moved: moves.map((m) => p.doc.nodes.get(m.uid)!.name) };
    },
  },
  {
    name: 'duplicate_board_items',
    description: 'Copy board items (parts, traces, vias, pours, graphics; by reference, uid or selector) and paste the copy dx, dy mm away (P3). Each pasted part takes a schematic part not yet on the board with the same footprint and value (and its nets), else a new reference with no nets; traces are copied only when both ends rest on copied copper unless all_traces, and follow the nets of the pasted pads.',
    mutates: true,
    input: { type: 'object', properties: { targets: { type: 'array', items: { type: 'string' } }, dx: { type: 'number' }, dy: { type: 'number' }, all_traces: { type: 'boolean' } }, required: ['targets'] },
    run: (p, a) => {
      const list = Array.isArray(a.targets) ? a.targets.map(String) : [];
      const uids = list.flatMap((t) => resolveTargets(p, t).map((n) => n.uid));
      const clip = copyBoardItems(p.doc, p.engine, p.copper, uids, { allTraces: a.all_traces === true });
      if (!clip) throw new ToolError('Nothing to copy: give parts, traces, vias, pours or board graphics.');
      const at = { x: clip.anchor.x + (optNum(a.dx, 'dx') ?? 10), y: clip.anchor.y + (optNum(a.dy, 'dy') ?? 0) };
      const r = pasteBoardOps(p.doc, p.engine, p.copper, clip, at);
      apply(p, 'Duplicate', r.ops);
      return { items: r.uids.length, refs: Object.fromEntries(r.refs), fromSchematic: r.matched, copperLeftOut: r.skipped };
    },
  },
  {
    name: 'replicate_layout',
    description: 'Lay out other blocks like this one (P3): from = the references of a laid-out block (e.g. one channel); to = the references of a block made of the same parts (same footprints and values), or "all" for every such block found in the schematic (group boxes, or sheets), or omitted when there is exactly one. Parts are paired by their place in the schematic; the target keeps the place of its first part, the rest follow the source arrangement, and the source copper between its parts is copied onto the target nets.',
    mutates: true,
    input: { type: 'object', properties: { from: { type: 'array', items: { type: 'string' } }, to: { type: 'array', items: { type: 'string' }, description: 'References of the target block; or the string "all"' } }, required: ['from'] },
    run: (p, a) => {
      const from = (Array.isArray(a.from) ? a.from : []).map(String);
      if (!from.length) throw new ToolError('from: the references of the block to copy');
      let targets: string[][];
      if (Array.isArray(a.to)) targets = [a.to.map(String)];
      else {
        const m = matchingBlocks(p.doc, p.engine, from);
        if (!m.length) throw new ToolError('No other block with the same parts was found; give `to` with the references.');
        if (m.length > 1 && a.to !== 'all') throw new ToolError(`Several blocks match: ${m.map((b) => `${b.block} (${b.refs.join(' ')})`).join('; ')}. Give \`to\`, or "all".`);
        targets = m.map((b) => b.refs);
      }
      const out: { pairs: Record<string, string>; traces: number }[] = [];
      for (const t of targets) {
        const r = replicateLayoutOps(p.doc, p.engine, p.copper, from, t);
        if (r.error) throw new ToolError(`Cannot replicate onto ${t.join(' ')}: ${r.error}`);
        apply(p, 'Replicate layout', r.ops);
        out.push({ pairs: Object.fromEntries(r.pairs), traces: r.traces });
      }
      return { blocks: out };
    },
  },
  {
    name: 'add_pour',
    description: 'Add a copper pour (zone) of a net on copper layers, over the whole board or inside an outline: a rectangle (x, y = top-left, width, height, mm) or points ("x y, x y, …"). priority: where pours of different nets overlap, the higher one is filled first and the other keeps clear of it. The pours are refilled afterwards.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        net: { type: 'string' },
        layers: { type: 'string', description: 'Copper layers, e.g. "F.Cu" or "F.Cu B.Cu" (default all copper layers)' },
        x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' },
        points: { type: 'string', description: 'Outline, e.g. "100 100, 140 100, 140 130, 100 130"' },
        priority: { type: 'number', description: 'Pour priority (default 0); KiCad priority, EAGLE rank' },
        clearance: { type: 'number', description: 'mm to other copper (EAGLE isolate); default from the rules' },
        min_width: { type: 'number', description: 'mm: thinner necks are removed' },
        pad_connection: { type: 'string', enum: ['thermal', 'solid', 'none'], description: 'How pads of the net join the pour' },
        spoke_width: { type: 'number', description: 'mm, thermal spokes' },
        name: { type: 'string' },
      },
      required: ['net'],
    },
    run: (p, a) => {
      const netName = str(a.net, 'net');
      const net = [...p.doc.nodes.values()].find((n) => n.type === 'net' && n.name === netName);
      if (!net) throw new ToolError(`No net ${netName} on the board (run update_pcb first, or check the name with list_nets).`);
      const layers = boardLayersArg(p, a.layers);
      const pts = outlineArg(a, false);
      const prio = optNum(a.priority, 'priority');
      const uid = newUid('pour');
      const rules: RuleDecl[] = [{ name: 'layers', value: layers }, ...(pts ? [{ name: 'points', value: pts }] : []), ...(prio ? [{ name: 'pourPriority', value: prio }] : [])];
      const cl = optNum(a.clearance, 'clearance');
      if (cl !== undefined) rules.push({ name: 'keepOut', value: { all: cl, byType: {} } });
      const mw = optNum(a.min_width, 'min_width');
      if (mw !== undefined) rules.push({ name: 'traceWidthMin', value: mw });
      if (a.pad_connection !== undefined) {
        const pc = str(a.pad_connection, 'pad_connection');
        const map: Record<string, string> = { thermal: 'spokes', solid: 'solid', none: 'none' };
        if (!map[pc]) throw new ToolError('pad_connection: thermal, solid or none');
        rules.push({ name: 'thermalRelief', value: map[pc]! });
      }
      const sw = optNum(a.spoke_width, 'spoke_width');
      if (sw !== undefined) rules.push({ name: 'thermalSpokeWidth', value: sw });
      apply(p, 'Add pour', [{ op: 'add', parent: net.uid, index: net.children.length, tree: { nodes: [{ uid, type: 'fill', name: typeof a.name === 'string' ? a.name : `${netName} pour`, props: {}, rules, parent: net.uid, children: [] }] } }]);
      const { ops } = refillOps(p.doc, p.engine, p.copper);
      apply(p, 'Refill pours', ops);
      const fills = (p.doc.nodes.get(uid)?.data?.fills ?? {}) as Record<string, unknown[]>;
      return { uid, net: netName, layers, priority: prio ?? 0, filled: Object.fromEntries(Object.entries(fills).map(([l, v]) => [l, v.length])) };
    },
  },
  {
    name: 'add_keepout',
    description: 'Add a keep-out area: a rectangle (x, y = top-left, width, height, mm) or points ("x y, x y, …") on copper layers, forbidding any of traces, vias, pours, parts (default "traces vias pours"). The autorouter, the interactive router, the autoplacer, pour fill and DRC respect it.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' },
        points: { type: 'string' },
        layers: { type: 'string', description: 'Copper layers (default all)' },
        forbid: { type: 'string', description: 'Words from traces vias pours parts (default "traces vias pours")' },
        name: { type: 'string' },
      },
    },
    run: (p, a) => {
      const pts = outlineArg(a, true)!;
      const layers = boardLayersArg(p, a.layers);
      let forbid: unknown = KEEPOUT_DEFAULT;
      if (typeof a.forbid === 'string') {
        try {
          forbid = parseRuleValue('keepoutOf', a.forbid);
        } catch (e) {
          throw new ToolError(`forbid: ${(e as Error).message}; use words from traces vias pours parts`);
        }
      }
      const parent = layoutContainer(p, 'Keep-out zones');
      const uid = newUid('ko');
      const ops: Op[] = parent.ops;
      ops.push({ op: 'add', parent: parent.uid, index: parent.index, tree: { nodes: [{ uid, type: 'zone', name: typeof a.name === 'string' ? a.name : 'Keep-out', props: {}, rules: [{ name: 'layers', value: layers }, { name: 'points', value: pts }, { name: 'keepoutOf', value: forbid as string[] }], parent: parent.uid, children: [] }] } });
      apply(p, 'Add keep-out', ops);
      // Pours give way at once.
      if ((forbid as string[]).includes('pours')) apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops);
      const drc = runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.kind === 'keepout');
      return { uid, layers, forbid, violations: drc.map((v) => v.message) };
    },
  },
  {
    name: 'add_text',
    description: 'Put text on the board (silkscreen by default): text, x, y (mm, centre), layer (F.SilkS, B.SilkS, F.Fab, a copper layer …), size (mm height, default 1), rotation (degrees). for: the reference of the part it is a label of; it then moves with that part and the DRC keeps it beside it ("none": no label, whatever it says). Every connector a person wires needs a label.',
    mutates: true,
    input: { type: 'object', properties: { text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, layer: { type: 'string' }, size: { type: 'number' }, rotation: { type: 'number' }, for: { type: 'string' } }, required: ['text', 'x', 'y'] },
    run: (p, a) => {
      const board = layoutContainer(p, 'Board');
      const uid = newUid('tx');
      const layer = typeof a.layer === 'string' ? a.layer : 'F.SilkS';
      const rules: RuleDecl[] = [{ name: 'position', value: { x: num(a.x, 'x'), y: num(a.y, 'y') } }, { name: 'text', value: str(a.text, 'text') }, { name: 'layer', value: layer }, { name: 'fontSize', value: optNum(a.size, 'size') ?? 1 }];
      const rot = optNum(a.rotation, 'rotation');
      if (rot) rules.push({ name: 'rotation', value: rot });
      const owner = typeof a.for === 'string' ? a.for : '';
      if (owner && owner !== 'none' && ![...p.doc.nodes.values()].some((n) => n.type === 'element' && n.name === owner)) throw new ToolError(`No part "${owner}" on the board.`);
      apply(p, 'Add text', [...board.ops, { op: 'add', parent: board.uid, index: board.index, tree: { nodes: [{ uid, type: 'text', name: str(a.text, 'text'), props: owner ? { labelFor: owner } : {}, rules, parent: board.uid, children: [] }] } }]);
      return { uid, layer };
    },
  },
  {
    name: 'add_line',
    description: 'Draw a line on the board (silkscreen by default) from (x1, y1) to (x2, y2) mm; layer and width (mm, default 0.15). On Edge.Cuts it becomes part of the board outline.',
    mutates: true,
    input: { type: 'object', properties: { x1: { type: 'number' }, y1: { type: 'number' }, x2: { type: 'number' }, y2: { type: 'number' }, layer: { type: 'string' }, width: { type: 'number' } }, required: ['x1', 'y1', 'x2', 'y2'] },
    run: (p, a) => {
      const board = layoutContainer(p, 'Board');
      const uid = newUid('gr');
      const layer = typeof a.layer === 'string' ? a.layer : 'F.SilkS';
      apply(p, 'Add line', [...board.ops, { op: 'add', parent: board.uid, index: board.index, tree: { nodes: [{ uid, type: 'line', name: '', props: {}, rules: [{ name: 'start', value: { x: num(a.x1, 'x1'), y: num(a.y1, 'y1') } }, { name: 'end', value: { x: num(a.x2, 'x2'), y: num(a.y2, 'y2') } }, { name: 'layer', value: layer }, { name: 'strokeWidth', value: optNum(a.width, 'width') ?? 0.15 }], parent: board.uid, children: [] }] } }]);
      return { uid, layer };
    },
  },
  {
    name: 'group',
    description: 'Group board items (references, uids or selectors) so that they are selected, moved, turned and copied as one; the autoplacer leaves them where they are. Groups among them stay whole inside the new one.',
    mutates: true,
    input: { type: 'object', properties: { targets: { type: 'array', items: { type: 'string' } }, name: { type: 'string' } }, required: ['targets'] },
    run: (p, a) => {
      const c = layoutContainer(p, 'Board');
      const uids = boardItems(p, a.targets);
      const units = new Set(uids.map((u) => topGroup(p.doc, u)?.uid ?? u));
      if (units.size < 2) throw new ToolError(topGroup(p.doc, uids[0]!) ? 'These items are one group already.' : 'A group needs at least two items.');
      const g = groupOps(p.doc, c.uid, uids, typeof a.name === 'string' ? a.name : '');
      apply(p, 'Group', [...c.ops, ...g.ops]);
      return { group: g.uid, items: uids.length };
    },
  },
  {
    name: 'ungroup',
    description: 'Take groups apart (by group name or uid, or any item in them); the items stay where they are, and groups inside a group stay groups.',
    mutates: true,
    input: { type: 'object', properties: { targets: { type: 'array', items: { type: 'string' } } }, required: ['targets'] },
    run: (p, a) => {
      const r = ungroupOps(p.doc, boardItems(p, a.targets));
      if (!r.groups) throw new ToolError('None of these items is in a group.');
      apply(p, 'Ungroup', r.ops);
      return { ungrouped: r.groups };
    },
  },
  {
    name: 'list_groups',
    description: 'The groups of the board with what is in them.',
    mutates: false,
    input: { type: 'object', properties: {} },
    run: (p) => ({
      groups: [...p.doc.nodes.values()].filter((n) => n.type === 'group').map((g) => {
        const all = groupMembers(p.doc, g.uid).map((u) => p.doc.nodes.get(u)!);
        return { uid: g.uid, name: g.name, items: all.length, parts: all.filter((n) => n.type === 'element').map((n) => n.name), ...(groupOf(p.doc, g) ? { inGroup: groupOf(p.doc, g)!.name || groupOf(p.doc, g)!.uid } : {}) };
      }),
    }),
  },
  {
    name: 'tidy_texts',
    description: 'Move the silkscreen texts that lie under a part (run_drc kind "textUnderPart") to the nearest free spot, at most 15 mm away (3 mm for the reference of a part), clear of parts, pads, holes, other silkscreen and the board edge. A label that stands away from its part ("labelAway") goes back beside it, and + and - that are reversed ("labelPoles") or run across the poles become two marks, each at its own pole. Which part a text is about comes from add_text `for`, else from the reference, value or net it names. Run it when the parts are in their final place. Texts without a free spot are listed: move those with move_items, or make them smaller.',
    mutates: true,
    input: { type: 'object', properties: {} },
    run: (p) => {
      const { ops, moved, noRoom } = planTidyTexts(p.doc, p.engine, p.copper, { poles: true });
      if (ops.length) apply(p, 'Tidy texts', ops);
      const r2 = (q: { x: number; y: number }) => ({ x: Math.round(q.x * 100) / 100, y: Math.round(q.y * 100) / 100 });
      return { moved: moved.map((m) => ({ text: m.text, ...(m.part ? { labelOf: m.part } : {}), from: r2(m.from), to: r2(m.to) })), noRoom };
    },
  },
  {
    name: 'arrange_rows',
    description: 'Put resistors in order by what they are for: pull-ups of one supply, the halves of a divider and a gate resistor with its pull-down form a row, turned alike, at one pitch, on one line, near the pins they serve and off the way of power and switching traces; a single one lines up with a neighbour. Capacitors stay: they belong at their pin. Each row in the answer has its role, the pins it serves and the distance to them before and after. auto_place does this for the parts it places. Parts with traces stay, unless reroute=true: then a group at a time is moved and routed again, and kept only when nothing more is open than before (without the pours too), DRC reports nothing new and wide traces are untouched; labels follow. That takes a minute or a few (time_limit, seconds, default 180); again goes on. routed=true only moves the parts and leaves the routing to you: take one group (refs), stay=2, unroute its signals, autoroute, run_drc.',
    mutates: true,
    input: { type: 'object', properties: { refs: { type: 'array', items: { type: 'string' } }, reroute: { type: 'boolean', description: 'Also parts with traces, routed again group by group' }, time_limit: { type: 'number', description: 'Seconds for reroute (default 180)' }, routed: { type: 'boolean' }, longest: { type: 'number', description: 'Most parts in a row (default 4)' }, gap: { type: 'number', description: 'mm between two parts (default 0.15 between courtyards)' }, stay: { type: 'number', description: 'Price of each mm away from where the parts stand (default 0.05)' }, not: { type: 'array', items: { type: 'object', properties: { at: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } }, upright: { type: 'boolean' } } } } } },
    run: async (p, a, ctx) => {
      const refs = Array.isArray(a.refs) ? a.refs.map(String) : undefined;
      for (const r of refs ?? []) one(p, r, 'element');
      if (a.reroute === true || a.reroute === 'true') {
        const key = newUid('rows');
        const free = arrangeRows(p.doc, p.engine, p.copper, refs ? { refs } : {});
        if (free.ops.length) apply(p, 'Align resistors', free.ops, key);
        // Others can edit a live board meanwhile: a step fits only the board it was worked out for.
        const mark = () => JSON.stringify([...p.doc.nodes.values()]);
        let mine = mark();
        const t0 = Date.now();
        const opts = {
          ...(refs ? { refs } : {}),
          timeLimitMs: Math.max(5, optNum(a.time_limit, 'time_limit') ?? 180) * 1000,
          onProgress: (q: { refs: string[]; group: number; groups: number; moved: number }) => ctx.onProgress?.(`Aligning ${q.refs.join(' ')} (group ${q.group}/${q.groups}), ${q.moved} done · ${Math.round((Date.now() - t0) / 1000)} s`),
          onStep: (s: TidyRowsStep) => {
            if (mark() !== mine) throw new ToolError('The board was changed by someone else, so aligning stopped. The groups that were done stay.');
            apply(p, 'Align resistors', s.ops, key);
            mine = mark();
          },
        };
        const { ops: _, ...r } = ctx.tidy ? await ctx.tidy(stringifyDoc(p.doc), p.copper, opts) : tidyRoutedRows(p.doc, p.engine, p.copper, opts);
        return { ...(free.moved.length ? { withoutTraces: free.moved } : {}), ...r };
      }
      const not = Array.isArray(a.not) ? (a.not as Record<string, unknown>[]).map((o) => ({ at: { x: num((o.at as Record<string, unknown> | undefined)?.x, 'not.at.x'), y: num((o.at as Record<string, unknown> | undefined)?.y, 'not.at.y') }, upright: o.upright === true })) : undefined;
      const pick = (k: 'longest' | 'gap' | 'stay') => (optNum(a[k], k) === undefined ? {} : { [k]: Math.max(k === 'longest' ? 1 : 0, optNum(a[k], k)!) });
      const { ops, ...r } = arrangeRows(p.doc, p.engine, p.copper, { ...(refs ? { refs } : {}), ...(not ? { not } : {}), routed: a.routed === true, ...pick('longest'), ...pick('gap'), ...pick('stay') });
      if (ops.length) apply(p, 'Align resistors', ops);
      return { rows: r.rows, moved: r.moved, ...(a.routed === true ? { routeAgain: r.nets } : {}), kept: r.kept, ...(r.routed.length ? { stayBecauseRouted: r.routed } : {}) };
    },
  },
  {
    name: 'arrange_labels',
    description: 'Show the references of the parts (R1, C10, U3) on the silkscreen and place them all together: each clearly beside its own part, lying where possible, alike along a row, clear of parts, pads, holes, other silkscreen and the board edge. Hidden references are shown again. One that stands off gets a thin line to its part (withLine). One without a place even so stays hidden and is listed in noRoom (try a smaller min_size, or move a part). Labels of connectors and + and - marks stay: tidy_texts places those, run it first. Run it last, when parts and traces are final. refs limits it to some parts; locked texts are left alone. onVia: letters over the hole of a via.',
    mutates: true,
    input: { type: 'object', properties: { refs: { type: 'array', items: { type: 'string' } }, size: { type: 'number', description: 'Letter height in mm (default 0.8)' }, min_size: { type: 'number', description: 'Smallest height where the size finds no room (default 0.7); keep to the minimum of the fabricator' } } },
    run: (p, a) => {
      const size = optNum(a.size, 'size'), least = optNum(a.min_size, 'min_size');
      for (const v of [size, least]) if (v !== undefined && !(v >= 0.3 && v <= 5)) throw new ToolError('size and min_size: 0.3 to 5 mm.');
      const refs = Array.isArray(a.refs) ? a.refs.map(String) : undefined;
      for (const r of refs ?? []) one(p, r, 'element');
      const { ops, placed, noRoom, onVia } = arrangeLabels(p.doc, p.engine, p.copper, { ...(refs ? { refs } : {}), ...(size !== undefined ? { size } : {}), ...(least !== undefined ? { minSize: least } : {}) });
      if (ops.length) apply(p, 'Arrange labels', ops);
      return { placed: placed.length, standing: placed.filter((x) => x.standing).length, sizes: Object.fromEntries([...new Set(placed.map((x) => x.size))].map((s) => [s, placed.filter((x) => x.size === s).length])), withLine: placed.filter((x) => x.line).map((x) => x.ref), noRoom, onVia };
    },
  },
  {
    name: 'move_items',
    description: 'Move and / or turn board items (references, uids, selectors, group names) as one: dx, dy in mm (Y down), rotation in degrees counter-clockwise about their middle. Items in a group bring the whole group. Traces outside that end on the moved pads and vias follow.',
    mutates: true,
    input: { type: 'object', properties: { targets: { type: 'array', items: { type: 'string' } }, dx: { type: 'number' }, dy: { type: 'number' }, rotation: { type: 'number' } }, required: ['targets'] },
    run: (p, a) => {
      const uids = boardItems(p, a.targets);
      const locked = uids.filter((u) => p.doc.nodes.get(u)!.props.locked);
      if (locked.length) throw new ToolError(`Locked: ${locked.slice(0, 5).map((u) => nameItem(p.doc.nodes.get(u)!)).join(', ')}. Unlock them first (lock with locked: false).`);
      const d = { x: optNum(a.dx, 'dx') ?? 0, y: optNum(a.dy, 'dy') ?? 0 };
      const deg = optNum(a.rotation, 'rotation') ?? 0;
      if (!d.x && !d.y && !deg) throw new ToolError('Give dx, dy or rotation.');
      const placed = watchPlacement(p);
      const key = newUid('mvi');
      const nodes = uids.map((u) => p.doc.nodes.get(u)!);
      const carry = (f: (q: Vec2) => Vec2, own: Op[]) => {
        const plan = rubberbandPlan(p.doc, p.engine, p.copper, nodes.filter((n) => n.type === 'element' || n.type === 'via').map((n) => n.uid), new Set(nodes.filter((n) => n.type === 'trace').map((n) => n.uid)));
        apply(p, 'Move items', [...own, ...rubberbandOps(plan, f, { fix45: true, doc: p.doc })], key);
      };
      if (deg) {
        const c = selectionCentre(p.doc, p.engine, p.copper, uids);
        if (c) carry(rotationAbout(c, deg), rotateSelectionOps(p.doc, p.engine, p.copper, uids, deg));
      }
      if (d.x || d.y) {
        const by = (q: Vec2) => ({ x: Math.round((q.x + d.x) * 1e6) / 1e6, y: Math.round((q.y + d.y) * 1e6) / 1e6 });
        carry(by, nodes.flatMap((n) => [
          ...Object.entries(movablePoints(p.engine, n)).map(([k, v]): Op => ({ op: 'setRule', uid: n.uid, name: k, decl: { name: k, value: Array.isArray(v) ? v.map(by) : by(v) } })),
          ...(n.type === 'fill' && n.data?.fills ? [{ op: 'setData', uid: n.uid, key: 'fills', value: mapFills(n.data.fills, by) } as Op] : []),
        ]));
      }
      if (poursFilled(p)) apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops, key);
      p.history.seal();
      return { moved: uids.length, ...placed() };
    },
  },
  {
    name: 'array',
    description: 'Repeat board items (references, uids, selectors, group names) in a grid (columns × rows, dx and dy = exact distance from one to the next in mm, may be negative) or round a circle (count with the original, center_x, center_y, angle = whole angle in degrees counter-clockwise, default 360; turn: false keeps the copies upright). Copied parts take the schematic parts of the same footprint and value that are not on the board yet, else the next free references without nets. One undo step.',
    mutates: true,
    input: { type: 'object', properties: { targets: { type: 'array', items: { type: 'string' } }, columns: { type: 'number' }, rows: { type: 'number' }, dx: { type: 'number' }, dy: { type: 'number' }, count: { type: 'number' }, center_x: { type: 'number' }, center_y: { type: 'number' }, angle: { type: 'number' }, turn: { type: 'boolean' } }, required: ['targets'] },
    run: (p, a) => {
      const uids = boardItems(p, a.targets);
      const whole = (v: unknown, name: string) => {
        const n = num(v, name);
        if (n % 1 || n < 1) throw new ToolError(`${name}: a whole number from 1`);
        return n;
      };
      let spec: ArraySpec;
      if (a.count !== undefined) spec = { kind: 'circle', count: whole(a.count, 'count'), center: { x: num(a.center_x, 'center_x'), y: num(a.center_y, 'center_y') }, angle: optNum(a.angle, 'angle') ?? 360, turn: a.turn !== false };
      else {
        spec = { kind: 'grid', columns: whole(a.columns ?? 1, 'columns'), rows: whole(a.rows ?? 1, 'rows'), dx: optNum(a.dx, 'dx') ?? 0, dy: optNum(a.dy, 'dy') ?? 0 };
        if ((spec.columns > 1 && !spec.dx) || (spec.rows > 1 && !spec.dy)) throw new ToolError('Give dx for more than one column and dy for more than one row.');
      }
      if (spec.kind === 'circle' && !spec.angle) throw new ToolError('angle: not 0');
      const total = spec.kind === 'grid' ? spec.columns * spec.rows : spec.count;
      if (total < 2) throw new ToolError('An array has at least two items: give columns and rows, or count.');
      if (total * uids.length > 5000) throw new ToolError(`That would be ${total * uids.length} items; at most 5000.`);
      const clip = copyBoardItems(p.doc, p.engine, p.copper, uids, { allTraces: true })!;
      const key = newUid('arr');
      const refs: string[] = [];
      const made: string[] = [];
      let skipped = 0;
      for (const transform of arrayTransforms(spec, clip.anchor)) {
        // One after the other: each copy takes the references the last one left free.
        const r = pasteBoardOps(p.doc, p.engine, p.copper, clip, clip.anchor, { transform });
        apply(p, 'Array', r.ops, key);
        refs.push(...r.refs.map((x) => x[1]));
        made.push(...r.uids);
        skipped += r.skipped;
      }
      if (poursFilled(p)) apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops, key);
      p.history.seal();
      return { copies: total - 1, items: made.length, uids: made, ...(refs.length ? { parts: refs } : {}), ...(skipped ? { leftOut: `${skipped} copper items whose copied parts have no nets` } : {}) };
    },
  },
  {
    name: 'add_dimension',
    description: 'Draw a dimension line with its measured length: from and to are each a pad ("U1.3"), a part ("H1"), board:left / board:right / board:top / board:bottom, a drawing\'s end ("uid:start") or "x y" in mm. Tied to pads, parts and the board outline it follows them and shows the new length. kind: aligned (along the line between the points, default), horizontal or vertical (only that part of the distance), radial (from = centre, to = a point on the circle), leader (an arrow at from, text at to), center (a cross). offset: distance of the dimension line from the first point in mm (positive: down or right for horizontal / vertical); without it the line goes outside the board. board: true instead of from and to gives the width and the height of the whole board. Goes on the drawing layer, not on the made board, unless layer says otherwise.',
    mutates: true,
    input: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, board: { type: 'boolean' }, kind: { type: 'string', enum: ['aligned', 'horizontal', 'vertical', 'radial', 'leader', 'center'] }, offset: { type: 'number' }, ...DIMENSION_LOOK } },
    run: (p, a) => {
      const c = layoutContainer(p, 'Board');
      const look = dimensionLook(p, a);
      const layer = look.layer ?? notesLayer(p);
      const loop = boardOutline(p.doc, p.engine).loops[0];
      const gap = 4 + (look.size ?? 1) * 2;
      const nodes: DocNode[] = [];
      const add = (from: DimensionSnap, to: DimensionSnap, props: Partial<DimensionProps>) => nodes.push(dimensionNode(c.uid, from, to, { ...look.props, ...props }, { layer, ...(look.size ? { size: look.size, width: Math.round(look.size * 150) / 1000 } : {}) }));
      if (a.board === true) {
        if (!loop) throw new ToolError('The board has no closed outline yet.');
        const s = (k: 'left' | 'right' | 'top' | 'bottom') => boardSideAnchor(p.doc, p.engine, k)!;
        const top = Math.min(...loop.map((q) => q.y));
        const left = Math.min(...loop.map((q) => q.x));
        const off = optNum(a.offset, 'offset') ?? gap;
        add(s('left'), s('right'), { kind: 'orthogonal', vertical: false, height: top - s('left').at.y - Math.abs(off) });
        add(s('top'), s('bottom'), { kind: 'orthogonal', vertical: true, height: left - s('top').at.x - Math.abs(off) });
      } else {
        const from = dimensionPoint(p, a.from, 'from');
        const to = dimensionPoint(p, a.to, 'to');
        const kind = String(a.kind ?? 'aligned');
        if (!['aligned', 'horizontal', 'vertical', 'radial', 'leader', 'center'].includes(kind)) throw new ToolError('kind: aligned, horizontal, vertical, radial, leader or center');
        if (Math.hypot(from.at.x - to.at.x, from.at.y - to.at.y) < 1e-6) throw new ToolError('from and to are the same point.');
        if (kind === 'leader' && !look.props.override) throw new ToolError('leader: give the text.');
        const flat = kind === 'horizontal' || kind === 'vertical';
        const vertical = kind === 'vertical';
        let height = optNum(a.offset, 'offset');
        if (height === undefined && loop && (flat || kind === 'aligned')) {
          // To the side of the board that is nearest.
          const lying = flat ? !vertical : Math.abs(to.at.x - from.at.x) >= Math.abs(to.at.y - from.at.y);
          const k = lying ? 'y' : 'x';
          const lo = Math.min(...loop.map((q) => q[k]));
          const hi = Math.max(...loop.map((q) => q[k]));
          const mid = (from.at[k] + to.at[k]) / 2;
          const at = mid - lo <= hi - mid ? lo - gap : hi + gap;
          height = heightThrough({ kind: flat ? 'orthogonal' : 'aligned', vertical }, from.at, to.at, lying ? { x: from.at.x, y: at } : { x: at, y: from.at.y });
        }
        add(from, to, { kind: flat ? 'orthogonal' : (kind as 'aligned'), ...(flat ? { vertical } : {}), height: height ?? -gap, ...(kind === 'radial' ? { textDx: 4 * Math.sign(to.at.x - from.at.x || 1), textDy: 0, textMode: 'manual' } : {}), ...(kind === 'leader' ? { textDx: +((String(look.props.override).length * 0.5 + 2) * (look.size ?? 1) * Math.sign(to.at.x - from.at.x || 1)).toFixed(2), textDy: 0, textMode: 'manual' } : {}) });
      }
      apply(p, nodes.length > 1 ? 'Dimension the board' : 'Add dimension', [...c.ops, ...nodes.map((n, i): Op => ({ op: 'add', parent: c.uid, index: c.index + i, tree: { nodes: [n] } }))]);
      const done = nodes.map((n) => describeDimension(p, n.uid));
      return done.length > 1 ? { dimensions: done } : done[0];
    },
  },
  {
    name: 'set_dimension',
    description: 'Change a dimension (uid from list_dimensions): from / to (as in add_dimension; ties it to that object), offset of its line, units, precision, prefix, suffix, text (in place of the measured value; "" measures again), text_place, size, layer.',
    mutates: true,
    input: { type: 'object', properties: { uid: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, offset: { type: 'number' }, ...DIMENSION_LOOK }, required: ['uid'] },
    run: (p, a) => {
      const n = p.doc.nodes.get(str(a.uid, 'uid'));
      if (n?.type !== 'dimension') throw new ToolError(`${String(a.uid)} is not a dimension (list_dimensions names them).`);
      const look = dimensionLook(p, a);
      const ops: Op[] = [];
      const set = (name: string, value: RuleDecl['value']) => ops.push({ op: 'setRule', uid: n.uid, name, decl: { name, value } });
      for (const [k, v] of Object.entries(look.props)) ops.push({ op: 'setProp', uid: n.uid, key: k, value: v === '' ? null : (v as string | number) });
      const off = optNum(a.offset, 'offset');
      if (off !== undefined) ops.push({ op: 'setProp', uid: n.uid, key: 'height', value: off });
      if (look.layer) set('layer', look.layer);
      if (look.size) (set('fontSize', look.size), set('strokeWidth', Math.round(look.size * 150) / 1000));
      const an = { ...dimensionAnchors(n) };
      for (const [arg, k] of [['from', 'start'], ['to', 'end']] as const) {
        if (a[arg] === undefined) continue;
        const q = dimensionPoint(p, a[arg], arg);
        set(k, q.at);
        if (q.anchor) an[k] = q.anchor;
        else delete an[k];
      }
      if (a.from !== undefined || a.to !== undefined) ops.push({ op: 'setData', uid: n.uid, key: 'anchors', value: Object.keys(an).length ? an : null });
      if (!ops.length) throw new ToolError('Nothing to change was given.');
      apply(p, 'Change dimension', ops);
      return describeDimension(p, n.uid);
    },
  },
  {
    name: 'list_dimensions',
    description: 'The dimensions drawn on the board: what each measures (mm), its text, and the objects it follows.',
    mutates: false,
    input: { type: 'object', properties: {} },
    run: (p) => ({ dimensions: [...p.doc.nodes.values()].filter((n) => n.type === 'dimension').map((n) => describeDimension(p, n.uid)) }),
  },
  {
    name: 'add_picture',
    description: 'Put a picture on the board. as: "shapes" (default) turns its dark parts into filled silkscreen shapes, e.g. a logo; "reference" keeps the picture as it is on a drawing layer, to draw over (it is not made). file: a PNG file (for reference also JPEG), or data: the same as base64. x, y: its centre in mm (default the middle of the board); width in mm. For shapes: layer (default F.SilkS; on a B. layer it is mirrored), threshold 0-1 (how dark counts, default 0.5), invert (the light parts), min_feature in mm (smaller specks are left out, default 0.15). The shapes form one group.',
    mutates: true,
    input: { type: 'object', properties: { file: { type: 'string' }, data: { type: 'string' }, name: { type: 'string' }, as: { type: 'string', enum: ['shapes', 'reference'] }, x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, layer: { type: 'string' }, threshold: { type: 'number' }, invert: { type: 'boolean' }, min_feature: { type: 'number' } } },
    run: async (p, a, ctx) => {
      let bytes: Uint8Array;
      if (typeof a.data === 'string' && a.data) bytes = fromBase64(a.data);
      else {
        if (!ctx.readBytes) throw new ToolError('This host cannot read files; pass the picture as base64 in `data`.');
        bytes = await ctx.readBytes(str(a.file, 'file'));
      }
      const info = pictureInfo(bytes);
      if (!info) throw new ToolError('This is not a PNG or JPEG picture.');
      const c = layoutContainer(p, 'Board');
      const loop = boardOutline(p.doc, p.engine).loops[0];
      const mid = (k: 'x' | 'y') => (loop ? (Math.min(...loop.map((q) => q[k])) + Math.max(...loop.map((q) => q[k]))) / 2 : 100);
      const at = { x: optNum(a.x, 'x') ?? mid('x'), y: optNum(a.y, 'y') ?? mid('y') };
      const width = optNum(a.width, 'width');
      if (width !== undefined && !(width >= 0.5 && width <= 1000)) throw new ToolError('width: from 0.5 to 1000 mm');
      const name = typeof a.name === 'string' && a.name ? a.name : typeof a.file === 'string' ? a.file.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '') : 'Picture';
      if (a.as === 'reference') {
        const natural = (info.w / info.dpi) * 25.4;
        const scale = width ? width / natural : 1;
        const layer = typeof a.layer === 'string' && a.layer ? a.layer : notesLayer(p);
        const uid = newUid('img');
        apply(p, `Add picture ${name}`, [...c.ops, { op: 'add', parent: c.uid, index: c.index, tree: { nodes: [{ uid, type: 'image', name, props: scale === 1 ? {} : { scale: Math.round(scale * 1e6) / 1e6 }, rules: [{ name: 'position', value: at }, { name: 'layer', value: layer }], parent: c.uid, children: [], data: { image: toBase64(bytes), w: info.w, h: info.h, dpi: info.dpi } }] } }]);
        return { uid, layer, width: +(natural * scale).toFixed(3), height: +((natural * scale * info.h) / info.w).toFixed(3), note: 'Kept as a picture to draw over; it is not part of the made board.' };
      }
      if (info.type !== 'png') throw new ToolError('A JPEG can only be kept as a reference here. Save it as PNG to turn it into shapes.');
      const layer = typeof a.layer === 'string' && a.layer ? a.layer : 'F.SilkS';
      if (!p.layers.some((l) => l.name === layer)) throw new ToolError(`Unknown layer ${layer}. Layers: ${p.layers.map((l) => l.name).join(', ')}`);
      if (p.copper.includes(layer) || layer === 'Edge.Cuts') throw new ToolError(`A picture cannot go on ${layer}: drawings there are not made as such. Use a silkscreen, solder mask or drawing layer.`);
      const threshold = optNum(a.threshold, 'threshold');
      if (threshold !== undefined && !(threshold > 0 && threshold < 1)) throw new ToolError('threshold: between 0 and 1');
      const px = await decodePng(bytes).catch((e: Error) => {
        throw new ToolError(e.message);
      });
      const size = width ?? Math.min(20, loop ? (Math.max(...loop.map((q) => q.x)) - Math.min(...loop.map((q) => q.x))) / 3 : 20);
      const t = tracePicture(px, { width: size, invert: a.invert === true, mirror: layer.startsWith('B.'), ...(threshold !== undefined ? { threshold } : {}), ...(optNum(a.min_feature, 'min_feature') !== undefined ? { minFeature: num(a.min_feature, 'min_feature') } : {}) });
      if (!t.areas.length) throw new ToolError('Nothing in the picture is dark enough: raise the size, lower the threshold, or use invert for a light drawing on a dark ground.');
      if (t.areas.length > 3000) throw new ToolError(`The picture falls into ${t.areas.length} pieces. Use a drawing with plain dark and light areas, or a larger min_feature.`);
      const group = newUid('grp');
      const nodes: DocNode[] = t.areas.map((area) => ({ uid: newUid('gr'), type: 'polygon', name: '', props: { group }, rules: [{ name: 'layer', value: layer }, { name: 'points', value: fracturePolygon(area).ring.map((q) => ({ x: Math.round((q.x + at.x) * 1e4) / 1e4, y: Math.round((q.y + at.y) * 1e4) / 1e4 })) }, { name: 'filled', value: true }, { name: 'strokeWidth', value: 0 }], parent: c.uid, children: [] }));
      nodes.unshift({ uid: group, type: 'group', name, props: {}, rules: [], parent: c.uid, children: [] });
      apply(p, `Add picture ${name}`, [...c.ops, ...nodes.map((n, i): Op => ({ op: 'add', parent: c.uid, index: c.index + i, tree: { nodes: [n] } }))]);
      return { group, layer, shapes: t.areas.length, width: +t.width.toFixed(3), height: +t.height.toFixed(3), ...(t.dropped ? { leftOut: `${t.dropped} specks or holes under ${optNum(a.min_feature, 'min_feature') ?? 0.15} mm` } : {}) };
    },
  },
  {
    name: 'import_dxf',
    description: 'Read a DXF drawing (file, or its text as dxf) onto a layer; on Edge.Cuts (default) it becomes the board outline in place of the old one, closed shapes inside it become cut-outs, and it keeps the size of the drawing. The file says its unit; units (mm, cm, m, in, mil) says it for a file that does not, or overrides it. layers: only these DXF layers (comma-separated; the result lists all). x, y: where the top-left corner of the drawing goes (default: where the board\'s is now); keep_origin: true keeps the drawing\'s own coordinates. join: ends closer than this are joined (mm, default 0.05). Read again after a change of the drawing, it replaces what it made before.',
    mutates: true,
    input: { type: 'object', properties: { file: { type: 'string' }, dxf: { type: 'string' }, layer: { type: 'string' }, units: { type: 'string', enum: Object.keys(DXF_UNITS) }, layers: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, keep_origin: { type: 'boolean' }, join: { type: 'number' } } },
    run: async (p, a, ctx) => {
      let source = typeof a.dxf === 'string' ? a.dxf : '';
      if (!source) {
        if (!ctx.readFile) throw new ToolError('This host cannot read files; pass the text of the DXF as `dxf`.');
        source = await ctx.readFile(str(a.file, 'file'));
      }
      const layer = typeof a.layer === 'string' && a.layer ? a.layer : 'Edge.Cuts';
      if (!p.layers.some((l) => l.name === layer)) throw new ToolError(`Unknown layer ${layer}. Layers: ${p.layers.map((l) => l.name).join(', ')}`);
      if (p.copper.includes(layer)) throw new ToolError('A DXF drawing cannot become copper. Use Edge.Cuts, a silkscreen or a drawing layer.');
      let d: ReturnType<typeof parseDxf>;
      try {
        d = parseDxf(source, typeof a.units === 'string' && a.units ? { unit: a.units } : {});
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      const only = typeof a.layers === 'string' && a.layers.trim() ? a.layers.split(',').map((s) => s.trim()) : null;
      const unknown = only?.filter((l) => !(l in d.layers));
      const have = Object.entries(d.layers).map(([l, n]) => `${l} (${n})`).join(', ') || 'none';
      if (unknown?.length) throw new ToolError(`The drawing has nothing on layer ${unknown.join(', ')}. Layers: ${have}`);
      const picked = d.shapes.filter((s) => !only || only.includes(s.layer)).map((s) => s.shape);
      const missed = Object.entries(d.skipped).map(([k, n]) => `${n} × ${k}`);
      if (!picked.length) throw new ToolError(`No lines, arcs, circles or curves in the drawing${missed.length ? ` (not read: ${missed.join(', ')})` : ''}.`);
      const tol = optNum(a.join, 'join') ?? 0.05;
      if (!(tol >= 0.001 && tol <= 2)) throw new ToolError('join: from 0.001 to 2 mm');
      const edge = layer === 'Edge.Cuts';
      const joined = edge ? joinEnds(picked, tol) : { shapes: picked, open: [] };
      const box = shapesBox(joined.shapes, curvePoints)!;
      const old = boardOutline(p.doc, p.engine).loops[0];
      const to = a.keep_origin === true ? { x: box.x, y: box.y } : { x: optNum(a.x, 'x') ?? (old ? Math.min(...old.map((q) => q.x)) : 100), y: optNum(a.y, 'y') ?? (old ? Math.min(...old.map((q) => q.y)) : 100) };
      const move = (q: Vec2) => ({ x: q.x - box.x + to.x, y: q.y - box.y + to.y });
      const size = { width: +box.width.toFixed(4), height: +box.height.toFixed(4), x: +to.x.toFixed(4), y: +to.y.toFixed(4) };
      const info = { unit: d.unit ?? 'mm (the file names none)', dxfLayers: d.layers, ...(missed.length ? { notRead: missed } : {}) };
      const c = layoutContainer(p, 'Board');
      const props = { fromDxf: true };
      if (!edge) {
        const nodes = shapeNodes(joined.shapes, move, c.uid, layer, 0.15, props);
        apply(p, 'Import DXF drawing', [...c.ops, ...nodes.map((n, i): Op => ({ op: 'add', parent: c.uid, index: c.index + i, tree: { nodes: [n] } }))]);
        return { layer, shapes: nodes.length, ...size, ...info };
      }
      if (joined.open.length)
        throw new ToolError(`The outline is not closed: ${joined.open.length} ends meet nothing, e.g. at ${joined.open.slice(0, 4).map((q) => `${+q.x.toFixed(3)}, ${+(-q.y).toFixed(3)}`).join(' and ')} mm in the drawing. Close them there, take only the outline's layer (layers: ${have}), or raise join (now ${tol} mm).`);
      if (c.ops.length) apply(p, 'Add board', c.ops);
      const nodes = shapeNodes(joined.shapes, move, c.uid, layer, 0.1, props);
      // Which shapes are the board and which are cut-outs: worked out on a sheet with these alone.
      const sheet = createDoc();
      const l = addNode(sheet, sheet.rootId, { type: 'layout' });
      for (const n of nodes) addNode(sheet, l.uid, { uid: n.uid, type: n.type, rules: n.rules });
      const loops = boardOutline(sheet, new StyleEngine(sheet));
      if (!loops.loops.length) throw new ToolError('The drawing has no closed outline.');
      const inner = new Set(loops.uids.slice(1).flat());
      for (const n of nodes) if (inner.has(n.uid)) n.props = { ...n.props, cutout: true };
      const cutoutsKept = replaceOutline(p, 'Board outline from DXF', p.doc.nodes.get(c.uid)!, nodes, (n) => n.props.fromDxf === true);
      const problems = cutoutProblems(p.doc, p.engine).map((x) => x.message);
      const now = boardOutline(p.doc, p.engine).loops[0]!;
      const outside = [...p.doc.nodes.values()].filter((n) => n.type === 'element').filter((el) => {
        const q = vec(p.engine.get(el.uid, 'position')?.value);
        return q && !pointInPolygon(q, now);
      }).length;
      return { outline: size, cutouts: loops.loops.length - 1, ...(cutoutsKept ? { cutoutsKept } : {}), partsOutside: outside, ...info, ...(problems.length ? { violations: problems } : {}) };
    },
  },
  {
    name: 'add_mounting_hole',
    description: 'Place a mounting hole for a screw size (m2, m2.5, m3, m4; default m3) at x, y (mm): unplated by default, plated with a copper ring when plated is true (then net, e.g. GND, connects it). It is a board-only part (H1, H2 …) that Update PCB keeps.',
    mutates: true,
    input: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, size: { type: 'string' }, plated: { type: 'boolean' }, net: { type: 'string' }, ref: { type: 'string' } }, required: ['x', 'y'] },
    run: (p, a) => {
      const m = String(a.size ?? 'm3').toLowerCase().replace(/^m/, '');
      if (!/^\d+(\.\d+)?$/.test(m) || Number(m) < 1 || Number(m) > 8) throw new ToolError('size: a metric screw size such as m2, m2.5, m3 or m4');
      const fp = genericFootprint(`hole-m${m}${a.plated ? '-pad' : ''}`)!;
      const net = typeof a.net === 'string' && a.net ? a.net : null;
      if (net && !a.plated) throw new ToolError('Only a plated hole connects to a net: set plated true.');
      return placeBoardOnly(p, fp, typeof a.ref === 'string' ? a.ref : nextRef(p, 'H'), { x: num(a.x, 'x'), y: num(a.y, 'y') }, net, `M${m} hole`);
    },
  },
  {
    name: 'add_fiducial',
    description: 'Place a fiducial (bare copper dot for pick-and-place cameras, default 1 mm with a 2 mm mask opening) at x, y (mm). A board-only part (FID1, FID2 …).',
    mutates: true,
    input: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, diameter: { type: 'number' }, ref: { type: 'string' } }, required: ['x', 'y'] },
    run: (p, a) => {
      const d = optNum(a.diameter, 'diameter') ?? 1;
      if (d < 0.5 || d > 3) throw new ToolError('diameter: 0.5 to 3 mm');
      return placeBoardOnly(p, genericFootprint(`fiducial-${d}mm`)!, typeof a.ref === 'string' ? a.ref : nextRef(p, 'FID'), { x: num(a.x, 'x'), y: num(a.y, 'y') }, null, 'Fiducial');
    },
  },
  {
    name: 'refill_pours',
    description: 'The last step of a layout, when run_drc has nothing unrouted: create pours requested by net rules (set pourLayers on a net, e.g. set_rule target "net#GND" rule pourLayers value "F.Cu B.Cu") and refill every copper pour.',
    mutates: true,
    input: { type: 'object', properties: {} },
    run: (p) => {
      const plan = planPours(p.doc, p.engine, p.copper);
      apply(p, 'Plan pours', plan);
      const { ops, ms, pours } = refillOps(p.doc, p.engine, p.copper);
      apply(p, 'Refill pours', ops);
      return { pours, ms: Math.round(ms) };
    },
  },
  {
    name: 'set_teardrops',
    description: 'Teardrops where traces enter vias and pads (P14): sets the teardrops rule (off, vias, through = vias and plated pads, all = every pad) for the nets matching `target` (default every net; e.g. "net[signal=power]"), with an optional maximum length, then makes the teardrops again and refills the pours. Teardrops are copper of their net, checked by DRC; a teardrop that would come too close to other copper is left out (counted as skipped). They are made again on every refill.',
    mutates: true,
    input: { type: 'object', properties: { mode: { type: 'string', enum: [...TEARDROP_MODES] }, target: { type: 'string', description: 'Net selector (default "net": every net)' }, length: { type: 'string', description: 'Longest teardrop past the pad edge, e.g. "1mm"' } }, required: ['mode'] },
    run: (p, a) => {
      const mode = str(a.mode, 'mode');
      if (!(TEARDROP_MODES as readonly string[]).includes(mode)) throw new ToolError(`mode: one of ${TEARDROP_MODES.join(', ')}`);
      const target = typeof a.target === 'string' && a.target.trim() ? a.target.trim() : 'net';
      apply(p, 'Set teardrops', [projectRuleOp(p.doc, target, 'teardrops', mode)]);
      if (typeof a.length === 'string' && a.length.trim()) apply(p, 'Set teardrop length', [projectRuleOp(p.doc, target, 'teardropLength', a.length.trim())]);
      const plan = planPours(p.doc, p.engine, p.copper);
      const td = teardropOps(p.doc, p.engine, p.copper);
      apply(p, 'Teardrops', plan);
      const { ops, pours } = refillOps(p.doc, p.engine, p.copper);
      if (pours) apply(p, 'Refill pours', ops);
      return { mode, target, teardrops: td.added, skipped: td.skipped, pours };
    },
  },
  {
    name: 'stitch_pour',
    description: 'Via stitching for the pours of a net (P14): vias on a square grid (pitch, or the net\'s stitchSpacing rule) wherever the net\'s filled pour covers two or more layers, at least `edge` (or the stitchEdge rule, default 0.5 mm) from the pour edge, clear of other copper, pads, holes (holeToHoleMin) and via keep-outs. Stitching again replaces the earlier stitching vias; pours are refilled.',
    mutates: true,
    input: { type: 'object', properties: { net: { type: 'string' }, pitch: { type: 'string', description: 'Grid pitch, e.g. "5mm"' }, edge: { type: 'string', description: 'Distance from the pour edge, e.g. "0.5mm"' } }, required: ['net'] },
    run: (p, a) => {
      const net = str(a.net, 'net');
      const len = (k: string) => (typeof a[k] === 'string' && (a[k] as string).trim() ? Number(parseRuleValue('traceWidth', (a[k] as string).trim())) : typeof a[k] === 'number' ? (a[k] as number) : undefined);
      let r: ReturnType<typeof stitchOps>;
      try {
        r = stitchOps(p.doc, p.engine, p.copper, net, { ...(len('pitch') !== undefined ? { pitch: len('pitch')! } : {}), ...(len('edge') !== undefined ? { edge: len('edge')! } : {}) });
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      apply(p, `Stitch ${net}`, r.ops);
      apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops);
      return { net, vias: r.added, replaced: r.removed, blocked: r.blocked, pitch: r.pitch, edge: r.edge };
    },
  },
  {
    name: 'convert_vias',
    description: 'Make blind, buried and micro vias (e.g. of an imported KiCad board) go through the whole board, as one undo step, and refill the pours. The fabrication export refuses a board with such vias. targets: uids of vias (default all of them). Run run_drc after it: the longer hole can hit other copper.',
    mutates: true,
    input: { type: 'object', properties: { targets: { type: 'array', items: { type: 'string' } } } },
    run: (p, a) => {
      const all = nonThroughVias(p.doc, p.engine, p.copper);
      const want = Array.isArray(a.targets) && a.targets.length ? a.targets.map(String) : null;
      const other = want?.filter((u) => !all.some((v) => v.uid === u)) ?? [];
      if (other.length) throw new ToolError(`Not vias that need converting (they go through the board already, or are not vias): ${other.join(', ')}`);
      const vias = want ? all.filter((v) => want.includes(v.uid)) : all;
      if (!vias.length) return { converted: 0, note: 'Every via goes through the whole board.' };
      const key = newUid('vias');
      apply(p, `Make ${vias.length} via${vias.length === 1 ? '' : 's'} through`, throughViaOps(vias.map((v) => v.uid), p.copper), key);
      const filled = [...p.doc.nodes.values()].some((n) => n.type === 'fill' && Object.values((n.data?.fills ?? {}) as Record<string, unknown[]>).some((l) => l.length));
      if (filled) apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops, key);
      p.history.seal();
      return { converted: vias.length, vias: vias.map((v) => ({ uid: v.uid, was: `${v.kind} ${v.from}–${v.to}`, at: v.at, net: v.net })), left: all.length - vias.length };
    },
  },
  {
    name: 'set_panel',
    description: 'Panel for fabrication: the board cols x rows times in one piece. The project keeps it, and export_fab then writes the whole panel; the drawn board does not change. method vcut: straight cuts through the panel, boards touch, only for a rectangle with square corners; tabs: 2 mm slots and tabs with mouse bites, for any shape (tabs avoid copper, holes and parts); slots, tab_width, tab_count, bite_size and bite_pitch set them by hand. rails (none, topBottom, leftRight, all) are strips for the placement machine, with fiducials and tooling holes. Answers with the size, number of tabs or cuts and what to look out for. off=true: single boards again. Makers have smallest and largest panel sizes: check theirs.',
    mutates: true,
    input: { type: 'object', properties: { cols: { type: 'number' }, rows: { type: 'number' }, method: { type: 'string', enum: [...PANEL_METHODS] }, gap: { type: 'number', description: 'mm between boards with tabs (default 2, the router bit)' }, rails: { type: 'string', enum: [...PANEL_RAILS], description: 'Default: what holds the board, topBottom first' }, rail_width: { type: 'number', description: 'mm (default 7)' }, fiducials: { type: 'boolean' }, tooling: { type: 'boolean' }, slots: { type: 'string', enum: [...PANEL_SLOTS], description: 'Ends of the slots between tabs (default round, as a cutter leaves them)' }, tab_width: { type: 'number', description: 'mm at the narrowest; 0 = what fits (default)' }, tab_count: { type: 'number', description: 'Tabs on each side of a board; 0 = by length (default)' }, bite_size: { type: 'number', description: 'Mouse bite hole, mm (default 0.5)' }, bite_pitch: { type: 'number', description: 'mm from hole to hole (default 0.8)' }, off: { type: 'boolean' } } },
    run: (p, a) => {
      if (a.off === true) {
        if (p.doc.meta.panel) apply(p, 'Panel', [{ op: 'setMeta', key: 'panel', value: null }]);
        return { panel: null };
      }
      const given = Object.fromEntries((['cols', 'rows', 'method', 'gap', 'rails', 'fiducials', 'tooling', 'slots'] as const).flatMap((k) => (a[k] === undefined ? [] : [[k, a[k]]])));
      const sizes = Object.fromEntries(([['rail_width', 'railWidth'], ['tab_width', 'tabWidth'], ['tab_count', 'tabCount'], ['bite_size', 'biteSize'], ['bite_pitch', 'bitePitch']] as const).flatMap(([k, to]) => (a[k] === undefined ? [] : [[to, num(a[k], k)]])));
      try {
        const s = fitPanel(p.doc, p.engine, p.copper, { ...(panelOf(p.doc) ?? {}), ...given, ...sizes } as Partial<PanelSettings>);
        const q = planPanel(p.doc, p.engine, p.copper, s);
        apply(p, 'Panel', [{ op: 'setMeta', key: 'panel', value: s }]);
        const r2 = (v: number) => Math.round(v * 100) / 100;
        return { panel: s, boards: q.places.length, size: { width: r2(q.width), height: r2(q.height) }, ...(s.method === 'vcut' ? { cuts: q.vcuts.length } : { tabs: q.tabs, mouseBites: q.bites.length }), fiducials: q.fiducials.length, toolingHoles: q.tooling.length, notes: q.notes };
      } catch (e) {
        if (e instanceof PanelProblem) throw new ToolError(e.message);
        throw e;
      }
    },
  },
  {
    name: 'export_fab',
    description: 'Generate fabrication files (Gerber RS-274X, Excellon drill, BOM, pick-and-place) as a ZIP at `out`, for the panel when the project has one (set_panel). Refused, with no file written, while the board has blind, buried or micro vias (convert_vias).',
    mutates: false,
    input: { type: 'object', properties: { out: { type: 'string', description: 'Path of the .zip to write' } }, required: ['out'] },
    run: async (p, a, ctx) => {
      let r: ReturnType<typeof buildFab>;
      try {
        r = buildFab(p.doc, p.engine, p.layers.map((l) => l.name), p.name);
      } catch (e) {
        if (e instanceof FabRefused) throw new ToolError(`${e.message} (convert_vias)`);
        if (e instanceof PanelProblem) throw new ToolError(`${e.message} (set_panel)`);
        throw e;
      }
      if (!ctx.writeFile) throw new ToolError('This host cannot write files.');
      const zip = fabZip(r);
      await ctx.writeFile(str(a.out, 'out'), zip);
      const unverified = unverifiedParts(p.doc);
      return { written: a.out, bytes: zip.length, files: r.files.map((f) => ({ name: f.name, bytes: f.data.length })), notes: r.notes, ...(unverified.length ? { unverified: unverified.map((u) => ({ ref: u.ref, mpn: u.mpn, status: u.status })) } : {}) };
    },
  },
  {
    name: 'export_kicad_schematic',
    description: 'Export the schematic as KiCad schematic files (.kicad_sch, KiCad 9 / 10), one per sheet, plus a .kicad_pro. out: path of the root .kicad_sch (the other sheets are written next to it) or of a .zip with all files. Symbols carry their drawing and pins in the file; power ports become power symbols.',
    mutates: false,
    input: { type: 'object', properties: { out: { type: 'string', description: 'Root .kicad_sch path, or a .zip' } }, required: ['out'] },
    run: async (p, a, ctx) => {
      if (!ctx.writeFile) throw new ToolError('This host cannot write files.');
      const out = str(a.out, 'out');
      const zipped = /\.zip$/i.test(out);
      if (!zipped && !/\.kicad_sch$/i.test(out)) throw new ToolError('out must end in .kicad_sch or .zip');
      const name = zipped ? (p.doc.meta.projectName ? String(p.doc.meta.projectName) : p.name.replace(/\.hpcb$/i, '')) : out.split(/[\\/]/).pop()!.replace(/\.kicad_sch$/i, '');
      const r = kicadSchematic(p.doc, p.engine, { project: name || 'design' });
      if (zipped) {
        await ctx.writeFile(out, zip(r.files.map((f) => ({ name: f.name, data: f.text }))));
        return { written: out, files: r.files.map((f) => f.name), symbols: r.symbols, sheets: r.sheets, ...(r.warnings.length ? { warnings: r.warnings } : {}) };
      }
      const dir = out.slice(0, out.length - out.split(/[\\/]/).pop()!.length);
      const written: string[] = [];
      for (const f of r.files) {
        const path = f.name === r.root ? out : dir + f.name;
        await ctx.writeFile(path, f.text);
        written.push(path);
      }
      return { written, symbols: r.symbols, sheets: r.sheets, ...(r.warnings.length ? { warnings: r.warnings } : {}) };
    },
  },
  {
    name: 'export_kicad_pcb',
    description: 'Export the board as a KiCad board file (.kicad_pcb, KiCad 9 / 10) plus a .kicad_pro with the design rules and net classes. out: path of the .kicad_pcb (the .kicad_pro is written next to it) or of a .zip with both. Parts with their pads, graphics and texts; traces, arcs, vias; pours with their current fill; keep-out areas; teardrops; the board outline.',
    mutates: false,
    input: { type: 'object', properties: { out: { type: 'string', description: '.kicad_pcb path, or a .zip' } }, required: ['out'] },
    run: async (p, a, ctx) => {
      if (!ctx.writeFile) throw new ToolError('This host cannot write files.');
      const out = str(a.out, 'out');
      const zipped = /\.zip$/i.test(out);
      if (!zipped && !/\.kicad_pcb$/i.test(out)) throw new ToolError('out must end in .kicad_pcb or .zip');
      const base = out.split(/[\\/]/).pop()!;
      const name = zipped ? (p.doc.meta.projectName ? String(p.doc.meta.projectName) : p.name.replace(/\.(hpcb|kicad_pcb)$/i, '')) : base.replace(/\.kicad_pcb$/i, '');
      const r = kicadPcb(p.doc, p.engine, { project: name || 'board', layers: p.layers.map((l) => l.name) });
      const extra = { ...r.stats, ...(r.warnings.length ? { warnings: r.warnings } : {}) };
      if (zipped) {
        await ctx.writeFile(out, zip(r.files.map((f) => ({ name: f.name, data: f.text }))));
        return { written: out, files: r.files.map((f) => f.name), ...extra };
      }
      const dir = out.slice(0, out.length - base.length);
      const written: string[] = [];
      for (const f of r.files) {
        const path = f.name === r.board ? out : dir + f.name;
        await ctx.writeFile(path, f.text);
        written.push(path);
      }
      return { written, ...extra };
    },
  },
  {
    name: 'export_netlist',
    description: 'Export the schematic as a KiCad netlist (.net, S-expression), for KiCad\'s PCB editor (File → Import → Netlist). Components (all units together, power symbols left out) and nets with their pins. Generic footprints are mapped to KiCad library footprints where clear (map_footprints, default true); the result lists what was mapped and which footprints KiCad will not find by name.',
    mutates: false,
    input: {
      type: 'object',
      properties: {
        out: { type: 'string', description: 'Path of the .net file to write' },
        map_footprints: { type: 'boolean', description: 'Map generic footprints (chip-0603 …) to KiCad library footprints (default true)' },
      },
      required: ['out'],
    },
    run: async (p, a, ctx) => {
      if (!ctx.writeFile) throw new ToolError('This host cannot write files.');
      const out = str(a.out, 'out');
      if (!/\.net$/i.test(out)) throw new ToolError('out must end in .net');
      const name = (p.doc.meta.projectName ? String(p.doc.meta.projectName) : p.name.replace(/\.hpcb$/i, '')) || 'design';
      const r = kicadNetlist(p.doc, p.engine, { source: `${name.replace(/[^\w.-]+/g, '_')}.kicad_sch`, mapFootprints: a.map_footprints !== false });
      await ctx.writeFile(out, r.text);
      return {
        written: out,
        components: r.components,
        nets: r.nets,
        ...(r.mapped.length ? { mapped: r.mapped } : {}),
        ...(r.unresolved.length ? { unresolved: r.unresolved, note: 'KiCad looks footprints up as Library:Name; these parts need a KiCad footprint before importing the netlist.' } : {}),
      };
    },
  },
  {
    name: 'export_schematic',
    description: 'Export the schematic as vector PDF (one page per sheet) or SVG. out: path ending in .pdf, .svg or .zip (SVG files of several sheets). sheet: one sheet (name or path; default all). theme: light (default, for printing), dark (as on screen) or mono (black and white). paper: auto (default: the sheet frame, or the drawing size) or A4…A0 to scale each sheet to that paper.',
    mutates: false,
    input: {
      type: 'object',
      properties: {
        out: { type: 'string', description: 'Path of the .pdf, .svg or .zip to write' },
        sheet: { type: 'string' },
        theme: { type: 'string', enum: ['light', 'dark', 'mono'] },
        paper: { type: 'string', description: 'auto, A4, A3, A2, A1 or A0' },
      },
      required: ['out'],
    },
    run: async (p, a, ctx) => {
      if (!ctx.writeFile) throw new ToolError('This host cannot write files.');
      const out = str(a.out, 'out');
      const theme = a.theme === undefined ? 'light' : String(a.theme);
      if (!['light', 'dark', 'mono'].includes(theme)) throw new ToolError('theme must be light, dark or mono');
      const opts = { theme: theme as 'light' | 'dark' | 'mono', ...(typeof a.paper === 'string' ? { paper: a.paper } : {}), ...(typeof a.sheet === 'string' ? { sheet: a.sheet } : {}) };
      const title = p.doc.meta.projectName ? String(p.doc.meta.projectName) : p.name.replace(/\.hpcb$/i, '');
      try {
        if (/\.pdf$/i.test(out)) {
          const pdf = schematicPdf(p.doc, p.engine, { ...opts, title });
          await ctx.writeFile(out, pdf);
          return { written: out, bytes: pdf.length, pages: exportSheets(p.doc, opts.sheet).length };
        }
        const svgs = schematicSvgs(p.doc, p.engine, opts);
        const base = (title || 'schematic').replace(/[^\w.-]+/g, '_');
        const fileOf = (_: unknown, i: number) => (svgs.length > 1 ? `${base}-${i + 1}.svg` : `${base}.svg`);
        if (/\.zip$/i.test(out)) {
          const data = zip(svgs.map((s, i) => ({ name: fileOf(s, i), data: s.svg })));
          await ctx.writeFile(out, data);
          return { written: out, bytes: data.length, files: svgs.map(fileOf) };
        }
        if (!/\.svg$/i.test(out)) throw new ToolError('out must end in .pdf, .svg or .zip');
        const written: string[] = [];
        for (const [i, s] of svgs.entries()) {
          const path = svgs.length === 1 ? out : out.replace(/\.svg$/i, `-${i + 1}.svg`);
          await ctx.writeFile(path, s.svg);
          written.push(path);
        }
        return { written };
      } catch (e) {
        if (e instanceof ToolError) throw e;
        throw new ToolError((e as Error).message);
      }
    },
  },
  {
    name: 'export_step',
    description: "Write the board with its parts as a STEP file for a mechanical CAD program (case design, fit check). out: path ending in .step. Parts show their 3D model where KiCad's library or the project has one, else a plain box; boxes: false leaves those out.",
    mutates: false,
    input: { type: 'object', properties: { out: { type: 'string', description: 'Path of the .step file to write' }, boxes: { type: 'boolean', description: 'Plain boxes for parts without a model (default true)' } }, required: ['out'] },
    run: async (p, a, ctx) => {
      if (!ctx.writeFile) throw new ToolError('This host cannot write files.');
      const out = str(a.out, 'out');
      if (!/\.(step|stp)$/i.test(out)) throw new ToolError('out must end in .step');
      const name = String(p.doc.meta.projectName ?? '') || p.name.replace(/\.(hpcb|kicad_pcb)$/i, '') || 'board';
      let r;
      try {
        r = await boardStepFile(p.doc, p.engine, p.layers.map((l) => l.name), libOf(ctx), { name, boxes: !(a.boxes === false || a.boxes === 'false') });
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      const data = new TextEncoder().encode(r.text);
      await ctx.writeFile(out, data);
      return { written: out, bytes: data.length, with_model: r.withModel.length, as_box: r.asBox, ...(r.leftOut.length ? { left_out: r.leftOut } : {}), ...(r.warnings.length ? { warnings: r.warnings } : {}) };
    },
  },
  {
    name: 'set_part_model',
    description: 'Choose the 3D model that shows a part in the 3D view and in the STEP file. file: a path in KiCad\'s library ("Package_SO.3dshapes/SOIC-8_3.9x4.9mm_P1.27mm.step") or "project:<name>" for a file kept in the project; "none" shows a plain box, "auto" takes the one that belongs to the footprint. offset [x,y,z] in mm, rotate [x,y,z] in degrees.',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, file: { type: 'string' }, offset: { type: 'array', items: { type: 'number' } }, rotate: { type: 'array', items: { type: 'number' } } }, required: ['ref', 'file'] },
    run: async (p, a, ctx) => {
      const ref = str(a.ref, 'ref');
      const el = [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === ref);
      if (!el) throw new ToolError(`No part ${ref} on the board`);
      const given = str(a.file, 'file');
      const v3 = (v: unknown, k: string): Vec3 | undefined => {
        if (v === undefined) return undefined;
        const l = (Array.isArray(v) ? v : String(v).split(',')).map(Number);
        if (l.length !== 3 || l.some((x) => !Number.isFinite(x))) throw new ToolError(`${k} must be three numbers`);
        return l as Vec3;
      };
      const [offset, rotate] = [v3(a.offset, 'offset'), v3(a.rotate, 'rotate')];
      const file = /^(project:|\$)/.test(given) ? given : KICAD_MODELS + given;
      if (given !== 'none' && given !== 'auto' && !(await readModel(p.doc, libOf(ctx), file))) throw new ToolError(`No 3D model ${given} here.${file.startsWith('project:') ? ` In the project: ${projectModels(p.doc).join(', ') || 'none'}.` : ''}`);
      const value = given === 'auto' ? null : given === 'none' ? [] : [{ file, ...(offset ? { offset } : {}), ...(rotate ? { rotate } : {}) }];
      apply(p, `3D model of ${ref}`, [{ op: 'setData', uid: el.uid, key: 'models', value }]);
      return { ref, models: modelsOf(p.doc.nodes.get(el.uid)!).models };
    },
  },
  {
    name: 'create_part_model',
    description: `LAST RESORT: make a 3D model of a placed part from the sizes in its datasheet, when there is none elsewhere. First look for a ready one: the part's own (compare in the 3D view), search_footprints for the same package in KiCad's library and set_part_model with that name (models have the footprint's name), or the maker's STEP file. Refused while the part has a model that can be read, unless replace: true. Read every size from the package drawing (get_datasheet, or the PDF the user gives) and name the page or figure in source; never guess a size: ask, or leave the part as a box. Sizes in mm.
body: {w (along x), d (along y), h (highest point above the board, the maximum height), standoff (A1), diameter (round body instead of w, d), x, y (middle, when it is not the footprint's), colour}. leads: {kind, span (tip to tip along x), spanY (along y), length (L), width (b), thickness (c), below (pins, below the board top)}; they stand where the footprint has its pads. Kinds: gullwing (SOIC, QFP, SOT), nolead (QFN, DFN, LGA), chip (two end caps), ball (BGA; width = ball diameter), pin (through-hole), none. ep: {w, d} exposed pad. solids: extra shapes for connectors, modules, coils: [{shape: box | cylinder | prism, x, y (middle; y down as in the footprint), z (lowest point above the board), w, d, h, diameter, axis (x, y, z), points (prism outline), colour}]. Colours: ${Object.keys(MODEL_COLOURS).join(', ')}.
The answer lists problems (leads that miss their pads: a size or the footprint is wrong, check both against the drawing) and what was assumed; tell the user both. The model is kept in the project as a STEP file.`,
    mutates: true,
    input: {
      type: 'object',
      properties: {
        ref: { type: 'string' },
        source: { type: 'string', description: 'Datasheet and page or figure, e.g. "TI SLUSC51 p. 34, package RQM"' },
        body: { type: 'object' },
        leads: { type: 'object', description: `{kind: ${LEAD_KINDS.join(' | ')}, span, spanY, length, width, thickness, below}` },
        ep: { type: 'object' },
        solids: { type: 'array', items: { type: 'object' } },
        pin1: { type: 'boolean', description: 'Dot at pin 1 (default: with more than two leads)' },
        name: { type: 'string', description: 'Name of the file (default: part number or value)' },
        refs: { type: 'array', items: { type: 'string' }, description: 'More parts that take the same model' },
        replace: { type: 'boolean' },
      },
      required: ['ref', 'source'],
    },
    run: async (p, a, ctx) => {
      const ref = str(a.ref, 'ref');
      const parts = [ref, ...(Array.isArray(a.refs) ? a.refs.map(String) : [])].filter((r, i, all) => all.indexOf(r) === i).map((r) => {
        const el = [...p.doc.nodes.values()].find((n) => n.type === 'element' && n.name === r);
        if (!el) throw new ToolError(`No part ${r} on the board`);
        return el;
      });
      const el = parts[0]!;
      const lib = libOf(ctx);
      if (a.replace !== true) for (const e of parts) for (const m of modelsOf(e).models) if (await readModel(p.doc, lib, m.file)) throw new ToolError(`${e.name} has a 3D model already (${m.file.replace(/^.*[\\/]/, '')}). Give replace: true only when it is wrong.`);
      const same = parts.find((e) => String(e.props.Footprint ?? '') !== String(el.props.Footprint ?? ''));
      if (same) throw new ToolError(`${same.name} has another footprint than ${ref}: make its model on its own.`);
      const fp = footprintFromElement(p.doc, p.engine, el.uid, p.copper)!;
      const name = (typeof a.name === 'string' && a.name.trim() ? a.name.trim() : String(el.props.MPN || el.props.Value || String(el.props.Footprint ?? '').split(':').pop() || ref)).replace(/\.(step|stp)$/i, '').replace(/[^\w.+-]+/g, '_');
      const obj = (v: unknown, k: string) => {
        if (v === undefined) return undefined;
        if (!v || typeof v !== 'object') throw new ToolError(`${k} must be an object`);
        return v;
      };
      const spec = { name, source: typeof a.source === 'string' ? a.source : '', body: obj(a.body, 'body'), leads: obj(a.leads, 'leads'), ep: obj(a.ep, 'ep'), solids: obj(a.solids, 'solids'), ...(typeof a.pin1 === 'boolean' ? { pin1: a.pin1 } : {}) } as PartModelSpec;
      let made: PartModelResult;
      try {
        made = partModelStep(spec, fp);
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      const { file, ops } = await storeModelOps(`${name}.step`, made.text);
      apply(p, `3D model of ${parts.map((e) => e.name).join(', ')}`, [
        ...ops,
        // The sizes stay with it, so that it can be checked and made again.
        { op: 'setMeta', key: `modelSpec:${name}.step`, value: JSON.parse(JSON.stringify(spec)) as Record<string, unknown> },
        ...parts.map((e): Op => ({ op: 'setData', uid: e.uid, key: 'models', value: [{ file }] })),
      ]);
      const path = modelsOf({ ...el, data: {} }).models.map((m) => kicadModelPath(m.file)).find(Boolean);
      const installed = await lib.getModel('Resistor_SMD.3dshapes/R_0603_1608Metric.step');
      return {
        file, parts: parts.map((e) => e.name), size: made.size, leads: made.leads,
        ...(made.assumed.length ? { assumed: made.assumed } : {}),
        ...(made.problems.length ? { problems: made.problems.slice(0, 12) } : {}),
        ...(!installed && path ? { note: `KiCad's 3D library is not on this computer, so it was not looked at. It may have ${path}.` } : {}),
      };
    },
  },
  {
    name: 'export_board',
    description: 'Print the board: chosen layers as vector PDF or SVG on paper. out: path ending in .pdf, .svg or .zip (SVG files of several pages). layers: e.g. ["F.Cu","F.SilkS"] (default: copper and silkscreen). combine: all layers on one page (default: a page each). scale: "fit" (default) or a number, 1 for 1:1. paper: auto, A4…A0. mirror: bottom (default: pages with only bottom layers are seen from below), all, none. mono: black on white. drill_map: a page with every hole marked by size and the drill list. frame: false leaves out border and title block. outline: false leaves out the board outline.',
    mutates: false,
    input: {
      type: 'object',
      properties: {
        out: { type: 'string', description: 'Path of the .pdf, .svg or .zip to write' },
        layers: { type: 'array', items: { type: 'string' } },
        combine: { type: 'boolean' },
        scale: { type: 'string', description: '"fit" or a number such as 1' },
        paper: { type: 'string', description: 'auto, A4, A3, A2, A1 or A0' },
        mirror: { type: 'string', enum: ['bottom', 'all', 'none'] },
        mono: { type: 'boolean' },
        drill_map: { type: 'boolean' },
        frame: { type: 'boolean' },
        outline: { type: 'boolean' },
      },
      required: ['out'],
    },
    run: async (p, a, ctx) => {
      if (!ctx.writeFile) throw new ToolError('This host cannot write files.');
      const out = str(a.out, 'out');
      if (!/\.(pdf|svg|zip)$/i.test(out)) throw new ToolError('out must end in .pdf, .svg or .zip');
      const on = (v: unknown) => v === true || v === 'true';
      const off = (v: unknown) => v === false || v === 'false';
      const mirror = a.mirror === undefined ? 'bottom' : String(a.mirror);
      if (!['bottom', 'all', 'none'].includes(mirror)) throw new ToolError('mirror must be bottom, all or none');
      const names = p.layers.map((l) => l.name);
      const layers = Array.isArray(a.layers) ? a.layers.map(String) : typeof a.layers === 'string' ? a.layers.split(',').map((l) => l.trim()).filter(Boolean) : defaultPaperLayers(names);
      const scale = a.scale === undefined || a.scale === 'fit' ? ('fit' as const) : num(a.scale, 'scale');
      const title = p.doc.meta.projectName ? String(p.doc.meta.projectName) : p.name.replace(/\.(hpcb|kicad_pcb)$/i, '');
      let pages: SheetDrawing[];
      try {
        pages = boardPages(p.doc, p.engine, names, { layers, scale, mirror: mirror as 'bottom' | 'all' | 'none', combine: on(a.combine), mono: on(a.mono), drillMap: on(a.drill_map), frame: !off(a.frame), outline: !off(a.outline), project: title, ...(typeof a.paper === 'string' ? { paper: a.paper } : {}) });
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      const info = { pages: pages.map((d) => d.name), paper: pages[0]!.page };
      if (/\.pdf$/i.test(out)) {
        const pdf = drawingsToPdf(pages, { title });
        await ctx.writeFile(out, pdf);
        return { written: out, bytes: pdf.length, ...info };
      }
      const file = (d: SheetDrawing, i: number) => `${(title || 'board').replace(/[^\w.-]+/g, '_')}-${i + 1}-${d.name.replace(/[^\w.-]+/g, '_')}.svg`;
      if (/\.zip$/i.test(out)) {
        const data = zip(pages.map((d, i) => ({ name: file(d, i), data: drawingToSvg(d) })));
        await ctx.writeFile(out, data);
        return { written: out, bytes: data.length, files: pages.map(file), ...info };
      }
      const written: string[] = [];
      for (const [i, d] of pages.entries()) {
        const path = pages.length === 1 ? out : out.replace(/\.svg$/i, `-${i + 1}.svg`);
        await ctx.writeFile(path, drawingToSvg(d));
        written.push(path);
      }
      return { written, ...info };
    },
  },
  // ---------------------------------------------------------------- library & parts
  {
    name: 'search_parts',
    description: 'Search the part library: this project\'s parts, generic parametric parts (generic:resistor, generic:ic?pins=16…), and the installed KiCad symbol libraries when available. Returns ids for get_part / place_part.',
    mutates: false,
    input: { type: 'object', properties: { query: { type: 'string', description: 'Words to match, e.g. "ldo 3.3", "esp32-c3", "mosfet n-channel sot-23"' }, limit: { type: 'number' } }, required: ['query'] },
    run: async (p, a, ctx) => libOf(ctx).searchParts(p.doc, String(a.query ?? ''), optNum(a.limit, 'limit') ?? 20),
  },
  {
    name: 'get_part',
    description: 'Details of a part: pins per unit, default footprint, properties (MPN, datasheet) and supplier offers. id: a library id from search_parts, or the reference of a placed component (U1, R3) for the part behind it.',
    mutates: false,
    input: { type: 'object', properties: { id: { type: 'string', description: 'Library id (kicad:Lib:Name, generic:resistor …) or a component reference such as U1' } }, required: ['id'] },
    run: async (p, a, ctx) => {
      const id = str(a.id, 'id').trim();
      const lib = libOf(ctx);
      const pinText = (x: { number: string; name?: string; type: string }) => `${x.number}${x.name && x.name !== '~' ? ` ${x.name}` : ''} (${x.type})`;
      let part = await lib.getPart(p.doc, id);
      let placed: Record<string, unknown> | undefined;
      if (!part) {
        // A component reference: answer with the library part behind it, or with what the placed symbol holds.
        const syms = [...p.doc.nodes.values()].filter((n) => n.type === 'symbol' && String(n.props.ref ?? '').toUpperCase() === id.toUpperCase());
        const elem = [...p.doc.nodes.values()].find((n) => n.type === 'element' && (n.props.ref === id || n.name === id));
        if (!syms.length && !elem) throw new ToolError(`No part or component "${id}". Use search_parts for library parts, or a component reference such as U1.`);
        const sp = syms[0]?.props ?? {};
        const ref = String(sp.ref ?? elem?.props.ref ?? elem?.name ?? id);
        const libId = typeof sp.libId === 'string' ? sp.libId : '';
        for (const c of [sp.partId, libId && `kicad:${libId}`, libId]) {
          if (typeof c === 'string' && c && !part) part = await lib.getPart(p.doc, c);
        }
        const footprint = String(sp.Footprint ?? elem?.props.Footprint ?? elem?.props.footprint ?? '') || undefined;
        const value = String(sp.Value ?? elem?.props.Value ?? elem?.props.value ?? '') || undefined;
        placed = { ref, ...(value ? { value } : {}), ...(footprint ? { footprint } : {}), ...(libId ? { libId } : {}) };
        if (!part) {
          const skip = new Set(['ref', 'Value', 'Footprint', 'libId', 'partId', 'unit', 'element']);
          const properties: Record<string, string> = {};
          for (const [k, v] of Object.entries(sp)) if (!skip.has(k) && (typeof v === 'string' || typeof v === 'number') && String(v) !== '') properties[k] = String(v);
          const units = [...syms]
            .sort((x, y) => Number(x.props.unit ?? 1) - Number(y.props.unit ?? 1))
            .map((s) => ({
              unit: Number(s.props.unit ?? 1),
              pins: s.children
                .map((c) => p.doc.nodes.get(c))
                .filter((n): n is DocNode => n?.type === 'pin')
                .map((n) => pinText({ number: String(n.props.number ?? n.name), name: String(n.props.pinName ?? ''), type: String(n.props.pinType ?? 'unspecified') })),
            }));
          return {
            placed,
            note: `${ref} has no library part in the available libraries${libId ? ` (its symbol is ${libId})` : ''}; these are the pins and properties of the placed symbol.`,
            name: libId.split(':').pop() || ref, value, footprint, properties, units,
          };
        }
      }
      return {
        ...(placed ? { placed } : {}),
        id: part.id, name: part.name, description: part.description, prefix: part.prefix, value: part.value, footprint: part.footprint, footprints: part.footprints, properties: part.properties, offers: part.offers,
        units: part.units.map((u, i) => ({ unit: i + 1, pins: u.pins.map(pinText) })),
      };
    },
  },
  {
    name: 'create_symbol',
    description: 'Create (or update) a symbol for a part that has no library symbol, from its pin table, e.g. pasted from the datasheet. pins: text with one pin per line ("number name type", tab / comma separated, a header line is fine), or pin_list: a list of {number, name, type, side, unit, signal} (signal: the class of the pin for the layout rules, e.g. rf, switching, high-speed; see set_pin_signal). Types: input, output, bidirectional, passive, power_in, power_out, open_collector, no_connect … (datasheet words I, O, I/O, P, G, OD also work; missing types are guessed from the names). layout: auto (default: supplies top, grounds bottom, inputs left, outputs right), package (pin order around the package) or table (the side of each pin). power_unit=true puts the power pins in a unit of their own; a unit column (A, B …) splits gates. The part is stored in the project; place it with place_part using the returned id. Calling again with the same name updates the part and every placed copy.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        pins: { type: 'string', description: 'Pin table text, one pin per line' },
        pin_list: { type: 'array', items: { type: 'object' }, description: 'Instead of pins: a list of {number, name, type, side, unit, signal}' },
        layout: { type: 'string', enum: ['auto', 'package', 'table'] },
        order: { type: 'string', enum: ['table', 'number', 'name'], description: 'Order of pins along a side (default: as in the table)' },
        power_unit: { type: 'boolean' },
        prefix: { type: 'string', description: 'Reference prefix, default U' },
        value: { type: 'string' },
        footprint: { type: 'string' },
        description: { type: 'string' },
        mpn: { type: 'string' },
      },
      required: ['name'],
    },
    run: (p, a) => {
      let rows: PinRow[];
      if (a.pins === undefined && Array.isArray(a.pin_list)) a = { ...a, pins: a.pin_list };
      let skipped: string[] = [];
      if (typeof a.pins === 'string') ({ rows, skipped } = parsePinTable(a.pins));
      else if (Array.isArray(a.pins))
        rows = a.pins.map((x, i) => {
          const o = (x ?? {}) as Record<string, unknown>;
          const number = String(o.number ?? '').trim();
          const name = String(o.name ?? number).trim();
          const side = o.side === undefined ? undefined : String(o.side);
          if (side !== undefined && !(PIN_SIDES as readonly string[]).includes(side)) throw new ToolError(`pins[${i}].side must be left, right, top or bottom`);
          const unit = o.unit === undefined ? undefined : /^(power|pwr)$/i.test(String(o.unit)) ? 0 : parseUnit(String(o.unit), 99);
          const signal = o.signal === undefined || o.signal === '' ? undefined : String(o.signal);
          if (signal !== undefined && !(SIGNAL_CLASSES as readonly string[]).includes(signal)) throw new ToolError(`pins[${i}].signal must be one of ${SIGNAL_CLASSES.join(', ')}`);
          return { number, name, type: pinTypeFrom(String(o.type ?? ''), name), ...(side ? { side: side as PinSide } : {}), ...(unit !== undefined ? { unit } : {}), ...(signal ? { signal } : {}) };
        });
      else throw new ToolError('pins must be a pin table (text) or a list of pins');
      const name = str(a.name, 'name');
      const id = `project:${name.trim().toLowerCase().replace(/[^a-z0-9.+-]+/g, '-').replace(/^-+|-+$/g, '') || 'symbol'}`;
      const old = p.doc.meta[`part:${id}`] as ReturnType<typeof symbolPart> | undefined;
      let def: ReturnType<typeof symbolPart>;
      try {
        def = symbolPart({
          id,
          name,
          rows,
          options: { ...(typeof a.layout === 'string' ? { layout: a.layout as PinLayout } : {}), ...(typeof a.order === 'string' ? { order: a.order as PinOrder } : {}), ...(a.power_unit ? { powerUnit: true } : {}) },
          ...(typeof a.prefix === 'string' ? { prefix: a.prefix } : old ? { prefix: old.prefix } : {}),
          ...(typeof a.value === 'string' ? { value: a.value } : {}),
          ...(typeof a.footprint === 'string' ? { footprint: a.footprint } : old?.footprint ? { footprint: old.footprint } : {}),
          ...(typeof a.description === 'string' ? { description: a.description } : {}),
          ...(typeof a.mpn === 'string' ? { properties: { MPN: a.mpn } } : old?.properties ? { properties: old.properties } : {}),
          version: (old?.version ?? 0) + 1,
        });
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      const upd = updatePlacedSymbolsOps(p.doc, p.engine, def);
      apply(p, old ? `Update symbol ${name}` : `Create symbol ${name}`, [{ op: 'setMeta', key: `part:${id}`, value: def }, ...upd.ops]);
      return {
        id,
        ...(old ? { updated: true, placedCopiesRedrawn: upd.updated } : {}),
        ...(upd.orphans.length ? { warning: `These placed units no longer exist in the symbol: ${upd.orphans.join(', ')}` } : {}),
        units: def.units.map((u, i) => ({ unit: unitLabel(def, i + 1), pins: u.pins.map((q) => `${q.number} ${q.name} (${q.type})`) })),
        ...(skipped.length ? { skippedLines: skipped.slice(0, 10) } : {}),
      };
    },
  },
  {
    name: 'switch_unit',
    description: 'Change which unit of a multi-unit part a placed symbol shows (e.g. turn U1 unit A into unit B, or into the power unit). The symbol keeps its place; its pins change, wires stay where they are. ref: the part; from: the placed unit to change (needed when several are placed); to: the new unit (letter or number). Units already placed cannot be chosen.',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' } }, required: ['ref', 'to'] },
    run: (p, a) => {
      const ref = str(a.ref, 'ref');
      const placed = placedUnits(p.doc, ref);
      if (!placed.size) throw new ToolError(`No part ${ref}`);
      const any = [...placed.values()][0]![0]!;
      const st = unitsOf(p.doc, any);
      if (!st) throw new ToolError(`${ref} is not a multi-unit part (or its part definition is not stored in the project)`);
      let sym: DocNode;
      if (a.from !== undefined) {
        const from = parseUnit(String(a.from), st.def.units.length);
        const hit = placed.get(from)?.[0];
        if (!hit) throw new ToolError(`Unit ${unitLetter(from)} of ${ref} is not placed. Placed: ${[...placed.keys()].map(unitLetter).join(', ')}`);
        sym = hit;
      } else {
        if (placed.size > 1) throw new ToolError(`${ref} has units ${[...placed.keys()].map(unitLetter).join(', ')} placed; say which one with from`);
        sym = any;
      }
      const to = parseUnit(String(a.to), st.def.units.length);
      try {
        apply(p, `Switch ${ref} to unit ${unitLetter(to)}`, switchUnitOps(p.doc, p.engine, sym.uid, to));
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      return unitReport(p, ref);
    },
  },
  {
    name: 'place_unit',
    description: 'Place a unit of a multi-unit part that is not placed yet (e.g. the power unit of an op-amp, or a spare gate), next to its other units or at x, y on a sheet. ERC reports units that were never placed.',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, unit: { type: 'string', description: 'Letter or number, e.g. "B" or "3"' }, x: { type: 'number' }, y: { type: 'number' }, sheet: { type: 'string' } }, required: ['ref', 'unit'] },
    run: (p, a) => {
      const ref = str(a.ref, 'ref');
      const placed = placedUnits(p.doc, ref);
      const any = [...placed.values()][0]?.[0];
      if (!any) throw new ToolError(`No part ${ref}`);
      const st = unitsOf(p.doc, any);
      if (!st) throw new ToolError(`${ref} is not a multi-unit part (or its part definition is not stored in the project)`);
      const unit = parseUnit(String(a.unit), st.def.units.length);
      const sheet = a.sheet !== undefined ? sheetByName(p, a.sheet) : undefined;
      const x = optNum(a.x, 'x');
      const y = optNum(a.y, 'y');
      let r;
      try {
        r = placeUnitOps(p.doc, p.engine, ref, unit, sheet?.uid, x !== undefined && y !== undefined ? { x, y } : undefined);
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      apply(p, `Place unit ${unitLetter(unit)} of ${ref}`, r.ops);
      const pins = p.doc.nodes.get(r.uid)!.children.map((c) => p.doc.nodes.get(c)!).filter((n) => n.type === 'pin').map((pin) => {
        const pt = pinPoint(p.doc, p.engine, pin)!;
        return { pin: `${ref}.${pin.props.number}`, name: pin.props.pinName, at: { x: +pt.x.toFixed(2), y: +pt.y.toFixed(2) } };
      });
      return { ...unitReport(p, ref), pins };
    },
  },
  {
    name: 'search_footprints',
    description: 'Search footprints: generic parametric ones (chip-0603, sot-23-5, soic-8, tssop-20, qfn-32-5x5-p0.5-ep3.5, dip-8, header-1x04-p2.54, terminal-1x02-p5.08, hole-m3…), project footprints, and installed KiCad footprint libraries ("Lib:Name").',
    mutates: false,
    input: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' } }, required: ['query'] },
    run: async (p, a, ctx) => libOf(ctx).searchFootprints(p.doc, String(a.query ?? ''), optNum(a.limit, 'limit') ?? 30),
  },
  {
    name: 'place_part',
    description: 'Place a library part (id from search_parts) on a schematic sheet. Multi-unit parts get every unit side by side, or only the units you list (units: "A" or "A,C"; place the rest later with place_unit, e.g. on another sheet). The part (and its footprint) is copied into the project. Then wire it and call update_pcb.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Part id, e.g. "kicad:Regulator_Linear:AMS1117-3.3" or "generic:capacitor?value=10u&package=chip-0805"' },
        x: { type: 'number' },
        y: { type: 'number' },
        value: { type: 'string' },
        ref: { type: 'string' },
        footprint: { type: 'string', description: 'Override the part\'s default footprint' },
        sheet: { type: 'string' },
        units: { type: 'string', description: 'Multi-unit parts: which units to place, e.g. "A" or "A,B" (default: all)' },
      },
      required: ['id', 'x', 'y'],
    },
    run: async (p, a, ctx) => {
      const lib = libOf(ctx);
      const part = await lib.getPart(p.doc, str(a.id, 'id'));
      if (!part) throw new ToolError(`No part "${a.id}". Use search_parts.`);
      const chosen = typeof a.footprint === 'string' && a.footprint.trim() ? a.footprint.trim() : part.footprint;
      const fp = chosen ? await lib.getFootprint(p.doc, chosen) : null;
      const use = chosen ? { ...part, footprint: chosen } : part;
      const ref = typeof a.ref === 'string' && a.ref.trim() ? a.ref.trim() : undefined;
      if (ref && resolveTargets(p, ref).length) throw new ToolError(`Reference ${ref} is already used`);
      const g = schematicGrid(p.doc).wire;
      const sheet = sheetByName(p, a.sheet);
      const placed = placePartOps(p.doc, sheet.uid, use, { x: Math.round(num(a.x, 'x') / g) * g, y: Math.round(num(a.y, 'y') / g) * g }, { ...(ref ? { ref } : {}), ...(typeof a.value === 'string' ? { value: a.value } : {}), ...(typeof a.units === 'string' && a.units.trim() ? { units: a.units.split(/[\s,]+/).filter(Boolean).map((x) => parseUnit(x, part.units.length)) } : {}) });
      apply(p, `Place ${part.name}`, [...storePartOps(p.doc, part, fp ? { ...fp, name: chosen! } : null), ...placed.ops]);
      const pins: { pin: string; name: unknown; at: Vec2 }[] = [];
      for (const uid of placed.uids) {
        for (const c of p.doc.nodes.get(uid)!.children) {
          const pin = p.doc.nodes.get(c)!;
          const pt = pinPoint(p.doc, p.engine, pin)!;
          pins.push({ pin: `${placed.ref}.${pin.props.number}`, name: pin.props.pinName, at: { x: +pt.x.toFixed(2), y: +pt.y.toFixed(2) } });
        }
      }
      const unplaced = part.units.length > 1 ? part.units.map((_, i) => i + 1).filter((u) => !placed.uids.some((x) => Number(p.doc.nodes.get(x)!.props.unit) === u)).map((u) => unitLabel(part, u)) : [];
      return { ref: placed.ref, units: placed.uids.length, ...(unplaced.length ? { notPlacedYet: unplaced } : {}), footprint: chosen ?? null, footprintFound: !!fp, pins };
    },
  },
  {
    name: 'create_footprint',
    description: `Make a footprint from datasheet dimensions when search_footprints has none. family: two-row (SOIC / TSSOP / DIP / headers), four-side (QFP / QFN), grid (BGA / LGA), castellated (module with edge pads, ESP-12F style) or pads (a free list). Give the recommended land pattern (pad: {length, width} with rowSpacing / spanX = pad centre to pad centre across the package), or leads: {span, length, width, type: gullwing | nolead | jlead} from the package drawing and the pads are derived (margins toe / heel / side: gullwing 0.35/0.35/0.05, nolead 0.30/0/0, jlead 0.10/0.60/0.05 mm). drill (+ padDiameter) makes through-hole pins. ep: exposed pad {w, h, vias?}; holes: mounting holes [{x, y, drill, pad?}]; body: {w, h}; padSignals: signal class per pad number for the layout rules, e.g. {"1": "rf"}. Pin 1 is top-left, numbering counter-clockwise (two-row: numbering around or zigzag for headers). The footprint is stored in the project; ref assigns it to a part.`,
    mutates: true,
    input: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'e.g. qfn-24-4x4-ep2.6 or esp-12f' },
        family: { type: 'string', enum: ['two-row', 'four-side', 'grid', 'castellated', 'pads'] },
        pins: { type: 'number' },
        pitch: { type: 'number' },
        numbering: { type: 'string', enum: ['around', 'zigzag'] },
        rowSpacing: { type: 'number', description: 'two-row: pad centre to pad centre across the package' },
        spanX: { type: 'number', description: 'four-side: pad centre to pad centre, left to right' },
        spanY: { type: 'number', description: 'four-side: pad centre to pad centre, top to bottom (default spanX)' },
        pinsX: { type: 'number', description: 'four-side: pins on the left (and right) side, when the sides differ' },
        pad: { type: 'object', description: '{length, width, shape?} of one pad (length along the lead)' },
        leads: { type: 'object', description: '{span, length, width, type?} from the package drawing (maximum values)' },
        leadsY: { type: 'object', description: 'four-side: leads of the top / bottom sides when they differ' },
        drill: { type: 'number' },
        padDiameter: { type: 'number' },
        rows: { type: 'number' },
        cols: { type: 'number' },
        ball: { type: 'number', description: 'grid: pad diameter' },
        shape: { type: 'string', enum: ['circle', 'rect'] },
        skip: { type: 'array', items: { type: 'string' }, description: 'grid: positions without a ball, e.g. ["A1"]' },
        left: { type: 'number' },
        right: { type: 'number' },
        bottom: { type: 'number' },
        top: { type: 'number' },
        leftStart: { type: 'number', description: 'castellated: centre of pad 1 below the body top (default: column centred)' },
        bottomStart: { type: 'number', description: 'castellated: centre of the first bottom pad from the body left (default: row centred)' },
        outside: { type: 'number', description: 'castellated: how far each pad reaches beyond the body edge (default half its length)' },
        pads: { type: 'array', items: { type: 'object' }, description: 'pads family: [{number, x, y, w, h, shape?, drill?, rot?}]' },
        body: { type: 'object', description: '{w, h} package body' },
        ep: { type: 'object', description: 'exposed pad {w, h, x?, y?, number?, vias?: {drill, rows, cols, pitch}}' },
        holes: { type: 'array', items: { type: 'object' }, description: 'mounting holes [{x, y, drill, pad?}]' },
        courtyard: { type: 'number' },
        description: { type: 'string' },
        ref: { type: 'string', description: 'Assign the new footprint to this part' },
      },
      required: ['name', 'family'],
    },
    run: async (p, a, ctx) => {
      const { ref, ...params } = a;
      let fp: FootprintSpec;
      try {
        fp = generateFootprint(params as unknown as FootprintParams);
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      if (genericFootprint(fp.name)) throw new ToolError(`"${fp.name}" is the name of a generic footprint; choose another name`);
      // Replacing one that verified parts use: a person has to look at them again (A10, K8).
      const saved = saveFootprintOps(p.doc, p.engine, fp, { copper: p.copper });
      apply(p, `Footprint ${fp.name}`, saved.ops);
      const out: Record<string, unknown> = {
        footprint: fp.name,
        ...(saved.proposed.length ? { backToProposed: saved.proposed } : {}),
        description: fp.description,
        pads: fp.pads.filter((q) => q.number !== '').map((q) => `${q.number} @ ${q.at.x},${q.at.y} ${q.size.x}×${q.size.y}${q.drill !== undefined ? ` drill ${typeof q.drill === 'number' ? q.drill : `${q.drill.x}×${q.drill.y}`}` : ''}`),
      };
      if (typeof ref === 'string' && ref.trim()) out.assigned = await runTool(p, 'assign_footprint', { ref: ref.trim(), footprint: fp.name }, ctx);
      return out;
    },
  },
  {
    name: 'assign_footprint',
    description: 'Choose the footprint of a part (generic name like "chip-0805", a project footprint, or an installed KiCad "Lib:Name"). Updates the schematic and, unless update=false, rebuilds the board component in place.',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, footprint: { type: 'string' }, update: { type: 'boolean' } }, required: ['ref', 'footprint'] },
    run: async (p, a, ctx) => {
      const ref = str(a.ref, 'ref');
      const name = str(a.footprint, 'footprint');
      const fp = await libOf(ctx).getFootprint(p.doc, name);
      if (!fp) throw new ToolError(`Footprint "${name}" not found. Use search_footprints.`);
      const ops = setPartPropsOps(p.doc, ref, { Footprint: name });
      if (!ops.length && !resolveTargets(p, ref).length) throw new ToolError(`No part ${ref}`);
      if (fp.source !== 'generic' && !p.doc.meta[fpKey(name)]) ops.unshift({ op: 'setMeta', key: fpKey(name), value: { ...fp, name } });
      const hasSymbol = [...p.doc.nodes.values()].some((n) => n.type === 'symbol' && String(n.props.ref ?? n.name) === ref);
      apply(p, `Footprint ${ref} → ${name}`, ops.filter((o) => !(o.op === 'setProp' && p.doc.nodes.get(o.uid)?.type === 'element' && hasSymbol)));
      const out: Record<string, unknown> = { ref, footprint: name, pads: fp.pads.length };
      // Pin ↔ pad check (S20) right away, so a wrong footprint shows up before routing.
      const check = pinPadCheck(p.doc, { ref, resolve: (n) => (n === name ? fp : null) }).flatMap(describePinPad);
      out.pinPad = check.length ? check : 'every symbol pin has a pad and every pad a pin';
      if (a.update !== false && hasSymbol) out.update = await syncPcb(p, ctx);
      return out;
    },
  },
  {
    name: 'compare_library',
    description: 'Placed parts whose footprint or 3D model differs from their library part (the project\'s own footprint of that name, else the generic one, else the installed KiCad library), and what differs: pads, holes, drawings by layer, keep-out areas, 3D model. refs: only these parts. Changes nothing.',
    mutates: false,
    input: { type: 'object', properties: { refs: { type: 'array', items: { type: 'string' } } } },
    run: async (p, a, ctx) => {
      const { parts, resolve } = await libraryParts(p, a.refs, ctx);
      const found = parts.map((el) => ({ el, fp: resolve(String(el.props.Footprint ?? '')) }));
      const differ = found.flatMap(({ el, fp }) => (fp ? [placedDifference(p.doc, p.engine, el.uid, fp, p.copper)!] : [])).filter((d) => d.changes.length);
      const unknown = found.filter((x) => !x.fp).map(({ el }) => `${el.name} (${String(el.props.Footprint ?? '') || 'no footprint'})`);
      return { compared: found.length - unknown.length, differ: differ.map((d) => ({ ref: d.ref, footprint: d.footprint, changes: d.changes, ...(d.locked ? { locked: true } : {}) })), ...(unknown.length ? { notInLibrary: unknown } : {}) };
    },
  },
  {
    name: 'update_from_library',
    description: 'Give the named placed parts the footprint (and 3D model) their library part has now; compare_library lists what would change. Place, side, lock, group, nets, rules of single pads, traces and where reference and value stand are kept; a 3D model chosen by hand is kept. One undo step; run_drc afterwards, since traces do not follow a pad that changed its place. Verified parts whose pads change go back to "proposed" for a person to look at.',
    mutates: true,
    input: { type: 'object', properties: { refs: { type: 'array', items: { type: 'string' }, description: 'The parts to update, e.g. ["R1", "U2"]' } }, required: ['refs'] },
    run: async (p, a, ctx) => {
      const { parts, resolve } = await libraryParts(p, a.refs, ctx);
      const unknown = parts.filter((el) => !resolve(String(el.props.Footprint ?? ''))).map((el) => el.name);
      const nl = netlistOf(p.doc, p.engine);
      const nets = new Set([...p.doc.nodes.values()].filter((n) => n.type === 'net').map((n) => n.name));
      const r = updateFromLibraryOps(p.doc, p.engine, parts.map((el) => el.uid), resolve, {
        copper: p.copper,
        netOf: (ref, pad) => {
          const net = nl.byPin.get(`${ref}.${pad}`);
          return net && nets.has(net) ? net : null;
        },
      });
      if (r.refs.length) {
        const key = newUid('lib');
        apply(p, 'Update from library', r.ops, key);
        if (poursFilled(p)) apply(p, 'Refill pours', refillOps(p.doc, p.engine, p.copper).ops, key);
        p.history.seal();
      }
      return { updated: r.refs, ...(unknown.length ? { notInLibrary: unknown } : {}), ...(r.proposed.length ? { backToProposed: r.proposed } : {}) };
    },
  },
  {
    name: 'set_part_info',
    description: 'Set sourcing properties of a part on both schematic and board: mpn, manufacturer, datasheet (its address), datasheet_sha256 (the copy kept by the datasheets plugin), lcsc, mouser (Mouser part number), value, dnp (do not populate: left out of BOM and placement), exclude_from_bom, exclude_from_placement, mechanical_pads (pads that need no pin, for the pin ↔ pad check). rename gives the part a new reference (schematic units and board component together).',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, mpn: { type: 'string' }, manufacturer: { type: 'string' }, datasheet: { type: 'string' }, datasheet_sha256: { type: 'string', description: 'SHA-256 of the datasheet stored for this project (get_datasheet)' }, lcsc: { type: 'string' }, mouser: { type: 'string', description: 'Mouser part number' }, value: { type: 'string' }, dnp: { type: 'boolean' }, exclude_from_bom: { type: 'boolean' }, exclude_from_placement: { type: 'boolean', description: 'Not in the pick-and-place file, e.g. soldered by hand' }, rename: { type: 'string', description: 'New reference, e.g. R12' }, mechanical_pads: { type: 'string', description: 'Footprint pads that need no symbol pin (mounting tabs, unused exposed pad, no-connect pads), e.g. "MP1, MP2, 25"' } }, required: ['ref'] },
    run: (p, a) => {
      const ref = str(a.ref, 'ref');
      if (typeof a.datasheet_sha256 === 'string' && a.datasheet_sha256.trim() && !/^[0-9a-f]{64}$/i.test(a.datasheet_sha256.trim())) throw new ToolError('datasheet_sha256 must be the 64-character SHA-256 that get_datasheet returned.');
      const map: Record<string, string> = { mpn: 'MPN', manufacturer: 'Manufacturer', datasheet: 'Datasheet', datasheet_sha256: 'DatasheetSha256', lcsc: 'LCSC', mouser: 'Mouser', value: 'Value', mechanical_pads: 'MechanicalPads' };
      const props: Record<string, string | null> = {};
      for (const [k, key] of Object.entries(map)) if (typeof a[k] === 'string') props[key] = (a[k] as string).trim() || null;
      // A new MPN brings its own review status (A10), or none.
      if (typeof a.mpn === 'string') props.Verification = a.mpn.trim() ? verificationFor(p.doc, a.mpn.trim()) : null;
      const ops = setPartPropsOps(p.doc, ref, props);
      const marks = Object.entries({ dnp: 'dnp', exclude_from_bom: 'exclude_from_bom', exclude_from_placement: 'exclude_from_pos_files' } as const).filter(([k]) => typeof a[k] === 'boolean');
      for (const [k, prop] of marks) ops.push(...setPartMarkOps(p.doc, ref, prop, a[k] as boolean));
      if (!resolveTargets(p, ref).length) throw new ToolError(`No part ${ref}`);
      if (typeof a.rename === 'string' && a.rename.trim() && a.rename.trim() !== ref) {
        try {
          ops.push(...renameRefOps(p.doc, ref, a.rename));
        } catch (e) {
          throw new ToolError((e as Error).message);
        }
      }
      apply(p, `Part info ${ref}`, ops);
      return { ref: typeof a.rename === 'string' && a.rename.trim() ? a.rename.trim() : ref, set: props, ...Object.fromEntries(marks.map(([k]) => [k, a[k]])) };
    },
  },
  {
    name: 'find_text',
    description: 'Find a text in the schematic (references, values, properties, labels and power ports, pin names, notes, titles, on every sheet) and on the board (parts, nets, texts). Returns where each one is.',
    mutates: false,
    input: { type: 'object', properties: { text: { type: 'string' }, kinds: { type: 'array', items: { type: 'string', enum: FIND_KINDS.map((k) => k.kind) }, description: 'Only these (default: all)' }, whole: { type: 'boolean', description: 'The whole text, not a part of it' }, match_case: { type: 'boolean' } }, required: ['text'] },
    run: (p, a) => {
      const o = { whole: a.whole === true, matchCase: a.match_case === true, ...(Array.isArray(a.kinds) ? { kinds: a.kinds.map(String) as FindKind[] } : {}) };
      const q = str(a.text, 'text');
      const all = [...findInSchematic(p.doc, p.engine, q, o), ...findOnBoard(p.doc, p.engine, q, o)];
      return { found: all.length, hits: all.slice(0, 200).map((x) => ({ kind: x.kind, text: x.text, of: x.what, ...(x.sheetName ? { sheet: x.sheetName } : {}), at: { x: +x.at.x.toFixed(2), y: +x.at.y.toFixed(2) } })) };
    },
  },
  {
    name: 'replace_text',
    description: 'Replace a text in labels and power ports, values, properties, notes and titles of the schematic, on every sheet, in one undo step. When renaming labels would join nets or split one, nothing is changed and the nets are named; repeat with allow_net_changes=true only when that is wanted. dry_run lists the changes. The board follows with update_pcb (nets) at once for values and properties.',
    mutates: true,
    input: { type: 'object', properties: { find: { type: 'string' }, replace: { type: 'string' }, kinds: { type: 'array', items: { type: 'string', enum: ['label', 'value', 'property', 'note', 'title'] }, description: 'Only these (default: all five)' }, sheet: { type: 'string', description: 'Only on this sheet (its name)' }, whole: { type: 'boolean', description: 'The whole text, not a part of it' }, match_case: { type: 'boolean' }, dry_run: { type: 'boolean' }, allow_net_changes: { type: 'boolean' } }, required: ['find', 'replace'] },
    run: async (p, a, ctx) => {
      const kinds = (Array.isArray(a.kinds) ? a.kinds.map(String) : ['label', 'value', 'property', 'note', 'title']).filter((k) => !['reference', 'pin'].includes(k)) as FindKind[];
      const o = { whole: a.whole === true, matchCase: a.match_case === true, kinds };
      const q = str(a.find, 'find');
      const to = String(a.replace ?? '');
      const hits = findInSchematic(p.doc, p.engine, q, o).filter((x) => typeof a.sheet !== 'string' || !a.sheet || x.sheetName === a.sheet);
      const wanted = footprintsIn(replacedParts(p.doc, hits, q, to, o));
      const resolveFootprint = await libOf(ctx).resolver(p.doc, wanted);
      let plan;
      try {
        plan = planReplace(p.doc, p.engine, hits, q, to, o, { resolveFootprint, copper: p.copper, netlist: wanted.length ? extractNetlist(p.doc, p.engine) : null });
      } catch (e) {
        throw new ToolError(`${(e as Error).message} Nothing was changed.`);
      }
      const effects = plan.effects.map(describeEffect);
      const out = { changes: plan.changes.slice(0, 200).map((c) => ({ kind: c.hit.kind, of: c.hit.what, sheet: c.hit.sheetName, from: c.hit.text, to: c.to })), count: plan.changes.length, ...(effects.length ? { netChanges: effects } : {}) };
      if (a.dry_run === true || !plan.ops.length) return { applied: false, ...out };
      if (effects.length && a.allow_net_changes !== true) throw new ToolError(`Nothing was changed: this ${effects.slice(0, 6).join('; ')}${effects.length > 6 ? ' …' : ''}. Repeat with allow_net_changes=true if that is wanted.`);
      apply(p, `Replace ${q} with ${to}`, plan.ops);
      return { applied: true, ...out };
    },
  },
  {
    name: 'edit_parts',
    description: 'Change properties of many parts at once, on schematic and board together, in one undo step: value, footprint (rebuilt in place, traces stay), MPN, manufacturer, marks (dnp, exclude_from_bom, exclude_from_pos_files: "yes" or ""), any other property, or the reference (two parts can swap theirs). changes: [{"refs": ["R1","R2"], "set": {"Value": "10k", "Footprint": "chip-0603"}}]; an empty text clears a property. Or csv: a table with a Reference column and one column per property. Nothing is changed when one of the changes cannot be made.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        changes: { type: 'array', items: { type: 'object', properties: { refs: { type: 'array', items: { type: 'string' } }, set: { type: 'object', description: 'Property → new text' } }, required: ['refs', 'set'] } },
        csv: { type: 'string', description: 'CSV or TSV text with a Reference column, instead of changes' },
      },
    },
    run: async (p, a, ctx) => {
      const { rows, columns } = partTable(p.doc);
      const edits: PartEdit[] = [];
      let ignored: string[] = [];
      const unknown: string[] = [];
      if (typeof a.csv === 'string' && a.csv.trim()) {
        const cells = readCsv(a.csv);
        if (!cells[0]?.some((c) => /^ref/i.test(c) || /^designators?$/i.test(c))) throw new ToolError('The table needs a Reference column.');
        const r = editsByHeader(rows, columns, cells);
        edits.push(...r.edits);
        unknown.push(...r.unknown);
        ignored = r.ignored;
      } else {
        for (const c of Array.isArray(a.changes) ? (a.changes as Record<string, unknown>[]) : []) {
          const refs = Array.isArray(c.refs) ? c.refs.map(String) : typeof c.refs === 'string' ? c.refs.split(/[\s,;]+/).filter(Boolean) : [];
          if (!refs.length || !c.set || typeof c.set !== 'object') throw new ToolError('Each change needs refs and set.');
          for (const ref of refs) {
            const found = rows.filter((r) => r.ref === ref);
            if (!found.length) unknown.push(ref);
            for (const row of found)
              for (const [k, v] of Object.entries(c.set)) {
                const col = columns.find((x) => x.key.toLowerCase() === k.toLowerCase() || x.title.toLowerCase() === k.toLowerCase());
                edits.push({ row, key: col?.key ?? k, value: v === true ? 'yes' : v === false || v === null || v === undefined ? '' : String(v) });
              }
          }
        }
        if (!edits.length && !unknown.length) throw new ToolError('Give changes or csv.');
      }
      if (unknown.length) throw new ToolError(`No part ${[...new Set(unknown)].slice(0, 12).join(', ')}. Nothing was changed.`);
      const wanted = footprintsIn(edits);
      const resolveFootprint = await libOf(ctx).resolver(p.doc, wanted);
      try {
        const r = partEditOps(p.doc, edits, { resolveFootprint, copper: p.copper, netlist: wanted.length ? extractNetlist(p.doc, p.engine) : null });
        apply(p, `Edit ${r.parts.length} part${r.parts.length === 1 ? '' : 's'}`, r.ops);
        return { parts: r.parts, changed: r.changed, ...(ignored.length ? { columnsLeftAlone: ignored } : {}) };
      } catch (e) {
        throw new ToolError(`${(e as Error).message} Nothing was changed.`);
      }
    },
  },
  {
    name: 'export_parts',
    description: 'Write the table of parts as CSV: one line per part with its reference and every property. out: path ending in .csv.',
    mutates: false,
    input: { type: 'object', properties: { out: { type: 'string', description: 'Path of the .csv to write' } }, required: ['out'] },
    run: async (p, a, ctx) => {
      if (!ctx.writeFile) throw new ToolError('This host cannot write files.');
      const out = str(a.out, 'out');
      const { rows, columns } = partTable(p.doc);
      await ctx.writeFile(out, writeCells(columns, rows));
      return { written: out, parts: rows.length, columns: columns.map((c) => c.title) };
    },
  },
  {
    name: 'propose_parts',
    description:
      'Propose parts for one part of the design (a reference already placed, e.g. U1) from find_candidates: up to six candidates with their key values, price at the quantity, stock, lifecycle and datasheet, your recommendation and its reason, and for each other one why you did not take it. The user sees them as a comparison card. Under Automatic or Full, your recommendation is chosen at once when it is within the project\'s limits (budget per part, least stock, lifecycle, packages, distributors) and every need is checked; otherwise the user picks on the card: then end your reply. The choice sets MPN, manufacturer, datasheet and the distributor part number and is kept in the project with the candidates.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'The part these candidates are for, e.g. U1' },
        block: { type: 'string', description: 'What it is for, e.g. "3.3 V LDO regulator"' },
        quantity: { type: 'number', description: 'Parts in all (per board × boards), the quantity prices are at' },
        candidates: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              mpn: { type: 'string' },
              manufacturer: { type: 'string' },
              package: { type: 'string' },
              values: { type: 'object', description: 'Key values as checked, e.g. {"Output voltage": "3.3 V", "Output current": "500 mA"}' },
              unchecked: { type: 'array', items: { type: 'string' }, description: 'Needs not checked yet' },
              unit_price: { type: 'number' },
              currency: { type: 'string' },
              stock: { type: 'number' },
              lifecycle: { type: 'string' },
              datasheet: { type: 'string', description: 'Datasheet address' },
              datasheet_trust: { type: 'string', description: 'manufacturer, distributor, unverified' },
              product_url: { type: 'string' },
              distributor: { type: 'string', description: 'e.g. Mouser' },
              distributor_pn: { type: 'string', description: "The distributor's part number" },
              not_taken: { type: 'string', description: 'Why you did not take it (all but the recommendation)' },
            },
            required: ['mpn', 'manufacturer'],
          },
        },
        recommended: { type: 'string', description: 'MPN of your recommendation' },
        reason: { type: 'string', description: 'Why you recommend it' },
      },
      required: ['ref', 'block', 'candidates', 'recommended', 'reason'],
    },
    run: (p, a) => {
      const ref = str(a.ref, 'ref');
      if (!resolveTargets(p, ref).length) throw new ToolError(`No part ${ref}: place it first (add_part or place_part), then propose its candidates.`);
      const raw = Array.isArray(a.candidates) ? (a.candidates as Record<string, unknown>[]) : [];
      if (!raw.length || raw.length > 6) throw new ToolError('Give 1 to 6 candidates.');
      const t = (v: unknown, n = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);
      const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
      const list = raw.map((c, i) => {
        const mpn = t(c.mpn, 80);
        if (!mpn) throw new ToolError(`Candidate ${i + 1} has no mpn.`);
        const values = c.values && typeof c.values === 'object' ? Object.fromEntries(Object.entries(c.values as Record<string, unknown>).slice(0, 8).map(([k, v]) => [k.slice(0, 40), String(v).slice(0, 60)])) : undefined;
        const unchecked = Array.isArray(c.unchecked) ? c.unchecked.map((x) => String(x).slice(0, 120)).slice(0, 8) : undefined;
        const cand: ChoiceCandidate = {
          mpn,
          manufacturer: t(c.manufacturer, 80) ?? '',
          ...(t(c.package, 40) ? { package: t(c.package, 40)! } : {}),
          ...(values && Object.keys(values).length ? { values } : {}),
          ...(unchecked?.length ? { unchecked } : {}),
          ...(t(c.lifecycle, 40) ? { lifecycle: t(c.lifecycle, 40)! } : {}),
          ...(t(c.datasheet, 500) ? { datasheet: t(c.datasheet, 500)! } : {}),
          ...(t(c.datasheet_trust, 20) ? { datasheetTrust: t(c.datasheet_trust, 20)! } : {}),
          ...(t(c.product_url, 500) ? { productUrl: t(c.product_url, 500)! } : {}),
          ...(t(c.distributor, 40) ? { distributor: t(c.distributor, 40)! } : {}),
          ...(t(c.distributor_pn, 80) ? { distributorPn: t(c.distributor_pn, 80)! } : {}),
          ...(t(c.not_taken) ? { notTaken: t(c.not_taken)! } : {}),
        };
        const offer: ChoiceOffer = { ...(num(c.unit_price) !== undefined ? { unitPrice: num(c.unit_price)! } : {}), ...(t(c.currency, 8) ? { currency: t(c.currency, 8)! } : {}), ...(num(c.stock) !== undefined ? { stock: num(c.stock)! } : {}) };
        return { cand, offer };
      });
      if (new Set(list.map((x) => x.cand.mpn)).size !== list.length) throw new ToolError('Each candidate once.');
      const recommended = str(a.recommended, 'recommended');
      const rec0 = list.find((x) => x.cand.mpn === recommended);
      if (!rec0) throw new ToolError(`The recommendation ${recommended} is not one of the candidates.`);
      const missing = list.filter((x) => x !== rec0 && !x.cand.notTaken).map((x) => x.cand.mpn);
      if (missing.length) throw new ToolError(`Say why you did not take ${missing.join(', ')} (not_taken).`);
      const l = limitsOf(p.doc);
      const quantity = Math.max(1, Math.round(optNum(a.quantity, 'quantity') ?? (l.boards ?? 1)));
      const breaks = limitBreaks({ ...rec0.cand, ...rec0.offer }, l, quantity);
      const record: PartChoice = { ref, block: str(a.block, 'block').slice(0, 120), quantity, candidates: list.map((x) => x.cand), recommended, reason: str(a.reason, 'reason').slice(0, 500), state: 'proposed', at: new Date().toISOString(), ...(breaks.length ? { breaks } : {}) };
      const auto = l.autonomy !== 'ask' && !breaks.length;
      // Prices and stock go back to the conversation (the card) only; the project keeps the rest.
      const shown = list.map((x) => ({ ...x.cand, ...x.offer }));
      if (auto) {
        apply(p, `Part ${ref}: ${recommended} (chosen by the agent)`, chooseOps(p.doc, record, recommended, 'agent'));
        return { state: 'chosen', by: 'agent', ref, block: record.block, quantity, chosen: recommended, recommended, reason: record.reason, candidates: shown, note: `Chosen: ${recommended} for ${ref}. Say so in your reply with the reason; the user can pick another on the card.` };
      }
      apply(p, `Part ${ref}: candidates proposed`, [{ op: 'setMeta', key: choiceKey(ref), value: record }]);
      return {
        state: 'proposed',
        ref,
        block: record.block,
        quantity,
        recommended,
        reason: record.reason,
        candidates: shown,
        ...(breaks.length ? { breaks } : {}),
        note: l.autonomy === 'ask' ? 'The project asks the user to pick each part: they see the candidates on a card. End your reply now; their choice comes as the next message.' : `Not chosen automatically (${breaks.join('; ')}): the user picks on the card. End your reply now, saying why.`,
      };
    },
  },
  {
    name: 'find_library_part',
    description: 'For a chosen MPN, the library symbols that match it: exactly, or by family (KiCad names a family with x for the varying characters, e.g. TLV755xxPDBV; or a prefix of the MPN), from the project, the team library and the installed KiCad libraries, with their footprint and whether it fits the package. Check a match\'s pins against the datasheet with check_part_pins before placing it; with no match, build the symbol from the datasheet (create_symbol, create_footprint).',
    mutates: false,
    input: { type: 'object', properties: { mpn: { type: 'string' }, package: { type: 'string', description: 'The package of the chosen part, e.g. SOT-23-5' } }, required: ['mpn'] },
    run: async (p, a, ctx) => {
      const mpn = str(a.mpn, 'mpn');
      const pkg = typeof a.package === 'string' && a.package.trim() ? a.package.trim() : null;
      const lib = libOf(ctx);
      const seen = new Map<string, { id: string; name: string; source: string; mpn?: string; description?: string; footprint?: string; license?: string }>();
      for (const q of familyQueries(mpn)) for (const r of await lib.searchParts(p.doc, q, 60)) if (!seen.has(r.id)) seen.set(r.id, r);
      const order = (src: string) => (src === 'project' ? 0 : src === 'team' ? 1 : src === 'kicad' ? 2 : 3);
      const matches = [...seen.values()]
        .map((r) => ({ r, m: mpnMatch(r.name, mpn) ?? (r.mpn ? mpnMatch(r.mpn, mpn) : null) }))
        .filter((x) => !!x.m)
        .map(({ r, m }) => ({ id: r.id, name: r.name, source: r.source, match: m!, ...(r.description ? { description: r.description } : {}), footprint: r.footprint ?? null, ...(pkg ? { footprintFits: r.footprint ? packageFits(r.footprint, pkg) : null } : {}), ...(r.license ? { license: r.license } : {}) }))
        .sort((x, y) => (x.match === y.match ? 0 : x.match === 'exact' ? -1 : 1) || Number(y.footprintFits === true) - Number(x.footprintFits === true) || order(x.source) - order(y.source))
        .slice(0, 8);
      const footprints = pkg && !matches.some((m) => m.footprintFits) ? (await lib.searchFootprints(p.doc, pkg.replace(/-/g, ' '), 30)).filter((f) => packageFits(f.name, pkg)).slice(0, 5).map((f) => ({ name: f.name, source: f.source })) : [];
      return {
        mpn,
        ...(pkg ? { package: pkg } : {}),
        matches,
        ...(footprints.length ? { footprintsForPackage: footprints } : {}),
        note: matches.length
          ? 'Compare the pins of the match you use with the datasheet (check_part_pins) before placing it; a family symbol covers the variants, so set the MPN after placing.'
          : 'No library symbol matches: build it from the datasheet (create_symbol from its pin table, create_footprint from its land pattern), citing the pages.',
      };
    },
  },
  {
    name: 'check_part_pins',
    description: 'Compare the pins of a library part (id) or a placed part (ref) with the datasheet\'s pin table: same numbers and names (VIN = IN, EP = PAD and other usual synonyms count as the same). For a placed part that matches, it records the check on the part (datasheet page). Use it before placing a library symbol for a chosen MPN, and give the page of the table.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Library id (from find_library_part)' },
        ref: { type: 'string', description: 'Or a placed part, e.g. U1' },
        pins: { type: 'string', description: 'The datasheet pin table, one pin per line: "1 IN", "2 GND" …' },
        pin_list: { type: 'array', items: { type: 'object', properties: { number: { type: 'string' }, name: { type: 'string' } }, required: ['number', 'name'] } },
        page: { type: 'number', description: 'Datasheet page of the pin table' },
        package: { type: 'string', description: 'Package the table is for, when the datasheet has several' },
      },
      required: ['page'],
    },
    run: async (p, a, ctx) => {
      const page = num(a.page, 'page');
      const sheet = Array.isArray(a.pin_list) ? (a.pin_list as { number: unknown; name: unknown }[]).map((x) => ({ number: String(x.number), name: String(x.name) })) : typeof a.pins === 'string' ? parsePinTable(a.pins).rows.map((r) => ({ number: r.number, name: r.name })) : [];
      if (!sheet.length) throw new ToolError('Give the datasheet pin table (pins or pin_list).');
      let lib: { number: string; name: string }[] = [];
      let what = '';
      const ref = typeof a.ref === 'string' && a.ref.trim() ? a.ref.trim() : null;
      if (ref) {
        const syms = [...p.doc.nodes.values()].filter((n) => n.type === 'symbol' && String(n.props.ref ?? n.name) === ref);
        if (!syms.length) throw new ToolError(`No part ${ref}`);
        lib = syms.flatMap((s) => s.children.map((c) => p.doc.nodes.get(c)!).filter((n) => n?.type === 'pin').map((n) => ({ number: String(n.props.number ?? n.name), name: String(n.props.pinName ?? '') })));
        what = ref;
      } else {
        const id = str(a.id, 'id');
        const part = await libOf(ctx).getPart(p.doc, id);
        if (!part) throw new ToolError(`No part "${id}".`);
        lib = part.units.flatMap((u) => u.pins.map((x) => ({ number: x.number, name: x.name ?? '' })));
        what = part.name;
      }
      const c = comparePins(lib, sheet);
      const agrees = !c.differ.length && !c.missing.length && !c.extra.filter((x) => !/^(NC|)$/.test(x.name.toUpperCase())).length;
      if (ref && agrees) {
        const ops = setPartPropsOps(p.doc, ref, { PinCheck: `datasheet p.${page}: ${c.matched} pins match${typeof a.package === 'string' && a.package ? ` (${a.package})` : ''}` });
        apply(p, `Pins of ${ref} checked against the datasheet`, ops);
      }
      return {
        part: what,
        page,
        verdict: agrees ? 'match' : 'differs',
        ...c,
        note: agrees ? `Every pin agrees with the datasheet table on page ${page}.` : 'The pins do not agree with the datasheet: do not use this symbol as it is. Use another match, or build the symbol from the datasheet (create_symbol).',
      };
    },
  },
  {
    name: 'propose_recommended',
    description: 'Offer the external parts the datasheet recommends around a part (its typical application: input and output capacitors, pull-ups, a feedback divider …), each with role, kind, value, the two ends it connects ("U1.IN" / "U1.1" or a net such as GND, +3V3, SDA) and the datasheet page it comes from. The user sees them on a card and agrees or not; then end your reply. Place them with place_recommended once the user agreed.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        ref: { type: 'string', description: 'The part, e.g. U1' },
        datasheet: { type: 'string', description: 'The datasheet these come from (address or SHA-256 of the stored copy)' },
        parts: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              role: { type: 'string', description: 'e.g. "input capacitor"' },
              kind: { type: 'string', enum: ['capacitor', 'resistor', 'inductor', 'diode', 'led'] },
              value: { type: 'string', description: 'e.g. "1u", "4.7k"' },
              between: { type: 'array', items: { type: 'string' }, description: 'Two ends, e.g. ["U1.IN", "GND"]' },
              page: { type: 'number', description: 'Datasheet page of the value' },
              note: { type: 'string', description: 'The datasheet\'s words, briefly' },
              package: { type: 'string', description: 'Footprint, e.g. chip-0603 (default per kind)' },
            },
            required: ['role', 'kind', 'value', 'between', 'page'],
          },
        },
      },
      required: ['ref', 'datasheet', 'parts'],
    },
    run: (p, a) => {
      const ref = str(a.ref, 'ref');
      if (!resolveTargets(p, ref).length) throw new ToolError(`No part ${ref}`);
      const raw = Array.isArray(a.parts) ? (a.parts as Record<string, unknown>[]) : [];
      if (!raw.length || raw.length > 12) throw new ToolError('Give 1 to 12 parts.');
      const parts: RecommendedPart[] = raw.map((x, i) => {
        const kind = String(x.kind ?? '') as RecommendedPart['kind'];
        if (!['capacitor', 'resistor', 'inductor', 'diode', 'led'].includes(kind)) throw new ToolError(`parts[${i}]: kind is capacitor, resistor, inductor, diode or led.`);
        const between = Array.isArray(x.between) ? x.between.map((e) => String(e).trim()).filter(Boolean) : [];
        if (between.length !== 2) throw new ToolError(`parts[${i}]: "between" takes two ends.`);
        for (const e of between) if (/^[A-Za-z]+\d+\./.test(e)) pinByName(p, e);
        const page = Number(x.page);
        if (!(page >= 1)) throw new ToolError(`parts[${i}]: give the datasheet page the value comes from.`);
        return { role: str(x.role, `parts[${i}].role`).slice(0, 60), kind, value: str(x.value, `parts[${i}].value`).slice(0, 20), between: between as [string, string], page, ...(typeof x.note === 'string' && x.note.trim() ? { note: x.note.trim().slice(0, 200) } : {}), ...(typeof x.package === 'string' && x.package.trim() ? { package: x.package.trim() } : {}) };
      });
      const rec: Recommended = { ref, datasheet: str(a.datasheet, 'datasheet').slice(0, 500), parts, state: 'proposed', at: new Date().toISOString() };
      apply(p, `Recommended parts for ${ref} proposed`, [{ op: 'setMeta', key: recommendedKey(ref), value: rec }]);
      return { ...rec, note: 'The user sees these on a card and agrees or not. End your reply now; when they agree, call place_recommended.' };
    },
  },
  {
    name: 'place_recommended',
    description: 'Place the recommended parts proposed for a part (propose_recommended) once the user agreed: on the card, or in words (then quote them in user_agreed). Each part is placed beside the pin it belongs to, wired to it, its other end connected (power symbol for GND and rails, a label for other nets), and it carries the datasheet page of its value.',
    mutates: true,
    input: { type: 'object', properties: { ref: { type: 'string' }, user_agreed: { type: 'string', description: 'The user\'s words agreeing, when they agreed in the conversation rather than on the card' } }, required: ['ref'] },
    run: async (p, a, ctx) => {
      const ref = str(a.ref, 'ref');
      const rec = p.doc.meta[recommendedKey(ref)] as Recommended | undefined;
      if (!rec) throw new ToolError(`No recommended parts are proposed for ${ref} (propose_recommended first).`);
      if (rec.state === 'placed') throw new ToolError(`The recommended parts for ${ref} are placed already (${(rec.placed ?? []).join(', ')}).`);
      const said = typeof a.user_agreed === 'string' ? a.user_agreed.trim() : '';
      if (rec.state !== 'accepted' && !said) throw new ToolError(`The user has not agreed to place them yet: they answer on the card, or tell you in words (then pass their words in user_agreed).`);
      const by = rec.state === 'accepted' ? rec.by ?? 'the user' : `in chat: "${said.slice(0, 120)}"`;
      const placed: string[] = [];
      const slots = new Map<string, number>();
      for (const part of rec.parts) {
        // Beside the part's pin it belongs to (or the part itself), outward, one slot per part on that side.
        const own = part.between.find((e) => e.toUpperCase().startsWith(`${ref.toUpperCase()}.`));
        const anchor = own ? pinOf(p, pinByName(p, own)).at : symbolCenter(p, ref);
        const center = symbolCenter(p, ref);
        const side = anchor.x < center.x ? -1 : 1;
        const key = `${side}:${Math.round(anchor.y)}`;
        const k = slots.get(key) ?? 0;
        slots.set(key, k + 1);
        const added = (await runTool(p, 'add_part', { kind: part.kind, value: part.value, x: anchor.x + side * (12.7 + k * 7.62), y: anchor.y + 2.54, ...(part.package ? { package: part.package } : {}) }, ctx)) as { ref: string };
        const r = added.ref;
        placed.push(r);
        const ends: [string, string] = [`${r}.1`, `${r}.2`];
        // A pin of the part first, wired from the passive's nearer pin.
        const order = part.between[0]!.toUpperCase().startsWith(`${ref.toUpperCase()}.`) || !part.between[1]!.toUpperCase().startsWith(`${ref.toUpperCase()}.`) ? part.between : ([part.between[1], part.between[0]] as [string, string]);
        for (let i = 0; i < 2; i++) {
          const end = order[i]!;
          const mine = ends[i]!;
          if (/^[A-Za-z]+\d+\./.test(end)) {
            const target = pinByName(p, end);
            try {
              await runTool(p, 'connect_pins', { from: mine, to: target }, ctx);
            } catch {
              const name = `${ref}_${String(pinOf(p, target).pin.props.pinName || target.split('.')[1])}`.replace(/[^\w+.-]/g, '');
              await runTool(p, 'add_label', { pin: mine, name }, ctx);
              await runTool(p, 'add_label', { pin: target, name }, ctx);
            }
          } else if (isPowerNet(end)) await runTool(p, 'add_power', { pin: mine, net: end }, ctx);
          else await runTool(p, 'add_label', { pin: mine, name: end }, ctx);
        }
        apply(p, `${r}: recommended by the datasheet`, setPartPropsOps(p.doc, r, { Recommended: `${ref} datasheet p.${part.page}: ${part.role}${part.note ? ` (${part.note})` : ''}` }));
      }
      apply(p, `Recommended parts for ${ref} placed`, [{ op: 'setMeta', key: recommendedKey(ref), value: { ...rec, state: 'placed', by, placed, at: new Date().toISOString() } satisfies Recommended }]);
      return { ref, placed, by, note: 'Placed and wired. Run run_erc, and update_pcb when the schematic is ready.' };
    },
  },
  {
    name: 'propose_part_data',
    description:
      'Record what the datasheet says about a part, in a fixed form: pins (number, name, type, unit), package (name, lead_count, pitch, body_width, body_length, body_height, lead_span, lead_length, lead_width, ep_width, ep_length: each {min, nom, max} in mm), the recommended land pattern when the datasheet gives one, and the absolute maximum and recommended operating values the design uses. EVERY value carries the page you read it on; a value you did not find is left out, never guessed or computed. The values are checked against the text of the stored datasheet (datasheet_sha256 from get_datasheet): those not on their page are listed, so fix the page or the value, or leave it out. The form is kept with the part as a proposal until the user approves it.',
    mutates: true,
    input: {
      type: 'object',
      properties: {
        mpn: { type: 'string' },
        manufacturer: { type: 'string' },
        datasheet_sha256: { type: 'string', description: 'The stored copy (get_datasheet), so values are checked against its pages' },
        datasheet: { type: 'string', description: 'Its address' },
        package: { type: 'object', description: 'name: {value, page}; lead_count: {value, page}; pitch, body_width, body_length, body_height, lead_span, lead_length, lead_width, ep_width, ep_length: {min?, nom?, max?, page} in mm' },
        pins: { type: 'array', items: { type: 'object', properties: { number: { type: 'string' }, name: { type: 'string' }, type: { type: 'string' }, unit: { type: 'string' }, page: { type: 'number' } }, required: ['number', 'name', 'page'] } },
        land_pattern: { type: 'object', description: '{page, pad_length, pad_width, row_spacing (pad centre to pad centre across), pitch, ep_width, ep_length} in mm' },
        abs_max: { type: 'array', items: { type: 'object', properties: { param: { type: 'string' }, min: { type: 'number' }, typ: { type: 'number' }, max: { type: 'number' }, unit: { type: 'string' }, page: { type: 'number' }, conditions: { type: 'string' } }, required: ['param', 'unit', 'page'] } },
        recommended: { type: 'array', items: { type: 'object', properties: { param: { type: 'string' }, min: { type: 'number' }, typ: { type: 'number' }, max: { type: 'number' }, unit: { type: 'string' }, page: { type: 'number' }, conditions: { type: 'string' } }, required: ['param', 'unit', 'page'] } },
      },
      required: ['mpn', 'pins'],
    },
    run: async (p, a, ctx) => {
      const sha = typeof a.datasheet_sha256 === 'string' ? a.datasheet_sha256.toLowerCase() : '';
      const pages = sha && ctx.datasheetPages ? await ctx.datasheetPages(sha) : null;
      if (sha && ctx.datasheetPages && !pages) throw new ToolError(`The project keeps no datasheet with SHA-256 ${sha.slice(0, 12)}…: store it with get_datasheet first.`);
      let form;
      try {
        form = readPartData(a, pages ? pages.length : null);
      } catch (e) {
        if (e instanceof PartDataError) throw new ToolError(e.message);
        throw e;
      }
      if (!form.pins.length && !form.package) throw new ToolError('The form is empty: give at least the pins or the package.');
      // A pin may be listed in several tables (pages); twice in one table is a mistake.
      const nums = new Set<string>();
      for (const pin of form.pins) {
        const k = `${pin.page}|${pin.number.toUpperCase()}`;
        if (nums.has(k)) throw new ToolError(`Pin ${pin.number} is listed twice on page ${pin.page}.`);
        nums.add(k);
      }
      const check: PartData['check'] = pages ? { against: 'datasheet text', ...checkAgainstText(form, pages) } : { against: 'not available', values: 0, notOnPage: [] };
      const rec: PartData = { ...form, state: 'proposed', by: 'agent', at: new Date().toISOString(), check };
      rec.checks = await runPartChecks(p, rec, ctx);
      // A11: only cleared package families, with every check passed, go on without asking.
      const gate = automaticFor(rec);
      // The parts with this MPN wait for review (A10).
      apply(p, `Datasheet data of ${form.mpn} (proposed)`, [{ op: 'setMeta', key: partDataKey(form.mpn), value: rec }, ...verificationOps(p.doc, form.mpn, 'proposed')]);
      return {
        mpn: form.mpn,
        state: 'proposed',
        pins: form.pins.length,
        package: form.package?.name?.value ?? null,
        ratings: form.absMax.length + form.recommended.length,
        check,
        checks: summarizeChecks(rec.checks),
        automatic: gate.automatic,
        ...(gate.automatic ? {} : { ask_user: `Ask the user to confirm the values before you build the symbol and footprint from this form: ${gate.reasons.join('; ')}.` }),
        note:
          check.against === 'not available'
            ? 'Kept as a proposal, but not checked against the datasheet text (no stored copy): store it with get_datasheet and propose again.'
            : check.notOnPage.length
              ? `Kept as a proposal; ${check.notOnPage.length} value(s) are not on the page they cite: fix them or leave them out, and propose again.`
              : `Kept as a proposal; all ${check.values} values are on the pages they cite. The user approves it in the review.`,
      };
    },
  },
  {
    name: 'check_part_data',
    description: 'Run the deterministic checks on a part\'s datasheet form again (they also run when it is proposed): pin count against the package name and lead count, pin numbers unique and complete, names agreeing between tables, supply and ground present, pin types agreeing with names, the footprint from the leads against the datasheet\'s land pattern (within tolerance, default 0.05 mm), a library footprint of the same package and the distributor\'s package as second sources, and pins ↔ pads, pad gaps and courtyard of the footprint built from the form. Failed checks are reported with the difference; fix the form (propose_part_data) or tell the user.',
    mutates: true,
    input: { type: 'object', properties: { mpn: { type: 'string' }, tolerance: { type: 'number', description: 'mm (default 0.05)' }, footprint: { type: 'string', description: 'Check this footprint (e.g. one made with create_footprint) for pins ↔ pads, pad gaps and courtyard, instead of the one built from the form' } }, required: ['mpn'] },
    run: async (p, a, ctx) => {
      const rec = p.doc.meta[partDataKey(str(a.mpn, 'mpn'))] as PartData | undefined;
      if (!rec) throw new ToolError(`No datasheet form is kept for ${a.mpn} (propose_part_data first).`);
      const fpName = typeof a.footprint === 'string' && a.footprint.trim() ? a.footprint.trim() : null;
      const footprint = fpName ? await libOf(ctx).getFootprint(p.doc, fpName) : null;
      if (fpName && !footprint) throw new ToolError(`No footprint "${fpName}".`);
      const checks = await runPartChecks(p, rec, ctx, optNum(a.tolerance, 'tolerance'), footprint);
      apply(p, `Checks of ${rec.mpn}`, [{ op: 'setMeta', key: partDataKey(rec.mpn), value: { ...rec, checks } }]);
      return { mpn: rec.mpn, ...summarizeChecks(checks) };
    },
  },
  {
    name: 'get_part_data',
    description: 'The datasheet form kept for a part (propose_part_data): its values with their pages, its state (proposed, verified, rejected) and its check against the datasheet text.',
    mutates: false,
    input: { type: 'object', properties: { mpn: { type: 'string' } }, required: ['mpn'] },
    run: (p, a) => {
      const rec = p.doc.meta[partDataKey(str(a.mpn, 'mpn'))] as PartData | undefined;
      if (!rec) throw new ToolError(`No datasheet form is kept for ${a.mpn}.`);
      return rec;
    },
  },
  {
    name: 'bom',
    description: 'Bill of materials grouped by MPN/value/footprint, priced for `boards` boards from the supplier offers stored in the project (cheapest offer with enough stock). Lists parts without MPN, without price data, or short on stock.',
    mutates: false,
    input: { type: 'object', properties: { boards: { type: 'number', description: 'How many boards to build (default 1)' } } },
    run: (p, a) => buildBom(p.doc, optNum(a.boards, 'boards') ?? 1),
  },
  {
    name: 'import_offers',
    description: 'Load supplier price/stock data from CSV (columns: MPN, Supplier, SKU, Stock, MOQ, Currency, URL and price columns like "Price@1", "Price@100", or a single "Price"). Matched by MPN to the project\'s parts. Give `file` (path) or `csv` (text).',
    mutates: true,
    input: { type: 'object', properties: { file: { type: 'string' }, csv: { type: 'string' } } },
    run: async (p, a, ctx) => {
      let text = typeof a.csv === 'string' ? a.csv : '';
      if (!text && typeof a.file === 'string') {
        if (!ctx.readFile) throw new ToolError('This host cannot read files; pass the CSV text as `csv`.');
        text = await ctx.readFile(a.file);
      }
      if (!text) throw new ToolError('Give `file` or `csv`.');
      const { ops, matched, unmatched } = applyOffersOps(p.doc, parseOffersCsv(text));
      apply(p, 'Import supplier offers', ops);
      return { matched, unmatched };
    },
  },
  {
    name: 'set_offer',
    description: 'Record one supplier offer for an MPN by hand: supplier, sku, stock, currency, prices as "qty:price" pairs, e.g. "1:0.12 100:0.05 1000:0.021".',
    mutates: true,
    input: { type: 'object', properties: { mpn: { type: 'string' }, supplier: { type: 'string' }, sku: { type: 'string' }, stock: { type: 'number' }, moq: { type: 'number' }, currency: { type: 'string' }, prices: { type: 'string' }, url: { type: 'string' } }, required: ['mpn', 'supplier', 'prices'] },
    run: (p, a) => {
      const offer: Offer = { supplier: str(a.supplier, 'supplier'), currency: typeof a.currency === 'string' && a.currency ? a.currency : 'USD', breaks: parsePrices(a.prices), updatedAt: new Date().toISOString().slice(0, 10) };
      if (typeof a.sku === 'string') offer.sku = a.sku;
      if (a.stock !== undefined) offer.stock = num(a.stock, 'stock');
      if (a.moq !== undefined) offer.moq = num(a.moq, 'moq');
      if (typeof a.url === 'string') offer.url = a.url;
      const mpn = str(a.mpn, 'mpn');
      const { ops, matched } = applyOffersOps(p.doc, new Map([[mpn, [offer]]]));
      if (!matched.length) throw new ToolError(`No part in the project has MPN ${mpn}; set it first with set_part_info.`);
      apply(p, `Offer ${mpn}`, ops);
      return { mpn, offer };
    },
  },
  {
    name: 'import_kicad_library',
    description: 'Copy parts from a KiCad symbol library (.kicad_sym) and/or footprints (.kicad_mod) into this project, so they can be placed with place_part / assign_footprint. `names` limits which symbols are taken.',
    mutates: true,
    input: { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } }, names: { type: 'array', items: { type: 'string' } }, library: { type: 'string', description: 'Library name used in ids (default: file name)' } }, required: ['files'] },
    run: async (p, a, ctx) => {
      if (!ctx.readFile) throw new ToolError('This host cannot read files.');
      const files = (Array.isArray(a.files) ? a.files : [a.files]).map(String);
      const only = Array.isArray(a.names) && a.names.length ? new Set(a.names.map(String)) : undefined;
      const ops: Op[] = [];
      const parts: string[] = [];
      const footprints: string[] = [];
      const warnings: string[] = [];
      for (const f of files) {
        const text = await ctx.readFile(f);
        const base = f.split(/[\\/]/).pop()!;
        if (/\.kicad_sym$/i.test(f)) {
          const lib = typeof a.library === 'string' && a.library ? a.library : base.replace(/\.kicad_sym$/i, '');
          const r = parseKicadSymbolLib(text, lib, only);
          warnings.push(...r.warnings);
          for (const part of r.parts) {
            ops.push({ op: 'setMeta', key: `part:${part.id}`, value: { ...part, source: 'project' } });
            parts.push(part.id);
          }
        } else if (/\.kicad_mod$/i.test(f)) {
          const dir = f.split(/[\\/]/).slice(-2, -1)[0] ?? '';
          const lib = typeof a.library === 'string' && a.library ? a.library : dir.replace(/\.pretty$/i, '');
          const fp: FootprintSpec = parseKicadFootprint(text, lib);
          ops.push({ op: 'setMeta', key: fpKey(fp.name), value: { ...fp, source: 'project' } });
          footprints.push(fp.name);
        } else warnings.push(`Skipped ${base}: not a .kicad_sym or .kicad_mod file`);
      }
      apply(p, 'Import KiCad library', ops);
      return { parts, footprints, warnings };
    },
  },
  {
    name: 'undo',
    description: 'Undo the last change made in this session (MCP/agent sessions; each CLI call is its own session).',
    mutates: true,
    input: { type: 'object', properties: {} },
    run: (p) => {
      const e = p.history.undo();
      if (!e) throw new ToolError('Nothing to undo in this session.');
      return { undid: e.label };
    },
  },
  {
    name: 'redo',
    description: 'Redo the last undone change.',
    mutates: true,
    input: { type: 'object', properties: {} },
    run: (p) => {
      const e = p.history.redo();
      if (!e) throw new ToolError('Nothing to redo.');
      return { redid: e.label };
    },
  },
  {
    name: 'apply_ops',
    description: 'Advanced: apply raw document operations (setRule, setProp, setName, add, remove, setRulesets, setData, setMeta) as one undoable step.',
    mutates: true,
    input: { type: 'object', properties: { label: { type: 'string' }, ops: { type: 'array', items: { type: 'object' } } }, required: ['ops'] },
    run: (p, a) => {
      if (!Array.isArray(a.ops) || !a.ops.length) throw new ToolError('"ops" must be a non-empty array');
      apply(p, typeof a.label === 'string' ? a.label : 'Apply ops', a.ops as Op[]);
      return { applied: a.ops.length };
    },
  },
];

export const TOOL_MAP = new Map(TOOLS.map((t) => [t.name, t]));

/** Run a tool by name; errors come back as ToolError with a readable message. */
export async function runTool(p: Project, name: string, args: Record<string, unknown> = {}, ctx: ToolContext = {}): Promise<unknown> {
  const t = TOOL_MAP.get(name);
  if (!t) throw new ToolError(`Unknown tool "${name}". Tools: ${TOOLS.map((x) => x.name).join(', ')}`);
  for (const r of t.input.required ?? []) if (args[r] === undefined) throw new ToolError(`Missing "${r}" for ${name}`);
  try {
    return await t.run(p, args, ctx);
  } catch (e) {
    // A gate (A13) reaches the caller as it is: it asks the user, then runs the tool again.
    if (e instanceof ToolError || e instanceof GateError) throw e;
    throw new ToolError(`${name} failed: ${(e as Error).message}`);
  }
}
