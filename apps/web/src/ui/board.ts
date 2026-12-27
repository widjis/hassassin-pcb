/**
 * Board panel: automatic placement and routing, signal classes of the nets (P16), the stackup with an
 * impedance calculator, and routed lengths (differential pairs, length-match groups) with length tuning.
 */
import {
  COPPER_COUNTS,
  defaultStackup,
  formatRuleValue,
  isTeardrop,
  RULE_DEFS,
  newUid,
  parseRuleValue,
  projectRuleOp,
  stitchOps,
  TEARDROP_MODES,
  diffImpedance,
  diffPairs,
  withCoupling,
  impedance,
  lengthGroups,
  lineGeometry,
  netLengths,
  netSignals,
  planAutoplace,
  planTidyTexts,
  arrangeLabels,
  arrangeRows,
  planSignalClasses,
  SIGNAL_CLASSES,
  planAutoroute,
  ROUTE_STAGES,
  stageName,
  type RouteStage,
  planTune,
  runDrc,
  stackupOf,
  stringifyDoc,
  type Op,
  widthForImpedance,
} from '@hassassin/core';
import type { App } from '../app.ts';
import { clear, h } from './dom.ts';
import { maskSwatches } from './maskColor.ts';
import { placementSection } from './placementPanel.ts';
import { panelSection } from './panelPanel.ts';
import type { RouteMessage, RouteRequest } from '../routeWorker.ts';

/** What the toolbar needs of the autorouter, which lives in this panel. */
export interface BoardApi {
  autoroute(): void;
  cancel(): void;
  readonly routing: boolean;
}

export function mountBoard(app: App, root: HTMLElement, onRouting?: (running: boolean) => void): BoardApi {
  let calc = { layer: '', width: 0.25, gap: 0.15, target: 50, diff: false };
  // The autorouter runs in a Web Worker (P8g); the panel is redrawn on every change, so its state lives here.
  let job: { worker: Worker; changed: boolean; tidy?: { moved: number } } | null = null;
  /** True while a step of the job itself goes onto the board. */
  let own = false;
  let routeMsg = '';
  /** The last stage Autoroute goes through (P8h). */
  let until: RouteStage = 'ground';
  let statusEl: HTMLElement | null = null;
  const setMsg = (m: string) => {
    routeMsg = m;
    if (statusEl) statusEl.textContent = m;
    // Also on the status line, for a run started from the toolbar with the panel closed.
    app.say(m);
  };
  const stopJob = () => {
    job?.worker.terminate();
    job = null;
    app.autorouting = false;
    app.setLivePreview(null);
    onRouting?.(false);
  };
  const startRoute = () => {
    const doc = app.doc;
    if (!doc || job) return;
    const worker = new Worker(new URL('../routeWorker.ts', import.meta.url), { type: 'module' });
    job = { worker, changed: false };
    app.autorouting = true;
    onRouting?.(true);
    const t0 = performance.now();
    setMsg('Routing…');
    worker.onmessage = (e: MessageEvent<RouteMessage>) => {
      const m = e.data;
      if (m.type === 'snapshot') return void (job && app.setLivePreview(m.snap));
      if (m.type === 'progress') {
        const s = ((performance.now() - t0) / 1000).toFixed(0);
        setMsg(m.stage === 'check' ? `Checking the result with DRC… ${s} s` : `Routing${m.phase ? ` (${stageName(m.phase)})` : ''}: ${m.routed}/${m.total} connections, round ${(m.round ?? 0) + 1} · ${s} s`);
        return;
      }
      const changed = job?.changed;
      stopJob();
      if (m.type !== 'done' && m.type !== 'error') return;
      if (m.type === 'error') return void (setMsg(`Autoroute failed: ${m.message}`), render());
      if (changed) return void (setMsg('The board changed while routing, so nothing was applied. Run Autoroute again.'), render());
      const r = m.summary;
      // The pours are filled again around the new copper in the same undo step, so the board shows no
      // pour-against-trace errors in between.
      const key = newUid('ar');
      let pours = 0;
      if (m.ops.length) {
        // Refused (a view-only link): apply has said why.
        if (!app.apply('Autoroute', m.ops as Op[], key)) return void render();
        pours = app.refillPours({ mergeKey: key, quiet: true });
      }
      const reasons = Object.entries(r.reasons).map(([k, n]) => `${n} × ${k}`).join('; ');
      setMsg(
        `Routed ${r.routed} connection(s), ${r.vias} via(s), ${r.totalLength} mm in ${((performance.now() - t0) / 1000).toFixed(1)} s` +
          `${m.removed ? `; ${m.removed} left out after the DRC check` : ''}${r.failed.length ? `; ${r.failed.length} not routed (${reasons}, see Review)` : ''}${pours ? `; ${pours} pour${pours > 1 ? 's' : ''} refilled` : ''}.`,
      );
      app.runDrcSoon(0);
      render();
    };
    worker.onerror = (e) => {
      stopJob();
      setMsg(`Autoroute failed: ${e.message}`);
      render();
    };
    const req: RouteRequest = { doc: stringifyDoc(doc), copper: app.copper, ...(until === 'ground' ? {} : { opts: { until } }) };
    worker.postMessage(req);
    render();
  };
  const tidied = (n: number) => (n ? `${n} resistor(s) in order; what is done stays, undo takes it back in one step` : 'nothing changed');
  const cancelJob = () => {
    const t = job?.tidy;
    stopJob();
    setMsg(t ? `Stopped: ${tidied(t.moved)}.` : 'Autoroute cancelled; nothing changed.');
    app.runDrcSoon(0);
    render();
  };
  /** Resistors with traces: a group at a time, routed again, in the background. Each finished group goes onto the board. */
  const startTidy = (key: string, before: string) => {
    const doc = app.doc;
    if (!doc || job) return;
    const worker = new Worker(new URL('../routeWorker.ts', import.meta.url), { type: 'module' });
    const tidy = { moved: 0 };
    job = { worker, changed: false, tidy };
    app.autorouting = true;
    onRouting?.(true);
    const t0 = performance.now();
    const end = (msg: string) => (stopJob(), setMsg(msg), app.runDrcSoon(0), render());
    setMsg('Aligning resistors…');
    worker.onmessage = (e: MessageEvent<RouteMessage>) => {
      const m = e.data;
      if (!job) return;
      if (job.changed) return void end(`The board was changed by hand, so aligning stopped: ${tidied(tidy.moved)}.`);
      if (m.type === 'snapshot') return void app.setLivePreview(m.snap);
      if (m.type === 'tidying') return setMsg(`Aligning ${m.refs.join(' ')} (group ${m.group} of ${m.groups}) and routing them again; ${m.moved} done · ${((performance.now() - t0) / 1000).toFixed(0)} s`);
      if (m.type === 'step') {
        app.setLivePreview(null);
        own = true;
        const ok = app.apply('Align resistors', m.step.ops, key);
        own = false;
        if (!ok) return void end(`Aligning stopped: ${tidied(tidy.moved)}.`);
        tidy.moved += m.step.refs.length;
        return;
      }
      if (m.type === 'error') return void end(`Aligning failed: ${m.message}. ${tidied(tidy.moved)}.`);
      if (m.type !== 'tidied') return;
      const r = m.result;
      end(
        `${before}${r.moved.length ? `${r.moved.length} routed resistor(s) in order: ${r.moved.join(', ')}; vias ${r.before.vias} → ${r.after.vias}, open ${r.before.open} → ${r.after.open}` : 'No routed resistor moved'}` +
          `${r.kept.length ? `; no better place that leaves everything connected for ${r.kept.join(', ')}` : ''}${r.late ? '; the time ran out, again goes on' : ''} (${(r.ms / 1000).toFixed(0)} s).`,
      );
    };
    worker.onerror = (e) => end(`Aligning failed: ${e.message}. ${tidied(tidy.moved)}.`);
    worker.postMessage({ doc: stringifyDoc(doc), copper: app.copper, tidy: true } satisfies RouteRequest);
    render();
  };

  const render = () => {
    clear(root);
    const doc = app.doc;
    const engine = app.engine;
    if (!doc || !engine) {
      root.append(h('div', { class: 'empty' }, 'Open a board first.'));
      return;
    }
    // ---- automatic placement & routing
    const upTo = h('select', { title: 'Autoroute works in stages: critical, power, short and easy, a bend or a via, long, ground. Stop after one to look at it or correct it by hand; Autoroute again goes on.' }, ...ROUTE_STAGES.map((s) => h('option', { value: s }, s === 'ground' ? 'All stages' : `Up to: ${stageName(s).split(', ')[1]}`)));
    upTo.value = until;
    upTo.addEventListener('change', () => ((until = upTo.value as RouteStage), upTo.blur()));
    const status = h('div', { class: 'dim', style: 'font-size:11.5px;min-height:1em;flex-shrink:0' }, routeMsg);
    statusEl = status;
    root.append(
      h('div', { class: 'section-title' }, h('span', {}, 'Automatic')),
      h(
        'div',
        { style: 'display:flex;gap:6px;flex-wrap:wrap' },
        h('button', {
          title: 'Move parts that are not on the board yet onto it, connected parts close together',
          onclick: () => {
            // On the main thread: one shorter improvement run (the tool and the CLI do three full ones).
            const n = [...doc.nodes.values()].filter((x) => x.type === 'element').length;
            const { ops, report } = planAutoplace(doc, engine, app.copper, { restarts: 1, iterations: Math.min(300000, 5000 * n) });
            if (!ops.length) return setMsg(report.failed.length ? `No room for: ${report.failed.join(', ')}` : 'Every part is already on the board.');
            const key = newUid('apl');
            if (app.apply('Auto-place parts', ops, key)) {
              const rows = report.placed.length ? arrangeRows(doc, engine, app.copper, { refs: report.placed.map((x) => x.ref), gap: 0.5 }).ops : [];
              if (rows.length) app.apply('Auto-place parts', rows, key);
              const texts = planTidyTexts(doc, engine, app.copper).ops;
              if (texts.length) app.apply('Auto-place parts', texts, key);
            }
            const r = report.ratsnest;
            setMsg(`Placed ${report.placed.length} part(s)${r ? `; ratsnest ${r.greedy} → ${r.improved} mm` : ''}${report.decoupling?.length ? `; ${report.decoupling.length} decoupling cap(s) at their IC` : ''}${report.failed.length ? `; no room for ${report.failed.join(', ')}` : ''}.`);
          },
        }, 'Auto-place'),
        h('button', {
          title: 'Put resistors in rows by what they are for (pull-ups, dividers, gate resistors), near the pins they serve. Those with traces are done a group at a time and routed again, in the background; a group stays where it is unless everything is connected afterwards. Capacitors stay at their pin. One undo takes it all back.',
          ...(job ? { disabled: true } : {}),
          onclick: () => {
            const r = arrangeRows(doc, engine, app.copper);
            const key = newUid('rows');
            if (r.ops.length && !app.apply('Align resistors', r.ops, key)) return;
            if (r.routed.length) return startTidy(key, r.moved.length ? `${r.moved.length} resistor(s) without traces moved. ` : '');
            setMsg(`${r.moved.length} resistor(s) moved into ${r.rows.length} row(s).`);
            app.runDrcSoon(0);
          },
        }, 'Align resistors'),
        h('button', {
          title: 'Show the reference of every part on the silkscreen, each clearly beside its own part; one without a clear place stays hidden and is named. Best when parts and traces are final.',
          onclick: () => {
            const r = arrangeLabels(doc, engine, app.copper);
            if (r.ops.length && !app.apply('Arrange labels', r.ops)) return;
            const led = r.placed.filter((x) => x.line).map((x) => x.ref);
            setMsg(`${r.placed.length} label(s) placed${led.length ? `; with a line to the part: ${led.join(', ')}` : ''}${r.noRoom.length ? `; no clear place for ${r.noRoom.join(', ')} (hidden)` : ''}${r.onVia.length ? `; over a via: ${r.onVia.join(', ')}` : ''}.`);
            app.runDrcSoon(0);
          },
        }, 'Arrange labels'),
        h('button', { title: 'Select the parts of a laid-out block (e.g. one channel), then lay out every other block of the schematic made of the same parts like it, with its routing', onclick: () => app.replicateSelection() }, 'Replicate layout'),
        job
          ? h('button', { title: job.tidy ? 'Stop; the groups that are done stay' : 'Stop routing; the board stays as it is', onclick: cancelJob }, job.tidy ? 'Stop' : 'Cancel')
          : h('button', { title: 'Route the unrouted connections (45°, vias, clearances kept), checked with DRC before it is applied. Runs in the background; undo removes it in one step.', onclick: startRoute }, 'Autoroute'),
        upTo,
      ),
      status,
    );

    root.append(placementSection(app));

    // ---- teardrops and via stitching (P14)
    {
      const tdStatus = h('div', { class: 'dim', style: 'font-size:11.5px;min-height:1em;flex-shrink:0' });
      const rs = doc.rulesets.find((r) => r.selector === 'net' && r.origin === 'project');
      const cur = String(rs?.rules.find((r) => r.name === 'teardrops')?.value ?? 'off');
      const mode = h('select', { title: 'Where traces of every net get a teardrop (a net or class can set its own with the teardrops rule)' }, ...TEARDROP_MODES.map((m) => h('option', { value: m }, { off: 'Off', vias: 'Vias', through: 'Vias + plated pads', all: 'All pads and vias' }[m])));
      mode.value = (TEARDROP_MODES as readonly string[]).includes(cur) ? cur : 'off';
      mode.addEventListener('change', () => {
        mode.blur();
        const key = newUid('td');
        if (!app.apply('Teardrops', [projectRuleOp(doc, 'net', 'teardrops', mode.value)], key)) return;
        app.refillPours({ mergeKey: key, quiet: true });
        const n = [...(app.doc?.nodes.values() ?? [])].filter(isTeardrop).length;
        tdStatus.textContent = mode.value === 'off' ? 'Teardrops off.' : `${n} teardrop(s); made again on every refill (B).`;
        app.say(tdStatus.textContent);
      });
      const poured = [...doc.nodes.values()].filter((n) => n.type === 'net' && n.children.some((c) => doc.nodes.get(c)?.type === 'fill'));
      const net = h('select', { title: 'The net whose pours get stitching vias' }, ...poured.map((n) => h('option', { value: n.name }, n.name)));
      const pitch = h('input', { type: 'text', value: '5mm', style: 'width:64px', title: 'Grid pitch of the stitching vias' });
      const stitch = h('button', { title: 'Vias on a grid wherever the net\'s pour covers two layers, clear of its edge (stitchEdge, 0.5 mm), other copper, pads, holes and via keep-outs. Again: replaces them.' }, 'Stitch');
      stitch.addEventListener('click', () => {
        if (!app.doc || !app.engine) return;
        try {
          const r = stitchOps(app.doc, app.engine, app.copper, net.value, { pitch: Number(parseRuleValue('traceWidth', pitch.value.trim())) });
          const key = newUid('st');
          if (!app.apply(`Stitch ${net.value}`, r.ops, key)) return;
          app.refillPours({ mergeKey: key, quiet: true });
          tdStatus.textContent = `${r.added} stitching via(s) on ${net.value}, ${r.pitch} mm grid${r.removed ? ` (replacing ${r.removed})` : ''}${r.blocked ? `; ${r.blocked} grid point(s) had no room` : ''}.`;
        } catch (e) {
          tdStatus.textContent = (e as Error).message;
        }
        app.say(tdStatus.textContent ?? '');
      });
      root.append(
        h('div', { class: 'section-title', style: 'margin-top:12px' }, h('span', {}, 'Teardrops & stitching')),
        h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;align-items:center' }, h('span', { class: 'dim', style: 'font-size:12px' }, 'Teardrops'), mode),
        poured.length
          ? h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;align-items:center' }, h('span', { class: 'dim', style: 'font-size:12px' }, 'Stitch'), net, pitch, stitch)
          : h('div', { class: 'dim', style: 'font-size:11.5px' }, 'Via stitching: give a net a pour first (Pour layers rule, then refill).'),
        tdStatus,
      );
    }

    // ---- signal classes (P16)
    const st = stackupOf(doc, app.copper);
    const sigs = netSignals(doc);
    const netNode = new Map([...doc.nodes.values()].filter((n) => n.type === 'net').map((n) => [n.name, n]));
    const counts = new Map<string, number>();
    for (const x of sigs) counts.set(x.signal, (counts.get(x.signal) ?? 0) + 1);
    const pending = sigs.filter((x) => x.source !== 'net' && (netNode.get(x.net)?.props.signal ?? 'general') !== x.signal).length;
    const sigStatus = h('div', { class: 'dim', style: 'font-size:11.5px;min-height:1em;flex-shrink:0' });
    const applyClasses = () => {
      const top = st.layers.find((l) => l.kind === 'copper');
      const plan = planSignalClasses(doc, { stackup: st, engine, ...(top ? { copperMm: top.thickness, layer: top.name } : {}) });
      if (!plan.ops.length) return void (sigStatus.textContent = 'The nets already carry these classes.');
      app.apply('Classify nets', plan.ops);
      const notes = plan.rules.filter((r) => r.note || r.kept).map((r) => `${r.net}: ${r.note ?? `kept your ${r.kept!.join(', ')}`}`);
      app.say(`Classes applied${notes.length ? `. ${notes.join(' · ')}` : '.'}`);
    };
    const setNet = (net: string, cls: string) => {
      const n = netNode.get(net);
      if (!n) return;
      app.apply(`Signal class ${net}`, [
        { op: 'setProp', uid: n.uid, key: 'signal', value: cls || null },
        { op: 'setProp', uid: n.uid, key: 'signalSource', value: cls ? 'net' : null },
      ]);
    };
    root.append(
      h('div', { class: 'section-title', style: 'margin-top:12px' }, h('span', {}, `Signal classes · ${[...counts].filter(([c]) => c !== 'general').map(([c, k]) => `${k} ${c}`).join(', ') || 'all general'}`)),
      h(
        'div',
        { style: 'display:flex;gap:6px;align-items:center;flex-wrap:wrap' },
        h('button', { title: 'Write the classes below onto the nets, so the per-class rules (width, clearance, via cost, corner style) apply. Classes you set here are kept.', onclick: applyClasses }, pending ? `Apply ${pending} class change(s)` : 'Apply classes'),
        h('span', { class: 'dim', style: 'font-size:11.5px' }, `${counts.get('general') ?? 0} general net(s) not listed`),
      ),
      sigStatus,
    );
    const sigList = h('div', { class: 'len-list', style: 'flex-shrink:0' });
    for (const x of sigs) {
      if (x.signal === 'general' && x.source !== 'net') continue;
      const sel = h('select', { title: 'Set the class by hand (overrides the pins); "auto" goes back to the pins and guesses' });
      sel.append(h('option', { value: '' }, 'auto'));
      for (const c of SIGNAL_CLASSES) sel.append(h('option', { value: c, ...(x.source === 'net' && c === x.signal ? { selected: true } : {}) }, c));
      if (x.source !== 'net') (sel as HTMLSelectElement).value = '';
      sel.addEventListener('change', () => setNet(x.net, (sel as HTMLSelectElement).value));
      const applied = (netNode.get(x.net)?.props.signal ?? 'general') === x.signal;
      const params = [x.current ? `${x.current} A` : '', x.voltage ? `${x.voltage} V` : '', x.impedance ? `${x.impedance} Ω` : '', x.frequency ? `${x.frequency} MHz` : '', x.interface ?? '', x.pair ? `↔ ${x.pair}` : ''].filter(Boolean).join(' ');
      sigList.append(
        h(
          'div',
          { class: 'len-row', title: `${x.source === 'net' ? 'Set by hand on the net' : `${x.source === 'guess' ? 'Guessed' : 'From a pin'}: ${x.why}`}${applied ? '' : ' (not applied yet)'}` },
          h('span', { class: 'ellipsis', style: 'flex:1' }, x.net),
          h('span', { class: applied ? '' : 'dim', style: x.source === 'guess' ? 'font-style:italic' : '' }, `${x.signal}${params ? ` · ${params}` : ''}`),
          sel,
        ),
      );
    }
    root.append(sigList);

    // ---- stackup
    const custom = !!doc.meta.stackup;
    const thick = h('select', {});
    for (const t of ['0.8', '1.0', '1.2', '1.6', '2.0']) thick.append(h('option', { value: t, ...(Math.abs(Number(t) - st.thickness) < 0.05 ? { selected: true } : {}) }, `${t} mm`));
    const flexBox = h('input', { type: 'checkbox', style: 'width:auto' });
    flexBox.checked = st.layers.some((l) => l.flex);
    const applyPreset = () => app.apply('Set stackup', [{ op: 'setMeta', key: 'stackup', value: defaultStackup(app.copper, Number(thick.value), { flex: flexBox.checked }) }]);
    thick.addEventListener('change', applyPreset);
    flexBox.addEventListener('change', applyPreset);
    const count = h('select', { title: 'Number of copper layers. New inner layers go above B.Cu; a layer that holds copper cannot be taken away.' });
    const n = app.copper.length;
    for (const c of [...new Set([...COPPER_COUNTS, n])].sort((a, b) => a - b)) count.append(h('option', { value: String(c), ...(c === n ? { selected: true } : {}), ...(COPPER_COUNTS.includes(c) ? {} : { disabled: true }) }, String(c)));
    count.addEventListener('change', () => {
      if (!app.setCopperLayers(Number(count.value))) count.value = String(app.copper.length);
    });
    const table = h('table', { class: 'stack' });
    for (const l of st.layers) {
      const er = h('input', { value: l.er !== undefined ? String(l.er) : '', style: 'width:42px', title: 'Relative permittivity' });
      const th = h('input', { value: String(l.thickness), style: 'width:54px', title: 'Thickness (mm)' });
      const edit = () => {
        const layers = st.layers.map((x) => (x === l ? { ...x, thickness: Number(th.value) || x.thickness, ...(er.value ? { er: Number(er.value) } : {}) } : x));
        app.apply('Edit stackup', [{ op: 'setMeta', key: 'stackup', value: { layers, thickness: +layers.reduce((s, x) => s + x.thickness, 0).toFixed(3) } }]);
      };
      th.addEventListener('change', edit);
      er.addEventListener('change', edit);
      table.append(h('tr', { class: l.kind }, h('td', {}, l.name), h('td', { class: 'dim' }, l.material ?? ''), h('td', {}, th), h('td', {}, l.kind === 'copper' ? '' : er)));
    }
    root.append(
      h('div', { class: 'section-title', style: 'margin-top:12px' }, h('span', {}, `Stackup · ${st.thickness} mm${custom ? '' : ' (default)'}`)),
      h('div', { style: 'display:flex;gap:8px;align-items:center;font-size:12px;margin-bottom:6px' }, 'Copper layers', count),
      h('div', { style: 'display:flex;gap:8px;align-items:center;font-size:12px' }, 'Preset', thick, h('label', { style: 'display:flex;gap:4px;align-items:center' }, flexBox, 'flex (polyimide)')),
      h('div', { style: 'display:flex;gap:8px;align-items:center;font-size:12px;margin:6px 0' }, 'Solder mask', maskSwatches(app)),
      table,
    );

    root.append(panelSection(app));

    // ---- openings in the solder mask and the stencil (K12)
    const board = [...doc.nodes.values()].find((x) => x.type === 'layout');
    if (board) {
      const row = (rule: string, label: string, fallback: string) => {
        const own = board.rules.find((r) => r.name === rule);
        const cur = engine.get(board.uid, rule);
        const def = RULE_DEFS.get(rule)!;
        const text = cur ? formatRuleValue(rule, cur.value) : fallback;
        const set = (raw: string) => {
          try {
            const decl = raw.trim() ? { name: rule, value: parseRuleValue(rule, raw) } : null;
            app.apply(`Set ${def.label.toLowerCase()}`, [{ op: 'setRule', uid: board.uid, name: rule, decl }]);
          } catch (err) {
            app.say((err as Error).message);
          }
        };
        const field = def.options ? h('select', {}, ...def.options.map((o) => h('option', { value: o }, { covered: 'Covered', open: 'Open', 'open-top': 'Open on top', 'open-bottom': 'Open on the bottom' }[o] ?? o))) : h('input', { value: text, style: 'width:80px', spellcheck: 'false' });
        field.value = text;
        field.title = def.help;
        field.dataset.rule = rule;
        field.addEventListener('change', () => set(field.value));
        return h('tr', {}, h('td', { title: def.help }, label), h('td', {}, field), h('td', { class: 'dim' }, own ? '' : 'default'));
      };
      root.append(
        h('div', { class: 'section-title', style: 'margin-top:12px' }, h('span', {}, 'Solder mask and paste')),
        h('table', { class: 'stack' }, row('maskMargin', 'Mask margin', '0mm'), row('maskBridgeMin', 'Narrowest mask web', '0mm'), row('viaMask', 'Vias', 'covered'), row('pasteMargin', 'Paste margin', '0mm'), row('pasteRatio', 'Paste margin, share of the pad', '0')),
        h('div', { class: 'dim', style: 'font-size:11.5px;margin-top:4px' }, 'A part or a pad can have its own: select it and add the rule in the inspector.'),
      );
    }

    // ---- impedance calculator
    if (!calc.layer || !app.copper.includes(calc.layer)) calc.layer = app.copper[0] ?? 'F.Cu';
    const layerSel = h('select', {});
    for (const c of app.copper) layerSel.append(h('option', { value: c, ...(c === calc.layer ? { selected: true } : {}) }, c));
    const wIn = h('input', { type: 'number', step: '0.01', value: String(calc.width), style: 'width:64px' });
    const gIn = h('input', { type: 'number', step: '0.01', value: String(calc.gap), style: 'width:64px' });
    const tIn = h('input', { type: 'number', step: '1', value: String(calc.target), style: 'width:56px' });
    const dIn = h('input', { type: 'checkbox', style: 'width:auto' });
    dIn.checked = calc.diff;
    const out = h('div', { style: 'font-size:12px' });
    const compute = () => {
      calc = { layer: layerSel.value, width: Number(wIn.value), gap: Number(gIn.value), target: Number(tIn.value), diff: dIn.checked };
      const g = lineGeometry(st, calc.layer);
      if (!g) return void (out.textContent = 'Layer not in stackup');
      const z = calc.diff ? diffImpedance(g, calc.width, calc.gap) : impedance(g, calc.width);
      const wt = widthForImpedance(g, calc.target, calc.diff ? calc.gap : undefined);
      out.textContent = `${g.kind}, h ${g.h.toFixed(3)} mm, Er ${g.er.toFixed(2)} → ${calc.diff ? 'Zdiff' : 'Z0'} ≈ ${z.toFixed(1)} Ω · for ${calc.target} Ω use ${wt === null ? '(out of range)' : `${wt} mm`}`;
    };
    for (const el of [layerSel, wIn, gIn, tIn, dIn]) el.addEventListener('input', compute);
    root.append(
      h('div', { class: 'section-title', style: 'margin-top:12px' }, h('span', {}, 'Impedance (estimate ±10 %)')),
      h('div', { class: 'imp-grid' }, h('span', {}, 'Layer'), layerSel, h('span', {}, 'Width'), wIn, h('label', { style: 'display:flex;gap:4px;align-items:center' }, dIn, 'Pair, gap'), gIn, h('span', {}, 'Target Ω'), tIn),
      out,
    );
    compute();

    // ---- lengths
    const lens = netLengths(doc, engine, st).filter((l) => l.segments);
    const pairs = withCoupling(doc, engine, diffPairs(lens));
    const groups = lengthGroups(lens);
    root.append(h('div', { class: 'section-title', style: 'margin-top:12px' }, h('span', {}, `Lengths · ${pairs.length} pair(s)`)));
    // Tune `net` with a serpentine to match `other` (in time when the stackup gives delays), bumps away
    // from it; the first candidate without a new DRC error is kept (P10).
    const tune = (net: string, other: string, partner: string | undefined = other) => {
      const before = runDrc(doc, engine, app.copper).violations.filter((v) => v.severity === 'error' && v.kind !== 'unrouted').length;
      const cur = lens.find((l) => l.net === net)!;
      const m = lens.find((l) => l.net === other)!;
      const extra = cur.delay !== undefined && m.delay !== undefined && cur.length > 0 ? (m.delay - cur.delay) / (cur.delay / cur.length) : m.length - cur.length;
      const plan = planTune(doc, engine, net, extra, partner ? { partner } : {});
      if (!plan.candidates.length) return app.say(plan.error ?? `Nothing to tune on ${net}`);
      for (const c of plan.candidates) {
        app.apply(`Tune length ${net}`, c.ops);
        const after = runDrc(doc, engine, app.copper).violations.filter((v) => v.severity === 'error' && v.kind !== 'unrouted').length;
        if (after <= before) return app.say(`${net}: +${c.added} mm`);
        app.undo();
      }
      app.say(`A serpentine on ${net} would break clearance; tune it by hand.`);
    };
    for (const p of pairs) {
      const [short, long] = p.lengthP < p.lengthN ? [p.p, p.n] : [p.n, p.p];
      root.append(
        h(
          'div',
          { class: 'len-row' },
          h('strong', {}, p.name),
          h('span', { class: 'dim' }, `${p.lengthP.toFixed(2)} / ${p.lengthN.toFixed(2)} mm`),
          h('span', { class: p.skew > 0.15 ? 'err-text' : 'dim', title: 'Skew in length, and in time from each layer\'s propagation delay' }, `skew ${p.skew.toFixed(2)} mm${p.skewPs !== undefined ? ` · ${p.skewPs.toFixed(1)} ps` : ''}`),
          p.uncoupled !== undefined ? h('span', { class: p.uncoupledMax !== undefined && p.uncoupled > p.uncoupledMax ? 'err-text' : 'dim', title: `Side by side at the pair gap: ${p.coupled!.toFixed(2)} mm. Uncoupled: the longer half's length apart from its partner${p.uncoupledMax !== undefined ? ` (rule diffUncoupledMax ${p.uncoupledMax} mm)` : ''}` }, `uncoupled ${p.uncoupled.toFixed(2)} mm`) : null,
          p.skew > 0.05 ? h('button', { onclick: () => tune(short, long), title: `Add a serpentine to ${short} to match ${long}` }, 'Match') : null,
        ),
      );
    }
    for (const g of groups) {
      // Match: every net of the group that lags its slowest net (in time when delays are known) is tuned up to it.
      const t = (n: { length: number; delay?: number }) => (g.spreadPs !== undefined ? n.delay! : n.length);
      const slow = g.nets.reduce((a, b) => (t(b) > t(a) ? b : a));
      const matchAll = () => {
        for (const n of g.nets) if (n.net !== slow.net && slow.length - n.length > 0.05) tune(n.net, slow.net, pairs.find((q) => q.p === n.net)?.n ?? pairs.find((q) => q.n === n.net)?.p);
      };
      root.append(
        h(
          'div',
          { class: 'len-row' },
          h('strong', {}, g.group),
          h('span', { class: 'dim' }, `${g.nets.length} nets`),
          h('span', { class: g.spread > 0.5 ? 'err-text' : 'dim' }, `spread ${g.spread.toFixed(2)} mm${g.spreadPs !== undefined ? ` · ${g.spreadPs.toFixed(1)} ps` : ''}`),
          g.spread > 0.05 ? h('button', { onclick: matchAll, title: `Add serpentines to the shorter nets to match ${slow.net}` }, 'Match') : null,
        ),
      );
    }
    const list = h('div', { class: 'len-list', style: 'flex-shrink:0' });
    for (const l of lens.sort((a, b) => b.length - a.length).slice(0, 60)) list.append(h('div', { class: 'len-row' }, h('span', { class: 'ellipsis' }, l.net), h('span', { class: 'dim' }, `${l.length.toFixed(2)} mm${l.vias ? ` · ${l.vias} via` : ''}`)));
    root.append(list);
  };
  let t = 0;
  const later = () => {
    clearTimeout(t);
    t = window.setTimeout(() => root.offsetParent && render(), 300);
  };
  app.on('doc', () => {
    if (job) job.changed = true;
    render();
  });
  app.on('change', () => {
    if (job && !own) job.changed = true;
    later();
  });
  render();
  (root as HTMLElement & { refresh?: () => void }).refresh = render;
  return {
    autoroute: startRoute,
    cancel: () => {
      if (job) cancelJob();
    },
    get routing() {
      return job !== null;
    },
  };
}
