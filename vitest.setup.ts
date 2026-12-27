// Load the WebAssembly geometry engine once for all tests.
import { loadNativeClipperLibInstanceAsync, NativeClipperLibRequestedFormat } from 'js-angusj-clipper';
import { afterEach } from 'vitest';
import { setClipper } from './packages/core/src/clip.ts';

setClipper(await loadNativeClipperLibInstanceAsync(NativeClipperLibRequestedFormat.WasmOnly));

// A file of long tests that never wait for anything keeps its worker from answering Vitest, which then reports
// "Timeout calling onTaskUpdate" after a minute although every test passed. Let it answer between tests.
afterEach(() => new Promise<void>((done) => setTimeout(done, 0)));
