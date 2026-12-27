/**
 * The autorouter in a thread of its own, for live projects: whoever holds the connection keeps answering while it
 * runs, so the routes held so far reach everyone who has the project open. The board goes in as text and the plan
 * comes out; nothing is applied here.
 */
import { parentPort, Worker, workerData } from 'node:worker_threads';
import { parseDoc, planCheckedRoute, StyleEngine, type AutorouteOptions, type CheckedRoute, type RouteSnapshot } from '@hassassin/core';
import { loadGeometry } from './io.ts';

interface Job {
  routeJob: true;
  doc: string;
  copper: string[];
  opts: AutorouteOptions;
}
type Told = { progress: { round: number; routed: number; total: number } } | { snap: RouteSnapshot } | { check: true } | { done: CheckedRoute } | { error: string };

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
      else end(() => reject(new Error(m.error)));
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
    const done = planCheckedRoute(doc, new StyleEngine(doc), job.copper, { ...job.opts, onProgress: (progress) => tell({ progress }), onSnapshot: (snap) => tell({ snap }) }, { onCheck: () => tell({ check: true }) });
    tell({ done });
  } catch (e) {
    tell({ error: (e as Error).message });
  }
}
