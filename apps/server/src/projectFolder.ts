/**
 * Projects on disk (docs/07, D2): a `.hpcb` file and, next to it, its companion folder `<name>.hassassin/`:
 *
 *   project.json          id, name, which change the file has (never keys: a copied folder gives no access)
 *   snapshot.hpcb, log.jsonl   the project as it is now, also what is not saved to the file yet (autosave)
 *   undo.jsonl            what undoes each change since the project was opened
 *   versions/, versions.json   saved versions
 *   chats/<chat>.jsonl    agent conversations
 *   plugin-log.jsonl, decisions.jsonl   what plugins were asked, what agents decided on their own
 *   plugins/<plugin>/     what plugins keep for the project (datasheets)
 *
 * This file also lists folders for the app's own Open and Save dialogs (a browser page gets no paths).
 */
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';

export const FOLDER_EXT = '.hassassin';
/** The companion folder of a project file. */
export const companionOf = (file: string) => file.replace(/\.hpcb$/i, '') + FOLDER_EXT;
export const projectName = (file: string) => basename(file).replace(/\.hpcb$/i, '');
export const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

/** A problem the user can do something about; `code` tells the app which question to ask. */
export class FileProblem extends Error {
  code: 'exists' | 'changed' | 'other-project' | 'bad-path';
  constructor(code: FileProblem['code'], message: string) {
    super(message);
    this.code = code;
  }
}

/** The part of a project's record that travels with its folder. */
export interface FolderInfo {
  format: 1;
  id: string;
  name: string;
  createdAt: string;
  forkedFrom?: string;
  snapshotSeq: number;
  /** The change the `.hpcb` was saved at, and the hash of what was written. */
  savedSeq: number;
  savedHash: string;
}

export async function readFolderInfo(folder: string): Promise<FolderInfo | null> {
  try {
    const f = JSON.parse(await readFile(join(folder, 'project.json'), 'utf8')) as FolderInfo;
    return f.format === 1 && typeof f.id === 'string' && /^[\w-]{6,64}$/.test(f.id) && Number.isInteger(f.snapshotSeq) ? f : null;
  } catch {
    return null;
  }
}

/** Write a file whole or not at all. */
export async function writeWhole(file: string, text: string): Promise<void> {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, text);
  await rename(tmp, file);
}

/** An absolute path of a project file from what a dialog sends. */
export function projectPath(path: unknown): string {
  if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) throw new FileProblem('bad-path', 'Choose a folder and a file name.');
  const p = resolve(path);
  if (!/\.hpcb$/i.test(p) || !projectName(p).trim()) throw new FileProblem('bad-path', 'A project file ends in .hpcb.');
  // One spelling per file: links in the folder's path resolved.
  try {
    return join(realpathSync(dirname(p)), basename(p));
  } catch {
    throw new FileProblem('bad-path', 'That folder does not exist.');
  }
}

const OPENABLE = /\.(hpcb|kicad_pcb|kicad_sch)$/i;

/** One folder for the Open / Save dialog: its folders and the files the app opens, nothing else. */
export async function listFolder(dir: unknown): Promise<{ dir: string; parent: string | null; home: string; folders: string[]; files: { name: string; at: string; bytes: number }[] }> {
  const home = homedir();
  const d = typeof dir === 'string' && isAbsolute(dir) && !dir.includes('\0') ? resolve(dir) : home;
  const folders: string[] = [];
  const files: { name: string; at: string; bytes: number }[] = [];
  for (const e of await readdir(d, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    let isDir = e.isDirectory();
    if (e.isSymbolicLink() || (e.isFile() && OPENABLE.test(e.name))) {
      const s = await stat(join(d, e.name)).catch(() => null);
      isDir = !!s?.isDirectory();
      if (s?.isFile() && OPENABLE.test(e.name)) files.push({ name: e.name, at: s.mtime.toISOString(), bytes: s.size });
    }
    if (isDir && !e.name.endsWith(FOLDER_EXT)) folders.push(e.name);
  }
  const by = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  return { dir: d, parent: dirname(d) === d ? null : dirname(d), home, folders: folders.sort(by), files: files.sort((a, b) => by(a.name, b.name)) };
}

/** The KiCad files opened together: a board brings the schematics next to it when one carries its name. */
export async function kicadFiles(path: string): Promise<{ name: string; text: string }[]> {
  if (!isAbsolute(path) || !/\.(kicad_pcb|kicad_sch)$/i.test(path)) throw new FileProblem('bad-path', 'Choose a .hpcb, .kicad_pcb or .kicad_sch file.');
  const dir = dirname(path);
  const names = [basename(path)];
  if (extname(path).toLowerCase() === '.kicad_pcb') {
    const schs = (await readdir(dir)).filter((n) => /\.kicad_sch$/i.test(n) && !n.startsWith('.'));
    if (schs.includes(basename(path).replace(/\.kicad_pcb$/i, '.kicad_sch'))) names.push(...schs);
  }
  return Promise.all(names.map(async (name) => ({ name, text: await readFile(join(dir, name), 'utf8') })));
}
