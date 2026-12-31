/* Taking in what others hand over: each piece is checked, and only what was new
   is returned. Also how a group ends here. */
import { state, changed } from '../../state.js';
import { nearby } from '../contact.js';
import { call } from '../friends.js';
import { leave } from '../room.js';
import { PEOPLE, KEEP, checkPerson, checkMessage, checkFelt, lacksFile, lockOf, saveGroup, forgetGroup, dontSave } from '../group-data.js';
import { groups, past, here, isIn, isOut, peopleOf, tell, tidy, me, KEY } from './book.js';
import { settle } from './rooms.js';

const JUST_NOW = 120000; // clocks differ a little between PCs

/* ---------- taking in: each returns only what was new ---------- */

export async function takePeople(g, list) {
  const fresh = [];
  for (const raw of Array.isArray(list) ? list.slice(0, 200) : []) {
    const known = g.people[raw?.code];
    if (raw?.code === me || known?.at >= raw?.at) continue;
    const p = await checkPerson(g.id, raw);
    if (!p || (!p.out && !isIn(g, p.code) && peopleOf(g).length >= PEOPLE)) continue;
    const isNew = !p.out && !isIn(g, p.code);
    g.people[p.code] = { ...p, look: known?.look };
    fresh.push(p);
    if (p.out) here.delete(`${g.id}/${p.code}`);
    else if (isNew && isIn(g, p.code)) {
      if (!nearby(p.code)) call(p.code);
      if (p.since > g.people[me].since && Math.abs(Date.now() - p.since) < JUST_NOW) tell('joined', g, p);
    }
  }
  if (fresh.length) { saveGroup(g); tidy(); changed(); }
  return fresh;
}

export const isKept = (g, id) => g.messages.some((m) => m.id === id);
export function forgetFelt(g) { // about messages that are gone
  const ids = new Set(g.messages.map((m) => m.id)), all = Object.entries(g.felt);
  if (all.some(([, f]) => !ids.has(f.m))) g.felt = Object.fromEntries(all.filter(([, f]) => ids.has(f.m)));
}
export async function takeFelt(g, list) {
  const fresh = [];
  for (const raw of Array.isArray(list) ? list.slice(0, 500) : []) {
    if (!raw || !isKept(g, raw.m) || g.felt[`${raw.m}/${raw.by}`]?.at >= raw.at) continue;
    const f = await checkFelt(g.id, raw, g.people[raw.by]?.pub);
    if (f) { g.felt = { ...g.felt, [`${f.m}/${f.by}`]: f }; fresh.push(f); }
  }
  if (fresh.length) { saveGroup(g); changed(); }
  return fresh;
}

export async function takeMessages(g, list) {
  const have = new Set(g.messages.map((m) => m.id)), fresh = [];
  let completed = false;
  const oldest = Math.max(g.cleared ?? 0, g.messages.length < KEEP ? 0 : g.messages[0].at);
  for (const raw of Array.isArray(list) ? list.slice(0, KEEP) : []) {
    const known = raw?.file && g.messages.find((m) => m.id === raw.id && lacksFile(m));
    if (known) { // it had come without the file, through someone on 2.5.5
      const m = await checkMessage(g.id, raw, g.people[raw.by]?.pub);
      if (m?.file && m.sig === known.sig) { g.messages = g.messages.map((x) => (x === known ? m : x)); completed = true; }
      continue;
    }
    if (!raw || have.has(raw.id) || raw.at < oldest) continue;
    const m = await checkMessage(g.id, raw, g.people[raw.by]?.pub);
    if (m) { have.add(m.id); fresh.push(m); }
  }
  if (!fresh.length) { if (completed) { saveGroup(g); changed(); } return fresh; }
  g.messages = [...g.messages, ...fresh].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).slice(-KEEP);
  forgetFelt(g);
  saveGroup(g);
  changed();
  return fresh;
}

// A newer version of the group itself, signed by its owner.
export async function takeInfo(g, info, key) {
  if (info.owner !== g.info.owner || info.rev <= g.info.rev) return false;
  if (info.gone) { g.info = info; end(g); tell('deleted', g); return true; }
  if (isOut(info, me)) { drop(g); tell('removed', g); return true; }
  const moved = info.lock !== g.info.lock;
  if (moved && (!KEY.test(key) || await lockOf(key) !== info.lock)) return false;
  g.info = info;
  if (moved) g.key = key;
  for (const { code } of info.removed) if (isOut(info, code)) here.delete(`${g.id}/${code}`);
  saveGroup(g);
  tidy();
  changed();
  settle(g);
  return true;
}

export const place = (g, code, room) => {
  const where = `${g.id}/${code}`;
  if (g.info.rooms.some((r) => r.id === room)) here.set(where, room); else here.delete(where);
  changed();
};

/* ---------- the end of a group ---------- */

// Kept out of sight for a while, to tell those who weren't online.
export function end(g) {
  groups.delete(g.id);
  past.set(g.id, Object.assign(g, { endedAt: Date.now(), messages: [], felt: {}, unread: 0 }));
  saveGroup(g);
  finish(g);
}
export function drop(g) { groups.delete(g.id); dontSave(g.id); forgetGroup(g.id); finish(g); }
function finish(g) {
  if (state.room?.group?.id === g.id) leave();
  for (const where of [...here.keys()]) if (where.startsWith(`${g.id}/`)) here.delete(where);
  setTimeout(tidy, 1000);
  changed();
}
