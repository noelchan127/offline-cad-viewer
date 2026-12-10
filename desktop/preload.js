// Offline CAD Viewer — bridge between the Windows app and the viewer page.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ocvHost', {
  platform: 'windows',
  onOpenFiles: (cb) => ipcRenderer.on('open-files', (_e, files) => cb(files)),
  ready: () => ipcRenderer.send('renderer-ready'),
});
