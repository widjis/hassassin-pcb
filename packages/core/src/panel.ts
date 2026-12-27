/**
 * A panel for fabrication: the board several times over in one piece, held together by V-cuts or by tabs with
 * mouse bites, with rails for the machines that place the parts. The project keeps the settings (`meta.panel`); the
 * panel itself is worked out when it is shown or exported, so it always holds the board as it is.
 *
 * Copy (0, 0) stands where the board is drawn, so the placement file of the single board fits it as well.
 */
import type { ArtItem, DrillHit } from './boardArt.ts';
import { fromIPath, isOuter, toIAreas, union } from './clip.ts';
import { boardOutline, collectCopper } from './copper.ts';
import { bodyBox } from './labels.ts';
import type { Doc, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';

export const PANEL_METHODS = ['vcut', 'tabs'] as const;
export const PANEL_RAILS = ['none', 'topBottom', 'leftRight', 'all'] as const;
export interface PanelSettings {
  cols: number;
  rows: number;
  method: (typeof PANEL_METHODS)[number];
  /** Room (mm) between boards for the router bit; V-cut boards touch. */
  gap: number;
  rails: (typeof PANEL_RAILS)[number];
  railWidth: number;
  /** Three marks for the camera of the placement machine, on both sides of the rails. */
  fiducials: boolean;
  /** Four bare holes in the rails to hold the panel. */
  tooling: boolean;
}
export const PANEL_DEFAULT: PanelSettings = { cols: 2, rows: 2, method: 'tabs', gap: 2, rails: 'topBottom', railWidth: 7, fiducials: true, tooling: true };

export interface PanelPlan {
  settings: PanelSettings;
  /** From the drawn board to each copy, row by row. */
  places: Vec2[];
  box: { minX: number; minY: number; maxX: number; maxY: number };
  width: number;
  height: number;
  /** What is routed: closed rings, the outside first. */
  rings: Vec2[][];
  vcuts: [Vec2, Vec2][];
  /** Mouse bites and tooling holes, not plated. */
  bites: DrillHit[];
  tooling: DrillHit[];
  fiducials: Vec2[];
  tabs: number;
  notes: string[];
}
/** The panel cannot be made like this; the message says why and what to do. */
export class PanelProblem extends Error {}

/** Copper disc and mask opening of a fiducial (mm). */
export const FIDUCIAL = { copper: 1, mask: 2 };
const TOOLING = 2;
const TAB = { widths: [5, 3], bite: 0.5, pitch: 0.8 };
/** Copper keeps this far from a V-cut, whose groove is wider at the surface. */
const VCUT_COPPER = 0.4;

export function panelOf(doc: Doc): PanelSettings | null {
  const m = doc.meta.panel as Partial<PanelSettings> | null | undefined;
  return m && typeof m === 'object' ? cleanPanel(m) : null;
}

/** Settings made whole and held within what can be made; throws PanelProblem on nonsense. */
export function cleanPanel(m: Partial<PanelSettings>): PanelSettings {
  const s = { ...PANEL_DEFAULT, ...m };
  const whole = (v: unknown, what: string) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 20) throw new PanelProblem(`${what} must be a whole number from 1 to 20.`);
    return n;
  };
  const mm = (v: unknown, lo: number, hi: number, what: string) => {
    const n = Number(v);
    if (!(n >= lo && n <= hi)) throw new PanelProblem(`${what} must be ${lo} to ${hi} mm.`);
    return n;
  };
  if (!PANEL_METHODS.includes(s.method)) throw new PanelProblem(`method must be one of ${PANEL_METHODS.join(', ')}.`);
  if (!PANEL_RAILS.includes(s.rails)) throw new PanelProblem(`rails must be one of ${PANEL_RAILS.join(', ')}.`);
  return { cols: whole(s.cols, 'cols'), rows: whole(s.rows, 'rows'), method: s.method, gap: mm(s.gap, 1.6, 10, 'gap'), rails: s.rails, railWidth: mm(s.railWidth, 4, 20, 'railWidth'), fiducials: s.fiducials === true, tooling: s.tooling === true };
}

const area2 = (l: Vec2[]) => l.reduce((a, p, i) => a + p.x * l[(i + 1) % l.length]!.y - l[(i + 1) % l.length]!.x * p.y, 0);
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const moved = (l: Vec2[], d: Vec2) => l.map((p) => ({ x: p.x + d.x, y: p.y + d.y }));

export function planPanel(doc: Doc, engine: StyleEngine, copper: string[], settings: PanelSettings): PanelPlan {
  const s = settings;
  const { loops } = boardOutline(doc, engine);
  const board = loops[0];
  if (!board) throw new PanelProblem('The board has no closed outline yet: draw one first (set_board_outline).');
  const xs = board.map((p) => p.x), ys = board.map((p) => p.y);
  const b = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  const w = b.maxX - b.minX, h = b.maxY - b.minY;
  const vcut = s.method === 'vcut';
  if (vcut && Math.abs(area2(board)) / 2 < w * h - 0.02) throw new PanelProblem('A V-cut runs straight through the whole panel, so the board has to be a rectangle with square corners. This one is not: use tabs.');
  const gap = vcut ? 0 : s.gap;
  const step = { x: w + gap, y: h + gap };
  const places: Vec2[] = [];
  for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) places.push({ x: c * step.x, y: r * step.y });
  const block = { minX: b.minX, minY: b.minY, maxX: b.maxX + (s.cols - 1) * step.x, maxY: b.maxY + (s.rows - 1) * step.y };
  const tb = s.rails === 'topBottom' || s.rails === 'all', lr = s.rails === 'leftRight' || s.rails === 'all';
  const out = gap + s.railWidth;
  const box = { minX: block.minX - (lr ? out : 0), minY: block.minY - (tb ? out : 0), maxX: block.maxX + (lr ? out : 0), maxY: block.maxY + (tb ? out : 0) };
  const notes: string[] = [];
  const shapes = collectCopper(doc, engine, copper);
  const parts = [...doc.nodes.values()].filter((n) => n.type === 'element' && engine.get(n.uid, 'enabled')?.value !== false).map((n) => ({ ref: n.name, box: bodyBox(doc, engine, n, copper) }));

  const rails: Vec2[][] = [];
  if (tb) rails.push(rect(box.minX, box.minY, box.maxX, box.minY + s.railWidth), rect(box.minX, box.maxY - s.railWidth, box.maxX, box.maxY));
  if (lr) rails.push(rect(box.minX, box.minY, box.minX + s.railWidth, box.maxY), rect(box.maxX - s.railWidth, box.minY, box.maxX, box.maxY));

  const vcuts: [Vec2, Vec2][] = [];
  const bites: DrillHit[] = [];
  const solid: Vec2[][] = [...rails];
  let tabs = 0;
  /** Sides without room for a tab. */
  const none: string[] = [];
  if (vcut) {
    solid.push(rect(box.minX, box.minY, box.maxX, box.maxY));
    const inX = (x: number) => x > box.minX + 1e-6 && x < box.maxX - 1e-6, inY = (y: number) => y > box.minY + 1e-6 && y < box.maxY - 1e-6;
    for (let c = 0; c <= s.cols; c++) if (inX(b.minX + c * w)) vcuts.push([{ x: b.minX + c * w, y: box.minY }, { x: b.minX + c * w, y: box.maxY }]);
    for (let r = 0; r <= s.rows; r++) if (inY(b.minY + r * h)) vcuts.push([{ x: box.minX, y: b.minY + r * h }, { x: box.maxX, y: b.minY + r * h }]);
    const d = (q: { minX: number; minY: number; maxX: number; maxY: number }) => Math.min(q.minX - b.minX, q.minY - b.minY, b.maxX - q.maxX, b.maxY - q.maxY);
    const near = Math.min(Infinity, ...shapes.filter((q) => q.edges.length || q.areas.length).map((q) => d(q.box)));
    if (near < VCUT_COPPER - 1e-6) notes.push(`Copper comes within ${Math.max(0, near).toFixed(2)} mm of a V-cut; most makers ask for ${VCUT_COPPER} mm. Pull it back (edgeClearance) or use tabs.`);
  } else {
    for (const p of places) solid.push(moved(board, p));
    // Tabs: the same places on every copy, where the edge is straight and no copper or part is near.
    const sides = [
      { name: 'left', len: h, at: (t: number, d: number): Vec2 => ({ x: b.minX - d, y: b.minY + t }) },
      { name: 'right', len: h, at: (t: number, d: number): Vec2 => ({ x: b.maxX + d, y: b.minY + t }) },
      { name: 'top', len: w, at: (t: number, d: number): Vec2 => ({ x: b.minX + t, y: b.minY - d }) },
      { name: 'bottom', len: w, at: (t: number, d: number): Vec2 => ({ x: b.minX + t, y: b.maxY + d }) },
    ] as const;
    interface Spot { t: number; d: number; od: number; tw: number }
    /** How far in from its box the board begins at `t` along a side. */
    const depth = (side: (typeof sides)[number], t: number): number => {
      let best = Infinity;
      const vertical = side.len === h && (side.name === 'left' || side.name === 'right');
      const line = side.at(t, 0);
      board.forEach((p, i) => {
        const q = board[(i + 1) % board.length]!;
        const [pa, qa, la] = vertical ? [p.y, q.y, line.y] : [p.x, q.x, line.x];
        if ((la < Math.min(pa, qa)) || la > Math.max(pa, qa) || Math.abs(pa - qa) < 1e-9) return;
        const k = (la - pa) / (qa - pa);
        const v = vertical ? p.x + (q.x - p.x) * k : p.y + (q.y - p.y) * k;
        best = Math.min(best, Math.abs(v - (vertical ? line.x : line.y)));
      });
      return best;
    };
    const holesOf = (side: (typeof sides)[number], t: number, d: number, tw: number): Vec2[] => {
      const n = Math.floor(tw / TAB.pitch);
      return Array.from({ length: n }, (_, i) => side.at(t + (i - (n - 1) / 2) * TAB.pitch, -d));
    };
    /** Tabs of a side: where on it, and how far in. Its opposite has to agree when boards stand next to each other. */
    const spots = (side: (typeof sides)[number], other: (typeof sides)[number] | null, tw: number = TAB.widths[0]!): Spot[] => {
      const good = (t: number) => {
        const over = (q: (typeof sides)[number]) => {
          const ds = [-0.5, -0.25, 0, 0.25, 0.5].map((k) => depth(q, t + k * (tw + 1)));
          if (ds.some((d) => d > 5 || Math.abs(d - ds[0]!) > 0.05)) return null;
          const d = ds[0]!, holes = holesOf(q, t, d, tw);
          const m = { minX: Math.min(...holes.map((p) => p.x)), minY: Math.min(...holes.map((p) => p.y)), maxX: Math.max(...holes.map((p) => p.x)), maxY: Math.max(...holes.map((p) => p.y)) };
          const near = (o: { minX: number; minY: number; maxX: number; maxY: number }, g: number) => o.minX < m.maxX + g && o.maxX > m.minX - g && o.minY < m.maxY + g && o.maxY > m.minY - g;
          const thick = TAB.bite / 2 + 0.25;
          if (parts.some((p) => near(p.box, 0.5))) return null;
          for (const c of shapes) {
            if (!near(c.box, thick)) continue;
            if (c.kind !== 'fill') return null;
            if (c.areas.some((a) => a[0]!.some((p) => holes.some((o) => Math.hypot(p.x - o.x, p.y - o.y) < thick)))) return null;
          }
          return d;
        };
        const d = over(side), od = other ? over(other) : 0;
        return d === null || od === null ? null : { t, d, od, tw };
      };
      const n = side.len >= 25 ? Math.max(2, Math.round(side.len / 40)) : 1;
      const found: Spot[] = [];
      for (let i = 0; i < n; i++) {
        const want = n === 1 ? side.len / 2 : side.len * (0.2 + (0.6 * i) / (n - 1));
        const reach = side.len / n / 2;
        for (let k = 0; k <= reach; k += 0.5) {
          const hit = [want + k, want - k].filter((t) => t > tw / 2 + 0.5 && t < side.len - tw / 2 - 0.5).map(good).find((q) => q);
          if (!hit || found.some((f) => Math.abs(f.t - hit.t) < tw + 2)) continue;
          found.push(hit);
          break;
        }
      }
      if (found.length) return found;
      const less = TAB.widths[TAB.widths.indexOf(tw) + 1];
      if (less) return spots(side, other, less);
      none.push(other ? `between ${side.name} and ${other.name} edge` : `${side.name} edge`);
      return found;
    };
    const [left, right, top, bottom] = sides;
    const add = (side: (typeof sides)[number], spot: Spot, p: Vec2, rail: boolean) => {
      const a = side.at(spot.t - spot.tw / 2, -spot.d - 0.01), z = side.at(spot.t + spot.tw / 2, gap + (rail ? 0.01 : spot.od + 0.01));
      solid.push(moved(rect(Math.min(a.x, z.x), Math.min(a.y, z.y), Math.max(a.x, z.x), Math.max(a.y, z.y)), p));
      for (const c of holesOf(side, spot.t, spot.d, spot.tw)) bites.push({ c: { x: c.x + p.x, y: c.y + p.y }, size: { x: TAB.bite, y: TAB.bite }, rot: 0 });
      tabs++;
    };
    const across = s.cols > 1 ? spots(right, left) : [], down = s.rows > 1 ? spots(bottom, top) : [];
    const far = (side: (typeof sides)[number], spot: Spot, p: Vec2) => {
      for (const c of holesOf(side, spot.t, spot.od, spot.tw)) bites.push({ c: { x: c.x + p.x, y: c.y + p.y }, size: { x: TAB.bite, y: TAB.bite }, rot: 0 });
    };
    places.forEach((p, i) => {
      const c = i % s.cols, r = Math.floor(i / s.cols);
      if (c + 1 < s.cols) for (const q of across) add(right, q, p, false), far(left, q, places[i + 1]!);
      if (r + 1 < s.rows) for (const q of down) add(bottom, q, p, false), far(top, q, places[i + s.cols]!);
    });
    const toRail = (side: (typeof sides)[number], on: boolean, pick: (c: number, r: number) => boolean) => {
      if (!on) return;
      const q = spots(side, null);
      places.forEach((p, i) => pick(i % s.cols, Math.floor(i / s.cols)) && q.forEach((k) => add(side, k, p, true)));
    };
    toRail(top, tb, (_, r) => r === 0);
    toRail(bottom, tb, (_, r) => r === s.rows - 1);
    toRail(left, lr, (c) => c === 0);
    toRail(right, lr, (c) => c === s.cols - 1);
  }

  const joined = union(toIAreas(solid));
  const outer = joined.filter(isOuter);
  if (outer.length !== 1) throw new PanelProblem(`The panel would fall into ${outer.length} pieces: no room for a tab ${none.join(', ') || 'on some side'} (it needs ${TAB.widths.at(-1)! + 1} mm of straight edge without copper, holes or parts${s.cols > 1 && s.rows > 1 ? ', at the same place on both boards' : ''}). Try rails all round, a single row or column, or keep copper and connectors off that edge.`);
  const rings = [...outer, ...joined.filter((p) => !isOuter(p))].map(fromIPath);
  for (const p of places) for (const l of loops.slice(1)) rings.push(moved(l, p));

  if (none.length) notes.push(`No tab ${none.join(', ')}: no straight edge there without copper, holes or parts. The panel still holds together.`);

  // ---- On the rails
  const fiducials: Vec2[] = [], tooling: DrillHit[] = [];
  const width = box.maxX - box.minX, height = box.maxY - box.minY, m = s.railWidth / 2;
  if (s.rails === 'none') {
    if (s.fiducials || s.tooling) notes.push('Without rails there is no place for fiducials and tooling holes.');
  } else {
    // Along the rails, from their ends; the hole first, the mark further in.
    const horizontal = tb, long = horizontal ? width : height;
    const at = (end: 0 | 1, side: 0 | 1, d: number): Vec2 => {
      const a = end ? long - d : d;
      return horizontal ? { x: box.minX + a, y: side ? box.maxY - m : box.minY + m } : { x: side ? box.maxX - m : box.minX + m, y: box.minY + a };
    };
    const hole = Math.max(4, m), mark = hole + 5;
    if (long < 2 * mark + 3) notes.push('The rails are too short for fiducials and tooling holes.');
    else {
      if (s.tooling) for (const e of [0, 1] as const) for (const q of [0, 1] as const) tooling.push({ c: at(e, q, hole), size: { x: TOOLING, y: TOOLING }, rot: 0 });
      // Three, not four: turned round, the panel looks different to the camera.
      if (s.fiducials) fiducials.push(at(0, 0, mark), at(1, 0, mark), at(0, 1, mark));
    }
  }

  // ---- What a person should know
  const over = parts.filter((p) => p.box.minX < b.minX - 0.05 || p.box.minY < b.minY - 0.05 || p.box.maxX > b.maxX + 0.05 || p.box.maxY > b.maxY + 0.05).map((p) => p.ref);
  if (over.length) notes.push(`${over.join(', ')} reach${over.length > 1 ? '' : 'es'} over the edge of the board: check that ${over.length > 1 ? 'they do' : 'it does'} not meet the next board or a rail.`);
  if (vcut) {
    const close = parts.filter((p) => /^C\d/i.test(p.ref) && Math.min(p.box.minX - b.minX, p.box.minY - b.minY, b.maxX - p.box.maxX, b.maxY - p.box.maxY) < 1).map((p) => p.ref);
    if (close.length) notes.push(`${close.join(', ')} within 1 mm of a V-cut: breaking the panel bends the board there, and ceramic capacitors can crack.`);
  }
  return { settings: s, places, box, width, height, rings, vcuts, bites, tooling, fiducials, tabs, notes };
}

/** Settings with rails that hold this board, for someone who did not choose any: top and bottom, else the sides, else all round. */
export function fitPanel(doc: Doc, engine: StyleEngine, copper: string[], m: Partial<PanelSettings>): PanelSettings {
  const first = cleanPanel(m);
  if (m.rails !== undefined) return first;
  for (const rails of ['topBottom', 'leftRight', 'all'] as const) {
    try {
      planPanel(doc, engine, copper, { ...first, rails });
      return { ...first, rails };
    } catch (e) {
      if (!(e instanceof PanelProblem)) throw e;
    }
  }
  return first;
}

/** One layer's art for every copy. */
export function panelArt(art: ArtItem[], places: Vec2[]): ArtItem[] {
  return places.flatMap((d) => art.map((a): ArtItem => (a.k === 'flash' ? { ...a, c: { x: a.c.x + d.x, y: a.c.y + d.y } } : a.k === 'stroke' ? { ...a, pts: moved(a.pts, d) } : { ...a, rings: a.rings.map((r) => moved(r, d)) })));
}
export const panelHoles = (hits: DrillHit[], places: Vec2[]): DrillHit[] => places.flatMap((d) => hits.map((h) => ({ ...h, c: { x: h.c.x + d.x, y: h.c.y + d.y } })));
