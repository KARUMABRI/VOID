const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  sources: () => ipcRenderer.invoke('sources'),
  choose: (id) => ipcRenderer.invoke('choose', id),
  startAudio: (mode, id) => ipcRenderer.invoke('audio-start', mode, id),
  stopAudio: () => ipcRenderer.invoke('audio-stop'),
  sharing: (on) => ipcRenderer.invoke('sharing', on),
  openPath: (port, address) => ipcRenderer.invoke('path-open', port, address),
  closePath: (port) => ipcRenderer.invoke('path-close', port),
  lookForPath: () => ipcRenderer.invoke('path-look'),
  zoom: (factor) => webFrame.setZoomFactor(factor),
  copy: (text) => ipcRenderer.invoke('copy', text),
  onGame: (fn) => {
    ipcRenderer.on('game', (_e, game) => fn(game));
    ipcRenderer.invoke('game').then(fn);
  },
  showWindow: () => ipcRenderer.invoke('show-window'),
  attention: () => ipcRenderer.invoke('attention'),
  fileOpen: (id, name, size) => ipcRenderer.invoke('file-open', id, name, size),
  fileWrite: (id, bytes) => ipcRenderer.invoke('file-write', id, bytes),
  fileFinish: (id) => ipcRenderer.invoke('file-finish', id),
  fileDiscard: (id) => ipcRenderer.invoke('file-discard', id),
  fileShow: (id) => ipcRenderer.invoke('file-show', id),
  onPcm: (fn) => ipcRenderer.on('pcm', (_e, bytes) => fn(bytes)),
  muteKey: (key) => ipcRenderer.invoke('mute-key', key),
  onMuteKey: (fn) => ipcRenderer.on('mute-key', () => fn()),
  usage: () => ipcRenderer.invoke('usage'),
  busy: (on) => ipcRenderer.invoke('busy', on),
  version: () => ipcRenderer.invoke('version'),
  lookForUpdate: () => ipcRenderer.invoke('update-look'),
  installUpdate: () => ipcRenderer.invoke('update-install'),
  onUpdate: (fn) => {
    ipcRenderer.on('update', (_e, status) => fn(status));
    ipcRenderer.invoke('update').then(fn);
  },
  onAudioFailed: (fn) => ipcRenderer.on('audio-failed', () => fn()),
});
