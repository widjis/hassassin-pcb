/** Private local projects (docs/07, D1): the agent works on a project nobody shared, and only this machine opens it. */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket as WsClient } from 'ws';
import { History, toFile, type Doc } from '@hassassin/core';
import { newProject, runTool, type AgentParams, type ModelCall } from '@hassassin/tools';
import { ensureComments, SyncClient, type User } from '@hassassin/sync';
import { startServer } from '../src/server.ts';

const seen: AgentParams[] = [];
/** Adds one capacitor per message, and keeps what the model was given. */
const model: ModelCall = async (params) => {
  seen.push(structuredClone(params));
  const last = params.messages.at(-1)!;
  const afterTool = Array.isArray(last.content) && last.content.some((c) => (c as { type: string }).type === 'tool_result');
  const content = afterTool ? [{ type: 'text', text: 'Added.', citations: null }] : [{ type: 'tool_use', id: `tu_${seen.length}`, name: 'add_part', input: { kind: 'capacitor', x: 10, y: 10, value: '1u' } }];
  return { id: `m${seen.length}`, type: 'message', role: 'assistant', model: 'claude-opus-5-5', content, stop_reason: afterTool ? 'end_turn' : 'tool_use', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0 } } as never;
};

let srv: Awaited<ReturnType<typeof startServer>>;
let base = '';
const dataDir = mkdtempSync(join(tmpdir(), 'hlocal-'));
beforeAll(async () => {
  srv = await startServer({ port: 0, dataDir, kicad: false, agentModel: model });
  base = `http://127.0.0.1:${srv.port}`;
});
afterAll(() => srv.close());

const post = (path: string, body: unknown = {}) => fetch(`${base}${path}`, { method: 'POST', body: JSON.stringify(body) });
const openLocal = async (doc: Doc, name = 'L') => {
  const r = await post('/api/projects', { name, local: true, doc: toFile(doc) });
  expect(r.status).toBe(201);
  return (await r.json()) as { id: string; local: boolean; tokens: Record<string, string> };
};
const symbols = (d: Doc) => [...d.nodes.values()].filter((n) => n.type === 'symbol').map((n) => n.name).sort();
const canon = (d: Doc) => JSON.stringify({ ...toFile(d), savedAt: undefined });
const until = async (ok: () => boolean) => {
  const end = Date.now() + 10_000;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
  expect(ok()).toBe(true);
};
/** fetch() does not let a test choose Host. */
const status = (path: string, headers: Record<string, string>, method = 'GET', body = '') =>
  new Promise<number>((res, rej) => {
    const r = request({ host: '127.0.0.1', port: srv.port, path, method, headers }, (m) => (m.resume(), res(m.statusCode!)));
    r.on('error', rej);
    r.end(body);
  });

/** A tab: its document and history, connected the way the app opens a project. */
function tab(doc: Doc) {
  const state = { doc, history: new History(doc), replaced: 0 };
  const user: User = { id: 'u', name: 'Ana', color: '#123456' };
  const client = new SyncClient({
    url: `ws://127.0.0.1:${srv.port}/ws`,
    project: '',
    user,
    adopt: true,
    target: { doc: () => state.doc, history: () => state.history, replace: (d) => ((state.doc = d), (state.history = new History(d)), state.replaced++), changed: () => {} },
  });
  return { state, client };
}

describe('private local projects', () => {
  it('the agent edits a new project without a Share step; the project before it is untouched', async () => {
    const old = newProject('old');
    await runTool(old, 'add_part', { kind: 'resistor', x: 0, y: 0, value: '1k' });
    const a = await openLocal(old.doc, 'old');
    const b = await openLocal(newProject('new').doc, 'new');
    const before = canon((await srv.store.get(a.id)).doc);
    seen.length = 0;
    const res = await post(`/api/agent/${b.id}?token=${b.tokens.edit}`, { prompt: 'add a 1u capacitor' });
    expect(await res.text()).toContain('"type":"edits"');
    // It was told about the new, empty project, not the old one.
    expect(JSON.stringify(seen[0]!.messages)).not.toContain('R1');
    expect(symbols((await srv.store.get(b.id)).doc)).toEqual(['C1']);
    expect(canon((await srv.store.get(a.id)).doc)).toBe(before);
  });

  it('has no links, and other machines, sites and host names cannot reach it even with its key', async () => {
    const p = await openLocal(newProject('t').doc);
    expect(Object.keys(p.tokens)).toEqual(['edit']);
    const path = `/api/projects/${p.id}?token=${p.tokens.edit}`;
    const own = `localhost:${srv.port}`;
    expect(await status(path, { host: own })).toBe(200);
    expect(await status(path, { host: own, origin: 'http://localhost:5178' })).toBe(200);
    expect(await status(path, { host: 'pcb.example.com' })).toBe(403);
    expect(await status(path, { host: own, origin: 'https://example.com' })).toBe(403);
    expect(await status(path, { host: own, origin: 'http://localhost.example.com' })).toBe(403);
    expect(await status(`/api/agent/${p.id}/chats?token=${p.tokens.edit}`, { host: '192.168.1.5:5179' }, 'POST', '{}')).toBe(403);
    expect(await status('/api/projects', { host: 'pcb.example.com' }, 'POST', JSON.stringify({ local: true, doc: toFile(newProject('t').doc) }))).toBe(403);
    // The key alone does not make it public, and it is needed on this machine too.
    expect((await fetch(`${base}/api/projects/${p.id}`)).status).toBe(403);
    expect((await post(`/api/projects/${p.id}/public?token=${p.tokens.edit}`, { role: 'view' })).status).toBe(409);
    const answer = (origin: string) =>
      new Promise<string>((res, rej) => {
        const ws = new WsClient(`ws://127.0.0.1:${srv.port}/ws`, { origin });
        ws.on('error', rej);
        ws.on('open', () => ws.send(JSON.stringify({ t: 'hello', project: p.id, token: p.tokens.edit, user: { id: 'x', name: 'x', color: '#fff' } })));
        ws.on('message', (m) => (res((JSON.parse(String(m)) as { t: string }).t), ws.close()));
      });
    expect(await answer('https://example.com')).toBe('error');
    expect(await answer('http://127.0.0.1:5178')).toBe('welcome');
  });

  it('inviting others keeps the project and gives it links', async () => {
    const p = await openLocal(newProject('t').doc);
    const r = await post(`/api/projects/${p.id}/invite?token=${p.tokens.edit}`);
    const { id, tokens } = (await r.json()) as { id: string; tokens: Record<string, string> };
    expect(id).toBe(p.id);
    expect(tokens.edit).toBe(p.tokens.edit);
    expect(await status(`/api/projects/${id}?token=${tokens.view}`, { host: 'pcb.example.com' })).toBe(200);
    expect((await post(`/api/projects/${id}/invite?token=${tokens.view}`)).status).toBe(403);
    expect(JSON.parse(readFileSync(join(dataDir, 'projects', id, 'meta.json'), 'utf8')).local).toBeUndefined();
  });

  it('a copy of a private project is private too', async () => {
    const p = await openLocal(newProject('t').doc);
    const f = (await (await post(`/api/projects/${p.id}/fork?token=${p.tokens.edit}`, { name: 'copy' })).json()) as { id: string; local: boolean; tokens: Record<string, string> };
    expect(f.local).toBe(true);
    expect(Object.keys(f.tokens)).toEqual(['edit']);
    expect(await status(`/api/projects/${f.id}?token=${f.tokens.edit}`, { host: 'pcb.example.com' })).toBe(403);
  });

  it('keeps the open document and its undo history, and sends what was edited while connecting', async () => {
    const doc = newProject('t').doc;
    ensureComments(doc);
    const { state, client } = tab(doc);
    const set = (v: number) => state.history.apply(`Set ${v}`, [{ op: 'setMeta', key: 'k', value: v }]);
    client.startRecording();
    const p = await openLocal(state.doc);
    set(1); // after the upload, before the connection
    client.bind(p.id, p.tokens.edit!);
    const connected = client.connect();
    await until(() => (client as unknown as { ws: WebSocket | null }).ws?.readyState === 1);
    set(2); // the socket is open, the welcome not here yet
    await connected;
    set(3);
    await client.flush();
    const lp = await srv.store.get(p.id);
    expect(state.replaced).toBe(0);
    expect(state.doc).toBe(doc);
    expect(lp.seq).toBe(3); // each edit once
    expect(canon(lp.doc)).toBe(canon(state.doc));
    state.history.undo();
    state.history.undo();
    state.history.undo();
    await client.flush();
    expect(lp.doc.meta.k).toBeUndefined();
    expect(canon(lp.doc)).toBe(canon(state.doc));

    // Another document takes its place in the tab: nothing of the old project reaches it any more.
    client.close();
    state.doc = newProject('next').doc;
    state.history = new History(state.doc);
    const res = await post(`/api/agent/${p.id}?token=${p.tokens.edit}`, { prompt: 'add a capacitor' });
    await res.text();
    expect(symbols(lp.doc)).toEqual(['C1']);
    expect(symbols(state.doc)).toEqual([]);
  });

  it('removes only old local projects that were never changed', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hprune-'));
    const age = (id: string) => {
      const f = join(dir, 'projects', id, 'meta.json');
      writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), createdAt: '2020-01-01T00:00:00.000Z' }));
    };
    const s = await startServer({ port: 0, dataDir: dir, kicad: false, agentModel: null });
    const make = async (local: boolean) => (await s.store.create('x', newProject('x').doc, undefined, local)).meta.id;
    const [untouched, edited, shared, recent] = [await make(true), await make(true), await make(false), await make(true)];
    await s.store.commit(await s.store.get(edited), { id: 'a', name: 'a', color: '#fff' }, 'Set', [{ op: 'setMeta', key: 'k', value: 1 }]);
    await s.close();
    for (const id of [untouched, edited, shared]) age(id);
    await (await startServer({ port: 0, dataDir: dir, kicad: false, agentModel: null })).close();
    expect(readdirSync(join(dir, 'projects')).sort()).toEqual([edited, shared, recent].sort());
  });
});
