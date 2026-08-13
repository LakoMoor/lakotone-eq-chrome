<div align="center">
  <img src="store-assets/icon512.png" width="112" alt="LakoTone EQ logo" />
  <h1>LakoTone EQ</h1>
  <p>A privacy-friendly parametric equalizer for Chromium browsers.</p>
  <p><strong>11 filters · Live spectrum · Presets · Local audio processing</strong></p>
  <p>
    <a href="https://github.com/LakoMoor/lakotone-eq-chrome/actions/workflows/build.yml"><img src="https://github.com/LakoMoor/lakotone-eq-chrome/actions/workflows/build.yml/badge.svg" alt="Build status" /></a>
    <a href="https://github.com/LakoMoor/lakotone-eq-chrome/releases"><img src="https://img.shields.io/github/v/release/LakoMoor/lakotone-eq-chrome?display_name=tag" alt="Latest release" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--only-5eead4" alt="AGPL-3.0-only license" /></a>
  </p>
</div>

![LakoTone EQ interface](store-assets/screenshot-1280x800.png)

## About

LakoTone EQ gives you precise visual control over audio playing in the current browser tab. Drag the filter points to shape individual frequency ranges, adjust the master gain, inspect the live spectrum, and save reusable sound profiles.

The extension processes audio locally with the Web Audio API. It contains no analytics, advertisements, accounts, remote code, or external API calls.

## Features

- 11 adjustable filters from deep bass to upper treble;
- draggable frequency and gain controls;
- Shift-drag control for filter width (Q);
- live frequency spectrum;
- master gain and built-in bass boost;
- local presets with JSON import and export;
- experimental Live Tune with a fast, fully on-device spectral model trained on 16,000 procedural audio mixtures and checked on 2,000 held-out mixtures;
- optional personal ML Training from six or more local listening examples, with no recorded or uploaded audio;
- adaptive bass headroom, a 28 Hz subsonic filter, and fast safety limiting;
- controls for multiple processed tabs;
- Manifest V3 and Chrome 116+ support.

## On-device Smart Tune and personal ML

Experimental Smart Tune analyses short spectrum and dynamics windows from the equalized tab, runs a compact neural network locally, and applies bounded corrections around the stable Speakers reference curve. Optional personal ML Training learns additional per-filter preferences from the user's deliberately saved EQ examples. Audio is never recorded or uploaded, and continuous adaptation does not change the user's Master level.

Read **[How Smart Tune ML works](docs/SMART_TUNE_ML.md)** for the model architecture, eight input features, offline procedural training, personal-training algorithm, safety limits, privacy behavior, reproducibility commands, and known limitations.

## Install from source

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select the `src` directory.

The readable development version is ready to load without a build step.

## Build

Install Node.js 20 or newer, then run:

```bash
npm install
npm run build
```

The minified extension is written to `dist/chrome`. The build removes comments and source maps, shortens local identifiers, bundles JavaScript, and minifies HTML/CSS. It intentionally avoids prohibited control-flow or string-array obfuscation.

## Create a Chrome Web Store ZIP

```bash
npm run package
```

The upload-ready archive is written to `release/lakotone-eq-<version>.zip`. The manifest is placed at the root of the archive as required by Chrome Web Store.

## Publishing a release

Keep the versions in `package.json` and `src/manifest.json` identical, commit the change to `main`, then create and push a matching tag:

```bash
git tag -a v1.0.2 -m "LakoTone EQ v1.0.2"
git push origin v1.0.2
```

The GitHub Actions workflow builds the extension, validates all three version values, and publishes `lakotone-eq-<version>.zip` in a GitHub Release with automatically generated release notes. A mismatched tag fails before any release is created.

## Project structure

```text
src/             Readable Chrome extension source
scripts/         Production build and packaging scripts
docs/            Store listing copy and privacy policy
store-assets/    Screenshots, icon master, and promo artwork
dist/chrome/     Generated unpacked production build
release/         Generated upload-ready ZIP files
```

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `activeTab` | Selects the tab the user explicitly chooses to equalize. |
| `tabCapture` | Captures that tab's audio for local processing. |
| `offscreen` | Keeps the Web Audio graph active after the popup closes. |
| `storage` | Saves equalizer settings and custom presets locally. |
| `tabs` | Displays and manages tabs currently being processed. |

See the public [privacy policy](https://lakomoor.github.io/lakotone-eq-chrome/privacy-policy.html), its [repository source](docs/privacy-policy.html), and the prepared [Chrome Web Store listing](docs/STORE_LISTING.md).

## Store artwork

![Small promotional tile](store-assets/promo-440x280.png)

The repository includes all required publishing artwork:

- 128×128 extension icon in `src/icon128.png`;
- 1280×800 product screenshot;
- 440×280 small promotional tile;
- 1400×560 optional marquee image.

## Development notes

- Edit only files in `src`; `dist` is regenerated on every build.
- Increase `version` in `src/manifest.json` before uploading an update.
- Never commit Chrome `.pem` signing keys. They are ignored by `.gitignore`.
- GitHub Actions builds an uploadable ZIP for every push and pull request.
- A `v*` tag publishes the verified ZIP as a GitHub Release.

## License and provenance

LakoTone EQ is a modernized reconstruction of the legacy Ears Audio Toolkit behavior. The original public package identified Kevin King / Vaux Audio as its developer, and no public redistribution license was located during preparation of this repository.

Original contributions authored for LakoTone EQ by LakoMoor are licensed under the strict copyleft **[GNU AGPL v3](LICENSE)** (`AGPL-3.0-only`). Modified versions must preserve the license and provide corresponding source under its terms, including the network-source obligation in section 13 where applicable.

This grant cannot relicense third-party material that LakoMoor does not own or have permission to license. Read [NOTICE.md](NOTICE.md) for the exact scope before distributing the complete extension. Obtain permission from the original rights holder or replace any remaining legacy-derived implementation with independently licensed code before public release.

Maintained by [LakoMoor](https://github.com/LakoMoor).
