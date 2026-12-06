// Crop rectangle overlay with 8 handles, optional aspect lock, pointer + keyboard control.
// All geometry is computed in oriented-image pixels, exported as normalised 0..1 rects.

import { h } from '../dom';

export type Rect = [number, number, number, number]; // normalised x, y, w, h

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
type Handle = (typeof HANDLES)[number] | 'move';
const MIN = 16; // minimum side in image pixels

export class CropOverlay {
  readonly el: HTMLElement;
  private box: HTMLElement;
  private imgW = 1;
  private imgH = 1;
  private r: Rect = [0, 0, 1, 1];
  private ratio: number | null = null; // w/h in image pixels
  active = false;

  constructor(
    private onChange: (r: Rect) => void,
    private onKey: (k: 'apply' | 'cancel') => void,
  ) {
    this.el = h('div', { class: 'crop-overlay', hidden: true });
    this.box = h('div', { class: 'crop-box', tabindex: 0, role: 'group' });
    this.box.append(h('i', { class: 'g g1' }), h('i', { class: 'g g2' }), h('i', { class: 'g g3' }), h('i', { class: 'g g4' }));
    for (const k of HANDLES) {
      const hd = h('span', { class: `crop-h h-${k}`, 'data-h': k });
      hd.addEventListener('pointerdown', (e) => this.down(e, k));
      this.box.append(hd);
    }
    this.box.addEventListener('pointerdown', (e) => {
      if (e.target === this.box || (e.target as HTMLElement).classList.contains('g')) this.down(e, 'move');
    });
    this.box.addEventListener('keydown', (e) => this.key(e));
    this.el.append(this.box);
  }

  get rect(): Rect {
    return [...this.r];
  }

  setLabel(text: string) {
    this.box.setAttribute('aria-label', text);
  }

  show(rect: Rect, imgW: number, imgH: number) {
    this.imgW = imgW;
    this.imgH = imgH;
    this.r = [...rect];
    this.active = true;
    this.el.hidden = false;
    this.layout();
  }

  hide() {
    this.active = false;
    this.el.hidden = true;
  }

  focus() {
    this.box.focus({ preventScroll: true });
  }

  /** Locks the aspect ratio (w/h in pixels) and fits the largest centred rect of that shape. */
  setRatio(ratio: number | null) {
    this.ratio = ratio;
    if (ratio === null) return;
    const [x, y, w, hh] = this.r;
    const cx = (x + w / 2) * this.imgW;
    const cy = (y + hh / 2) * this.imgH;
    let pw = this.imgW;
    let ph = pw / ratio;
    if (ph > this.imgH) {
      ph = this.imgH;
      pw = ph * ratio;
    }
    // keep roughly the current size if it is smaller
    const curArea = w * this.imgW * hh * this.imgH;
    if (curArea < pw * ph * 0.98) {
      const s = Math.sqrt(curArea / (pw * ph));
      pw *= Math.max(s, 0.25);
      ph *= Math.max(s, 0.25);
    }
    const px = Math.min(this.imgW - pw, Math.max(0, cx - pw / 2));
    const py = Math.min(this.imgH - ph, Math.max(0, cy - ph / 2));
    this.setPx(px, py, pw, ph);
  }

  private setPx(x: number, y: number, w: number, hh: number) {
    this.r = [x / this.imgW, y / this.imgH, w / this.imgW, hh / this.imgH];
    this.layout();
    this.onChange(this.rect);
  }

  private layout() {
    const [x, y, w, hh] = this.r;
    Object.assign(this.box.style, {
      left: `${x * 100}%`,
      top: `${y * 100}%`,
      width: `${w * 100}%`,
      height: `${hh * 100}%`,
    });
  }

  private down(e: PointerEvent, handle: Handle) {
    e.preventDefault();
    e.stopPropagation();
    const frame = this.el.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    const [rx, ry, rw, rh] = this.r;
    const s = { l: rx * this.imgW, t: ry * this.imgH, w: rw * this.imgW, h: rh * this.imgH };
    const pxPerPx = this.imgW / frame.width;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - start.x) * pxPerPx;
      const dy = (ev.clientY - start.y) * pxPerPx;
      if (handle === 'move') {
        const l = Math.min(this.imgW - s.w, Math.max(0, s.l + dx));
        const t = Math.min(this.imgH - s.h, Math.max(0, s.t + dy));
        this.setPx(l, t, s.w, s.h);
        return;
      }
      this.resize(handle, s, dx, dy);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  private resize(handle: Exclude<Handle, 'move'>, s: { l: number; t: number; w: number; h: number }, dx: number, dy: number) {
    let left = s.l;
    let top = s.t;
    let right = s.l + s.w;
    let bottom = s.t + s.h;
    const W = this.imgW;
    const H = this.imgH;
    if (handle.includes('w')) left = Math.min(right - MIN, Math.max(0, left + dx));
    if (handle.includes('e')) right = Math.max(left + MIN, Math.min(W, right + dx));
    if (handle.includes('n')) top = Math.min(bottom - MIN, Math.max(0, top + dy));
    if (handle.includes('s')) bottom = Math.max(top + MIN, Math.min(H, bottom + dy));

    const k = this.ratio;
    if (k !== null) {
      const corner = handle.length === 2;
      let w = right - left;
      let hh = bottom - top;
      if (corner) {
        const west = handle.includes('w');
        const north = handle.includes('n');
        const ax = west ? s.l + s.w : s.l; // the opposite corner stays put
        const ay = north ? s.t + s.h : s.t;
        const wD = west ? ax - (s.l + dx) : s.l + s.w + dx - ax;
        const hD = north ? ay - (s.t + dy) : s.t + s.h + dy - ay;
        const availW = west ? ax : W - ax;
        const availH = north ? ay : H - ay;
        w = Math.max(MIN * k, Math.min(Math.max(wD, hD * k), availW, availH * k));
        hh = w / k;
        left = west ? ax - w : ax;
        right = west ? ax : ax + w;
        top = north ? ay - hh : ay;
        bottom = north ? ay : ay + hh;
      } else if (handle === 'e' || handle === 'w') {
        const cy = s.t + s.h / 2;
        const maxH = 2 * Math.min(cy, H - cy);
        w = Math.max(MIN * k, Math.min(w, maxH * k));
        hh = w / k;
        if (handle === 'w') left = s.l + s.w - w;
        else right = s.l + w;
        top = cy - hh / 2;
        bottom = cy + hh / 2;
      } else {
        const cx = s.l + s.w / 2;
        const maxW = 2 * Math.min(cx, W - cx);
        hh = Math.max(MIN, Math.min(hh, maxW / k));
        w = hh * k;
        if (handle === 'n') top = s.t + s.h - hh;
        else bottom = s.t + hh;
        left = cx - w / 2;
        right = cx + w / 2;
      }
    }
    this.setPx(left, top, right - left, bottom - top);
  }

  private key(e: KeyboardEvent) {
    if (e.key === 'Enter') {
      e.preventDefault();
      this.onKey('apply');
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      this.onKey('cancel');
      return;
    }
    const step = (e.shiftKey ? 0.05 : 0.01) * Math.max(this.imgW, this.imgH);
    const d: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = d[e.key];
    if (!m) return;
    e.preventDefault();
    const [rx, ry, rw, rh] = this.r;
    const s = { l: rx * this.imgW, t: ry * this.imgH, w: rw * this.imgW, h: rh * this.imgH };
    if (e.altKey) this.resize('se', s, m[0], m[1]);
    else this.setPx(Math.min(this.imgW - s.w, Math.max(0, s.l + m[0])), Math.min(this.imgH - s.h, Math.max(0, s.t + m[1])), s.w, s.h);
  }
}
