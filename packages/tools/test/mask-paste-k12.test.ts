/** K12 (docs/09-kicad-basics.md): solder mask and paste openings, against KiCad's own Gerbers when it is installed. */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/universal/index.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { arcPoints, difference, footprintFromElement, kicadPcb, offsetAreas, offsetLine, runDrc, toIAreas, toIPath, union, type IPaths, type Vec2 } from '@hassassin/core';
import { buildFab } from '@hassassin/fab';
import { parseKicadFootprint } from '@hassassin/kicad-import';
import { ensureGeometry, openProject, runTool, type Project } from '@hassassin/tools';

beforeAll(() => ensureGeometry(() => loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly)));

let id = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`;
const FULL = '"F.Cu" "F.Paste" "F.Mask"';
const pad = (n: string, shape: string, size: string, o: { layers?: string; more?: string; type?: string; at?: string } = {}) =>
  `(pad "${n}" ${o.type ?? 'smd'} ${shape} (at ${o.at ?? '0 0'}) (size ${size}) ${(o.type ?? 'smd').includes('hole') ? '(drill 1)' : ''} (layers ${o.layers ?? FULL}) ${o.more ?? ''} (uuid "${uuid()}"))`;
const part = (ref: string, x: number, y: number, pads: string, more = '', rot = 0, side = 'F') =>
  `(footprint "a:${ref}" (layer "${side}.Cu") (uuid "${uuid()}") (at ${x} ${y} ${rot}) ${more} (property "Reference" "${ref}" (at 0 0) (layer "${side}.Fab") (uuid "${uuid()}") (effects (font (size 1 1)))) ${pads})`;

/** Every kind of pad and margin in a row, vias with each cover, and a drawing on the mask. */
function boardText(setup: string): string {
  const both = '"*.Cu" "*.Mask"';
  const parts = [
    pad('1', 'rect', '2 1'),
    pad('1', 'roundrect', '2 1', { more: '(roundrect_rratio 0.25)' }),
    pad('1', 'rect', '2 1', { more: '(solder_mask_margin 0) (solder_paste_margin -0.2) (solder_paste_margin_ratio 0)' }),
    pad('1', 'rect', '2 1', { more: '(solder_mask_margin -0.1) (solder_paste_margin 0.1)' }),
    pad('1', 'rect', '2 1', { layers: '"F.Paste"' }),
    pad('1', 'rect', '2 1', { layers: '"F.Mask"', more: '(solder_mask_margin 0.2)' }),
    pad('', 'circle', '1 1', { layers: both, type: 'np_thru_hole' }),
    pad('1', 'circle', '2 2', { layers: both, type: 'thru_hole' }),
    pad('1', 'roundrect', '2 1', { at: '0 0 30', more: '(roundrect_rratio 0.25) (solder_mask_margin -0.1)' }),
    pad('1', 'oval', '2 1', { more: '(solder_mask_margin 0.15)' }),
    pad('1', 'custom', '1 1', { more: '(options (clearance outline) (anchor rect)) (primitives (gr_poly (pts (xy -1 -1) (xy 1 -1) (xy 1 1) (xy 0 1.5) (xy -1 1)) (width 0) (fill yes)))' }),
    pad('1', 'rect', '0.4 1', { at: '0 0 30' }) + pad('2', 'rect', '0.4 1', { at: '0.6 0 30' }),
    // U2, U9 and U12 are turned; U2's pad has no angle of its own in the file: it lies straight on the board.
  ].map((p, i) => part(`U${i + 1}`, i * 5, 0, p, '', [1, 8, 11].includes(i) ? 30 : 0));
  parts.push(part('U20', 0, 6, pad('1', 'rect', '2 1'), '(solder_mask_margin 0.2) (solder_paste_margin_ratio -0.2)'));
  parts.push(part('U21', 5, 6, pad('1', 'rect', '2 1', { layers: '"B.Cu" "B.Paste" "B.Mask"' }), '(solder_paste_margin -0.05)', 90, 'B'));
  const via = (x: number, m = '') => `(via (at ${x} 15) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") ${m} (net 0) (uuid "${uuid()}"))`;
  const layers = '(layers (0 "F.Cu" signal) (2 "B.Cu" signal) (13 "F.Paste" user) (15 "B.Paste" user) (1 "F.Mask" user) (3 "B.Mask" user) (25 "Edge.Cuts" user) (35 "F.Fab" user) (33 "B.Fab" user))';
  return `(kicad_pcb (version 20260206) (generator "test") (generator_version "10.0") (general (thickness 1.6)) (paper "A4") ${layers} (setup ${setup}) (net 0 "") ${parts.join('\n')}
    (gr_rect (start 10 5) (end 13 7) (stroke (width 0.2) (type solid)) (fill yes) (layer "F.Mask") (uuid "${uuid()}"))
    ${via(0)} ${via(5, '(tenting (front no) (back no))')} ${via(10, '(tenting (front yes) (back no))')})`;
}
const SETUPS = {
  margins: '(pad_to_mask_clearance 0.05) (pad_to_paste_clearance -0.03) (pad_to_paste_clearance_ratio -0.1) (tenting (front yes) (back yes))',
  'open vias and a narrowest web': '(pad_to_mask_clearance 0.05) (solder_mask_min_width 0.12) (tenting (front no) (back no))',
};
const written = (p: Project) => kicadPcb(p.doc, p.engine, { project: 'mask', layers: p.layers.map((l) => l.name) }).files.find((f) => f.name.endsWith('.kicad_pcb'))!.text;
const open = (text: string) => openProject([{ name: 'mask.kicad_pcb', text }]);

/** The dark area of a Gerber (circles, rectangles, ovals, regions, arcs). */
function gerberArea(text: string): IPaths {
  const ap = new Map<string, { t: string; a: number; b: number }>();
  let dark: IPaths = [];
  let cur = { t: 'C', a: 0, b: 0 };
  let at: Vec2 = { x: 0, y: 0 };
  let mode = 1;
  let ring: Vec2[] | null = null;
  let clear = false;
  const batch: IPaths = [];
  const flush = () => {
    if (batch.length) dark = clear ? difference(dark, union(batch)) : union([...dark, ...batch]);
    batch.length = 0;
  };
  const add = (paths: IPaths) => batch.push(...paths);
  const poly = (r: Vec2[]) => toIAreas([r]);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^%|%$/g, '');
    const def = /^ADD(\d+)([CRO]),([\d.]+)(?:X([\d.]+))?\*/.exec(line);
    if (def) ap.set(def[1]!, { t: def[2]!, a: Number(def[3]), b: Number(def[4] ?? def[3]) });
    else if (/^AM/.test(line)) throw new Error('macro');
    else if (/^LP/.test(line)) flush(), (clear = line.startsWith('LPC'));
    else if (/^D(\d+)\*$/.test(line) && Number(line.slice(1, -1)) >= 10) cur = ap.get(line.slice(1, -1))!;
    else if (line === 'G36*') ring = [];
    else if (line === 'G37*') {
      if (ring && ring.length > 2) add(poly(ring));
      ring = null;
    } else {
      const g = /^G0?([123])\*?/.exec(line);
      if (g) mode = Number(g[1]);
      const m = /(?:X(-?\d+))?(?:Y(-?\d+))?(?:I(-?\d+))?(?:J(-?\d+))?D0([123])\*$/.exec(line);
      if (!m) continue;
      const mm = (s: string | undefined, d: number) => (s === undefined ? d : Number(s) / 1e6);
      const to = { x: mm(m[1], at.x), y: mm(m[2], at.y) };
      if (m[5] === '3') {
        if (cur.t === 'R') add(poly([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: to.x + (x! * cur.a) / 2, y: to.y + (y! * cur.b) / 2 }))));
        else {
          const r = Math.min(cur.a, cur.b) / 2;
          const [dx, dy] = [cur.a / 2 - r, cur.b / 2 - r];
          add(offsetLine(toIPath(dx || dy ? [{ x: to.x - dx, y: to.y - dy }, { x: to.x + dx, y: to.y + dy }] : [to]), r));
        }
      } else if (m[5] === '1') {
        let path = [at, to];
        if (mode !== 1) {
          const c = { x: at.x + mm(m[3], 0), y: at.y + mm(m[4], 0) };
          const r = Math.hypot(at.x - c.x, at.y - c.y);
          const a0 = Math.atan2(at.y - c.y, at.x - c.x);
          let a1 = Math.atan2(to.y - c.y, to.x - c.x);
          if (mode === 2 && a1 >= a0) a1 -= 2 * Math.PI;
          if (mode === 3 && a1 <= a0) a1 += 2 * Math.PI;
          path = arcPoints(at, { x: c.x + r * Math.cos((a0 + a1) / 2), y: c.y + r * Math.sin((a0 + a1) / 2) }, to);
        }
        if (ring) ring.push(...(ring.length ? path.slice(1) : path));
        else if (cur.a > 0) add(offsetLine(toIPath(path), cur.a / 2));
      }
      at = to;
    }
  }
  flush();
  return dark;
}
/** What one has and the other has not, thicker than 6 µm (arcs are cut into lines differently). */
const differ = (a: IPaths, b: IPaths) => [...offsetAreas(difference(a, b), -0.006), ...offsetAreas(difference(b, a), -0.006)].map((p) => `${p.map((q) => `${(q.x / 1e4).toFixed(2)},${(q.y / 1e4).toFixed(2)}`).join(' ')}`);
const size = (a: IPaths) => {
  const xs = a.flat().map((p) => p.x / 1e4);
  const ys = a.flat().map((p) => p.y / 1e4);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)].map((v) => Math.round(v * 100) / 100);
};
const ours = (p: Project) => new Map(buildFab(p.doc, p.engine, p.layers.map((l) => l.name), 'mask').files.filter((f) => /_(Mask|Paste)\.gbr$/.test(f.name)).map((f) => [f.name.replace(/^mask-|\.gbr$/g, ''), gerberArea(f.data)]));
/** Only what lies near x, y (screen coordinates; a Gerber has Y up). */
const near = (a: IPaths, x: number, y: number, r = 2.4) => a.filter((p) => p.every((q) => Math.abs(q.x / 1e4 - x) < r && Math.abs(q.y / 1e4 + y) < r));

describe('K12: solder mask and paste openings', () => {
  it('takes a margin from the pad, else its part, else the board', () => {
    const p = open(boardText(SETUPS.margins));
    const g = ours(p);
    const mask = (x: number, y = 0) => size(near(g.get('F_Mask')!, x, y));
    const paste = (x: number, y = 0) => size(near(g.get('F_Paste')!, x, y));
    expect(mask(0)).toEqual([2.1, 1.1]);
    expect(paste(0)).toEqual([1.54, 0.74]);
    expect(mask(10)).toEqual([2, 1]);
    expect(paste(10)).toEqual([1.6, 0.6]);
    expect(mask(0, 6)).toEqual([2.4, 1.4]);
    expect(paste(0, 6)).toEqual([1.14, 0.54]);
    // An aperture drawn without copper is as drawn, whatever margins it carries.
    expect([paste(20), mask(25)]).toEqual([[2, 1], [2, 1]]);
    // Vias: covered as the board, open on both sides, open on the bottom only.
    expect([0, 5, 10].map((x) => near(g.get('F_Mask')!, x, 15).length)).toEqual([0, 1, 0]);
    expect([0, 5, 10].map((x) => near(g.get('B_Mask')!, x, 15).length)).toEqual([0, 1, 1]);
    expect(size(near(g.get('B_Mask')!, 5, 15))).toEqual([0.7, 0.7]);
    expect(buildFab(p.doc, p.engine, p.layers.map((l) => l.name), 'x').notes.join('\n')).toContain('Vias open in the solder mask: 1 on top, 2 on the bottom, of 3');
  });

  it('a .kicad_pcb written here and read back has the same openings, and nothing about them is left out', () => {
    for (const setup of Object.values(SETUPS)) {
      const p = open(boardText(setup));
      const again = open(written(p));
      const [a, b] = [ours(p), ours(again)];
      expect([...a.keys()]).toHaveLength(4);
      for (const [k, v] of a) expect([k, differ(v, b.get(k)!)]).toEqual([k, []]);
      expect(JSON.stringify(p.doc.meta.importReport ?? {})).not.toMatch(/mask|paste|tenting/);
    }
  });

  it('DRC names a web of mask narrower than the minimum, once, and rules change it', async () => {
    const p = open(boardText('(pad_to_mask_clearance 0)'));
    const webs = () => runDrc(p.doc, p.engine, p.copper).violations.filter((v) => v.kind === 'maskBridge');
    expect(webs()).toEqual([]);
    await runTool(p, 'set_rule', { target: 'layout', rule: 'maskMargin', value: '0.06mm' });
    expect(webs()).toMatchObject([{ severity: 'warning', layer: 'F.Mask', required: 0.1, message: expect.stringMatching(/between U12\.1 and U12\.2 on F\.Mask is 0\.08/) }]);
    // Less mask margin on that part only: wide enough again.
    await runTool(p, 'set_rule', { target: 'U12', rule: 'maskMargin', value: '0.04mm' });
    expect(webs()).toEqual([]);
    await runTool(p, 'set_rule', { target: 'U12', rule: 'maskMargin', value: '0.1mm' });
    expect(webs()).toMatchObject([{ message: expect.stringContaining('share one opening') }]);
    await runTool(p, 'set_rule', { target: 'U12', rule: 'maskMargin', value: '0mm' });
    await runTool(p, 'set_rule', { target: 'layout', rule: 'maskBridgeMin', value: '0.25mm' });
    expect(webs()).toHaveLength(1);
  });

  it('a library footprint brings its margins, and keeps them in the footprint editor', () => {
    const fp = parseKicadFootprint(`(footprint "Q" (layer "F.Cu") (solder_paste_margin -0.05) ${pad('1', 'rect', '1 1', { more: '(solder_mask_margin 0.07)' })} ${pad('2', 'rect', '1 1', { at: '2 0', more: '(solder_paste_margin 0)' })})`);
    expect(fp.pads.map((q) => [q.maskMargin, q.pasteMargin])).toEqual([[0.07, -0.05], [undefined, 0]]);
    const p = open(boardText(SETUPS.margins));
    const el = [...p.doc.nodes.values()].find((n) => n.name === 'U3')!;
    expect(footprintFromElement(p.doc, p.engine, el.uid, p.copper)!.pads[0]).toMatchObject({ maskMargin: 0, pasteMargin: -0.2, pasteRatio: 0 });
    // What a pad has from the board is not its own.
    const first = [...p.doc.nodes.values()].find((n) => n.name === 'U1')!;
    expect(footprintFromElement(p.doc, p.engine, first.uid, p.copper)!.pads[0]).not.toHaveProperty('maskMargin');
  });
});

const KICAD_CLI = ['/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli', '/usr/bin/kicad-cli', '/usr/local/bin/kicad-cli'].find((x) => existsSync(x));
describe.runIf(!!KICAD_CLI)('K12 against KiCad (kicad-cli)', { timeout: 60_000 }, () => {
  const kicad = (text: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'hk12-'));
    try {
      writeFileSync(join(dir, 'mask.kicad_pcb'), text);
      execFileSync(KICAD_CLI!, ['pcb', 'export', 'gerbers', '--disable-aperture-macros', '--no-x2', '-l', 'F.Mask,B.Mask,F.Paste,B.Paste', '-o', `${dir}/`, join(dir, 'mask.kicad_pcb')], { stdio: 'ignore' });
      return new Map(readdirSync(dir).flatMap((f) => (/mask-(\w+)\.g[tb][sp]$/.test(f) ? [[/mask-(\w+)\./.exec(f)![1]!, gerberArea(readFileSync(join(dir, f), 'utf8'))] as const] : [])));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  for (const [name, setup] of Object.entries(SETUPS))
    it(`the openings are KiCad's, from its file and from ours: ${name}`, () => {
      const text = boardText(setup);
      const p = open(text);
      const [a, b, c] = [ours(p), kicad(text), kicad(written(p))];
      expect([...b.keys()].sort()).toEqual([...a.keys()].sort());
      for (const [k, v] of a) {
        expect([k, differ(v, b.get(k)!)]).toEqual([k, []]);
        expect([k, 'written here', differ(v, c.get(k)!)]).toEqual([k, 'written here', []]);
      }
    });
});
