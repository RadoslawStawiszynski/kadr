// The edit state is a plain, serialisable value. The original pixels are never touched:
// every history entry is a complete description of "source + these parameters".

export type Pt = [number, number];
export type CurveChannel = 'master' | 'r' | 'g' | 'b';
export type Curves = Record<CurveChannel, Pt[]>;

export interface Edit {
  rotate: 0 | 1 | 2 | 3; // clockwise quarter turns
  flipH: boolean;
  flipV: boolean;
  crop: [number, number, number, number]; // normalised x, y, w, h of the oriented image
  exposure: number; // EV
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  mono: 0 | 1 | 2; // none, grayscale, sepia
  monoAmount: number;
  sharpenAmount: number;
  sharpenRadius: number; // per-mille of the long edge
  sharpenThreshold: number; // 8-bit levels
  blur: number; // per-mille of the long edge
  vignetteAmount: number;
  vignetteMidpoint: number;
  vignetteFeather: number;
  curves: Curves;
}

const identityCurve = (): Pt[] => [
  [0, 0],
  [1, 1],
];

export const defaultEdit = (): Edit => ({
  rotate: 0,
  flipH: false,
  flipV: false,
  crop: [0, 0, 1, 1],
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  mono: 0,
  monoAmount: 1,
  sharpenAmount: 0,
  sharpenRadius: 2,
  sharpenThreshold: 0,
  blur: 0,
  vignetteAmount: 0,
  vignetteMidpoint: 0.5,
  vignetteFeather: 0.5,
  curves: { master: identityCurve(), r: identityCurve(), g: identityCurve(), b: identityCurve() },
});

export const cloneEdit = (e: Edit): Edit => structuredClone(e);

/** Flat parameter layout; must match `Params::from_slice` in core/src/pipeline.rs. */
export const PARAM_COUNT = 22;

export function toParams(e: Edit, resizeWidth = 0): Float32Array {
  return Float32Array.from([
    e.rotate,
    e.flipH ? 1 : 0,
    e.flipV ? 1 : 0,
    ...e.crop,
    e.exposure,
    e.contrast,
    e.saturation,
    e.temperature,
    e.tint,
    e.mono,
    e.monoAmount,
    e.sharpenAmount,
    e.sharpenRadius,
    e.sharpenThreshold,
    e.blur,
    e.vignetteAmount,
    e.vignetteMidpoint,
    e.vignetteFeather,
    resizeWidth,
  ]);
}

/** Flat curve layout: for master, R, G, B: `[n, x0, y0, x1, y1, ...]`. */
export function toCurves(e: Edit): Float32Array {
  const out: number[] = [];
  for (const ch of ['master', 'r', 'g', 'b'] as const) {
    const pts = e.curves[ch];
    out.push(pts.length);
    for (const [x, y] of pts) out.push(x, y);
  }
  return Float32Array.from(out);
}

/** Only the geometry of an edit (used for the "before" half of the compare view). */
export function geometryOnly(e: Edit): Edit {
  const d = defaultEdit();
  d.rotate = e.rotate;
  d.flipH = e.flipH;
  d.flipV = e.flipV;
  d.crop = [...e.crop];
  return d;
}

export function geometryKey(e: Edit): string {
  return `${e.rotate}|${+e.flipH}|${+e.flipV}|${e.crop.map((v) => v.toFixed(5)).join(',')}`;
}

export function isCurveIdentity(pts: Pt[]): boolean {
  return pts.length === 2 && pts[0]![0] === 0 && pts[0]![1] === 0 && pts[1]![0] === 1 && pts[1]![1] === 1;
}

export function isDefaultCrop(c: Edit['crop']): boolean {
  return c[0] === 0 && c[1] === 0 && c[2] === 1 && c[3] === 1;
}

/** Output size in pixels for given source dimensions and edit (before any export resize). */
export function outputSize(srcW: number, srcH: number, e: Edit): [number, number] {
  const [w, h] = e.rotate % 2 === 1 ? [srcH, srcW] : [srcW, srcH];
  return [Math.max(1, Math.round(e.crop[2] * w)), Math.max(1, Math.round(e.crop[3] * h))];
}

// ---------------------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------------------

export interface Label {
  key: string; // i18n key
  value?: string; // optional formatted value appended to the label
}

export interface Entry {
  label: Label;
  edit: Edit;
}

/** Linear undo/redo stack of immutable snapshots. Rapid edits of one control are merged. */
export class History {
  entries: Entry[];
  index = 0;
  private lastKey = '';
  private lastTime = 0;
  onChange: () => void = () => {};

  constructor(initial: Edit) {
    this.entries = [{ label: { key: 'h.original' }, edit: initial }];
  }

  get current(): Edit {
    return this.entries[this.index]!.edit;
  }

  get canUndo(): boolean {
    return this.index > 0;
  }

  get canRedo(): boolean {
    return this.index < this.entries.length - 1;
  }

  /** Records a new state. Entries with the same `mergeKey` within `windowMs` replace each other. */
  commit(label: Label, edit: Edit, mergeKey = '', windowMs = 900): void {
    const now = performance.now();
    const merge =
      mergeKey !== '' && mergeKey === this.lastKey && now - this.lastTime < windowMs && this.index > 0;
    this.entries.length = this.index + 1; // drop the redo branch
    if (merge) {
      this.entries[this.index] = { label, edit };
    } else {
      this.entries.push({ label, edit });
      this.index++;
    }
    this.lastKey = mergeKey;
    this.lastTime = now;
    this.onChange();
  }

  /** Ends merging: the next edit of any control starts a new entry. */
  seal(): void {
    this.lastKey = '';
  }

  undo(): boolean {
    if (!this.canUndo) return false;
    this.index--;
    this.seal();
    this.onChange();
    return true;
  }

  redo(): boolean {
    if (!this.canRedo) return false;
    this.index++;
    this.seal();
    this.onChange();
    return true;
  }

  jump(i: number): void {
    if (i < 0 || i >= this.entries.length || i === this.index) return;
    this.index = i;
    this.seal();
    this.onChange();
  }

  reset(initial: Edit): void {
    this.entries = [{ label: { key: 'h.original' }, edit: initial }];
    this.index = 0;
    this.seal();
    this.onChange();
  }
}
