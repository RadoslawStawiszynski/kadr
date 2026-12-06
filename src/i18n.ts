// Polish (default) and English strings. Both dictionaries must have the same keys (enforced by types).

const pl = {
  'app.tagline': 'edytor zdjęć, który nic nie wysyła',
  'app.open': 'Otwórz',
  'app.undo': 'Cofnij',
  'app.redo': 'Ponów',
  'app.compare': 'Przed / po',
  'app.crop': 'Kadruj',
  'app.export': 'Eksportuj',
  'app.help': 'Pomoc i skróty',
  'app.lang': 'Switch to English',
  'app.close': 'Zamknij',
  'app.working': 'Przetwarzanie…',
  'app.loading': 'Wczytywanie zdjęcia…',
  'app.drop': 'Upuść zdjęcie, aby je otworzyć',

  'empty.title': 'Przeciągnij tu zdjęcie',
  'empty.sub': 'albo wybierz plik, wklej ze schowka (Ctrl+V) lub wypróbuj przykład',
  'empty.pick': 'Wybierz plik',
  'empty.sample': 'Wypróbuj przykład',
  'empty.p1': 'Zdjęcie nigdy nie opuszcza tej karty przeglądarki.',
  'empty.p2': 'Obróbka w Rust skompilowanym do WebAssembly, w osobnym wątku.',
  'empty.p3': 'Przy eksporcie usuwamy EXIF, w tym lokalizację GPS.',
  'empty.fmt': 'JPEG, PNG, WebP, AVIF, GIF, BMP',

  'hist.title': 'Histogram',
  'hist.legend': 'R G B + luma',
  'hist.history': 'Historia',
  'hist.empty': 'Brak zmian',
  'hist.reset': 'Wróć do oryginału',

  's.presets': 'Presety',
  's.light': 'Światło',
  's.color': 'Kolor',
  's.curves': 'Krzywe',
  's.detail': 'Detale',
  's.effects': 'Efekty',
  's.geometry': 'Kadr i obrót',

  'p.exposure': 'Ekspozycja',
  'p.contrast': 'Kontrast',
  'p.saturation': 'Nasycenie',
  'p.temperature': 'Temperatura',
  'p.tint': 'Odcień (zielony – magenta)',
  'p.monoAmount': 'Siła efektu',
  'p.sharpenAmount': 'Wyostrzanie',
  'p.sharpenRadius': 'Promień wyostrzania',
  'p.sharpenThreshold': 'Próg (ochrona szumu)',
  'p.blur': 'Rozmycie gaussowskie',
  'p.vignetteAmount': 'Winieta',
  'p.vignetteMidpoint': 'Zasięg winiety',
  'p.vignetteFeather': 'Miękkość winiety',
  'p.reset': 'Dwuklik na etykiecie przywraca wartość domyślną',

  'm.label': 'Odcień tonalny',
  'm.none': 'Brak',
  'm.gray': 'Skala szarości',
  'm.sepia': 'Sepia',

  'cv.master': 'RGB',
  'cv.r': 'R',
  'cv.g': 'G',
  'cv.b': 'B',
  'cv.hint': 'Klik dodaje punkt, dwuklik usuwa, strzałki przesuwają',
  'cv.reset': 'Resetuj krzywą',
  'cv.aria': 'Edytor krzywych tonalnych',

  'pr.golden': 'Złota godzina',
  'pr.dawn': 'Chłodny świt',
  'pr.noir': 'Noir',
  'pr.film': 'Klisza',
  'pr.archive': 'Archiwum',
  'pr.vivid': 'Żywy',

  'g.crop': 'Kadruj',
  'g.cropReset': 'Cofnij kadr',
  'g.free': 'Dowolny',
  'g.orig': 'Oryginał',
  'g.rotL': 'Obróć w lewo',
  'g.rotR': 'Obróć w prawo',
  'g.flipH': 'Odbij poziomo',
  'g.flipV': 'Odbij pionowo',
  'g.aspect': 'Proporcje',
  'g.apply': 'Zastosuj kadr',
  'g.cancel': 'Anuluj',
  'g.cropHint': 'Przeciągnij uchwyty. Enter zatwierdza, Esc anuluje.',
  'g.cropAria': 'Obszar kadrowania. Strzałki przesuwają, Alt ze strzałkami zmienia rozmiar.',

  'h.original': 'Oryginał',
  'h.exposure': 'Ekspozycja',
  'h.contrast': 'Kontrast',
  'h.saturation': 'Nasycenie',
  'h.temperature': 'Temperatura',
  'h.tint': 'Odcień',
  'h.monoAmount': 'Siła tonowania',
  'h.mono': 'Tonowanie',
  'h.sharpenAmount': 'Wyostrzanie',
  'h.sharpenRadius': 'Promień wyostrzania',
  'h.sharpenThreshold': 'Próg wyostrzania',
  'h.blur': 'Rozmycie',
  'h.vignetteAmount': 'Winieta',
  'h.vignetteMidpoint': 'Zasięg winiety',
  'h.vignetteFeather': 'Miękkość winiety',
  'h.curves': 'Krzywa',
  'h.curvesReset': 'Reset krzywej',
  'h.preset': 'Preset',
  'h.crop': 'Kadr',
  'h.cropReset': 'Cofnięcie kadru',
  'h.rotate': 'Obrót',
  'h.flip': 'Odbicie',

  'cmp.before': 'Przed',
  'cmp.after': 'Po',
  'cmp.slider': 'Suwak porównania przed i po',

  'x.title': 'Eksport',
  'x.format': 'Format',
  'x.quality': 'Jakość',
  'x.size': 'Rozmiar',
  'x.original': 'Oryginalny',
  'x.custom': 'Własna szerokość',
  'x.width': 'Szerokość (px)',
  'x.result': 'Wynik',
  'x.meta': 'Metadane pliku wejściowego',
  'x.metaNone': 'Nie znaleziono metadanych EXIF.',
  'x.metaFound': 'Znaleziono {n} znaczników EXIF. Żaden nie trafi do eksportowanego pliku.',
  'x.gps': 'Zdjęcie zawiera lokalizację GPS: {lat}, {lon}',
  'x.sensitive': 'wrażliwe',
  'x.extras': 'Inne kontenery metadanych: {list}',
  'x.why': 'Dlaczego to ważne: EXIF potrafi zdradzić, gdzie i kiedy zrobiono zdjęcie oraz jakim sprzętem (numer seryjny aparatu). Wysyłając zdjęcie dalej, ujawniasz to odbiorcom, także w serwisach, które kompresują obraz, ale zostawiają metadane. Kadr zawsze zapisuje czysty plik: koduje sam obraz, bez żadnych metadanych.',
  'x.go': 'Zapisz plik',
  'x.cancel': 'Anuluj',
  'x.stage.render': 'Przetwarzanie pełnej rozdzielczości…',
  'x.stage.encode': 'Kodowanie pliku…',
  'x.done': 'Zapisano {name}: {w}×{h}, {size}, bez metadanych. ({ms} ms)',
  'x.webpFallback': 'Ta przeglądarka nie koduje WebP, zapisano {type}.',
  'x.error': 'Eksport nie powiódł się: {msg}',
  'x.lossless': 'bezstratny',

  'exif.camera': 'Aparat',
  'exif.shot': 'Ekspozycja',
  'exif.time': 'Czas',
  'exif.gps': 'Lokalizacja',
  'exif.other': 'Inne',

  't.loaded': 'Wczytano {name} ({w}×{h}, {mp} MP)',
  't.badFile': 'Nie udało się odczytać tego pliku jako obrazu.',
  't.notImage': 'To nie jest plik graficzny.',
  't.pasteNone': 'W schowku nie ma obrazu.',
  't.gps': 'To zdjęcie zawiera lokalizację GPS. Zostanie usunięta przy eksporcie.',
  't.cropDone': 'Kadr zastosowany',
  't.workerFail': 'Nie udało się uruchomić silnika obrazu: {msg}',

  'help.title': 'Skróty klawiszowe',
  'help.open': 'Otwórz plik',
  'help.undo': 'Cofnij',
  'help.redo': 'Ponów',
  'help.export': 'Eksport',
  'help.compare': 'Przed / po',
  'help.crop': 'Kadrowanie',
  'help.rotate': 'Obróć w prawo (Shift: w lewo)',
  'help.flipH': 'Odbij poziomo',
  'help.flipV': 'Odbij pionowo',
  'help.help': 'Ta pomoc',
  'help.about':
    'Kadr to projekt portfolio, odbudowany z wczesnego, dziewięciowierszowego szkicu w Pythonie. Cały rdzeń obróbki jest napisany od zera w Rust, skompilowany do WebAssembly i działa w wątku roboczym. Zdjęcia nie są nigdzie wysyłane.',
  'help.source': 'Kod źródłowy i opis architektury są w README repozytorium.',

  'info.original': 'Oryginał',
  'info.output': 'Wynik',
  'info.exifChip': 'EXIF: {n}',
  'info.noExif': 'brak EXIF',
  'info.gpsChip': 'GPS',
  'info.proxy': 'podgląd',
} as const;

type Key = keyof typeof pl;

const en: Record<Key, string> = {
  'app.tagline': 'the photo editor that uploads nothing',
  'app.open': 'Open',
  'app.undo': 'Undo',
  'app.redo': 'Redo',
  'app.compare': 'Before / after',
  'app.crop': 'Crop',
  'app.export': 'Export',
  'app.help': 'Help and shortcuts',
  'app.lang': 'Przełącz na polski',
  'app.close': 'Close',
  'app.working': 'Processing…',
  'app.loading': 'Loading photo…',
  'app.drop': 'Drop the photo to open it',

  'empty.title': 'Drag a photo here',
  'empty.sub': 'or pick a file, paste from the clipboard (Ctrl+V) or try the sample',
  'empty.pick': 'Choose file',
  'empty.sample': 'Try the sample',
  'empty.p1': 'Your photo never leaves this browser tab.',
  'empty.p2': 'Processing runs in Rust compiled to WebAssembly, in a worker thread.',
  'empty.p3': 'EXIF, including GPS location, is stripped on export.',
  'empty.fmt': 'JPEG, PNG, WebP, AVIF, GIF, BMP',

  'hist.title': 'Histogram',
  'hist.legend': 'R G B + luma',
  'hist.history': 'History',
  'hist.empty': 'No edits yet',
  'hist.reset': 'Back to original',

  's.presets': 'Presets',
  's.light': 'Light',
  's.color': 'Colour',
  's.curves': 'Curves',
  's.detail': 'Detail',
  's.effects': 'Effects',
  's.geometry': 'Crop and rotate',

  'p.exposure': 'Exposure',
  'p.contrast': 'Contrast',
  'p.saturation': 'Saturation',
  'p.temperature': 'Temperature',
  'p.tint': 'Tint (green – magenta)',
  'p.monoAmount': 'Effect strength',
  'p.sharpenAmount': 'Sharpen',
  'p.sharpenRadius': 'Sharpen radius',
  'p.sharpenThreshold': 'Threshold (noise guard)',
  'p.blur': 'Gaussian blur',
  'p.vignetteAmount': 'Vignette',
  'p.vignetteMidpoint': 'Vignette reach',
  'p.vignetteFeather': 'Vignette softness',
  'p.reset': 'Double-click a label to reset it',

  'm.label': 'Tone',
  'm.none': 'None',
  'm.gray': 'Grayscale',
  'm.sepia': 'Sepia',

  'cv.master': 'RGB',
  'cv.r': 'R',
  'cv.g': 'G',
  'cv.b': 'B',
  'cv.hint': 'Click adds a point, double-click removes, arrows nudge',
  'cv.reset': 'Reset curve',
  'cv.aria': 'Tone curve editor',

  'pr.golden': 'Golden hour',
  'pr.dawn': 'Cold dawn',
  'pr.noir': 'Noir',
  'pr.film': 'Film',
  'pr.archive': 'Archive',
  'pr.vivid': 'Vivid',

  'g.crop': 'Crop',
  'g.cropReset': 'Undo crop',
  'g.free': 'Free',
  'g.orig': 'Original',
  'g.rotL': 'Rotate left',
  'g.rotR': 'Rotate right',
  'g.flipH': 'Flip horizontally',
  'g.flipV': 'Flip vertically',
  'g.aspect': 'Aspect ratio',
  'g.apply': 'Apply crop',
  'g.cancel': 'Cancel',
  'g.cropHint': 'Drag the handles. Enter applies, Esc cancels.',
  'g.cropAria': 'Crop area. Arrow keys move it, Alt with arrows resizes.',

  'h.original': 'Original',
  'h.exposure': 'Exposure',
  'h.contrast': 'Contrast',
  'h.saturation': 'Saturation',
  'h.temperature': 'Temperature',
  'h.tint': 'Tint',
  'h.monoAmount': 'Tone strength',
  'h.mono': 'Tone',
  'h.sharpenAmount': 'Sharpen',
  'h.sharpenRadius': 'Sharpen radius',
  'h.sharpenThreshold': 'Sharpen threshold',
  'h.blur': 'Blur',
  'h.vignetteAmount': 'Vignette',
  'h.vignetteMidpoint': 'Vignette reach',
  'h.vignetteFeather': 'Vignette softness',
  'h.curves': 'Curve',
  'h.curvesReset': 'Curve reset',
  'h.preset': 'Preset',
  'h.crop': 'Crop',
  'h.cropReset': 'Crop removed',
  'h.rotate': 'Rotate',
  'h.flip': 'Flip',

  'cmp.before': 'Before',
  'cmp.after': 'After',
  'cmp.slider': 'Before and after comparison slider',

  'x.title': 'Export',
  'x.format': 'Format',
  'x.quality': 'Quality',
  'x.size': 'Size',
  'x.original': 'Original',
  'x.custom': 'Custom width',
  'x.width': 'Width (px)',
  'x.result': 'Result',
  'x.meta': 'Metadata in the source file',
  'x.metaNone': 'No EXIF metadata found.',
  'x.metaFound': 'Found {n} EXIF tags. None of them will be written to the exported file.',
  'x.gps': 'This photo contains a GPS location: {lat}, {lon}',
  'x.sensitive': 'sensitive',
  'x.extras': 'Other metadata containers: {list}',
  'x.why':
    'Why it matters: EXIF can reveal where and when a photo was taken and with which device (camera serial number). Share the file and you share that too, including on sites that recompress the image but keep the metadata. Kadr always writes a clean file: it encodes the pixels only, with no metadata at all.',
  'x.go': 'Save file',
  'x.cancel': 'Cancel',
  'x.stage.render': 'Processing at full resolution…',
  'x.stage.encode': 'Encoding the file…',
  'x.done': 'Saved {name}: {w}×{h}, {size}, no metadata. ({ms} ms)',
  'x.webpFallback': 'This browser cannot encode WebP, saved {type} instead.',
  'x.error': 'Export failed: {msg}',
  'x.lossless': 'lossless',

  'exif.camera': 'Camera',
  'exif.shot': 'Exposure',
  'exif.time': 'Time',
  'exif.gps': 'Location',
  'exif.other': 'Other',

  't.loaded': 'Loaded {name} ({w}×{h}, {mp} MP)',
  't.badFile': 'This file could not be read as an image.',
  't.notImage': 'That is not an image file.',
  't.pasteNone': 'There is no image on the clipboard.',
  't.gps': 'This photo contains a GPS location. It will be removed on export.',
  't.cropDone': 'Crop applied',
  't.workerFail': 'The image engine failed to start: {msg}',

  'help.title': 'Keyboard shortcuts',
  'help.open': 'Open file',
  'help.undo': 'Undo',
  'help.redo': 'Redo',
  'help.export': 'Export',
  'help.compare': 'Before / after',
  'help.crop': 'Crop',
  'help.rotate': 'Rotate right (Shift: left)',
  'help.flipH': 'Flip horizontally',
  'help.flipV': 'Flip vertically',
  'help.help': 'This help',
  'help.about':
    'Kadr is a portfolio piece, rebuilt from an early nine-line Python sketch. The whole processing core is written from scratch in Rust, compiled to WebAssembly and run in a worker thread. Photos are never uploaded.',
  'help.source': 'Source code and the architecture write-up are in the repository README.',

  'info.original': 'Original',
  'info.output': 'Output',
  'info.exifChip': 'EXIF: {n}',
  'info.noExif': 'no EXIF',
  'info.gpsChip': 'GPS',
  'info.proxy': 'preview',
};

export type Lang = 'pl' | 'en';
export type I18nKey = Key;
const dicts: Record<Lang, Record<Key, string>> = { pl, en };

let lang: Lang = 'pl';
const listeners: (() => void)[] = [];

export function getLang(): Lang {
  return lang;
}

export function setLang(l: Lang) {
  lang = l;
  document.documentElement.lang = l;
  try {
    localStorage.setItem('kadr.lang', l);
  } catch {
    /* storage may be unavailable */
  }
  applyStatic();
  listeners.forEach((f) => f());
}

export function initLang() {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('kadr.lang');
  } catch {
    /* ignore */
  }
  lang = saved === 'en' ? 'en' : 'pl';
  document.documentElement.lang = lang;
  applyStatic();
}

export function onLang(f: () => void) {
  listeners.push(f);
}

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  let s: string = dicts[lang][key];
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

/** Translates every element carrying data-i18n / data-i18n-title / data-i18n-aria. */
export function applyStatic(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n as Key)));
  root.querySelectorAll<HTMLElement>('[data-i18n-title]').forEach((el) => {
    const s = t(el.dataset.i18nTitle as Key);
    el.title = s;
    el.setAttribute('aria-label', s);
  });
}
