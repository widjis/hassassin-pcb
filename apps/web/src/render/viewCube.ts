/**
 * The cube in the corner of the 3D view: it turns with the board, dragging it turns the board, and
 * a click on a face looks from there.
 * World axes as in view3d.ts: x to the right, y to the back edge, z up out of the top side.
 */
import { h } from '../ui/dom.ts';

export type Face = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

/** Each face: how it sits on the cube (CSS), and where the eye goes: angle round z (from the front, towards the right) and down from z. */
export const FACES: Record<Face, { name: string; css: string; turn: number; tilt: number }> = {
  top: { name: 'Top', css: '', turn: 0, tilt: 0 },
  // Turned over about the upright axis, as the bottom view of the layout: left and right change places.
  bottom: { name: 'Bottom', css: 'rotateY(180deg)', turn: Math.PI, tilt: Math.PI },
  front: { name: 'Front', css: 'rotateX(-90deg)', turn: 0, tilt: Math.PI / 2 },
  right: { name: 'Right', css: 'rotateZ(-90deg) rotateX(-90deg)', turn: Math.PI / 2, tilt: Math.PI / 2 },
  back: { name: 'Back', css: 'rotateZ(180deg) rotateX(-90deg)', turn: Math.PI, tilt: Math.PI / 2 },
  left: { name: 'Left', css: 'rotateZ(90deg) rotateX(-90deg)', turn: -Math.PI / 2, tilt: Math.PI / 2 },
};

/** Where the eye stands to look at a face, from the point looked at, at distance 1. Never exactly over a pole: there "up" is lost. */
export function eyeFor(turn: number, tilt: number): { x: number; y: number; z: number } {
  const t = Math.max(1e-4, Math.min(Math.PI - 1e-4, tilt));
  return { x: Math.sin(t) * Math.sin(turn), y: -Math.sin(t) * Math.cos(turn), z: Math.cos(t) };
}

/** The CSS turn of the cube for a world-to-eye matrix (column by column, as three.js keeps it); CSS has y downwards. */
export function cubeMatrix(m: ArrayLike<number>): string {
  const f = [1, -1, 1];
  const out: number[] = [];
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) out.push(+(m[c * 4 + r]! * f[c]! * f[r]!).toFixed(5));
    out.push(0);
  }
  return `matrix3d(${[...out, 0, 0, 0, 1].join(',')})`;
}

/** A hand that moves less than this (px) clicks a face; more, and it turns the cube. */
const CLICK = 4;

export function viewCube(look: (f: Face) => void, drag: (dx: number, dy: number) => void): { el: HTMLElement; turn: (worldToEye: ArrayLike<number>) => void } {
  const cube = h('div', { class: 'cube' });
  let dragged = false;
  for (const [id, f] of Object.entries(FACES) as [Face, (typeof FACES)[Face]][])
    cube.append(h('button', { class: `cube-face ${id}`, style: `transform:${f.css} translateZ(var(--half))`, title: `Look from ${id === 'top' || id === 'bottom' ? `the ${id}` : `the ${id} edge`}`, onclick: () => !dragged && look(id) }, f.name));
  const el = h('div', { class: 'view-cube', role: 'group', 'aria-label': 'Direction of view' }, cube);
  let from: { x: number; y: number } | null = null;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragged = false;
    from = { x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointermove', (e) => {
    if (!from) return;
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
    if (!dragged && Math.hypot(dx, dy) < CLICK) return;
    if (!dragged) {
      dragged = true;
      // From here on the moves come here also when the hand leaves the cube.
      el.setPointerCapture(e.pointerId);
      el.classList.add('dragging');
    }
    from = { x: e.clientX, y: e.clientY };
    drag(dx, dy);
  });
  const end = () => {
    from = null;
    el.classList.remove('dragging');
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  // The keyboard clicks without a pointer: that is never the end of a drag.
  el.addEventListener('keydown', () => (dragged = false));
  return { el, turn: (m) => (cube.style.transform = cubeMatrix(m)) };
}
