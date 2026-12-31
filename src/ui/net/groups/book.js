/* The groups and private chats on this PC, who is in each, and how something
   reaches everybody in one. The rest of this folder works on these. */
import { state } from '../../state.js';
import { mates, nearby, DEFAULT_COLOR } from '../contact.js';
import { circle, friends } from '../friends.js';
import { identity } from '../identity.js';
import { profile, whenProfileArrives } from '../profile.js';
import { PEOPLE, isCode, loadGroups, saveGroup, forgetGroup } from '../group-data.js';

const PART = 11000; // bytes per message; the data channel refuses 16 KB or more
const REMEMBER = 90 * 86400000; // a group I left, to tell those who still count on me
export const KEY = /^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/;
export const me = identity.code;

/* A group: { id, key, info, people: { code: signed entry }, messages, felt, unread, quiet }.
   felt: "message/person" -> their reactions, signed.
   info and each entry are described in group-data.js. */
export const groups = new Map();
export const privates = new Map(); // conversations with one friend: { dm: their code, ... }, see private.js
export const chatOf = (id) => groups.get(id) ?? privates.get(id);
export const chats = () => [...groups.values(), ...privates.values()];
export const past = new Map();    // the ones I left or deleted
export const here = new Map();    // "group/person" -> the room of the group they are in
export const joining = new Map(); // code of who invited me -> { key, end }

for (const g of await loadGroups()) {
  g.felt ??= {};
  if (g.dm) privates.set(g.id, g);
  else if (!g.endedAt) groups.set(g.id, g);
  else if (Date.now() - g.endedAt < REMEMBER) past.set(g.id, g);
  else forgetGroup(g.id);
}

const heard = [];
export const onGroupNews = (fn) => heard.push(fn); // fn(kind, group, extra)
export const tell = (kind, g, extra) => heard.forEach((fn) => fn(kind, g, extra));

// Strictly one thing at a time: most steps wait for a signature to be checked.
let line = Promise.resolve();
export function inTurn(fn) {
  const done = line.then(fn);
  line = done.catch((e) => console.warn('group', e));
  return done;
}

/* ---------- who is in ---------- */

export const removal = (info, code) => info.removed.find((r) => r.code === code);
export const isOut = (info, code) => removal(info, code)?.back === false;
export function isIn(g, code) {
  const p = g.people[code], r = removal(g.info, code);
  return !!p && !p.out && (!r || (r.back && p.at > r.at));
}
export const peopleOf = (g) => Object.values(g.people).filter((p) => isIn(g, p.code));
export const others = (g) => peopleOf(g).map((p) => p.code).filter((code) => code !== me);
export const isOwner = (g, code = me) => g.info.owner === code;
export const roomOf = (g, code) => (code === me ? (state.room?.group?.id === g.id ? state.room.group.room : null) : here.get(`${g.id}/${code}`) ?? null);

// How someone in the group looks: live if they are online, remembered if not.
export function personIn(g, code) {
  if (code === me) return profile;
  const p = g.people[code], c = nearby(code);
  if (c?.name) return c;
  if (g.dm) { const f = friends.get(code); return { ...f, name: f?.name || 'Alguém', color: f?.color ?? DEFAULT_COLOR, code, game: null }; }
  return { ...p?.look, name: friends.get(code)?.name || p?.name || 'Alguém', color: p?.color, code, game: null };
}
whenProfileArrives((c) => {
  if (c.scope === 'room') return;
  for (const g of groups.values()) {
    const p = g.people[c.key];
    if (!p || (p.look?.avatar === c.avatar && p.look.style === c.style)) continue;
    p.look = { avatar: c.avatar, style: c.style, clips: c.clips };
    saveGroup(g);
  }
});

circle.codes = () => [...new Set([...joining.keys(), ...[...groups.values()].flatMap(others)])];
circle.has = (code) => joining.has(code) || [...groups.values()].some((g) => isIn(g, code));
export function tidy() { for (const code of [...mates.keys()]) if (!circle.has(code)) mates.drop(code); }

/* ---------- sending ---------- */

const bytes = (x) => new TextEncoder().encode(JSON.stringify(x)).length;
export function inParts(t, list) {
  const parts = [];
  let room = 0;
  for (const x of list) {
    const size = bytes(x);
    if (size > room) { parts.push({ t, list: [] }); room = PART; }
    parts.at(-1).list.push(x);
    room -= size;
  }
  return parts;
}
export const bare = ({ look, ...p }) => p; // how they look stays on this PC
export const news = (g, key = g.key) => ({ t: 'g-info', info: g.info, key });

// To everyone in the group who is online and hasn't got it yet.
export function spread(g, messages, had = []) {
  const all = new Set([me, ...had]);
  const to = others(g).filter((code) => !all.has(code) && nearby(code));
  to.forEach((code) => all.add(code));
  for (const code of to) for (const m of [messages].flat()) nearby(code).send({ ...m, g: g.id, had: [...all] });
}
export const hadIt = (m, from) => [from, ...(Array.isArray(m.had) ? m.had.filter(isCode).slice(0, PEOPLE * 2) : [])];

// Whether I have it in front of me right now.
export const isLooking = (g) => state.view === 'group' && state.group === g.id && document.hasFocus();
