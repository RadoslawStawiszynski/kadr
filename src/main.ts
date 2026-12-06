import './style.css';
import { EngineClient, type FrameResult } from './client';
import { $, h, icons } from './dom';
import {
  cloneEdit, defaultEdit, geometryKey, geometryOnly, History, outputSize, toCurves, toParams,
  type CurveChannel, type Edit, type Label, type Pt,
} from './edit';
import { readExif, type ExifInfo } from './exif';
import { applyStatic, getLang, initLang, onLang, setLang, t, type I18nKey } from './i18n';
import { PRESETS } from './presets';
import { makeSample } from './sample';
import { Controls, formatSlider, type SliderKey } from './ui/controls';
import { CropOverlay, type Rect } from './ui/crop';
import { HistogramView } from './ui/histogram';

initLang();

// ---- state ------------------------------------------------------------------------------
const client = new EngineClient();
const history = new History(defaultEdit());
let src = { w: 0, h: 0, name: 'foto', bytes: 0 };
let exif: ExifInfo | null = null;
let loaded = false;
let compare = false;
let cropMode = false;
let cropRatio: number | null = null;
let split = 0.5;
let lastAfter: ImageBitmap | null = null;

const app = $('#app');
const frame = $('#frame');
const stage = $('#stage');
const cvAfter = $<HTMLCanvasElement>('#cv-after');
const cvBefore = $<HTMLCanvasElement>('#cv-before');
const histView = new HistogramView($<HTMLCanvasElement>('#hist'));

// ---- helpers ----------------------------------------------------------------------------
let toastTimer = 0;
function toast(msg: string, err = false) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('err', err);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), err ? 5000 : 3200);
}
function busy(text: string | null) {
  $('#busy').hidden = text === null;
  $('#busy-text').textContent = text ?? '';
}
const fmtBytes = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${Math.round(n / 1024)} kB`);
const labelText = (l: Label) => (l.value ? `${t(l.key as I18nKey)}` : t(l.key as I18nKey));

function currentEdit(): Edit {
  return history.current;
}
function displayEdit(): Edit {
  const e = cloneEdit(currentEdit());
  if (cropMode) e.crop = [0, 0, 1, 1];
  return e;
}
function commit(key: string, value: string | undefined, edit: Edit, merge = '') {
  history.commit({ key, value }, edit, merge);
}

// ---- rendering --------------------------------------------------------------------------
const inflight: Record<'after' | 'before', boolean> = { after: false, before: false };
const dirty = { after: false, before: false };
let beforeKey = '';
let rafId = 0;

function requestRender() {
  if (!loaded || rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    send('after');
    if (compare) send('before');
  });
}
function send(kind: 'after' | 'before') {
  if (inflight[kind]) {
    dirty[kind] = true;
    return;
  }
  const e = displayEdit();
  if (kind === 'before') {
    const key = geometryKey(e);
    if (key === beforeKey) return;
    beforeKey = key;
  }
  const ed = kind === 'before' ? geometryOnly(e) : e;
  inflight[kind] = true;
  dirty[kind] = false;
  client.render(kind, toParams(ed), toCurves(ed));
}
client.onFrame = (_id, f: FrameResult) => {
  inflight[f.kind] = false;
  const cv = f.kind === 'after' ? cvAfter : cvBefore;
  if (cv.width !== f.bitmap.width || cv.height !== f.bitmap.height) {
    cv.width = f.bitmap.width;
    cv.height = f.bitmap.height;
  }
  cv.getContext('2d')!.drawImage(f.bitmap, 0, 0);
  if (f.kind === 'after') {
    lastAfter = f.bitmap;
    histView.draw(f.hist);
    layoutFrame();
    busy(null);
  } else f.bitmap.close();
  if (dirty[f.kind]) {
    if (f.kind === 'before') beforeKey = '';
    send(f.kind);
  }
};

function layoutFrame() {
  if (!lastAfter) return;
  const aw = cropMode ? lastAfter.width : lastAfter.width;
  const ah = lastAfter.height;
  const pad = 28;
  const bw = stage.clientWidth - pad * 2;
  const bh = stage.clientHeight - pad * 2 - (cropMode ? 34 : 0);
  const s = Math.min(bw / aw, bh / ah);
  const w = Math.max(40, Math.floor(aw * s));
  const hh = Math.max(40, Math.floor(ah * s));
  Object.assign(frame.style, { width: `${w}px`, height: `${hh}px`, left: `${Math.round((stage.clientWidth - w) / 2)}px`, top: `${Math.round((stage.clientHeight - hh) / 2 + (cropMode ? 16 : 0))}px` });
}
new ResizeObserver(() => { layoutFrame(); histView.draw(); }).observe(stage);

// ---- UI sync ----------------------------------------------------------------------------
function renderHistory() {
  const ol = $('#history');
  ol.replaceChildren();
  history.entries.forEach((en, i) => {
    const li = h('li', { class: i === history.index ? 'current' : i > history.index ? 'future' : '' });
    const b = h('button', { type: 'button', 'aria-current': i === history.index ? 'step' : undefined }, h('span', {}, labelText(en.label)), h('span', { class: 'v' }, en.label.value ?? ''));
    b.addEventListener('click', () => history.jump(i));
    li.append(b);
    ol.append(li);
  });
  ol.querySelector('.current')?.scrollIntoView({ block: 'nearest' });
}
function syncUi() {
  controls.update(currentEdit());
  renderHistory();
  ($('#btn-undo') as HTMLButtonElement).disabled = !history.canUndo || !loaded;
  ($('#btn-redo') as HTMLButtonElement).disabled = !history.canRedo || !loaded;
  ($('#btn-export') as HTMLButtonElement).disabled = !loaded;
  ($('#btn-compare') as HTMLButtonElement).disabled = !loaded || cropMode;
  ($('#btn-crop') as HTMLButtonElement).disabled = !loaded;
  $('#btn-compare').setAttribute('aria-pressed', String(compare));
  $('#btn-crop').setAttribute('aria-pressed', String(cropMode));
  if (loaded) {
    const [w, hh] = outputSize(src.w, src.h, currentEdit());
    $('#info-dims').textContent = `${t('info.original')} ${src.w}×${src.h} · ${t('info.output')} ${w}×${hh}`;
    const chip = $('#info-exif');
    chip.textContent = exif?.hasExif ? `${t('info.exifChip', { n: exif.tagCount })}${exif.gps ? ' · ' + t('info.gpsChip') : ''}` : t('info.noExif');
    chip.classList.toggle('gps', !!exif?.gps);
  }
}
history.onChange = () => { syncUi(); requestRender(); };

// ---- edits ------------------------------------------------------------------------------
const controls = new Controls({
  slider(key: SliderKey, value, final) {
    const e = cloneEdit(currentEdit());
    e[key] = value;
    commit(`h.${key}`, formatSlider(key, value), e, key);
    if (final) history.seal();
  },
  sliderSeal: () => history.seal(),
  mono(m) {
    const e = cloneEdit(currentEdit());
    e.mono = m;
    commit('h.mono', [t('m.none'), t('m.gray'), t('m.sepia')][m], e);
  },
  preset(id) {
    const p = PRESETS.find((x) => x.id === id)!;
    commit('h.preset', t(`pr.${id}` as I18nKey), p.apply(currentEdit()));
  },
  curve(ch: CurveChannel, pts: Pt[], final) {
    const e = cloneEdit(currentEdit());
    e.curves[ch] = pts;
    const identity = pts.length === 2 && pts[0]![1] === 0 && pts[1]![1] === 1;
    commit(final && identity ? 'h.curvesReset' : 'h.curves', ch === 'master' ? 'RGB' : ch.toUpperCase(), e, `curve-${ch}`);
    if (final) history.seal();
  },
  rotate(dir) {
    const e = cloneEdit(currentEdit());
    e.rotate = ((e.rotate + dir + 4) % 4) as Edit['rotate'];
    e.crop = [0, 0, 1, 1];
    commit('h.rotate', dir > 0 ? '↻ 90°' : '↺ 90°', e);
  },
  flip(axis) {
    const e = cloneEdit(currentEdit());
    if (axis === 'h') e.flipH = !e.flipH;
    else e.flipV = !e.flipV;
    commit('h.flip', axis === 'h' ? '↔' : '↕', e);
  },
  cropStart: (r) => startCrop(r),
  cropReset() {
    const e = cloneEdit(currentEdit());
    e.crop = [0, 0, 1, 1];
    commit('h.cropReset', undefined, e);
  },
});
$('#controls-host').append(controls.el);

// ---- crop mode --------------------------------------------------------------------------
const overlay = new CropOverlay(() => {}, (k) => (k === 'apply' ? applyCrop() : endCrop()));
frame.append(overlay.el);
function orientedDims(): [number, number] {
  return currentEdit().rotate % 2 === 1 ? [src.h, src.w] : [src.w, src.h];
}
function startCrop(r: 'free' | 'orig' | number = 'free') {
  if (!loaded) return;
  const [w, hh] = orientedDims();
  if (!cropMode) {
    cropMode = true;
    compare = false;
    updateCompareUi();
    app.classList.add('cropping');
    $('#crop-bar').hidden = false;
    overlay.setLabel(t('g.cropAria'));
    overlay.show(currentEdit().crop, w, hh);
    requestRender();
    syncUi();
  }
  cropRatio = r === 'free' ? null : r === 'orig' ? w / hh : r;
  overlay.setRatio(cropRatio);
  overlay.focus();
}
function endCrop() {
  cropMode = false;
  overlay.hide();
  $('#crop-bar').hidden = true;
  layoutFrame();
  requestRender();
  syncUi();
}
function applyCrop() {
  const r: Rect = overlay.rect;
  const e = cloneEdit(currentEdit());
  const full = r[0] < 0.002 && r[1] < 0.002 && r[2] > 0.996 && r[3] > 0.996;
  e.crop = full ? [0, 0, 1, 1] : r;
  endCrop();
  commit('h.crop', undefined, e);
  toast(t('t.cropDone'));
}
$('#crop-apply').addEventListener('click', applyCrop);
$('#crop-cancel').addEventListener('click', endCrop);
$('#btn-crop').addEventListener('click', () => (cropMode ? endCrop() : startCrop('free')));

// ---- compare ----------------------------------------------------------------------------
function updateCompareUi() {
  frame.classList.toggle('compare', compare);
  for (const id of ['split', 'tag-before', 'tag-after']) $(`#${id}`).hidden = !compare;
  frame.style.setProperty('--split', `${split * 100}%`);
  $('#split').setAttribute('aria-valuenow', String(Math.round(split * 100)));
}
function toggleCompare() {
  if (!loaded || cropMode) return;
  compare = !compare;
  beforeKey = '';
  updateCompareUi();
  syncUi();
  requestRender();
}
$('#btn-compare').addEventListener('click', toggleCompare);
const splitEl = $('#split');
splitEl.setAttribute('aria-label', t('cmp.slider'));
function setSplit(v: number) {
  split = Math.min(1, Math.max(0, v));
  updateCompareUi();
}
frame.addEventListener('pointerdown', (e) => {
  if (!compare) return;
  const move = (ev: PointerEvent) => { const r = frame.getBoundingClientRect(); setSplit((ev.clientX - r.left) / r.width); };
  move(e);
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
});
splitEl.addEventListener('keydown', (e) => {
  const d = e.key === 'ArrowLeft' ? -0.02 : e.key === 'ArrowRight' ? 0.02 : 0;
  if (d) { e.preventDefault(); setSplit(split + d); }
});

// ---- loading ----------------------------------------------------------------------------
async function openFile(file: File | Blob, name = 'foto') {
  if (!file.type.startsWith('image/')) return toast(t('t.notImage'), true);
  app.dataset.state = 'loading';
  busy(t('app.loading'));
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    exif = readExif(bytes);
    const dpr = window.devicePixelRatio || 1;
    const proxyMax = Math.round(Math.min(2560, Math.max(1280, Math.max(screen.width, screen.height) * dpr)));
    const r = await client.load(file, proxyMax);
    src = { w: r.width, h: r.height, name: name.replace(/\.[^.]+$/, ''), bytes: file.size };
    loaded = true;
    cropMode = false;
    overlay.hide();
    $('#crop-bar').hidden = true;
    app.dataset.state = 'ready';
    ['stage-bar', 'frame'].forEach((id) => ($(`#${id}`).hidden = false));
    beforeKey = '';
    lastAfter = null;
    history.reset(defaultEdit());
    toast(t('t.loaded', { name, w: r.width, mp: (r.width * r.height / 1e6).toFixed(1), h: r.height }));
    if (exif.gps) setTimeout(() => toast(t('t.gps')), 3400);
    void buildThumbs();
  } catch (err) {
    console.error(err);
    busy(null);
    app.dataset.state = loaded ? 'ready' : 'empty';
    toast(t('t.badFile'), true);
  }
}
async function buildThumbs() {
  try {
    const jobs = PRESETS.map((p) => { const e = p.apply(defaultEdit()); return { params: toParams(e), curves: toCurves(e) }; });
    controls.setThumbs(await client.thumbs(jobs));
  } catch (e) { console.warn(e); }
}
const fileInput = $<HTMLInputElement>('#file-input');
const pick = () => fileInput.click();
$('#btn-open').addEventListener('click', pick);
$('#btn-pick').addEventListener('click', pick);
fileInput.addEventListener('change', () => { const f = fileInput.files?.[0]; if (f) void openFile(f, f.name); fileInput.value = ''; });
$('#btn-sample').addEventListener('click', async () => { app.dataset.state = 'loading'; busy(t('app.loading')); const f = await makeSample(); await openFile(f, f.name); });
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('#dropveil').hidden = false; });
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropveil').hidden = true; } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault(); dragDepth = 0; $('#dropveil').hidden = true;
  const f = e.dataTransfer?.files[0];
  if (f) void openFile(f, f.name);
});
window.addEventListener('paste', (e) => {
  const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
  const f = item?.getAsFile();
  if (f) void openFile(f, 'wklejone');
  else if (!(e.target instanceof HTMLInputElement)) toast(t('t.pasteNone'), true);
});

// ---- export -----------------------------------------------------------------------------
const dlgExport = $<HTMLDialogElement>('#dlg-export');
type Mime = 'image/png' | 'image/jpeg' | 'image/webp';
const EXT: Record<Mime, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const xs = { mime: 'image/jpeg' as Mime, quality: 0.92, sizeMode: 'orig', width: 0 };

function exportWidth(): number {
  const [ow] = outputSize(src.w, src.h, currentEdit());
  if (xs.sizeMode === 'custom') return Math.max(1, Math.min(16384, Math.round(xs.width || ow)));
  return Math.max(1, Math.round(ow * (xs.sizeMode === 'orig' ? 1 : Number(xs.sizeMode))));
}
function openExport() {
  if (!loaded || cropMode) return;
  const body = $('#x-body');
  body.replaceChildren();
  const [ow, oh] = outputSize(src.w, src.h, currentEdit());
  if (!xs.width) xs.width = ow;
  const fmt = h('select', { id: 'x-fmt' }, ...(['image/jpeg', 'image/png', 'image/webp'] as Mime[]).map((m) => { const o = h('option', { value: m }, EXT[m].toUpperCase()); o.selected = m === xs.mime; return o; }));
  const q = h('input', { type: 'range', id: 'x-q', min: 0.4, max: 1, step: 0.01, value: xs.quality });
  const qOut = h('output', {}, `${Math.round(xs.quality * 100)}`);
  const qRow = h('div', { class: 'row' }, h('label', { for: 'x-q' }, t('x.quality')), h('div', {}, q, qOut));
  const sizeSel = h('select', { id: 'x-size' });
  for (const [v, l] of [['orig', `${t('x.original')} (${ow}×${oh})`], ['0.75', '75%'], ['0.5', '50%'], ['0.25', '25%'], ['custom', t('x.custom')]]) {
    const o = h('option', { value: v! }, l!); o.selected = v === xs.sizeMode; sizeSel.append(o);
  }
  const wIn = h('input', { type: 'number', id: 'x-w', min: 1, max: 16384, value: xs.width });
  const wRow = h('div', { class: 'row' }, h('label', { for: 'x-w' }, t('x.width')), wIn);
  const result = h('div', { class: 'muted' });
  const refresh = () => {
    qRow.hidden = xs.mime === 'image/png';
    wRow.hidden = xs.sizeMode !== 'custom';
    const w = exportWidth();
    result.textContent = `${w}×${Math.max(1, Math.round((oh * w) / ow))} px · ${EXT[xs.mime].toUpperCase()}${xs.mime === 'image/png' ? ' (' + t('x.lossless') + ')' : ''}`;
  };
  fmt.addEventListener('change', () => { xs.mime = fmt.value as Mime; refresh(); });
  q.addEventListener('input', () => { xs.quality = Number(q.value); qOut.textContent = String(Math.round(xs.quality * 100)); });
  sizeSel.addEventListener('change', () => { xs.sizeMode = sizeSel.value; refresh(); });
  wIn.addEventListener('input', () => { xs.width = Number(wIn.value); refresh(); });

  const meta = h('div', { class: `exif-box${exif?.gps ? ' gps' : ''}` });
  if (!exif?.hasExif && !exif?.extras.length) meta.append(t('x.metaNone'));
  else {
    meta.append(h('strong', {}, t('x.metaFound', { n: exif?.tagCount ?? 0 })));
    if (exif?.gps) meta.append(h('div', { class: 'gpsline' }, t('x.gps', { lat: exif.gps.lat.toFixed(4), lon: exif.gps.lon.toFixed(4) })));
    if (exif?.extras.length) meta.append(h('div', { class: 'muted' }, t('x.extras', { list: exif.extras.join(', ') })));
    const dl = h('dl', { class: 'exif-list' });
    for (const en of exif?.entries ?? []) dl.append(h('dt', {}, en.label), h('dd', { class: en.sensitive ? 'sens' : '' }, en.sensitive ? `${en.value} (${t('x.sensitive')})` : en.value));
    if (dl.children.length) meta.append(dl);
  }
  const why = h('p', { class: 'why' }, h('span', { 'aria-hidden': 'true' }), t('x.why'));
  why.firstElementChild!.innerHTML = icons.shield;
  const status = h('div', { class: 'muted', id: 'x-status', 'aria-live': 'polite' });
  const go = h('button', { type: 'button', class: 'btn primary', id: 'x-go' }, t('x.go'));
  const cancel = h('button', { type: 'button', class: 'btn' }, t('x.cancel'));
  cancel.addEventListener('click', () => dlgExport.close());
  go.addEventListener('click', async () => {
    go.disabled = true;
    status.textContent = t('x.stage.render');
    status.append(h('div', { class: 'progress' }, h('i')));
    client.onProgress = (s) => { status.firstChild!.textContent = t(s === 'render' ? 'x.stage.render' : 'x.stage.encode'); };
    try {
      const e = currentEdit();
      const r = await client.export(toParams(e, exportWidth()), toCurves(e), xs.mime, xs.quality);
      const type = r.blob.type || xs.mime;
      const ext = EXT[type as Mime] ?? EXT[xs.mime];
      const name = `${src.name}-kadr.${ext}`;
      const a = h('a', { href: URL.createObjectURL(r.blob), download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      status.replaceChildren(t('x.done', { name, w: r.width, h: r.height, size: fmtBytes(r.blob.size), ms: Math.round(r.ms) }));
      if (type !== xs.mime) status.append(h('div', {}, t('x.webpFallback', { type })));
      status.dataset.exported = JSON.stringify({ w: r.width, h: r.height, size: r.blob.size, type });
    } catch (err) {
      status.replaceChildren(t('x.error', { msg: String(err) }));
    }
    go.disabled = false;
  });
  body.append(
    h('div', { class: 'row' }, h('label', { for: 'x-fmt' }, t('x.format')), fmt), qRow,
    h('div', { class: 'row' }, h('label', { for: 'x-size' }, t('x.size')), sizeSel), wRow,
    h('div', { class: 'row' }, h('span', {}, t('x.result')), result),
    h('h3', { class: 'field-label' }, t('x.meta')), meta, why,
    h('div', { class: 'btn-row' }, go, cancel), status,
  );
  refresh();
  dlgExport.showModal();
}
$('#btn-export').addEventListener('click', openExport);
$('#info-exif').addEventListener('click', openExport);
$('#x-close').addEventListener('click', () => dlgExport.close());

// ---- help -------------------------------------------------------------------------------
const dlgHelp = $<HTMLDialogElement>('#dlg-help');
function openHelp() {
  const rows: [string, I18nKey][] = [['Ctrl+O', 'help.open'], ['Ctrl+Z', 'help.undo'], ['Ctrl+Shift+Z / Ctrl+Y', 'help.redo'], ['Ctrl+E', 'help.export'], ['\\', 'help.compare'], ['C', 'help.crop'], ['R', 'help.rotate'], ['H', 'help.flipH'], ['V', 'help.flipV'], ['?', 'help.help']];
  const kb = h('div', { class: 'kbd' });
  for (const [k, l] of rows) kb.append(h('span', {}, h('kbd', {}, k)), h('span', {}, t(l)));
  $('#help-body').replaceChildren(kb, h('p', { class: 'muted' }, t('help.about')), h('p', { class: 'muted' }, t('help.source')));
  dlgHelp.showModal();
}
$('#btn-help').addEventListener('click', openHelp);
$('#help-close').addEventListener('click', () => dlgHelp.close());

// ---- keyboard ---------------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  const typing = tag === 'INPUT' && (e.target as HTMLInputElement).type !== 'range' || tag === 'SELECT' || tag === 'TEXTAREA';
  if (typing || dlgExport.open || dlgHelp.open) return;
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  if (mod && k === 'o') { e.preventDefault(); pick(); }
  else if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey) history.redo(); else history.undo(); }
  else if (mod && k === 'y') { e.preventDefault(); history.redo(); }
  else if (mod && k === 'e') { e.preventDefault(); openExport(); }
  else if (!mod && !e.altKey && loaded) {
    if (k === '\\') toggleCompare();
    else if (k === 'c') (cropMode ? endCrop : () => startCrop('free'))();
    else if (k === 'r') controls_rotate(e.shiftKey ? -1 : 1);
    else if (k === 'h') flipKey('h');
    else if (k === 'v') flipKey('v');
    else if (k === '?' ) openHelp();
  } else if (!mod && e.key === '?') openHelp();
  if (e.key === 'Escape' && cropMode) endCrop();
});
function controls_rotate(d: 1 | -1) { if (cropMode) endCrop(); (controlsHooks as { rotate(d: 1 | -1): void }).rotate(d); }
function flipKey(a: 'h' | 'v') { (controlsHooks as { flip(a: 'h' | 'v'): void }).flip(a); }
const controlsHooks = {
  rotate(d: 1 | -1) { const e = cloneEdit(currentEdit()); e.rotate = ((e.rotate + d + 4) % 4) as Edit['rotate']; e.crop = [0, 0, 1, 1]; commit('h.rotate', d > 0 ? '↻ 90°' : '↺ 90°', e); },
  flip(a: 'h' | 'v') { const e = cloneEdit(currentEdit()); if (a === 'h') e.flipH = !e.flipH; else e.flipV = !e.flipV; commit('h.flip', a === 'h' ? '↔' : '↕', e); },
};

// ---- chrome -----------------------------------------------------------------------------
function chrome() {
  $('#ic-open').innerHTML = icons.open;
  $('#ic-export').innerHTML = icons.export;
  $('#ic-image').innerHTML = icons.image;
  $('#btn-undo').innerHTML = icons.undo;
  $('#btn-redo').innerHTML = icons.redo;
  $('#btn-compare').innerHTML = icons.compare;
  $('#btn-crop').innerHTML = icons.crop;
  $('#btn-help').innerHTML = icons.help;
  $('#x-close').innerHTML = icons.x;
  $('#help-close').innerHTML = icons.x;
  document.querySelectorAll('.shield').forEach((s) => (s.innerHTML = icons.shield));
  $('#btn-lang').textContent = getLang() === 'pl' ? 'EN' : 'PL';
  $('#btn-lang').title = t('app.lang');
  $('#btn-lang').setAttribute('aria-label', t('app.lang'));
  splitEl.setAttribute('aria-label', t('cmp.slider'));
  $('#stage').setAttribute('aria-label', 'Kadr');
  document.title = getLang() === 'pl' ? 'Kadr: edytor zdjęć w przeglądarce, Rust + WebAssembly' : 'Kadr: in-browser photo editor, Rust + WebAssembly';
}
$('#btn-undo').addEventListener('click', () => history.undo());
$('#btn-redo').addEventListener('click', () => history.redo());
$('#btn-lang').addEventListener('click', () => setLang(getLang() === 'pl' ? 'en' : 'pl'));
onLang(() => { chrome(); controls.rebuild(); syncUi(); void (loaded && buildThumbs()); });
chrome();
applyStatic();
syncUi();
client.ready.catch((e) => toast(t('t.workerFail', { msg: String(e) }), true));

// Test hook for the headless smoke test (no effect for users).
(window as unknown as { __kadr: unknown }).__kadr = { history, get loaded() { return loaded; }, src: () => src };
