# Offline CAD Viewer

A fast viewer for 3D CAD files that works with **no internet connection**. Your files never leave your device.

Available as a single HTML file (any browser), a Windows app (installer or portable) and an Android app.

## Opens

| Format | Extensions | Notes |
|---|---|---|
| STEP | `.step`, `.stp` | Assembly tree, part names and colours kept; shown in millimetres |
| IGES | `.iges`, `.igs` | |
| OpenCASCADE BREP | `.brep` | |
| STL | `.stl` | Binary and ASCII; no units in the format, millimetres assumed |
| OBJ, PLY, 3MF | `.obj`, `.ply`, `.3mf` | |

STEP, IGES and BREP files are read with [Open CASCADE Technology](https://dev.opencascade.org/) (via [occt-import-js](https://github.com/kovacsv/occt-import-js)), the same geometry kernel FreeCAD uses.

## Features

- Model tree: show, hide, isolate, select; size and centre of any part
- Standard views, axis gizmo, perspective / orthographic
- Display styles: shaded + edges, shaded, hidden line, X-ray, edges only (true CAD face edges for STEP)
- Section view along X, Y or Z
- Point-to-point measuring with vertex snapping and ΔX / ΔY / ΔZ
- Model colour, or colour individual parts
- Screenshots up to 8K in PNG, JPEG or WebP, with transparent or white background
- Full screen, light and dark mode, keyboard shortcuts, touch controls on phones and tablets

## Download

Get the latest version from the [Releases](../../releases) page:

- **`…html`**: open it in Chrome, Edge, Firefox or Safari on any computer or phone.
- **`…windows-setup.exe`**: installs for Windows 10/11 and lets you open CAD files by double-clicking.
- **`…windows-portable.zip`**: unzip anywhere and run `Offline CAD Viewer.exe`, nothing installed.
- **`…android.apk`**: Android 7 or later. Open CAD files from your file manager with "Open with".

The Windows app is not code-signed, so Windows SmartScreen may warn the first time: choose **More info → Run anyway**.

## Privacy

The viewer makes no network connections. The HTML page enforces this with a Content Security Policy, the Windows app blocks all network requests, and the Android app has no internet permission.

## Building from source

Every push to `main` builds all editions with GitHub Actions (see `.github/workflows/build.yml`); the files are attached to the workflow run. A release is published by running the **Build** workflow manually with *release* ticked and the version from `package.json`.

- `src/`, `build.mjs`: the viewer (web). `npm ci && npm run build` writes `dist/offline-cad-viewer-v<version>.html`.
- `desktop/`: Windows app (Electron), packaged with electron-builder.
- `android/`: Android app (WebView), built with Gradle.

The version number lives only in `package.json`; the Windows and Android builds take it from there.

## Licence

Copyright © 2026 Noel. Released under the [GNU General Public License v3.0](LICENSE) or later.

Includes three.js (MIT), three-mesh-bvh (MIT), occt-import-js (LGPL-2.1) and Open CASCADE Technology (LGPL-2.1 with exception); Licence texts are shown in the app's About box. The Windows app also includes Electron (MIT) and Chromium, whose licences are installed alongside it; the Android app includes AndroidX libraries (Apache-2.0).
