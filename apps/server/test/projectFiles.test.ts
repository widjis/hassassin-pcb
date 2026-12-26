/** Projects as a file with a companion folder (docs/07, D2). */
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { toFile, type Doc, type Op } from '@hassassin/core';
import { newProject, type ModelCall } from '@hassassin/tools';
import type { Role, User } from '@hassassin/sync';
import { keepable } from '../src/chatStore.ts';
import { startServer } from '../src/server.ts';

type Server = Awaited<ReturnType<typeof startServer>>;
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s.close()));
});
const tmp = (n: string) => realpathSync(mkdtempSync(join(tmpdir(), n)));

/** Adds a capacitor, then answers. */
const model: ModelCall = async (params, onText) => {
  const last = params.messages.at(-1)!;
  const after = Array.isArray(last.content) && last.content.some((c) => (c as { type: string }).type === 'tool_result');
  const content = after ? [{ type: 'text', text: 'Added C1 for you.', citations: null }] : [{ type: 'tool_use', id: `tu_${Math.random()}`, name: 'add_part', input: { kind: 'capacitor', x: 10, y: 10, value: '1u' } }];
  if (after) onText('Added C1 for you.');
  return { id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: after ? 'end_turn' : 'tool_use', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0 } } as never;
};

/** One machine: a server with its own data. */
async function machine(dataDir = tmp('hdisk-data-')) {
  const s = await startServer({ port: 0, dataDir, kicad: false, agentModel: model, builtinPlugins: null });
  servers.push(s);
  const post = async (path: string, body: unknown = {}) => {
    const r = await fetch(`http://127.0.0.1:${s.port}${path}`, { method: 'POST', body: JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, text, json: (text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : null) as never as Record<string, any> };
  };
  const create = async (doc: Doc) => (await post('/api/projects', { name: 'x', local: true, doc: toFile(doc) })).json as { id: string; tokens: { edit: string } };
  const open = async (path: string) => (await post('/api/files/open', { path })).json as { id: string; token: string; name: string; unsaved: number; changedOutside: boolean };
  const save = (id: string, token: string, body: Record<string, unknown> = {}) => post(`/api/projects/${id}/save?token=${token}`, body);
  const set = async (id: string, v: number) => s.store.commit(await s.store.get(id), ana, `Set ${v}`, setK(v));
  return { s, dataDir, post, create, open, save, set, k: async (id: string) => (await s.store.get(id)).doc.meta.k };
}
const ana: User = { id: 'a', name: 'Ana', color: '#fff' };
const setK = (v: number): Op[] => [{ op: 'setMeta', key: 'k', value: v }];
const kOf = (file: string) => (JSON.parse(readFileSync(file, 'utf8')) as { meta: { k?: number } }).meta.k;
const symbols = (d: Doc) => [...d.nodes.values()].filter((n) => n.type === 'symbol').map((n) => n.name);

describe('a project on disk with its own data', () => {
  it('comes back with chats, versions, plugin log and datasheets, also on another machine', async () => {
    const a = await machine();
    const dir = tmp('hdisk-');
    const file = join(dir, 'board.hpcb');
    const p = await a.create(newProject('x').doc);
    const lp = await a.s.store.get(p.id);
    // Before the first save: a chat, a version, a plugin call and a stored datasheet, kept by the server.
    await a.post(`/api/agent/${p.id}?token=${p.tokens.edit}`, { prompt: 'add a capacitor', user: { name: 'Ana' } });
    await a.s.store.saveVersion(lp, 'First', 'Ana');
    mkdirSync(join(a.dataDir, 'plugin-log'), { recursive: true });
    writeFileSync(join(a.dataDir, 'plugin-log', `${p.id}.jsonl`), `${JSON.stringify({ at: 'x', chat: 'c', by: 'Ana', plugin: 'web', tool: 'search', args: '{}', ok: true, bytes: 1, hosts: [] })}\n`);
    const sha = 'a'.repeat(64);
    mkdirSync(join(a.dataDir, 'plugin-data', 'datasheets', p.id), { recursive: true });
    writeFileSync(join(a.dataDir, 'plugin-data', 'datasheets', p.id, `${sha}.pdf`), '%PDF');

    const r = await a.save(p.id, p.tokens.edit, { path: file });
    expect(r.json).toMatchObject({ id: p.id, name: 'board', file });
    const folder = join(dir, 'board.hassassin');
    expect(readdirSync(folder).sort()).toEqual(['chats', 'log.jsonl', 'plugin-log.jsonl', 'plugins', 'project.json', 'snapshot.hpcb', 'undo.jsonl', 'versions', 'versions.json']);
    // Moved, not copied; the keys stay with the server.
    expect(readdirSync(join(a.dataDir, 'projects', p.id))).toEqual(['meta.json']);
    expect(existsSync(join(a.dataDir, 'plugin-data', 'datasheets', p.id))).toBe(false);
    const key = p.tokens.edit;
    for (const f of readdirSync(folder, { recursive: true, withFileTypes: true })) if (f.isFile()) expect(readFileSync(join(f.parentPath, f.name), 'utf8')).not.toContain(key);

    const check = async (m: typeof a, path: string) => {
      const o = await m.open(path);
      expect(o).toMatchObject({ id: p.id, name: 'board', unsaved: 0, changedOutside: false });
      const q = `token=${o.token}`;
      expect(symbols((await m.s.store.get(o.id)).doc)).toEqual(['C1']);
      const chats = (await m.post(`/api/agent/${o.id}/chats?${q}`)).json as unknown as { by: string; running: boolean; events: { type: string; text?: string }[] }[];
      expect(chats).toHaveLength(1);
      expect(chats[0]).toMatchObject({ by: 'Ana', running: false });
      expect(chats[0]!.events.filter((e) => e.type === 'user' || e.type === 'text').map((e) => e.text)).toEqual(['add a capacitor', 'Added C1 for you.']);
      const info = (await (await fetch(`http://127.0.0.1:${m.s.port}/api/projects/${o.id}?${q}`)).json()) as { versions: { name: string }[] };
      expect(info.versions.map((v) => v.name)).toContain('First');
      expect((await m.post(`/api/agent/${o.id}/plugins?${q}`)).json.log).toHaveLength(1);
      expect((await fetch(`http://127.0.0.1:${m.s.port}/api/agent/${o.id}/datasheets/${sha}?${q}`, { method: 'POST' })).status).toBe(200);
      return o;
    };
    await a.s.close();
    await check(await machine(a.dataDir), file); // closed and opened again
    const elsewhere = tmp('hdisk-b-');
    cpSync(dir, elsewhere, { recursive: true });
    const b = await machine();
    const o = await check(b, join(elsewhere, 'board.hpcb'));
    expect(o.token).not.toBe(key);
  });

  it('the .hpcb alone still opens, and its folder is made on the first save', async () => {
    const m = await machine();
    const dir = tmp('hdisk-');
    const file = join(dir, 'old.hpcb');
    writeFileSync(file, JSON.stringify(toFile(newProject('old').doc)));
    const o = await m.open(file);
    expect(o).toMatchObject({ name: 'old', unsaved: 0, changedOutside: false });
    expect(readdirSync(dir)).toEqual(['old.hpcb']);
    // Opened again: the same project, with what was not saved.
    await m.set(o.id, 1);
    expect(await m.open(file)).toMatchObject({ id: o.id, unsaved: 1, changedOutside: false });
    expect((await m.save(o.id, o.token)).status).toBe(200);
    expect(readdirSync(dir).sort()).toEqual(['old.hassassin', 'old.hpcb']);
    expect(kOf(file)).toBe(1);
  });

  it('keeps unsaved changes over a crash, and can go back to the saved file', async () => {
    const a = await machine();
    const file = join(tmp('hdisk-'), 'c.hpcb');
    const p = await a.create(newProject('x').doc);
    await a.set(p.id, 1);
    await a.save(p.id, p.tokens.edit, { path: file });
    await a.set(p.id, 2);
    await a.set(p.id, 3);
    expect(kOf(file)).toBe(1); // the file changes only on Save
    await a.s.close();
    appendFileSync(join(file.replace('.hpcb', '.hassassin'), 'log.jsonl'), '{"seq":4,"ops":[{"op"'); // cut off mid-write
    const b = await machine(a.dataDir);
    const o = await b.open(file);
    expect(o.unsaved).toBe(2);
    expect(await b.k(o.id)).toBe(3);
    await b.set(o.id, 4);
    await b.s.close();
    const c = await machine(a.dataDir);
    expect(await c.k((await c.open(file)).id)).toBe(4);
    expect((await c.post(`/api/projects/${o.id}/revert?token=${o.token}`)).status).toBe(200);
    expect(await c.k(o.id)).toBe(1);
    expect((await c.s.store.get(o.id)).versions[0]!.name).toBe('Unsaved changes');
    expect((await c.open(file)).unsaved).toBe(0);
  });

  it('a file changed by another program wins; what the project had is a version', async () => {
    const m = await machine();
    const file = join(tmp('hdisk-'), 'd.hpcb');
    const p = await m.create(newProject('x').doc);
    await m.save(p.id, p.tokens.edit, { path: file });
    await m.set(p.id, 5);
    const f = JSON.parse(readFileSync(file, 'utf8'));
    f.meta.k = 9;
    writeFileSync(file, JSON.stringify(f));
    // Saving over it asks first.
    expect(await m.save(p.id, p.tokens.edit)).toMatchObject({ status: 409, json: { code: 'changed' } });
    expect(kOf(file)).toBe(9);
    const o = await m.open(file);
    expect(o).toMatchObject({ id: p.id, changedOutside: true, unsaved: 0 });
    expect(await m.k(o.id)).toBe(9);
    const lp = await m.s.store.get(o.id);
    expect((await m.s.store.versionDoc(lp, lp.versions[0]!.id)).meta.k).toBe(5);
  });

  it('follows a moved project, and a copy is a project of its own', async () => {
    const m = await machine();
    const dir = tmp('hdisk-');
    const at = (n: string) => join(dir, `${n}.hpcb`);
    const p = await m.create(newProject('x').doc);
    await m.save(p.id, p.tokens.edit, { path: at('one') });
    cpSync(at('one'), at('copy'));
    cpSync(join(dir, 'one.hassassin'), join(dir, 'copy.hassassin'), { recursive: true });
    const copy = await m.open(at('copy'));
    expect(copy.id).not.toBe(p.id);
    await m.set(copy.id, 7);
    expect(await m.k(p.id)).toBeUndefined();
    renameSync(at('one'), at('moved'));
    renameSync(join(dir, 'one.hassassin'), join(dir, 'moved.hassassin'));
    expect((await m.open(at('moved'))).id).toBe(p.id);
    await m.set(p.id, 8);
    expect((await m.save(p.id, p.tokens.edit)).json.file).toBe(at('moved'));
    expect(kOf(at('moved'))).toBe(8);
    expect(existsSync(at('one'))).toBe(false);
  });

  it('Save as leaves the old project alone, and never writes over another one unasked', async () => {
    const m = await machine();
    const dir = tmp('hdisk-');
    const at = (n: string) => join(dir, `${n}.hpcb`);
    const p = await m.create(newProject('x').doc);
    await m.set(p.id, 1);
    await m.save(p.id, p.tokens.edit, { path: at('a') });
    await m.set(p.id, 2);
    const b = (await m.save(p.id, p.tokens.edit, { path: at('b') })).json as { id: string; token: string };
    expect(b.id).not.toBe(p.id);
    expect([kOf(at('a')), kOf(at('b'))]).toEqual([1, 2]);
    writeFileSync(at('plain'), '{}');
    expect((await m.save(b.id, b.token, { path: at('plain') })).json.code).toBe('exists');
    expect(readFileSync(at('plain'), 'utf8')).toBe('{}');
    expect((await m.save(b.id, b.token, { path: at('a'), overwrite: true })).json.code).toBe('other-project');
    expect((await m.save(b.id, b.token, { path: at('a') })).json.code).toBe('other-project');
    expect(kOf(at('a'))).toBe(1);
    expect((await m.save(b.id, b.token, { path: at('plain'), overwrite: true })).status).toBe(200);
    expect((await m.save(b.id, b.token, { path: 'relative.hpcb' })).json.code).toBe('bad-path');
    expect((await m.save(b.id, b.token, { path: join(dir, 'x.txt') })).json.code).toBe('bad-path');
  });

  it('undoes an agent reply after a restart, from what the project keeps', async () => {
    const a = await machine();
    const p = await a.create(newProject('x').doc);
    const reply = (await a.post(`/api/agent/${p.id}?token=${p.tokens.edit}`, { prompt: 'add a capacitor' })).text;
    const ev = reply.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.replace(/^data: /, '')) as { type: string; chat: string; turn: string });
    const undo = { chat: ev.find((e) => e.type === 'chat')!.chat, turn: ev.find((e) => e.type === 'edits')!.turn };
    await a.s.close();
    const b = await machine(a.dataDir);
    expect(symbols((await b.s.store.get(p.id)).doc)).toEqual(['C1']);
    expect((await b.post(`/api/agent/${p.id}/undo?token=${p.tokens.edit}`, undo)).status).toBe(200);
    expect(symbols((await b.s.store.get(p.id)).doc)).toEqual([]);
    expect((await b.post(`/api/agent/${p.id}/undo?token=${p.tokens.edit}`, undo)).status).toBe(409);
  });

  it('opens a KiCad board with its schematics, lists only what it opens, and only for this machine', async () => {
    const m = await machine();
    const dir = tmp('hdisk-');
    for (const n of ['amp.kicad_pcb', 'amp.kicad_sch', 'power.kicad_sch', 'notes.txt', '.secret.hpcb', 'p.hpcb']) writeFileSync(join(dir, n), n);
    mkdirSync(join(dir, 'p.hassassin'));
    mkdirSync(join(dir, 'sub'));
    const l = (await m.post('/api/files/list', { dir })).json as { folders: string[]; files: { name: string }[] };
    expect(l.folders).toEqual(['sub']);
    expect(l.files.map((f) => f.name)).toEqual(['amp.kicad_pcb', 'amp.kicad_sch', 'p.hpcb', 'power.kicad_sch']);
    const k = (await m.post('/api/files/open', { path: join(dir, 'amp.kicad_pcb') })).json as { files: { name: string }[] };
    expect(k.files.map((f) => f.name).sort()).toEqual(['amp.kicad_pcb', 'amp.kicad_sch', 'power.kicad_sch']);
    expect((await m.post('/api/files/open', { path: join(dir, 'notes.txt') })).status).toBe(409);
    const from = (path: string, headers: Record<string, string>) =>
      new Promise<number>((res, rej) => {
        const r = request({ host: '127.0.0.1', port: m.s.port, path, method: 'POST', headers }, (x) => (x.resume(), res(x.statusCode!)));
        r.on('error', rej);
        r.end('{}');
      });
    const p = await m.create(newProject('x').doc);
    for (const path of ['/api/files/list', '/api/files/open', `/api/projects/${p.id}/save?token=${p.tokens.edit}`]) {
      expect(await from(path, { host: 'localhost', origin: 'https://example.com' })).toBe(403);
      expect(await from(path, { host: 'pcb.example.com' })).toBe(403);
    }
    // Others never learn the path of the file.
    const { tokens } = (await m.post(`/api/projects/${p.id}/invite?token=${p.tokens.edit}`)).json as { tokens: Record<Role, string> };
    await m.save(p.id, tokens.edit, { path: join(dir, 'shared.hpcb') });
    expect((await (await fetch(`http://127.0.0.1:${m.s.port}/api/projects/${p.id}?token=${tokens.view}`)).text())).not.toContain('shared.hpcb');
  });

  it('keeps no distributor prices or stock in a chat', () => {
    const e = keepable({ type: 'tool_result', name: 'propose_parts', ok: true, detail: JSON.stringify({ ref: 'R1', candidates: [{ mpn: 'X', unitPrice: 0.12, currency: 'USD', stock: 500 }] }), summary: 'X at 0.12' });
    expect(JSON.stringify(e)).not.toMatch(/0\.12|500|USD/);
    expect(JSON.stringify(e)).toContain('X');
    expect(JSON.stringify(keepable({ type: 'tool_result', name: 'mouser.search', detail: '{"price":3.5}', summary: '3.5' }))).not.toContain('3.5');
  });
});
