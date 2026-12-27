/**
 * Model files of parts (docs/09-kicad-basics.md, K13): finding the text behind a link, keeping a user's own
 * file in the project, and the board as one STEP file.
 */
import { boardStep, type StepBoardResult } from '@hassassin/fab';
import { kicadModelPath, MODEL_PREFIX, modelsOf, type Doc, type Op, type StyleEngine } from '@hassassin/core';
import type { Library } from './library.ts';

/** Largest model kept in a project (compressed, as text): a project is sent whole to everyone working on it. */
export const MODEL_LIMIT = 3_000_000;

const pipe = async (data: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(through as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).arrayBuffer());

export async function packModel(text: string): Promise<string> {
  const b = await pipe(new TextEncoder().encode(text), new CompressionStream('gzip'));
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export async function unpackModel(data: string): Promise<string> {
  const s = atob(data);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return new TextDecoder().decode(await pipe(b, new DecompressionStream('gzip')));
}

/** Operations that keep a STEP file in the project, and the link to it. */
export async function storeModelOps(name: string, text: string): Promise<{ file: string; ops: Op[] }> {
  if (!/^\s*ISO-10303-21\s*;/.test(text)) throw new Error('Only STEP files (.step, .stp) are read.');
  const clean = name.replace(/^.*[\\/]/, '').replace(/[^\w.+-]+/g, '_');
  const data = await packModel(text);
  if (data.length > MODEL_LIMIT) throw new Error(`${clean} is too large to keep in the project (${(data.length / 1e6).toFixed(1)} MB compressed; the most is ${MODEL_LIMIT / 1e6} MB).`);
  return { file: `project:${clean}`, ops: [{ op: 'setMeta', key: `${MODEL_PREFIX}${clean}`, value: data }] };
}

/** Text of a model by the link a part has; null when it cannot be had here. */
export async function readModel(doc: Doc, lib: Library, file: string): Promise<string | null> {
  if (file.startsWith('project:')) {
    const data = doc.meta[MODEL_PREFIX + file.slice('project:'.length)];
    return typeof data === 'string' ? unpackModel(data).catch(() => null) : null;
  }
  const path = kicadModelPath(file);
  return path ? lib.getModel(path) : null;
}

/** The board with its parts as a STEP file. */
export async function boardStepFile(doc: Doc, engine: StyleEngine, copper: string[], lib: Library, o: { name: string; boxes?: boolean; time?: string }): Promise<StepBoardResult> {
  const files = new Set<string>();
  for (const el of doc.nodes.values()) if (el.type === 'element') for (const m of modelsOf(el).models) files.add(m.file);
  const models = new Map<string, string | null>();
  for (const f of files) models.set(f, await readModel(doc, lib, f));
  return boardStep(doc, engine, { copper, models, ...o });
}
