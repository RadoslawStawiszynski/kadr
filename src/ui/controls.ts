// Right-hand control panel: presets, sliders, curves, geometry. Rebuilt on language change.

import { h, icons } from '../dom';
import type { CurveChannel, Edit, Pt } from '../edit';
import { t, type I18nKey } from '../i18n';
import { PRESETS } from '../presets';
import { CurveEditor } from './curves';

export type SliderKey =
  | 'exposure' | 'contrast' | 'saturation' | 'temperature' | 'tint' | 'monoAmount'
  | 'sharpenAmount' | 'sharpenRadius' | 'sharpenThreshold' | 'blur'
  | 'vignetteAmount' | 'vignetteMidpoint' | 'vignetteFeather';

interface Def { key: SliderKey; min: number; max: number; step: number; def: number; fmt: (v: number) => string }
const pct = (v: number) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
const DEFS: Record<SliderKey, Def> = {
  exposure: { key: 'exposure', min: -3, max: 3, step: 0.01, def: 0, fmt: (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV` },
  contrast: { key: 'contrast', min: -1, max: 1, step: 0.01, def: 0, fmt: pct },
  saturation: { key: 'saturation', min: -1, max: 1, step: 0.01, def: 0, fmt: pct },
  temperature: { key: 'temperature', min: -1, max: 1, step: 0.01, def: 0, fmt: pct },
  tint: { key: 'tint', min: -1, max: 1, step: 0.01, def: 0, fmt: pct },
  monoAmount: { key: 'monoAmount', min: 0, max: 1, step: 0.01, def: 1, fmt: (v) => `${Math.round(v * 100)}%` },
  sharpenAmount: { key: 'sharpenAmount', min: 0, max: 3, step: 0.01, def: 0, fmt: (v) => `${Math.round(v * 100)}%` },
  sharpenRadius: { key: 'sharpenRadius', min: 0.5, max: 10, step: 0.1, def: 2, fmt: (v) => `${(v / 10).toFixed(2)}%` },
  sharpenThreshold: { key: 'sharpenThreshold', min: 0, max: 20, step: 0.5, def: 0, fmt: (v) => v.toFixed(1) },
  blur: { key: 'blur', min: 0, max: 30, step: 0.1, def: 0, fmt: (v) => `${(v / 10).toFixed(2)}%` },
  vignetteAmount: { key: 'vignetteAmount', min: -1, max: 1, step: 0.01, def: 0, fmt: pct },
  vignetteMidpoint: { key: 'vignetteMidpoint', min: 0, max: 1, step: 0.01, def: 0.5, fmt: (v) => `${Math.round(v * 100)}%` },
  vignetteFeather: { key: 'vignetteFeather', min: 0.05, max: 1, step: 0.01, def: 0.5, fmt: (v) => `${Math.round(v * 100)}%` },
};

export const formatSlider = (k: SliderKey, v: number) => DEFS[k].fmt(v);

export interface Hooks {
  slider(key: SliderKey, value: number, final: boolean): void;
  sliderSeal(): void;
  mono(m: 0 | 1 | 2): void;
  preset(id: string): void;
  curve(ch: CurveChannel, pts: Pt[], final: boolean): void;
  rotate(dir: 1 | -1): void;
  flip(axis: 'h' | 'v'): void;
  cropStart(ratio: 'free' | 'orig' | number): void;
  cropReset(): void;
}

const ASPECTS: [string, number][] = [['1:1', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['3:2', 3 / 2], ['2:3', 2 / 3], ['16:9', 16 / 9], ['9:16', 9 / 16], ['4:5', 4 / 5]];

export class Controls {
  readonly el = h('div', { class: 'controls' });
  private inputs = new Map<SliderKey, { input: HTMLInputElement; out: HTMLElement; row: HTMLElement }>();
  private monoBtns: HTMLButtonElement[] = [];
  private curves!: CurveEditor;
  private thumbs: HTMLCanvasElement[] = [];
  private cropResetBtn!: HTMLButtonElement;
  private open = new Set(['s.presets', 's.light', 's.color']);
  private last: Edit | null = null;
  private thumbBitmaps: ImageBitmap[] = [];

  constructor(private hooks: Hooks) {
    this.build();
  }

  private section(key: I18nKey, ...body: HTMLElement[]) {
    const d = h('details', { class: 'sec' }, h('summary', {}, h('span', {}, t(key)), h('span', { class: 'chev', 'aria-hidden': 'true' })), h('div', { class: 'sec-body' }, ...body));
    (d.querySelector('.chev') as HTMLElement).innerHTML = icons.chevron;
    d.open = this.open.has(key);
    d.addEventListener('toggle', () => (d.open ? this.open.add(key) : this.open.delete(key)));
    return d;
  }

  private slider(key: SliderKey) {
    const d = DEFS[key];
    const id = `sl-${key}`;
    const label = h('label', { for: id, title: t('p.reset') }, t(`p.${key}` as I18nKey));
    const out = h('output', { for: id, class: 'val' }, d.fmt(d.def));
    const input = h('input', { type: 'range', id, min: d.min, max: d.max, step: d.step, value: d.def });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      out.textContent = d.fmt(v);
      input.setAttribute('aria-valuetext', d.fmt(v));
      this.hooks.slider(key, v, false);
    });
    input.addEventListener('change', () => this.hooks.sliderSeal());
    label.addEventListener('dblclick', () => { this.hooks.slider(key, d.def, true); this.hooks.sliderSeal(); });
    const row = h('div', { class: 'slider' }, h('div', { class: 'slider-head' }, label, out), input);
    this.inputs.set(key, { input, out, row });
    return row;
  }

  private build() {
    this.el.replaceChildren();
    this.inputs.clear();
    this.monoBtns = [];
    this.thumbs = [];

    const presets = h('div', { class: 'presets' });
    for (const p of PRESETS) {
      const cv = h('canvas', { width: 100, height: 70, 'aria-hidden': 'true' });
      this.thumbs.push(cv);
      const b = h('button', { type: 'button', class: 'preset' }, cv, h('span', {}, t(`pr.${p.id}` as I18nKey)));
      b.addEventListener('click', () => this.hooks.preset(p.id));
      presets.append(b);
    }

    const mono = h('div', { class: 'seg', role: 'group', 'aria-label': t('m.label') });
    (['m.none', 'm.gray', 'm.sepia'] as const).forEach((k, i) => {
      const b = h('button', { type: 'button', class: 'seg-btn' }, t(k));
      b.addEventListener('click', () => this.hooks.mono(i as 0 | 1 | 2));
      this.monoBtns.push(b);
      mono.append(b);
    });

    this.curves = new CurveEditor({
      labels: { master: t('cv.master'), r: t('cv.r'), g: t('cv.g'), b: t('cv.b') },
      resetLabel: t('cv.reset'),
      hint: t('cv.hint'),
      onChange: (ch, pts, fin) => this.hooks.curve(ch, pts, fin),
    });

    const iconBtn = (icon: string, key: I18nKey, fn: () => void) => {
      const b = h('button', { type: 'button', class: 'btn icon', title: t(key), 'aria-label': t(key) });
      b.innerHTML = icon;
      b.addEventListener('click', fn);
      return b;
    };
    const aspects = h('div', { class: 'chips', role: 'group', 'aria-label': t('g.aspect') });
    const chip = (label: string, r: 'free' | 'orig' | number) => {
      const b = h('button', { type: 'button', class: 'chip' }, label);
      b.addEventListener('click', () => this.hooks.cropStart(r));
      aspects.append(b);
    };
    chip(t('g.free'), 'free');
    chip(t('g.orig'), 'orig');
    ASPECTS.forEach(([l, r]) => chip(l, r));
    this.cropResetBtn = h('button', { type: 'button', class: 'btn small ghost' }, t('g.cropReset'));
    this.cropResetBtn.addEventListener('click', () => this.hooks.cropReset());

    this.el.append(
      this.section('s.presets', presets),
      this.section('s.light', this.slider('exposure'), this.slider('contrast')),
      this.section('s.color', this.slider('temperature'), this.slider('tint'), this.slider('saturation'), h('div', { class: 'field-label' }, t('m.label')), mono, this.slider('monoAmount')),
      this.section('s.curves', this.curves.el),
      this.section('s.detail', this.slider('sharpenAmount'), this.slider('sharpenRadius'), this.slider('sharpenThreshold'), this.slider('blur')),
      this.section('s.effects', this.slider('vignetteAmount'), this.slider('vignetteMidpoint'), this.slider('vignetteFeather')),
      this.section('s.geometry', h('div', { class: 'btn-row' }, iconBtn(icons.rotL, 'g.rotL', () => this.hooks.rotate(-1)), iconBtn(icons.rotR, 'g.rotR', () => this.hooks.rotate(1)), iconBtn(icons.flipH, 'g.flipH', () => this.hooks.flip('h')), iconBtn(icons.flipV, 'g.flipV', () => this.hooks.flip('v'))), h('div', { class: 'field-label' }, t('g.crop') + ' · ' + t('g.aspect')), aspects, this.cropResetBtn),
      h('p', { class: 'muted tiny' }, t('p.reset')),
    );
    for (const [i, b] of this.thumbBitmaps.entries()) this.paintThumb(i, b);
    if (this.last) this.update(this.last);
  }

  rebuild() { this.build(); }

  private paintThumb(i: number, bmp: ImageBitmap) {
    const cv = this.thumbs[i];
    if (!cv) return;
    const g = cv.getContext('2d')!;
    const s = Math.max(cv.width / bmp.width, cv.height / bmp.height);
    g.drawImage(bmp, (cv.width - bmp.width * s) / 2, (cv.height - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
  }

  setThumbs(b: ImageBitmap[]) {
    this.thumbBitmaps = b;
    b.forEach((x, i) => this.paintThumb(i, x));
  }

  update(e: Edit) {
    this.last = e;
    for (const [k, c] of this.inputs) {
      const v = e[k];
      if (Number(c.input.value) !== v) c.input.value = String(v);
      c.out.textContent = DEFS[k].fmt(v);
      c.input.classList.toggle('changed', v !== DEFS[k].def);
    }
    this.monoBtns.forEach((b, i) => { b.classList.toggle('active', e.mono === i); b.setAttribute('aria-pressed', String(e.mono === i)); });
    this.inputs.get('monoAmount')!.row.hidden = e.mono === 0;
    this.curves.setCurves(e.curves);
    this.cropResetBtn.disabled = e.crop[2] === 1 && e.crop[3] === 1 && e.crop[0] === 0 && e.crop[1] === 0;
  }
}
