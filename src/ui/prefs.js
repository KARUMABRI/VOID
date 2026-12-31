// How the app looks and behaves on this PC only. Nobody else sees these.
import { changed } from './state.js';

export const THEMES = { // hue, and how strong the colour is
  moss: { name: 'Musgo', hue: 121, strength: 1 }, forest: { name: 'Floresta', hue: 160, strength: 1 },
  ocean: { name: 'Oceano', hue: 235, strength: 1.15 }, violet: { name: 'Violeta', hue: 295, strength: 1.3 },
  rose: { name: 'Rosa', hue: 355, strength: 1.2 }, amber: { name: 'Âmbar', hue: 70, strength: 1.1 },
  graphite: { name: 'Grafite', hue: 121, strength: 0 },
};
const oneOf = (...list) => (v) => list.includes(v);
const between = (min, max) => (v) => Number.isFinite(v) && v >= min && v <= max;
const isSwitch = (v) => typeof v === 'boolean';
const VALID = {
  theme: (v) => v === 'own' || Object.hasOwn(THEMES, v), hue: between(0, 360), strength: between(0, 1.6),
  background: oneOf('glow', 'plain', 'banner'), blur: isSwitch, motion: isSwitch, size: oneOf(90, 100, 110, 125),
  autoplay: oneOf('always', 'hover', 'never'), pauseAway: isSwitch, router: isSwitch,
};

const DEFAULTS = {
  theme: 'moss', hue: 235, strength: 1, background: 'glow', blur: true, motion: true, size: 100,
  autoplay: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'hover' : 'always', pauseAway: true, router: true,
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
  for (const key of ['theme', 'hue', 'strength', 'background', 'blur', 'motion', 'size']) setPref(key, DEFAULTS[key]);
}
