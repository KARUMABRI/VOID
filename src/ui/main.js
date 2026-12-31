// Starts everything: each view hooks itself up when imported.
import { changed } from './state.js';
import { start } from './net/friends.js';
import './views/settings.js';
import './views/network.js';
import './views/shell.js';
import './views/home.js';
import './views/room.js';
import './views/voice.js';
import './views/friends.js';
import './views/profile.js';
import './views/transfers.js';
import './views/sounds.js';
import './views/updates.js';

changed();
start();
