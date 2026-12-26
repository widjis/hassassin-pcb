/**
 * Electrical rule check on the schematic netlist. Our own rule set:
 *   - pin left unconnected (unless marked with a no-connect),
 *   - no-connect marker on a pin that is connected,
 *   - two outputs (or power outputs) driving one net,
 *   - power-input pins on a net with no power source (power output, power flag),
 *   - wire ends touching nothing,
 *   - labels not attached to anything,
 *   - hierarchical labels without a sheet pin of the same name, and sheet pins without a label,
 *   - duplicate reference designators,
 *   - units of multi-unit parts that were never placed (an error for a power unit),
 *   - symbol pins without a footprint pad (error) and pads without a pin (warning).
 */
import type { Doc, DocNode, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';
import type { Severity } from './drc.ts';
import { dist, distToSegment } from './geom.ts';
import { extractNetlist, noConnectPins, type Netlist } from './netlist.ts';
import { allSheets, pinPoint, sheetItems, sheetOf, symbolFrame, symToSheet } from './schematic.ts';
import { missingUnits } from './multiUnit.ts';
import { busMembers, sheetBuses } from './bus.ts';
import { ercSettings, pinTypeOf, ERC_PIN_TYPES, PIN_TYPE_LABEL, type ErcWaiver } from './ercSettings.ts';
import type { PinType } from './symbolEditor.ts';
import { describePinPad, pinPadCheck } from './pinPad.ts';
import { unverifiedParts } from './partStatus.ts';

export type ErcKind = 'unconnectedPin' | 'noConnectConnected' | 'driverConflict' | 'powerNotDriven' | 'danglingWire' | 'danglingLabel' | 'duplicateRef' | 'wireOverPin' | 'danglingPower' | 'wireThroughPart' | 'hierMismatch' | 'unitNotPlaced' | 'pinPadMismatch' | 'labelSinglePin' | 'netNotBusMember' | 'pinConflict' | 'partNotVerified';

export const ERC_LABEL: Record<ErcKind, string> = {
  unconnectedPin: 'Pin not connected',
  noConnectConnected: 'No-connect on a connected pin',
  driverConflict: 'Outputs driving each other',
  powerNotDriven: 'Power input not driven',
  danglingWire: 'Wire end not connected',
  danglingLabel: 'Label not connected',
  duplicateRef: 'Duplicate reference',
  wireOverPin: 'Wire runs over a pin',
  danglingPower: 'Power symbol not connected',
  wireThroughPart: 'Wire runs through a part',
  hierMismatch: 'Sheet pin and hierarchical label do not match',
  unitNotPlaced: 'Unit of a part not placed',
  pinPadMismatch: 'Symbol pins and footprint pads differ',
  labelSinglePin: 'Label connected to only one pin',
  netNotBusMember: 'Wire on a bus entry is not a member of the bus',
  pinConflict: 'Pin types that should not be connected',
  partNotVerified: 'Part not verified',
};

export interface ErcViolation {
  id: string;
  kind: ErcKind;
  severity: Severity;
  message: string;
  /** Sheet the marker belongs to, and where. */
  sheet: string;
  at: Vec2;
  uids: string[];
  net?: string;
}

const vec = (v: unknown): Vec2 | undefined => (v && typeof v === 'object' && 'x' in v ? (v as Vec2) : undefined);
const EPS = 1e-3;

export interface WaivedViolation extends ErcViolation {
  waiver: ErcWaiver;
}

/**
 * Electrical rule check. Project settings (S17) decide the pin-type matrix, how each check reports,
 * and which violations are waived: those come back in `waived`, not in `violations`.
 */
export function runErc(doc: Doc, engine: StyleEngine, netlist?: Netlist): { violations: ErcViolation[]; waived: WaivedViolation[]; netlist: Netlist } {
  const nl = netlist ?? extractNetlist(doc, engine);
  const out: ErcViolation[] = [];
  const settings = ercSettings(doc);
  const nc = noConnectPins(doc, engine);
  const sheetOfPin = new Map<string, string>();
  const pointOf = new Map<string, Vec2>();
  for (const sheet of allSheets(doc)) {
    for (const n of sheetItems(doc, sheet)) {
      if (n.type !== 'pin') continue;
      sheetOfPin.set(n.uid, sheet.uid);
      const p = pinPoint(doc, engine, n);
      if (p) pointOf.set(n.uid, p);
    }
  }
  const at = (pinUid: string) => pointOf.get(pinUid) ?? { x: 0, y: 0 };

  for (const net of nl.nets) {
    // A label names a connection between places; on a single pin the other end is missing.
    if (net.pins.length === 1) {
      for (const uid of net.items) {
        const l = doc.nodes.get(uid);
        if (l?.type !== 'label' || !['local', 'global', undefined].includes(l.props.kind as string | undefined)) continue;
        let sh = l.parent ? doc.nodes.get(l.parent) : undefined;
        while (sh && sh.type !== 'sheet') sh = sh.parent ? doc.nodes.get(sh.parent) : undefined;
        out.push({ id: `lsp:${l.uid}`, kind: 'labelSinglePin', severity: 'warning', message: `Label ${l.name} is connected to only one pin (${net.pins[0]!.ref}.${net.pins[0]!.pin}); the other end of ${l.name} is missing`, sheet: sh?.uid ?? '', at: vec(engine.get(l.uid, 'position')?.value) ?? { x: 0, y: 0 }, uids: [l.uid], net: net.name });
      }
    }
    const real = net.items.length > 0 || net.pins.length > 1;
    for (const p of net.pins) {
      const marked = nc.has(p.pinUid);
      if (!real && !marked && p.pinType !== 'no_connect' && p.pinType !== 'unconnected') {
        out.push({ id: `unc:${p.pinUid}`, kind: 'unconnectedPin', severity: 'error', message: `${p.ref} pin ${p.pin}${p.pinName && p.pinName !== '~' ? ` (${p.pinName})` : ''} is not connected`, sheet: sheetOfPin.get(p.pinUid) ?? '', at: at(p.pinUid), uids: [p.symbolUid, p.pinUid] });
      }
      // Pins of one part on the same spot, with nothing else there, are one open pin.
      const stacked = !net.items.length && net.pins.every((o) => o.symbolUid === p.symbolUid);
      if (real && marked && !stacked) {
        out.push({ id: `ncc:${p.pinUid}`, kind: 'noConnectConnected', severity: 'warning', message: `${p.ref} pin ${p.pin} has a no-connect marker but is connected to ${net.name}`, sheet: sheetOfPin.get(p.pinUid) ?? '', at: at(p.pinUid), uids: [p.symbolUid, p.pinUid], net: net.name });
      }
    }
    // Pin types on one net, checked pair by pair against the project's matrix. Two pins that both
    // drive the net are reported as a driver conflict, other pairs as a pin conflict.
    const byType = new Map<PinType, typeof net.pins>();
    for (const p of net.pins) {
      if (nc.has(p.pinUid)) continue;
      const t = pinTypeOf(p.pinType);
      (byType.get(t) ?? byType.set(t, []).get(t)!).push(p);
    }
    const types = [...byType.keys()].sort((x, y) => ERC_PIN_TYPES.indexOf(x) - ERC_PIN_TYPES.indexOf(y));
    for (let i = 0; i < types.length; i++) {
      for (let j = i; j < types.length; j++) {
        const a = types[i]!;
        const b = types[j]!;
        const pa = byType.get(a)!;
        const pb = byType.get(b)!;
        if (a === b && pa.length < 2) continue;
        const level = settings.level(a, b);
        if (level === 'ok') continue;
        const pins = a === b ? pa : [...pa, ...pb];
        const drivers = (t: PinType) => t === 'output' || t === 'power_out';
        const kind = a === 'no_connect' || b === 'no_connect' ? 'noConnectConnected' : drivers(a) && drivers(b) ? 'driverConflict' : 'pinConflict';
        const list = pins.map((o) => `${o.ref}.${o.pin}`).slice(0, 6).join(', ');
        const message =
          kind === 'noConnectConnected'
            ? `${pins.filter((o) => pinTypeOf(o.pinType) === 'no_connect').map((o) => `${o.ref}.${o.pin}`).join(', ')} should not be connected, but is on ${net.name} (${list})`
            : kind === 'driverConflict'
            ? `${list} all drive ${net.name}`
            : `${PIN_TYPE_LABEL[a]} and ${PIN_TYPE_LABEL[b].toLowerCase()} pins are connected on ${net.name} (${list})`;
        const p = (a === b ? pa[1] : pb[0])!;
        out.push({ id: `${kind === 'driverConflict' ? 'drv' : kind === 'noConnectConnected' ? 'ncp' : 'pin'}:${net.name}:${a}|${b}`, kind, severity: level, message, sheet: sheetOfPin.get(p.pinUid) ?? '', at: at(p.pinUid), uids: [...new Set(pins.map((o) => o.symbolUid))], net: net.name });
      }
    }
    const powerIn = net.pins.filter((p) => p.pinType === 'power_in');
    // With the project option, a power symbol counts as a power input too (as in KiCad).
    const ports = settings.powerSymbolsNeedSource ? net.items.map((u) => doc.nodes.get(u)).filter((n): n is DocNode => n?.type === 'label' && n.props.kind === 'power') : [];
    if ((powerIn.length || ports.length) && real) {
      const driven = net.pins.some((p) => p.pinType === 'power_out') || net.items.some((u) => doc.nodes.get(u)?.props.kind === 'flag');
      if (!driven) {
        const p = powerIn[0];
        const port = ports[0];
        let sh = port?.parent ? doc.nodes.get(port.parent) : undefined;
        while (sh && sh.type !== 'sheet') sh = sh.parent ? doc.nodes.get(sh.parent) : undefined;
        const what = powerIn.length ? `feeds power inputs (${powerIn.map((o) => `${o.ref}.${o.pin}`).slice(0, 4).join(', ')})` : 'has power symbols';
        out.push({
          id: `pwr:${net.name}`,
          kind: 'powerNotDriven',
          severity: 'error',
          message: `${net.name} ${what} but nothing on it is a power source; add a power output or a power flag`,
          sheet: p ? (sheetOfPin.get(p.pinUid) ?? '') : (sh?.uid ?? ''),
          at: p ? at(p.pinUid) : (vec(engine.get(port!.uid, 'position')?.value) ?? { x: 0, y: 0 }),
          uids: p ? [p.symbolUid] : [port!.parent ?? port!.uid],
          net: net.name,
        });
      }
    }
  }

  const netOfItem = new Map<string, (typeof nl.nets)[number]>();
  for (const net of nl.nets) for (const u of net.items) netOfItem.set(u, net);

  // Dangling wire ends and labels (per sheet, geometric).
  for (const sheet of allSheets(doc)) {
    const its = sheetItems(doc, sheet);
    const wires = its.filter((n) => n.type === 'wire').map((n) => ({ n, a: vec(engine.get(n.uid, 'start')?.value)!, b: vec(engine.get(n.uid, 'end')?.value)! })).filter((w) => w.a && w.b);
    const points: Vec2[] = [];
    const buses = its.filter((n) => n.type === 'bus').map((n) => ({ a: vec(engine.get(n.uid, 'start')?.value)!, b: vec(engine.get(n.uid, 'end')?.value)! })).filter((b) => b.a && b.b);
    const entries = its
      .filter((n) => n.type === 'busEntry')
      .map((n) => {
        const at = vec(engine.get(n.uid, 'position')?.value);
        const sz = vec(engine.get(n.uid, 'size')?.value);
        return at && sz ? { n, at, end: { x: at.x + sz.x, y: at.y + sz.y } } : null;
      })
      .filter((x): x is { n: DocNode; at: Vec2; end: Vec2 } => !!x);
    for (const en of entries) points.push(en.end);
    for (const n of its) {
      if (n.type === 'pin') {
        const p = pointOf.get(n.uid);
        if (p) points.push(p);
      } else if (['label', 'junction', 'sheetPin', 'noconnect'].includes(n.type)) {
        const p = vec(engine.get(n.uid, 'position')?.value);
        if (p) points.push(p);
      }
    }
    for (const w of wires) {
      for (const end of [w.a, w.b]) {
        const touches = points.some((p) => dist(p, end) < EPS) || wires.some((v) => v !== w && distToSegment(end, v.a, v.b) < EPS);
        if (!touches) out.push({ id: `dw:${w.n.uid}:${end.x},${end.y}`, kind: 'danglingWire', severity: 'warning', message: 'Wire end is not connected to anything', sheet: sheet.uid, at: end, uids: [w.n.uid] });
      }
    }
    // A pin in the middle of a wire is connected, but a reader cannot tell it from a wire that
    // only passes by: wires should end on pins (or branch with a junction).
    for (const n of its) {
      if (n.type !== 'pin') continue;
      const p = pointOf.get(n.uid);
      if (!p) continue;
      const w = wires.find((v) => dist(p, v.a) > EPS && dist(p, v.b) > EPS && distToSegment(p, v.a, v.b) < EPS);
      if (!w) continue;
      const sym = n.parent ? doc.nodes.get(n.parent) : undefined;
      if (sym?.props.power) continue;
      const ref = String(sym?.props.ref ?? sym?.name ?? '?');
      out.push({ id: `wop:${n.uid}`, kind: 'wireOverPin', severity: 'warning', message: `A wire runs over ${ref} pin ${n.name || ''}`.trim() + ' instead of ending on it; route the wire around the pin or end it there', sheet: sheet.uid, at: p, uids: [w.n.uid, n.uid] });
    }
    // Every connectable point on the sheet, tagged with its owner.
    const anchors: { uid: string; p: Vec2 }[] = [];
    for (const n of its) {
      const p = n.type === 'pin' ? pointOf.get(n.uid) : ['label', 'junction', 'sheetPin'].includes(n.type) ? vec(engine.get(n.uid, 'position')?.value) : undefined;
      if (p) anchors.push({ uid: n.uid, p });
    }
    // A wire drawn across a part's body reads like a short, even when it is not one.
    for (const n of its) {
      if (n.type !== 'symbol' || n.props.power) continue;
      const body = partBody(n, engine);
      if (!body) continue;
      for (const w of wires) {
        const x0 = Math.min(w.a.x, w.b.x), x1 = Math.max(w.a.x, w.b.x), y0 = Math.min(w.a.y, w.b.y), y1 = Math.max(w.a.y, w.b.y);
        if (x1 > body.minX + 0.1 && x0 < body.maxX - 0.1 && y1 > body.minY + 0.1 && y0 < body.maxY - 0.1)
          out.push({ id: `wtp:${w.n.uid}:${n.uid}`, kind: 'wireThroughPart', severity: 'warning', message: `A wire runs through the body of ${n.props.ref ?? n.name}; route it around the part`, sheet: sheet.uid, at: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, uids: [w.n.uid, n.uid] });
      }
    }
    // A power symbol joins its net by name, so one that touches nothing still "works" — but
    // the pin it was meant for is no longer visibly connected to it.
    for (const n of its) {
      if (n.type !== 'symbol' || !n.props.power) continue;
      const lbl = n.children.map((c) => doc.nodes.get(c)).find((k) => k?.type === 'label');
      const p = lbl ? vec(engine.get(lbl.uid, 'position')?.value) : undefined;
      if (!p) continue;
      const touches = wires.some((w) => distToSegment(p, w.a, w.b) < EPS) || anchors.some((a) => a.uid !== lbl!.uid && dist(p, a.p) < EPS);
      if (!touches) out.push({ id: `dp:${n.uid}`, kind: 'danglingPower', severity: 'warning', message: `Power symbol ${n.props.Value ?? n.name} is not attached to a wire or pin`, sheet: sheet.uid, at: p, uids: [n.uid] });
    }
    for (const n of its) {
      if (n.type !== 'label' || n.props.kind === 'power' || n.props.kind === 'flag') continue;
      const p = vec(engine.get(n.uid, 'position')?.value);
      if (!p) continue;
      const onBus = buses.some((b) => distToSegment(p, b.a, b.b) < EPS);
      const touches = onBus || wires.some((w) => distToSegment(p, w.a, w.b) < EPS) || anchors.some((a) => a.uid !== n.uid && dist(p, a.p) < EPS);
      if (!touches) out.push({ id: `dl:${n.uid}`, kind: 'danglingLabel', severity: 'warning', message: `Label ${n.name} is not attached to a wire or pin`, sheet: sheet.uid, at: p, uids: [n.uid] });
    }
    // A wire joins a bus only as one of its members (by its net label), as in KiCad.
    if (entries.length) {
      const sb = sheetBuses(doc, engine, sheet);
      for (const en of entries) {
        const w = wires.find((v) => dist(v.a, en.end) < EPS || dist(v.b, en.end) < EPS || distToSegment(en.end, v.a, v.b) < EPS);
        if (!w) continue;
        const net = netOfItem.get(w.n.uid);
        const bus = sb.at(en.at);
        const names = (net?.items ?? []).map((u) => doc.nodes.get(u)).filter((l): l is DocNode => l?.type === 'label' && !busMembers(l.name)).map((l) => l.name);
        if (bus && bus.members.length && names.some((x) => bus.members.includes(x))) continue;
        const busName = bus?.labels[0]?.name;
        out.push({
          id: `nbm:${en.n.uid}`,
          kind: 'netNotBusMember',
          severity: 'warning',
          message: busName
            ? `The wire on this bus entry carries ${net?.name ?? 'a net'}, which is not a member of bus ${busName}; label the wire with a member name such as ${bus!.members[0]}`
            : `This bus has no name, so the wire on its entry joins nothing; name the bus with a label such as DATA[0..7] and the wire with a member name`,
          sheet: sheet.uid,
          at: en.end,
          uids: [en.n.uid, w.n.uid],
          ...(net ? { net: net.name } : {}),
        });
      }
    }
  }

  // Hierarchy: each hierarchical label needs a sheet pin of the same name on the block that holds
  // its sheet, and each sheet pin a hierarchical label inside.
  for (const sheet of allSheets(doc)) {
    const block = sheet.parent ? doc.nodes.get(sheet.parent) : undefined;
    const pins = block?.type === 'block' ? block.children.map((c) => doc.nodes.get(c)).filter((n): n is DocNode => n?.type === 'sheetPin') : [];
    const labels = sheetItems(doc, sheet).filter((n) => n.type === 'label' && n.props.kind === 'hier' && doc.nodes.get(n.parent ?? '')?.type !== 'symbol');
    for (const l of labels) {
      if (pins.some((p) => p.name === l.name)) continue;
      const at = vec(engine.get(l.uid, 'position')?.value) ?? { x: 0, y: 0 };
      const message = block?.type === 'block' ? `Hierarchical label ${l.name} has no sheet pin on block ${block.name}` : `Hierarchical label ${l.name} is on a top-level sheet, so it connects to nothing; use a global label or a sub-sheet`;
      out.push({ id: `hl:${l.uid}`, kind: 'hierMismatch', severity: 'warning', message, sheet: sheet.uid, at, uids: [l.uid] });
    }
    if (block?.type !== 'block' || !block.parent) continue;
    for (const p of pins) {
      if (labels.some((l) => l.name === p.name)) continue;
      const at = vec(engine.get(p.uid, 'position')?.value) ?? { x: 0, y: 0 };
      out.push({ id: `sp:${p.uid}`, kind: 'hierMismatch', severity: 'warning', message: `Sheet pin ${p.name} of block ${block.name} has no hierarchical label inside the sheet`, sheet: block.parent, at, uids: [p.uid, block.uid] });
    }
  }

  // Units never placed: their pins would stay unconnected on the board. A missing power unit leaves
  // the whole part unpowered (error); a spare gate or op-amp leaves its inputs floating (warning).
  for (const m of missingUnits(doc)) {
    const at = vec(engine.get(m.symbol.uid, 'position')?.value) ?? { x: 0, y: 0 };
    const sh = sheetOf(doc, m.symbol);
    for (const u of m.missing)
      out.push({
        id: `unit:${m.ref}:${u.unit}`,
        kind: 'unitNotPlaced',
        severity: u.power ? 'error' : 'warning',
        message: u.power
          ? `${m.ref}: power unit ${u.label.replace(' (power)', '')} is not placed, so the part has no supply connections`
          : `${m.ref}: unit ${u.label} is not placed; place it and tie its inputs to a defined level (or mark them no-connect)`,
        sheet: sh?.uid ?? '',
        at,
        uids: [m.symbol.uid],
      });
  }

  // Pins ↔ pads (S20): a pin without a pad cannot reach the board; a pad without a pin stays open.
  for (const f of pinPadCheck(doc)) {
    const sym = doc.nodes.get(f.symbol);
    const at = sym ? (vec(engine.get(sym.uid, 'position')?.value) ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
    const sh = sym ? sheetOf(doc, sym) : null;
    const [pinMsg, padMsg] = [f.pinsWithoutPad.length ? describePinPad({ ...f, padsWithoutPin: [] })[0] : null, f.padsWithoutPin.length ? describePinPad({ ...f, pinsWithoutPad: [] })[0] : null];
    if (pinMsg) out.push({ id: `pp:${f.ref}:pins`, kind: 'pinPadMismatch', severity: 'error', message: pinMsg, sheet: sh?.uid ?? '', at, uids: [f.symbol] });
    if (padMsg) out.push({ id: `pp:${f.ref}:pads`, kind: 'pinPadMismatch', severity: 'warning', message: padMsg, sheet: sh?.uid ?? '', at, uids: [f.symbol] });
  }

  // Parts not verified (A10): their symbol and footprint have not been approved against the datasheet.
  for (const u of unverifiedParts(doc)) {
    const sym = doc.nodes.get(u.uid);
    if (sym?.type !== 'symbol') continue;
    const sh = sheetOf(doc, sym);
    out.push({ id: `verify:${u.ref}`, kind: 'partNotVerified', severity: 'warning', message: `${u.ref} (${u.mpn}) is not verified (${u.text}): review its symbol and footprint against the datasheet`, sheet: sh?.uid ?? '', at: vec(engine.get(sym.uid, 'position')?.value) ?? { x: 0, y: 0 }, uids: [sym.uid] });
  }

  // Duplicate references (different symbols, same unit).
  const seen = new Map<string, string>();
  for (const n of doc.nodes.values()) {
    if (n.type !== 'symbol' || n.props.power) continue;
    const key = `${n.props.ref ?? n.name}#${n.props.unit ?? 1}`;
    const prev = seen.get(key);
    if (prev) {
      const p = vec(engine.get(n.uid, 'position')?.value) ?? { x: 0, y: 0 };
      const sh = n.parent ? doc.nodes.get(n.parent) : undefined;
      out.push({ id: `dup:${n.uid}`, kind: 'duplicateRef', severity: 'error', message: `Reference ${n.props.ref ?? n.name} is used more than once`, sheet: sh?.type === 'sheet' ? sh.uid : '', at: p, uids: [prev, n.uid] });
    } else seen.set(key, n.uid);
  }
  // Project settings: how each check reports, then the waived violations aside.
  const violations: ErcViolation[] = [];
  const waived: WaivedViolation[] = [];
  for (const v of out) {
    const sev = settings.severity[v.kind];
    if (sev === 'ignore') continue;
    const r = sev ? { ...v, severity: sev } : v;
    const w = settings.waivers[v.id];
    if (w) waived.push({ ...r, waiver: w });
    else violations.push(r);
  }
  return { violations, waived, netlist: nl };
}

/** A symbol's drawn body (no pins) in sheet coordinates, or null when it has no drawing. */
function partBody(n: DocNode, engine: StyleEngine): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const f = symbolFrame(engine, n.uid);
  const pts: Vec2[] = [];
  for (const g of (n.data?.graphics ?? []) as { t: string; a?: Vec2; b?: Vec2; pts?: Vec2[]; c?: Vec2; r?: number }[]) {
    if (g.t === 'rect' && g.a && g.b) pts.push(g.a, g.b);
    else if (g.t === 'poly' && g.pts) pts.push(...g.pts);
    else if (g.t === 'circle' && g.c && g.r) pts.push({ x: g.c.x - g.r, y: g.c.y - g.r }, { x: g.c.x + g.r, y: g.c.y + g.r });
  }
  if (!pts.length) return null;
  const w = pts.map((p) => symToSheet(f, p));
  const b = { minX: Math.min(...w.map((p) => p.x)), minY: Math.min(...w.map((p) => p.y)), maxX: Math.max(...w.map((p) => p.x)), maxY: Math.max(...w.map((p) => p.y)) };
  return b.maxX - b.minX > 0.3 && b.maxY - b.minY > 0.3 ? b : null;
}
