/**
 * Browser side of the server: private local projects (D1), inviting others, joining, presence, versions.
 * Every project opened in the app is also open on the local server, where the agent joins it; nothing
 * about it leaves the machine until others are invited.
 * The server is reached on the same origin (/api, /ws); Vite proxies them in development.
 */
import { USER_COLORS } from './theme/palette.ts';
import { SyncClient, type Cursor, type Role, type User, type VersionInfo } from '@hassassin/sync';
import type { App } from './app.ts';

export function identity(ask = false): User {
  let id = '';
  let name = '';
  let color = '';
  try {
    id = localStorage.getItem('hassassin:user:id') ?? '';
    name = localStorage.getItem('hassassin:user:name') ?? '';
    color = localStorage.getItem('hassassin:user:color') ?? '';
  } catch {
    /* storage blocked */
  }
  if (!id) id = Math.random().toString(36).slice(2, 10);
  if (!color) color = USER_COLORS[Math.floor(Math.random() * USER_COLORS.length)]!;
  if (!name && ask) name = (prompt('Your name (shown to collaborators):') ?? '').trim();
  if (!name) name = `Guest ${id.slice(0, 3)}`;
  try {
    localStorage.setItem('hassassin:user:id', id);
    localStorage.setItem('hassassin:user:name', name);
    localStorage.setItem('hassassin:user:color', color);
  } catch {
    /* ignore */
  }
  return { id, name, color, kind: 'person' };
}

export interface Session {
  id: string;
  token: string;
  /** All share links, known only to whoever created the project in this browser. */
  tokens?: Record<Role, string>;
  /** Private to this machine: no links. */
  local?: boolean;
}

const wsUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
export const shareLink = (id: string, token: string) => `${location.origin}${location.pathname}?p=${encodeURIComponent(id)}&t=${encodeURIComponent(token)}`;

function remember(s: Session): void {
  try {
    if (s.tokens) localStorage.setItem(`hassassin:tokens:${s.id}`, JSON.stringify(s.tokens));
  } catch {
    /* ignore */
  }
}
export function knownTokens(id: string): Record<Role, string> | null {
  try {
    return JSON.parse(localStorage.getItem(`hassassin:tokens:${id}`) ?? 'null');
  } catch {
    return null;
  }
}

/** The address of a private local project: its id only, the key stays in this browser. */
const localLink = (id: string) => `${location.origin}${location.pathname}?p=${encodeURIComponent(id)}`;
const LOCAL = 'hassassin:local:';
/** What this browser keeps of a local project: its key, and the change the last saved file has. */
interface LocalEntry {
  token: string;
  name: string;
  at: number;
  savedSeq: number;
}
export function localEntry(id: string): LocalEntry | null {
  try {
    return JSON.parse(localStorage.getItem(LOCAL + id) ?? 'null');
  } catch {
    return null;
  }
}
function keepLocal(id: string, e: LocalEntry | null): void {
  try {
    if (e) localStorage.setItem(LOCAL + id, JSON.stringify(e));
    else localStorage.removeItem(LOCAL + id);
  } catch {
    /* storage blocked: the project stays open in this tab, but not after a reload */
  }
}
/** Link to a project made by a fork or copy, as this browser opens it. */
export const openLink = (s: Session) => (s.local ? localLink(s.id) : shareLink(s.id, s.token));

export class HttpError extends Error {
  status: number;
  /** Which question to ask the user, when there is one ("exists", "changed", "other-project"). */
  code: string;
  constructor(message: string, status: number, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError((data as { error?: string }).error ?? `HTTP ${r.status}`, r.status, (data as { code?: string }).code);
  return data as T;
}

export class Collab {
  session: Session | null = null;
  user: User;
  private app: App;
  private lastSent = 0;
  private pendingCursor: Cursor | null = null;
  private timer = 0;
  /**
   * Why the open project has no local copy on the server: the server is not running ("offline"), or it runs
   * on another machine ("remote"), where a project is only put by sharing it.
   */
  problem: 'offline' | 'remote' | null = null;
  /** The opening of the current document on the local server, while it runs and after. */
  private opening: Promise<void> = Promise.resolve();
  /** Counts the documents opened, so a slow upload of the previous one is dropped. */
  private generation = 0;

  constructor(app: App) {
    this.app = app;
    this.user = identity();
  }

  get client(): SyncClient | null {
    return this.app.collab;
  }

  /**
   * A document is being opened or created in this tab: leave the project before it (it stays on the server as
   * it was) and open the new one as a private local project, once the document is in place.
   */
  opened(): void {
    this.leave();
    this.problem = null;
    history.replaceState(null, '', location.pathname);
    this.opening = new Promise<void>((r) => setTimeout(r, 0)).then(() => this.openLocal());
  }

  /** Open the current document on the local server again (after it was started). */
  retry(): Promise<void> {
    this.opening = this.openLocal();
    return this.opening;
  }

  /** Wait until the open document is on a server: the local one, or a shared project on a remote one. */
  async ready(): Promise<void> {
    await this.opening;
    if (this.session) return;
    if (this.problem === 'remote') await this.share();
    else await this.retry();
    if (!this.session) throw new Error('The local server is not running (pnpm run server).');
  }

  private async openLocal(): Promise<void> {
    if (!this.app.doc || this.session) return;
    const generation = ++this.generation;
    this.user = identity();
    // Edits made while the document is on its way are kept and sent once connected; the document in the tab,
    // with its undo history, stays the one in use.
    const client = new SyncClient({ url: wsUrl(), project: '', user: this.user, target: this.app.syncTarget(), adopt: true });
    client.startRecording();
    const name = this.app.fileName || 'Untitled';
    try {
      const body = `{"local":true,"name":${JSON.stringify(name)},"doc":${this.app.serialize()}}`;
      const r = await api<{ id: string; tokens: { edit: string } }>('/api/projects', { method: 'POST', body });
      if (generation !== this.generation) return client.close();
      keepLocal(r.id, { token: r.tokens.edit, name, at: Date.now(), savedSeq: 0 });
      client.bind(r.id, r.tokens.edit);
      await this.connect(client, { id: r.id, token: r.tokens.edit, local: true });
      this.problem = null;
    } catch (e) {
      client.close();
      if (generation !== this.generation) return;
      this.app.collab = null;
      this.session = null;
      this.problem = e instanceof HttpError && e.status === 403 ? 'remote' : 'offline';
      this.app.emit('collab');
    }
  }

  /** Invite others: the local project gets its links (the same project, its history and agent chats go on). */
  async invite(): Promise<Session> {
    const s = this.session;
    if (!s?.local) return this.share();
    this.user = identity(true);
    const r = await api<{ id: string; tokens: Record<Role, string> }>(`/api/projects/${s.id}/invite?${this.q()}`, { method: 'POST' });
    const next: Session = { id: r.id, token: r.tokens.edit, tokens: r.tokens };
    remember(next);
    keepLocal(s.id, null);
    // Connect again: others see the name just given, and the project is no longer a local one.
    await this.client?.flush();
    await this.join(next.id, next.token);
    return next;
  }

  /** The project was saved to a file: a reload knows whether it has changed since. */
  saved(): void {
    const s = this.session;
    const e = s?.local ? localEntry(s.id) : null;
    if (s && e && this.client) keepLocal(s.id, { ...e, savedSeq: this.client.seq + this.client.pendingCount });
  }

  /** The project's file on this machine: null when it has none yet, undefined when files are not available here. */
  get file(): string | null | undefined {
    const c = this.client;
    return c?.status === 'online' && c.role === 'edit' ? c.project?.disk?.file : undefined;
  }

  /** Save to the project's file, or to `path` (first save, Save as). Throws an HttpError with a `code` to ask about. */
  async save(path?: string, overwrite = false): Promise<string> {
    const s = this.session;
    const c = this.client;
    if (!s || !c) throw new Error('The project is not open on the local server.');
    await c.flush();
    const r = await api<{ id: string; token: string; name: string; file: string; savedSeq: number }>(`/api/projects/${s.id}/save?${this.q()}`, { method: 'POST', body: JSON.stringify({ ...(path ? { path } : {}), overwrite }) });
    if (r.id !== s.id) {
      // "Save as": the new file is a project of its own, with a copy of the data; this tab goes on in it.
      try {
        const chat = localStorage.getItem(`hassassin:agent:chat:${s.id}`);
        if (chat) localStorage.setItem(`hassassin:agent:chat:${r.id}`, chat);
      } catch {
        /* storage blocked */
      }
      keepLocal(r.id, { token: r.token, name: r.name, at: Date.now(), savedSeq: r.savedSeq });
      await this.joinLocal(r.id);
      return r.file;
    }
    if (c.project) Object.assign(c.project, { name: r.name, disk: { file: r.file, savedSeq: r.savedSeq } });
    if (s.local) keepLocal(s.id, { token: s.token, name: r.name, at: Date.now(), savedSeq: r.savedSeq });
    this.app.fileName = r.name;
    this.app.dirty = c.seq > r.savedSeq || c.pendingCount > 0;
    this.app.emit('mode');
    return r.file;
  }

  /** Open a project file of this machine; KiCad files come back as text, for the importer. */
  async openPath(path: string): Promise<{ files: { name: string; text: string }[]; dir: string } | { unsaved: number; changedOutside: boolean }> {
    const r = await api<{ files?: { name: string; text: string }[]; dir?: string; id: string; token: string; name: string; local: boolean; unsaved: number; changedOutside: boolean }>('/api/files/open', { method: 'POST', body: JSON.stringify({ path }) });
    if (r.files) return { files: r.files, dir: r.dir ?? '' };
    this.leave();
    this.problem = null;
    // Another project: nothing of the view, layers or selection of the one before.
    this.app.doc = null;
    this.app.layers = [];
    this.app.stats = {};
    if (r.local) {
      keepLocal(r.id, { token: r.token, name: r.name, at: Date.now(), savedSeq: 0 });
      await this.joinLocal(r.id);
    } else await this.join(r.id, r.token);
    return { unsaved: r.unsaved, changedOutside: r.changedOutside };
  }

  /** Back to the project as its file has it (what was not saved is kept as a version). */
  async revertToFile(): Promise<void> {
    const r = await api<{ seq: number }>(`/api/projects/${this.session!.id}/revert?${this.q()}`, { method: 'POST', body: JSON.stringify({ author: this.user.name }) });
    const disk = this.client?.project?.disk;
    if (disk) disk.savedSeq = r.seq;
    this.app.dirty = false;
    this.app.emit('mode');
  }

  /** Open a private local project of this browser again (after a reload). */
  async joinLocal(id: string): Promise<void> {
    const e = localEntry(id);
    if (!e) throw new Error('It is private to the browser it was opened in.');
    this.leave();
    this.user = identity();
    const client = new SyncClient({ url: wsUrl(), project: id, token: e.token, user: this.user, target: this.app.syncTarget() });
    try {
      await this.connect(client, { id, token: e.token, local: true });
    } catch (err) {
      client.close();
      this.leave();
      throw err;
    }
    if (!client.project?.disk?.file) this.app.dirty = client.seq > e.savedSeq;
    this.app.emit('mode');
  }

  /** Upload the open document as a new shared project and connect as its editor. */
  async share(): Promise<Session> {
    if (!this.app.doc) throw new Error('Open or create a project first.');
    this.user = identity(true);
    const body = JSON.stringify({ name: this.app.fileName || 'Untitled', doc: JSON.parse(this.app.serialize()) });
    const r = await api<{ id: string; tokens: Record<Role, string> }>('/api/projects', { method: 'POST', body });
    const s: Session = { id: r.id, token: r.tokens.edit, tokens: r.tokens };
    remember(s);
    await this.join(s.id, s.token);
    return s;
  }

  async join(id: string, token: string): Promise<void> {
    this.leave();
    if (!this.user.name || this.user.name.startsWith('Guest ')) this.user = identity(true);
    const client = new SyncClient({ url: wsUrl(), project: id, token, user: this.user, target: this.app.syncTarget() });
    await this.connect(client, { id, token, ...(knownTokens(id) ? { tokens: knownTokens(id)! } : {}) });
  }

  private async connect(client: SyncClient, session: Session): Promise<void> {
    this.app.collab = client;
    this.session = session;
    client.on('status', () => this.app.emit('collab'));
    client.on('presence', () => {
      this.app.emit('presence');
      this.app.requestRender();
    });
    client.on('rejected', (r) => {
      // The server no longer has this local project (its data was removed): open it again from this tab.
      if (session.local && r.reason === 'No such project' && this.app.collab === client && client.clientId) {
        this.leave();
        void this.retry();
        return;
      }
      this.app.say(`Not saved: ${r.label} — ${r.reason}`);
    });
    client.on('reset', (r) => this.app.say(r.reason));
    // Routes an agent is still working out, drawn as those of the Autoroute button (whose own run goes first).
    let previewOf = '';
    const endPreview = () => {
      if (previewOf && !this.app.autorouting) this.app.setLivePreview(null);
      previewOf = '';
    };
    client.on('preview', (r) => {
      if (this.app.collab !== client || this.app.autorouting) return;
      if (!r.snap) return void (r.clientId === previewOf && endPreview());
      previewOf = r.clientId;
      this.app.setLivePreview(r.snap);
      if (r.note) this.app.say(`${r.by}: ${r.note}`);
    });
    client.on('presence', (peers) => previewOf && !peers.has(previewOf) && endPreview());
    client.on('status', (s) => s !== 'online' && endPreview());
    let lastToast = 0;
    client.on('remote', (r) => {
      if (Date.now() - lastToast > 2500) {
        lastToast = Date.now();
        this.app.say(`${r.user.name}: ${r.label}`);
      }
    });
    client.on('welcome', ({ role, project }) => {
      if (project.disk?.file) this.app.dirty = client.seq > project.disk.savedSeq;
      else if (!project.local) this.app.dirty = false;
      this.app.fileName = project.name;
      if (role !== 'edit') this.app.say(role === 'view' ? 'You can view this project.' : 'You can view and comment on this project.');
      this.app.emit('collab');
    });
    await client.connect();
    history.replaceState(null, '', openLink(session));
    this.app.emit('collab');
  }

  leave(): void {
    this.generation++;
    this.app.collab?.close();
    this.app.collab = null;
    this.session = null;
    this.app.emit('collab');
  }

  /** Throttled cursor/selection broadcast. */
  presence(cursor: Cursor | null): void {
    const c = this.client;
    if (!c || c.status !== 'online') return;
    this.pendingCursor = cursor;
    const now = performance.now();
    const send = () => {
      this.lastSent = performance.now();
      c.sendPresence(this.pendingCursor, [...this.app.selection].slice(0, 200));
    };
    if (now - this.lastSent > 50) send();
    else if (!this.timer) this.timer = window.setTimeout(() => ((this.timer = 0), send()), 50);
  }

  private q() {
    if (!this.session) throw new Error('Not connected to a shared project.');
    return `token=${encodeURIComponent(this.session.token)}`;
  }

  info() {
    return api<{ project: { name: string; publicRole: string; forkedFrom?: string }; role: Role; versions: VersionInfo[] }>(`/api/projects/${this.session!.id}?${this.q()}`);
  }
  saveVersion(name: string) {
    return api<VersionInfo>(`/api/projects/${this.session!.id}/versions?${this.q()}`, { method: 'POST', body: JSON.stringify({ name, author: this.user.name }) });
  }
  restore(versionId: string) {
    return api<{ ok: boolean }>(`/api/projects/${this.session!.id}/restore?${this.q()}`, { method: 'POST', body: JSON.stringify({ versionId, author: this.user.name }) });
  }
  async fork(name: string, withHistory: boolean): Promise<Session> {
    const r = await api<{ id: string; local?: boolean; tokens: Record<Role, string> }>(`/api/projects/${this.session!.id}/fork?${this.q()}`, { method: 'POST', body: JSON.stringify({ name, history: withHistory }) });
    if (r.local) {
      keepLocal(r.id, { token: r.tokens.edit, name, at: Date.now(), savedSeq: -1 });
      return { id: r.id, token: r.tokens.edit, local: true };
    }
    const s: Session = { id: r.id, token: r.tokens.edit, tokens: r.tokens };
    remember(s);
    return s;
  }
  setPublic(role: 'none' | 'view' | 'comment') {
    return api<{ ok: boolean }>(`/api/projects/${this.session!.id}/public?${this.q()}`, { method: 'POST', body: JSON.stringify({ role }) });
  }
}
