/**
 * What a component is (docs/10-agent-eyes.md, E3 and E3a): the placement measures and the rulebook need to know a
 * decoupling capacitor from a bootstrap one, and a regulator from a comparator. Taken, in this order, from the kind
 * the user set (`PartKind`), the library the part came from, its pins and nets, and its reference with its value.
 * What cannot be told is `unknown`, and is reported as such.
 */
import type { Doc, DocNode } from './model.ts';

export const COMPONENT_KINDS = {
  'decoupling-capacitor': 'decoupling capacitor',
  'bulk-capacitor': 'bulk capacitor',
  'bootstrap-capacitor': 'bootstrap capacitor',
  'load-capacitor': 'crystal load capacitor',
  capacitor: 'capacitor',
  resistor: 'resistor',
  'feedback-resistor': 'feedback resistor',
  shunt: 'current shunt',
  inductor: 'inductor',
  'ferrite-bead': 'ferrite bead',
  diode: 'diode',
  led: 'LED',
  esd: 'ESD or surge protection',
  fuse: 'fuse',
  mosfet: 'transistor',
  'gate-driver': 'gate driver',
  'switching-regulator': 'switching regulator',
  'linear-regulator': 'linear regulator',
  charger: 'battery charger',
  crystal: 'crystal or resonator',
  oscillator: 'oscillator',
  microcontroller: 'microcontroller',
  'radio-module': 'radio module',
  antenna: 'antenna',
  analog: 'analog front end',
  sensor: 'sensor',
  logic: 'logic',
  ic: 'integrated circuit',
  'usb-connector': 'USB connector',
  connector: 'connector',
  button: 'button or switch',
  jumper: 'jumper',
  relay: 'relay or coil',
  'mounting-hole': 'mounting hole',
  'test-point': 'test point',
  mechanical: 'mechanical part',
  unknown: 'unknown',
} as const;
export type ComponentKind = keyof typeof COMPONENT_KINDS;
export const isComponentKind = (s: unknown): s is ComponentKind => typeof s === 'string' && Object.hasOwn(COMPONENT_KINDS, s);

export interface PartPin {
  uid: string;
  no: string;
  /** Name and electrical type of the schematic pin; empty when the board has no schematic. */
  name: string;
  type: string;
  net: string;
}
export interface PartInfo {
  uid: string;
  ref: string;
  kind: ComponentKind;
  /** Where the kind comes from, for the report. */
  source: 'set' | 'library' | 'pins and nets' | 'reference and value' | 'none';
  value: string;
  pins: PartPin[];
}

const PREFIX: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, m: 1e-3 };
/** Capacitance in farad from a value such as "100n 50V", "4u7", "0.1 µF"; null when it does not say. */
export function farads(value: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*([pnuµμm])(\d+)?\s*F?(?=$|[^A-Za-z0-9])/i.exec(value);
  if (!m) return null;
  const f = PREFIX[m[2]!] ?? PREFIX[m[2]!.toLowerCase()];
  return f === undefined ? null : Number(m[3] ? `${m[1]}.${m[3]}` : m[1]!.replace(',', '.')) * f;
}
/** Resistance in ohm from "4.7k", "4k7", "10m", "R010", "0.05 / 1%", "100R". */
export function ohms(value: string): number | null {
  const v = value.trim();
  let m = /^R(\d+)(?=$|[^A-Za-z0-9])/i.exec(v);
  if (m) return Number(`0.${m[1]}`);
  m = /^(\d+(?:[.,]\d+)?)\s*(m|k|K|M|R|r|Ω|Ω)?(\d+)?\s*(?:Ω|Ω|ohms?)?(?=$|[^A-Za-z0-9])/.exec(v);
  if (!m) return null;
  const mul = { m: 1e-3, k: 1e3, K: 1e3, M: 1e6 }[m[2] ?? ''] ?? 1;
  return Number(m[3] ? `${m[1]}.${m[3]}` : m[1]!.replace(',', '.')) * mul;
}

export const isGroundName = (net: string): boolean => /^(GND|AGND|DGND|PGND|SGND|GNDA|GNDD|GNDPWR|VSS|VSSA|EARTH|0V)$/i.test(net.split('/').pop() ?? net);
export const SWITCH_PIN = /^(SW|LX|PH|PHASE|SWN)\d*$/i;
export const BOOT_PIN = /^(BOOT|BST|BTST|CB|VBST)\d*$/i;
export const FEEDBACK_PIN = /^(FB|VFB|FBX|ADJ|VSENSE)\d*$/i;
export const OSC_PIN = /^(XTAL|XIN|XOUT|XI|XO|X1|X2|OSC|XTALIN|XTALOUT|XC1|XC2|HFXT|LFXT)/i;
const SUPPLY_PIN = /^(VCC|VDD|AVCC|AVDD|DVDD|DVCC|VDDA|VDDIO|VBUS|VBAT|VIN|PVIN|VS|V\+|VI|IN|PMID|SYS|REGN|VREG|VO|VOUT|OUT)\w*$/i;

/** Which net is a ground: its class, or its name. */
export function groundNets(doc: Doc): Set<string> {
  const out = new Set<string>();
  for (const n of doc.nodes.values()) if (n.type === 'net' && (n.props.netClass === 'ground' || n.props.signal === 'ground' || isGroundName(n.name))) out.add(n.name);
  return out;
}

/** Library names say what is in them: KiCad's `Regulator_Linear:AMS1117-3.3`, or a footprint's `Fuse:Fuse_1206`. */
const LIBRARY: [RegExp, ComponentKind][] = [
  [/^Regulator_Switching|^Converter_DCDC/i, 'switching-regulator'],
  [/^Regulator_Linear|^Reference_Voltage/i, 'linear-regulator'],
  [/^MCU_|^CPU|^FPGA|^DSP_/i, 'microcontroller'],
  [/^RF_Module|^RF_WiFi|^RF_Bluetooth/i, 'radio-module'],
  [/^RF_Antenna|:Antenna/i, 'antenna'],
  [/^Driver_FET/i, 'gate-driver'],
  [/^Transistor_|:Q_/i, 'mosfet'],
  [/^Power_Protection|:D_TVS|:(SMAJ|SMBJ|SMCJ|USBLC|PRTR|ESD)/i, 'esd'],
  [/^Sensor/i, 'sensor'],
  [/^Amplifier_|^Comparator|^Analog_|^Analog:/i, 'analog'],
  [/^74|^4xxx|^Logic_|^Interface/i, 'logic'],
  [/^Relay/i, 'relay'],
  [/^Oscillator/i, 'oscillator'],
  [/:Crystal|:Resonator|^Crystal/i, 'crystal'],
  [/:Ferrite/i, 'ferrite-bead'],
  [/:(Fuse|Polyfuse)|^Fuse/i, 'fuse'],
  [/:LED|^LED/i, 'led'],
  [/^Diode/i, 'diode'],
  [/^Jumper|SolderJumper/i, 'jumper'],
  [/^Switch|^Button/i, 'button'],
  [/:USB_|^Connector_USB/i, 'usb-connector'],
  [/TestPoint/i, 'test-point'],
  [/MountingHole/i, 'mounting-hole'],
  [/^Fiducial|^Mechanical/i, 'mechanical'],
  [/^Connector|^TerminalBlock|^Conn_|^header-/i, 'connector'],
];
const BY_REF: [RegExp, ComponentKind][] = [
  [/^(U|IC)\d/i, 'ic'], [/^FB\d/i, 'ferrite-bead'], [/^F\d/i, 'fuse'], [/^L\d/i, 'inductor'], [/^D\d/i, 'diode'], [/^Q\d/i, 'mosfet'], [/^(Y|X|XTAL)\d/i, 'crystal'],
  [/^(J|P|CN|CON)\d/i, 'connector'], [/^(SW|S)\d/i, 'button'], [/^(K|RLY)\d/i, 'relay'], [/^JP\d/i, 'jumper'], [/^TP\d/i, 'test-point'], [/^(H|MH)\d/i, 'mounting-hole'], [/^FID/i, 'mechanical'], [/^(AE|ANT)\d/i, 'antenna'],
];

/** Every part of the board with its kind and pins. */
export function partInfos(doc: Doc): PartInfo[] {
  const symbols = new Map<string, DocNode[]>();
  for (const n of doc.nodes.values()) {
    if (n.type !== 'symbol' || n.props.power) continue;
    const ref = String(n.props.ref ?? n.name);
    (symbols.get(ref) ?? symbols.set(ref, []).get(ref)!).push(n);
  }
  const ground = groundNets(doc);
  const parts: (PartInfo & { lib: string; foot: string })[] = [];
  for (const el of doc.nodes.values()) {
    if (el.type !== 'element') continue;
    const syms = symbols.get(el.name) ?? [];
    const names = new Map<string, DocNode>();
    for (const s of syms) for (const u of s.children) {
      const k = doc.nodes.get(u);
      if (k?.type === 'pin') names.set(String(k.props.number ?? k.name), k);
    }
    const pins: PartPin[] = [];
    for (const u of el.children) {
      const k = doc.nodes.get(u);
      if (k?.type !== 'pad') continue;
      const no = String(k.props.number ?? k.name);
      const pin = names.get(no);
      const net = typeof k.props.net === 'string' && !/^unconnected-/i.test(k.props.net.split('/').pop() ?? '') ? k.props.net : '';
      pins.push({ uid: k.uid, no, name: String(pin?.props.pinName ?? k.props.pinName ?? '').replace(/[~{}]/g, ''), type: String(pin?.props.pinType ?? k.props.pinType ?? ''), net });
    }
    const from = (...keys: string[]) => {
      for (const n of [...syms, el]) for (const k of keys) if (n.props[k]) return String(n.props[k]);
      return '';
    };
    const lib = from('partId', 'libId').replace(/^kicad:/, '');
    const foot = from('Footprint', 'footprint');
    const set = from('PartKind');
    const info = { uid: el.uid, ref: el.name, value: from('Value', 'value'), pins, lib, foot, kind: 'unknown' as ComponentKind, source: 'none' as PartInfo['source'] };
    const say = (kind: ComponentKind, source: PartInfo['source']) => ((info.kind = kind), (info.source = source));
    const has = (re: RegExp) => pins.some((p) => re.test(p.name));
    const byLib = LIBRARY.find(([re]) => re.test(lib)) ?? LIBRARY.find(([re]) => re.test(foot));
    const byRef = BY_REF.find(([re]) => re.test(el.name));
    if (isComponentKind(set)) say(set, 'set');
    else if (/^Battery_Management/i.test(lib)) say(has(SWITCH_PIN) || /charg/i.test(lib) ? 'charger' : 'ic', 'library');
    // The part number says surge protection where the drawing is a plain diode.
    else if (/^D\d/i.test(el.name) && /\b(TVS|SM[ABC]J|P6KE|PESD|ESD\d|USBLC)/i.test(info.value)) say('esd', 'reference and value');
    else if (byLib && !(byLib[1] === 'logic' && has(SWITCH_PIN))) say(byLib[1], 'library');
    else if (has(SWITCH_PIN) && (has(BOOT_PIN) || has(FEEDBACK_PIN))) say(has(/^BAT/i) ? 'charger' : 'switching-regulator', 'pins and nets');
    else if (pins.length >= 5 && has(/^(IN|INA|INB|IN\d|VIN|AIN\d*)[+\-]$/i)) say('analog', 'pins and nets');
    else if (/^C\d/i.test(el.name)) say('capacitor', 'reference and value');
    else if (/^R\d/i.test(el.name)) {
      const r = ohms(info.value);
      say(r !== null && r > 0 && r <= 0.1 ? 'shunt' : 'resistor', 'reference and value');
    } else if (byRef) say(/^D\d/i.test(el.name) && /\b(LED|RED|GREEN|BLUE|WHITE|YELLOW|AMBER)\b/i.test(info.value) ? 'led' : byRef[1], 'reference and value');
    else if (pins.length >= 5) say('ic', 'pins and nets');
    parts.push(info);
  }
  // Second look: what a two-terminal part does follows from the pins it is wired to.
  const onNet = new Map<string, { part: PartInfo; pin: PartPin }[]>();
  for (const part of parts) for (const pin of part.pins) if (pin.net) (onNet.get(pin.net) ?? onNet.set(pin.net, []).get(pin.net)!).push({ part, pin });
  const rails = supplyNets(parts, ground);
  const touches = (net: string, re: RegExp, not?: PartInfo) => (onNet.get(net) ?? []).some((x) => x.part !== not && x.part.pins.length > 2 && re.test(x.pin.name));
  for (const p of parts) {
    if (p.source === 'set') continue;
    const nets = [...new Set(p.pins.map((x) => x.net))].filter(Boolean);
    if (p.kind === 'capacitor' && nets.length === 2) {
      const [a, b] = nets as [string, string];
      const rail = ground.has(a) ? b : ground.has(b) ? a : null;
      const near = (rail ? [rail] : nets).flatMap((n) => onNet.get(n) ?? []);
      if (rail && near.some((x) => x.part.kind === 'crystal' || OSC_PIN.test(x.pin.name))) p.kind = 'load-capacitor';
      else if (rail && rails.has(rail)) {
        const f = farads(p.value);
        p.kind = isElectrolytic(p) || (f !== null && f > 47e-6) ? 'bulk-capacitor' : 'decoupling-capacitor';
      } else if (!rail && [a, b].some((n) => touches(n, BOOT_PIN)) && [a, b].some((n) => touches(n, SWITCH_PIN))) p.kind = 'bootstrap-capacitor';
      else continue;
      p.source = 'pins and nets';
    } else if (p.kind === 'resistor' && nets.some((n) => !ground.has(n) && touches(n, FEEDBACK_PIN))) ((p.kind = 'feedback-resistor'), (p.source = 'pins and nets'));
  }
  return parts;
}

export const isElectrolytic = (p: PartInfo & { foot?: string }): boolean => /(^|:)(CP_|C_Elec|CP_Elec)|electrolytic|\belko\b/i.test(`${p.foot ?? ''} ${p.value}`);

/** Nets that feed a pin of an integrated circuit, or come from one: rails. */
export function supplyNets(parts: PartInfo[], ground: Set<string>): Set<string> {
  const out = new Set<string>();
  for (const p of parts) {
    if (p.pins.length < 3) continue;
    for (const x of p.pins) if (x.net && !ground.has(x.net) && !SWITCH_PIN.test(x.name) && !BOOT_PIN.test(x.name) && (/^power_(in|out)$/.test(x.type) || (!/^(input|output|bidirectional|open_|tri)/.test(x.type) && SUPPLY_PIN.test(x.name)))) out.add(x.net);
  }
  return out;
}
/** A pin a rail feeds, or comes from. */
export const isSupplyPin = (pin: PartPin, rails: Set<string>): boolean => rails.has(pin.net) && (/^power_(in|out)$/.test(pin.type) || SUPPLY_PIN.test(pin.name)) && !/^(input|bidirectional|open_)/.test(pin.type);
