# LakoTone EQ — store listing

## Short description

Privacy-friendly parametric equalizer with live spectrum, per-tab audio control, and reusable presets.

## Full description (English)

LakoTone EQ gives you precise, visual control over audio playing in your browser.

Shape the sound of the current tab with an 11-point parametric equalizer, inspect the live frequency spectrum, adjust the master gain, and save your own reusable presets. Each filter can be moved freely across frequency and gain; Shift-drag changes its width (Q).

Features:

- 11 adjustable filters from deep bass to the upper treble;
- live spectrum visualization;
- master gain control;
- built-in bass boost;
- custom presets with JSON import and export;
- control of multiple processed tabs;
- local audio processing with no analytics.
- optional experimental Smart Tune with a fully on-device spectral model.

LakoTone EQ processes audio on your device. It does not upload audio, browsing history, or presets to an external server.

Privacy disclosure: audio capture begins only after the user presses **Equalize current tab**. To provide this feature, LakoTone EQ reads the selected tab's title and URL and captures its audio stream. Tab information and audio are used only for local equalization and active-tab controls; audio is not recorded, and none of this data is sent to the developer. Presets are stored in Chrome extension storage and may be synchronized by Chrome when the user has enabled Chrome Sync.

Experimental Smart Tune is disabled by default. Enabling it in Settings reveals a **Start Live Tune** button on the Equalizer page. When started, a small neural network trained offline on 16,000 deterministic procedural audio mixtures analyses spectrum, RMS, peaks, and crest factor locally in short 0.6-second windows. It applies small content-aware corrections around a stable speaker-reference EQ curve without changing the user's master-volume setting. A separate 2,000-mixture validation set, a 28 Hz subsonic filter, and a zero-release soft clipper help keep its output predictable and reduce hard digital clipping without compressor pumping. Audio and measurements are not recorded, retained, uploaded, or used for model training.

When the experiment is enabled, an optional **ML Training** tab lets users teach a personal sound preference from at least six listening examples. Each example contains numerical spectrum features plus the chosen EQ and master settings—never recorded audio. Training and storage remain entirely on the device, and Reset training deletes both examples and the personal model.

Privacy policy: `https://lakomoor.github.io/lakotone-eq-chrome/privacy-policy.html`

Source-available project maintained by LakoMoor.

## Полное описание (Русский)

LakoTone EQ — открытый параметрический эквалайзер для точной настройки звука в браузере.

Настраивайте звук текущей вкладки с помощью 11 фильтров, наблюдайте частотный спектр в реальном времени, меняйте общее усиление и сохраняйте собственные пресеты. Точки можно свободно перемещать по частоте и усилению, а Shift-перетаскивание изменяет ширину фильтра (Q).

Возможности:

- 11 настраиваемых фильтров от глубокого баса до верхних частот;
- визуализация спектра в реальном времени;
- регулировка общего усиления;
- готовое усиление баса;
- пользовательские пресеты с импортом и экспортом JSON;
- управление несколькими обрабатываемыми вкладками;
- локальная обработка звука без аналитики.

Звук обрабатывается только на устройстве пользователя. Расширение не отправляет аудио, историю браузера или пресеты на внешние серверы.

Проект с доступным исходным кодом, поддерживаемый LakoMoor.

## Permission explanations

- `activeTab` — identifies the tab selected by the user for equalization.
- `tabCapture` — captures audio from that tab so the equalizer can process it.
- `offscreen` — keeps the Web Audio processing graph alive while the popup is closed.
- `storage` — stores equalizer settings and custom presets locally.
- `tabs` — displays and manages the list of tabs currently being processed.

## Category and language

- Suggested category: Fun / Entertainment
- Primary language: English
- Developer name: LakoMoor
- Support/homepage: `https://github.com/LakoMoor/lakotone-eq-chrome`
- Privacy policy: `https://lakomoor.github.io/lakotone-eq-chrome/privacy-policy.html`

## Suggested screenshot captions

1. Shape every frequency with precise, draggable filters.
2. See your sound with a responsive live spectrum.
3. Save, export, and reuse your own sound profiles.
4. Process audio locally — no account and no analytics.

## Submission notes

The production build uses only the forms of minification explicitly allowed by Chrome Web Store policy: whitespace/comment removal, identifier shortening, and file bundling. Do not add control-flow or string-array obfuscation before submission.

LakoMoor-authored contributions are available under `AGPL-3.0-only`. Publish the repository and keep a working source-code link in the store listing so recipients of the packaged extension can obtain the corresponding source. See `NOTICE.md` for the third-party rights limitation that must be resolved before public distribution.
