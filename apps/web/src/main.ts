import { topGroup } from '@hassassin/core';
import { openArray } from './ui/arrayForm.ts';
import { isArtFile, openArtFile } from './ui/artImport.ts';
import { layerCss } from './render/colors.ts';
import { onTheme, setTheme, themeChoice, type ThemeChoice } from './theme/theme.ts';
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/web';
import { openNewProjectDialog } from './ui/newProject.ts';
import {
  boardItemsInRect, canComment, sheetOf, describeBackChange, kicadNetlist, kicadPcb, kicadSchematic, planBackAnnotation, SHEET_PIN_SHAPES, type SheetPinShape, annotateOps, compactBlocksOps, localDate, schematicPdf, schematicSvgs, allSheets, sheetPath, setSheetFrameOps, sheetFrame, type AlignMode, schematicGrid, setSchematicGridOp, tidyWiresOps, withJunctionsOps, PART_KINDS, setClipper, type PartKind } from '@hassassin/core';
import { FabRefused, zip } from '@hassassin/fab';
import { boardStepFile } from '@hassassin/tools';
import { library } from './library.ts';
import { App, type Mode, type Space } from './app.ts';
import type { DrawKind } from './tools/draw.ts';
import { closeShortcuts, toggleShortcuts } from './ui/shortcuts.ts';
import { CORNER_MODES, VIA_PRESETS, WIDTH_PRESETS, type RouteMode } from './tools/route.ts';
import { isTrackpadScroll, SchematicView } from './sch/view.ts';
import { Collab, HttpError } from './collab.ts';
import { askFile } from './ui/files.ts';
import { mountFind } from './ui/find.ts';
import { openPartTable } from './ui/partTable.ts';
import { openBoardPrint } from './ui/boardPrint.ts';
import { areaTarget, commentTargets, openCommentBox, openMenu, type CommentTarget } from './ui/commentBox.ts';
import { mountCollabBar, mountComments, mountHistory, openShareDialog } from './ui/collabUi.ts';
import { BEND_STYLES, BOX_KINDS, LAYOUT_GRIDS, nonThroughVias, unverifiedParts, type BoxKind, type DocNode, type Vec2 } from '@hassassin/core';
import { mountProject } from './ui/project.ts';
import { mountParts } from './ui/parts.ts';
import { mountAgent } from './ui/agent.ts';
import { mountBoard } from './ui/board.ts';
import { maskSwatches } from './ui/maskColor.ts';
import { initResizers, toggleLeft } from './ui/resize.ts';
import { iconize, PALETTE_NAMES, TOOL_ICONS, type ToolIcon } from './ui/toolIcons.ts';
import { initTooltips } from './ui/tooltip.ts';
import { mountInspector } from './ui/inspector.ts';
import { mountLayers } from './ui/layers.ts';
import { mountRules } from './ui/rules.ts';
import { mountReview } from './ui/review.ts';
import { mountTree } from './ui/tree.ts';
import { mountRail } from './ui/rail.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const app = new App($<HTMLCanvasElement>('gl'), $<HTMLCanvasElement>('overlay'));
(window as unknown as { app: App }).app = app; // handy for debugging in the console

mountLayers(app, $('layersPanel'));
mountTree(app, $('treePanel'), $<HTMLInputElement>('treeFilter'));
mountRules(app, $('rulesPanel'));
mountInspector(app, $('inspector'), $('helpPanel'), (shown) => {
  document.querySelector('.workspace')!.classList.toggle('no-insp', !shown);
  window.dispatchEvent(new Event('resize'));
});
mountProject(app, $('projectPanel'));
// ---- tool rail (panels open as flyouts over the canvas) ----
const rail = mountRail($('rail'), $('flyout'), [
  { id: 'panel', title: 'Hide / show the left (agent) panel (Ctrl+\\)', label: 'Panel', action: () => toggleLeft() },
  { id: 'project', title: 'Project' },
  { id: 'parts', title: 'Parts' },
  { id: 'board', title: 'Board' },
  { id: 'layers', title: 'Layers' },
  { id: 'objects', title: 'Objects' },
  { id: 'rules', title: 'Rules' },
  { id: 'review', title: 'Review', badge: 'reviewBadge' },
  { id: 'comments', title: 'Comments', badge: 'commentBadge' },
  { id: 'history', title: 'History' },
  { id: 'help', title: 'Board summary and shortcuts', label: 'Help', bottom: true },
]);
const sch = new SchematicView(app, $<HTMLCanvasElement>('sch'));
mountReview(app, $('reviewPanel'), $('reviewBadge'), (v) => {
  sch.show(v.sheet ?? sch.sheet()?.uid ?? '', v.uids, v.at);
  app.focusedViolation = v.id;
  app.emit('drc');
  sch.requestRender();
}, (pin) => sch.toggleNoConnect(pin));
(window as unknown as { sch: SchematicView }).sch = sch;

// Polygon engine (WebAssembly) for pours; loads in the background.
loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmWithAsmJsFallback)
  .then((lib) => setClipper(lib as unknown as Parameters<typeof setClipper>[0]))
  .catch((e) => console.error('Geometry engine failed to load', e));

initResizers(document.querySelector<HTMLElement>('.workspace')!);
initTooltips();

const showTab = (name: string) => rail.show(name);
// ---- File menu ----
const fileMenu = $('fileMenu');
$('fileMenuBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  fileMenu.classList.toggle('hidden');
});
document.addEventListener('click', (e) => {
  if (!(e.target as HTMLElement).closest('#fileMenu')) fileMenu.classList.add('hidden');
});
fileMenu.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('button') && !(e.target as HTMLElement).closest('#themeSeg')) fileMenu.classList.add('hidden');
});
$('fileInput').addEventListener('change', () => fileMenu.classList.add('hidden'));
$('flyout').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') rail.close();
});
app.on('inspect', () => {
  if (app.inspected.kind === 'ruleset') showTab('rules');
});

// ---- loading, saving, autosave ----
const AUTOSAVE = 'hassassin:autosave:v1';
const status = $('status');
const msg = $('msg');
let msgTimer = 0;
app.on('status', () => {
  msg.textContent = app.message;
  clearTimeout(msgTimer);
  if (app.message && app.mode !== 'route') msgTimer = window.setTimeout(() => (msg.textContent = ''), Math.max(4000, app.message.length * 60)); // time to read a long one
});

const loaded = () => {
  $('dropHint').classList.add('hidden');
  app.emit('mode'); // the title, with its mark for unsaved changes
  sch.sheetUid = null;
  sch.fit();
};
const loadText = (text: string, name: string) => {
  try {
    app.load(text, name);
    loaded();
  } catch (e) {
    alert(`Could not open ${name}:\n${(e as Error).message}`);
  }
};
const loadFiles = async (list: FileList | File[]) => {
  const files = await Promise.all([...list].map(async (f) => ({ name: f.name, text: await f.text() })));
  try {
    app.loadProject(files);
    kicadDir = undefined;
    loaded();
  } catch (e) {
    alert(`Could not open the files:\n${(e as Error).message}`);
  }
};

/** Where the Save dialog starts: next to the KiCad file the project came from. */
let kicadDir: string | undefined;
const openPath = async (path: string) => {
  try {
    const r = await collab.openPath(path);
    if ('files' in r) {
      app.loadProject(r.files);
      loaded();
      kicadDir = r.dir;
      return;
    }
    loaded();
    kicadDir = undefined;
    if (r.changedOutside) app.say('The file was changed since Hassassin last saved it: this is the file as it is now. What the project had is in History.');
    else if (r.unsaved && !confirm(`“${app.fileName}” has changes that were not saved to its file.\n\nOK: go on with them.\nCancel: go back to the saved file (they are kept in History).`)) await collab.revertToFile();
  } catch (e) {
    alert(`Could not open ${path}:\n${(e as Error).message}`);
  }
};
const openDialog = async () => {
  if (app.dirty && !collab.file && !confirm(`“${app.fileName}” is not saved to a file yet. Open another project anyway?`)) return;
  const browser = () => $<HTMLInputElement>('fileInput').click();
  let path: string | null;
  try {
    path = await askFile({ mode: 'open', onBrowser: browser });
  } catch {
    return browser(); // no local server: the browser's own picker, as before
  }
  if (path) await openPath(path);
};

/** Save to the project's file; asks where the first time, and always for "Save as". */
let saving = false;
const save = async (as = false) => {
  if (!app.doc || saving) return;
  if (collab.file === undefined) return download();
  saving = true;
  let path: string | undefined;
  let note: string | undefined;
  try {
    for (let ask = as || !collab.file; ; ) {
      if (ask) {
        const p = await askFile({ mode: 'save', name: app.fileName || 'project', ...(kicadDir ? { dir: kicadDir } : {}), ...(note ? { note } : {}) });
        if (!p) return;
        path = p;
      }
      let overwrite = false;
      for (;;) {
        try {
          const file = await collab.save(path, overwrite);
          kicadDir = undefined;
          return app.say(`Saved ${file}`);
        } catch (e) {
          const code = e instanceof HttpError ? e.code : '';
          if ((code === 'exists' || code === 'changed') && confirm(`${(e as Error).message}\n\nReplace it?`)) {
            overwrite = true;
            continue;
          }
          if (code !== 'exists' && code !== 'other-project') {
            if (code !== 'changed') alert(`Not saved: ${(e as Error).message}`);
            return;
          }
          note = (e as Error).message;
          ask = true;
          break;
        }
      }
    }
  } catch (e) {
    alert(`Not saved: ${(e as Error).message}`);
  } finally {
    saving = false;
  }
};

/** The project file alone through the browser: without a local server, or as a copy to send. */
const download = () => {
  if (!app.doc) return;
  const blob = new Blob([app.serialize()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${app.fileName || 'board'}.hpcb`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  if (!collab.file) {
    app.dirty = false;
    collab.saved();
    app.emit('mode');
  }
  app.say(`Downloaded ${a.download}`);
};

let autosaveTimer = 0;
app.on('change', () => {
  clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(AUTOSAVE, JSON.stringify({ name: app.fileName, at: Date.now(), data: app.serialize() }));
    } catch {
      /* storage full or blocked: autosave is best-effort */
    }
  }, 800);
});

$<HTMLInputElement>('fileInput').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  if (input.files?.length) await loadFiles(input.files);
  input.value = '';
});
const wrap = $('canvasWrap');
wrap.addEventListener('dragover', (e) => {
  e.preventDefault();
  wrap.classList.add('dragging');
});
wrap.addEventListener('dragleave', () => wrap.classList.remove('dragging'));
wrap.addEventListener('drop', async (e) => {
  e.preventDefault();
  wrap.classList.remove('dragging');
  const files = [...(e.dataTransfer?.files ?? [])];
  const art = files.find((f) => isArtFile(f.name));
  if (art) return openArtFile(app, art, app.space === 'layout' ? app.toWorld(e.clientX - wrap.getBoundingClientRect().left, e.clientY - wrap.getBoundingClientRect().top) : undefined);
  if (files.length) await loadFiles(files);
});
$('artBtn').addEventListener('click', () => (fileMenu.classList.add('hidden'), $<HTMLInputElement>('artInput').click()));
$<HTMLInputElement>('artInput').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = '';
  if (f) await openArtFile(app, f);
});

const params = new URLSearchParams(location.search);
const boardParam = params.get('board');
const schParam = params.get('sch'); // comma-separated URLs of .kicad_sch files
if (boardParam || schParam) {
  const urls = [...(boardParam ? [boardParam] : []), ...(schParam ? schParam.split(',') : [])];
  Promise.all(urls.map((u) => fetch(u).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${u}: HTTP ${r.status}`)))).then((text) => ({ name: decodeURIComponent(u.split('/').pop() ?? u), text }))))
    .then((files) => {
      app.loadProject(files);
      loaded();
      if (params.get('view') === 'schematic') app.setSpace('schematic');
    })
    .catch((e) => (status.textContent = `Could not load: ${(e as Error).message}`));
} else {
  try {
    const saved = JSON.parse(localStorage.getItem(AUTOSAVE) ?? 'null') as { name: string; at: number; data: string } | null;
    if (saved?.data) {
      const btn = $<HTMLButtonElement>('restoreBtn');
      btn.textContent = `Restore “${saved.name}” (autosaved ${new Date(saved.at).toLocaleString()})`;
      btn.classList.remove('hidden');
      btn.addEventListener('click', () => loadText(saved.data, `${saved.name}.hpcb`));
    }
  } catch {
    /* ignore unreadable autosave */
  }
}
window.addEventListener('beforeunload', (e) => {
  if (app.dirty) e.preventDefault();
});

// ---- toolbar ----
// The tool palette on the right of the board (KiCad 8's right toolbar): modes, drawing tools, measure, delete.
const tools = $('palette');
tools.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  b.blur();
  const m = b.dataset.mode as Mode | undefined;
  if (b.dataset.draw) app.drawing.start(b.dataset.draw as DrawKind);
  else if (b.dataset.act === 'delete') app.deleteSelection();
  else if (m === 'measure') app.measure.start();
  else if (m) app.setMode(m);
});
// ---- layout / schematic spaces ----
const spaces = $('spaces');
const is3d = () => !$('view3d').classList.contains('hidden');
spaces.addEventListener('click', (e) => {
  const s = (e.target as HTMLElement).closest('button')?.dataset.space as Space | '3d' | undefined;
  if (s === '3d') return void toggle3d();
  if (s) {
    if (is3d()) void toggle3d();
    app.setSpace(s);
  }
});
// Messages show under the toolbar, which takes more rows when the canvas is narrow.
{
  const bar = document.querySelector<HTMLElement>('.spacebar')!;
  new ResizeObserver(() => msg.style.setProperty('--msg-top', `${Math.max(92, bar.offsetTop + bar.offsetHeight + 8)}px`)).observe(bar);
}
const sheetSelect = $<HTMLSelectElement>('sheetSelect');
const syncSpace = () => {
  const schMode = app.space === 'schematic';
  for (const b of spaces.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', is3d() ? b.dataset.space === '3d' : b.dataset.space === app.space);
  $('sch').classList.toggle('hidden', !schMode);
  app.glCanvas.classList.toggle('hidden', schMode);
  app.overlay.classList.toggle('hidden', schMode);
  wrap.classList.toggle('sch-mode', schMode);
  $('layoutTools').classList.toggle('hidden', schMode || is3d());
  tools.classList.toggle('hidden', schMode || is3d());
  $('schTools').classList.toggle('hidden', !schMode || is3d());
  $('schPalette').classList.toggle('hidden', !schMode || is3d());
  // sheet list
  sheetSelect.replaceChildren(
    ...sch.sheets().map((s) => {
      const o = document.createElement('option');
      o.value = s.uid;
      o.textContent = s.name === 'Root' ? 'Root sheet' : `↳ ${s.name}`;
      o.selected = s.uid === sch.sheet()?.uid;
      return o;
    }),
  );
  if (schMode) sch.requestRender();
  else app.requestRender();
};
sheetSelect.addEventListener('change', () => sch.openSheet(sheetSelect.value));
for (const ev of ['space', 'doc', 'sheet'] as const) app.on(ev, syncSpace);
for (const ev of ['change', 'selection', 'drc'] as const) app.on(ev, () => app.space === 'schematic' && sch.requestRender());
const schToolSeg = $('schToolSeg');
schToolSeg.addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest('button')?.dataset.tool as 'select' | 'wire' | 'bus' | 'entry' | 'nc' | undefined;
  if (t) sch.setTool(t);
});
app.on('mode', () => {
  for (const b of schToolSeg.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', b.dataset.tool === sch.tool);
});
const partSelect = $<HTMLSelectElement>('partSelect');
for (const k of PART_KINDS) {
  const o = document.createElement('option');
  o.value = k.kind;
  o.textContent = k.label;
  partSelect.append(o);
}
const addPart = (kind: PartKind) => {
  const pins = kind === 'ic' || kind === 'connector' ? Number(prompt('How many pins?', kind === 'ic' ? '8' : '4')) : undefined;
  if (pins !== undefined && !(pins > 0)) return;
  sch.addPart(kind, pins ? { pins } : {});
};
partSelect.addEventListener('change', () => {
  if (partSelect.value) addPart(partSelect.value as PartKind);
  partSelect.value = '';
});
let lastLabelKind: 'local' | 'global' | 'hier' = 'local';
const placeLabel = () => {
  const at = sch.cursorPoint;
  const sheetUid = sch.sheet()?.uid;
  const sub = sch.isSubSheet();
  const dlg = document.createElement('dialog');
  dlg.className = 'annotate-dialog frame-dialog';
  const kind = lastLabelKind === 'hier' && !sub ? 'local' : lastLabelKind;
  dlg.innerHTML = `
    <form method="dialog">
      <h3>Net label</h3>
      <label>Name <input name="name" required autocomplete="off" placeholder="e.g. SDA — on a bus: DATA[0..7] or I2C{SDA SCL}"></label>
      <fieldset><legend>Kind</legend>
        <label><input type="radio" name="kind" value="local"> Local: same name on this sheet connects</label>
        <label><input type="radio" name="kind" value="global"> Global: same name on every sheet connects</label>
        <label><input type="radio" name="kind" value="hier" ${sub ? '' : 'disabled'}> Hierarchical: a pin on this sub-sheet's block${sub ? '' : ' (only inside a sub-sheet)'}</label>
      </fieldset>
      <label>Direction <select name="shape">${SHEET_PIN_SHAPES.map((k) => `<option value="${k}" ${k === 'passive' ? 'selected' : ''}>${k.replace('_', '-')}</option>`).join('')}</select></label>
      <div class="row"><button value="cancel" formnovalidate>Cancel</button><button value="ok" class="primary">Place</button></div>
    </form>`;
  const form = dlg.querySelector('form')!;
  form.querySelector<HTMLInputElement>(`input[value=${kind}]`)!.checked = true;
  const shapeRow = form.querySelector<HTMLSelectElement>('select[name=shape]')!.parentElement!;
  const syncShape = () => (shapeRow.style.display = new FormData(form).get('kind') === 'hier' ? '' : 'none');
  form.addEventListener('change', syncShape);
  syncShape();
  document.body.append(dlg);
  dlg.addEventListener('close', () => {
    const data = new FormData(form);
    dlg.remove();
    if (dlg.returnValue !== 'ok') return;
    let name = String(data.get('name') ?? '').trim();
    let k = String(data.get('kind')) as 'local' | 'global' | 'hier';
    // Old habit: "*NAME" still means a global label.
    if (name.startsWith('*')) ((name = name.slice(1).trim()), (k = 'global'));
    if (!name) return;
    lastLabelKind = k;
    sch.addLabel(at, name, k, String(data.get('shape')) as SheetPinShape, sheetUid);
    if (k === 'hier') app.say(`Hierarchical label ${name}: the block on the parent sheet now has a pin ${name}. Press U to go up and wire it.`);
  });
  dlg.showModal();
};
$('subSheetBtn').addEventListener('click', () => {
  const name = prompt('Sub-sheet name (e.g. Power, MCU, Sensors):');
  if (!name?.trim()) return;
  const err = sch.addSubSheet(name);
  app.say(err ?? `Sub-sheet ${name.trim()} added. Double-click it to open; hierarchical labels inside become pins on the block.`);
});
$('labelBtn').addEventListener('click', placeLabel);
$('syncBtn').addEventListener('click', () => void app.syncToPcb());
const openLibrary = () => {
  showTab('parts');
  app.emit('parts');
};
$('libBtn').addEventListener('click', openLibrary);

// Annotate: renumber references per prefix in reading order (S6).
const openAnnotate = () => {
  const doc = app.doc;
  const engine = app.engine;
  if (!doc || !engine) return;
  const dlg = document.createElement('dialog');
  dlg.className = 'annotate-dialog';
  const sheetName = sch.sheet()?.name || 'this sheet';
  dlg.innerHTML = `
    <form method="dialog">
      <h3>Annotate references</h3>
      <fieldset><legend>Scope</legend>
        <label><input type="radio" name="scope" value="all" checked> Whole design</label>
        <label><input type="radio" name="scope" value="sheet"> Only <span class="sheet-name"></span></label>
      </fieldset>
      <fieldset><legend>Numbers</legend>
        <label><input type="radio" name="mode" value="keep" checked> Keep existing; number new and duplicate parts</label>
        <label><input type="radio" name="mode" value="reset"> Renumber everything from 1</label>
      </fieldset>
      <p class="dim">Order: sheet by sheet, top to bottom, then left to right. Board components are renamed too; run Update PCB afterwards so the nets follow.</p>
      <div class="row"><button value="cancel">Cancel</button><button value="ok" class="primary">Annotate</button></div>
    </form>`;
  dlg.querySelector('.sheet-name')!.textContent = sheetName;
  document.body.append(dlg);
  dlg.addEventListener('close', () => {
    const form = dlg.querySelector('form')!;
    const data = new FormData(form);
    dlg.remove();
    if (dlg.returnValue !== 'ok') return;
    const sheet = data.get('scope') === 'sheet' ? sch.sheet()?.uid : undefined;
    const mode = data.get('mode') === 'reset' ? 'reset' : 'keep';
    const res = annotateOps(doc, engine, { mode, ...(sheet ? { sheet } : {}) });
    if (!res.ops.length) return app.say('Nothing to renumber.');
    app.apply(`Annotate (${mode})`, res.ops);
    const hasBoard = [...doc.nodes.values()].some((n) => n.type === 'element');
    app.say(`Renumbered ${res.renames.length} part${res.renames.length > 1 ? 's' : ''}${hasBoard ? '. Run Update PCB so the board nets follow.' : '.'}`);
  });
  dlg.showModal();
};
const showPartTable = () =>
  openPartTable(app, (row) => {
    const sym = app.doc?.nodes.get(row.symbols[0] ?? '');
    const el = row.elements[0] ? app.doc?.nodes.get(row.elements[0]) : undefined;
    if (el && (app.space === 'layout' || !sym)) return app.showOnBoard([el.uid]);
    const at = sym && (app.engine?.get(sym.uid, 'position')?.value as Vec2 | undefined);
    if (sym && at) sch.show(sheetOf(app.doc!, sym)!.uid, row.symbols, at);
  });
$('partTableBtn').addEventListener('click', showPartTable);
const finder = mountFind(app, sch, $('findPanel'));
$('findBtn').addEventListener('click', () => finder.open());
$('annotateBtn').addEventListener('click', openAnnotate);

// Align / distribute the selected parts (S8); refused if a connection would change.
const alignSelect = $('alignSelect') as HTMLSelectElement;
alignSelect.addEventListener('change', () => {
  const mode = alignSelect.value as AlignMode;
  alignSelect.value = '';
  if (mode) sch.alignSelection(mode);
});

// Schematic grid (S8, agreement 0.4): a project setting, shared with collaborators.
const gridSelect = $('gridSelect') as HTMLSelectElement;
const showGrid = () => {
  const g = schematicGrid(app.doc);
  gridSelect.value = `${g.pin}/${g.wire}`;
};
gridSelect.addEventListener('change', () => {
  const [pin, wire] = gridSelect.value.split('/').map(Number);
  try {
    if (app.apply('Schematic grid', [setSchematicGridOp(pin!, wire)])) app.say(`Pins now land on a ${pin} mm grid, wires snap to ${wire} mm. Parts already placed keep their place; Tidy wires lines them up.`);
  } catch (e) {
    app.say((e as Error).message);
  }
  showGrid();
  sch.requestRender();
});
for (const ev of ['doc', 'change'] as const) app.on(ev, showGrid);
showGrid();

// Sheet frame and title block (S9).
$('frameBtn').addEventListener('click', () => {
  const doc = app.doc;
  const engine = app.engine;
  const sheet = sch.sheet();
  if (!doc || !engine || !sheet) return;
  const f = sheetFrame(doc, sheet);
  const dlg = document.createElement('dialog');
  dlg.className = 'annotate-dialog frame-dialog';
  dlg.innerHTML = `
    <form method="dialog">
      <h3>Sheet frame</h3>
      <fieldset><legend>Paper</legend>
        <select name="size">${['auto', 'A4', 'A3', 'A2', 'A1', 'A0', 'none'].map((k) => `<option value="${k}">${k === 'auto' ? 'Smallest that fits' : k === 'none' ? 'No frame' : k + ' landscape'}</option>`).join('')}</select>
      </fieldset>
      <fieldset><legend>Title block</legend>
        <label>Title <input name="title"></label>
        <label>Project <input name="project"></label>
        <label>Revision <input name="revision"></label>
        <label>Date <input name="date" placeholder="YYYY-MM-DD"></label>
        <label>Author <input name="author"></label>
      </fieldset>
      <div class="row"><button value="cancel">Cancel</button><button value="ok" class="primary">Apply</button></div>
    </form>`;
  const form = dlg.querySelector('form')!;
  (form.elements.namedItem('size') as HTMLSelectElement).value = f ? f.size : 'auto';
  const fill = (k: 'title' | 'project' | 'revision' | 'date' | 'author', v: string) => ((form.elements.namedItem(k) as HTMLInputElement).value = v);
  fill('title', String(sheet.props.title ?? (f?.fields.title && f.fields.title !== 'Untitled' ? f.fields.title : (app.fileName ?? '').replace(/\.(hpcb|kicad_pcb|kicad_sch)$/i, ''))));
  fill('revision', String(sheet.props.revision ?? '1'));
  fill('date', String(sheet.props.date ?? localDate()));
  fill('project', String(doc.meta.projectName ?? (app.fileName ?? '').replace(/\.(hpcb|kicad_pcb|kicad_sch)$/i, '')));
  fill('author', String(sheet.props.author ?? ''));
  document.body.append(dlg);
  dlg.addEventListener('close', () => {
    const data = new FormData(form);
    dlg.remove();
    if (dlg.returnValue !== 'ok') return;
    const get = (k: string) => String(data.get(k) ?? '');
    try {
      const r = setSheetFrameOps(doc, engine, sheet, { size: get('size'), title: get('title'), project: get('project'), revision: get('revision'), date: get('date'), author: get('author') });
      if (r.ops.length) app.apply('Sheet frame', r.ops);
      sch.fit();
      app.say(r.size === 'none' ? 'Frame removed.' : `Frame ${r.size}${r.fits ? '' : ' (the drawing is larger than the paper)'}.`);
    } catch (e) {
      app.say((e as Error).message);
    }
  });
  dlg.showModal();
});

// Schematic export (S10): vector PDF or SVG of this sheet or every sheet.
$('schExportBtn').addEventListener('click', () => {
  const doc = app.doc;
  const engine = app.engine;
  const sheet = sch.sheet();
  if (!doc || !engine || !sheet) return;
  const many = allSheets(doc).length > 1;
  const dlg = document.createElement('dialog');
  dlg.className = 'annotate-dialog frame-dialog';
  dlg.innerHTML = `
    <form method="dialog">
      <h3>Export schematic</h3>
      <fieldset><legend>Format</legend>
        <label><input type="radio" name="format" value="pdf" checked> PDF (one page per sheet)</label>
        <label><input type="radio" name="format" value="svg"> SVG${many ? ' (a ZIP for several sheets)' : ''}</label>
      </fieldset>
      <fieldset><legend>Sheets</legend>
        <label><input type="radio" name="sheets" value="this" ${many ? '' : 'checked'}> This sheet (${sheetPath(doc, sheet)})</label>
        <label><input type="radio" name="sheets" value="all" ${many ? 'checked' : ''}> All sheets</label>
      </fieldset>
      <fieldset><legend>Look</legend>
        <label>Colours <select name="theme"><option value="light">Light background (print)</option><option value="mono">Black and white</option><option value="dark">Dark, as on screen</option></select></label>
        <label>Paper <select name="paper"><option value="auto">Sheet frame, or drawing size</option>${['A4', 'A3', 'A2', 'A1', 'A0'].map((k) => `<option value="${k}">Fit to ${k}</option>`).join('')}</select></label>
      </fieldset>
      <div class="row"><button value="cancel">Cancel</button><button value="ok" class="primary">Export</button></div>
    </form>`;
  const form = dlg.querySelector('form')!;
  document.body.append(dlg);
  dlg.addEventListener('close', () => {
    const data = new FormData(form);
    dlg.remove();
    if (dlg.returnValue !== 'ok') return;
    const base = (String(doc.meta.projectName ?? '') || (app.fileName ?? 'schematic').replace(/\.(hpcb|kicad_pcb|kicad_sch)$/i, '')).replace(/[^\w.-]+/g, '_') || 'schematic';
    const opts = {
      theme: String(data.get('theme')) as 'light' | 'dark' | 'mono',
      paper: String(data.get('paper')),
      ...(data.get('sheets') === 'this' ? { sheet: sheet.uid } : {}),
    };
    const save = (blob: Blob, name: string) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      app.say(`Exported ${name}`);
    };
    try {
      if (data.get('format') === 'pdf') {
        const pdf = schematicPdf(doc, engine, { ...opts, title: base });
        save(new Blob([pdf as BlobPart], { type: 'application/pdf' }), `${base}-schematic.pdf`);
      } else {
        const svgs = schematicSvgs(doc, engine, opts);
        if (svgs.length === 1) save(new Blob([svgs[0]!.svg], { type: 'image/svg+xml' }), `${base}-schematic.svg`);
        else save(new Blob([zip(svgs.map((s, i) => ({ name: `${base}-${i + 1}.svg`, data: s.svg }))) as BlobPart], { type: 'application/zip' }), `${base}-schematic-svg.zip`);
      }
    } catch (e) {
      app.say((e as Error).message);
    }
  });
  dlg.showModal();
});

// Compact (S8): pack the blocks of this sheet into rows, as one undo step.
$('compactBtn').addEventListener('click', () => {
  const doc = app.doc;
  const engine = app.engine;
  const sheet = sch.sheet();
  if (!doc || !engine || !sheet) return;
  const r = compactBlocksOps(doc, engine, sheet.uid);
  if (!r.ops.length) return app.say('This sheet is already compact.');
  app.apply('Compact blocks', withJunctionsOps(doc, engine, r.ops));
  sch.fit();
  app.say(`Moved ${r.moved} of ${r.blocks} blocks: area ${Math.round(r.areaBefore)} → ${Math.round(r.areaAfter)} mm². Connections are unchanged.`);
});

// Tidy wires (S8): straighten bends on this sheet, as one undo step.
$('tidyBtn').addEventListener('click', () => {
  const doc = app.doc;
  const engine = app.engine;
  const sheet = sch.sheet();
  if (!doc || !engine || !sheet) return;
  const r = tidyWiresOps(doc, engine, sheet.uid);
  if (!r.ops.length) return app.say('Nothing to straighten on this sheet.');
  app.apply('Tidy wires', withJunctionsOps(doc, engine, r.ops));
  app.say(`Bends ${r.before} → ${r.after}: ${r.rerouted} wire${r.rerouted === 1 ? '' : 's'} re-routed${r.moved.length ? `, moved ${r.moved.join(', ')}` : ''}. Connections are unchanged.`);
});
// New project: AI Full (wizard, then the agent stage by stage) or AI Assisted (A14).
$('newBtn').addEventListener('click', () => openNewProjectDialog(app, collab, loaded));

// ---- collaboration ----
const collab = new Collab(app);
(window as unknown as { collab: Collab }).collab = collab;
app.projectAuth = () => (app.collab && collab.session ? { id: collab.session.id, token: collab.session.token } : null);
// New project / Open: the previous project stays as it was on the server; this tab leaves it (its link, its
// agent chats), so neither edits nor the agent reach it, and the new one opens as a private local project (D1).
app.on('opened', () => collab.opened());
mountCollabBar(app, collab, $('collabBar'), () => openShareDialog(app, collab));
const focusComment = (c: DocNode) => {
  app.focusedComment = c.uid;
  showTab('comments');
  const places = app.commentState(c).places;
  // The view that is open, if the comment shows in it.
  const at = places.find((p) => p.space === app.space && (p.space !== 'schematic' || p.sheet === sch.sheet()?.uid)) ?? places.find((p) => p.space === app.space) ?? places[0];
  if (!at) return;
  if (at.space === 'schematic') {
    app.setSpace('schematic');
    if (at.sheet && at.sheet !== sch.sheet()?.uid && app.node(at.sheet)) sch.openSheet(at.sheet);
    sch.view.cx = at.x;
    sch.view.cy = at.y;
    sch.requestRender();
  } else {
    app.setSpace('layout');
    app.view.cx = at.x;
    app.view.cy = at.y;
    app.requestRender();
  }
  app.emit('comments');
};
app.openComment = focusComment;
mountComments(app, collab, $('commentsPanel'), focusComment);
mountHistory(app, collab, $('historyPanel'));
mountAgent(app, collab, $('agentPanel'), () => openShareDialog(app, collab));
mountParts(app, $('partsPanel'), {
  place: (part, extra) => {
    if (!app.doc) return app.say('Open or create a project first.');
    app.setSpace('schematic');
    sch.placePart(part, extra);
  },
  table: () => showPartTable(),
  shareAuth: () => (app.collab && collab.session && app.collab.role === 'edit' ? { project: collab.session.id, token: collab.session.token, author: collab.user.name } : null),
  session: () => (app.collab && collab.session ? { project: collab.session.id, token: collab.session.token, user: collab.user.name } : null),
});
app.on('comments', () => {
  const open = app.comments().filter((c) => !c.props.resolved).length;
  $('commentBadge').textContent = open ? String(open) : '';
  $('commentBadge').className = `badge${open ? ' ok' : ''}`;
  sch.requestRender();
  app.requestRender();
});
app.on('selection', () => collab.presence(lastCursor));
let lastCursor: { space: 'layout' | 'schematic'; sheet?: string; x: number; y: number } | null = null;
/** Open the box for a comment on objects, a place or an area. */
const writeComment = (t: CommentTarget) => {
  app.commentMode = false;
  app.emit('comments');
  if (!app.collab) return app.say('Comments need the local server (pnpm run server).');
  if (app.collab.role === 'view') return app.say('You can only view this project.');
  openCommentBox(app, t, (text, blocking) => {
    app.addComment(t.at, t.uids, text, collab.user.name, collab.user.color, blocking);
    showTab('comments');
  });
};
/** What a comment written here can be about: the object hit, else the part whose body lies there. */
const underPointer = (sx: number, sy: number, deep: boolean): DocNode[] => {
  if (!app.doc || !app.engine) return [];
  const p = app.toWorld(sx, sy);
  const hit = app.node(app.pickAt(sx, sy, deep) ?? '');
  const body = boardItemsInRect(app.doc, app.engine, app.copper, { minX: p.x, minY: p.y, maxX: p.x, maxY: p.y }, 'touch', { kinds: ['parts'] }).map((u) => app.node(u)!);
  return (hit?.type === 'fill' || !hit ? [...body, hit] : [hit, ...body]).filter((n): n is DocNode => !!n);
};
/** Comment mode (C): a click on an object is about it, one beside is about the place. */
const placeComment = (space: 'layout' | 'schematic', p: Vec2, sheet: string | undefined, hit: DocNode | undefined, screen: { x: number; y: number }) =>
  writeComment({ at: { space, ...(sheet ? { sheet } : {}), x: p.x, y: p.y }, uids: canComment(hit) ? [hit.uid] : [], screen });
const commentMenu = (space: 'layout' | 'schematic', p: Vec2, sheet: string | undefined, hits: (DocNode | undefined)[], screen: { x: number; y: number }) => {
  if (!app.doc || app.collab?.role === 'view') return;
  openMenu(commentTargets(app, space, hits, p, sheet, screen).map((t) => ({ label: t.label, run: () => writeComment(t.target) })), screen.x, screen.y);
};
/** The inspector's button: the selection, or the object shown. */
app.commentOn = (uids, screen) => {
  const n = app.node(uids[0] ?? '');
  const view = app.commentView();
  if (!n || !view) return;
  const at = view.state({ ...n, type: 'comment', props: { space: app.space === 'schematic' ? 'schematic' : 'layout', x: 0, y: 0 }, data: { anchors: uids.map((u) => app.node(u)).filter(canComment).map((x) => view.anchor(x)) } }).places[0];
  if (at) writeComment({ at, uids, screen });
};
sch.onCursor = (p) => {
  lastCursor = { space: 'schematic', ...(sch.sheet() ? { sheet: sch.sheet()!.uid } : {}), x: p.x, y: p.y };
  collab.presence(lastCursor);
};
sch.onPlaceComment = (p, hit, screen, to) => (to ? writeComment(areaTarget('schematic', p, to, sch.sheet()?.uid, screen)) : placeComment('schematic', p, sch.sheet()?.uid, hit, screen));
sch.onContextMenu = (p, hits, screen) => commentMenu('schematic', p, sch.sheet()?.uid, hits, screen);
sch.onCommentClick = focusComment;
{
  const p = new URLSearchParams(location.search);
  const pid = p.get('p');
  const tok = p.get('t');
  if (pid && !tok) {
    collab.joinLocal(pid).then(loaded).catch((e) => (status.textContent = `Could not open the project: ${(e as Error).message}`));
  }
  if (pid && tok) {
    collab
      .join(pid, tok)
      .then(() => {
        loaded();
        if (p.get('view') === 'schematic') app.setSpace('schematic');
      })
      .catch((e) => alert(`Could not open the shared project: ${(e as Error).message}`));
  }
}

const layerBtn = $<HTMLButtonElement>('layerBtn');
layerBtn.addEventListener('click', () => app.toggleActiveLayer());
$('undoBtn').addEventListener('click', () => app.undo());
$('redoBtn').addEventListener('click', () => app.redo());
$('saveBtn').addEventListener('click', () => void save());
$('saveAsBtn').addEventListener('click', () => void save(true));
$('downloadBtn').addEventListener('click', download);
$('openBtn').addEventListener('click', () => void openDialog());
$('pourBtn').addEventListener('click', () => app.refillPours());
$('unpourBtn').addEventListener('click', () => app.unfillPours());
const autorouteBtn = $<HTMLButtonElement>('autorouteBtn');
const board = mountBoard(app, $('boardPanel'), (running) => {
  iconize(autorouteBtn, running ? 'stop' : 'autoroute', running ? 'Stop autoroute' : 'Autoroute');
  autorouteBtn.classList.toggle('on', running);
});
// The layout toolbar as icons (owner: "all text is confusing"); names in the tooltips.
for (const b of $('palette').querySelectorAll<HTMLButtonElement>('button')) {
  const k = (b.dataset.mode ?? b.dataset.draw ?? b.dataset.act) as ToolIcon;
  if (k in TOOL_ICONS) iconize(b, k, PALETTE_NAMES[k] ?? k);
}
iconize($('unrouteBtn'), 'unroute', 'Unroute', true);
// The schematic: tools in a palette on the right (KiCad's schematic editor right toolbar), actions on top.
for (const b of $('schToolSeg').querySelectorAll<HTMLButtonElement>('button')) {
  const k = (`sch-${b.dataset.tool}`) as ToolIcon;
  if (k in TOOL_ICONS) iconize(b, k, PALETTE_NAMES[k] ?? b.dataset.tool!);
}
iconize($('labelBtn'), 'label', 'Net label');
iconize($('subSheetBtn'), 'subsheet', 'Sub-sheet');
iconize($('libBtn'), 'part', 'Add a part');
iconize($('findBtn'), 'find', 'Find and replace');
iconize($('partTableBtn'), 'table', 'Parts table');
iconize($('annotateBtn'), 'annotate', 'Annotate');
iconize($('frameBtn'), 'frame', 'Frame and title block');
iconize($('schExportBtn'), 'export', 'Export PDF / SVG');
iconize($('compactBtn'), 'compact', 'Compact');
iconize($('tidyBtn'), 'tidy', 'Tidy wires');
iconize($('syncBtn'), 'to-pcb', 'Update PCB');
iconize($('backBtn'), 'from-pcb', 'Update from PCB');
iconize(autorouteBtn, 'autoroute', 'Autoroute');
iconize($('fitBtn'), 'fit', 'Fit');
iconize($('pourBtn'), 'fill', 'Pour');
iconize($('unpourBtn'), 'unpour', 'Unpour');
iconize($('pickBtn'), 'pick', 'Pick', true);
autorouteBtn.addEventListener('click', () => (autorouteBtn.blur(), board.routing ? board.cancel() : board.autoroute()));

// ---- 3D view (three.js is loaded on first use) ----
let board3d: import('./render/view3d.ts').Board3D | null = null;
let rebuild3d = 0;
const host3d = $('view3d');
/** Parts shown or left out in the 3D view; the choice is this browser's. */
const syncParts3d = () => {
  for (const b of $('parts3d').querySelectorAll<HTMLButtonElement>('button')) {
    const on = (b.dataset.parts === 'on') === (board3d?.showParts ?? true);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
};
const setParts3d = (on: boolean) => {
  if (!board3d) return;
  board3d.showParts = on;
  localStorage.setItem('hassassin:3d-parts', on ? 'on' : 'off');
  syncParts3d();
};
$('parts3d').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (b) setParts3d(b.dataset.parts === 'on');
});
const syncMask3d = () => $('mask3d').replaceChildren(maskSwatches(app));
for (const ev of ['doc', 'change'] as const) app.on(ev, syncMask3d);
syncMask3d();
$('picture3d').addEventListener('click', async () => {
  const blob = await board3d?.picture();
  if (!blob) return app.say('The picture could not be made.');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${(app.fileName || 'board').replace(/[^\w.-]+/g, '_')}${board3d!.showParts ? '' : '-bare'}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  app.say(`Saved ${a.download}`);
});
const toggle3d = async () => {
  const on = host3d.classList.toggle('hidden') === false;
  syncSpace();
  if (!on) return;
  if (!board3d) {
    const { Board3D } = await import('./render/view3d.ts');
    board3d = new Board3D(host3d);
    board3d.showParts = localStorage.getItem('hassassin:3d-parts') !== 'off';
    syncParts3d();
  }
  board3d.build(app);
};
app.on('change', () => {
  if (!board3d || host3d.classList.contains('hidden')) return;
  clearTimeout(rebuild3d);
  rebuild3d = window.setTimeout(() => board3d?.build(app), 300);
});
// ---- Light and dark (K7): the choice is this browser's, the project knows nothing of it.
const themeSeg = $('themeSeg');
const syncTheme = () => {
  for (const b of themeSeg.querySelectorAll<HTMLButtonElement>('button')) {
    const on = b.dataset.theme === themeChoice();
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
};
themeSeg.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  setTheme(b.dataset.theme as ThemeChoice);
  syncTheme();
});
syncTheme();
onTheme(() => {
  syncTheme();
  syncToolbar();
  app.emit('layers');
  app.requestRender();
  sch.requestRender();
  board3d?.retheme();
});
app.on('doc', () => board3d && !host3d.classList.contains('hidden') && board3d.build(app));
$('printBoardBtn').addEventListener('click', () => openBoardPrint(app));
$('fabBtn').addEventListener('click', () => {
  // Parts nobody verified against their datasheet (A10): listed, and the export asks first.
  const unverified = app.doc ? unverifiedParts(app.doc) : [];
  if (unverified.length && !confirm(`${unverified.length} part(s) are not verified against their datasheet:\n\n${unverified.map((u) => `${u.ref}  ${u.mpn}  (${u.status})`).join('\n')}\n\nExport the fabrication files anyway?`)) return;
  let r: ReturnType<typeof app.exportFab>;
  try {
    r = app.exportFab();
  } catch (e) {
    if (!(e instanceof FabRefused) || !app.doc || !app.engine) return app.say((e as Error).message);
    // The only refusal so far is vias that are not through (K2): offer to change them, then look at DRC first.
    const vias = nonThroughVias(app.doc, app.engine, app.copper);
    if (confirm(`${e.message}\n\nOK: make them through vias now (one undo step). Then check Review and export again.`)) app.convertVias(vias.map((v) => v.uid));
    return;
  }
  if (!r) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(r.blob);
  a.download = r.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  app.say(`Exported ${r.name}${r.notes.length ? ' — ' + r.notes[0] : ''}`);
});
$('stepBtn').addEventListener('click', async () => {
  if (!app.doc || !app.engine) return app.say('Open or create a project first.');
  const base = (app.fileName || 'board').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_') || 'board';
  app.say('Collecting the 3D models…');
  try {
    const r = await boardStepFile(app.doc, app.engine, app.copper, library, { name: base });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([r.text], { type: 'model/step' }));
    a.download = `${base}.step`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    app.say(`Exported ${base}.step — ${r.withModel.length} parts with their 3D model${r.asBox.length ? `, ${r.asBox.length} as plain boxes (${r.asBox.slice(0, 6).join(', ')}${r.asBox.length > 6 ? ', …' : ''})` : ''}${r.warnings.length ? ` · ${r.warnings[0]}` : ''}`);
  } catch (e) {
    app.say((e as Error).message);
  }
});
$('pcbKicadBtn').addEventListener('click', () => {
  if (!app.doc || !app.engine) return app.say('Open or create a project first.');
  const base = (app.fileName || 'board').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_') || 'board';
  const r = kicadPcb(app.doc, app.engine, { project: base, layers: app.layers.map((l) => l.name) });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([zip(r.files.map((f) => ({ name: f.name, data: f.text }))) as BlobPart], { type: 'application/zip' }));
  a.download = `${base}-kicad-pcb.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  const s = r.stats;
  app.say(`Exported ${base}-kicad-pcb.zip — ${s.footprints} parts, ${s.traces} traces, ${s.vias} vias, ${s.zones} pours; open ${r.board} in KiCad 9 or 10${r.warnings.length ? ` · ${r.warnings[0]}` : ''}`);
});
$('schKicadBtn').addEventListener('click', () => {
  if (!app.doc || !app.engine) return app.say('Open or create a project first.');
  const base = (app.fileName || 'design').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_');
  const r = kicadSchematic(app.doc, app.engine, { project: base });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([zip(r.files.map((f) => ({ name: f.name, data: f.text }))) as BlobPart], { type: "application/zip" }));
  a.download = `${base}-kicad.zip`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  const other = r.warnings.filter((w) => !/no KiCad footprint/.test(w));
  const noFp = r.warnings.length - other.length;
  app.say(`Exported ${base}-kicad.zip — ${r.sheets} sheet${r.sheets === 1 ? '' : 's'}, ${r.symbols} parts; open ${r.root} in KiCad${noFp ? ` · ${noFp} footprint${noFp === 1 ? '' : 's'} without a KiCad match` : ''}${other.length ? ` · ${other.join(' · ')}` : ''}`);
});
$('backBtn').addEventListener('click', () => {
  if (!app.doc || !app.engine) return app.say('Open or create a project first.');
  const r = planBackAnnotation(app.doc, app.engine);
  if (!r.changes.length && !r.unexplained.length) return app.say('The schematic already matches the board.');
  const lines = [
    ...(r.changes.length ? ['Changes for the schematic:', ...r.changes.map((c) => `  • ${describeBackChange(c)}`)] : ['No renames or swaps to write back.']),
    ...(r.unexplained.length ? ['', 'Left alone (not a rename or an allowed swap; Update PCB goes the other way):', ...r.unexplained.slice(0, 12).map((u) => `  • ${u}`)] : []),
  ];
  if (!r.changes.length) return void alert(lines.join('\n'));
  if (!confirm(`${lines.join('\n')}\n\nApply? (One undo step.)`)) return;
  app.apply('Update schematic from PCB', r.ops);
  app.say(`Updated the schematic from the board: ${r.changes.length} change${r.changes.length === 1 ? '' : 's'}.`);
});
$('netExportBtn').addEventListener('click', () => {
  if (!app.doc || !app.engine) return app.say('Open or create a project first.');
  const base = (app.fileName || 'design').replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_');
  const r = kicadNetlist(app.doc, app.engine, { source: `${base}.kicad_sch` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([r.text], { type: 'text/plain' }));
  a.download = `${base}.net`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  const notes = [`${r.components} components, ${r.nets} nets`];
  if (r.mapped.length) notes.push(`${r.mapped.length} generic footprints mapped to KiCad's`);
  if (r.unresolved.length) notes.push(`no KiCad footprint for ${r.unresolved.map((u) => u.ref).join(', ')}`);
  app.say(`Exported ${base}.net — ${notes.join(' · ')}`);
});

// Unroute (EAGLE RIPUP, KiCad Unroute Selected): a menu under the Unroute button.
const unrouteBtn = $<HTMLButtonElement>('unrouteBtn');
let unrouteMenu: HTMLElement | null = null;
const closeUnroute = () => {
  unrouteMenu?.remove();
  unrouteMenu = null;
};
unrouteBtn.addEventListener('click', (ev) => {
  ev.stopPropagation();
  if (unrouteMenu) return closeUnroute();
  const r = unrouteBtn.getBoundingClientRect();
  const menu = document.createElement('div');
  Object.assign(menu.style, { position: 'fixed', left: `${r.left}px`, top: `${r.bottom + 4}px`, zIndex: '60', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '8px', padding: '6px', fontSize: '12px', display: 'grid', gap: '2px', minWidth: '260px', boxShadow: '0 6px 24px var(--shadow)' });
  const item = (label: string, key: string, title: string, run: () => void) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.title = title;
    if (key) {
      const kb = document.createElement('span');
      kb.textContent = key;
      Object.assign(kb.style, { float: 'right', color: 'var(--dim)', marginLeft: '14px', fontFamily: 'var(--mono)' });
      b.append(kb);
    }
    Object.assign(b.style, { textAlign: 'left', border: 'none', background: 'transparent' });
    b.addEventListener('click', () => (closeUnroute(), run()));
    menu.append(b);
  };
  item('Selection', 'U', 'The selected traces and vias, and the copper attached to the selected parts (as KiCad Unroute Selected)', () => app.unrouteSelection());
  item('Nets of the selection', '⇧U', 'Every trace and via of the nets of what is selected (as EAGLE RIPUP signal)', () => app.unrouteSelectedNets());
  item('Area…', '', 'Then drag a box: the traces and vias it touches', () => app.armUnrouteArea());
  item('All but the poured nets', '', 'Every trace and via except on nets that have a pour (e.g. ground stitching)', () => app.unrouteAll(true));
  item('All', '', 'Every trace and via on the board (as EAGLE RIPUP;)', () => app.unrouteAll(false));
  menu.addEventListener('click', (e) => e.stopPropagation());
  document.body.append(menu);
  unrouteMenu = menu;
});
window.addEventListener('click', closeUnroute);

// Selection box filter (P1): a small menu under the Pick button.
const pickBtn = $<HTMLButtonElement>('pickBtn');
let pickMenu: HTMLElement | null = null;
const closePick = () => {
  pickMenu?.remove();
  pickMenu = null;
};
pickBtn.addEventListener('click', (ev) => {
  ev.stopPropagation();
  if (pickMenu) return closePick();
  const f = app.boxFilter;
  const r = pickBtn.getBoundingClientRect();
  const menu = document.createElement('div');
  menu.className = 'pick-menu';
  Object.assign(menu.style, { position: 'fixed', left: `${r.left}px`, top: `${r.bottom + 4}px`, zIndex: '60', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '8px', padding: '8px 10px', fontSize: '12px', display: 'grid', gap: '4px', minWidth: '170px', boxShadow: '0 6px 24px var(--shadow)' });
  const row = (label: string, checked: boolean, on: (v: boolean) => void) => {
    const l = document.createElement('label');
    Object.assign(l.style, { display: 'flex', gap: '6px', alignItems: 'center', cursor: 'pointer' });
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.checked = checked;
    c.addEventListener('change', () => on(c.checked));
    l.append(c, label);
    return l;
  };
  const title = document.createElement('div');
  title.textContent = 'A selection box picks';
  title.style.color = 'var(--dim)';
  menu.append(title);
  const names: Record<BoxKind, string> = { parts: 'Parts', traces: 'Traces', vias: 'Vias', pours: 'Pours', graphics: 'Graphics and text' };
  for (const k of BOX_KINDS) menu.append(row(names[k], f.kinds.has(k), (v) => (v ? f.kinds.add(k) : f.kinds.delete(k))));
  const sep = document.createElement('div');
  sep.style.borderTop = '1px solid var(--line)';
  menu.append(sep, row('Active layer side only', f.activeOnly, (v) => (f.activeOnly = v)));
  menu.addEventListener('click', (e) => e.stopPropagation());
  document.body.append(menu);
  pickMenu = menu;
});
window.addEventListener('click', closePick);

// Option bars of the route and draw tools (P6b): the choices visible next to the tools, kept in step with
// the right mouse button and the keys.
const routeBar = $('routeBar');
const drawBar = $('drawBar');
const cornerSeg = $('cornerSeg');
for (const c of CORNER_MODES) {
  const b = document.createElement('button');
  b.textContent = c.label;
  b.dataset.corner = c.mode;
  b.addEventListener('click', () => app.route.setCorner(c.mode));
  cornerSeg.append(b);
}
const routeModeSel = $<HTMLSelectElement>('routeModeSel');
for (const [m, l] of [['walkaround', 'Walkaround'], ['shove', 'Shove'], ['free', 'Free (no checks)']] as const) routeModeSel.append(new Option(l, m));
routeModeSel.addEventListener('change', () => app.route.setMode(routeModeSel.value as RouteMode));
const routeWidthSel = $<HTMLSelectElement>('routeWidthSel');
routeWidthSel.append(new Option('Width: net rule', ''));
for (const w of WIDTH_PRESETS) routeWidthSel.append(new Option(`Width ${w} mm`, String(w)));
routeWidthSel.addEventListener('change', () => app.route.setWidth(routeWidthSel.value ? Number(routeWidthSel.value) : null));
const routeViaSel = $<HTMLSelectElement>('routeViaSel');
routeViaSel.append(new Option('Via: net rule', ''));
for (const v of VIA_PRESETS) routeViaSel.append(new Option(`Via ${v.d}/${v.h} mm`, `${v.d}/${v.h}`));
routeViaSel.addEventListener('change', () => {
  const [d, h] = routeViaSel.value.split('/').map(Number);
  app.route.setVia(routeViaSel.value ? { d: d!, h: h! } : null);
});
const bendSel = $<HTMLSelectElement>('bendSel');
for (const b of BEND_STYLES) bendSel.append(new Option(`Bend ${b.n}: ${b.label}`, String(b.n)));
bendSel.addEventListener('change', () => ((app.drawing.bend = Number(bendSel.value)), app.requestRender()));
const miterInp = $<HTMLInputElement>('miterInp');
miterInp.addEventListener('change', () => ((app.drawing.miter = Number(miterInp.value) || 0), app.requestRender()));
// Once used, a bar control hands the focus back, so the board keys (Esc, V, W, /…) work at once.
for (const bar of [routeBar, drawBar]) {
  bar.addEventListener('change', (e) => (e.target as HTMLElement).tagName === 'SELECT' && (e.target as HTMLElement).blur());
  bar.addEventListener('click', (e) => (e.target as HTMLElement).closest('button')?.blur());
}
const syncModeBars = () => {
  routeBar.hidden = app.mode !== 'route';
  drawBar.hidden = app.mode !== 'draw' || ['dimension', 'text', 'hole', 'fiducial', 'outline-rect', 'cutout-circle'].includes(app.drawing.kind);
  for (const b of cornerSeg.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', b.dataset.corner === app.route.corner);
  routeModeSel.value = app.route.mode;
  const w = app.route.widthChoice;
  if (w !== null && ![...routeWidthSel.options].some((o) => o.value === String(w))) routeWidthSel.append(new Option(`Width ${w} mm`, String(w)));
  routeWidthSel.value = w === null ? '' : String(w);
  const v = app.route.viaChoice;
  routeViaSel.value = v ? `${v.d}/${v.h}` : '';
  bendSel.value = String(app.drawing.bend);
  if (document.activeElement !== miterInp) miterInp.value = String(app.drawing.miter);
};
app.on('mode', syncModeBars);
syncModeBars();

// Layout grid and align (P5).
const layoutGridSelect = $<HTMLSelectElement>('layoutGridSelect');
for (const g of LAYOUT_GRIDS) layoutGridSelect.append(new Option(`Grid ${g.label}`, String(g.mm)));
layoutGridSelect.addEventListener('change', () => app.setLayoutGrid(Number(layoutGridSelect.value)));
const syncLayoutGrid = () => {
  const g = app.gridStep();
  if (![...layoutGridSelect.options].some((o) => Math.abs(Number(o.value) - g) < 1e-9)) layoutGridSelect.append(new Option(`Grid ${g} mm`, String(g)));
  layoutGridSelect.value = [...layoutGridSelect.options].find((o) => Math.abs(Number(o.value) - g) < 1e-9)!.value;
};
for (const ev of ['change', 'doc'] as const) app.on(ev, syncLayoutGrid);
const layoutAct: Record<string, () => void> = { group: () => app.groupSelection(), ungroup: () => app.ungroupSelection(), array: () => openArray(app) };
const layoutAlignSelect = $<HTMLSelectElement>('layoutAlignSelect');
layoutAlignSelect.addEventListener('change', () => {
  const mode = layoutAlignSelect.value as AlignMode;
  layoutAlignSelect.value = '';
  if (layoutAct[mode as string]) return layoutAct[mode as string]!();
  if (mode) app.alignSelection(mode);
});

$('fitBtn').addEventListener('click', () => app.fit());
$('sideSeg').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (b) (b.blur(), app.viewFrom(b.dataset.side as 'top' | 'bottom'));
});
const syncToolbar = () => {
  for (const b of tools.querySelectorAll<HTMLButtonElement>('button'))
    b.classList.toggle('on', b.dataset.draw ? app.mode === 'draw' && app.drawing.kind === b.dataset.draw : b.dataset.mode === app.mode);
  wrap.classList.toggle('route', app.mode === 'route');
  layerBtn.textContent = app.activeLayer;
  layerBtn.style.borderColor = layerCss(app.activeLayer);
  const h = app.history;
  $<HTMLButtonElement>('undoBtn').disabled = !h?.canUndo;
  $<HTMLButtonElement>('redoBtn').disabled = !h?.canRedo;
  $('undoBtn').title = h?.undoLabel ? `Undo ${h.undoLabel} (Cmd/Ctrl+Z)` : 'Undo';
  $('redoBtn').title = h?.redoLabel ? `Redo ${h.redoLabel} (Shift+Cmd/Ctrl+Z)` : 'Redo';
  $('docTitle').textContent = app.fileName ? `${app.fileName}${app.dirty ? ' •' : ''}` : 'No board';
};
for (const ev of ['mode', 'change', 'doc'] as const) app.on(ev, syncToolbar);
const syncSide = () => {
  for (const b of $('sideSeg').querySelectorAll<HTMLButtonElement>('button')) {
    const on = (b.dataset.side === 'bottom') === app.view.flipped;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }
};
app.on('view', syncSide);
syncSide();
syncToolbar();

// ---- canvas interaction ----
const canvas = app.glCanvas;
type Drag = { x: number; y: number; moved: boolean; kind: 'pan' | 'move' | 'segment' | 'box' | 'draw' | 'vertex'; sx: number; sy: number };
let drag: Drag | null = null;
// Space held over the board: dragging pans (P1, as in the schematic).
let spaceDown = false;
let swallowUp = false;
const typingIn = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, select, textarea, [contenteditable]');
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || app.space !== 'layout' || typingIn(e.target)) return;
  e.preventDefault();
  // Shift+Space while drawing: constrain to 45° (KiCad), not a pan.
  if (e.shiftKey && app.mode === 'draw') return void (!e.repeat && app.drawing.toggleConstrain());
  if (!spaceDown) {
    spaceDown = true;
    if (!drag) app.glCanvas.style.cursor = 'grab';
  }
});
window.addEventListener('keyup', (e) => {
  if (e.code !== 'Space') return;
  spaceDown = false;
  if (!drag) app.glCanvas.style.cursor = '';
});
window.addEventListener('blur', () => (spaceDown = false));
const local = (e: PointerEvent | WheelEvent | MouseEvent) => {
  const r = canvas.getBoundingClientRect();
  return { sx: e.clientX - r.left, sy: e.clientY - r.top };
};

canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 2) return;
  // A paste following the mouse: a click puts it down (P3).
  if (app.pasting && e.button === 0) {
    app.endPaste();
    drag = null;
    swallowUp = true;
    return;
  }
  if (e.button === 1) e.preventDefault(); // no auto-scroll on middle click
  canvas.setPointerCapture(e.pointerId);
  const { sx, sy } = local(e);
  // Pan: middle button or Space + drag. In select mode a left drag on empty board draws a selection box.
  const panning = e.button === 1 || spaceDown;
  let kind: Drag['kind'] = 'pan';
  if (app.mode === 'draw' && !panning && e.button === 0) {
    kind = 'draw';
    app.drawing.down(app.toWorld(sx, sy));
  } else if (app.mode === 'select' && !panning && app.unrouteBoxPending) {
    // Unroute area armed: a drag always draws the box, also when it starts on copper.
    kind = 'box';
  } else if (app.mode === 'select' && !panning && app.commentMode) {
    // A click comments on what is there, a drag on an area; nothing moves.
    kind = 'box';
  } else if (app.mode === 'select' && !panning && app.drawing.beginVertex(app.toWorld(sx, sy), { shift: e.shiftKey, alt: e.altKey })) {
    kind = 'vertex';
  } else if (app.mode === 'select' && !panning) {
    kind = 'box';
    const uid = app.pickAt(sx, sy, e.metaKey || e.ctrlKey);
    // One straight trace (P4): drag that segment sideways, its neighbours following.
    const alone = uid && !e.shiftKey && (!app.selection.size || (app.selection.size === 1 && app.selection.has(uid)));
    if (uid && alone && app.node(uid)?.type === 'trace' && (app.selection.size || !topGroup(app.doc!, uid)) && app.route.beginDrag(uid, app.toWorld(sx, sy))) {
      if (!app.selection.has(uid)) app.select([uid]);
      kind = 'segment';
    } else if (uid && app.movable(uid)) {
      // The point under the pointer now: selecting may open the inspector, which moves the canvas.
      const at = app.toWorld(sx, sy);
      if (!app.selection.has(uid)) app.selectItem(uid, e.shiftKey);
      kind = 'move';
      app.holdView();
      app.beginMove(at);
    } else if (uid) kind = 'pan';
  }
  drag = { x: e.clientX, y: e.clientY, moved: false, kind, sx, sy };
  if (kind === 'pan' && panning) canvas.style.cursor = 'grabbing';
});

canvas.addEventListener('pointermove', (e) => {
  const { sx, sy } = local(e);
  const world = app.toWorld(sx, sy);
  app.cursor = world;
  lastCursor = { space: 'layout', x: world.x, y: world.y };
  collab.presence(lastCursor);
  if (app.pasting && !drag) app.dragMove(world, !e.altKey);
  if (drag) {
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) > 3) drag.moved = true;
    if (drag.moved) {
      if (drag.kind === 'pan') {
        app.panBy(dx, dy);
        drag.x = e.clientX;
        drag.y = e.clientY;
      } else if (drag.kind === 'box') {
        app.selBox = { a: { x: drag.sx, y: drag.sy }, b: { x: sx, y: sy } };
        app.requestRender();
      } else if (drag.kind === 'segment') app.route.dragTo(world);
      else if (drag.kind === 'vertex') app.drawing.dragVertex(world);
      else if (drag.kind === 'draw') app.drawing.hover(world);
      else app.dragMove(world, !e.altKey);
    }
  }
  if (app.mode === 'route') {
    app.route.hover(world, e.shiftKey);
    app.requestRender();
  } else if (app.mode === 'draw') app.drawing.hover(world);
  else if (app.mode === 'measure') app.measure.hover(world); else if (!drag?.moved) app.hoverUid = app.pickAt(sx, sy, e.metaKey || e.ctrlKey);
  updateStatus();
});

canvas.addEventListener('pointerup', (e) => {
  if (swallowUp) return void (swallowUp = false);
  const { sx, sy } = local(e);
  if (drag?.kind === 'move') app.endMove();
  if (drag?.kind === 'segment') app.route.endDrag();
  if (drag?.kind === 'vertex') app.drawing.endVertex();
  if (drag?.kind === 'draw') {
    app.drawing.up(app.toWorld(sx, sy), drag.moved);
    drag = null;
    return;
  }
  canvas.style.cursor = spaceDown ? 'grab' : '';
  if (drag?.kind === 'box') {
    app.selBox = null;
    if (drag.moved && app.unrouteBoxPending) {
      app.unrouteRect({ x: drag.sx, y: drag.sy }, { x: sx, y: sy });
      drag = null;
      return app.requestRender();
    }
    if (drag.moved && app.commentMode) {
      const t = areaTarget('layout', app.toWorld(drag.sx, drag.sy), app.toWorld(sx, sy), undefined, { x: e.clientX, y: e.clientY });
      drag = null;
      return writeComment(t);
    }
    if (drag.moved) {
      app.boxSelect({ x: drag.sx, y: drag.sy }, { x: sx, y: sy }, e.shiftKey);
      drag = null;
      return app.requestRender();
    }
  }
  if (drag?.kind === 'pan' && drag.moved) {
    drag = null;
    return;
  }
  if (drag && !drag.moved && e.button === 0 && app.commentMode) {
    drag = null;
    return placeComment('layout', app.toWorld(sx, sy), undefined, underPointer(sx, sy, e.metaKey || e.ctrlKey)[0], { x: e.clientX, y: e.clientY });
  }
  const pin = drag && !drag.moved && e.button === 0 ? app.commentAt('layout', undefined, sx, sy, (q) => worldToScreenPx(q)) : null;
  if (pin) {
    drag = null;
    return focusComment(pin);
  }
  if (drag && !drag.moved && e.button === 0) {
    if (app.mode === 'route') app.route.click(app.toWorld(sx, sy), e.shiftKey);
    else if (app.mode === 'measure') app.measure.click(app.toWorld(sx, sy));
    else {
      const uid = app.pickAt(sx, sy, e.metaKey || e.ctrlKey);
      if (uid) {
        if (!(app.selection.has(uid) && !e.shiftKey && app.selection.size === 1)) app.selectItem(uid, e.shiftKey);
      } else if (!e.shiftKey) app.select([]);
    }
  }
  drag = null;
});
canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  // The right mouse button steps through the bend styles while drawing (EAGLE): Shift back, Ctrl the other way.
  if (app.mode === 'draw') return app.drawing.cycleBend(e.shiftKey, e.ctrlKey || e.metaKey);
  // Routing: the right button steps through the corner modes (EAGLE's ROUTE changes the wire bend); Esc stops.
  if (app.mode === 'route') return app.route.cycleCorner(e.shiftKey);
  if (app.mode !== 'select' || !app.doc) return;
  const { sx, sy } = local(e);
  commentMenu('layout', app.toWorld(sx, sy), undefined, [...new Set([...underPointer(sx, sy, false), ...underPointer(sx, sy, true)])], { x: e.clientX, y: e.clientY });
});
canvas.addEventListener('dblclick', (e) => {
  // A double-click picks one item of a group.
  if (app.mode === 'select' && app.doc) {
    const { sx, sy } = local(e);
    const uid = app.pickAt(sx, sy, false);
    if (uid && topGroup(app.doc, uid)) (app.select([uid]), app.say('One item of the group: it moves alone now.'));
  }
  if (app.mode === 'draw') app.drawing.dblclick();
  if (app.mode === 'route' && app.route.active) app.route.cancel();
});

canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const { sx, sy } = local(e);
    // Two-finger trackpad scroll pans; a mouse wheel or a pinch (ctrlKey) zooms (P1, as in the schematic).
    if (!e.ctrlKey && isTrackpadScroll(e)) {
      app.panBy(-e.deltaX, -e.deltaY);
      return updateStatus();
    }
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    const dy = Math.max(-120, Math.min(120, e.deltaY * unit));
    app.zoomAt(sx, sy, Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)));
    updateStatus();
  },
  { passive: false },
);

// ---- keyboard ----
window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 's') {
    e.preventDefault();
    return void save(e.shiftKey);
  }
  // Cmd/Ctrl+F finds in the project, not in the page (Ctrl+Shift+F draws a pour).
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f' && app.doc && !(e.target as HTMLElement).closest('dialog')) return void (e.preventDefault(), finder.open());
  // Ctrl+\ hides / shows the left (agent) panel, also from the chat box.
  if (mod && e.key === '\\') return void (e.preventDefault(), toggleLeft());
  const tgt = e.target as HTMLElement;
  // A tool option (a select or button of the route and draw bars) keeps the focus after use; the keys still
  // belong to the board, so give the focus back rather than swallow them (Escape stops the route).
  if (tgt.closest('#routeBar, #drawBar') && (e.key === 'Escape' || (!tgt.closest('input, textarea') && !e.key.startsWith('Arrow') && e.key !== 'Enter' && e.key !== ' '))) tgt.blur();
  else if (tgt.closest('input, select, textarea')) return;
  // The shortcut list (KiCad's List Hotkeys is Ctrl+F1).
  if ((e.key === '?' && !mod) || (mod && e.key === 'F1')) return void (e.preventDefault(), toggleShortcuts());
  if (e.key === 'Escape' && closeShortcuts()) return void e.preventDefault();
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    return e.shiftKey ? app.redo() : app.undo();
  }
  if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    return app.redo();
  }
  if (mod && app.space === 'layout') {
    const k = e.key.toLowerCase();
    // Tools as KiCad (Ctrl+Shift+…); the pour takes F because Ctrl+Shift+Z is Redo here.
    if (e.shiftKey) {
      const tool = ({ f: 'pour', k: 'keepout', p: 'outline-poly', l: 'line' } as const)[k as 'f' | 'k' | 'p' | 'l'];
      if (tool) return void (e.preventDefault(), app.drawing.start(tool));
      if (k === 'm') return void (e.preventDefault(), app.measure.start());
    }
    // Ctrl+/ steps the corner mode while routing (KiCad); with Shift backwards.
    if ((e.key === '/' || e.key === '?') && app.mode === 'route') return void (e.preventDefault(), app.route.cycleCorner(e.shiftKey));
    // Ctrl+B unfills the pours (KiCad "Unfill All Zones"); B fills them.
    if (k === 'b' && !e.shiftKey) return void (e.preventDefault(), app.unfillPours());
    if (k === 'c') return void (e.preventDefault(), app.copyBoard());
    if (k === 'v') return void (e.preventDefault(), app.pasteBoard());
    if (k === 'd') return void (e.preventDefault(), app.duplicateBoard());
    if (k === 'g') return void (e.preventDefault(), e.shiftKey ? app.ungroupSelection() : app.groupSelection());
  }
  if (mod && app.space === 'schematic') {
    const k = e.key.toLowerCase();
    if (k === 'c') return void (e.preventDefault(), sch.copySelection());
    if (k === 'v') return void (e.preventDefault(), sch.paste());
    if (k === 'd') return void (e.preventDefault(), sch.duplicateSelection());
  }
  if (mod) return;
  if (e.key === 'c' || e.key === 'C') {
    app.commentMode = !app.commentMode;
    app.emit('comments');
    app.say(app.commentMode ? 'Click an object or a place to comment on, or drag an area.' : '');
    return e.preventDefault();
  }
  // Drawing: 0–7 pick the bend style (EAGLE SET WIRE_BEND n), before 3 (3D view) and 0 (fit).
  if (app.space === 'layout' && app.mode === 'draw' && /^[0-7]$/.test(e.key)) return void (e.preventDefault(), app.drawing.setBend(Number(e.key)));
  if (e.key === '3') return void toggle3d();
  if (e.key === 'p' || e.key === 'P') return openLibrary();
  if (app.space === 'schematic') {
    switch (e.key) {
      case 'Escape':
        if (sch.cancelPaste()) break;
        if (sch.tool !== 'select') sch.setTool('select');
        else app.select([]);
        break;
      case 'w':
      case 'W':
        sch.setTool('wire');
        break;
      case 'b':
      case 'B':
        sch.setTool('bus');
        break;
      case 'e':
      case 'E':
        sch.setTool('entry');
        break;
      case 'q':
      case 'Q':
        sch.setTool('nc');
        break;
      case '/':
        sch.toggleCorner();
        break;
      case 'l':
      case 'L':
        placeLabel();
        break;
      case 'a':
      case 'A':
        partSelect.focus();
        partSelect.showPicker?.();
        break;
      case 'r':
      case 'R':
        sch.rotateSelection();
        break;
      case 'x':
      case 'X':
        sch.mirrorSelection('h');
        break;
      case 'y':
      case 'Y':
        sch.mirrorSelection('v');
        break;
      case 'Delete':
      case 'Backspace':
        sch.deleteSelection();
        break;
      case 't':
      case 'T':
        sch.addNoteAtCursor();
        break;
      case 'g':
      case 'G':
        sch.groupSelection();
        break;
      case 'u':
      case 'U': {
        const s = sch.sheet();
        const block = s?.parent ? app.node(s.parent) : undefined;
        const up = block?.type === 'block' && block.parent ? app.node(block.parent) : undefined;
        if (up?.type === 'sheet') sch.openSheet(up.uid);
        break;
      }
      case 'Home':
      case '0':
        sch.fit();
        break;
      case 'Tab':
        app.setSpace('layout');
        break;
      default:
        return;
    }
    return e.preventDefault();
  }
  if (app.mode === 'draw' && app.drawing.key(e)) return e.preventDefault();
  switch (e.key) {
    case "'":
      if (app.mode === 'route') app.route.stepVia(1, false);
      break;
    case '\\':
      if (app.mode === 'route') app.route.stepVia(-1, false);
      break;
    case 'PageUp':
    case 'PageDown':
    case '+': {
      const want = e.key === 'PageUp' ? app.copper[0] : e.key === 'PageDown' ? app.copper[app.copper.length - 1] : app.copper[(app.copper.indexOf(app.activeLayer) + 1) % app.copper.length];
      if (want && want !== app.activeLayer) {
        app.activeLayer = want;
        app.route.layerChanged();
        app.emit('mode');
        app.requestRender();
      }
      break;
    }
    case '`':
      app.highlightNetAtCursor();
      break;
    case 't':
    case 'T':
      app.drawing.start('text');
      break;
    case 'Tab':
      app.setSpace('schematic');
      break;
    case 'Escape':
      if (app.unrouteBoxPending) (app.unrouteBoxPending = false), app.say('Unroute cancelled.');
      else if (app.pasting) app.endPaste(true);
      else if (app.mode === 'measure') app.setMode('select');
      else if (app.mode === 'route' && app.route.active) app.route.cancel();
      else if (app.mode === 'route') app.setMode('select');
      else app.select([]);
      break;
    case 'x':
    case 'X':
      app.setMode('route');
      break;
    case 's':
    case 'S':
      app.setMode('select');
      break;
    case 'v':
    case 'V':
      if (app.mode === 'route') {
        if (e.shiftKey) app.route.stepVia();
        else app.route.placeVia();
      }
      break;
    case 'w':
    case 'W':
      if (app.mode === 'route') app.route.stepWidth(e.shiftKey ? -1 : 1);
      break;
    case 'm':
    case 'M':
      app.route.cycleMode();
      break;
    case '/':
      if (app.mode === 'route') app.route.togglePosture();
      break;
    case 'l':
    case 'L':
      app.toggleActiveLayer();
      break;
    case 'b':
    case 'B':
      app.refillPours();
      break;
    case 'r':
      app.rotateSelection(90);
      break;
    case 'R':
      app.rotateSelection(-90);
      break;
    case 'Delete':
    case 'Backspace':
      // While routing, Backspace takes the last placed step back (KiCad).
      if (e.key === 'Backspace' && app.mode === 'route' && app.route.backstep()) break;
      // On a corner handle of a selected outline: that corner goes (EAGLE DELETE); else the selection.
      if (app.mode === 'select' && !app.drawing.deleteCornerAt(app.cursor)) app.deleteSelection();
      break;
    case 'f':
    case 'F':
      // The selected parts go to the other side (P5); with none selected, the view turns over.
      if (!app.flipSelection()) app.flip();
      break;
    case 'k':
    case 'K':
      app.toggleLock();
      break;
    case 'u':
    case 'U':
      if (e.shiftKey) app.unrouteSelectedNets();
      else app.unrouteSelection();
      break;
    case 'q':
    case 'Q':
      if (app.mode === 'measure') app.setMode('select');
      else app.measure.start();
      break;
    case 'Home':
    case '0':
      app.fit();
      break;
    default:
      return;
  }
  e.preventDefault();
});

// ---- selector query ----
const query = $<HTMLInputElement>('query');
const queryInfo = $('queryInfo');
let qTimer = 0;
query.addEventListener('input', () => {
  clearTimeout(qTimer);
  qTimer = window.setTimeout(() => app.runQuery(query.value), 120);
});
query.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && app.queryMatches.size) app.select([...app.queryMatches]);
  if (e.key === 'Escape') {
    query.value = '';
    app.runQuery('');
  }
});
app.on('query', () => {
  query.classList.toggle('bad', !!app.queryError);
  queryInfo.textContent = app.queryError ? 'invalid selector' : app.queryText ? `${app.queryMatches.size} match${app.queryMatches.size === 1 ? '' : 'es'} · Enter selects` : '';
  queryInfo.title = app.queryError ?? '';
});

function updateStatus(): void {
  const hov = app.hoverUid ? app.node(app.hoverUid) : undefined;
  const hovText = app.mode === 'select' && hov ? `  ·  ${hov.type} ${hov.name || hov.props.number || ''}` : '';
  const rn = app.ratsnest.lines.length;
  status.textContent = `x ${app.cursor.x.toFixed(3)}  y ${app.cursor.y.toFixed(3)} mm  ·  ${app.view.scale.toFixed(1)} px/mm  ·  ${rn} unrouted${hovText}`;
}
for (const ev of ['doc', 'change'] as const) app.on(ev, updateStatus);

function worldToScreenPx(p: Vec2): Vec2 {
  const r = app.glCanvas.getBoundingClientRect();
  const w = r.width;
  const h = r.height;
  const dx = (p.x - app.view.cx) * app.view.scale;
  return { x: w / 2 + (app.view.flipped ? -dx : dx), y: h / 2 + (p.y - app.view.cy) * app.view.scale };
}
