/**
 * Open and Save dialogs for files on this machine (docs/07, D2). A browser page gets no paths, so the local
 * server lists the folders; the desktop shell will bring the system's dialogs instead (D6).
 */
import { clear, h } from './dom.ts';

interface Listing {
  dir: string;
  parent: string | null;
  home: string;
  folders: string[];
  files: { name: string; at: string; bytes: number }[];
}

const LAST = 'hassassin:files:dir';
const lastDir = () => {
  try {
    return localStorage.getItem(LAST) ?? undefined;
  } catch {
    return undefined;
  }
};
const joinPath = (dir: string, name: string) => {
  const sep = dir.includes('\\') ? '\\' : '/';
  return dir.endsWith(sep) ? dir + name : dir + sep + name;
};

async function list(dir?: string): Promise<Listing> {
  const r = await fetch('/api/files/list', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(dir ? { dir } : {}) });
  const d = (await r.json().catch(() => ({}))) as Listing & { error?: string };
  if (!r.ok) throw new Error(d.error ?? `HTTP ${r.status}`);
  return d;
}

export interface FileDialog {
  mode: 'open' | 'save';
  /** Suggested file name without extension (save). */
  name?: string;
  /** Folder to start in (default: the last one used). */
  dir?: string;
  /** Shown above the list, for example why another name is needed. */
  note?: string;
  /** Open only: use the browser's own file picker instead. */
  onBrowser?: () => void;
}

/** Ask for a file; resolves with its path, or null when cancelled. Rejects when the server gives no files. */
export async function askFile(o: FileDialog): Promise<string | null> {
  let at: Listing;
  try {
    at = await list(o.dir ?? lastDir());
  } catch (e) {
    if (!(o.dir ?? lastDir())) throw e;
    at = await list(); // the remembered folder is gone
  }
  return new Promise((done) => {
    const dlg = h('dialog', { class: 'annotate-dialog files-dialog' }) as HTMLDialogElement;
    const err = h('div', { class: 'err-text' });
    const where = h('div', { class: 'files-where' });
    const box = h('div', { class: 'files-list', role: 'listbox', 'aria-label': 'Files' });
    const name = h('input', { value: o.name ?? '', spellcheck: 'false', 'aria-label': 'File name' }) as HTMLInputElement;
    let result: string | null = null;
    const finish = (path: string) => {
      result = path;
      try {
        localStorage.setItem(LAST, at.dir);
      } catch {
        /* storage blocked */
      }
      dlg.close();
    };
    const go = async (dir: string) => {
      err.textContent = '';
      try {
        at = await list(dir);
        draw();
      } catch (e) {
        err.textContent = (e as Error).message;
      }
    };
    const saveNow = () => {
      const n = name.value.trim().replace(/\.hpcb$/i, '');
      if (!n || /[\\/:*?"<>|]/.test(n) || n.startsWith('.')) return void (err.textContent = 'Give a file name without \\ / : * ? " < > | and not starting with a dot.');
      finish(joinPath(at.dir, `${n}.hpcb`));
    };
    const draw = () => {
      clear(where);
      clear(box);
      where.append(
        h('button', { title: 'Folder above', ...(at.parent ? {} : { disabled: true }), onclick: () => at.parent && void go(at.parent) }, '↑'),
        h('button', { onclick: () => void go(at.home) }, 'Home'),
        h('span', { class: 'files-path', title: at.dir }, at.dir),
      );
      for (const f of at.folders) box.append(h('button', { class: 'files-row', role: 'option', onclick: () => void go(joinPath(at.dir, f)) }, h('span', {}, `📁 ${f}`)));
      for (const f of at.files) {
        const project = /\.hpcb$/i.test(f.name);
        if (o.mode === 'save' && !project) continue;
        box.append(
          h('button', { class: 'files-row', role: 'option', onclick: () => (o.mode === 'open' ? finish(joinPath(at.dir, f.name)) : (name.value = f.name.replace(/\.hpcb$/i, ''))) },
            h('span', {}, f.name), h('span', { class: 'dim' }, new Date(f.at).toLocaleString())),
        );
      }
      if (!box.children.length) box.append(h('div', { class: 'dim', style: 'padding:8px' }, o.mode === 'open' ? 'No projects or KiCad files in this folder.' : 'This folder is empty.'));
      box.scrollTop = 0;
    };
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') (e.preventDefault(), saveNow());
    });
    dlg.append(
      h('h3', {}, o.mode === 'open' ? 'Open project' : 'Save project'),
      ...(o.note ? [h('p', { class: 'dim' }, o.note)] : []),
      where,
      box,
      ...(o.mode === 'save' ? [h('label', { class: 'files-name' }, h('span', {}, 'Name'), name, h('span', { class: 'dim' }, '.hpcb')), h('p', { class: 'dim' }, 'Versions, agent chats and datasheets go in a folder “name.hassassin” next to the file. Keep the two together.')] : []),
      err,
      h('div', { class: 'row' },
        o.mode === 'open' && o.onBrowser ? h('button', { title: 'Several files at once, or files the server cannot reach', onclick: () => (dlg.close(), o.onBrowser!()) }, 'Browser’s file picker…') : null,
        h('button', { onclick: () => dlg.close() }, 'Cancel'),
        o.mode === 'save' ? h('button', { class: 'primary', onclick: saveNow }, 'Save') : null),
    );
    dlg.addEventListener('close', () => (dlg.remove(), done(result)));
    document.body.append(dlg);
    draw();
    dlg.showModal();
    if (o.mode === 'save') name.select();
  });
}
