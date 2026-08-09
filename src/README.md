# LakoTone EQ

LakoTone EQ is a dark, source-available parametric equalizer for Chromium browsers. It provides 11 draggable filters, master gain, a live spectrum, presets, and multi-tab controls.

Maintained by [LakoMoor](https://github.com/LakoMoor).

## Development

This directory contains the readable Manifest V3 source:

- `popup.js` — interface, SVG response graph, filter dragging, Q control, and spectrum rendering;
- `bg.js` — extension service worker and tab capture coordination;
- `offscreen.js` — Web Audio processing engine;
- `popup.html` and `popup.css` — interface and dark visual system.

Load this directory from `chrome://extensions` with Developer mode enabled, or run `npm run build` from the parent directory to create a minified production build in `dist/chrome`.

Audio processing is local. The extension contains no analytics or remote code.

## Publishing note

Before publishing, verify that you have the right to redistribute every part of the underlying implementation and choose a repository license that reflects those rights. See `../STORE_LISTING.md` and `../PRIVACY.md` for draft marketplace copy.
