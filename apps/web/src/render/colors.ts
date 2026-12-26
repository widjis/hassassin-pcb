/** Colours for the board canvas, from the theme in force (`theme/palette.ts`). */
import { layerHex, parse, type RGBA } from '../theme/palette.ts';
import { theme } from '../theme/theme.ts';

export type { RGBA };

export const layerColor = (name: string): RGBA => parse(layerHex(theme, name));
export const layerCss = (name: string): string => layerHex(theme, name);
export const rgba = parse;
