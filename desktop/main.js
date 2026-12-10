/*
 * Offline CAD Viewer — Windows app shell (Electron).
 * Copyright (C) 2026 Noel. GNU GPL v3 or later; see LICENSE.
 */
const { app, BrowserWindow, Menu, shell, ipcMain, session } = require('electron');

// Fully offline: no background downloads (spell-check dictionaries, component updates) and no network for pages.
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-background-networking');
const path = require('node:path');
const fs = require('node:fs');

const EXTS = new Set(['step', 'stp', 'iges', 'igs', 'brep', 'brp', 'stl', 'obj', 'ply', '3mf']);
const MAX_BYTES = 1024 * 1024 * 1024; // refuse files over 1 GB

function filesFromArgs(argv) {
  return argv.slice(1).filter((a) => {
    if (a.startsWith('-')) return false;
    const ext = path.extname(a).slice(1).toLowerCase();
    try { return EXTS.has(ext) && fs.statSync(a).isFile(); } catch { return false; }
  });
}

let win = null;
let rendererReady = false;
let pending = filesFromArgs(process.argv);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const files = filesFromArgs(argv);
    if (files.length) { pending.push(...files); flush(); }
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(createWindow);
  app.on('window-all-closed', () => app.quit());
}

function flush() {
  if (!win || !rendererReady || !pending.length) return;
  const list = pending.splice(0);
  const files = [];
  for (const p of list) {
    try {
      if (fs.statSync(p).size > MAX_BYTES) continue;
      files.push({ name: path.basename(p), data: fs.readFileSync(p) });
    } catch { /* unreadable file: skip */ }
  }
  if (files.length) win.webContents.send('open-files', files);
}

ipcMain.on('renderer-ready', () => { rendererReady = true; flush(); });

function createWindow() {
  Menu.setApplicationMenu(null);
  const ses = session.defaultSession;
  ses.setSpellCheckerEnabled(false);
  try { ses.setSpellCheckerLanguages([]); } catch { /* not supported on this OS */ }
  ses.webRequest.onBeforeRequest((details, cb) => cb({ cancel: /^(https?|wss?|ftp):/i.test(details.url) }));
  ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'fullscreen' || perm === 'clipboard-sanitized-write'));
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 480,
    minHeight: 360,
    show: false,
    backgroundColor: '#f4f5f7',
    icon: path.join(__dirname, 'build', 'icon.png'),
    title: 'Offline CAD Viewer',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  // Links (e.g. the project page in About) open in the normal browser; the app itself never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:')) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); }
  });
  win.webContents.on('did-start-loading', () => { rendererReady = false; });
  win.once('ready-to-show', () => { win.show(); });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}
