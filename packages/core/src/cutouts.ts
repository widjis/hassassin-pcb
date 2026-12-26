/**
 * Cut-outs in the board (docs/09-kicad-basics.md, K6): closed loops on Edge.Cuts inside the outline. The
 * largest loop is the board; a loop drawn as a cut-out (`props.cutout`) is never taken for it, however large.
 */
import { boardOutline, type BoardOutline } from './copper.ts';
import { pointInPolygon, segSegDist } from './geom.ts';
import type { Doc, Vec2 } from './model.ts';
import type { StyleEngine } from './style.ts';

export interface CutoutProblem {
  uids: string[];
  at: Vec2;
  message: string;
}

const boxOf = (l: Vec2[]) => {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of l) (b.minX = Math.min(b.minX, p.x)), (b.minY = Math.min(b.minY, p.y)), (b.maxX = Math.max(b.maxX, p.x)), (b.maxY = Math.max(b.maxY, p.y));
  return b;
};

/** A point where two loops cross or touch, or null. */
function meet(a: Vec2[], b: Vec2[]): Vec2 | null {
  const A = boxOf(a), B = boxOf(b);
  if (A.minX > B.maxX || B.minX > A.maxX || A.minY > B.maxY || B.minY > A.maxY) return null;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!, q = a[(i + 1) % a.length]!;
    if (Math.max(p.x, q.x) < B.minX || Math.min(p.x, q.x) > B.maxX || Math.max(p.y, q.y) < B.minY || Math.min(p.y, q.y) > B.maxY) continue;
    for (let j = 0; j < b.length; j++) if (segSegDist(p, q, b[j]!, b[(j + 1) % b.length]!) < 1e-6) return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  }
  return null;
}

/** Cut-outs that cannot be made: outside the board, across its edge, or meeting another cut-out. */
export function cutoutProblems(doc: Doc, engine: StyleEngine, outline: BoardOutline = boardOutline(doc, engine)): CutoutProblem[] {
  const out: CutoutProblem[] = [];
  const [board, ...cuts] = outline.loops;
  if (!board) return out;
  const uids = outline.uids.slice(1);
  cuts.forEach((c, i) => {
    const edge = meet(c, board);
    if (edge) out.push({ uids: uids[i]!, at: edge, message: 'A cut-out crosses the board edge; change the outline there instead' });
    else if (!pointInPolygon(c[0]!, board)) out.push({ uids: uids[i]!, at: c[0]!, message: 'A cut-out lies outside the board' });
    for (let j = 0; j < i; j++) {
      const o = cuts[j]!;
      const both = [...uids[i]!, ...uids[j]!];
      const at = meet(c, o);
      if (at) out.push({ uids: both, at, message: 'A cut-out crosses another cut-out; draw them as one' });
      else if (pointInPolygon(c[0]!, o) || pointInPolygon(o[0]!, c)) out.push({ uids: both, at: c[0]!, message: 'A cut-out lies inside another cut-out' });
    }
  });
  return out;
}
