// How the app looks and behaves on this PC only. Nobody else sees these.
import { changed } from './state.js';

export const THEMES = { // hue, and how strong the colour is
  moss: { name: 'Musgo', hue: 121, strength: 1 }, forest: { name: 'Floresta', hue: 160, strength: 1 },
  ocean: { name: 'Oceano', hue: 235, strength: 1.15 }, violet: { name: 'Violeta', hue: 295, strength: 1.3 },
  rose: { name: 'Rosa', hue: 355, strength: 1.2 }, amber: { name: 'Âmbar', hue: 70, strength: 1.1 },
  graphite: { name: 'Grafite', hue: 121, strength: 0 },
};
export const MUTE_KEYS = { '': 'Nenhum', 'CommandOrControl+Shift+M': 'Ctrl + Shift + M', 'Alt+M': 'Alt + M', F8: 'F8', F9: 'F9', Insert: 'Insert' };
const oneOf = (...list) => (v) => list.includes(v);
const between = (min, max) => (v) => Number.isFinite(v) && v >= min && v <= max;
const isSwitch = (v) => typeof v === 'boolean';
const isId = (v) => typeof v === 'string' && v.length < 200;
const VALID = {
  theme: (v) => v === 'own' || Object.hasOwn(THEMES, v), hue: between(0, 360), strength: between(0, 1.6),
  background: oneOf('glow', 'plain', 'banner'), falling: oneOf('off', 'light', 'water', 'snow'), blur: isSwitch, motion: isSwitch, size: oneOf(90, 100, 110, 125),
  approve: oneOf('all', 'strangers', 'none'), autoplay: oneOf('always', 'hover', 'never'), pauseAway: isSwitch, router: isSwitch,
  asks: isSwitch, lyrics: isSwitch, storage: oneOf(0, 500, 1000, 2000, 5000, 10000, 20000, 50000), mic: isId, speaker: isId, noise: oneOf('off', 'normal', 'strong'), echo: isSwitch, gain: isSwitch, autoVoice: isSwitch, entrances: isSwitch, muteKey: (v) => Object.hasOwn(MUTE_KEYS, v),
};

const DEFAULTS = {
  theme: 'moss', hue: 235, strength: 1, background: 'glow', falling: 'off', blur: true, motion: true, size: 100,
  approve: 'all', // who waits for my answer before coming into my room
  autoplay: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'hover' : 'always', pauseAway: true, router: true,
  asks: true, // others may add songs when my Spotify plays in the call
  lyrics: true,
  storage: 0, // MB for the photos and files of the groups, 0 for no limit
  mic: '', speaker: '', noise: 'strong', echo: true, gain: true, autoVoice: true, entrances: true, muteKey: '',
};
export const prefs = { ...DEFAULTS };
try {
  for (const [k, v] of Object.entries(JSON.parse(localStorage.prefs || '{}'))) if (Object.hasOwn(VALID, k) && VALID[k](v)) prefs[k] = v;
} catch { /* defaults */ }

const onChange = [];
export const whenPrefsChange = (fn) => onChange.push(fn);
export function setPref(key, value) {
  if (!VALID[key](value) || prefs[key] === value) return;
  prefs[key] = value;
  localStorage.prefs = JSON.stringify(prefs);
  onChange.forEach((fn) => fn(key));
  changed();
}
export function resetLook() {
  for (const key of ['theme', 'hue', 'strength', 'background', 'falling', 'blur', 'motion', 'size']) setPref(key, DEFAULTS[key]);
}
