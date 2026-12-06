# Kadr

**Prywatny edytor zdjęć w przeglądarce. Obróbka obrazu w Rust skompilowanym do WebAssembly; żadne zdjęcie nigdzie nie jest wysyłane.**

*English summary at the bottom.*

![Edytor](docs/screenshots/02-editor-pl.png)

> To projekt portfolio, odbudowany od zera z bardzo wczesnego szkicu: dziewięciowierszowego skryptu w Pythonie (`mod_photo.py`), który miał zamieniać zdjęcia na czarno-białe i nigdy nie został skończony. Ze szkicu została sama idea (obróbka obrazów), reszta jest napisana od nowa.

## Po co

Większość edytorów online wysyła zdjęcie na serwer. Kadr nie ma serwera: plik jest dekodowany, przetwarzany i kodowany w karcie przeglądarki. Dodatkowo, przy eksporcie **zawsze usuwa metadane** (EXIF, w tym współrzędne GPS, numer seryjny aparatu, XMP, IPTC), a przed zapisem pokazuje, co znalazł w pliku i dlaczego to ważne.

## Funkcje

- Otwieranie: wybór pliku, przeciągnij i upuść, wklejanie ze schowka (Ctrl+V), wbudowany obraz przykładowy.
- Eksport: PNG, JPEG, WebP z jakością i zmianą rozmiaru (Lanczos), bez metadanych; podgląd wykrytego EXIF przed zapisem.
- Rdzeń w Rust/WASM (własne implementacje): ekspozycja, kontrast, nasycenie, temperatura i odcień, krzywe tonalne (master + R/G/B), wyostrzanie (maska nieostra), rozmycie gaussowskie, winieta, skala szarości, sepia, kadrowanie z proporcjami, obrót i odbicie, skalowanie Lanczos-3.
- Edycja nieniszcząca: stos stanów z cofaniem/ponawianiem i panelem historii; oryginał nigdy się nie zmienia.
- Podział przed/po z suwakiem, histogram RGB + luma na żywo.
- Wszystko w Web Workerze; podgląd w rozdzielczości ekranu, pełna rozdzielczość dopiero przy eksporcie.
- 6 presetów (Złota godzina, Chłodny świt, Noir, Klisza, Archiwum, Żywy), skróty klawiszowe (`?` w aplikacji), układ responsywny, kontrolki dostępne z klawiatury, PL/EN.

## Architektura

```
 UI (TypeScript, bez frameworka)                Web Worker                       WASM (Rust)
 ───────────────────────────────                ─────────────────────            ──────────────────────
 History (stos niezmiennych stanów)  ─params─▶  decode (createImageBitmap)  ──▶  Engine { źródło RGBA8 }
 sliders / curves / crop overlay                proxy ≤ rozdzielczość ekranu     render(params, curves)
 canvas + histogram  ◀─ImageBitmap+hist──       full-res tylko dla eksportu      → Frame { rgba, histogram }
                      ◀─ Blob (PNG/JPEG/WebP) ─ OffscreenCanvas.convertToBlob
```

- **`core/`**: czysty Rust, jedyna zależność to `wasm-bindgen`. Każdy filtr jest zwykłą funkcją na `Image` (RGBA8) i ma testy jednostkowe uruchamiane natywnie. `wasm.rs` to cienka warstwa wiązań.
- **Potok** (`core/src/pipeline.rs`): odbicie, obrót, kadr, skalowanie, kolor (jedno przejście), rozmycie, wyostrzanie, winieta. Parametry przestrzenne (promień rozmycia i wyostrzania) są w promilach dłuższego boku, więc podgląd i eksport wyglądają tak samo mimo różnych rozdzielczości.
- **Stos edycji** (`src/edit.ts`): każdy wpis historii to pełny, serializowalny opis `źródło + parametry`. Szybkie zmiany jednego suwaka scalają się w jeden wpis. Cofanie to zmiana wskaźnika, nie odwracanie operacji.
- **Worker** (`src/worker/engine.worker.ts`): trzyma dwa silniki, pełny i proxy. Zlecenia renderu są zastępowane najnowszym ("latest wins"), a klient wysyła kolejne dopiero po odpowiedzi na poprzednie, więc przeciąganie suwaka nie tworzy kolejki.
- **Prywatność**: koder (Canvas) dostaje tylko surowe piksele, dlatego żadne metadane nie mogą trafić do pliku. Test e2e sprawdza to na bajtach wyniku.

## Filtry i matematyka

| Operacja | Opis |
|---|---|
| Ekspozycja | mnożenie w świetle liniowym: `lin' = lin · 2^EV` (sRGB → liniowe → sRGB) |
| Temperatura / odcień | wzmocnienia kanałów R/G/B w świetle liniowym (`2^(±0,45·t)`, `2^(−0,25·tint)`), normalizowane tak, by luma się nie zmieniała |
| Kontrast | liniowe nachylenie wokół 0,5 w przestrzeni gamma: `v' = (v − 0,5)·k + 0,5` |
| Krzywe | interpolacja monotoniczna Fritscha-Carlsona (kubiczna Hermite'a): brak przeregulowań między punktami |
| Wszystko kanałowe | ekspozycja, balans bieli, kontrast i krzywe są składane w **3 tablice po 256 wpisów**, czyli jedno odczytanie na kanał na piksel |
| Nasycenie, szarość, sepia | jedna macierz 3×3: `M = (1−a)·M_sat + a·M_mono`, gdzie `M_sat = L + f·(I − L)`, `L` = wagi luma Rec. 709 |
| Rozmycie gaussowskie | rozdzielne. `σ < 2`: dokładne jądro (promień `⌈3σ⌉`). `σ ≥ 2`: trzy rozmycia prostokątne o szerokościach dobranych tak, by suma wariancji `Σ(s²−1)/12` ≈ `σ²` (błąd ≤ 3 % w teście na krawędzi), koszt O(1) na piksel. Płaszczyzny w 16-bitowym stałoprzecinkowym Q8 |
| Wyostrzanie | maska nieostra na luminancji: `L' = L + a·coring(L − blur(L), próg)`, ta sama różnica dodawana do R, G, B (bez kolorowych obwódek); miękki próg chroni szum |
| Winieta | `t = smoothstep(lo, hi, r)`, `r` = eliptyczna odległość od środka; ciemnienie `v·(1 − a·t)` lub rozjaśnianie `v + (1 − v)·a·t` |
| Skalowanie | Lanczos-3, rozdzielne; przy zmniejszaniu jądro jest rozciągane o współczynnik skali (antyaliasing); kolor ważony alfą, żeby przezroczyste piksele nie "krwawiły" |
| Obrót / odbicie / kadr | bezstratne przestawienia pikseli |

Alfa jest zachowywana przez wszystkie filtry (testy). Eksport JPEG składa przezroczystość na białym tle.

## Testy i jakość

```
cargo test                                  # 61 testów jednostkowych rdzenia
cargo clippy --all-targets -- -D warnings
cargo fmt --check
npm run typecheck && npm run lint && npm run build
npm run e2e                                 # headless Chrome, patrz niżej
```

Każdy filtr ma testy: przypadek tożsamości (domyślne parametry dają **identyczne bajty**), znane wartości pikseli, brak przepełnień na wartościach skrajnych i zachowanie alfy. Test e2e (`e2e/smoke.mjs`, `playwright-core` + systemowy Chrome) generuje zdjęcie z EXIF i GPS, wczytuje je, stosuje filtry, kadruje, nakłada preset, eksportuje i sprawdza bajty wyniku (brak segmentu APP1/EXIF, brak GPS/XMP/IPTC, inne piksele), a potem powtarza eksport dla obrazu 24 MP i sprawdza, że główny wątek nie zamarza.

## Wydajność

Bufor **24 MP (6000×4000 RGBA)**, mediana z 5 przebiegów, jeden wątek. Każdy wiersz zawiera jedno kopiowanie 96 MB źródła (potok go nie mutuje), więc odejmij wiersz bazowy, by dostać koszt samego filtra.

| Operacja | natywnie (Rust, x86-64) | WASM (V8/Node 24, SIMD128) |
|---|---|---|
| kopia (baza) | 7 ms | 5 ms |
| ekspozycja + kontrast (LUT) | 26 ms | 25 ms |
| nasycenie + temperatura (LUT + macierz) | 99 ms | 199 ms |
| sepia | 99 ms | 183 ms |
| krzywe (S-krzywa) | 27 ms | 25 ms |
| wyostrzanie (maska nieostra) | 240 ms | 389 ms |
| rozmycie σ=1,5 px (dokładne jądro) | 698 ms | 850 ms |
| rozmycie σ=12 px (3× prostokątne) | 353 ms | 419 ms |
| rozmycie σ=60 px (3× prostokątne) | 373 ms | 424 ms |
| winieta | 122 ms | 198 ms |
| obrót 90° + odbicie | 53 ms | 53 ms |
| kadr 50 % | 9 ms | 7 ms |
| Lanczos-3 6000→1800 px (proxy podglądu) | 247 ms | 284 ms |
| Lanczos-3 6000→3000 px | 302 ms | 373 ms |
| pełny stos na 24 MP (bez skalowania) | 838 ms | 1192 ms |

Odtwarzanie: `npm run bench` (natywnie) i `npm run bench:wasm`. To pomiary na jednej maszynie, w Node (ten sam silnik V8 co Chrome), nie w przeglądarce, i nie uwzględniają dekodowania ani kodowania pliku. W przeglądarce eksport 24 MP z ekspozycją i rozmyciem trwał w teście e2e ok. 0,6 s łącznie z kodowaniem (obraz testowy jest gładki, więc kodowanie jest tanie), a największa przerwa między klatkami na głównym wątku wyniosła 17 ms. Podgląd jest renderowany na obrazie ≤ ~1,3 do 2,6 Mpx, czyli kilkanaście milisekund na filtr.

## Uruchamianie

Wymagane: Rust (z celem `wasm32-unknown-unknown`), `wasm-bindgen-cli` w wersji **0.2.130** (taka jak crate), Node 20+.

```
npm install
npm run dev          # buduje WASM (npm run wasm) i startuje Vite; po zmianach w Rust uruchom `npm run wasm`
npm run build        # WASM + typecheck + Vite -> dist/
npm run preview
```

## Wdrożenie na GitHub Pages

Build jest statyczny (`base: './'`), więc działa z dowolnej ścieżki. `.github/workflows/deploy.yml` testuje, buduje i publikuje `dist/` po wypchnięciu na `main` (w ustawieniach repozytorium: Pages → Source: GitHub Actions). W repozytorium lokalnym nie skonfigurowano zdalnego adresu.

## Znane ograniczenia

- WASM nie zwalnia pamięci z powrotem do systemu: po eksporcie 24 MP karta zachowuje zajętą pamięć do przeładowania. Szczyt pamięci przy 24 MP to rzędu kilkuset MB.
- Dekodowanie i kodowanie robi przeglądarka (nie Rust), więc obsługiwane formaty zależą od niej (np. HEIC nie, WebP-kodowanie nie w Safari: aplikacja zgłasza zapis w PNG).
- Obraz jest konwertowany do sRGB przez dekoder przeglądarki; profil ICC nie jest zachowywany.
- Obrót tylko o 90° (bez wyprostowywania o dowolny kąt); kadr w osiach obróconego obrazu.
- Rozmycie dla σ ≥ 2 jest przybliżeniem (≤ ~3 % od idealnego gaussa).
- Brak pracy wielowątkowej w WASM (jeden worker), brak powiększania podglądu do 100 %.
- Panel historii jest ukryty na szerokościach poniżej 1100 px (cofanie działa).
- Testowane w Chrome; Firefox i Safari nie były sprawdzane.

## English summary

**Kadr** is a privacy-first photo editor that runs entirely in the browser. The image-processing core (exposure, contrast, saturation, temperature/tint, tone curves, unsharp mask, separable Gaussian blur, vignette, grayscale/sepia, crop, rotate/flip, Lanczos-3 resize) is written from scratch in Rust, compiled to WebAssembly and run in a Web Worker; nothing is uploaded. Edits are non-destructive (immutable-snapshot history with undo/redo), there is a before/after split view and a live RGB + luma histogram, and the preview is rendered at screen resolution while export runs at full resolution. On export, all metadata (EXIF incl. GPS, XMP, IPTC) is dropped because the encoder only ever receives raw pixels; the UI shows what was detected in the source file first. The UI is Polish with an English toggle.

Checks: 61 Rust unit tests, `clippy -D warnings`, `fmt --check`, TypeScript strict, ESLint, and a headless-Chrome smoke test that verifies the exported bytes carry no EXIF. Benchmarks on a 24 MP buffer are in the table above (full filter stack: ~0.84 s native, ~1.2 s in WASM under Node). It is a portfolio piece rebuilt from an abandoned nine-line Python sketch; only the idea was kept. Run it with `npm install && npm run dev`; deploy the static `dist/` (a GitHub Pages workflow is included). Licence: MIT.
