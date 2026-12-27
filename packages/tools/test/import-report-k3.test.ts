/**
 * K3 (docs/09-kicad-basics.md): what a KiCad board or schematic holds that is not read here is counted,
 * told after opening, and kept in the project.
 */
import { describe, expect, it } from 'vitest';
import { importReport, importReportText, type ImportReport, type DocNode } from '@hassassin/core';
import { openProject, runTool, saveProject } from '@hassassin/tools';

const HEAD = `(version 20241229) (generator "test") (general (thickness 1.6)) (paper "A4")
  (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (5 "F.SilkS" user) (7 "B.SilkS" user) (1 "F.Mask" user) (25 "Edge.Cuts" user) (35 "F.Fab" user))
  (net 0 "") (net 1 "A")`;
const board = (body: string, setup = '(setup (pad_to_mask_clearance 0) (tenting front back) (pcbplotparams (mode 1)))') => `(kicad_pcb ${HEAD} ${setup} ${body})`;
const PLAIN = `(gr_rect (start 0 0) (end 30 20) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts") (uuid "e"))
  (footprint "R" (layer "F.Cu") (uuid "f1") (at 5 5) (descr "d") (tags "t") (attr smd) (embedded_fonts no)
    (property "Reference" "R1" (at 0 -2 0) (layer "F.SilkS") (uuid "p1") (effects (font (size 1 1) (thickness 0.15))))
    (property "Value" "10k" (at 0 2 0) (layer "F.SilkS") (hide yes) (uuid "p2") (effects (font (size 1 1))))
    (pad "1" smd roundrect (at -1 0) (size 1 1) (layers "F.Cu" "F.Mask") (roundrect_rratio 0.25) (net 1 "A") (uuid "pd1")))
  (segment (start 4 5) (end 10 5) (width 0.25) (layer "F.Cu") (net 1) (uuid "t1"))
  (via (at 10 5) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (net 1) (uuid "v"))
  (gr_text "HELLO" (at 15 10 0) (layer "F.SilkS") (uuid "g1") (effects (font (size 1 1) (thickness 0.15))))`;
const FULL = `${PLAIN}
  (title_block (title "T") (rev "2"))
  (dimension (type aligned) (layer "F.Fab") (uuid "d1")) (dimension (type aligned) (layer "F.Fab") (uuid "d2"))
  (image (at 5 5) (layer "F.SilkS") (data "AA") (uuid "i"))
  (group "g" (uuid "gr") (members "g1" "t1"))
  (target plus (at 1 1) (size 5) (width 0.1) (layer "Edge.Cuts") (uuid "ta"))
  (gr_curve (pts (xy 0 0) (xy 1 1) (xy 2 1) (xy 3 0)) (layer "Edge.Cuts") (uuid "cu"))
  (gr_text_box "x" (start 1 1) (end 5 5) (layer "F.SilkS") (uuid "tb"))
  (table (column_count 1) (layer "F.Fab") (uuid "tab"))
  (generated (uuid "gen") (type tuning_pattern) (layer "F.Cu"))
  (gr_arc (start 5 5) (end 6 5) (angle 90) (layer "F.SilkS") (width 0.1))
  (gr_text "K" (at 1 1 0) (layer "F.SilkS" knockout) (uuid "k") (effects (font (face "Arial") (size 1 1)) (justify left top)))
  (gizmo (at 1 1) (uuid "future"))
  (via (at 12 5) (size 0.6) (drill 0.3) (layers "F.Cu" "B.Cu") (locked yes) (tenting none) (net 1) (uuid "v2"))
  (footprint "ANT" (layer "F.Cu") (uuid "f2") (at 20 10) (locked yes) (solder_mask_margin 0.1) (net_tie_pad_groups "1, 2")
    (property "Reference" "U1" (at 0 0 0) (layer "F.SilkS") (uuid "q1") (effects (font (size 1 1))))
    (property "Value" "ANTENNA" (at 0 2 0) (layer "F.SilkS") (uuid "q2") (effects (font (size 1 1))))
    (fp_curve (pts (xy 0 0) (xy 1 1) (xy 2 1) (xy 3 0)) (layer "F.SilkS") (uuid "fc"))
    (fp_text_box "x" (start 1 1) (end 5 5) (layer "F.Fab") (uuid "ft"))
    (pad "1" smd roundrect (at 0 0) (size 1 1) (layers "F.Cu") (roundrect_rratio 0) (chamfer_ratio 0.2) (chamfer top_left) (solder_paste_margin -0.05) (uuid "a"))
    (pad "2" thru_hole circle (at 2 0) (size 2 2) (drill 1 (offset 0.3 0)) (layers "*.Cu") (uuid "b"))
    (pad "3" smd custom (at 4 0) (size 0.2 0.2) (layers "F.Cu") (primitives (gr_poly (pts (xy 0 0) (xy 1 0) (xy 1 1)) (width 0) (fill yes)) (gr_circle (center 0 0) (end 1 0) (width 0.1))) (uuid "c"))
    (zone (net 0) (net_name "") (layer "F.Cu") (uuid "z") (hatch edge 0.5) (min_thickness 0.25) (keepout (tracks not_allowed) (vias not_allowed) (pads allowed) (copperpour not_allowed) (footprints allowed)) (fill) (polygon (pts (xy 0 0) (xy 1 0) (xy 1 1))))
    (zone (net 1) (net_name "A") (layer "F.Cu") (uuid "zc") (hatch edge 0.5) (min_thickness 0.25) (fill yes) (polygon (pts (xy 0 0) (xy 1 0) (xy 1 1))))
    (model "\${KICAD9_3DMODEL_DIR}/x.step" (offset (xyz 0 0 0))))
  (zone (net 1) (net_name "A") (layer "B.Cu") (uuid "z1") (hatch edge 0.5) (connect_pads (clearance 0.2)) (min_thickness 0.25) (fill yes (mode hatch) (thermal_gap 0.5) (thermal_bridge_width 0.5) (smoothing fillet) (radius 1)) (polygon (pts (xy 0 0) (xy 9 0) (xy 9 9))))`;
const SETUP = '(setup (stackup (layer "F.Cu" (type "copper"))) (pad_to_mask_clearance 0.05) (solder_mask_min_width 0.1) (pad_to_paste_clearance_ratio -0.1) (tenting (front yes) (back no)) (filling yes))';

const pcb = (text: string) => openProject([{ name: 't.kicad_pcb', text }]);
const items = (r: ImportReport | undefined) => Object.fromEntries((r?.items ?? []).map((i) => [i.what, i.count]));

describe('K3: the import says what it left out', () => {
  it('counts every kind of item of a board', () => {
    const r = importReport(pcb(board(FULL, SETUP)).doc)!;
    expect(items(r)).toEqual({
      dimension: 2, image: 1, group: 1, target: 1, 'Bézier curve': 2, 'text box': 2, table: 1, 'title block': 1,
      'length-tuning pattern': 1, 'arc in the old form': 1, 'knockout text': 1, 'text in a special font': 1, 'text aligned to its top or bottom': 1,
      '“gizmo” item': 1, 'lock mark': 2, 'net tie': 1, 'copper area inside a footprint': 1, 'value or field printed on the board': 1,
      'pad with cut corners': 1, 'pad with its hole off centre': 1, 'custom pad of several shapes': 1, '3D model link': 1, stackup: 1,
    });
    expect(r.items.filter((i) => i.made).map((i) => i.what).sort()).toEqual([
      'Bézier curve', 'arc in the old form', 'custom pad of several shapes', 'image', 'copper area inside a footprint', 'knockout text',
      'pad with cut corners', 'pad with its hole off centre', 'target', 'text aligned to its top or bottom', 'text box', 'text in a special font', 'value or field printed on the board',
    ].sort());
  });

  it('names the values that change the made board, with the place they are set', () => {
    const r = importReport(pcb(board(FULL, SETUP)).doc)!;
    expect(r.values.filter((v) => !v.minor).map((v) => `${v.name} ${v.value} ${v.on} ${v.count}`).sort()).toEqual([
      'pour corners fillet pour 1', 'pour fill hatch pour 1', 'via filling yes board 1',
    ].sort());
  });

  it('mask and paste margins and via covers are read since K12, not listed', () => {
    const doc = pcb(board(FULL, SETUP)).doc;
    const own = (f: (n: DocNode) => boolean) => [...doc.nodes.values()].filter(f).flatMap((n) => n.rules.filter((r) => /^mask|^paste|^viaMask/.test(r.name)).map((r) => `${r.name} ${r.value}`));
    expect(own((n) => n.type === 'layout').sort()).toEqual(['maskBridgeMin 0.1', 'maskMargin 0.05', 'pasteRatio -0.1', 'viaMask open-bottom']);
    expect(own((n) => n.type === 'element')).toEqual(['maskMargin 0.1']);
    expect(own((n) => n.type === 'pad')).toEqual(['pasteMargin -0.05']);
    expect(own((n) => n.type === 'via')).toEqual(['viaMask open']);
  });

  it('tells it on opening, keeps it in the saved project, and project_status gives it', async () => {
    const p = pcb(board(FULL, SETUP));
    const said = p.importWarnings!.join('\n');
    expect(said).toMatch(/Not taken over from KiCad: .*2 dimensions/);
    expect(said).toContain('pour fill hatch');
    expect(said).not.toContain('3D model');
    expect(said).toContain('2 text boxes');
    expect(importReportText(importReport(p.doc)!, { max: 2 })).toMatch(/^[^,]+, [^,]+ and \d+ more$/);
    const again = openProject([{ name: 't.hpcb', text: saveProject(p) }]);
    expect(importReport(again.doc)).toEqual(importReport(p.doc));
    expect(((await runTool(again, 'project_status', {})) as { notTakenOver: string[] }).notTakenOver).toEqual(expect.arrayContaining(['2 dimensions', '1 image (changes the made board)', '1 3D model link']));
  });

  it('a board with nothing unread gives no message', () => {
    const p = pcb(board(PLAIN));
    expect(p.importWarnings).toBeUndefined();
    expect(importReport(p.doc)).toBeUndefined();
  });

  it('a 3D model link alone is kept in the list but gives no message', () => {
    const p = pcb(board(PLAIN.replace('(embedded_fonts no)', '(model "x.step")')));
    expect(p.importWarnings).toBeUndefined();
    expect(importReportText(importReport(p.doc)!, { minor: true })).toBe('1 3D model link');
  });

  it('a trace and a line that are open in the solder mask stay on their own layer', () => {
    const p = pcb(board(`${PLAIN} (segment (start 1 1) (end 2 1) (width 0.2) (layers "B.Cu" "B.Mask") (solder_mask_margin 0) (net 1) (uuid "m1"))
      (gr_line (start 1 2) (end 2 2) (stroke (width 0.2) (type solid)) (layers "B.Cu" "B.Mask") (uuid "m2"))`));
    const layers = [...p.doc.nodes.values()].filter((n) => ['trace', 'line'].includes(n.type)).map((n) => String(p.engine.get(n.uid, 'layer')?.value));
    expect(layers.filter((l) => l === 'B.Cu')).toHaveLength(2);
    expect(items(importReport(p.doc))).toEqual({ 'copper left open in the solder mask': 2 });
  });

  const LIB = `(lib_symbols (symbol "L:R" (in_bom yes) (on_board yes) (property "Reference" "R" (at 0 0 0)) (symbol "R_1_1" (bezier (pts (xy 0 0) (xy 1 1) (xy 2 1) (xy 3 0))) (pin passive line (at 0 0 0) (length 1) (name "~") (number "1")))))`;
  const sch = (body: string) => `(kicad_sch (version 20250114) (generator "test") (uuid "s") (paper "A4") ${body} (sheet_instances (path "/" (page "1"))) (embedded_fonts no))`;
  const R = (extra = '') => `(symbol (lib_id "L:R") (at 10 10 0) (unit 1) (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp no) (uuid "x1") (property "Reference" "R1" (at 0 0 0)) (pin "1" (uuid "p")) ${extra})`;

  it('counts every kind of item of a schematic, once for a file used by two sheets', () => {
    const sub = sch(`${LIB} (polyline (pts (xy 0 0) (xy 1 1)) (uuid "a"))`);
    const block = (id: string, extra = '') => `(sheet (at 50 50) (size 10 10) (uuid "${id}") ${extra} (property "Sheetname" "${id}" (at 0 0 0)) (property "Sheetfile" "sub.kicad_sch" (at 0 0 0)))`;
    const root = sch(`(title_block (title "T")) ${LIB} ${R().replace('(on_board yes)', '(on_board no)').replace('(pin "1" (uuid "p"))', '(pin "1" (uuid "p") (alternate "SDA"))').replace('(unit 1)', '(unit 1) (body_style 2)')}
      ${block('A')} ${block('B', '(dnp yes) (in_bom no)')}
      (rectangle (start 0 0) (end 1 1) (uuid "b")) (circle (center 0 0) (radius 1) (uuid "c")) (arc (start 0 0) (mid 1 1) (end 2 0) (uuid "d")) (bezier (pts) (uuid "e"))
      (text_box "n" (at 0 0 0) (size 5 5) (uuid "f")) (image (at 0 0) (data "A") (uuid "g")) (table (uuid "h")) (group "" (uuid "i"))
      (netclass_flag "" (at 0 0 0) (uuid "j")) (rule_area (polyline (pts)) (uuid "k")) (bus_alias "DATA" (members "D0"))`);
    const p = openProject([{ name: 'r.kicad_sch', text: root }, { name: 'sub.kicad_sch', text: sub }]);
    expect(items(importReport(p.doc))).toEqual({
      'drawn shape': 5, 'text box': 1, image: 1, table: 1, group: 1, 'net class flag': 1, 'rule area': 1, 'bus alias': 1, 'title block': 1,
      'symbol marked “not on the board”': 1, 'symbol in its alternate body style': 1, 'pin set to an alternate function': 1, 'sheet marked “not populated”': 1, 'sheet marked “not in the BOM”': 1, 'Bézier curve in a symbol': 1,
    });
    expect(p.importWarnings!.join()).toMatch(/Not taken over from KiCad: /);
  });

  it('a board and its schematic share one report; a plain schematic gives none', () => {
    const lib = LIB.replace(/\(bezier.*?3 0\)\)\)/, '');
    const plain = sch(`${lib} ${R()}`);
    expect(openProject([{ name: 'r.kicad_sch', text: plain }]).importWarnings).toBeUndefined();
    const p = openProject([{ name: 't.kicad_pcb', text: board(`${PLAIN} (dimension (layer "F.Fab"))`) }, { name: 't.kicad_sch', text: sch(`${lib} ${R()} (image (at 0 0))`) }]);
    expect(importReport(p.doc)!.items.map((i) => [i.what, i.in])).toEqual([['dimension', 'board'], ['image', 'schematic']]);
  });
});
