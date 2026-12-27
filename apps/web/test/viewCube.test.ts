import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { cubeMatrix, eyeFor, FACES, type Face } from '../src/render/viewCube.ts';

type V = [number, number, number];
/** A direction through the CSS functions used here, the last one first. */
function css(list: string, v: V): V {
  for (const [, axis, deg] of [...list.matchAll(/rotate([XYZ])\((-?\d+)deg\)/g)].reverse()) {
    const a = (Number(deg) * Math.PI) / 180;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [x, y, z] = v;
    v = axis === 'X' ? [x, y * c - z * s, y * s + z * c] : axis === 'Y' ? [x * c + z * s, y, -x * s + z * c] : [x * c - y * s, x * s + y * c, z];
  }
  return v;
}
const through = (m: string, v: V): V => {
  const n = m.slice(9, -1).split(',').map(Number);
  return [0, 1, 2].map((r) => n[r]! * v[0] + n[4 + r]! * v[1] + n[8 + r]! * v[2]) as V;
};

describe('view cube', () => {
  for (const face of Object.keys(FACES) as Face[])
    it(`${face}: looking from it, that face is towards the eye and its name is upright`, () => {
      const f = FACES[face];
      const e = eyeFor(f.turn, f.tilt);
      const cam = new PerspectiveCamera();
      cam.up.set(0, 0, 1);
      cam.position.set(e.x, e.y, e.z);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      const m = cubeMatrix(cam.matrixWorldInverse.elements);
      const [normal, right, down] = ([[0, 0, 1], [1, 0, 0], [0, 1, 0]] as V[]).map((v) => through(m, css(f.css, v)));
      expect(normal![2]).toBeCloseTo(1, 2);
      expect(right![0]).toBeCloseTo(1, 2);
      expect(down![1]).toBeCloseTo(1, 2);
    });

  it('the bottom is seen as in the layout: left and right change places, the back edge stays up', () => {
    const e = eyeFor(FACES.bottom.turn, FACES.bottom.tilt);
    const cam = new PerspectiveCamera();
    cam.up.set(0, 0, 1);
    cam.position.set(e.x, e.y, e.z);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const k = cam.matrixWorldInverse.elements;
    expect(k[0]).toBeCloseTo(-1, 2);
    expect(k[5]).toBeCloseTo(1, 2);
  });
});
