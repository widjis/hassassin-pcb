/** Writing a comment at an object: the right-click menu and the small box (docs/10, E1). */
import { canComment, dist, sheetOf, topGroup, type CommentPlace, type DocNode, type Vec2 } from '@hassassin/core';
import type { App, Space } from '../app.ts';
import { h } from './dom.ts';

/** What the comment will be about, before it is written. */
export interface CommentTarget {
  at: CommentPlace & { w?: number; h?: number };
  uids: string[];
  /** Where on the screen the box opens. */
  screen: { x: number; y: number };
}

let open: { el: HTMLElement; close: () => void } | null = null;
export const closePopup = (): void => open?.close();

/** Put a small panel at a screen point, inside the window; a click elsewhere or Esc closes it. */
function popup(el: HTMLElement, x: number, y: number, keep: () => boolean = () => false): () => void {
  closePopup();
  document.body.append(el);
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(6, Math.min(x, innerWidth - r.width - 6))}px`;
  el.style.top = `${Math.max(6, Math.min(y, innerHeight - r.height - 6))}px`;
  const away = (e: Event) => !el.contains(e.target as Node) && !keep() && close();
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    e.preventDefault();
    close();
  };
  const close = () => {
    el.remove();
    window.removeEventListener('pointerdown', away, true);
    window.removeEventListener('keydown', key, true);
    if (open?.el === el) open = null;
  };
  window.addEventListener('pointerdown', away, true);
  window.addEventListener('keydown', key, true);
  open = { el, close };
  return close;
}

export interface MenuItem {
  label: string;
  run: () => void;
}
export function openMenu(items: MenuItem[], x: number, y: number): void {
  const box = h('div', { class: 'menu context-menu', role: 'menu' });
  const close = popup(box, x, y);
  for (const i of items) box.append(h('button', { type: 'button', role: 'menuitem', onclick: () => (close(), i.run()) }, i.label));
  popup(box, x, y);
  box.querySelector('button')?.focus();
}

/** The box itself. `write` gets the text when it is sent. */
export function openCommentBox(app: App, t: CommentTarget, write: (text: string, blocking: boolean) => void): void {
  const view = app.commentView();
  const names = view ? t.uids.map((u) => app.node(u)).filter(canComment).map((n) => view.describe(n)) : [];
  const about = names.length ? `${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}` : t.at.w ? 'this area' : 'this place';
  const text = h('textarea', { rows: '3', placeholder: 'What should be different, or what do you want to know?', 'aria-label': 'Comment' }) as HTMLTextAreaElement;
  const blocking = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const send = () => {
    const v = text.value.trim();
    if (!v) return text.focus();
    close();
    write(v, blocking.checked);
  };
  // What was typed is not thrown away by a click beside the box.
  const box = h('div', { class: 'comment-box', role: 'dialog', 'aria-label': `Comment on ${about}` },
    h('div', { class: 'about' }, 'Comment on ', h('strong', {}, about)), text,
    h('label', { title: 'The Review stage stays open until this comment is resolved' }, blocking, ' Blocks the review'),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => close() }, 'Cancel'), h('button', { type: 'button', class: 'primary', onclick: send }, 'Comment')));
  const close = popup(box, t.screen.x + 12, t.screen.y + 12, () => !!text.value.trim());
  text.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.preventDefault(), send());
    e.stopPropagation();
    if (e.key === 'Escape') close();
  });
  text.focus();
}

/** Menu entries for what lies under the pointer and what is selected. */
export function commentTargets(app: App, space: Space, hits: (DocNode | undefined)[], p: Vec2, sheet: string | undefined, screen: { x: number; y: number }): { label: string; target: CommentTarget }[] {
  const view = app.commentView();
  if (!view || !app.doc) return [];
  const at: CommentPlace = { space: space === 'schematic' ? 'schematic' : 'layout', ...(sheet ? { sheet } : {}), x: p.x, y: p.y };
  const out: { label: string; target: CommentTarget }[] = [];
  const add = (label: string, uids: string[]) => !out.some((o) => o.label === label) && out.push({ label, target: { at, uids, screen } });
  const first = hits.find(canComment);
  const chosen = [...app.selection].filter((u) => canComment(app.node(u)) && inSpace(app, app.node(u)!, at));
  const group = first && topGroup(app.doc, first.uid);
  if (first && chosen.includes(first.uid) && chosen.length > 1) add(group && chosen.every((u) => topGroup(app.doc!, u)?.uid === group.uid) ? `Comment on ${view.describe(group)}…` : `Comment on the ${chosen.length} selected items…`, group ? [group.uid] : chosen);
  for (const n of hits) if (canComment(n)) add(`Comment on ${view.describe(n)}…`, [n.uid]);
  for (const n of hits) {
    const net = n && view.netOf(n);
    const node = net && [...app.doc.nodes.values()].find((x) => x.type === 'net' && x.name === net);
    if (node) add(`Comment on net ${net}…`, [node.uid]);
  }
  add('Comment on this place…', []);
  return out;
}
const inSpace = (app: App, n: DocNode, at: CommentPlace) => (at.space === 'schematic' ? sheetOf(app.doc!, n)?.uid === at.sheet : !sheetOf(app.doc!, n));

/** Objects a comment written about an area holds on to: none, it is about the area. */
export const areaTarget = (space: CommentPlace['space'], a: Vec2, b: Vec2, sheet: string | undefined, screen: { x: number; y: number }): CommentTarget => ({
  at: { space, ...(sheet ? { sheet } : {}), x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), ...(dist(a, b) > 0 ? { w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) } : {}) },
  uids: [], screen,
});
