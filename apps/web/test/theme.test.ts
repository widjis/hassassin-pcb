/**
 * K7 (docs/09-kicad-basics.md): every colour of the app is in one list with a value per theme, and what is
 * read or followed on the screen has enough contrast in both.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrast, cssVar, layerHex, over, PALETTES, readable, themeCss, USER_COLORS, type ColorName, type ThemeName } from '../src/theme/palette.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const files = [...walk(join(root, 'src')).filter((f) => /\.(ts|css)$/.test(f)), join(root, 'index.html'), join(root, 'vite.config.ts')];
const NAMED = 'white|black|red|green|blue|orange|yellow|gray|grey|silver|gold|cyan|magenta|purple|pink|brown';

/** Colour values in a source text. */
function strays(text: string): string[] {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
  return [
    /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi,
    /\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\(\s*[\d.$]/gi,
    /\b0x[0-9a-f]{6}\b/gi,
    // [r, g, b, a] in 0..1 with a fraction, as WebGL takes them.
    /\[\s*[01](?:\.\d+)?\s*,\s*[01](?:\.\d+)?\s*,\s*[01](?:\.\d+)?\s*,\s*[01]?\.\d+\s*\]/g,
    new RegExp(`(?:color|background|border|fill|stroke|shadow|outline)[\\w-]*\\s*[:=]\\s*[^;,{}\\n]*?(?<![\\w-])(?:${NAMED})(?![\\w-])`, 'gi'),
    new RegExp(`(?:fill|stroke)Style\\s*=[^;]*'(?:${NAMED})'`, 'gi'),
  ].flatMap((r) => [...code.matchAll(r)].map((m) => m[0]));
}

const THEMES: ThemeName[] = ['dark', 'light'];

describe('K7: one list of colours', () => {
  it('finds colour values, and not what only looks like one', () => {
    for (const s of ["a: '#fff'", 'x{color:rgba(1,2,3,.4)}', 'c = 0x15171c', '[1, 0.3, 0.3, 0.75]', 'x{color: white}', "ctx.fillStyle = a ? b : 'red'", 'hsl(20 1% 2%)']) expect(strays(s), s).not.toEqual([]);
    for (const s of ['net#GND', '// see #123', 'var(--panel)', '[0, 1, 2, 3]', 'white-space: nowrap', 'color: var(--ok)', 'color-mix(in srgb, var(--ok) 25%, transparent)']) expect(strays(s), s).toEqual([]);
  });

  it('holds every colour of the app', () => {
    const found = files.filter((f) => !f.endsWith('theme/palette.ts')).flatMap((f) => strays(readFileSync(f, 'utf8')).map((s) => `${relative(root, f)}: ${s}`));
    expect(found).toEqual([]);
  });

  it('every CSS variable used is defined, and both themes define the same', () => {
    const css = themeCss();
    const defined = new Set([...css.matchAll(/(--[\w-]+):/g)].map((m) => m[1]!));
    for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/(--[\w-]+)\s*:/g)) defined.add(m[1]!);
    // Set from code: sizes, and colours taken from the list.
    for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/setProperty\(\s*['"`](--[\w-]+)/g)) defined.add(m[1]!);
    const missing = files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/var\((--[\w-]+)(,)?/g)].filter((m) => !m[2] && !defined.has(m[1]!)).map((m) => `${relative(root, f)}: ${m[1]}`));
    expect([...new Set(missing)]).toEqual([]);
    expect(Object.keys(PALETTES.light)).toEqual(Object.keys(PALETTES.dark));
    for (const t of THEMES) for (const [k, v] of Object.entries(PALETTES[t])) expect(v, `${t} ${k}`).toMatch(/^#([0-9a-f]{6}|[0-9a-f]{8})$/);
    expect(cssVar('panel2')).toBe('--panel-2');
    expect(css).toContain('color-scheme:light');
  });
});

describe.each(THEMES)('K7: contrast, %s', (t) => {
  const p = PALETTES[t];
  /** Colours below `want` on a background: "name on bg 3.21". */
  const low = (names: ColorName[], on: Record<string, string>, want: number) =>
    names.flatMap((n) => Object.entries(on).filter(([, bg]) => contrast(p[n], bg) < want).map(([k, bg]) => `${n} on ${k} ${contrast(p[n], bg).toFixed(2)}`));
  const surfaces = { bg: p.bg, panel: p.panel, panel2: p.panel2 };

  it('text of the interface: 4.5:1', () => {
    expect(low(['text', 'dim', 'faint', 'accentText', 'danger', 'ok', 'done', 'warn', 'link'], { ...surfaces, code: p.code, hover: over(p.hover, p.panel), sunken: over(p.sunken, p.panel) }, 4.5)).toEqual([]);
    // Floating panels let the canvas through a little; at worst full copper.
    const glass = Object.fromEntries(['F.Cu', 'B.Cu'].map((l) => [`glass over ${l}`, over(p.glass, over(layerHex(t, l), p.canvasBg))]));
    expect(low(['text', 'dim', 'danger', 'ok', 'accentText'], glass, 4.5)).toEqual([]);
    expect(low(['text', 'accentText'], { accentSoft: over(p.accentSoft, p.panel) }, 4.5)).toEqual([]);
    expect(low(['danger', 'text'], { dangerSoft: over(p.dangerSoft, p.panel) }, 4.5)).toEqual([]);
    const pairs: [ColorName, ColorName][] = [
      ['accentInk', 'accent'], ['dangerInk', 'danger'], ['doneInk', 'done'], ['tagObjectInk', 'tagObject'], ['accentText', 'tagRuleset'], ['ok', 'tagInherited'], ['dim', 'tagDefault'], ['danger', 'tagImportant'],
      ['srcInk', 'srcPlain'], ['srcInk', 'srcKicad'], ['srcInk', 'srcTeam'], ['srcInk', 'srcProject'], ['warn', 'warnSoft'], ['ok', 'ercOk'], ['ercWarnInk', 'ercWarn'], ['ercErrorInk', 'ercError'],
    ];
    // Fields without a background of their own get the browser's: #3b3b3b in dark, white in light, #efefef for lists.
    expect(low(['text', 'placeholder'], { ...surfaces, ...(t === 'dark' ? { field: '#3b3b3b' } : { field: '#ffffff', list: '#efefef' }) }, 4.5)).toEqual([]);
    expect(pairs.flatMap(([ink, bg]) => low([ink], { [bg]: over(p[bg], p.panel) }, 4.5))).toEqual([]);
    expect(USER_COLORS.filter((c) => contrast(p.userInk, c) < 4.5)).toEqual([]);
  });

  it('text on the canvases: 4.5:1', () => {
    expect(low(['schWire', 'schBody', 'schPinNumber', 'schRef', 'schValue', 'schLocal', 'schGlobal', 'schHier', 'schPower', 'schBlock', 'schBlockHint', 'schSelection', 'schText', 'schNote', 'schFaint', 'schGroupText', 'dim'], { schematic: p.schBg }, 4.5)).toEqual([]);
    expect(low(['schText', 'schBody', 'schSelection'], { body: over(p.schBodyFill, p.schBg) }, 4.5)).toEqual([]);
    expect(low(['canvasInk'], { canvas: p.canvasBg }, 4.5)).toEqual([]);
    expect(low(['measure', 'measureBad'], { 'measure box': over(p.measureBox, p.canvasBg), 'over copper': over(p.measureBox, over(layerHex(t, 'F.Cu'), p.canvasBg)) }, 4.5)).toEqual([]);
    expect(low(['padText'], { halo: over(p.padTextHalo, over(layerHex(t, 'F.Cu'), p.canvasBg)) }, 4.5)).toEqual([]);
    expect(low(['padInk'], { padFront: p.padFront, padBack: p.padBack }, 4.5)).toEqual([]);
    for (const l of ['F.SilkS', 'B.SilkS', 'F.Fab', 'B.Fab', 'F.Cu', 'B.Cu', 'Edge.Cuts']) expect(contrast(layerHex(t, l), p.canvasBg), l).toBeGreaterThanOrEqual(l.endsWith('.Cu') ? 3 : 4.5);
  });

  it('lines and marks on the canvases: 3:1', () => {
    // The corner handles have a dark ring; that is what sets them off from the canvas or from copper.
    expect(low(['handleRing'], { handle: over(p.handle, p.canvasBg) }, 3)).toEqual([]);
    expect(low(['schBus', 'schPin', 'schNoConnect', 'schGroup', 'schFrame', 'schWireBad', 'drcError', 'drcWarning', 'boxInside', 'boxTouch'], { schematic: p.schBg }, 3)).toEqual([]);
    expect(low(['ratsnest', 'ratsnestLive', 'drcError', 'drcWarning', 'boxInside', 'boxTouch', 'keepout', 'keepoutSelected', 'handleEdge', 'drawEdge', 'drawPour', 'drawKeepout', 'routeBlocked', 'routeTarget', 'cross', 'measure', 'measureBad', 'pinRingFocus'], { canvas: p.canvasBg }, 3)).toEqual([]);
    for (const l of ['F.Cu', 'B.Cu', ...Array.from({ length: 6 }, (_, i) => `In${i + 1}.Cu`), 'F.CrtYd', 'B.CrtYd', 'Margin', 'other']) expect(contrast(layerHex(t, l), p.canvasBg), l).toBeGreaterThanOrEqual(3);
  });

  it('a colour somebody chose stays as it is when it can be seen, and is moved only as far as needed when not', () => {
    for (const bg of [p.canvasBg, p.schBg]) {
      for (const c of ['#ffffff', '#000000', '#ffff00', '#000080', '#f2a93b', '#8ab4ff', '#777777']) {
        const r = readable(c, bg);
        expect(contrast(r, bg), `${c} on ${bg}`).toBeGreaterThanOrEqual(3);
        if (contrast(c, bg) >= 3) expect(r).toBe(c);
      }
    }
    expect(readable('#ffff00', p.canvasBg)).not.toBe('#ffffff');
  });
});
