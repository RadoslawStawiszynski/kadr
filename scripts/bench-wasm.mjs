// Benchmarks the compiled WebAssembly (same V8 engine as Chrome) on a 24 MP buffer.
// Run: npm run bench:wasm
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Engine, param_count } = require('../target/wasm-node/kadr_core.js');

const W = 6000, H = 4000;
const rgba = new Uint8Array(W * H * 4);
let s = 0x12345678;
for (let y = 0, i = 0; y < H; y++) {
  for (let x = 0; x < W; x++, i += 4) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    const n = s & 15;
    rgba[i] = Math.min(255, ((x * 255) / W | 0) + n);
    rgba[i + 1] = Math.min(255, ((y * 255) / H | 0) + n);
    rgba[i + 2] = Math.min(255, (((x + y) * 255) / (W + H) | 0) + n);
    rgba[i + 3] = 255;
  }
}

// Same flat layout as src/params.ts (see Params::from_slice in core/src/pipeline.rs).
const NEUTRAL = [0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 2, 0, 0, 0, 0.5, 0.5, 0];
if (NEUTRAL.length !== param_count()) throw new Error('param layout mismatch');
const P = (o) => { const a = [...NEUTRAL]; for (const [k, v] of Object.entries(o)) a[+k] = v; return Float32Array.from(a); };
const S_CURVE = Float32Array.from([3, 0, 0, 0.25, 0.18, 0.75, 0.84, 1, 1, 0, 0, 0, 0, 0]);
const NO_CURVES = Float32Array.from([0, 0, 0, 0]);
const I = { rotate: 0, flipH: 1, crop: 3, exposure: 7, contrast: 8, saturation: 9, temperature: 10, mono: 12,
  sharpen: 14, blur: 17, vignette: 18, resize: 21 };

const cases = [
  ['copy only (baseline)', P({}), NO_CURVES],
  ['exposure + contrast (LUT)', P({ [I.exposure]: 0.5, [I.contrast]: 0.3 }), NO_CURVES],
  ['saturation + temperature (LUT + matrix)', P({ [I.saturation]: 0.4, [I.temperature]: 0.3 }), NO_CURVES],
  ['sepia', P({ [I.mono]: 2 }), NO_CURVES],
  ['curves (master S-curve)', P({}), S_CURVE],
  ['sharpen (unsharp mask, r=2 per-mille)', P({ [I.sharpen]: 1 }), NO_CURVES],
  ['gaussian blur sigma=1.5 px (exact kernel)', P({ [I.blur]: 0.25 }), NO_CURVES],
  ['gaussian blur sigma=12 px (3x box)', P({ [I.blur]: 2 }), NO_CURVES],
  ['gaussian blur sigma=60 px (3x box)', P({ [I.blur]: 10 }), NO_CURVES],
  ['vignette', P({ [I.vignette]: -0.6 }), NO_CURVES],
  ['rotate 90 + flip', P({ [I.rotate]: 1, [I.flipH]: 1 }), NO_CURVES],
  ['crop 50 %', P({ [3]: 0.25, [4]: 0.25, [5]: 0.5, [6]: 0.5 }), NO_CURVES],
  ['Lanczos-3 resize 6000 -> 1800 px wide (preview proxy)', P({ [I.resize]: 1800 }), NO_CURVES],
  ['Lanczos-3 resize 6000 -> 3000 px wide', P({ [I.resize]: 3000 }), NO_CURVES],
  ['full stack at 24 MP (no resize)', P({ [I.rotate]: 1, [I.exposure]: 0.3, [I.contrast]: 0.2, [I.saturation]: 0.3,
    [I.temperature]: 0.2, [I.sharpen]: 0.8, [I.blur]: 0.5, [I.vignette]: -0.4 }),
    Float32Array.from([3, 0, 0, 0.5, 0.55, 1, 1, 0, 0, 0, 0, 0, 0, 0])],
];

const t0 = performance.now();
const engine = new Engine(W, H, rgba);
console.log(`engine constructed (copy 96 MB into wasm): ${(performance.now() - t0).toFixed(0)} ms\n`);
console.log('| operation (6000x4000 RGBA) | median of 5 runs |');
console.log('|---|---|');
for (const [name, p, c] of cases) {
  engine.render(p, c).free(); // warm-up
  const t = [];
  for (let r = 0; r < 5; r++) {
    const a = performance.now();
    const f = engine.render(p, c);
    t.push(performance.now() - a);
    f.free();
  }
  t.sort((a, b) => a - b);
  console.log(`| ${name} | ${t[2].toFixed(0)} ms |`);
}
