// Promise-friendly wrapper around the engine worker.

import type { FromWorker, Kind, ToWorker } from './protocol';

export interface FrameResult {
  kind: Kind;
  bitmap: ImageBitmap;
  hist: Uint32Array;
}

export class EngineClient {
  private worker: Worker;
  private nextId = 1;
  private waiting = new Map<number, { resolve: (m: FromWorker) => void; reject: (e: Error) => void }>();
  onFrame: (id: number, f: FrameResult) => void = () => {};
  onProgress: (stage: 'render' | 'encode') => void = () => {};
  readonly ready: Promise<void>;

  constructor() {
    this.worker = new Worker(new URL('./worker/engine.worker.ts', import.meta.url), { type: 'module' });
    this.ready = new Promise((resolve, reject) => {
      this.worker.addEventListener('error', (e) => reject(new Error(e.message || 'worker failed')));
      this.waiting.set(0, { resolve: () => resolve(), reject });
    });
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.handle(e.data);
  }

  private handle(m: FromWorker) {
    switch (m.type) {
      case 'ready':
        this.waiting.get(0)?.resolve(m);
        this.waiting.delete(0);
        return;
      case 'frame':
        this.onFrame(m.id, { kind: m.kind, bitmap: m.bitmap, hist: m.hist });
        return;
      case 'progress':
        this.onProgress(m.stage);
        return;
      case 'error': {
        const w = this.waiting.get(m.id);
        this.waiting.delete(m.id);
        if (w) w.reject(new Error(m.message));
        else console.error('worker error', m.message);
        return;
      }
      default: {
        const w = this.waiting.get(m.id);
        this.waiting.delete(m.id);
        w?.resolve(m);
      }
    }
  }

  private request<T extends FromWorker['type']>(msg: Omit<ToWorker, 'id'> & { id: number }, transfer: Transferable[] = []) {
    return new Promise<Extract<FromWorker, { type: T }>>((resolve, reject) => {
      this.waiting.set(msg.id, { resolve: resolve as (m: FromWorker) => void, reject });
      this.worker.postMessage(msg, transfer);
    });
  }

  id(): number {
    return this.nextId++;
  }

  async load(file: Blob, proxyMax: number) {
    await this.ready;
    return this.request<'loaded'>({ type: 'load', id: this.id(), file, proxyMax } as ToWorker & { id: number });
  }

  /** Fire-and-forget: the result arrives through `onFrame`. */
  render(kind: Kind, params: Float32Array, curves: Float32Array): number {
    const id = this.id();
    this.worker.postMessage({ type: 'render', id, kind, params, curves } satisfies ToWorker);
    return id;
  }

  async thumbs(jobs: { params: Float32Array; curves: Float32Array }[]) {
    const r = await this.request<'thumbs'>({ type: 'thumbs', id: this.id(), jobs } as ToWorker & { id: number });
    return r.bitmaps;
  }

  export(params: Float32Array, curves: Float32Array, mime: 'image/png' | 'image/jpeg' | 'image/webp', quality: number) {
    return this.request<'exported'>({ type: 'export', id: this.id(), params, curves, mime, quality } as ToWorker & { id: number });
  }
}
