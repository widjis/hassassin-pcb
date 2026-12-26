/**
 * Agent conversations on disk (docs/07, D2): one JSONL file per chat in the project's data, written when a
 * reply ends. Line 1 is the chat itself, the rest its events as the Agent tab gets them.
 */
import { appendFile, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export interface ChatHead {
  chat: string;
  by: string;
  backend: string;
  /** Name the agent's edits carry in the log. */
  agentUser: string;
  at: string;
}
export type ChatEvent = Record<string, unknown>;
export interface StoredChat extends ChatHead {
  events: ChatEvent[];
  lastUsed: number;
}

const ID = /^chat-[a-z0-9]{1,20}$/;
const fileOf = (dir: string, chat: string) => join(dir, 'chats', `${chat}.jsonl`);

/** Distributors' prices and stock are never stored (Mouser's terms, A4): removed at any depth. */
const LIVE = new Set(['unitPrice', 'currency', 'stock', 'priceBreaks', 'offers', 'price', 'moq', 'availability']);
const strip = (v: unknown): unknown => (Array.isArray(v) ? v.map(strip) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !LIVE.has(k)).map(([k, x]) => [k, strip(x)])) : v);

/** An event as it may be kept. */
export function keepable(e: ChatEvent): ChatEvent {
  if (e.type !== 'tool_result' || typeof e.name !== 'string') return e;
  if (e.name.startsWith('mouser.')) return { ...e, summary: 'Result not kept (live distributor data)', detail: undefined };
  if (e.name !== 'propose_parts' && e.name !== 'propose_recommended') return e;
  try {
    return { ...e, detail: JSON.stringify(strip(JSON.parse(String(e.detail ?? '')))), summary: '' };
  } catch {
    return { ...e, detail: undefined, summary: '' };
  }
}

/** Streamed text arrives in small pieces: one event per run of them. */
export function joinText(events: ChatEvent[]): ChatEvent[] {
  const out: ChatEvent[] = [];
  for (const e of events) {
    const last = out.at(-1);
    if (e.type === 'text' && last?.type === 'text') last.text = String(last.text ?? '') + String(e.text ?? '');
    else out.push({ ...e });
  }
  return out;
}

export async function appendChat(dir: string, head: ChatHead, events: ChatEvent[], scrub: (line: string) => string = (l) => l): Promise<void> {
  if (!ID.test(head.chat) || !events.length) return;
  await mkdir(join(dir, 'chats'), { recursive: true });
  const f = fileOf(dir, head.chat);
  const lines = joinText(events.map(keepable)).map((e) => scrub(JSON.stringify(e)));
  if (!existsSync(f)) lines.unshift(JSON.stringify(head));
  await appendFile(f, lines.join('\n') + '\n');
}

export async function readChat(dir: string, chat: string): Promise<StoredChat | null> {
  if (!ID.test(chat)) return null;
  const f = fileOf(dir, chat);
  try {
    const objects: ChatEvent[] = [];
    for (const l of (await readFile(f, 'utf8')).split('\n')) {
      if (!l) continue;
      try {
        objects.push(JSON.parse(l) as ChatEvent);
      } catch {
        /* a line cut off by a crash */
      }
    }
    const [head, ...events] = objects;
    if (!head || head.chat !== chat) return null;
    return { chat, by: String(head.by ?? 'Someone'), backend: String(head.backend ?? 'api'), agentUser: String(head.agentUser ?? ''), at: String(head.at ?? ''), events, lastUsed: (await stat(f)).mtimeMs };
  } catch {
    return null;
  }
}

/** The latest `last` conversations of a project, oldest first. */
export async function readChats(dir: string, last: number): Promise<StoredChat[]> {
  const names = (await readdir(join(dir, 'chats')).catch(() => [] as string[])).filter((n) => n.endsWith('.jsonl')).map((n) => n.slice(0, -6)).filter((n) => ID.test(n));
  const times = await Promise.all(names.map(async (n) => ({ n, at: (await stat(fileOf(dir, n))).mtimeMs })));
  const recent = times.sort((a, b) => a.at - b.at).slice(-last);
  return (await Promise.all(recent.map((x) => readChat(dir, x.n)))).filter((c): c is StoredChat => !!c);
}
