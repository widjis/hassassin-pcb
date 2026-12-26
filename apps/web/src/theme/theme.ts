/**
 * Light, dark, or as the system (K7). The choice is kept in this browser, never in a project. `col` holds the
 * colours of the theme in force, for everything that is drawn; the rest uses the CSS variables.
 * The page's head sets `data-theme` before anything is shown (`BOOT`, put there by vite.config.ts).
 */
import { PALETTES, type Palette, type ThemeName } from './palette.ts';

export type ThemeChoice = ThemeName | 'system';
export const THEME_KEY = 'hassassin:theme';

const media = matchMedia('(prefers-color-scheme: light)');

export let theme: ThemeName = 'dark';
export let col: Palette = PALETTES.dark;

export function themeChoice(): ThemeChoice {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {
    /* storage blocked: as the system */
  }
  return 'system';
}

const listeners = new Set<() => void>();
export const onTheme = (fn: () => void): void => void listeners.add(fn);

/** Drawings on small canvases (previews) that are made once: how to make them again. */
const drawings = new WeakMap<HTMLCanvasElement, (() => void)[]>();
export function redrawOnTheme(c: HTMLCanvasElement, draw: () => void, onTop = false): void {
  drawings.set(c, onTop ? [...(drawings.get(c) ?? []), draw] : [draw]);
}

function apply(choice: ThemeChoice): void {
  const next: ThemeName = choice === 'system' ? (media.matches ? 'light' : 'dark') : choice;
  document.documentElement.dataset.theme = next;
  if (next === theme) return;
  theme = next;
  col = PALETTES[next];
  // Drawing registers itself again, so work on a copy.
  for (const c of document.querySelectorAll('canvas')) for (const draw of [...(drawings.get(c) ?? [])]) draw();
  for (const fn of listeners) fn();
}

export function setTheme(choice: ThemeChoice): void {
  try {
    if (choice === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, choice);
  } catch {
    /* storage blocked: for this visit only */
  }
  apply(choice);
}

apply(themeChoice());
media.addEventListener('change', () => apply(themeChoice()));
// Another tab changed it.
addEventListener('storage', (e) => (e.key === THEME_KEY || e.key === null) && apply(themeChoice()));
