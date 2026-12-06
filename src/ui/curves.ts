// Interactive tone-curve editor (SVG). Interpolation mirrors core/src/curves.rs so the drawn
// curve is the curve that gets applied.

import { h } from '../dom';
import type { CurveChannel, Curves, Pt } from '../edit';
import { isCurveIdentity } from '../edit';

const SIZE = 220;
const PAD = 8;
const INNER = SIZE - PAD * 2;
const COLORS: Record<CurveChannel, string> = { master: '#e8e8ee', r: '#ff6b63', g: '#5fd47f', b: '#5da2ff' };

/** Monotone cubic Hermite (Fritsch-Carlson), same maths as the Rust side. */
export function sampleCurve(pts: Pt[], n = 96): Pt[] {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  const k = p.length;
  const delta: number[] = [];
  for (let i = 0; i < k - 1; i++) delta.push((p[i + 1]![1] - p[i]![1]) / (p[i + 1]![0] - p[i]![0]));
  const m = new Array<number>(k).fill(0);
  m[0] = delta[0]!;
  m[k - 1] = delta[k - 2]!;
  for (let i = 1; i < k - 1; i++) m[i] = delta[i - 1]! * delta[i]! <= 0 ? 0 : (delta[i - 1]! + delta[i]!) / 2;
  for (let i = 0; i < k - 1; i++) {
    if (delta[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / delta[i]!;
    const b = m[i + 1]! / delta[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      m[i] = tau * a * delta[i]!;
      m[i + 1] = tau * b * delta[i]!;
    }
  }
  const out: Pt[] = [];
  for (let j = 0; j <= n; j++) {
    const x = j / n;
    let y: number;
    if (x <= p[0]![0]) y = p[0]![1];
    else if (x >= p[k - 1]![0]) y = p[k - 1]![1];
    else {
      let i = 0;
      while (p[i + 1]![0] <= x) i++;
      const hh = p[i + 1]![0] - p[i]![0];
      const t = (x - p[i]![0]) / hh;
      const t2 = t * t;
      const t3 = t2 * t;
      y =
        (2 * t3 - 3 * t2 + 1) * p[i]![1] +
        (t3 - 2 * t2 + t) * hh * m[i]! +
        (-2 * t3 + 3 * t2) * p[i + 1]![1] +
        (t3 - t2) * hh * m[i + 1]!;
    }
    out.push([x, Math.min(1, Math.max(0, y))]);
  }
  return out;
}

export interface CurveEditorOpts {
  labels: Record<CurveChannel, string>;
  resetLabel: string;
  hint: string;
  onChange: (ch: CurveChannel, pts: Pt[], final: boolean) => void;
}

export class CurveEditor {
  readonly el: HTMLElement;
  private svg: SVGSVGElement;
  private channel: CurveChannel = 'master';
  private curves: Curves | null = null;
  private tabs = new Map<CurveChannel, HTMLButtonElement>();
  private resetBtn: HTMLButtonElement;
  private selected = -1;

  constructor(private opts: CurveEditorOpts) {
    this.el = h('div', { class: 'curve-editor' });
    const tabs = h('div', { class: 'seg', role: 'tablist' });
    for (const ch of ['master', 'r', 'g', 'b'] as const) {
      const b = h('button', { type: 'button', role: 'tab', class: `seg-btn ch-${ch}`, 'data-ch': ch }, opts.labels[ch]);
      b.addEventListener('click', () => {
        this.channel = ch;
        this.selected = -1;
        this.draw();
      });
      this.tabs.set(ch, b);
      tabs.append(b);
    }
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`);
    this.svg.setAttribute('class', 'curve-svg');
    this.svg.setAttribute('role', 'application');
    this.svg.setAttribute('aria-label', opts.hint);
    this.svg.addEventListener('pointerdown', (e) => this.onBackgroundDown(e));
    this.resetBtn = h('button', { type: 'button', class: 'btn small ghost' }, opts.resetLabel);
    this.resetBtn.addEventListener('click', () => {
      this.opts.onChange(this.channel, [[0, 0], [1, 1]], true);
    });
    const foot = h('div', { class: 'curve-foot' }, h('span', { class: 'muted' }, opts.hint), this.resetBtn);
    this.el.append(tabs, this.svg, foot);
  }

  private pts(): Pt[] {
    return this.curves ? this.curves[this.channel] : [[0, 0], [1, 1]];
  }

  setCurves(c: Curves) {
    this.curves = c;
    this.draw();
  }

  private toSvg(p: Pt): [number, number] {
    return [PAD + p[0] * INNER, PAD + (1 - p[1]) * INNER];
  }

  private fromEvent(e: PointerEvent): Pt {
    const r = this.svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * SIZE;
    const y = ((e.clientY - r.top) / r.height) * SIZE;
    return [Math.min(1, Math.max(0, (x - PAD) / INNER)), Math.min(1, Math.max(0, 1 - (y - PAD) / INNER))];
  }

  private onBackgroundDown(e: PointerEvent) {
    if ((e.target as Element).classList.contains('pt')) return;
    const [x, y] = this.fromEvent(e);
    const pts = this.pts().map((p) => [...p] as Pt);
    pts.push([x, y]);
    pts.sort((a, b) => a[0] - b[0]);
    const idx = pts.findIndex((p) => p[0] === x && p[1] === y);
    this.selected = idx;
    this.opts.onChange(this.channel, pts, false);
    this.startDrag(e, idx, pts);
  }

  private startDrag(e: PointerEvent, idx: number, pts: Pt[]) {
    e.preventDefault();
    const move = (ev: PointerEvent) => {
      const [x, y] = this.fromEvent(ev);
      const last = pts.length - 1;
      const lo = idx === 0 ? 0 : pts[idx - 1]![0] + 0.01;
      const hi = idx === last ? 1 : pts[idx + 1]![0] - 0.01;
      const nx = idx === 0 ? 0 : idx === last ? 1 : Math.min(hi, Math.max(lo, x));
      pts[idx] = [nx, y];
      this.opts.onChange(this.channel, pts.map((p) => [...p] as Pt), false);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      this.opts.onChange(this.channel, pts.map((p) => [...p] as Pt), true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  private nudge(idx: number, dx: number, dy: number) {
    const pts = this.pts().map((p) => [...p] as Pt);
    const last = pts.length - 1;
    const p = pts[idx]!;
    const lo = idx === 0 ? 0 : pts[idx - 1]![0] + 0.01;
    const hi = idx === last ? 1 : pts[idx + 1]![0] - 0.01;
    p[0] = idx === 0 || idx === last ? p[0] : Math.min(hi, Math.max(lo, p[0] + dx));
    p[1] = Math.min(1, Math.max(0, p[1] + dy));
    this.opts.onChange(this.channel, pts, true);
  }

  private draw() {
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag: string, attrs: Record<string, string | number>) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
      return el;
    };
    this.svg.replaceChildren();
    this.svg.append(mk('rect', { x: PAD, y: PAD, width: INNER, height: INNER, class: 'curve-bg' }));
    for (let i = 1; i < 4; i++) {
      const o = PAD + (INNER * i) / 4;
      this.svg.append(mk('path', { d: `M${o} ${PAD}V${PAD + INNER}M${PAD} ${o}H${PAD + INNER}`, class: 'curve-grid' }));
    }
    this.svg.append(mk('path', { d: `M${PAD} ${PAD + INNER}L${PAD + INNER} ${PAD}`, class: 'curve-diag' }));
    const pts = this.pts();
    const d = sampleCurve(pts)
      .map((p, i) => {
        const [x, y] = this.toSvg(p);
        return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join('');
    this.svg.append(mk('path', { d, class: 'curve-line', stroke: COLORS[this.channel] }));
    pts.forEach((p, i) => {
      const [cx, cy] = this.toSvg(p);
      const c = mk('circle', {
        cx,
        cy,
        r: i === this.selected ? 6 : 5,
        class: 'pt',
        fill: COLORS[this.channel],
        tabindex: 0,
        role: 'slider',
        'aria-label': `${this.opts.labels[this.channel]} ${i + 1}`,
        'aria-valuetext': `${Math.round(p[0] * 255)} → ${Math.round(p[1] * 255)}`,
      });
      c.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.selected = i;
        this.startDrag(e as PointerEvent, i, pts.map((q) => [...q] as Pt));
      });
      c.addEventListener('dblclick', () => this.remove(i));
      c.addEventListener('focus', () => (this.selected = i));
      c.addEventListener('keydown', (e) => {
        const ev = e as KeyboardEvent;
        const s = ev.shiftKey ? 0.05 : 0.01;
        const map: Record<string, [number, number]> = {
          ArrowLeft: [-s, 0],
          ArrowRight: [s, 0],
          ArrowUp: [0, s],
          ArrowDown: [0, -s],
        };
        const m = map[ev.key];
        if (m) {
          ev.preventDefault();
          this.nudge(i, m[0], m[1]);
        } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
          ev.preventDefault();
          this.remove(i);
        }
      });
      this.svg.append(c);
    });
    for (const [ch, b] of this.tabs) {
      b.setAttribute('aria-selected', String(ch === this.channel));
      b.classList.toggle('active', ch === this.channel);
      const c = this.curves?.[ch];
      b.classList.toggle('edited', !!c && !isCurveIdentity(c));
    }
    this.resetBtn.disabled = isCurveIdentity(pts);
  }

  private remove(i: number) {
    const pts = this.pts();
    if (i === 0 || i === pts.length - 1) return;
    const next = pts.filter((_, j) => j !== i).map((p) => [...p] as Pt);
    this.selected = -1;
    this.opts.onChange(this.channel, next, true);
  }
}
