// Live RGB + luma histogram drawn from the 1024-bin array computed in WASM.

export class HistogramView {
  private ctx: CanvasRenderingContext2D;
  private last: Uint32Array | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    const c = canvas.getContext('2d');
    if (!c) throw new Error('2D context unavailable');
    this.ctx = c;
  }

  draw(hist?: Uint32Array) {
    if (hist) this.last = hist;
    const data = this.last;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = this.canvas.clientWidth || 280;
    const ch = this.canvas.clientHeight || 90;
    if (this.canvas.width !== Math.round(cw * dpr)) {
      this.canvas.width = Math.round(cw * dpr);
      this.canvas.height = Math.round(ch * dpr);
    }
    const g = this.ctx;
    const W = this.canvas.width;
    const H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.04)';
    for (let i = 1; i < 4; i++) g.fillRect(Math.round((W * i) / 4), 0, 1, H);
    if (!data) return;
    // Scale to the tallest non-clipped bin so a spike at 0/255 does not flatten the rest.
    let max = 1;
    for (let c = 0; c < 4; c++) for (let i = 1; i < 255; i++) max = Math.max(max, data[c * 256 + i]!);
    const colors = ['rgba(255,80,70,0.55)', 'rgba(70,220,110,0.55)', 'rgba(70,140,255,0.55)'];
    g.globalCompositeOperation = 'screen';
    for (let c = 0; c < 3; c++) {
      g.fillStyle = colors[c]!;
      g.beginPath();
      g.moveTo(0, H);
      for (let i = 0; i < 256; i++) {
        const v = Math.min(1, Math.sqrt(data[c * 256 + i]! / max));
        g.lineTo((i / 255) * W, H - v * (H - 2));
      }
      g.lineTo(W, H);
      g.closePath();
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = Math.max(1, dpr);
    g.beginPath();
    for (let i = 0; i < 256; i++) {
      const v = Math.min(1, Math.sqrt(data[768 + i]! / max));
      const x = (i / 255) * W;
      const y = H - v * (H - 2);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
}
