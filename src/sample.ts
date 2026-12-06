// Procedurally painted sample scene, so the editor can be tried without any photo.

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export async function makeSample(width = 2400, height = 1600): Promise<File> {
  const c = new OffscreenCanvas(width, height);
  const g = c.getContext('2d')!;
  const rand = rng(7);
  const horizon = height * 0.62;

  // Sky
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#151a3a');
  sky.addColorStop(0.35, '#4a3170');
  sky.addColorStop(0.62, '#c0507a');
  sky.addColorStop(0.85, '#f59a5b');
  sky.addColorStop(1, '#ffd08a');
  g.fillStyle = sky;
  g.fillRect(0, 0, width, horizon);

  // Stars
  for (let i = 0; i < 260; i++) {
    const y = rand() * horizon * 0.5;
    g.globalAlpha = (0.25 + rand() * 0.6) * (1 - y / (horizon * 0.5));
    g.fillStyle = '#fff';
    const r = rand() * 1.6 + 0.4;
    g.beginPath();
    g.arc(rand() * width, y, r, 0, 7);
    g.fill();
  }
  g.globalAlpha = 1;

  // Sun and glow
  const sx = width * 0.64;
  const sy = horizon - height * 0.05;
  const glow = g.createRadialGradient(sx, sy, 0, sx, sy, height * 0.55);
  glow.addColorStop(0, 'rgba(255,240,200,0.95)');
  glow.addColorStop(0.12, 'rgba(255,200,130,0.6)');
  glow.addColorStop(0.5, 'rgba(255,140,100,0.18)');
  glow.addColorStop(1, 'rgba(255,120,100,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, width, horizon);
  g.fillStyle = '#fff6dc';
  g.beginPath();
  g.arc(sx, sy, height * 0.035, 0, 7);
  g.fill();

  // Thin clouds
  for (let i = 0; i < 14; i++) {
    const cy = horizon * (0.25 + rand() * 0.55);
    const cw = width * (0.15 + rand() * 0.3);
    const cx = rand() * width;
    const cg = g.createLinearGradient(cx - cw, 0, cx + cw, 0);
    cg.addColorStop(0, 'rgba(255,170,150,0)');
    cg.addColorStop(0.5, 'rgba(255,190,160,0.28)');
    cg.addColorStop(1, 'rgba(255,170,150,0)');
    g.fillStyle = cg;
    g.fillRect(cx - cw, cy, cw * 2, height * 0.012 + rand() * height * 0.012);
  }

  // Ridges, far to near
  const ridge = (base: number, amp: number, color: string, seed: number, trees = false) => {
    const r = rng(seed);
    const phases = [r() * 6, r() * 6, r() * 6, r() * 6];
    const f = (x: number) =>
      base -
      amp *
        (0.5 +
          0.35 * Math.sin(x / width * 5 + phases[0]!) +
          0.2 * Math.sin(x / width * 13 + phases[1]!) +
          0.1 * Math.sin(x / width * 31 + phases[2]!) +
          0.05 * Math.sin(x / width * 77 + phases[3]!));
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, horizon);
    for (let x = 0; x <= width; x += 4) g.lineTo(x, f(x));
    g.lineTo(width, horizon);
    g.closePath();
    g.fill();
    if (trees) {
      for (let x = 0; x < width; x += 9 + r() * 10) {
        const th = height * (0.02 + r() * 0.03);
        const ty = f(x) + 2;
        g.beginPath();
        g.moveTo(x, ty - th);
        g.lineTo(x - th * 0.22, ty);
        g.lineTo(x + th * 0.22, ty);
        g.fill();
      }
    }
  };
  ridge(horizon - height * 0.02, height * 0.2, '#7a4a78', 11);
  ridge(horizon, height * 0.15, '#4d3466', 23);
  ridge(horizon + height * 0.01, height * 0.1, '#2a2147', 37);
  ridge(horizon + height * 0.015, height * 0.07, '#150f2c', 41, true);

  // Lake with reflection of the sky
  const lake = g.createLinearGradient(0, horizon, 0, height);
  lake.addColorStop(0, '#ffb77a');
  lake.addColorStop(0.2, '#c0507a');
  lake.addColorStop(0.65, '#3b2a63');
  lake.addColorStop(1, '#0f0b24');
  g.fillStyle = lake;
  g.fillRect(0, horizon + height * 0.012, width, height - horizon);
  // sun path on water
  const path = g.createLinearGradient(sx - 90, 0, sx + 90, 0);
  path.addColorStop(0, 'rgba(255,220,160,0)');
  path.addColorStop(0.5, 'rgba(255,230,180,0.65)');
  path.addColorStop(1, 'rgba(255,220,160,0)');
  g.fillStyle = path;
  for (let y = horizon + 14; y < height; y += 7 + (y - horizon) / 60) {
    const w = 40 + (y - horizon) * 0.35;
    g.globalAlpha = 0.55 * (1 - (y - horizon) / (height - horizon));
    g.fillRect(sx - w, y, w * 2, 2 + (y - horizon) / 90);
  }
  g.globalAlpha = 1;
  // ripples
  g.strokeStyle = 'rgba(255,255,255,0.08)';
  g.lineWidth = 1.5;
  for (let i = 0; i < 160; i++) {
    const y = horizon + 20 + rand() * (height - horizon - 20);
    const x = rand() * width;
    const l = 20 + rand() * 80 * (1 + (y - horizon) / 200);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + l, y);
    g.stroke();
  }

  // Grain, so sharpen/blur have something to chew on
  const img = g.getImageData(0, 0, width, height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 9;
    d[i] = d[i]! + n;
    d[i + 1] = d[i + 1]! + n;
    d[i + 2] = d[i + 2]! + n;
  }
  g.putImageData(img, 0, 0);

  const blob = await c.convertToBlob({ type: 'image/png' });
  return new File([blob], 'kadr-przyklad.png', { type: 'image/png' });
}
