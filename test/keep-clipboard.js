// Loaded before the app in tests: what it copies goes to a file, never to the
// real clipboard of whoever is running the tests.
const { app, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');

clipboard.writeText = (text) => fs.writeFileSync(path.join(app.commandLine.getSwitchValue('user-data-dir'), 'copied.txt'), text);
