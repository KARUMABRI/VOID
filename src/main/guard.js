/* The page only runs VOID's own code. These limits are for the day something
   else gets to run in it, or in YouTube's player inside it. */
const { ipcMain, session } = require('electron');
const path = require('path');

const OWN = path.join(__dirname, '..', '..', path.sep).toLowerCase();
const YOUTUBE = 'https://www.youtube-nocookie.com/';
const OURS = ['media', 'display-capture', 'speaker-selection', 'notifications', 'fullscreen'];
const THEIRS = ['fullscreen', 'mediaKeySystem'];

const mayUse = (permission, url) => (String(url).startsWith('file://') ? OURS : String(url).startsWith(YOUTUBE) ? THEIRS : []).includes(permission);

// Read as Chromium does: a lone "%" in the name of a folder is just that.
function isOwn(url) {
  const [, address] = /^file:\/\/\/([^?#]*)/.exec(url) ?? [];
  if (!address) return false;
  const file = address.replace(/(%[0-9a-f]{2})+/gi, (codes) => Buffer.from(codes.replaceAll('%', ''), 'hex').toString());
  return path.resolve(file).toLowerCase().startsWith(OWN);
}

// Only the window itself may ask this side for things. Comes before anyone answers.
const handle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, answer) => handle(channel, (e, ...args) => {
  if (e.senderFrame?.parent !== null) throw new Error('not allowed');
  return answer(e, ...args);
});

module.exports = function guard() {
  const { defaultSession } = session;
  defaultSession.setPermissionRequestHandler((_contents, permission, answer, { requestingUrl }) => answer(mayUse(permission, requestingUrl)));
  defaultSession.setPermissionCheckHandler((_contents, permission, origin, { requestingUrl }) => mayUse(permission, requestingUrl || origin));

  // Of the files on this PC, the page only sees its own.
  defaultSession.webRequest.onBeforeRequest({ urls: ['file:///*'] }, ({ url }, answer) => answer({ cancel: !isOwn(url) }));
  defaultSession.on('will-download', (e) => e.preventDefault()); // files from friends don't come this way
};
