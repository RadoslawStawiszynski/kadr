// Messages exchanged between the UI thread and the engine worker.

export type Kind = 'after' | 'before';

export interface RenderJob {
  id: number;
  kind: Kind;
  params: Float32Array;
  curves: Float32Array;
}

export type ToWorker =
  | { type: 'load'; id: number; file: Blob; proxyMax: number }
  | ({ type: 'render' } & RenderJob)
  | { type: 'thumbs'; id: number; jobs: { params: Float32Array; curves: Float32Array }[] }
  | {
      type: 'export';
      id: number;
      params: Float32Array;
      curves: Float32Array;
      mime: 'image/png' | 'image/jpeg' | 'image/webp';
      quality: number;
    }
  | { type: 'close' };

export type FromWorker =
  | { type: 'ready' }
  | { type: 'loaded'; id: number; width: number; height: number; proxyWidth: number; proxyHeight: number }
  | { type: 'frame'; id: number; kind: Kind; bitmap: ImageBitmap; hist: Uint32Array }
  | { type: 'thumbs'; id: number; bitmaps: ImageBitmap[] }
  | { type: 'progress'; id: number; stage: 'render' | 'encode' }
  | { type: 'exported'; id: number; blob: Blob; width: number; height: number; ms: number }
  | { type: 'error'; id: number; message: string };
