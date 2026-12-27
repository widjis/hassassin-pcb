/**
 * Collaboration protocol (JSON over WebSocket).
 *
 * The server orders every change: clients apply their own edits immediately, send them,
 * and replay them on top of whatever the server broadcast in between.
 */
import { applyOps, COMMENTS_CONTAINER, commentsContainer, newUid, type Doc, type DocFile, type Op } from '@hassassin/core';

export type Role = 'edit' | 'comment' | 'view';

export interface User {
  id: string;
  name: string;
  color: string;
  /** "agent" for AI/MCP clients, so the UI can label them. */
  kind?: 'person' | 'agent';
}

export interface Cursor {
  space: 'layout' | 'schematic';
  sheet?: string;
  x: number;
  y: number;
}

export interface Presence {
  clientId: string;
  user: User;
  cursor: Cursor | null;
  selection: string[];
}

export interface VersionInfo {
  id: string;
  name: string;
  seq: number;
  at: string;
  author: string;
  auto: boolean;
}

export interface ProjectInfo {
  id: string;
  name: string;
  createdAt: string;
  forkedFrom?: string;
  publicRole: Role | 'none';
  /** A private project of this machine (D1): only this machine can open it, until others are invited. */
  local?: boolean;
  /**
   * Its file on this machine (D2), told only to editors on this machine: the path, or null while it was never
   * saved to one, and the change that file has.
   */
  disk?: { file: string | null; savedSeq: number };
}

// client → server
export type ClientMsg =
  | { t: 'hello'; project: string; token?: string; user: User }
  | { t: 'tx'; id: string; baseSeq: number; label: string; ops: Op[] }
  | { t: 'presence'; cursor: Cursor | null; selection: string[] }
  | { t: 'ping' };

// server → client
export type ServerMsg =
  | { t: 'welcome'; clientId: string; role: Role; seq: number; doc: DocFile; project: ProjectInfo; peers: Presence[] }
  | { t: 'tx'; seq: number; clientId: string; user: User; label: string; ops: Op[] }
  | { t: 'ack'; id: string; seq: number }
  | { t: 'reject'; id: string; reason: string }
  | { t: 'presence'; peer: Presence }
  | { t: 'leave'; clientId: string }
  | { t: 'reset'; seq: number; doc: DocFile; reason: string }
  | { t: 'error'; message: string }
  | { t: 'pong' }
  /** An AI agent conversation on this project, mirrored to everyone who has it open. */
  | { t: 'agent'; chat: string; by: string; backend: string; event: Record<string, unknown> };

export { COMMENTS_CONTAINER, commentsContainer };

/** Add the comments container when a document has none. */
export function ensureComments(doc: Doc): void {
  if (commentsContainer(doc)) return;
  const root = doc.nodes.get(doc.rootId)!;
  applyOps(doc, [
    { op: 'add', parent: doc.rootId, index: root.children.length, tree: { nodes: [{ uid: newUid('comments'), type: 'container', name: COMMENTS_CONTAINER, props: {}, rules: [], parent: doc.rootId, children: [] }] } },
  ]);
}

const isCommentish = (doc: Doc, uid: string) => {
  const n = doc.nodes.get(uid);
  return !!n && (n.type === 'comment' || (n.type === 'container' && n.name === COMMENTS_CONTAINER));
};

/** What a commenter may change on any thread: whether it is settled, and what it holds on to. */
const THREAD_PROPS = new Set(['resolved', 'blocking', 'answered', 'space', 'sheet', 'x', 'y']);

/**
 * Whether `role` may apply `ops` to `doc` (checked by the server and, for feedback, the client). What a commenter
 * writes carries `role: 'comment'`, so that everyone, an agent above all, can tell it from an editor's words.
 */
export function opsAllowed(role: Role, doc: Doc, ops: Op[]): string | null {
  if (role === 'edit') return null;
  if (role === 'view') return 'You can only view this project.';
  // Added earlier in the same change: these are the commenter's own.
  const added = new Set<string>();
  const theirs = (uid: string): boolean => {
    const n = doc.nodes.get(uid);
    return n?.type === 'comment' && n.props.role === 'comment' && n.children.every(theirs);
  };
  for (const op of ops) {
    if (op.op === 'add') {
      if ((!isCommentish(doc, op.parent) && !added.has(op.parent)) || op.tree.nodes.some((n) => n.type !== 'comment')) return 'Commenters can only add comments.';
      if (op.tree.nodes.some((n) => n.props.role !== 'comment')) return 'A comment of a commenter has to say so.';
      for (const n of op.tree.nodes) added.add(n.uid);
    } else if (op.op === 'setProp' || op.op === 'setData' || op.op === 'remove') {
      if (!added.has(op.uid) && doc.nodes.get(op.uid)?.type !== 'comment') return 'Commenters can only change comments.';
      if (op.op === 'setProp' && op.key === 'role') return 'Who wrote a comment cannot be changed.';
      if (op.op === 'setProp' ? THREAD_PROPS.has(op.key) : op.op === 'setData' && op.key === 'anchors') continue;
      if (!added.has(op.uid) && !theirs(op.uid)) return 'You can only change your own comments.';
    } else return 'Commenters can only change comments.';
  }
  return null;
}
