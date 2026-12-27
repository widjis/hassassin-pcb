/**
 * The autorouter in a Web Worker (docs/05-pcb-improvements.md, P8g), so the editor stays responsive.
 * It gets the board as text, routes it, checks the result with DRC and sends back the ops to apply and
 * the summary; progress messages and snapshots of the routes held so far (the live preview, P4) come
 * while it routes. Cancelling terminates the worker: nothing has
 * touched the editor's board until the result is applied there.
 */
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper/web';
import { autorouteSummary, parseDoc, tidyRoutedRows, type TidyRowsResult, type TidyRowsStep, planCheckedRoute, setClipper, StyleEngine, type AutorouteOptions, type RouteSnapshot, type RouteStage } from '@hassassin/core';

export type RouteRequest = { doc: string; copper: string[]; opts?: AutorouteOptions; /** Not a routing run but resistors into rows, a group at a time. */ tidy?: boolean };
export type RouteMessage =
  | { type: 'progress'; stage: 'route' | 'check'; round?: number; routed?: number; total?: number; phase?: RouteStage }
  | { type: 'snapshot'; snap: RouteSnapshot }
  | { type: 'done'; ops: unknown[]; summary: ReturnType<typeof autorouteSummary>; removed: number; checkMs: number }
  | { type: 'tidying'; refs: string[]; group: number; groups: number; moved: number }
  | { type: 'step'; step: TidyRowsStep }
  | { type: 'tidied'; result: Omit<TidyRowsResult, 'ops'> }
  | { type: 'error'; message: string };

const post = (m: RouteMessage) => (self as unknown as Worker).postMessage(m);
const clipper = loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmWithAsmJsFallback).then((lib) => setClipper(lib as unknown as Parameters<typeof setClipper>[0]));

self.onmessage = async (e: MessageEvent<RouteRequest>) => {
  try {
    await clipper;
    const doc = parseDoc(e.data.doc);
    const engine = new StyleEngine(doc);
    if (e.data.tidy) {
      const { ops: _, ...result } = tidyRoutedRows(doc, engine, e.data.copper, {
        onProgress: ({ refs, group, groups, moved }) => post({ type: 'tidying', refs, group, groups, moved }),
        onSnapshot: (snap) => post({ type: 'snapshot', snap }),
        onStep: (step) => post({ type: 'step', step }),
      });
      return post({ type: 'tidied', result });
    }
    const checked = planCheckedRoute(doc, engine, e.data.copper, { ...e.data.opts, onProgress: ({ stage, ...p }) => post({ type: 'progress', stage: 'route', ...p, ...(stage ? { phase: stage } : {}) }), onSnapshot: (snap) => post({ type: 'snapshot', snap }) }, { onCheck: () => post({ type: 'progress', stage: 'check' }) });
    post({ type: 'done', ops: checked.ops, summary: autorouteSummary(checked.report), removed: checked.removed, checkMs: checked.checkMs });
  } catch (err) {
    post({ type: 'error', message: (err as Error).message });
  }
};
