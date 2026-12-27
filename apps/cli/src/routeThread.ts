/**
 * The autorouter in a thread of its own, for live projects: whoever holds the connection keeps answering while it
 * runs, so the routes held so far reach everyone who has the project open. The board goes in as text and the plan
 * comes out; nothing is applied here.
 */
import { parentPort, Worker, workerData } from 'node:worker_threads';
import { parseDoc, planCheckedRoute, StyleEngine, tidyRoutedRows, type TidyRowsOptions, type TidyRowsResult, type TidyRowsStep, type AutorouteOptions, type CheckedRoute, type RouteSnapshot } from '@hassassin/core';
import { loadGeometry } from './io.ts';

interface Job {
  routeJob: true;
  doc: string;
  copper: string[];
  opts: AutorouteOptions;
  /** Not a routing run but resistors into rows, a group at a time. */
  tidy?: Pick<TidyRowsOptions, 'refs' | 'timeLimitMs' | 'tries'>;
}
type Told = { progress: { round: number; routed: number; total: number } } | { snap: RouteSnapshot } | { check: true } | { done: CheckedRoute } | { tidying: Parameters<NonNullable<TidyRowsOptions['onProgress']>>[0] } | { step: TidyRowsStep } | { tidied: TidyRowsResult } | { error: string };

export interface RouteWatch {
  onCheck?: () => void;
  signal?: AbortSignal;
}

/** Route a board (as text) in a thread. `onProgress` and `onSnapshot` of the options are called here. */
export function routeInThread(doc: string, copper: string[], opts: AutorouteOptions, watch: RouteWatch = {}): Promise<CheckedRoute> {
  const { onProgress, onSnapshot, ...rest } = opts;
  return new Promise((resolve, reject) => {
    if (watch.signal?.aborted) return reject(new Error('Stopped.'));
    const worker = new Worker(new URL(import.meta.url), { workerData: { routeJob: true, doc, copper, opts: rest } satisfies Job });
    const stop = () => end(() => reject(new Error('Stopped; nothing was routed.')));
    const end = (then: () => void) => {
      watch.signal?.removeEventListener('abort', stop);
      void worker.terminate();
      then();
    };
    watch.signal?.addEventListener('abort', stop);
    worker.on('message', (m: Told) => {
      if ('progress' in m) onProgress?.(m.progress);
      else if ('snap' in m) onSnapshot?.(m.snap);
      else if ('check' in m) watch.onCheck?.();
      else if ('done' in m) end(() => resolve(m.done));
      else if ('error' in m) {
        const { error } = m;
        end(() => reject(new Error(error)));
      }
    });
    worker.on('error', (e) => end(() => reject(e)));
    worker.on('exit', (code) => end(() => reject(new Error(`The router stopped (${code}).`))));
  });
}

/** Resistors into rows on a routed board, in a thread. An `onStep` that throws stops it: the steps handed over so far stand. */
export function tidyInThread(doc: string, copper: string[], opts: Omit<TidyRowsOptions, 'onStep'> & { onStep: (s: TidyRowsStep) => void }, signal?: AbortSignal): Promise<TidyRowsResult> {
  const { onProgress, onSnapshot, onStep, ...tidy } = opts;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Stopped.'));
    const worker = new Worker(new URL(import.meta.url), { workerData: { routeJob: true, doc, copper, opts: {}, tidy } satisfies Job });
    const end = (then: () => void) => {
      signal?.removeEventListener('abort', stop);
      void worker.terminate();
      then();
    };
    const stop = () => end(() => reject(new Error('Stopped; the groups that were done stay.')));
    signal?.addEventListener('abort', stop);
    worker.on('message', (m: Told) => {
      try {
        if ('tidying' in m) onProgress?.(m.tidying);
        else if ('snap' in m) onSnapshot?.(m.snap);
        else if ('step' in m) onStep(m.step);
        else if ('tidied' in m) end(() => resolve(m.tidied));
        else if ('error' in m) {
          const { error } = m;
          end(() => reject(new Error(error)));
        }
      } catch (e) {
        end(() => reject(e as Error));
      }
    });
    worker.on('error', (e) => end(() => reject(e)));
    worker.on('exit', (code) => end(() => reject(new Error(`The router stopped (${code}).`))));
  });
}

const job = workerData as Job | null;
if (parentPort && job?.routeJob) {
  const tell = (m: Told) => parentPort!.postMessage(m);
  try {
    await loadGeometry();
    const doc = parseDoc(job.doc);
    if (job.tidy) tell({ tidied: tidyRoutedRows(doc, new StyleEngine(doc), job.copper, { ...job.tidy, onProgress: (tidying) => tell({ tidying }), onSnapshot: (snap) => tell({ snap }), onStep: (step) => tell({ step }) }) });
    else {
      const done = planCheckedRoute(doc, new StyleEngine(doc), job.copper, { ...job.opts, onProgress: (progress) => tell({ progress }), onSnapshot: (snap) => tell({ snap }) }, { onCheck: () => tell({ check: true }) });
      tell({ done });
    }
  } catch (e) {
    tell({ error: (e as Error).message });
  }
}
