/**
 * Collaboration UI: the top-bar presence strip with the Invite button, the invite dialog,
 * the Comments tab and the History tab.
 */
import { isFinding } from '@hassassin/core';
import { USER_COLORS } from '../theme/palette.ts';
import type { DocNode } from '@hassassin/core';
import { isRequest, isWaiting } from '@hassassin/tools';
import type { App } from '../app.ts';
import { openLink, shareLink, type Collab } from '../collab.ts';
import { clear, h } from './dom.ts';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();

const ago = (iso: string) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

export function mountCollabBar(app: App, collab: Collab, root: HTMLElement, onShare: () => void): void {
  const render = () => {
    clear(root);
    const c = app.collab;
    if (!c) {
      root.append(h('button', { class: 'share-btn', title: 'Put this project on the server and invite others', onclick: onShare, ...(app.doc ? {} : { disabled: true }) }, 'Invite others'));
      return;
    }
    if (collab.session?.local) {
      // A private project of this machine (D1): nobody else to show, except the agent at work.
      root.append(h('span', { class: `live-dot ${c.status}`, title: c.status === 'online' ? 'Private: only on this machine' : c.status }));
      const agents = [...c.peers.values()].filter((p) => p.user.kind === 'agent');
      if (agents.length) root.append(h('div', { class: 'avatars' }, ...agents.map((p) => h('span', { class: 'avatar agent', style: `background:${p.user.color}`, title: `${p.user.name} (agent)` }, '⚙'))));
      root.append(h('button', { class: 'share-btn', title: 'This project is private to this machine. Invite others to work on it together', onclick: onShare }, 'Invite others'));
      return;
    }
    const dot = h('span', { class: `live-dot ${c.status}`, title: c.status === 'online' ? `Live · ${c.role}` : c.status });
    const avatars = h('div', { class: 'avatars' });
    const me = h('span', { class: 'avatar me', style: `background:${collab.user.color}`, title: `${collab.user.name} (you, ${c.role})` }, initials(collab.user.name));
    avatars.append(me);
    for (const p of c.peers.values()) {
      avatars.append(h('span', { class: `avatar${p.user.kind === 'agent' ? ' agent' : ''}`, style: `background:${p.user.color}`, title: `${p.user.name}${p.user.kind === 'agent' ? ' (agent)' : ''}` }, p.user.kind === 'agent' ? '⚙' : initials(p.user.name)));
    }
    root.append(dot, avatars);
    if (c.role !== 'edit') root.append(h('span', { class: 'role-tag' }, c.role === 'view' ? 'view only' : 'can comment'));
    root.append(h('button', { class: 'share-btn', onclick: onShare }, 'Invite others'));
  };
  for (const ev of ['collab', 'presence', 'doc'] as const) app.on(ev, render);
  render();
}

export function openShareDialog(app: App, collab: Collab): void {
  const overlay = h('div', { class: 'modal-bg' });
  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  const box = h('div', { class: 'modal' });
  overlay.append(box);
  document.body.append(overlay);

  const render = async () => {
    clear(box);
    box.append(h('div', { class: 'modal-head' }, h('strong', {}, 'Invite others'), h('button', { onclick: close }, '×')));
    if (!app.collab || !collab.session || collab.session.local) {
      box.append(
        h('p', { class: 'dim' }, collab.session?.local ? 'This project is private: only this machine can open it. Inviting others gives it links; everyone with a link who can reach this server works on the same live project, and sees its agent chats.' : 'This puts a copy of the project on the server. Everyone with a link works on the same live project; every change is kept in its history.'),
        h(
          'button',
          {
            class: 'btn primary',
            onclick: async () => {
              try {
                await collab.invite();
                render();
              } catch (e) {
                box.append(h('div', { class: 'err-text' }, `Could not make the links: ${(e as Error).message}. Is the server running (pnpm run server)?`));
              }
            },
          },
          'Create invite links',
        ),
      );
      return;
    }
    const s = collab.session;
    const tokens = s.tokens;
    const row = (label: string, desc: string, token: string | undefined) => {
      if (!token) return null;
      const url = shareLink(s.id, token);
      const input = h('input', { value: url, readonly: true });
      return h(
        'div',
        { class: 'share-row' },
        h('div', {}, h('strong', {}, label), h('div', { class: 'dim', style: 'font-size:11.5px' }, desc)),
        h('div', { class: 'share-link' }, input, h('button', { onclick: () => (navigator.clipboard?.writeText(url), input.select()) }, 'Copy')),
      );
    };
    if (tokens) {
      for (const r of [row('Can edit', 'Full access: schematic, layout, rules, versions', tokens.edit), row('Can comment', 'View everything and add comments', tokens.comment), row('Can view', 'Read-only', tokens.view)]) if (r) box.append(r);
    } else {
      const r = row('Your link', `You joined with “${app.collab.role}” access`, s.token);
      if (r) box.append(r);
    }
    if (app.collab.role === 'edit') {
      const info = await collab.info().catch(() => null);
      const sel = h('select', {});
      for (const [v, l] of [['none', 'Only people with a link'], ['view', 'Anyone with the project id can view'], ['comment', 'Anyone with the project id can comment']]) {
        const o = h('option', { value: v! }, l!);
        if (info?.project.publicRole === v) o.selected = true;
        sel.append(o);
      }
      sel.addEventListener('change', () => collab.setPublic(sel.value as 'none').then(() => app.say('Access updated.')));
      box.append(h('div', { class: 'share-row' }, h('strong', {}, 'General access'), sel));
    }
    box.append(h('div', { class: 'dim', style: 'font-size:11.5px' }, 'AI agents can join too: give the edit link to the Hassassin MCP server as the “project”.'));
  };
  render();
}

/** The objects a thread is about: a click selects one. */
const threadObjects = (app: App, t: DocNode): HTMLElement | null => {
  const s = app.commentState(t);
  if (s.attached === 'point') return null;
  const box = h('div', { class: 'thread-objects' },
    ...s.objects.map((o) => h('button', { type: 'button', title: 'Select it', onclick: (e: MouseEvent) => (e.stopPropagation(), app.select([o.uid])) }, o.name)),
    ...s.gone.map((g) => h('span', { class: 'gone', title: 'No longer there' }, g)));
  if (s.gone.length && !s.objects.length) {
    box.append(h('span', { class: 'dim' }, s.attached === 'net' ? 'now on its net' : 'no longer attached'));
    if (app.collab?.role !== 'view') box.append(h('button', { type: 'button', title: 'Select an object first', onclick: () => app.attachComment(t) }, 'Attach to selection'));
  }
  return box;
};

export function mountComments(app: App, collab: Collab, root: HTMLElement, focus: (c: DocNode) => void): void {
  const drafts = new Map<string, string>();
  const filter = { show: 'open', author: '', object: '' };
  const find = h('input', { type: 'search', placeholder: 'Object, e.g. U1', 'aria-label': 'Comments on this object' }) as HTMLInputElement;
  find.addEventListener('input', () => ((filter.object = find.value.trim().toLowerCase()), render()));
  const render = () => {
    const typing = document.activeElement === find;
    clear(root);
    if (!app.collab) {
      root.append(h('div', { class: 'empty' }, 'Comments are kept by the local server. Open or create a project with the server running (pnpm run server), then right-click an object, or press C and click on the board or schematic.'));
      return;
    }
    const threads = app.comments();
    const open = threads.filter((t) => !t.props.resolved);
    const names = (t: DocNode) => {
      const s = app.commentState(t);
      return [...s.objects.map((o) => o.name), ...s.gone];
    };
    const pick = (label: string, value: string, options: [string, string][], set: (v: string) => void) => {
      const s = h('select', { 'aria-label': label }, ...options.map(([v, l]) => h('option', { value: v }, l))) as HTMLSelectElement;
      s.value = value;
      s.addEventListener('change', () => (set(s.value), render()));
      return s;
    };
    const authors = [...new Set(threads.map((t) => String(t.props.author ?? '?')))];
    if (filter.author && !authors.includes(filter.author)) filter.author = '';
    root.append(
      h(
        'div',
        { class: 'section-title' },
        h('span', {}, `${open.length} open · ${threads.length - open.length} resolved`),
        app.collab.role === 'view' ? null : h('button', { class: app.commentMode ? 'on' : '', onclick: () => ((app.commentMode = !app.commentMode), app.emit('comments'), app.say(app.commentMode ? 'Click an object or a place to comment on, or drag an area.' : '')) }, app.commentMode ? 'Click canvas…' : '+ Comment (C)'),
      ),
      h('div', { class: 'comment-filter' },
        pick('Which comments', filter.show, [['open', 'Open'], ['blocking', 'Blocking'], ['answered', 'Answered'], ['resolved', 'Resolved'], ['all', 'All']], (v) => (filter.show = v)),
        authors.length > 1 ? pick('Written by', filter.author, [['', 'Everyone'], ...authors.map((a): [string, string] => [a, a])], (v) => (filter.author = v)) : null,
        find),
    );
    if (typing) find.focus();
    const todo = open.filter((t) => isWaiting(t) && isRequest(app.doc!, t));
    if (app.collab.role === 'edit' && todo.length > 1) root.append(h('button', { type: 'button', class: 'comment-on', title: 'The agent takes them one by one and answers in each', onclick: () => app.agentComments?.(todo.slice(0, 20).map((t) => t.uid)) }, `✦ Work on ${todo.length} open comments`));
    const list = threads.filter((t) => {
      const settled = !!t.props.resolved;
      if (filter.show === 'open' ? settled : filter.show === 'blocking' ? settled || !t.props.blocking : filter.show === 'answered' ? settled || !t.props.answered : filter.show === 'resolved' ? !settled : false) return false;
      return (!filter.author || String(t.props.author ?? '?') === filter.author) && (!filter.object || names(t).some((n) => n.toLowerCase().includes(filter.object)));
    });
    list.forEach((t) => {
      const n = threads.indexOf(t) + 1;
      const replies = t.children.map((u) => app.node(u)).filter((x): x is DocNode => x?.type === 'comment');
      const box = h('div', { class: `thread${app.focusedComment === t.uid ? ' focused' : ''}${t.props.resolved ? ' resolved' : ''}` });
      box.append(
        h(
          'div',
          { class: 'thread-head', onclick: () => focus(t) },
          h('span', { class: 'pin-num', style: `background:${t.props.color ?? USER_COLORS[0]}` }, String(n)),
          h('strong', {}, String(t.props.author ?? '?')),
          t.props.blocking ? h('span', { class: 'role-tag' }, 'blocking') : null,
          t.props.answered && !t.props.resolved ? h('span', { class: 'role-tag', title: 'The agent answered; you decide whether it is resolved' }, 'answered') : null,
          h('span', { class: 'dim', style: 'margin-left:auto;font-size:11px' }, ago(String(t.props.createdAt ?? ''))),
        ),
        ...[threadObjects(app, t)].filter((x) => !!x),
        h('div', { class: 'thread-text' }, String(t.props.text ?? '')),
      );
      for (const r of replies) box.append(h('div', { class: 'reply' }, h('strong', {}, String(r.props.author ?? '?')), r.props.agent ? h('span', { class: 'role-tag' }, 'agent') : null, ' ', String(r.props.text ?? ''), h('span', { class: 'dim', style: 'font-size:11px' }, ` · ${ago(String(r.props.createdAt ?? ''))}`)));
      const input = h('input', { placeholder: 'Reply…', value: drafts.get(t.uid) ?? '', 'aria-label': 'Reply' }) as HTMLInputElement;
      input.addEventListener('input', () => drafts.set(t.uid, input.value));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && input.value.trim()) {
          const text = input.value.trim();
          drafts.delete(t.uid);
          input.value = '';
          app.reply(t.uid, text, collab.user.name, collab.user.color);
        }
      });
      box.append(
        h(
          'div',
          { class: 'thread-actions' },
          input,
          app.collab?.role === 'edit' && !t.props.resolved
            ? h('button', { type: 'button', ...(isRequest(app.doc!, t) ? {} : { disabled: true }), title: isRequest(app.doc!, t) ? 'The agent works on this comment and answers here' : t.props.agent ? 'Written by the review or an agent: reply first to take it up' : 'Written by someone who may only comment: reply first to take it up', onclick: () => app.agentComments?.([t.uid]) }, '✦ Ask')
            : null,
          h('button', { onclick: () => app.setCommentProp(t.uid, 'resolved', !t.props.resolved) }, t.props.resolved ? 'Reopen' : 'Resolve'),
          isFinding(t) && !t.props.resolved
            ? h('button', { title: 'Not a problem here: say why. It does not come back unless its objects change', onclick: () => {
                const why = prompt('Why is this fine as it is?')?.trim();
                if (!why) return;
                app.reply(t.uid, `Dismissed: ${why}`, collab.user.name, collab.user.color);
                app.setCommentProp(t.uid, 'resolved', true);
              } }, 'Dismiss…')
            : null,
          t.props.author === collab.user.name ? h('button', { onclick: () => app.apply('Delete comment', [{ op: 'remove', uid: t.uid }]) }, 'Delete') : null,
        ),
      );
      root.append(box);
    });
    if (!list.length) root.append(h('div', { class: 'empty' }, threads.length ? 'No comments like this.' : 'No comments yet. Right-click an object to write one.'));
  };
  for (const ev of ['comments', 'collab', 'doc'] as const) app.on(ev, render);
  // Names and what is gone change with the board; the list is made again only then.
  let shown = '';
  app.on('change', () => {
    const now = JSON.stringify(app.comments().map((t) => app.commentState(t)).map((s) => [s.attached, s.objects, s.gone]));
    if (now !== shown) ((shown = now), render());
  });
  render();
}

export function mountHistory(app: App, collab: Collab, root: HTMLElement): void {
  const render = async () => {
    clear(root);
    if (!app.collab || !collab.session) {
      root.append(h('div', { class: 'empty' }, 'Version history is kept by the local server. Open or create a project with the server running (pnpm run server). Undo/redo (Cmd/Ctrl+Z) always works.'));
      return;
    }
    const info = await collab.info().catch((e) => (root.append(h('div', { class: 'err-text' }, (e as Error).message)), null));
    if (!info) return;
    const edit = info.role === 'edit';
    root.append(
      h('div', { class: 'section-title' }, h('span', {}, 'Versions'), edit ? h('button', { onclick: async () => {
        const name = prompt('Name this version:', 'Checkpoint');
        if (!name) return;
        await collab.saveVersion(name);
        app.say(`Saved version “${name}”.`);
        render();
      } }, '+ Save version') : null),
    );
    if (info.project.forkedFrom) root.append(h('div', { class: 'dim', style: 'font-size:11.5px' }, `Forked from project ${info.project.forkedFrom}`));
    for (const v of info.versions) {
      root.append(
        h(
          'div',
          { class: 'version' },
          h('div', {}, h('strong', {}, v.name), v.auto ? h('span', { class: 'dim' }, ' (auto)') : null),
          h('div', { class: 'dim', style: 'font-size:11.5px' }, `${new Date(v.at).toLocaleString()} · ${v.author} · change #${v.seq}`),
          edit
            ? h('button', { onclick: async () => {
                if (!confirm(`Restore “${v.name}”? Everyone's view switches to it; the current state is saved as a version first.`)) return;
                await collab.restore(v.id);
                render();
              } }, 'Restore')
            : null,
        ),
      );
    }
    if (!info.versions.length) root.append(h('div', { class: 'dim' }, 'No saved versions yet (an automatic one is made every 100 changes).'));
    root.append(
      h('div', { class: 'section-title', style: 'margin-top:12px' }, h('span', {}, 'Copies')),
      h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' },
        h('button', { onclick: async () => {
          const s = await collab.fork(`${app.fileName} (fork)`, true);
          if (confirm('Fork created (with history). Open it now?')) location.href = openLink(s);
        } }, 'Fork (keep history)'),
        h('button', { onclick: async () => {
          const s = await collab.fork(`${app.fileName} (copy)`, false);
          if (confirm('Clone created (fresh history). Open it now?')) location.href = openLink(s);
        } }, 'Clone'),
      ),
    );
  };
  app.on('collab', render);
  render();
  root.addEventListener('focusin', () => {});
  (root as HTMLElement & { refresh?: () => void }).refresh = render;
}
