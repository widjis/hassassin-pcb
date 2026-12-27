/**
 * Every colour of the app, by name, once per theme (K7 in docs/09-kicad-basics.md). Nothing else in
 * `apps/web` holds a colour value; `apps/web/test/theme.test.ts` looks for strays and checks the contrast.
 *
 * Each name is also a CSS variable (`panel2` is `--panel-2`), written into the page by `vite.config.ts`.
 * Values are #rrggbb or #rrggbbaa.
 */
import type { MaskColor } from '@hassassin/core';

export type ThemeName = 'dark' | 'light';

const NAMES = {
  // ---- interface: [dark, light]
  bg: ['#0d0e12', '#eceef2'],
  panel: ['#15171d', '#ffffff'],
  panel2: ['#1c1f27', '#f2f4f7'],
  /** Panels floating over a canvas. */
  glass: ['#15171deb', '#fffffff0'],
  line: ['#2a2e38', '#d3d8e0'],
  lineStrong: ['#3b4150', '#a3abba'],
  text: ['#e7e9ee', '#1b1e25'],
  dim: ['#8b91a0', '#5a6170'],
  faint: ['#868c9b', '#626978'],
  /* Hints in empty fields; must also read on the browser's own field background. */
  placeholder: ['#aab0bd', '#5a6170'],
  /** Accent as a fill or border; `accentInk` is text on it, `accentText` is accent-coloured text. */
  accent: ['#f2a93b', '#e09a26'],
  accentInk: ['#1a1206', '#1a1206'],
  accentText: ['#f2a93b', '#855000'],
  accentSoft: ['#f2a93b2e', '#e09a2633'],
  danger: ['#ff7b7b', '#b8211f'],
  dangerInk: ['#1a0606', '#ffffff'],
  dangerSoft: ['#ff5a5a1a', '#c6282814'],
  dangerLine: ['#ff5a5a40', '#c6282859'],
  ok: ['#6fd3a0', '#14683f'],
  done: ['#4fd6a6', '#11754f'],
  doneInk: ['#0d0e12', '#ffffff'],
  warn: ['#f0b04a', '#855000'],
  warnSoft: ['#e0a03033', '#e0a0302e'],
  link: ['#8ab4ff', '#1d59b8'],
  hover: ['#ffffff0f', '#1b1e250f'],
  veil: ['#ffffff04', '#1b1e2505'],
  sunken: ['#00000040', '#1b1e250a'],
  code: ['#0b0c10', '#f2f4f7'],
  shadow: ['#00000073', '#1b1e2538'],
  scrim: ['#0000008c', '#1b1e2573'],
  /** A PDF page. */
  paper: ['#ffffff', '#ffffff'],
  tagObject: ['#2b3550', '#dfe7fb'],
  tagObjectInk: ['#9cb7ff', '#27489e'],
  tagRuleset: ['#3a2c14', '#fbeccf'],
  tagInherited: ['#1f3a2f', '#d9f2e5'],
  tagDefault: ['#262932', '#e8ebf0'],
  tagImportant: ['#4a1f1f', '#fbe1df'],
  srcInk: ['#ffffff', '#ffffff'],
  srcPlain: ['#4a4d55', '#5b606b'],
  srcKicad: ['#3b5f9a', '#3b5f9a'],
  srcTeam: ['#7a4fb0', '#7a4fb0'],
  srcProject: ['#2a7059', '#2a7059'],
  ercOk: ['#6fd3a01f', '#14683f1f'],
  ercWarn: ['#ffc83c4d', '#ffc83c8c'],
  ercWarnInk: ['#fff3d0', '#3a2a00'],
  ercError: ['#ff5a5a73', '#ff5a5a73'],
  ercErrorInk: ['#ffffff', '#2a0606'],
  /** Text on a person's colour (`USER_COLORS`). */
  userInk: ['#16120a', '#16120a'],
  /** The colour field of a net that has no colour. */
  unset: ['#888888', '#888888'],

  // ---- board canvas
  canvasBg: ['#08090c', '#f7f8fa'],
  canvasInk: ['#e6ebf5e6', '#1b1e25eb'],
  padText: ['#ffffff', '#ffffff'],
  padTextHalo: ['#000000b3', '#000000b3'],
  ratsnest: ['#ebf0ffb3', '#303a50b3'],
  /** The last open connections of a board that is nearly routed, and the edge that keeps them apart from copper. */
  ratsnestOpen: ['#ffe14d', '#ffe14d'],
  ratsnestHalo: ['#10131a', '#10131a'],
  ratsnestLive: ['#fffffff2', '#10131af2'],
  drcError: ['#ff5a5af2', '#c0201ef2'],
  drcWarning: ['#ffc83cf2', '#9a6200f2'],
  boxInside: ['#6ea0ffe6', '#1f5fc4e6'],
  boxInsideFill: ['#6ea0ff1a', '#1f5fc41a'],
  boxTouch: ['#78c88ce6', '#1f7a3fe6'],
  boxTouchFill: ['#78c88c1a', '#1f7a3f1a'],
  pinRing: ['#00000099', '#00000099'],
  pinRingFocus: ['#ffffff', '#10131a'],
  netGlow: ['#ffffff38', '#10131a40'],
  queryGlow: ['#73f2ff73', '#00819973'],
  selectionGlow: ['#ffed8c8c', '#ffd400a6'],
  clashGlow: ['#ff4d4dbf', '#d00000bf'],
  shoveGlow: ['#ffbf4d8c', '#c46a008c'],
  keepout: ['#ff5a5ad9', '#c0201ed9'],
  keepoutSelected: ['#ffc878f2', '#a35400f2'],
  keepoutFill: ['#ff505014', '#c0201e12'],
  keepoutHatch: ['#ff5a5a59', '#c0201e4d'],
  handle: ['#f2a93bf2', '#d57f00f2'],
  handleEdge: ['#96e6fff2', '#0086a8f2'],
  handleRing: ['#141418e6', '#141418e6'],
  drawEdge: ['#f2d75af2', '#7d6200f2'],
  drawPour: ['#78c8fff2', '#1666b0f2'],
  drawKeepout: ['#ff5a5af2', '#c0201ef2'],
  routeBlocked: ['#ff5050f2', '#c0201ef2'],
  routeTarget: ['#78ffaaf2', '#0c7a3cf2'],
  cross: ['#ffffffcc', '#10131acc'],
  measure: ['#96e6fff2', '#006a86f2'],
  measureFaint: ['#96e6ff73', '#006a8673'],
  measureBad: ['#ff7878f2', '#c0201ef2'],
  measureBox: ['#0f1116d9', '#ffffffe6'],

  // ---- schematic
  schBg: ['#0e1014', '#fdfdfc'],
  schGrid: ['#7882962e', '#5a647838'],
  schWire: ['#4fd6a6', '#0b744e'],
  schBus: ['#5b8cff', '#2456c8'],
  schBody: ['#e8c47a', '#855000'],
  schBodyFill: ['#e8c47a12', '#e0a02a1a'],
  schPin: ['#c9ced8', '#3f4654'],
  schPinNumber: ['#8f96a3', '#646b79'],
  schRef: ['#f2efe6', '#1b1e25'],
  schValue: ['#a7b0be', '#4c5463'],
  schLocal: ['#8ab4ff', '#1f5fc4'],
  schGlobal: ['#f59fd0', '#b0247e'],
  schHier: ['#ffb86b', '#9a4a00'],
  schPower: ['#ff8f8f', '#c02b2b'],
  schBlock: ['#7aa2f7', '#3056c0'],
  schBlockFill: ['#7aa2f70d', '#3056c00d'],
  schBlockHint: ['#8290b8', '#56648a'],
  schNoConnect: ['#ff6b6b', '#c62828'],
  /** Selection: cyan, so it stands apart from the part bodies, wires and labels. */
  schSelection: ['#3ee0ff', '#00708d'],
  schSelectionFill: ['#3ee0ff21', '#00a0c829'],
  schText: ['#c7cdd8', '#343a46'],
  schNote: ['#c9cdd6', '#343a46'],
  schFaint: ['#7f8696', '#666d7b'],
  schPaper: ['#3a3f4b', '#c3c8d2'],
  schFrame: ['#7a8194', '#7e8596'],
  schGroup: ['#8a7fc4', '#7a6bc0'],
  schGroupText: ['#a99de6', '#5d4db0'],
  schWireBad: ['#ff6b6b', '#c62828'],

  // ---- previews of footprints and symbols
  previewSilk: ['#e7e9ee', '#1b1e25'],
  previewCourtyard: ['#cc66aa', '#a83a85'],
  previewFab: ['#8a8f9a', '#6d7380'],
  previewFill: ['#f2a93b1f', '#e09a2626'],
  previewHole: ['#101114', '#ffffff'],
  padFront: ['#d8a03a', '#dba53f'],
  padBack: ['#5b8de0', '#6f9ce6'],
  padUnplated: ['#5b5f69', '#9aa1ad'],
  padInk: ['#111111', '#111111'],

  // ---- 3D view: the board's materials are the same in both; only what is around it changes
  sky3d: ['#15171c', '#dfe3ea'],
  sky3dHigh: ['#2b2f38', '#fafbfd'],
  light3d: ['#ffffff', '#ffffff'],
  core3d: ['#b5a36a', '#b5a36a'],
  marking3d: ['#b9bdc6', '#b9bdc6'],
  flexTrace3d: ['#dba04a', '#dba04a'],
  flex3d: ['#c98a2c', '#c98a2c'],
  gold3d: ['#d8b14a', '#d8b14a'],
  /** Solder. */
  solder3d: ['#c9ccd1', '#c9ccd1'],
  body3d: ['#23252b', '#23252b'],
  terminal3d: ['#c9b38a', '#c9b38a'],
} satisfies Record<string, [string, string]>;

/** The solder mask in the 3D view: over the bare board, over copper, and the legend printed on it. */
export const MASKS_3D: Record<MaskColor, { mask: string; trace: string; silk: string }> = {
  green: { mask: '#07481f', trace: '#0d6430', silk: '#f3f3ee' },
  black: { mask: '#0b0c0e', trace: '#1c1e22', silk: '#f3f3ee' },
  white: { mask: '#c9cccc', trace: '#e6e8e6', silk: '#17181a' },
  blue: { mask: '#082a75', trace: '#1144a6', silk: '#f3f3ee' },
  red: { mask: '#7d0d12', trace: '#ab1d20', silk: '#f3f3ee' },
  yellow: { mask: '#b98208', trace: '#d9a51c', silk: '#f3f3ee' },
  purple: { mask: '#2c0f4d', trace: '#46207a', silk: '#f3f3ee' },
};

/** Layer colours: [dark, light]. Inner copper layers go round `INNER`. */
const LAYERS: Record<string, [string, string]> = {
  'F.Cu': ['#ef6a4cd1', '#cf3f22d1'],
  'B.Cu': ['#3d8bffb8', '#1d62d0c4'],
  'F.SilkS': ['#f2efe6f2', '#2c3038f2'],
  'B.SilkS': ['#d6b97ae6', '#755200e6'],
  'F.Mask': ['#9a4fd04d', '#8a3cc44d'],
  'B.Mask': ['#2e9a8a4d', '#1c84754d'],
  'F.Paste': ['#b8b8c280', '#6c6c7880'],
  'B.Paste': ['#7e879480', '#4f596880'],
  'F.Fab': ['#b0a37cbf', '#5f5020d9'],
  'B.Fab': ['#7b8fb3d9', '#3d547fd9'],
  'F.CrtYd': ['#e4e4e480', '#33363da6'],
  'B.CrtYd': ['#9fb4d699', '#33507fa6'],
  'Edge.Cuts': ['#f2d36b', '#7d6200'],
  Margin: ['#d9a0e6cc', '#8c3fa0e6'],
  // A drill hole looks through to the canvas.
  Holes: ['#08090c', '#f7f8fa'],
  other: ['#8a90a0b3', '#5a6170cc'],
};
const INNER: [string, string][] = [
  ['#b07cf7b3', '#7b3fd0c4'], ['#4fc3a1b3', '#0f7a5ac4'], ['#e0c35cb3', '#856500c4'],
  ['#f07ab2b3', '#bb2a72c4'], ['#62b6ffb3', '#0d6faec4'], ['#c1d36ab3', '#5c6e00c4'],
];

export type ColorName = keyof typeof NAMES;
export type Palette = Record<ColorName, string>;

const of = (i: 0 | 1): Palette => Object.fromEntries(Object.entries(NAMES).map(([k, v]) => [k, v[i]])) as Palette;
export const PALETTES: Record<ThemeName, Palette> = { dark: of(0), light: of(1) };

export function layerHex(theme: ThemeName, layer: string): string {
  const i = theme === 'dark' ? 0 : 1;
  const inner = /^In(\d+)\.Cu$/.exec(layer);
  if (inner) return INNER[(Number(inner[1]) - 1) % INNER.length]![i];
  return (LAYERS[layer] ?? LAYERS.other!)[i];
}

/** Colours given to people; kept with them on the server, so the same in every theme. */
export const USER_COLORS = ['#f2a93b', '#4fd6a6', '#8ab4ff', '#f59fd0', '#ff8f8f', '#b48cff', '#7fd1ff', '#d6e36b'];
/** Comments the program itself writes (the design review). */
export const REVIEW_COLOR = '#8b949e';

export const cssVar = (name: string) => `--${name.replace(/([A-Z]|\d+)/g, (m) => `-${m.toLowerCase()}`)}`;

/** Both themes as CSS variables; `data-theme` on the root element chooses. */
export function themeCss(): string {
  const block = (t: ThemeName) => Object.entries(PALETTES[t]).map(([k, v]) => `${cssVar(k)}:${v}`).join(';') + `;color-scheme:${t}`;
  return `:root{${block('dark')}}:root[data-theme="light"]{${block('light')}}`;
}

// ---------- reading colours ----------

export type RGBA = [number, number, number, number];

export function parse(hex: string): RGBA {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  return [n(1), n(3), n(5), hex.length > 7 ? n(7) : 1];
}

/** `top` laid over an opaque `under`. */
export function over(top: string, under: string): string {
  const a = parse(top), b = parse(under);
  return '#' + [0, 1, 2].map((i) => Math.round((a[i]! * a[3] + b[i]! * (1 - a[3])) * 255).toString(16).padStart(2, '0')).join('');
}

const luminance = (hex: string) => {
  const [r, g, b] = parse(hex).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as RGBA;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast ratio of a colour on an opaque background. */
export function contrast(color: string, bg: string): number {
  const a = luminance(over(color, bg)), b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const seen = new Map<string, string>();

/**
 * A colour somebody chose (a net's, a person's), moved towards black or white only as far as needed to be
 * seen on `bg` (3:1, WCAG for graphics). What they chose is what stays in the project.
 */
export function readable(color: string, bg: string, want = 3): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
  const key = `${color}${bg}${want}`;
  let c = seen.get(key);
  if (c) return c;
  c = color;
  const towards = luminance(bg) > 0.18 ? '#000000' : '#ffffff';
  for (let k = 1; k <= 20 && contrast(c, bg) < want; k++) c = over(towards + Math.round((k / 20) * 255).toString(16).padStart(2, '0'), color);
  seen.set(key, c);
  return c;
}
