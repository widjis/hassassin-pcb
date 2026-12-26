/**
 * The board's copper layers (docs/09-kicad-basics.md, K5): how many there are, and what follows when that
 * changes. The layer list (`meta.layers`), the stackup, plated holes, and keep-outs and pours that apply to
 * every layer change together, as ops of one undo step. A layer with copper on it cannot be taken away.
 */
import type { Op } from './commands.ts';
import { type Doc, type DocNode, type RuleValue } from './model.ts';
import { defaultStackup, type StackLayer, type Stackup } from './stackup.ts';
import type { StyleEngine } from './style.ts';

/** The numbers of copper layers offered; opened boards may have others. */
export const COPPER_COUNTS = [2, 4, 6, 8];

/** A layer as the project lists it (LayerInfo of the KiCad importer). */
export interface BoardLayer {
  name: string;
  index: number;
  kind: string;
  side: string;
  userName?: string;
}

const isCopper = (l: string) => /^(F|B|In\d+)\.Cu$/.test(l);

/** Names in stack order: F.Cu, In1.Cu …, B.Cu. */
export function copperNames(count: number): string[] {
  if (!COPPER_COUNTS.includes(count)) throw new Error('A board has 2, 4, 6 or 8 copper layers.');
  return ['F.Cu', ...Array.from({ length: count - 2 }, (_, i) => `In${i + 1}.Cu`), 'B.Cu'];
}

/** The copper layers a stackup lists, top to bottom. */
export const copperStackOf = (st: Stackup): string[] => st.layers.filter((l) => l.kind === 'copper').map((l) => l.name);

/** Why these are not the copper layers of a board, top to bottom; null when they are. */
export function copperOrderProblem(copper: string[]): string | null {
  const inner = copper.slice(1, -1).map((l) => Number(/^In(\d+)\.Cu$/.exec(l)?.[1] ?? 0));
  const ok = copper.length >= 2 && copper[0] === 'F.Cu' && copper[copper.length - 1] === 'B.Cu' && inner.every((n, i) => n > (inner[i - 1] ?? 0));
  return ok ? null : `Copper layers go from F.Cu through In1.Cu, In2.Cu … to B.Cu; given: ${copper.join(', ') || 'none'}.`;
}

/** The layer list with these copper layers; every other layer stays. */
export function withCopper<L extends BoardLayer>(layers: L[], copper: string[]): L[] {
  const old = new Map(layers.map((l) => [l.name, l]));
  const at = Math.max(0, layers.findIndex((l) => l.kind === 'copper'));
  const rest = layers.filter((l) => l.kind !== 'copper');
  const cu = copper.map((name): BoardLayer => old.get(name) ?? { name, index: 0, kind: 'copper', side: name === 'F.Cu' ? 'front' : name === 'B.Cu' ? 'back' : 'inner' });
  return [...rest.slice(0, at), ...cu, ...rest.slice(at)].map((l, index) => ({ ...l, index }) as L);
}

/** A preset for the new layers with the same thickness; copper and mask layers that stay keep their own. */
function stackupFor(old: Stackup, copper: string[]): Stackup {
  const st = defaultStackup(copper, old.thickness, { flex: old.layers.some((l) => l.flex) });
  const kept = new Map(old.layers.filter((l) => l.kind !== 'dielectric').map((l) => [l.name, l]));
  const layers = st.layers.map((l): StackLayer => (l.kind !== 'dielectric' && kept.get(l.name)) || l);
  return { layers, thickness: +layers.reduce((s, l) => s + l.thickness, 0).toFixed(3) };
}

export interface CopperChange {
  ops: Op[];
  added: string[];
  removed: string[];
  /** Layers that cannot go, with what is on them: "In1.Cu: 3 traces (GND)". Then there are no ops. */
  held: string[];
  /** Some pour follows the board's layers and has to be filled again. */
  refill: boolean;
}

const KIND: Record<string, string> = { trace: 'trace', via: 'via', fill: 'pour', pad: 'pad', text: 'text', zone: 'keep-out area' };

/** Change the copper layers to `next` (top to bottom). `stackup` is the one to use; default: one that fits. */
export function copperLayersOps(doc: Doc, engine: StyleEngine, layers: BoardLayer[], next: string[], stackup?: Stackup): CopperChange {
  const problem = copperOrderProblem(next);
  if (problem) throw new Error(problem);
  const old = layers.filter((l) => l.kind === 'copper').map((l) => l.name);
  const added = next.filter((l) => !old.includes(l));
  const removed = old.filter((l) => !next.includes(l));
  const r: CopperChange = { ops: [], added, removed, held: [], refill: false };
  if (added.length || removed.length) r.ops.push({ op: 'setMeta', key: 'layers', value: withCopper(layers, next) });
  const st = stackup ?? (doc.meta.stackup && r.ops.length ? stackupFor(doc.meta.stackup as Stackup, next) : null);
  if (st) r.ops.push({ op: 'setMeta', key: 'stackup', value: st });
  if (!added.length && !removed.length) return r;

  // What is on each layer that goes: kind → count and nets.
  const on = new Map(removed.map((l) => [l, new Map<string, { n: number; nets: Set<string> }>()]));
  const hold = (layer: string, what: string, net?: string) => {
    const m = on.get(layer);
    if (!m) return;
    const e = m.get(what) ?? { n: 0, nets: new Set<string>() };
    e.n++;
    if (net) e.nets.add(net);
    m.set(what, e);
  };
  const netOf = (n: DocNode) => {
    const p = n.parent ? doc.nodes.get(n.parent) : undefined;
    return typeof n.props.net === 'string' && n.props.net ? n.props.net : p?.type === 'net' && p.name !== '(no net)' ? p.name : undefined;
  };
  const list = (uid: string, name: string) => {
    const v = engine.get(uid, name)?.value;
    return Array.isArray(v) ? (v as string[]) : null;
  };
  const wild = (ls: string[]) => ls.includes('*') || ls.includes('*.Cu');
  const everyOld = (ls: string[]) => old.every((l) => ls.includes(l));
  const gone = (l: string) => removed.includes(l);
  const setList = (uid: string, value: string[]) => r.ops.push({ op: 'setRule', uid, name: 'layers', decl: { name: 'layers', value } });
  /** The list with all of the new copper, its other layers after it as they were. */
  const all = (ls: string[]) => [...next, ...ls.filter((l) => !isCopper(l))];

  for (const n of doc.nodes.values()) {
    if (n.type === 'net') {
      const want = list(n.uid, 'pourLayers');
      if (want && !wild(want)) for (const l of want) if (!n.children.some((c) => doc.nodes.get(c)?.type === 'fill' && list(c, 'layers')?.includes(l))) hold(l, 'pour', n.name);
      continue;
    }
    const layer = engine.get(n.uid, 'layer')?.value;
    if (typeof layer === 'string' && gone(layer) && n.type !== 'element') hold(layer, KIND[n.type] ?? (n.props.teardrop ? 'teardrop' : 'drawing'), netOf(n));
    const ls = list(n.uid, 'layers');
    if (!ls || (n.type !== 'pad' && n.type !== 'via' && n.type !== 'fill' && n.type !== 'zone')) continue;
    if (wild(ls)) {
      if (n.type === 'fill') r.refill = true;
      continue;
    }
    const left = ls.filter((l) => !gone(l));
    if (n.type === 'via') {
      // Only the ends count: from the first to the last layer named.
      const idx = ls.map((l) => old.indexOf(l)).filter((i) => i >= 0);
      const ends = idx.length >= 2 ? [old[Math.min(...idx)]!, old[Math.max(...idx)]!] : [];
      if (ends.some(gone)) for (const l of new Set(ends)) hold(l, 'via', netOf(n));
      else if (left.length < ls.length) setList(n.uid, left);
      continue;
    }
    if (n.type === 'fill') {
      const net = n.parent ? doc.nodes.get(n.parent) : undefined;
      const want = n.props.auto && net?.type === 'net' ? list(net.uid, 'pourLayers') : null;
      if (want && wild(want)) {
        setList(n.uid, next);
        r.refill = true;
      } else for (const l of ls) hold(l, 'pour', netOf(n));
      continue;
    }
    // A plated hole goes through every layer, and an area drawn on every layer means every layer.
    if (everyOld(ls) && (n.type === 'zone' || ['through', 'npth'].includes(String(engine.get(n.uid, 'padType')?.value)))) setList(n.uid, all(ls));
    else if (left.length < ls.length) {
      if (left.some(isCopper)) setList(n.uid, left);
      else for (const l of ls) hold(l, KIND[n.type]!, netOf(n));
    }
  }

  // Rules of the project that name a layer that goes.
  let rules = false;
  const rulesets = doc.rulesets.map((s) => ({
    ...s,
    rules: s.rules.map((d) => {
      if (d.name === 'layers' && Array.isArray(d.value) && (d.value as string[]).some(gone) && (d.value as string[]).some((l) => isCopper(l) && !gone(l))) {
        rules = true;
        return { ...d, value: (d.value as string[]).filter((l) => !gone(l)) as RuleValue };
      }
      for (const l of removed) if (d.value === l || (Array.isArray(d.value) && (d.value as unknown[]).includes(l))) hold(l, `rule for “${s.selector}”`);
      return d;
    }),
  }));
  if (rules) r.ops.push({ op: 'setRulesets', rulesets });

  for (const [layer, m] of on) {
    if (!m.size) continue;
    const parts = [...m].map(([what, e]) => {
      const nets = [...e.nets];
      return `${what.startsWith('rule') ? what : `${e.n} ${what}${e.n === 1 ? '' : 's'}`}${nets.length ? ` (${nets.slice(0, 4).join(', ')}${nets.length > 4 ? ', …' : ''})` : ''}`;
    });
    r.held.push(`${layer}: ${parts.join(', ')}`);
  }
  if (r.held.length) r.ops = [];
  return r;
}
