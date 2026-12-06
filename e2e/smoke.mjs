// Headless browser smoke test: loads generated images, edits, exports, verifies the result.
// Usage: npm run build && npm run e2e   (starts and stops its own static server)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 4179;
const SHOTS = 'docs/screenshots';
mkdirSync(SHOTS, { recursive: true });
let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures++;
};

// ---- build a JPEG that carries EXIF with GPS, so stripping is verifiable ----------------
function buildExif() {
  const enc = new TextEncoder();
  const ascii = (s) => [...enc.encode(s), 0];
  const u16 = (v) => [v & 255, v >> 8];
  const u32 = (v) => [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255];
  const entry = (tag, type, count, valueOrOffset) => [...u16(tag), ...u16(type), ...u32(count), ...valueOrOffset];
  const make = ascii('KadrTestCam'), model = ascii('Model-X1'), date = ascii('2026:05:01 12:30:00');
  const rat = (n, d) => [...u32(n), ...u32(d)];
  // Layout: header(8) IFD0(2+4*12+4=54) -> strings -> GPS IFD -> rationals
  const ifd0Off = 8;
  let pos = ifd0Off + 54;
  const makeOff = pos; pos += make.length;
  const modelOff = pos; pos += model.length;
  const dateOff = pos; pos += date.length;
  const gpsOff = pos; pos += 2 + 4 * 12 + 4;
  const latOff = pos; pos += 24;
  const lonOff = pos;
  const ifd0 = [...u16(4),
    ...entry(0x010f, 2, make.length, u32(makeOff)),
    ...entry(0x0110, 2, model.length, u32(modelOff)),
    ...entry(0x0132, 2, date.length, u32(dateOff)),
    ...entry(0x8825, 4, 1, u32(gpsOff)), ...u32(0)];
  const gps = [...u16(4),
    ...entry(1, 2, 2, [0x4e, 0, 0, 0]), ...entry(2, 5, 3, u32(latOff)),
    ...entry(3, 2, 2, [0x45, 0, 0, 0]), ...entry(4, 5, 3, u32(lonOff)), ...u32(0)];
  const tiff = [0x49, 0x49, 42, 0, ...u32(8), ...ifd0, ...make, ...model, ...date, ...gps,
    ...rat(52, 1), ...rat(13, 1), ...rat(3000, 100), ...rat(21, 1), ...rat(0, 1), ...rat(0, 1)];
  const body = [...enc.encode('Exif'), 0, 0, ...tiff];
  const len = body.length + 2;
  return Uint8Array.from([0xff, 0xe1, len >> 8, len & 255, ...body]);
}
function injectExif(jpeg) {
  const app1 = buildExif();
  const out = new Uint8Array(jpeg.length + app1.length);
  out.set(jpeg.subarray(0, 2), 0); out.set(app1, 2); out.set(jpeg.subarray(2), 2 + app1.length);
  return out;
}
const hasMarker = (b, m) => { for (let i = 2; i + 1 < b.length; i++) if (b[i] === 0xff && b[i + 1] === m) return true; return false; };
const hasText = (b, s) => Buffer.from(b).includes(Buffer.from(s));

// ---- server ---------------------------------------------------------------------------
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
let browser;
try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://localhost:${PORT}/`)).ok) break; } catch { /* retry */ } await sleep(200); }
  browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  const requests = [];
  page.on('request', (r) => { if (!r.url().startsWith(`http://localhost:${PORT}`) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) requests.push(r.url()); });
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForSelector('#btn-pick');
  await page.screenshot({ path: `${SHOTS}/01-empty-pl.png` });

  // Generate a test photo inside the browser (canvas -> JPEG), then add EXIF in Node.
  const genJpeg = (w, h) => page.evaluate(async ([w, h]) => {
    const c = new OffscreenCanvas(w, h); const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#2a5db0'); gr.addColorStop(0.5, '#e8a04a'); gr.addColorStop(1, '#7a2a52');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f4f0e0'; g.beginPath(); g.arc(w * 0.3, h * 0.35, h * 0.18, 0, 7); g.fill();
    g.fillStyle = '#183a2a'; for (let i = 0; i < 40; i++) g.fillRect((i * w) / 40, h * 0.75 - ((i * 37) % 11) * h * 0.01, w / 45, h);
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  }, [w, h]).then((a) => Buffer.from(a));
  const original = injectExif(await genJpeg(1800, 1200));
  check('generated test JPEG carries EXIF APP1 with GPS', hasMarker(original, 0xe1) && hasText(original, 'KadrTestCam'));
  writeFileSync('e2e/.tmp-original.jpg', original);

  await page.setInputFiles('#file-input', { name: 'test.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(original) });
  await page.waitForFunction(() => window.__kadr?.loaded);
  await page.waitForTimeout(600);
  const chip = await page.textContent('#info-exif');
  check('EXIF detected and shown (with GPS chip)', /EXIF: \d+/.test(chip) && /GPS/.test(chip), chip);

  // Edits through the real controls
  const setSlider = (id, v) => page.evaluate(([id, v]) => {
    const el = document.getElementById(id); el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }, [id, v]);
  const grab = () => page.evaluate(() => { const c = document.getElementById('cv-after'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.slice(0, 40000).join(','); });
  const before = await grab();
  await setSlider('sl-exposure', 0.6);
  await setSlider('sl-saturation', 0.35);
  await setSlider('sl-sharpenAmount', 1.2);
  await setSlider('sl-vignetteAmount', -0.5);
  await page.waitForTimeout(500);
  const after = await grab();
  check('preview pixels change after applying filters', before !== after);
  const idx = await page.evaluate(() => window.__kadr.history.entries.length);
  check('history records the edits', idx >= 5, `entries=${idx}`);
  await page.click('#btn-undo'); await page.click('#btn-undo');
  check('undo moves history back', await page.evaluate(() => window.__kadr.history.canRedo));
  await page.click('#btn-redo'); await page.click('#btn-redo');
  await page.keyboard.press('r');
  await page.waitForTimeout(300);
  const dims = await page.textContent('#info-dims');
  check('rotate shortcut swaps output dimensions', /Wynik 1200×1800/.test(dims), dims);
  await page.keyboard.press('Shift+r');
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/02-editor-pl.png` });

  // Compare view
  await page.keyboard.press('\\');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/03-compare.png` });
  await page.keyboard.press('\\');

  // Curves: open section and add a point
  await page.click('summary:has-text("Krzywe")');
  await page.locator('.curve-svg').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  const svg = await page.locator('.curve-svg').boundingBox();
  await page.mouse.move(svg.x + svg.width * 0.3, svg.y + svg.height * 0.7);
  await page.mouse.down(); await page.mouse.move(svg.x + svg.width * 0.3, svg.y + svg.height * 0.6); await page.mouse.up();
  await page.waitForTimeout(300);
  check('curve point added through the UI', await page.evaluate(() => window.__kadr.history.current.curves.master.length === 3));
  await page.locator('.curve-editor').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/04-curves.png` });

  // Crop with aspect lock
  await page.click('summary:has-text("Kadr i obrót")');
  await page.click('.chip:has-text("1:1")');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/05-crop.png` });
  await page.click('#crop-apply');
  await page.waitForTimeout(400);
  const cropDims = await page.textContent('#info-dims');
  const m = cropDims.match(/Wynik (\d+)×(\d+)/);
  check('1:1 crop yields a square output', m && Math.abs(Number(m[1]) - Number(m[2])) <= 1, cropDims);

  // Preset
  await page.click('summary:has-text("Presety")').catch(() => {});
  await page.click('.preset:has-text("Noir")').catch(async () => { await page.click('summary:has-text("Presety")'); await page.click('.preset:has-text("Noir")'); });
  await page.waitForTimeout(500);
  check('preset applied (mono grayscale)', await page.evaluate(() => window.__kadr.history.current.mono === 1));

  // Export
  await page.click('#btn-export');
  await page.waitForSelector('#x-go');
  await page.screenshot({ path: `${SHOTS}/06-export.png` });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#x-go')]);
  const outPath = 'e2e/.tmp-export.jpg';
  await dl.saveAs(outPath);
  const { readFileSync } = await import('node:fs');
  const out = readFileSync(outPath);
  check('exported file is a JPEG', out[0] === 0xff && out[1] === 0xd8);
  check('export has NO EXIF APP1 segment', !hasMarker(out, 0xe1) && !hasText(out, 'Exif') && !hasText(out, 'KadrTestCam'));
  check('export has no GPS or XMP/IPTC markers', !hasText(out, 'GPS') && !hasText(out, 'xap') && !hasMarker(out, 0xed));
  const info = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes])); return [bmp.width, bmp.height];
  }, out.toString('base64'));
  check('exported dimensions match the crop', info[0] === info[1], info.join('x'));
  check('output differs from original bytes', !Buffer.from(original).equals(out));
  // Round-trip: re-open the export in the app; its own EXIF reader must find nothing.
  await page.keyboard.press('Escape');
  await page.setInputFiles('#file-input', { name: 'export.jpg', mimeType: 'image/jpeg', buffer: out });
  await page.waitForFunction(() => window.__kadr.src().name === 'export');
  await page.waitForTimeout(300);
  const chip2 = await page.textContent('#info-exif');
  check('re-opening the export shows no EXIF in the app', /brak EXIF/.test(chip2), chip2);

  // English toggle + mobile screenshots
  await page.click('#btn-lang'); await page.waitForTimeout(300);
  check('English toggle works', (await page.textContent('#btn-export')).includes('Export'));
  await page.screenshot({ path: `${SHOTS}/07-editor-en.png` });
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/08-mobile.png` });
  await page.setViewportSize({ width: 1440, height: 900 }); await page.click('#btn-lang');

  // 24 MP: no UI freeze during load/edit/export
  await page.evaluate(() => {
    window.__gaps = []; let last = performance.now();
    const tick = (t) => { window.__gaps.push(t - last); last = t; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const big = await genJpeg(6000, 4000);
  await page.setInputFiles('#file-input', { name: 'big.jpg', mimeType: 'image/jpeg', buffer: big });
  await page.waitForFunction(() => window.__kadr.src().w === 6000, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  await setSlider('sl-exposure', 0.4);
  await setSlider('sl-blur', 6);
  await page.waitForTimeout(800);
  await page.evaluate(() => { window.__gaps.length = 0; });
  await page.click('#btn-export'); await page.waitForSelector('#x-go');
  const t0 = Date.now();
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('#x-go')]);
  const bigOut = await dl2.path();
  const ms = Date.now() - t0;
  const maxGap = await page.evaluate(() => Math.max(...window.__gaps));
  const sz = readFileSync(bigOut);
  check('24 MP export completes with metadata stripped', sz.length > 1e5 && !hasMarker(sz, 0xe1), `${ms} ms total, ${(sz.length / 1e6).toFixed(1)} MB`);
  check('main thread stayed responsive during 24 MP export (max frame gap < 400 ms)', maxGap < 400, `max gap ${maxGap.toFixed(0)} ms`);
  const bigDims = await page.evaluate(async (b64) => { const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))])); return [bmp.width, bmp.height]; }, sz.toString('base64'));
  check('24 MP export has full resolution', bigDims[0] === 6000 && bigDims[1] === 4000, bigDims.join('x'));

  check('no network requests to other origins (nothing uploaded)', requests.length === 0, requests.join(','));
  check('no console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
console.log(failures ? `\n${failures} check(s) FAILED` : '\nall checks passed');
process.exit(failures ? 1 : 0);
