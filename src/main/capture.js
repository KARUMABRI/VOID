// Lists screens and windows, and hands the chosen one to getDisplayMedia.
const { desktopCapturer, ipcMain, session } = require('electron');

const TYPES = ['screen', 'window'];

module.exports = function capture({ window }) {
  let chosen = null;

  ipcMain.handle('sources', async () => {
    const list = await desktopCapturer.getSources({ types: TYPES, thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false });
    const own = window.getMediaSourceId();
    return list
      .filter((s) => s.id !== own)
      .map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL() }));
  });
  ipcMain.handle('choose', (_e, id) => { chosen = String(id); });

  session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
    const id = chosen;
    chosen = null;
    const list = id ? await desktopCapturer.getSources({ types: TYPES, thumbnailSize: { width: 0, height: 0 } }) : [];
    const source = list.find((s) => s.id === id);
    if (source) callback({ video: source });
    else callback(null);
  });
};
