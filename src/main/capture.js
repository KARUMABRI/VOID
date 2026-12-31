// Lists screens and windows, and hands the chosen one to getDisplayMedia.
const { desktopCapturer, ipcMain, session } = require('electron');

const TYPES = ['screen', 'window'];
const FRESH = 90000;

module.exports = function capture({ window }) {
  let listed = [], chosen = null;

  /* Windows never gives back the 8 MB of video memory behind each round of
     window pictures (Electron 45), so they are taken again only when a window
     is new or they are old. Without pictures the list costs nothing. */
  let pictures = new Map(), taken = 0;
  async function withPictures() {
    const list = await desktopCapturer.getSources({ types: TYPES, thumbnailSize: { width: 0, height: 0 } });
    if (Date.now() - taken < FRESH && list.every((s) => pictures.has(s.id))) return list;
    const drawn = await desktopCapturer.getSources({ types: TYPES, thumbnailSize: { width: 320, height: 180 } });
    pictures = new Map(drawn.map((s) => [s.id, s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL()]));
    taken = Date.now();
    return drawn;
  }

  ipcMain.handle('sources', async () => {
    const own = window.getMediaSourceId();
    listed = (await withPictures()).filter((s) => s.id !== own).map(({ id, name }) => ({ id, name }));
    return listed.map((s) => ({ ...s, thumb: pictures.get(s.id) ?? '' }));
  });
  ipcMain.handle('choose', (_e, id) => { chosen = listed.find((s) => s.id === id) ?? null; });

  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    const video = chosen;
    chosen = null;
    if (video) callback({ video });
    else callback(null);
  });
};
