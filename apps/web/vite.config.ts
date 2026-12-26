import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { themeCss } from './src/theme/palette.ts';

/** Sets the theme before the first paint; `THEME_KEY` in src/theme/theme.ts. */
const BOOT = `(function(){var t;try{t=localStorage.getItem('hassassin:theme')}catch(e){}
if(t!=='light'&&t!=='dark')t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';
document.documentElement.dataset.theme=t})()`;

export default defineConfig({
  plugins: [
    {
      name: 'theme',
      transformIndexHtml: () => [
        { tag: 'script', children: BOOT, injectTo: 'head-prepend' },
        { tag: 'style', children: themeCss(), injectTo: 'head-prepend' },
      ],
    },
  ],
  resolve: {
    alias: {
      '@hassassin/core': fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url)),
      '@hassassin/kicad-import': fileURLToPath(new URL('../../packages/kicad-import/src/index.ts', import.meta.url)),
      '@hassassin/fab': fileURLToPath(new URL('../../packages/fab/src/index.ts', import.meta.url)),
      '@hassassin/tools': fileURLToPath(new URL('../../packages/tools/src/index.ts', import.meta.url)),
      '@hassassin/sync': fileURLToPath(new URL('../../packages/sync/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 5178,
    strictPort: true,
    // The collaboration server (apps/server) runs on 5179 in development.
    proxy: {
      '/api': 'http://127.0.0.1:5179',
      '/ws': { target: 'ws://127.0.0.1:5179', ws: true },
    },
  },
});
