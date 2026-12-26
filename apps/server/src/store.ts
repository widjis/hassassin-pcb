/**
 * Project storage on disk:
 *   <data>/projects/<id>/meta.json        name, share tokens, public role, lineage
 *   <data>/projects/<id>/snapshot.hpcb    document at `snapshotSeq`
 *   <data>/projects/<id>/log.jsonl        transactions after the snapshot
 *   <data>/projects/<id>/versions/*.hpcb  saved versions (+ versions.json index)
 *   <data>/projects/<id>/undo.jsonl       what undoes the recent transactions
 *   <data>/projects/<id>/chats/*.jsonl    agent conversations
 * Once saved to a file on this machine, everything but meta.json is in the companion folder next to that file
 * (projectFolder.ts); meta.json stays here, with the share tokens and the file's path.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { appendFile, cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { applyOps, fromFile, newUid, toFile, type Doc, type DocFile, type Op } from '@hassassin/core';
import { companionOf, FileProblem, hashOf, projectName, readFolderInfo, writeWhole, type FolderInfo } from './projectFolder.ts';
import { ensureComments, type ProjectInfo, type Role, type User, type VersionInfo } from '@hassassin/sync';

export interface Meta extends ProjectInfo {
  tokens: Record<string, Role>;
  snapshotSeq: number;
  /** The project's file on this machine (D2). */
  file?: string;
  /** Its data is in the companion folder next to `file` (from the first save on). */
  folder?: boolean;
  savedSeq?: number;
  savedHash?: string;
}

/** What clients may know of a project's record. */
export function publicInfo(meta: Meta, here: boolean): ProjectInfo {
  const { tokens: _t, snapshotSeq: _s, file, folder: _f, savedSeq, savedHash: _h, ...info } = meta;
  return { ...info, ...(here ? { disk: { file: file ?? null, savedSeq: savedSeq ?? 0 } } : {}) };
}

/** Documents without the time they were written. */
const content = (doc: Doc) => JSON.stringify({ ...toFile(doc), savedAt: '' });

/** Lines of a JSONL file; a line cut off by a crash ends it. */
async function jsonLines<T>(file: string): Promise<{ lines: T[]; torn: boolean }> {
  const text = await readFile(file, 'utf8').catch(() => '');
  const lines: T[] = [];
  for (const l of text.split('\n')) {
    if (!l) continue;
    try {
      lines.push(JSON.parse(l) as T);
    } catch {
      return { lines, torn: true };
    }
  }
  return { lines, torn: text !== '' && !text.endsWith('\n') };
}

export interface LogEntry {
  seq: number;
  at: string;
  user: User;
  label: string;
  ops: Op[];
}

/** A recent transaction with what undoes it (memory only: lost when the server restarts). */
export interface RecentTx {
  seq: number;
  user: User;
  label: string;
  inverse: Op[];
  touched: string[];
  /** Rulesets changed or the whole document was replaced: it may affect anything. */
  global: boolean;
}

export interface LiveProject {
  meta: Meta;
  doc: Doc;
  seq: number;
  versions: VersionInfo[];
  sinceVersion: number;
  lastVersionAt: number;
  recent: RecentTx[];
  /** Lines in undo.jsonl, which is rewritten when it holds many that are no longer kept. */
  undoLines: number;
}

const RECENT_KEEP = 3000;

const CHECKPOINT_EVERY = 200;
const AUTO_VERSION_EVERY_TX = 100;
const AUTO_VERSION_EVERY_MS = 10 * 60 * 1000;

export const token = () => randomBytes(18).toString('base64url');
const newId = () => randomUUID().replace(/-/g, '').slice(0, 16);
/** Fresh keys of a project, by role and (as they are stored) by key. */
function newTokens(): { roles: Record<Role, string>; tokens: Record<string, Role> } {
  const roles: Record<Role, string> = { edit: token(), comment: token(), view: token() };
  return { roles, tokens: { [roles.edit]: 'edit', [roles.comment]: 'comment', [roles.view]: 'view' } };
}

export class Store {
  private live = new Map<string, LiveProject>();
  private loading = new Map<string, Promise<LiveProject>>();
  private dir: string;

  constructor(dataDir: string) {
    this.dir = join(dataDir, 'projects');
  }

  private pdir(id: string) {
    if (!/^[\w-]{6,64}$/.test(id)) throw new Error('Bad project id');
    return join(this.dir, id);
  }

  /** Where a project's data is: its companion folder, or its folder here. */
  dataDir(id: string): string {
    let meta = this.live.get(id)?.meta;
    if (!meta) {
      try {
        meta = JSON.parse(readFileSync(join(this.pdir(id), 'meta.json'), 'utf8')) as Meta;
      } catch {
        /* a project that is not known has no data */
      }
    }
    return this.placeOf(meta) ?? this.pdir(id);
  }
  private placeOf(meta: Meta | undefined): string | null {
    return meta?.folder && meta.file ? companionOf(meta.file) : null;
  }
  /** The companion folder of a project that has one. */
  companion(id: string): string | null {
    const d = this.dataDir(id);
    return d === this.pdir(id) ? null : d;
  }

  async create(name: string, doc: Doc, forkedFrom?: string, local = false): Promise<{ meta: Meta; tokens: Record<Role, string> }> {
    const id = newId();
    const { roles: tokens, tokens: byToken } = newTokens();
    const meta: Meta = {
      id,
      name: name || 'Untitled',
      createdAt: new Date().toISOString(),
      ...(forkedFrom ? { forkedFrom } : {}),
      publicRole: 'none',
      ...(local ? { local: true } : {}),
      tokens: byToken,
      snapshotSeq: 0,
    };
    ensureComments(doc);
    const d = this.pdir(id);
    await mkdir(join(d, 'versions'), { recursive: true });
    await writeFile(join(d, 'snapshot.hpcb'), JSON.stringify(toFile(doc)));
    await writeFile(join(d, 'log.jsonl'), '');
    await writeFile(join(d, 'versions.json'), '[]');
    await this.writeMeta(meta);
    return { meta, tokens };
  }

  private async writeMeta(meta: Meta): Promise<void> {
    const folder = this.placeOf(meta);
    if (folder) {
      const info: FolderInfo = { format: 1, id: meta.id, name: meta.name, createdAt: meta.createdAt, ...(meta.forkedFrom ? { forkedFrom: meta.forkedFrom } : {}), snapshotSeq: meta.snapshotSeq, savedSeq: meta.savedSeq ?? 0, savedHash: meta.savedHash ?? '' };
      await writeWhole(join(folder, 'project.json'), JSON.stringify(info, null, 2));
    }
    await writeWhole(join(this.pdir(meta.id), 'meta.json'), JSON.stringify(meta, null, 2));
  }

  exists(id: string): boolean {
    try {
      return existsSync(join(this.pdir(id), 'meta.json'));
    } catch {
      return false;
    }
  }

  async get(id: string): Promise<LiveProject> {
    const hit = this.live.get(id);
    if (hit) return hit;
    let p = this.loading.get(id);
    if (!p) {
      p = this.load(id);
      this.loading.set(id, p);
    }
    try {
      return await p;
    } finally {
      this.loading.delete(id);
    }
  }

  private async load(id: string): Promise<LiveProject> {
    const meta = JSON.parse(await readFile(join(this.pdir(id), 'meta.json'), 'utf8')) as Meta;
    const folder = this.placeOf(meta);
    const d = folder ?? this.pdir(id);
    if (folder) {
      // The folder's own record goes with its snapshot (it may have been changed on another machine).
      const info = await readFolderInfo(folder);
      if (info?.id !== id) throw new Error(`The project's folder ${folder} is missing. Open the project file again.`);
      const { format: _f, ...rest } = info;
      Object.assign(meta, rest);
    }
    const doc = fromFile(JSON.parse(await readFile(join(d, 'snapshot.hpcb'), 'utf8')) as DocFile);
    let seq = meta.snapshotSeq;
    const log = await jsonLines<LogEntry>(join(d, 'log.jsonl'));
    for (const e of log.lines) {
      if (e.seq <= seq) continue;
      try {
        applyOps(doc, e.ops);
      } catch {
        /* an entry that failed at write time was never logged; ignore defensive mismatch */
      }
      seq = e.seq;
    }
    ensureComments(doc);
    const versions = (JSON.parse(await readFile(join(d, 'versions.json'), 'utf8').catch(() => '[]')) as VersionInfo[]).filter((v) => /^[\w-]+$/.test(v.id));
    const undo = await jsonLines<RecentTx>(join(d, 'undo.jsonl'));
    const recent = undo.lines.filter((e) => e.seq <= seq).slice(-RECENT_KEEP);
    const lp: LiveProject = { meta, doc, seq, versions, sinceVersion: 0, lastVersionAt: Date.now(), recent, undoLines: undo.lines.length };
    this.live.set(id, lp);
    // Cut off by a crash: start clean files, so the next line does not continue a broken one.
    if (log.torn) await this.checkpoint(lp);
    if (undo.torn) await this.writeUndo(lp);
    return lp;
  }

  roleFor(lp: LiveProject, tok?: string): Role | null {
    const r = tok ? lp.meta.tokens[tok] : undefined;
    if (r) return r;
    return lp.meta.publicRole === 'none' ? null : lp.meta.publicRole;
  }

  /**
   * Changes of one project run one after another: whoever awaits one can announce it before the next is
   * applied. Side by side, two log writes could finish in the other order and clients would apply them so.
   */
  private queues = new WeakMap<LiveProject, Promise<unknown>>();
  private inTurn<T>(lp: LiveProject, fn: () => Promise<T>): Promise<T> {
    const run = (this.queues.get(lp) ?? Promise.resolve()).then(fn);
    this.queues.set(lp, run.catch(() => {}));
    return run;
  }

  /** Apply and persist one transaction. Throws (and changes nothing) if the ops do not apply. */
  commit(lp: LiveProject, user: User, label: string, ops: Op[]): Promise<number> {
    return this.inTurn(lp, () => this.commitNow(lp, user, label, ops));
  }

  /** Remember what undoes a change, on disk too: the undo of agent replies outlives a restart. */
  private async remember(lp: LiveProject, tx: RecentTx): Promise<void> {
    lp.recent.push(tx);
    if (lp.recent.length > RECENT_KEEP) lp.recent.splice(0, lp.recent.length - RECENT_KEEP);
    if (++lp.undoLines > 2 * RECENT_KEEP) return this.writeUndo(lp);
    await appendFile(join(this.dataDir(lp.meta.id), 'undo.jsonl'), JSON.stringify(tx) + '\n');
  }
  private async writeUndo(lp: LiveProject): Promise<void> {
    await writeWhole(join(this.dataDir(lp.meta.id), 'undo.jsonl'), lp.recent.map((e) => JSON.stringify(e) + '\n').join(''));
    lp.undoLines = lp.recent.length;
  }

  private async commitNow(lp: LiveProject, user: User, label: string, ops: Op[]): Promise<number> {
    const res = applyOps(lp.doc, ops);
    lp.seq += 1;
    const entry: LogEntry = { seq: lp.seq, at: new Date().toISOString(), user, label, ops };
    await appendFile(join(this.dataDir(lp.meta.id), 'log.jsonl'), JSON.stringify(entry) + '\n');
    await this.remember(lp, { seq: lp.seq, user, label, inverse: res.inverse, touched: [...res.touched], global: res.global });
    lp.sinceVersion++;
    if (lp.seq - lp.meta.snapshotSeq >= CHECKPOINT_EVERY) await this.checkpoint(lp);
    if (lp.sinceVersion >= AUTO_VERSION_EVERY_TX || (lp.sinceVersion > 0 && Date.now() - lp.lastVersionAt > AUTO_VERSION_EVERY_MS)) {
      await this.saveVersion(lp, 'Auto-save', 'server', true);
    }
    return lp.seq;
  }

  async checkpoint(lp: LiveProject): Promise<void> {
    const d = this.dataDir(lp.meta.id);
    await writeWhole(join(d, 'snapshot.hpcb'), JSON.stringify(toFile(lp.doc)));
    lp.meta.snapshotSeq = lp.seq;
    await this.writeMeta(lp.meta);
    await writeFile(join(d, 'log.jsonl'), '');
  }

  async saveVersion(lp: LiveProject, name: string, author: string, auto = false): Promise<VersionInfo> {
    const v: VersionInfo = { id: newUid('v'), name: name || 'Version', seq: lp.seq, at: new Date().toISOString(), author, auto };
    const d = this.dataDir(lp.meta.id);
    await writeFile(join(d, 'versions', `${v.id}.hpcb`), JSON.stringify(toFile(lp.doc)));
    lp.versions.unshift(v);
    // Keep the newest 30 automatic versions.
    const autos = lp.versions.filter((x) => x.auto);
    if (autos.length > 30) lp.versions = lp.versions.filter((x) => !x.auto || autos.indexOf(x) < 30);
    await writeFile(join(d, 'versions.json'), JSON.stringify(lp.versions, null, 2));
    lp.sinceVersion = 0;
    lp.lastVersionAt = Date.now();
    return v;
  }

  async versionDoc(lp: LiveProject, versionId: string): Promise<Doc> {
    if (!lp.versions.some((v) => v.id === versionId)) throw new Error('No such version');
    return fromFile(JSON.parse(await readFile(join(this.dataDir(lp.meta.id), 'versions', `${versionId}.hpcb`), 'utf8')) as DocFile);
  }

  /** Replace the document with a saved version (the current state is saved first). */
  restore(lp: LiveProject, versionId: string, author: string): Promise<void> {
    return this.inTurn(lp, () => this.restoreNow(lp, versionId, author));
  }

  private async restoreNow(lp: LiveProject, versionId: string, author: string): Promise<void> {
    const doc = await this.versionDoc(lp, versionId);
    await this.saveVersion(lp, 'Before restore', author, false);
    await this.replaceDoc(lp, doc, author, 'Restore version');
  }

  /** Put another document in the project's place; nothing before it can be undone step by step any more. */
  private async replaceDoc(lp: LiveProject, doc: Doc, author: string, label: string): Promise<void> {
    lp.doc = doc;
    ensureComments(lp.doc);
    lp.seq += 1;
    await this.remember(lp, { seq: lp.seq, user: { id: 'server', name: author, color: '#999999', kind: 'person' }, label, inverse: [], touched: [], global: true });
    await this.checkpoint(lp);
  }

  // ---------------------------------------------------------------- files on this machine (D2)

  /**
   * Open a `.hpcb`. Its companion folder brings the project's data and what was not saved to the file yet; a
   * file without one opens as a new local project (or the one this machine still has of that file). When the
   * file is not what the folder last saved, the file wins and what the folder had becomes a version.
   */
  async openFile(file: string): Promise<{ lp: LiveProject; token: string; unsaved: number; changedOutside: boolean }> {
    const text = await readFile(file, 'utf8');
    const fromDisk = fromFile(JSON.parse(text)); // refuse a damaged file before touching anything
    ensureComments(fromDisk);
    const hash = hashOf(text);
    const folder = companionOf(file);
    const info = await readFolderInfo(folder);
    let id: string;
    if (info) id = await this.register(file, folder, info);
    else {
      const known = await this.knownFile(file);
      if (known) id = known;
      else {
        const { meta } = await this.create(projectName(file), fromFile(JSON.parse(text)), undefined, true);
        await this.writeMeta({ ...meta, file, savedSeq: 0, savedHash: hash });
        id = meta.id;
      }
    }
    const wasLive = this.live.has(id);
    const lp = await this.get(id);
    return this.inTurn(lp, async () => {
      if (!wasLive && lp.recent.length) {
        // The undo history is that of one opening.
        lp.recent = [];
        await this.writeUndo(lp);
      }
      const same = content(lp.doc) === content(fromDisk);
      const changedOutside = hash !== lp.meta.savedHash && !same;
      if (changedOutside) {
        await this.saveVersion(lp, 'Before the file was changed elsewhere', 'Hassassin');
        await this.replaceDoc(lp, fromDisk, 'Hassassin', 'Open the changed file');
      }
      if (changedOutside || same || hash !== lp.meta.savedHash) Object.assign(lp.meta, { savedSeq: lp.seq, savedHash: hash });
      lp.meta.name = projectName(file);
      await this.writeMeta(lp.meta);
      const token = Object.entries(lp.meta.tokens).find(([, r]) => r === 'edit')![0];
      return { lp, token, unsaved: lp.seq - (lp.meta.savedSeq ?? 0), changedOutside };
    });
  }

  /** The record here of a project folder: made, moved with the folder, or a new one for a copy. */
  private async register(file: string, folder: string, info: FolderInfo): Promise<string> {
    let id = info.id;
    if (this.exists(id)) {
      const meta = this.live.get(id)?.meta ?? (JSON.parse(await readFile(join(this.pdir(id), 'meta.json'), 'utf8')) as Meta);
      if (meta.folder && meta.file === file) return id;
      const other = this.placeOf(meta);
      if (other && (await readFolderInfo(other))?.id !== id) {
        // The file and its folder were moved or renamed.
        meta.file = file;
        await writeWhole(join(this.pdir(id), 'meta.json'), JSON.stringify(meta, null, 2));
        return id;
      }
      // The project it was copied from is still there: the copy is a project of its own.
      id = newId();
    }
    const { format: _f, ...rest } = info;
    await mkdir(this.pdir(id), { recursive: true });
    await mkdir(join(folder, 'versions'), { recursive: true });
    await this.writeMeta({ ...rest, id, publicRole: 'none', local: true, tokens: newTokens().tokens, file, folder: true });
    return id;
  }

  /** The project this machine keeps of a file that has no companion folder. */
  private async knownFile(file: string): Promise<string | null> {
    let best: { id: string; at: string } | null = null;
    for (const id of await readdir(this.dir).catch(() => [] as string[])) {
      try {
        const m = this.live.get(id)?.meta ?? (JSON.parse(await readFile(join(this.pdir(id), 'meta.json'), 'utf8')) as Meta);
        if (m.file === file && !m.folder && (!best || m.createdAt > best.at)) best = { id, at: m.createdAt };
      } catch {
        /* not a project */
      }
    }
    return best?.id ?? null;
  }

  /** Go back to the project as its file has it; what was not saved becomes a version. */
  revertToFile(lp: LiveProject, author: string): Promise<void> {
    return this.inTurn(lp, async () => {
      if (!lp.meta.file) throw new Error('This project has no file yet.');
      const text = await readFile(lp.meta.file, 'utf8');
      const doc = fromFile(JSON.parse(text));
      await this.saveVersion(lp, 'Unsaved changes', author);
      await this.replaceDoc(lp, doc, author, 'Back to the saved file');
      Object.assign(lp.meta, { savedSeq: lp.seq, savedHash: hashOf(text) });
      await this.writeMeta(lp.meta);
    });
  }

  /**
   * Save to a `.hpcb`: the project's own file, or `file` (first save, Save as). The first save moves the
   * project's data into the companion folder; "Save as" of a project that has one makes a new project with a
   * copy of its data and leaves the old file alone. Returns the project that has the file now.
   */
  saveFile(lp: LiveProject, file: string, overwrite = false): Promise<LiveProject> {
    return this.inTurn(lp, async () => {
      const own = lp.meta.file === file;
      const folder = companionOf(file);
      // Never write over another project's chats and versions; said before asking whether to replace the file.
      if (!(own && lp.meta.folder) && existsSync(folder) && (await readdir(folder)).length) throw new FileProblem('other-project', `“${basename(folder)}” next to it holds the data of another project. Choose another name.`);
      const onDisk = await readFile(file, 'utf8').catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return null;
        throw e;
      });
      if (onDisk !== null && !overwrite) {
        if (!own) throw new FileProblem('exists', `${projectName(file)}.hpcb already exists.`);
        if (hashOf(onDisk) !== lp.meta.savedHash) throw new FileProblem('changed', `${projectName(file)}.hpcb was changed by another program since it was opened or saved here.`);
      }
      let target = lp;
      if (!(own && lp.meta.folder)) {
        const from = this.dataDir(lp.meta.id);
        await this.checkpoint(lp);
        await mkdir(folder, { recursive: true });
        await cp(from, folder, { recursive: true, filter: (p) => p !== join(from, 'meta.json') && p !== join(from, 'project.json') });
        await mkdir(join(folder, 'versions'), { recursive: true });
        if (lp.meta.folder) {
          const id = newId();
          await mkdir(this.pdir(id), { recursive: true });
          await this.writeMeta({ ...lp.meta, id, createdAt: new Date().toISOString(), forkedFrom: lp.meta.id, publicRole: 'none', local: true, tokens: newTokens().tokens, file, name: projectName(file) });
          target = await this.get(id);
        } else {
          Object.assign(lp.meta, { file, folder: true });
          await this.writeMeta(lp.meta);
          for (const e of await readdir(from)) if (e !== 'meta.json') await rm(join(from, e), { recursive: true, force: true });
        }
      } else await this.checkpoint(lp);
      const text = JSON.stringify(toFile(target.doc));
      await writeWhole(file, text);
      Object.assign(target.meta, { name: projectName(file), savedSeq: target.seq, savedHash: hashOf(text) });
      await this.writeMeta(target.meta);
      return target;
    });
  }

  /** Copy a project. `withHistory` keeps saved versions (fork) or starts fresh (clone). */
  async fork(lp: LiveProject, name: string, withHistory: boolean) {
    const copy = fromFile(JSON.parse(JSON.stringify(toFile(lp.doc))) as DocFile);
    const res = await this.create(name, copy, lp.meta.id, lp.meta.local);
    if (withHistory) {
      const from = join(this.dataDir(lp.meta.id), 'versions');
      const to = join(this.pdir(res.meta.id), 'versions');
      for (const f of await readdir(from)) await writeFile(join(to, f), await readFile(join(from, f)));
      await writeFile(join(this.pdir(res.meta.id), 'versions.json'), JSON.stringify(lp.versions, null, 2));
    }
    return res;
  }

  /** Others are invited: the private local project becomes one that its links open (D1). */
  async invite(lp: LiveProject): Promise<Record<Role, string>> {
    if (lp.meta.local) {
      delete lp.meta.local;
      await this.writeMeta(lp.meta);
    }
    const of = (r: Role) => Object.entries(lp.meta.tokens).find(([, v]) => v === r)![0];
    return { edit: of('edit'), comment: of('comment'), view: of('view') };
  }

  /**
   * Remove private local projects that were opened and never changed: every file opened in the app gets one,
   * and an untouched one holds nothing the file does not. Run at start, for those older than `olderThanMs`.
   */
  async pruneUntouched(olderThanMs: number): Promise<number> {
    let removed = 0;
    for (const id of await readdir(this.dir).catch(() => [] as string[])) {
      if (!this.exists(id) || this.live.has(id)) continue;
      const d = this.pdir(id);
      try {
        const meta = JSON.parse(await readFile(join(d, 'meta.json'), 'utf8')) as Meta;
        if (!meta.local || meta.folder || meta.forkedFrom || meta.snapshotSeq > 0 || !(Date.now() - Date.parse(meta.createdAt) > olderThanMs)) continue;
        if ((await readFile(join(d, 'log.jsonl'), 'utf8')).trim() || (JSON.parse(await readFile(join(d, 'versions.json'), 'utf8')) as unknown[]).length || existsSync(join(d, 'chats'))) continue;
        await rm(d, { recursive: true });
        removed++;
      } catch {
        /* unreadable: leave it alone */
      }
    }
    return removed;
  }

  async setPublic(lp: LiveProject, role: Role | 'none'): Promise<void> {
    lp.meta.publicRole = role;
    await this.writeMeta(lp.meta);
  }

  async rename(lp: LiveProject, name: string): Promise<void> {
    lp.meta.name = name;
    await this.writeMeta(lp.meta);
  }
}

/** The transactions one agent made between two sequence numbers (one reply of a chat). */
export function agentEdits(lp: LiveProject, from: number, to: number, agentName: string): RecentTx[] {
  return lp.recent.filter((e) => e.seq > from && e.seq <= to && e.user.kind === 'agent' && e.user.name === agentName);
}

/**
 * The ops that undo one agent reply, or why it cannot be undone safely: its changes are no longer
 * kept, or someone changed the same objects (or the whole document) afterwards.
 */
export function planUndo(lp: LiveProject, from: number, to: number, agentName: string): { ops: Op[]; count: number } | { error: string } {
  const mine = agentEdits(lp, from, to, agentName);
  if (!mine.length) return { error: 'This reply made no changes that can still be undone.' };
  const oldest = lp.recent[0]?.seq ?? Infinity;
  if (oldest > from + 1 && lp.seq > from) {
    // Some of the turn's transactions may have dropped out of memory (or the server restarted).
    const kept = new Set(lp.recent.map((e) => e.seq));
    for (let s = from + 1; s <= to; s++) if (!kept.has(s)) return { error: 'These changes are too old to undo one by one. Restore a version from History instead.' };
  }
  if (mine.some((e) => e.global)) return { error: 'These changes include rule changes, which cannot be undone on their own. Restore a version from History instead.' };
  const seqs = new Set(mine.map((e) => e.seq));
  const touched = new Set(mine.flatMap((e) => e.touched));
  const first = Math.min(...seqs);
  for (const e of lp.recent) {
    if (e.seq <= first || seqs.has(e.seq)) continue;
    if (e.global || e.touched.some((u) => touched.has(u)))
      return { error: `${e.user.name} changed the same objects afterwards (${e.label}). Undoing now would overwrite that; restore a version from History instead.` };
  }
  const ops = mine
    .slice()
    .sort((a, b) => b.seq - a.seq)
    .flatMap((e) => e.inverse);
  return { ops, count: mine.length };
}
