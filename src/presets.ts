// Six original looks. Each preset only touches colour/tone/detail/effects: geometry is kept.

import { cloneEdit, defaultEdit, type Edit } from './edit';

export interface Preset {
  id: string;
  apply: (base: Edit) => Edit;
}

function look(base: Edit, f: (e: Edit) => void): Edit {
  const d = defaultEdit();
  const e = cloneEdit(d);
  // Keep geometry, reset everything else, then apply the look.
  e.rotate = base.rotate;
  e.flipH = base.flipH;
  e.flipV = base.flipV;
  e.crop = [...base.crop];
  f(e);
  return e;
}

export const PRESETS: Preset[] = [
  {
    id: 'golden',
    apply: (b) =>
      look(b, (e) => {
        e.temperature = 0.38;
        e.tint = 0.06;
        e.exposure = 0.12;
        e.contrast = 0.1;
        e.saturation = 0.18;
        e.vignetteAmount = -0.28;
        e.curves.master = [[0, 0.02], [0.5, 0.54], [1, 1]];
      }),
  },
  {
    id: 'dawn',
    apply: (b) =>
      look(b, (e) => {
        e.temperature = -0.32;
        e.tint = -0.04;
        e.exposure = -0.05;
        e.contrast = 0.14;
        e.saturation = -0.08;
        e.vignetteAmount = -0.18;
        e.curves.b = [[0, 0.04], [1, 1]];
        e.curves.master = [[0, 0], [0.25, 0.22], [0.75, 0.8], [1, 1]];
      }),
  },
  {
    id: 'noir',
    apply: (b) =>
      look(b, (e) => {
        e.mono = 1;
        e.monoAmount = 1;
        e.contrast = 0.38;
        e.exposure = -0.1;
        e.sharpenAmount = 0.7;
        e.vignetteAmount = -0.55;
        e.curves.master = [[0, 0], [0.22, 0.14], [0.78, 0.86], [1, 1]];
      }),
  },
  {
    id: 'film',
    apply: (b) =>
      look(b, (e) => {
        e.temperature = 0.12;
        e.tint = 0.1;
        e.saturation = -0.16;
        e.contrast = -0.06;
        e.vignetteAmount = -0.22;
        e.curves.master = [[0, 0.09], [0.5, 0.5], [1, 0.95]];
        e.curves.g = [[0, 0.02], [1, 0.98]];
        e.curves.b = [[0, 0.06], [1, 0.9]];
      }),
  },
  {
    id: 'archive',
    apply: (b) =>
      look(b, (e) => {
        e.mono = 2;
        e.monoAmount = 0.85;
        e.contrast = 0.12;
        e.sharpenAmount = 0.3;
        e.vignetteAmount = -0.4;
        e.curves.master = [[0, 0.04], [1, 0.97]];
      }),
  },
  {
    id: 'vivid',
    apply: (b) =>
      look(b, (e) => {
        e.saturation = 0.42;
        e.contrast = 0.2;
        e.exposure = 0.05;
        e.sharpenAmount = 0.75;
        e.curves.master = [[0, 0], [0.25, 0.2], [0.75, 0.82], [1, 1]];
      }),
  },
];
