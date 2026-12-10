# Notes for AI coding agents

Technical notes for working on this repository.

## What it is

An offline 3D CAD viewer. One page (`src/`) is built into self-contained HTML files and wrapped as a Windows app (Tauri, `desktop/`) and an Android app (WebView, `android/`). Nothing may make network requests.

## Layout

- `src/main.js`: the viewer (three.js). Bundled with esbuild into an IIFE and inlined into the page.
- `src/index.html`: page template with placeholders (`__APP__`, `__WASM__`, `__CSP_META__`, ...) filled in by `build.mjs`.
- `src/occt-worker.js`: Web Worker for STEP/IGES/BREP. Concatenated after `occt-import-js.js` and `src/edges.js` at build time; receives the gzipped wasm as base64.
- `src/geo-worker.js`: Web Worker for STL parsing and edge extraction (with `src/edges.js`).
- `src/edges.js`: typed-array edge extraction (B-rep face boundaries for STEP, 30° feature edges for meshes).
- `web/`: service worker, web manifest and icons for the GitHub Pages edition.
- `desktop/`: Tauri v2 app. `src/main.rs` adds commands used by the page: `take_opened_files`, `read_opened_file`, `save_file` (raw body + `x-file-name` header), `set_fullscreen`, `set_theme`, `open_url`. CSP is in `tauri.conf.json` (the `dist/tauri` page has no CSP meta tag).
- `android/`: single-activity WebView app. Page served by `WebViewAssetLoader` at `https://appassets.androidplatform.net/assets/index.html`; bridge object `window.OcvAndroid`; files from other apps are served under `/opened/<id>`. No INTERNET permission.
- `tests/smoke/`: install-and-open tests for the Windows app (WebView2 via CDP) and Android (emulator), run by the workflow when requested.

## Build outputs (`npm run build`)

- `dist/offline-cad-viewer-v<version>.html`: single file; also copied into the Android app.
- `dist/pages/`: web edition (index.html + sw.js + manifest + icons).
- `dist/tauri/index.html`: page for the Windows app.

## Rules

- Versioning: the version is only in `package.json`. Tauri reads it via `"version": "../package.json"`; Gradle reads it from `../../package.json`; the workflow syncs `desktop/Cargo.toml`. Do not bump the version except as part of a release.
- Releases: run the Build workflow (`workflow_dispatch`) with `release: true` and `version` equal to `package.json`. It creates the tag and release and deploys GitHub Pages. Tags cannot be pushed directly.
- Offline: keep every asset inline; do not add network requests, CDNs or remote fonts. The CSPs in `build.mjs` and `desktop/tauri.conf.json` must stay network-free.
- Host detection in `main.js`: `window.__TAURI__` (Windows), `window.OcvAndroid` (Android), otherwise web. Keep all three working when changing file open/save, full screen or theme code.
- Android signing: repository secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Without them builds use a debug key, and release runs fail on purpose. targetSdk must meet Google Play's current requirement.
- Picking uses three-mesh-bvh with `indirect: true`, so triangle order (and the triangle → part map) is preserved. Do not remove it.
- Commits: author `Noel Chan <357738398+noelchan127@users.noreply.github.com>`.
- Keep this file technical; no personal details.
