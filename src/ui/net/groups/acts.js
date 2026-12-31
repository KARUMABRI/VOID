// What I do in a group: writing, changing it, leaving, inviting and joining.
import { randomCode } from '../../util.js';
import { changed } from '../../state.js';
import { online, nearby } from '../contact.js';
import { call, blocked } from '../friends.js';
import { profile, GROUPS_SINCE } from '../profile.js';
import { PEOPLE, KEEP, TEXT, FEELINGS, cleanTitle, isCode, signInfo, signMe, signMessage, signFelt, lockOf, saveGroup } from '../group-data.js';
import { groups, here, joining, isIn, isOut, isOwner, peopleOf, inTurn, news, spread, tidy, me, KEY } from './book.js';
import { isKept, forgetFelt, end } from './take.js';
import { settle } from './rooms.js';

const WAIT = 30000; // for whoever invited me

export const createGroup = (name, look = {}) => inTurn(async () => {
  const id = crypto.randomUUID(), key = randomCode(4);
  const info = await signInfo({ id, rev: 1, name: cleanTitle(name), color: look.color ?? profile.color, photo: look.photo ?? null, banner: null, rooms: [{ id: 'geral-1', name: 'Geral' }], removed: [], lock: await lockOf(key), gone: false });
  const g = { id, key, info, people: { [me]: await signMe(id, profile) }, messages: [], felt: {}, unread: 0, quiet: false };
  groups.set(id, g);
  saveGroup(g);
  changed();
  return g;
});

async function change(g, what, key = g.key) {
  g.info = await signInfo({ ...g.info, ...what, rev: g.info.rev + 1, lock: await lockOf(key) });
  g.key = key;
  saveGroup(g);
  spread(g, news(g));
  changed();
  settle(g);
}
export const editGroup = (g, what) => inTurn(async () => { if (isOwner(g)) await change(g, what); });
// The key changes, so the old one opens nothing any more.
export const removePerson = (g, code) => inTurn(async () => {
  if (!isOwner(g) || code === me) return;
  const c = nearby(code);
  await change(g, { removed: [...g.info.removed.filter((r) => r.code !== code), { code, at: Math.max(Date.now(), g.people[code]?.at ?? 0), back: false }] }, randomCode(4));
  here.delete(`${g.id}/${code}`);
  c?.send({ ...news(g, null), g: g.id });
  setTimeout(tidy, 1000); // let the message out first
});

// re: the id of the message it answers.
export const say = (g, text, file = null, re = null) => inTurn(async () => {
  const words = String(text).trim().slice(0, TEXT);
  if (!words && !file) return;
  const m = await signMessage(g.id, words, g.messages.at(-1)?.at ?? 0, file, re);
  g.messages = [...g.messages, m].slice(-KEEP);
  forgetFelt(g);
  saveGroup(g);
  spread(g, { t: 'g-msgs', list: [m] });
  changed();
});
// Adds my emoji to a message, or takes it back.
export const feel = (g, id, emoji) => inTurn(async () => {
  const key = `${id}/${me}`, was = g.felt[key]?.e ?? [];
  const now = was.includes(emoji) ? was.filter((e) => e !== emoji) : [...was, emoji].slice(-FEELINGS);
  if (!isKept(g, id)) return;
  const f = await signFelt(g.id, id, now, g.felt[key]?.at);
  g.felt = { ...g.felt, [key]: f };
  saveGroup(g);
  spread(g, { t: 'g-felt', list: [f] });
  changed();
});
export function setQuiet(g, quiet) { g.quiet = quiet; saveGroup(g); changed(); }

export const leaveGroup = (g) => inTurn(async () => {
  if (isOwner(g)) return;
  const gone = await signMe(g.id, profile, g.people[me], { out: true });
  spread(g, { t: 'g-people', list: [gone] });
  g.people[me] = gone;
  end(g);
});
export const deleteGroup = (g) => inTurn(async () => {
  if (!isOwner(g)) return;
  g.info = await signInfo({ ...g.info, rev: g.info.rev + 1, rooms: [], photo: null, banner: null, gone: true });
  spread(g, news(g, null));
  end(g);
});

/* ---------- inviting ---------- */

const isOld = (c) => !!c?.version && c.version < GROUPS_SINCE; // their version arrives with their profile
export const inviteCode = (g) => `${me}-${g.key}`;
export function readInvite(text) {
  const words = String(text).toLowerCase().replace(/[^a-z0-9]/g, '').match(/.{4}/g) ?? [];
  const [from, key] = [words.slice(0, 4).join('-'), words.slice(4).join('-')];
  return isCode(from) && KEY.test(key) ? { from, key } : null;
}

// Returns 'ok', 'offline', 'outdated', 'already', 'full' or 'removed'.
export async function inviteTo(g, code) {
  const c = online.get(code);
  if (!c) return 'offline';
  if (isOld(c)) return 'outdated';
  if (isIn(g, code)) return 'already';
  if (peopleOf(g).length >= PEOPLE) return 'full';
  if (isOut(g.info, code)) {
    if (!isOwner(g)) return 'removed';
    await editGroup(g, { removed: g.info.removed.map((r) => (r.code === code ? { ...r, back: true } : r)) });
  }
  c.send({ t: 'g-invite', name: g.info.name, key: g.key });
  return 'ok';
}

// Resolves to [result, group]: 'ok', 'already', 'self', 'nobody', 'blocked', 'outdated', 'gone', 'removed' or 'full'.
export function joinGroup({ from, key }) {
  const mine = [...groups.values()].find((g) => g.key === key);
  if (mine) return Promise.resolve(['already', mine]);
  if (from === me) return Promise.resolve(['self']);
  if (isOld(online.get(from))) return Promise.resolve(['outdated']);
  joining.get(from)?.end('nobody');
  return new Promise((resolve) => {
    const again = setInterval(() => call(from), 7000);
    const timer = setTimeout(() => j.end(blocked.has(from) ? 'blocked' : 'nobody'), WAIT);
    const j = { key, end(result, g) {
      clearInterval(again);
      clearTimeout(timer);
      setTimeout(() => { if (joining.get(from) === j) joining.delete(from); tidy(); }, 5000);
      resolve([result, g]);
    } };
    joining.set(from, j);
    const c = nearby(from);
    if (c) c.send({ t: 'g-join', key }); else call(from);
  });
}
