import { describe, expect, it } from 'vitest';
import { padSolder, pinIn, pinSolder, type Surface } from '../src/render/solder.ts';

const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
/** The triangles of a box. */
function box(x0: number, y0: number, h0: number, x1: number, y1: number, h1: number): number[] {
  const c = [[x0, y0, h0], [x1, y0, h0], [x1, y1, h0], [x0, y1, h0], [x0, y0, h1], [x1, y0, h1], [x1, y1, h1], [x0, y1, h1]];
  return [[0, 1, 2], [0, 2, 3], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]].flat().flatMap((i) => c[i]!);
}
/** The highest solder within `r` of a point. */
function at(s: Surface, x: number, y: number, r = 0.06): number {
  let h = -1;
  for (let i = 0; i < s.points.length; i += 3) if (Math.hypot(s.points[i]! - x, s.points[i + 1]! - y) < r) h = Math.max(h, s.points[i + 2]!);
  return h;
}
const heights = (s: Surface) => s.points.filter((_, i) => i % 3 === 2);

describe('solder in the 3D view', () => {
  const pad = rect(0, 0, 1.2, 1.2);

  it('climbs up the end of a chip and runs out to the edge of the pad', () => {
    const s = padSolder(pad, box(0.6, 0.1, 0, 2, 1.1, 0.8))!;
    expect(at(s, 0.55, 0.6)).toBeGreaterThan(0.3);
    expect(at(s, 0.3, 0.6)).toBeLessThan(at(s, 0.55, 0.6));
    expect(at(s, 0.02, 0.6)).toBeLessThan(0.05);
    expect(Math.max(...heights(s))).toBeLessThanOrEqual(0.64);
    for (let i = 0; i < s.points.length; i += 3) expect(s.points[i]! >= -1e-9 && s.points[i]! <= 1.2 + 1e-9).toBe(true);
  });

  it('stays low at a thin lead, and does not reach for a body that hangs over the pad', () => {
    const foot = padSolder(pad, box(0.6, 0.4, 0, 1.2, 0.8, 0.15))!;
    expect(Math.max(...heights(foot))).toBeLessThan(0.16);
    const over = padSolder(pad, box(0, 0, 0.5, 1.2, 1.2, 1.5))!;
    expect(Math.max(...heights(over))).toBeLessThanOrEqual(0.12);
  });

  it('uses the whole part when its metal is not told apart', () => {
    const s = padSolder(pad, [], box(0.6, 0.1, 0, 2, 1.1, 0.8))!;
    expect(at(s, 0.55, 0.6)).toBeGreaterThan(0.3);
  });

  it('makes a cone round a pin on the far side, a low ring on the side of the part, and nothing without a pin', () => {
    const ring = rect(-0.85, -0.85, 0.85, 0.85);
    const pin = pinIn({ x: 0, y: 0 }, 0.5, box(-0.32, -0.32, -8, 0.32, 0.32, 1.5))!;
    expect(pin.out).toBeCloseTo(1.5);
    expect(pin.r).toBeCloseTo(0.4525, 3);
    const far = Math.max(...heights(pinSolder(ring, { x: 0, y: 0 }, pin, false)!));
    const near = Math.max(...heights(pinSolder(ring, { x: 0, y: 0 }, pin, true)!));
    expect(far).toBeGreaterThan(0.4);
    expect(far).toBeLessThan(1.5);
    expect(near).toBeLessThan(0.21);
    expect(pinIn({ x: 5, y: 5 }, 0.5, box(-0.3, -0.3, -8, 0.3, 0.3, 1.5))).toBeNull();
  });
});
