// All pixel work happens here, off the UI thread.
// The worker owns two engines: the full-resolution source (used for export only) and a
// screen-resolution proxy (used for live preview and the histogram).

import init, { Engine, param_count } from '../wasm/kadr_core.js';
import type { FromWorker, ToWorker } from '../protocol';

const ctx = self as unknown as {
  postMessage(msg: FromWorker, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};

let full: Engine | null = null;
let proxy: Engine | null = null;
let thumb: Engine | null = null;
let pendingRender: Extract<ToWorker, { type: 'render' }> | null = null;
let renderScheduled = false;

const post = (msg: FromWorker, transfer: Transferable[] = []) => ctx.postMessage(msg, transfer);

async function decode(file: Blob): Promise<{ width: number; height: number; rgba: Uint8Array }> {
  // createImageBitmap applies the EXIF orientation by default, so the pixels we keep are upright.
  const bmp = await createImageBitmap(file);
  const canvas = new OffscreenCanvas(bmp.width, bmp.height);
  const c = canvas.getContext('2d', { willReadFrequently: true });
  if (!c) throw new Error('2D context unavailable');
  c.drawImage(bmp, 0, 0);
  const { width, height } = bmp;
  bmp.close();
  const data = c.getImageData(0, 0, width, height).data;
  return { width, height, rgba: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

async function load(msg: Extract<ToWorker, { type: 'load' }>) {
  full?.free();
  proxy?.free();
  thumb?.free();
  full = proxy = thumb = null;
  const { width, height, rgba } = await decode(msg.file);
  full = new Engine(width, height, rgba); // copies into WASM memory; the JS copy is now garbage
  proxy = full.proxy(msg.proxyMax);
  thumb = proxy.proxy(200);
  post({
    type: 'loaded',
    id: msg.id,
    width,
    height,
    proxyWidth: proxy.width,
    proxyHeight: proxy.height,
  });
}

async function frameToBitmap(rgba: Uint8Array, w: number, h: number): Promise<ImageBitmap> {
  const data = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength) as Uint8ClampedArray<ArrayBuffer>;
  return createImageBitmap(new ImageData(data, w, h));
}

async function runRender() {
  renderScheduled = false;
  const job = pendingRender;
  pendingRender = null;
  if (!job || !proxy) return;
  try {
    const f = proxy.render(job.params, job.curves);
    const hist = f.histogram();
    const bitmap = await frameToBitmap(f.rgba(), f.width, f.height);
    f.free();
    post({ type: 'frame', id: job.id, kind: job.kind, bitmap, hist: Uint32Array.from(hist) }, [bitmap]);
  } catch (e) {
    post({ type: 'error', id: job.id, message: String(e) });
  }
}

async function doExport(msg: Extract<ToWorker, { type: 'export' }>) {
  if (!full) throw new Error('no image loaded');
  const t0 = performance.now();
  post({ type: 'progress', id: msg.id, stage: 'render' });
  await new Promise((r) => setTimeout(r, 0)); // let the progress message out before blocking
  const f = full.render(msg.params, msg.curves);
  const { width, height } = f;
  if (msg.mime === 'image/jpeg') f.flatten_on_white(); // JPEG has no alpha
  const rgba = f.rgba();
  f.free();
  post({ type: 'progress', id: msg.id, stage: 'encode' });
  await new Promise((r) => setTimeout(r, 0));
  const canvas = new OffscreenCanvas(width, height);
  const c = canvas.getContext('2d');
  if (!c) throw new Error('2D context unavailable');
  c.putImageData(
    new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength) as Uint8ClampedArray<ArrayBuffer>, width, height),
    0,
    0,
  );
  // Re-encoding from raw pixels is what drops EXIF/XMP/IPTC: only pixel data reaches the encoder.
  const blob = await canvas.convertToBlob({ type: msg.mime, quality: msg.quality });
  post({ type: 'exported', id: msg.id, blob, width, height, ms: performance.now() - t0 });
}

ctx.onmessage = (e) => {
  const msg = e.data;
  switch (msg.type) {
    case 'load':
      load(msg).catch((err) => post({ type: 'error', id: msg.id, message: String(err) }));
      break;
    case 'render':
      pendingRender = msg; // latest wins: stale jobs queued behind a slow render are dropped
      if (!renderScheduled) {
        renderScheduled = true;
        setTimeout(() => void runRender(), 0);
      }
      break;
    case 'thumbs':
      void (async () => {
        try {
          if (!thumb) return;
          const bitmaps: ImageBitmap[] = [];
          for (const j of msg.jobs) {
            const f = thumb.render(j.params, j.curves);
            bitmaps.push(await frameToBitmap(f.rgba(), f.width, f.height));
            f.free();
          }
          post({ type: 'thumbs', id: msg.id, bitmaps }, bitmaps);
        } catch (err) {
          post({ type: 'error', id: msg.id, message: String(err) });
        }
      })();
      break;
    case 'export':
      doExport(msg).catch((err) => post({ type: 'error', id: msg.id, message: String(err) }));
      break;
    case 'close':
      full?.free();
      proxy?.free();
      thumb?.free();
      full = proxy = thumb = null;
      break;
  }
};

init().then(() => {
  if (param_count() !== 22) throw new Error('parameter layout mismatch between TS and Rust');
  post({ type: 'ready' });
});
