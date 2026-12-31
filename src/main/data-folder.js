/* The app was called Telinha until 2.1. Profile, friends and identity live in
   that folder, so VOID keeps using it. For the same reason the package name,
   the appId and the "telinha-" network addresses must stay as they are. */
const path = require('path');

module.exports = function useDataFolder(app) {
  if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', path.join(app.getPath('appData'), 'Telinha'));
};
