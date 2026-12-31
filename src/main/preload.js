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
  gifsKey: () => ipcRenderer.invoke('gifs-key'),
  openLink: (url) => ipcRenderer.invoke('open-link', url),
  onGame: (fn) => {
    ipcRenderer.on('game', (_e, game) => fn(game));
    ipcRenderer.invoke('game').then(fn);
  },
  showWindow: () => ipcRenderer.invoke('show-window'),
  attention: () => ipcRenderer.invoke('attention'),
  fileOpen: (id, name, size, kept) => ipcRenderer.invoke('file-open', id, name, size, kept),
  fileWrite: (id, bytes) => ipcRenderer.invoke('file-write', id, bytes),
  fileFinish: (id, hash) => ipcRenderer.invoke('file-finish', id, hash),
  fileDiscard: (id) => ipcRenderer.invoke('file-discard', id),
  fileShow: (id) => ipcRenderer.invoke('file-show', id),
  storeList: () => ipcRenderer.invoke('store-list'),
  storeRead: (hash, at, length) => ipcRenderer.invoke('store-read', hash, at, length),
  storeDelete: (hashes) => ipcRenderer.invoke('store-delete', hashes),
  storeSave: (hash, name) => ipcRenderer.invoke('store-save', hash, name),
  onPcm: (fn) => ipcRenderer.on('pcm', (_e, name, bytes) => fn(name, bytes)),
  startMusic: () => ipcRenderer.invoke('music-start'),
  stopMusic: () => ipcRenderer.invoke('music-stop'),
  orderMusic: (order) => ipcRenderer.invoke('music-order', order),
  playSong: (id) => ipcRenderer.invoke('music-play', id),
  openMusic: () => ipcRenderer.invoke('music-open'),
  onMusic: (fn) => ipcRenderer.on('music', (_e, now) => fn(now)),
  muteKey: (key) => ipcRenderer.invoke('mute-key', key),
  onMuteKey: (fn) => ipcRenderer.on('mute-key', () => fn()),
  clipKey: (key) => ipcRenderer.invoke('clip-key', key),
  onClipKey: (fn) => ipcRenderer.on('clip-key', () => fn()),
  usage: () => ipcRenderer.invoke('usage'),
  watchUsage: (on) => ipcRenderer.invoke('usage-watch', on),
  busy: (on) => ipcRenderer.invoke('busy', on),
  settled: (on) => ipcRenderer.invoke('settled', on),
  version: () => ipcRenderer.invoke('version'),
  lookForUpdate: () => ipcRenderer.invoke('update-look'),
  installUpdate: () => ipcRenderer.invoke('update-install'),
  onUpdate: (fn) => {
    ipcRenderer.on('update', (_e, status) => fn(status));
    ipcRenderer.invoke('update').then(fn);
  },
  onAudioFailed: (fn) => ipcRenderer.on('audio-failed', (_e, name) => fn(name)),
});
