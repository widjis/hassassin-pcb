import { reasonFigures } from '@hassassin/core';
import { showReasonOnBoard } from './reasonsPanel.ts';
import { ERC_LABEL, unwaiveDrcOp, unwaiveOp, VIOLATION_LABEL, waiveDrcOp, waiveOp, type ErcKind, type ErcViolation, type Violation, type ViolationKind } from '@hassassin/core';
import { openErcSettings } from './ercSettings.ts';
import type { App } from '../app.ts';
import { clear, h } from './dom.ts';

// Every kind is listed (VIOLATION_LABEL has them all); errors first, in this order.
const ORDER = [
  'short', 'clearance', 'cutout', 'outsideBoard', 'edgeClearance', 'traceWidth', 'holeSize', 'viaNotThrough', 'annularRing', 'holeToHole', 'courtyardOverlap', 'keepout', 'unrouted',
  'noOutline', 'partOutsideBoard', 'silkOverPad', 'danglingTrace', 'unusedVia', 'labelPoles', 'labelAway', 'labelUnclear', 'detour', 'textUnderPart',
] as const satisfies readonly ViolationKind[];
const ALL_KINDS: ViolationKind[] = [...ORDER, ...(Object.keys(VIOLATION_LABEL) as ViolationKind[]).filter((k) => !(ORDER as readonly string[]).includes(k))];

export function mountReview(app: App, root: HTMLElement, badge: HTMLElement, focusErc: (v: ErcViolation) => void, toggleNoConnect: (pinUid: string) => void): void {
  const open = new Set<string>(['short', 'clearance', 'erc:unconnectedPin', 'erc:driverConflict', 'erc:powerNotDriven']);
  let showWarnings = true;
  let last: { doc: unknown; r: NonNullable<ReturnType<App['reviewDesign']>> } | null = null;

  /** The review before export (docs/10, E7): findings become comments; what was not looked at is said here. */
  const beforeExport = () => {
    const box = h('div', { class: 'before-export' }, h('div', { class: 'section-title' }, h('span', {}, 'Before export')));
    if (!app.collab || app.collab.role === 'edit')
      box.append(h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' },
        h('button', { title: 'Look for what the checks do not cover: supplies, protection, decoupling, connectors, texts, parts list. Each finding becomes a comment on its objects, once', onclick: () => {
          const r = app.reviewDesign();
          if (r) ((last = { doc: app.doc, r }), render());
        } }, 'Review the design'),
        h('button', { title: 'The agent does the same review, then looks at the pictures and the datasheets', onclick: () => app.agentReview?.() }, '✦ With the agent')));
    if (last && last.doc === app.doc) {
      const { r } = last;
      box.append(
        h('div', { style: 'font-size:12px' }, r.found ? `${r.found} finding(s): ${[r.posted ? `${r.posted} new in Comments` : '', r.open ? `${r.open} already there` : '', r.settled ? `${r.settled} settled before` : ''].filter(Boolean).join(', ')}.` : 'Nothing found.'),
        h('div', { class: 'dim', style: 'font-size:12px' }, 'Advice only; the checks above count. Not looked at:'),
        h('ul', { class: 'dim', style: 'font-size:12px;margin:0;padding-left:18px' }, ...r.notLookedAt.map((t) => h('li', {}, t))),
      );
    } else box.append(h('div', { class: 'dim', style: 'font-size:12px' }, 'Findings are advice and appear as comments.'));
    return box;
  };

  const render = () => {
    clear(root);
    const r = app.drc;
    const erc = app.erc?.violations ?? [];
    const errs = (r?.violations.filter((v) => v.severity === 'error').length ?? 0) + erc.filter((v) => v.severity === 'error').length;
    const warns = (r?.violations.length ?? 0) + erc.length - errs;
    badge.textContent = r ? String(errs) : '';
    badge.className = `badge${errs ? ' bad' : r ? ' ok' : ''}`;
    if (!app.doc) {
      root.append(h('div', { class: 'empty' }, 'No board open.'));
      return;
    }
    root.append(
      h(
        'div',
        { class: 'review-head' },
        h('div', {}, r ? h('span', { class: errs ? 'err-text' : 'ok-text' }, errs ? `${errs} error${errs > 1 ? 's' : ''}` : 'No errors') : 'Checking…', warns ? h('span', { class: 'dim' }, ` · ${warns} warning${warns > 1 ? 's' : ''}`) : null),
        h('div', { class: 'dim', style: 'font-size:11px' }, r ? `${r.checkedShapes} copper shapes · ${Math.round(r.ms)} ms` : ''),
        h(
          'div',
          { style: 'display:flex;gap:6px;flex-wrap:wrap' },
          h('button', { onclick: () => app.runDrcNow(), title: 'Run the design rule check now' }, 'Re-check'),
          h('button', { onclick: () => app.refillPours(), title: 'Create pours from net rules and refill all pours (B)' }, 'Refill pours'),
          h('button', { onclick: () => openErcSettings(app), title: 'Pin-type matrix, how each check reports, power symbols' }, 'ERC settings…'),
          h(
            'label',
            { class: 'dim', style: 'display:flex;gap:4px;align-items:center;font-size:12px' },
            (() => {
              const c = h('input', { type: 'checkbox', style: 'width:auto' });
              c.checked = showWarnings;
              c.addEventListener('change', () => ((showWarnings = c.checked), render()));
              return c;
            })(),
            'warnings',
          ),
        ),
      ),
    );
    root.append(beforeExport());
    if (!r) return;
    const groups = new Map<ViolationKind, Violation[]>();
    for (const v of r.violations) {
      if (!showWarnings && v.severity === 'warning') continue;
      const g = groups.get(v.kind) ?? [];
      g.push(v);
      groups.set(v.kind, g);
    }
    // Schematic (ERC)
    if (app.erc) {
      root.append(h('div', { class: 'section-title', style: 'margin-top:10px' }, h('span', {}, 'Schematic (ERC)'), h('span', { class: 'dim' }, erc.length ? String(erc.length) : 'clean')));
      const eg = new Map<ErcKind, ErcViolation[]>();
      for (const v of erc) {
        if (!showWarnings && v.severity === 'warning') continue;
        (eg.get(v.kind) ?? eg.set(v.kind, []).get(v.kind)!).push(v);
      }
      for (const [kind, list] of eg) {
        const key = `erc:${kind}`;
        const isOpen = open.has(key);
        root.append(
          h('div', { class: 'rv-group', onclick: () => (isOpen ? open.delete(key) : open.add(key), render()) }, h('span', { class: 'twisty' }, isOpen ? '▾' : '▸'), h('span', { class: `dot ${list[0]!.severity}` }), h('span', {}, ERC_LABEL[kind]), h('span', { class: 'count' }, String(list.length))),
        );
        if (!isOpen) continue;
        for (const v of list.slice(0, 300)) {
          const waive = h('button', { class: 'waive', title: 'Accept this one with a reason: it no longer counts, and the reason is kept in the project' }, 'Waive');
          waive.addEventListener('click', (e) => {
            e.stopPropagation();
            const reason = prompt(`Why is this acceptable?\n\n${v.message}`)?.trim();
            if (reason && app.doc) app.apply(`Waive ${ERC_LABEL[v.kind].toLowerCase()}`, [waiveOp(app.doc, v.id, reason, undefined, v.message)]);
          });
          // An open pin can be marked as meant to be; a mark on a connected pin taken off (K4).
          const pin = v.uids[1];
          const wrong = v.id.startsWith('ncc:');
          const mark = pin && (kind === 'unconnectedPin' || wrong) ? h('button', { class: 'waive', title: wrong ? 'Take the no-connect mark off this pin' : 'This pin stays open on purpose: put an X on it. The mark goes to KiCad too' }, wrong ? 'Remove mark' : 'Mark as not connected') : null;
          mark?.addEventListener('click', (e) => (e.stopPropagation(), toggleNoConnect(pin!)));
          root.append(h('div', { class: `rv-item${app.focusedViolation === v.id ? ' selected' : ''}`, onclick: () => focusErc(v) }, waive, mark, h('div', {}, v.message)));
        }
      }
      // Waived: listed with their reason, and can be counted again.
      const waived = app.erc.waived ?? [];
      if (waived.length) {
        const key = 'erc:waived';
        const isOpen = open.has(key);
        root.append(h('div', { class: 'rv-group', onclick: () => (isOpen ? open.delete(key) : open.add(key), render()) }, h('span', { class: 'twisty' }, isOpen ? '▾' : '▸'), h('span', {}, 'Waived'), h('span', { class: 'count' }, String(waived.length))));
        if (isOpen)
          for (const v of waived) {
            const undo = h('button', { class: 'waive', title: 'Count this violation again' }, 'Unwaive');
            undo.addEventListener('click', (e) => {
              e.stopPropagation();
              if (app.doc) app.apply('Remove waiver', [unwaiveOp(app.doc, v.id)]);
            });
            root.append(h('div', { class: 'rv-item waived', onclick: () => focusErc(v) }, undo, h('div', {}, v.message), h('div', { class: 'reason' }, `Waived: ${v.waiver.reason}${v.waiver.by ? ` — ${v.waiver.by}` : ''}`)));
          }
      }
      root.append(h('div', { class: 'section-title', style: 'margin-top:10px' }, h('span', {}, 'Board (DRC)')));
    }
    if (showWarnings && app.brokenReasons.length) {
      const isOpen = !open.has('reasons:closed');
      root.append(h('div', { class: 'rv-group', onclick: () => (isOpen ? open.add('reasons:closed') : open.delete('reasons:closed'), render()) }, h('span', { class: 'twisty' }, isOpen ? '▾' : '▸'), h('span', { class: 'dot warning' }), h('span', {}, 'Reason for a position no longer holds'), h('span', { class: 'count' }, String(app.brokenReasons.length))));
      if (isOpen) for (const s of app.brokenReasons) root.append(h('div', { class: 'rv-item', title: 'Show on the board', onclick: () => showReasonOnBoard(app, s) }, h('div', {}, `${s.el.name}: ${s.reason.text}`), h('div', { class: 'dim', style: 'font-size:11px' }, `${s.what ? `${s.what}: ` : ''}${reasonFigures(s)}`)));
    }
    if (!groups.size) root.append(h('div', { class: 'empty' }, 'The board passes every check.'));
    for (const kind of ALL_KINDS) {
      const list = groups.get(kind);
      if (!list) continue;
      const isOpen = open.has(kind);
      const sev = list[0]!.severity;
      root.append(
        h(
          'div',
          { class: 'rv-group', onclick: () => (isOpen ? open.delete(kind) : open.add(kind), render()) },
          h('span', { class: 'twisty' }, isOpen ? '▾' : '▸'),
          h('span', { class: `dot ${sev}` }),
          h('span', {}, VIOLATION_LABEL[kind]),
          h('span', { class: 'count' }, String(list.length)),
        ),
      );
      if (!isOpen) continue;
      for (const v of list.slice(0, 300)) {
        const waive = h('button', { class: 'waive', title: 'Accept this one with a reason: it no longer counts, and the reason is kept in the project' }, 'Waive');
        waive.addEventListener('click', (e) => {
          e.stopPropagation();
          const reason = prompt(`Why is this acceptable?\n\n${v.message}`)?.trim();
          if (reason && app.doc) app.apply(`Waive ${VIOLATION_LABEL[kind].toLowerCase()}`, [waiveDrcOp(app.doc, v.id, reason, undefined, v.message)]);
        });
        // Not a matter of taste: no files can be made with it, so it is changed, not waived (K2).
        const fix = h('button', { class: 'waive', title: 'Drill it through the whole board, and refill the pours; check the board again for what it hits' }, 'Make through');
        fix.addEventListener('click', (e) => (e.stopPropagation(), app.convertVias(v.uids)));
        root.append(
          h(
            'div',
            { class: `rv-item${app.focusedViolation === v.id ? ' selected' : ''}`, title: 'Show on the board', onclick: () => app.focusViolation(v) },
            kind === 'viaNotThrough' ? fix : waive,
            h('div', {}, v.message),
            v.layer ? h('div', { class: 'dim', style: 'font-size:11px' }, `${v.layer} · ${v.at.x.toFixed(2)}, ${v.at.y.toFixed(2)} mm`) : null,
          ),
        );
      }
      if (kind === 'viaNotThrough' && list.length > 1) root.append(h('button', { style: 'margin:4px 8px', title: 'One undo step', onclick: () => app.convertVias(list.flatMap((v) => v.uids)) }, `Make all ${list.length} through`));
      if (list.length > 300) root.append(h('div', { class: 'dim', style: 'padding:4px 8px' }, `…and ${list.length - 300} more`));
    }
    // Waived DRC violations: listed with their reason, and can be counted again.
    const waived = r.waived ?? [];
    if (waived.length) {
      const key = 'drc:waived';
      const isOpen = open.has(key);
      root.append(h('div', { class: 'rv-group', onclick: () => (isOpen ? open.delete(key) : open.add(key), render()) }, h('span', { class: 'twisty' }, isOpen ? '▾' : '▸'), h('span', {}, 'Waived'), h('span', { class: 'count' }, String(waived.length))));
      if (isOpen)
        for (const v of waived) {
          const undo = h('button', { class: 'waive', title: 'Count this violation again' }, 'Unwaive');
          undo.addEventListener('click', (e) => {
            e.stopPropagation();
            if (app.doc) app.apply('Remove waiver', [unwaiveDrcOp(app.doc, v.id)]);
          });
          root.append(h('div', { class: 'rv-item waived', title: 'Show on the board', onclick: () => app.focusViolation(v) }, undo, h('div', {}, `${VIOLATION_LABEL[v.kind]}: ${v.message}`), h('div', { class: 'reason' }, `Waived: ${v.waiver.reason}${v.waiver.by ? ` — ${v.waiver.by}` : ''}`)));
        }
    }
  };
  app.on('drc', render);
  app.on('doc', render);
  render();
}
