/**
 * The placement rulebook (docs/10-agent-eyes.md, E3a): how each kind of component is placed, why, and where that
 * is written. Every source below was opened and the page checked on 2026-12-27; the words are our own.
 *
 * A limit stands here only when the source gives a number, or says something that is one ("at the edge"). Where a
 * source says "as close as possible" the measure is shown without a verdict: that is what it says.
 * A new rule enters with a source and the owner's approval.
 */
import type { Op } from './commands.ts';
import type { Doc } from './model.ts';
import type { StyleEngine } from './style.ts';
import { COMPONENT_KINDS, isComponentKind, partInfos, type ComponentKind, type PartInfo } from './partKind.ts';
import { comparePlacement, MEASURES, measurePlacement, type MeasureChange, type MeasureId, type Measurement, type PlacementReport } from './placement.ts';

export interface RuleSource {
  title: string;
  /** Page of the document, or the heading for a web page. */
  at: string;
  url: string;
}
export interface PlacementRule {
  id: string;
  /** Kinds it is for; null is every part. */
  kinds: ComponentKind[] | null;
  rule: string;
  why: string;
  /** The measure that checks it; none: a person or the agent has to look. */
  measure?: MeasureId;
  /** At most (or at least, for a measure where more is better), in the unit of the measure. */
  limit?: number;
  strict: 'must' | 'should';
  /** What the number leaves out, or how it was read from the source. */
  note?: string;
  sources: RuleSource[];
}

const S = {
  an1149: (at: string): RuleSource => ({ title: 'TI SNVA021C, AN-1149 Layout Guidelines for Switching Power Supplies', at, url: 'https://www.ti.com/lit/pdf/snva021' }),
  an1229: (at: string): RuleSource => ({ title: 'TI SNVA054C, AN-1229 SIMPLE SWITCHER PCB Layout Guidelines', at, url: 'https://www.ti.com/lit/pdf/snva054' }),
  motor: (at: string): RuleSource => ({ title: 'TI SLVA959B, Best Practices for Board Layout of Motor Drivers', at, url: 'https://www.ti.com/lit/pdf/slva959' }),
  esd: (at: string): RuleSource => ({ title: 'TI SLVA680A, ESD Protection Layout Guide', at, url: 'https://www.ti.com/lit/pdf/slva680' }),
  ldo: (at: string): RuleSource => ({ title: 'TI TLV755P datasheet (Rev. D)', at, url: 'https://www.ti.com/lit/ds/symlink/tlv755p.pdf' }),
  charger: (at: string): RuleSource => ({ title: 'TI SLUSDV2C, BQ25798 datasheet', at, url: 'https://www.ti.com/lit/ds/symlink/bq25798.pdf' }),
  driver: (at: string): RuleSource => ({ title: 'TI UCC27624 datasheet (Rev. E)', at, url: 'https://www.ti.com/lit/ds/symlink/ucc27624.pdf' }),
  osc: (at: string): RuleSource => ({ title: 'ST AN2867 Rev 25, Guidelines for oscillator design', at, url: 'https://www.st.com/resource/en/application_note/an2867-oscillator-design-guide-for-stm8afals-and-stm32-microcontrollers-stmicroelectronics.pdf' }),
  emc: (at: string): RuleSource => ({ title: 'ST AN1709, EMC design guide for STM8, STM32 and legacy MCUs', at, url: 'https://www.st.com/resource/en/application_note/an1709-emc-design-guide-for-stm8-stm32-and-legacy-mcus-stmicroelectronics.pdf' }),
  mchp: { title: 'Microchip dsPIC33A online documentation, External Oscillator Layout Guidance', at: 'section 2.6', url: 'https://onlinedocs.microchip.com/oxy/GUID-04B5982F-17EC-4A6E-B7FE-72DF0A5463B9-en-US-3/GUID-AA04B64F-3C38-4E1C-8B51-49DE3CFE2419.html' } as RuleSource,
  emi: (at: string): RuleSource => ({ title: 'TI SZZA009, PCB Design Guidelines For Reduced EMI', at, url: 'https://www.ti.com/lit/pdf/szza009' }),
  usb: (at: string): RuleSource => ({ title: 'TI SPRABT8A, AM335x and AM43xx USB Layout Guidelines', at, url: 'https://www.ti.com/lit/pdf/sprabt8' }),
  hs: (at: string): RuleSource => ({ title: 'TI SLLA414A, High-Speed Layout Guidelines for Signal Conditioners and USB Hubs', at, url: 'https://www.ti.com/lit/pdf/slla414' }),
  esp: (at: string): RuleSource => ({ title: 'Espressif, ESP-WROOM-02 PCB Design and Module Placement Guide', at, url: 'https://espressif.com/sites/default/files/documentation/esp-wroom-02_pcb_design_and_module_placement_guide_0.pdf' }),
  temp: (at: string): RuleSource => ({ title: 'TI SNOAA01, Ambient Temperature Measurement Layout Considerations', at, url: 'https://www.ti.com/lit/pdf/snoaa01' }),
  smt: (at: string): RuleSource => ({ title: 'TI SNOA967A, Temperature sensors: PCB guidelines for surface mount devices', at, url: 'https://www.ti.com/lit/pdf/snoa967' }),
  elko: (at: string): RuleSource => ({ title: 'Nichicon CAT.8101H, General Descriptions of Aluminum Electrolytic Capacitors', at, url: 'https://www.nichicon.co.jp/english/products/pdf/aluminum.pdf' }),
  flex: (at: string): RuleSource => ({ title: 'Vishay 49088, technical paper on flexure of multilayer ceramic capacitors', at, url: 'https://www.vishay.com/docs/49088/49088_technicalpaper.pdf' }),
  murata: { title: 'Murata, Strain Crack Mechanism and Preventive Measures for Multilayer Ceramic Capacitors', at: 'section 5', url: 'https://article.murata.com/article/strain-crack-mechanism-and-preventive-measures-for-mlcc' } as RuleSource,
  relay: { title: 'TE Connectivity, The Application of Relay Coil Suppression with DC Relays', at: 'Types of Transient Suppression', url: 'https://www.te.com/en/products/relays-and-contactors/electromechanical-relays/intersection/relay-coil-suppression-dc-relays.html' } as RuleSource,
  learn: { title: 'LearnEMC, Good EMC Design Guidelines', at: 'Component Selection and Placement', url: 'https://learnemc.com/other-good-emc-design-guidelines' } as RuleSource,
  ptc: { title: 'Murata, Resettable Fuses, Design Reference Guide', at: 'How to Select a Resettable Fuse', url: 'https://www.murata.com/en-eu/products/thermistor/ptc/design-development/guide/resettable-fuse' } as RuleSource,
};
const CONVERTERS: ComponentKind[] = ['switching-regulator', 'charger'];

export const PLACEMENT_RULES: PlacementRule[] = [
  { id: 'decoupling', kinds: null, rule: 'Put a ceramic capacitor right at each supply pin, the smallest value nearest, on the side of the chip and with no via between capacitor and pin.', why: 'Inductance of the track in between keeps the capacitor from supplying fast current, and the supply pin rings.', measure: 'decoupling', limit: 5, strict: 'should', sources: [S.motor('page 20')] },
  { id: 'bulk-entry', kinds: ['bulk-capacitor'], rule: 'Put bulk capacitors where the power comes onto the board, or at the part that draws the large current.', why: 'They supply the slow, large part of the current; the small capacitors at the pins do the fast part.', strict: 'should', sources: [S.motor('page 19')] },
  { id: 'electrolytic-heat', kinds: ['bulk-capacitor', 'capacitor'], rule: 'Keep parts that get hot away from electrolytic capacitors, also on the other side of the board under them.', why: 'Heat dries them out and shortens their life.', measure: 'heat', strict: 'should', sources: [S.elko('page 10')] },
  { id: 'ceramic-stress', kinds: ['decoupling-capacitor', 'bulk-capacitor', 'capacitor', 'bootstrap-capacitor', 'load-capacitor'], rule: 'Keep ceramic capacitors away from the board edge, separation lines and screw holes, and lay them along the edge, not across it.', why: 'The board bends most there when it is separated, screwed down or plugged, and ceramic cracks, often into a short circuit.', measure: 'board-stress', limit: 5, strict: 'should', note: 'Murata names 10 mm as an example. Small sizes and boards that are milled apart stand more; change the limit for the project if yours are.', sources: [S.flex('page 2'), S.murata] },

  { id: 'ldo-capacitors', kinds: ['linear-regulator'], rule: 'Put the input and the output capacitor right at the regulator, with copper to carry its heat away.', why: 'The output capacitor is part of the control loop, and the input one keeps the supply steady.', measure: 'decoupling', strict: 'must', sources: [S.ldo('page 21')] },

  { id: 'converter-input', kinds: CONVERTERS, rule: 'Place the input ceramic capacitor first, right at the supply and ground pins; for a converter that also switches its output side, the same there. Then the catch diode, if it has one. Everything else after that.', why: 'The current in this loop is switched on and off in nanoseconds; its area sets the voltage spikes and the radiation.', measure: 'hot-loop', strict: 'must', sources: [S.an1229('pages 7 and 8'), S.charger('page 139')] },
  { id: 'converter-bootstrap', kinds: CONVERTERS, rule: 'Put the bootstrap capacitor right at the converter.', why: 'It drives the upper switch with short, high current pulses.', measure: 'bootstrap', strict: 'should', sources: [S.motor('page 19')] },
  { id: 'converter-feedback', kinds: [...CONVERTERS, 'linear-regulator'], rule: 'Put the feedback divider at the feedback pin and bring the output voltage to it with a track, not the other way round.', why: 'The feedback node has a high impedance and picks up noise; the output does not.', measure: 'feedback', strict: 'must', sources: [S.an1229('page 13')] },
  { id: 'feedback-noise', kinds: ['feedback-resistor', ...CONVERTERS, 'analog', 'sensor'], rule: 'Keep feedback, compensation and other sensitive nodes away from the inductor and the switching node.', why: 'Their field couples into the control loop or the measurement.', measure: 'sensitive', strict: 'must', sources: [S.an1149('page 2'), S.charger('page 139')] },
  { id: 'inductor-group', kinds: ['inductor'], rule: 'Put the inductor, the output capacitors and the output diode close together, and away from quiet circuits.', why: 'The paths with high current stay short, and the field stays in one place.', strict: 'should', sources: [S.an1149('page 2')] },
  { id: 'charger-battery', kinds: ['charger'], rule: 'Put the capacitors of the battery pins and of the internal supply close to their pins, on the side of the charger; route battery and temperature sensing away from the switching nodes.', why: 'The charger measures the battery while it switches amperes next to it.', measure: 'decoupling', strict: 'must', sources: [S.charger('page 139')] },

  { id: 'crystal-near', kinds: ['crystal'], rule: 'Put the crystal on the side of the chip, as close to the oscillator pins as possible and at most 12 mm away.', why: 'Long tracks add capacitance, pick up noise and radiate.', measure: 'crystal', limit: 12, strict: 'must', note: 'Some radio chips want a small gap as well (Espressif: at least 2.7 mm for the ESP32), so look at the guide of the chip.', sources: [S.mchp, S.osc('page 45')] },
  { id: 'crystal-load', kinds: ['load-capacitor', 'crystal'], rule: 'Put the load capacitors next to the crystal, on the same side, with their ground at the oscillator ground.', why: 'Their loop carries the oscillator current; its size changes the start-up and the noise.', measure: 'crystal-load', strict: 'must', sources: [S.mchp, S.emc('page 21')] },
  { id: 'crystal-quiet', kinds: ['crystal', 'oscillator'], rule: 'Keep fast signals, inductors, analog circuits and connectors away from the oscillator, and other tracks out from under it.', why: 'It disturbs them, and they shift or stop it.', strict: 'should', sources: [S.osc('page 45'), S.emi('page 16')] },
  { id: 'mcu-zone', kinds: ['microcontroller'], rule: 'Put the microcontroller near its regulator, the regulator near the power entry, slower circuits further off and analog ones furthest.', why: 'Fast currents stay in a small area and do not cross the quiet parts of the board.', strict: 'should', sources: [S.emi('page 16')] },

  { id: 'esd-first', kinds: ['esd'], rule: 'Put the protection part as near to the connector as the design rules allow, and the chip it protects much further along the same track.', why: 'The inductance before the protection part lets the pulse rise; the one behind it helps to keep the pulse out of the chip.', measure: 'esd-share', limit: 100, strict: 'must', note: 'The source gives no number. 100 % is the least that "further" can mean: the chip not nearer than the connector.', sources: [S.esd('pages 4 and 9')] },
  { id: 'esd-near', kinds: ['esd'], rule: 'Nothing between the connector and the protection part: no branch, no unprotected circuit beside the track.', why: 'What lies before the protection part gets the whole pulse.', measure: 'esd', strict: 'must', sources: [S.esd('page 9'), S.hs('page 22')] },
  { id: 'usb-near', kinds: ['usb-connector'], rule: 'Put the USB chip near the connector, protection parts right at the connector and a common-mode choke behind them; keep the pair away from crystals, switching regulators and mounting holes.', why: 'The pair carries small fast signals and is touched from outside.', strict: 'should', sources: [S.usb('pages 3 and 6'), S.hs('pages 12 and 22')] },
  { id: 'usb-match', kinds: ['usb-connector'], rule: 'Place the parts of a USB 2.0 pair so that both nets can be equally long: at most 3.8 mm (150 mil) apart.', why: 'A difference in length turns part of the signal into common mode, which radiates.', measure: 'pair-mismatch', limit: 3.8, strict: 'should', note: 'Before routing this is the difference in straight lines; the routed length is what counts in the end.', sources: [S.usb('page 3')] },
  { id: 'connector-edge', kinds: ['connector', 'usb-connector'], rule: 'Put the connectors at the edge, on one edge or at one corner if possible, with no fast circuit between two of them.', why: 'A fast circuit between two cables drives a voltage from one to the other, and the cables radiate it.', measure: 'connector-edge', strict: 'should', note: 'Connectors inside the board (between two boards, for programming) are fine; the program cannot tell them apart.', sources: [S.learn] },

  { id: 'antenna-edge', kinds: ['radio-module', 'antenna'], rule: 'Put a module with a printed antenna at the edge of the board, the antenna over the edge or over a cut-out, else with no copper under it and at least 5 mm free around it. Never in the middle.', why: 'Board material and copper near the antenna detune and shield it.', measure: 'antenna-edge', limit: 0.5, strict: 'must', note: 'At the edge is read as within 0.5 mm. Not for a module with a socket for an outside antenna: switch it off for the project then.', sources: [S.esp('pages 2, 4 and 5')] },

  { id: 'sensor-heat', kinds: ['sensor'], rule: 'Put a temperature sensor away from parts that get warm: 7.6 mm from one at 40 °C, 15 mm at 60 °C, 38 mm at 100 °C (in air at 20 °C); in a corner, or behind a slot in the board.', why: 'It measures the board more than the air.', measure: 'heat', limit: 7.6, strict: 'must', note: 'The limit is that of the coolest case in the source. How hot a part gets is not measured here.', sources: [S.temp('page 1, table 1'), S.smt('page 13')] },
  { id: 'analog-zone', kinds: ['analog', 'sensor'], rule: 'Put analog circuits furthest from the fast logic and the power entry, with their filters at the amplifier pins.', why: 'The filter only helps against noise picked up before it.', strict: 'should', sources: [S.emi('page 16'), S.motor('page 34')] },
  { id: 'shunt-near', kinds: ['shunt'], rule: 'Put the shunt close to the amplifier that reads it, wired from its pads with two tracks side by side.', why: 'Millivolts are read here; every loop between them picks up more.', measure: 'shunt', strict: 'must', sources: [S.motor('page 32')] },

  { id: 'gate-near', kinds: ['gate-driver', 'mosfet'], rule: 'Put the gate driver as close as possible to the transistor it drives.', why: 'The gate loop carries amperes; its inductance makes the gate ring and slows the switching.', measure: 'gate', strict: 'must', sources: [S.driver('pages 24 and 25')] },
  { id: 'gate-supply', kinds: ['gate-driver'], rule: 'Put a 100 nF ceramic capacitor less than 1 mm from the supply pin of the driver, and one of 1 µF or more beside it.', why: 'The gate current comes out of these capacitors.', measure: 'decoupling', limit: 1, strict: 'should', note: 'The figure is from the datasheet of one driver (UCC27624); the datasheet of yours goes before it.', sources: [S.driver('page 24')] },

  { id: 'fuse-heat', kinds: ['fuse'], rule: 'Keep parts that get hot away from a resettable fuse.', why: 'It trips by its own temperature, so heat from outside lowers the current it holds.', strict: 'should', sources: [S.ptc] },
  { id: 'relay-diode', kinds: ['relay'], rule: 'Put the diode or suppressor across the coil, close to the relay.', why: 'The coil current runs on through it when the switch opens; the loop should be small.', strict: 'should', sources: [S.relay] },
  { id: 'hole-clear', kinds: ['mounting-hole'], rule: 'Keep ceramic capacitors, crystals and fast pairs away from the screws.', why: 'The board bends at a screw when it is tightened.', strict: 'should', note: 'The distance is checked from the side of each ceramic capacitor.', sources: [S.murata, S.usb('page 3')] },
];

// ---------------------------------------------------------------- the project's own

/** A limit of this project: from the datasheet of one part, or set by the user. */
export interface OwnLimit {
  id: string;
  /** Uid of the board part it is for; else `kind`; neither: every part. */
  part?: string;
  kind?: ComponentKind;
  measure: MeasureId;
  limit: number;
  source: string;
  level: 'datasheet' | 'project';
}
export interface PlacementSettings {
  off: string[];
  limits: Record<string, number>;
  own: OwnLimit[];
}
const KEY = 'placementRules';
export function placementSettings(doc: Doc): PlacementSettings {
  const m = (doc.meta[KEY] ?? {}) as Partial<PlacementSettings>;
  return {
    off: Array.isArray(m.off) ? m.off.filter((x) => typeof x === 'string') : [],
    limits: Object.fromEntries(Object.entries(m.limits ?? {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v))),
    own: (Array.isArray(m.own) ? m.own : []).filter((o) => o && typeof o.id === 'string' && Object.hasOwn(MEASURES, o.measure) && Number.isFinite(o.limit)),
  };
}
export function placementSettingsOp(doc: Doc, change: Partial<PlacementSettings>): Op {
  const s = { ...placementSettings(doc), ...change };
  const empty = !s.off.length && !Object.keys(s.limits).length && !s.own.length;
  return { op: 'setMeta', key: KEY, value: empty ? null : s };
}

export type RuleLevel = 'datasheet' | 'project' | 'kind' | 'general';
const RANK: Record<RuleLevel, number> = { datasheet: 0, project: 1, kind: 2, general: 3 };
export interface AppliedRule {
  id: string;
  level: RuleLevel;
  rule: string;
  why?: string;
  measure?: MeasureId;
  limit?: number;
  strict: 'must' | 'should';
  note?: string;
  sources: RuleSource[];
}
/** The rules for a part, the most specific first. An unknown kind gets the general ones only. */
export function rulesForPart(doc: Doc, part: { uid?: string; kind: ComponentKind }): AppliedRule[] {
  const s = placementSettings(doc);
  const out: AppliedRule[] = [];
  for (const o of s.own) {
    if (o.part ? o.part !== part.uid : o.kind && o.kind !== part.kind) continue;
    const d = MEASURES[o.measure];
    out.push({ id: o.id, level: o.level, rule: `${d.title}: ${d.better === 'lower' ? 'at most' : 'at least'} ${o.limit} ${d.unit}.`, measure: o.measure, limit: o.limit, strict: 'must', sources: [{ title: o.source, at: '', url: '' }] });
  }
  for (const r of PLACEMENT_RULES) {
    if (s.off.includes(r.id) || (r.kinds && !r.kinds.includes(part.kind))) continue;
    const { kinds, limit, ...rest } = r;
    const own = s.limits[r.id];
    // Changed for this project: the number is the project's, the words stay the book's.
    out.push({ ...rest, level: own !== undefined ? 'project' : kinds ? 'kind' : 'general', ...(own !== undefined ? { limit: own, sources: [{ title: 'Limit set for this project', at: '', url: '' }, ...r.sources] } : limit !== undefined ? { limit } : {}) });
  }
  return out.map((r, i) => ({ r, i })).sort((a, b) => RANK[a.r.level] - RANK[b.r.level] || a.i - b.i).map((x) => x.r);
}

export interface Verdict {
  ok: boolean;
  limit: number;
  rule: string;
  level: RuleLevel;
  strict: 'must' | 'should';
  source: string;
}
export interface Judged extends Measurement {
  verdict?: Verdict;
  /** Rules with another limit that the one above goes before, in words. */
  overrides?: string[];
}
export interface JudgedReport extends PlacementReport {
  measurements: Judged[];
}
export const sourceText = (s: RuleSource): string => (s.at ? `${s.title}, ${s.at}` : s.title);
export const withinLimit = (measure: MeasureId, value: number, limit: number): boolean => (MEASURES[measure].better === 'lower' ? value <= limit + 1e-6 : value >= limit - 1e-6);

/** The measures with the limits that apply to them. No limit: no verdict. */
export function placementReport(doc: Doc, engine: StyleEngine, copper: string[]): JudgedReport {
  const r = measurePlacement(doc, engine, copper);
  const kinds = new Map<string, PartInfo>(partInfos(doc).map((p) => [p.uid, p]));
  const cache = new Map<string, AppliedRule[]>();
  const rules = (uid: string) => cache.get(uid) ?? cache.set(uid, rulesForPart(doc, { uid, kind: kinds.get(uid)?.kind ?? 'unknown' })).get(uid)!;
  return {
    ...r,
    measurements: r.measurements.map((m): Judged => {
      const list = rules(m.subject).filter((x) => x.measure === m.measure && x.limit !== undefined);
      const top = list[0];
      if (!top) return m;
      const others = list.slice(1).filter((x) => x.limit !== top.limit).map((x) => `${x.id} (${x.level}): ${x.limit} ${m.unit}`);
      return { ...m, verdict: { ok: withinLimit(m.measure, m.value, top.limit!), limit: top.limit!, rule: top.id, level: top.level, strict: top.strict, source: sourceText(top.sources[0]!) }, ...(others.length ? { overrides: others } : {}) };
    }),
  };
}

export interface JudgedChange extends MeasureChange {
  /** Whether it kept its limit before and keeps it now. */
  limit?: { value: number; before: boolean | null; after: boolean | null; rule: string };
}
export function compareJudged(before: JudgedReport, after: JudgedReport): JudgedChange[] {
  const a = new Map(before.measurements.map((m) => [m.key, m]));
  const b = new Map(after.measurements.map((m) => [m.key, m]));
  return comparePlacement(before, after).map((c) => {
    const v = b.get(c.key)?.verdict ?? a.get(c.key)?.verdict;
    return v ? { ...c, limit: { value: v.limit, before: a.get(c.key)?.verdict?.ok ?? null, after: b.get(c.key)?.verdict?.ok ?? null, rule: v.rule } } : c;
  });
}

export const kindName = (k: string): string => (isComponentKind(k) ? COMPONENT_KINDS[k] : k);
