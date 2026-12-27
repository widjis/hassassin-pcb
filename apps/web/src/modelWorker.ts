/** Triangles of 3D models in a Web Worker (docs/09, K13): a large model takes seconds, the editor must not wait. */
import { meshStep, type StepMesh } from '@hassassin/fab';

export type ModelRequest = { id: number; text: string };
export type ModelReply = { id: number; mesh?: StepMesh; error?: string };

self.onmessage = (e: MessageEvent<ModelRequest>) => {
  const post = (m: ModelReply, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
  try {
    const mesh = meshStep(e.data.text);
    post({ id: e.data.id, mesh }, mesh.parts.map((p) => p.positions.buffer));
  } catch (err) {
    post({ id: e.data.id, error: (err as Error).message });
  }
};
