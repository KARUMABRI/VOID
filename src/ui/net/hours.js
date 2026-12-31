/* The games of the last seven days, counted on this PC. Only the friends I
   choose are told; everybody else gets an empty list. */
import { visible } from '../util.js';
import { changed } from '../state.js';
import { prefs, whenPrefsChange } from '../prefs.js';
import { handle, online, whenJoined } from './contact.js';
import { profile } from './profile.js';

const DAYS = 7, SHOWN = 5;
const TICK = 30000, GAP = 150000; // a longer silence means the PC was asleep
const MINUTE = 60000;

let played = {}; // "2026-12-31" -> { game: ms }
try { played = JSON.parse(localStorage.played || '{}'); } catch { /* start again */ }
const dayOf = (at) => new Date(at).toLocaleDateString('sv'); // year-month-day, in local time
function tidy() {
  const first = dayOf(Date.now() - (DAYS - 1) * 86400000);
  for (const day of Object.keys(played)) if (day < first) delete played[day];
}
tidy();

// [{ name, ms }], the most played first.
export function mine() {
  const sum = new Map();
  for (const games of Object.values(played)) for (const [name, ms] of Object.entries(games)) sum.set(name, (sum.get(name) ?? 0) + ms);
  return [...sum].map(([name, ms]) => ({ name, ms })).filter((g) => g.ms >= MINUTE).sort((a, b) => b.ms - a.ms).slice(0, SHOWN);
}

let last = null; // { name, at }
export function count(now = Date.now()) {
  const name = profile.game?.name ?? null;
  const gone = last ? now - last.at : 0;
  if (last?.name && gone > 0 && gone < GAP) {
    const today = played[dayOf(now)] ??= {};
    today[last.name] = (today[last.name] ?? 0) + gone;
    tidy();
    localStorage.played = JSON.stringify(played);
  }
  last = { name, at: now };
  refresh();
}
window.desktop.onGame(() => count()); // profile.js heard it first, so the game there is the new one
setInterval(count, TICK);
export function forget() { played = {}; delete localStorage.played; refresh(); }

/* ---------- telling ---------- */

export const mayKnow = (code) => prefs.hours === 'all' || (prefs.hours === 'some' && prefs.hoursFor.includes(code));
const part = (code) => ({ t: 'hours', list: mayKnow(code) ? mine().map((g) => [g.name, Math.round(g.ms / MINUTE)]) : [] });
const told = new WeakMap(); // contact -> what they last got
function tell(c) {
  const now = part(c.key), text = JSON.stringify(now);
  if (text === (told.get(c) ?? '{"t":"hours","list":[]}')) return;
  told.set(c, text);
  c.send(now);
}
profile.hours = mine();
function refresh() {
  const now = mine();
  if (JSON.stringify(now.map((g) => [g.name, Math.round(g.ms / MINUTE)])) !== JSON.stringify(profile.hours.map((g) => [g.name, Math.round(g.ms / MINUTE)]))) { profile.hours = now; changed(); }
  for (const c of online.values()) tell(c);
}
whenJoined((c) => { if (c.scope === 'friend') tell(c); });
whenPrefsChange((key) => { if (key === 'hours' || key === 'hoursFor') refresh(); });

handle('hours', (c, m) => {
  const list = (Array.isArray(m.list) ? m.list : []).slice(0, SHOWN).filter((x) => Array.isArray(x) && typeof x[0] === 'string' && visible(x[0]).trim() && Number.isFinite(x[1]) && x[1] >= 1 && x[1] <= DAYS * 1440);
  c.hours = list.map(([name, minutes]) => ({ name: visible(name).slice(0, 80), ms: Math.round(minutes) * MINUTE }));
  changed();
}, ['friend']);
