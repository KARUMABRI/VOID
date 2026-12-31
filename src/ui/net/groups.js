/* Groups: a lasting circle of people with a chat and rooms of its own. No server
   keeps them. Every member has a copy, and when two members meet, each hands
   over what the other is missing. What is new is passed on to whoever the
   sender could not reach. */
import { randomCode } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { prefs } from '../prefs.js';
import { mates, online, nearby, whenJoined, whenGone, DEFAULT_COLOR } from './contact.js';
import { ownClips, find, askFor, isAsking } from './clips.js';
import { circle, call, friends, blocked, isFriend } from './friends.js';
import { identity } from './identity.js';
import { profile, cleanName, textPart, imageParts, whenProfileArrives, GROUPS_SINCE } from './profile.js';
import { join, leave } from './room.js';
import {
  PEOPLE, KEEP, TEXT, FEELINGS, cleanTitle, isCode, signInfo, signMe, signMessage, signFelt, checkInfo, checkPerson, checkMessage, checkFelt, lacksFile,
  lockOf, proofOf, roomCode, loadGroups, saveGroup, forgetGroup, dontSave,
} from './group-data.js';

const PART = 11000;        // bytes per message; the data channel refuses 16 KB or more
const WAIT = 30000;        // for whoever invited me
const JUST_NOW = 120000;   // clocks differ a little between PCs
const REMEMBER = 90 * 86400000; // a group I left, to tell those who still count on me
const KEY = /^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/;
const me = identity.code;

/* A group: { id, key, info, people: { code: signed entry }, messages, felt, unread, quiet }.
   felt: "message/person" -> their reactions, signed.
   info and each entry are described in group-data.js. */
export const groups = new Map();
export const privates = new Map(); // conversations with one friend: { dm: their code, ... }, see private.js
export const chatOf = (id) => groups.get(id) ?? privates.get(id);
export const chats = () => [...groups.values(), ...privates.values()];
const past = new Map();    // the ones I left or deleted
const here = new Map();    // "group/person" -> the room of the group they are in
const joining = new Map(); // code of who invited me -> { key, end }

for (const g of await loadGroups()) {
  g.felt ??= {};
  if (g.dm) privates.set(g.id, g);
  else if (!g.endedAt) groups.set(g.id, g);
  else if (Date.now() - g.endedAt < REMEMBER) past.set(g.id, g);
  else forgetGroup(g.id);
}

const heard = [];
export const onGroupNews = (fn) => heard.push(fn); // fn(kind, group, extra)
const tell = (kind, g, extra) => heard.forEach((fn) => fn(kind, g, extra));

// Strictly one thing at a time: most steps wait for a signature to be checked.
let line = Promise.resolve();
function inTurn(fn) {
  const done = line.then(fn);
  line = done.catch((e) => console.warn('group', e));
  return done;
}

/* ---------- who is in ---------- */

const removal = (info, code) => info.removed.find((r) => r.code === code);
const isOut = (info, code) => removal(info, code)?.back === false;
export function isIn(g, code) {
  const p = g.people[code], r = removal(g.info, code);
  return !!p && !p.out && (!r || (r.back && p.at > r.at));
}
export const peopleOf = (g) => Object.values(g.people).filter((p) => isIn(g, p.code));
const others = (g) => peopleOf(g).map((p) => p.code).filter((code) => code !== me);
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
function tidy() { for (const code of [...mates.keys()]) if (!circle.has(code)) mates.drop(code); }

/* ---------- sending ---------- */

const bytes = (x) => new TextEncoder().encode(JSON.stringify(x)).length;
function inParts(t, list) {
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
const bare = ({ look, ...p }) => p; // how they look stays on this PC
const news = (g, key = g.key) => ({ t: 'g-info', info: g.info, key });

// To everyone in the group who is online and hasn't got it yet.
function spread(g, messages, had = []) {
  const all = new Set([me, ...had]);
  const to = others(g).filter((code) => !all.has(code) && nearby(code));
  to.forEach((code) => all.add(code));
  for (const code of to) for (const m of [messages].flat()) nearby(code).send({ ...m, g: g.id, had: [...all] });
}
const hadIt = (m, from) => [from, ...(Array.isArray(m.had) ? m.had.filter(isCode).slice(0, PEOPLE * 2) : [])];

const greeted = new WeakMap(); // contact -> groups already compared with them
async function greet(g, c) {
  const done = greeted.get(c) ?? greeted.set(c, new Set()).get(c);
  if (done.has(g.id)) return;
  done.add(g.id);
  c.send(await hello(g));
}
// Only once they have said hello: before that, they may not know I'm in.
function introduce(c) {
  if (c?.scope !== 'mate' || c.introduced) return;
  c.introduced = true;
  for (const part of [textPart(), ...imageParts('avatar'), ...imageParts('banner')]) c.send(part);
}
const hello = async (g) => ({
  t: 'g-hi', g: g.id, rev: g.info.rev, me: bare(g.people[me]), proof: await proofOf(g, me), room: roomOf(g, me),
  who: Object.fromEntries(Object.values(g.people).slice(-100).map((p) => [p.code, p.at])),
  have: g.messages.filter((m) => !lacksFile(m)).map((m) => m.id), from: g.messages.length < KEEP ? 0 : g.messages[0].at,
});

whenJoined((c) => {
  if (c.scope === 'room') return;
  if (c.scope === 'mate') c.send({ t: 'mate', asking: friends.has(c.key) });
  inTurn(async () => {
    if (joining.has(c.key)) c.send({ t: 'g-join', key: joining.get(c.key).key });
    for (const g of groups.values()) if (isIn(g, c.key)) await greet(g, c);
  });
});
whenGone((c) => {
  if (c.scope !== 'room') for (const g of groups.values()) here.delete(`${g.id}/${c.key}`);
});

/* ---------- taking in: each returns only what was new ---------- */

async function takePeople(g, list) {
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

const isKept = (g, id) => g.messages.some((m) => m.id === id);
function forgetFelt(g) { // about messages that are gone
  const ids = new Set(g.messages.map((m) => m.id)), all = Object.entries(g.felt);
  if (all.some(([, f]) => !ids.has(f.m))) g.felt = Object.fromEntries(all.filter(([, f]) => ids.has(f.m)));
}
async function takeFelt(g, list) {
  const fresh = [];
  for (const raw of Array.isArray(list) ? list.slice(0, 500) : []) {
    if (!raw || !isKept(g, raw.m) || g.felt[`${raw.m}/${raw.by}`]?.at >= raw.at) continue;
    const f = await checkFelt(g.id, raw, g.people[raw.by]?.pub);
    if (f) { g.felt = { ...g.felt, [`${f.m}/${f.by}`]: f }; fresh.push(f); }
  }
  if (fresh.length) { saveGroup(g); changed(); }
  return fresh;
}

async function takeMessages(g, list) {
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
async function takeInfo(g, info, key) {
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

const place = (g, code, room) => {
  const where = `${g.id}/${code}`;
  if (g.info.rooms.some((r) => r.id === room)) here.set(where, room); else here.delete(where);
  changed();
};

/* ---------- what the others say ---------- */

// What someone with these messages is missing.
export const handOver = (g, have, from) => {
  const known = new Set(have);
  return [...inParts('g-msgs', g.messages.filter((x) => !known.has(x.id) && !(x.at < from))), ...inParts('g-felt', Object.values(g.felt))].map((part) => ({ ...part, g: g.id }));
};
const talking = (code, m) => { const g = chatOf(m.g); return g && isIn(g, code) && (!g.dm || isFriend(code)) ? g : null; };

const answers = {
  // Someone with an invitation.
  'g-join'(code, m, { reply }) {
    const g = [...groups.values()].find((x) => x.key === m.key);
    const no = (why) => reply({ t: 'g-no', key: m.key, why });
    if (!g) return no('gone');
    if (isOut(g.info, code)) return no('removed');
    if (!isIn(g, code) && peopleOf(g).length >= PEOPLE) return no('full');
    return reply({ ...news(g), t: 'g-welcome' });
  },
  'g-no'(code, m) {
    const j = joining.get(code);
    if (j?.key === m.key) j.end(['removed', 'full'].includes(m.why) ? m.why : 'gone');
  },
  async 'g-welcome'(code, m, { reply }) {
    const j = joining.get(code);
    if (!j || j.key !== m.key) return;
    const info = await checkInfo(m.info);
    if (!info || info.gone || isOut(info, me) || info.lock !== await lockOf(m.key)) { j.end('gone'); return; }
    const known = groups.get(info.id), was = known ?? past.get(info.id);
    if (was && was.info.owner !== info.owner) { j.end('gone'); return; }
    if (known) { await takeInfo(known, info, m.key); j.end('already', known); return; }
    const g = { id: info.id, key: m.key, info, people: was?.people ?? {}, messages: [], felt: {}, unread: 0, quiet: false };
    g.people[me] = await signMe(g.id, profile, g.people[me], { after: removal(info, me)?.at });
    past.delete(g.id);
    groups.set(g.id, g);
    saveGroup(g);
    if (nearby(code)) await greet(g, nearby(code)); else reply(await hello(g));
    j.end('ok', g);
    tell('entered', g);
    changed();
  },

  // Someone comparing their copy with mine.
  async 'g-hi'(code, m, { reply, admit }) {
    const left = past.get(m.g), g = groups.get(m.g);
    if (left) reply({ g: left.id, ...(left.info.gone ? news(left, null) : { t: 'g-people', list: [bare(left.people[me])] }) });
    if (!g) return;
    if (isOut(g.info, code)) { reply({ ...news(g, null), g: g.id }); return; }
    if (!isIn(g, code) && (m.me?.code !== code || m.proof !== await proofOf(g, code))) {
      if (m.rev > g.info.rev) reply({ t: 'g-old', g: g.id, rev: g.info.rev }); // perhaps my key is the old one
      return;
    }
    const fresh = m.me?.code === code ? await takePeople(g, [m.me]) : [];
    if (!isIn(g, code)) return;
    admit();
    place(g, code, m.room);
    spread(g, inParts('g-people', fresh), [code]);
    if (nearby(code)) await greet(g, nearby(code));
    introduce(nearby(code));
    if (m.rev < g.info.rev) reply({ ...news(g), g: g.id });
    const missing = [
      ...inParts('g-people', Object.values(g.people).filter((p) => p.code !== code && !(m.who?.[p.code] >= p.at)).map(bare)),
      ...handOver(g, Array.isArray(m.have) ? m.have : [], m.from),
    ];
    for (const part of missing) reply({ ...part, g: g.id });
  },
  async 'g-old'(code, m, { reply }) {
    const g = groups.get(m.g);
    if (!g || !isIn(g, code) || !(g.info.rev > m.rev)) return;
    reply({ ...news(g), g: g.id });
    reply(await hello(g));
  },

  async 'g-info'(code, m) {
    const g = groups.get(m.g), info = g && await checkInfo(m.info);
    if (!info || info.id !== g.id) return;
    const told = others(g).filter(nearby); // before a farewell empties the group
    if (!await takeInfo(g, info, m.key)) return;
    if (groups.has(g.id)) spread(g, news(g), hadIt(m, code));
    else if (info.gone) for (const c of told) if (!hadIt(m, code).includes(c)) nearby(c)?.send({ ...news(g, null), g: g.id, had: [...told, me] });
  },
  async 'g-people'(code, m) {
    const g = groups.get(m.g);
    if (g && isIn(g, code)) spread(g, inParts('g-people', await takePeople(g, m.list)), hadIt(m, code));
  },
  async 'g-felt'(code, m) {
    const g = talking(code, m);
    if (g) spread(g, inParts('g-felt', await takeFelt(g, m.list)), hadIt(m, code));
  },
  async 'g-msgs'(code, m, { reply }) {
    const g = talking(code, m);
    if (!g) return;
    const fresh = await takeMessages(g, m.list);
    if (g.dm) reply({ t: 'g-got', g: g.id, ids: (Array.isArray(m.list) ? m.list : []).map((x) => x?.id).filter((id) => isKept(g, id)) });
    spread(g, inParts('g-msgs', fresh), hadIt(m, code));
    const unseen = fresh.filter((x) => x.by !== me);
    if (!unseen.length || isLooking(g)) return;
    g.unread += unseen.length;
    changed();
    tell('messages', g, unseen);
  },
  'g-in'(code, m) {
    const g = groups.get(m.g);
    if (g && isIn(g, code)) place(g, code, m.room);
  },
  'g-invite'(code, m) {
    const c = online.get(code), name = cleanTitle(m.name);
    if (!c || !name || !KEY.test(m.key) || [...groups.values()].some((g) => g.key === m.key)) return;
    tell('invite', null, { from: c, name, key: m.key });
  },
};
export const onChatMessage = (type, fn) => { answers[type] = fn; };
circle.message = (code, m, how) => (Object.hasOwn(answers, m.t) ? inTurn(() => answers[m.t](code, m, how)) : undefined);

/* ---------- reading ---------- */

const isLooking = (g) => state.view === 'group' && state.group === g.id && document.hasFocus();
onRender(() => {
  const g = chatOf(state.group);
  if (g?.unread && isLooking(g)) { g.unread = 0; saveGroup(g); changed(); }
});
addEventListener('focus', changed);

/* ---------- what I do ---------- */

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

// Kept out of sight for a while, to tell those who weren't online.
function end(g) {
  groups.delete(g.id);
  past.set(g.id, Object.assign(g, { endedAt: Date.now(), messages: [], felt: {}, unread: 0 }));
  saveGroup(g);
  finish(g);
}
function drop(g) { groups.delete(g.id); dontSave(g.id); forgetGroup(g.id); finish(g); }
function finish(g) {
  if (state.room?.group?.id === g.id) leave();
  for (const where of [...here.keys()]) if (where.startsWith(`${g.id}/`)) here.delete(where);
  setTimeout(tidy, 1000);
  changed();
}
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

/* ---------- rooms ---------- */

// For home.js: the code never shows, and stays in the group.
export const roomTicket = async (g, room, more) => [await roomCode(g, room), { group: { id: g.id, room }, allowed: (code) => isIn(g, code), ...more }];

// The group changed while I was in one of its rooms: follow it.
async function settle(g) {
  const at = state.room?.group;
  if (at?.id !== g.id) return;
  if (!g.info.rooms.some((r) => r.id === at.room)) { leave(); return; }
  const { voice } = state;
  const [code, options] = await roomTicket(g, at.room, { voice: voice ? { muted: voice.muted, deaf: voice.deaf } : false });
  if (state.room?.group === at && state.room.code !== code) join(code, options).catch((e) => console.warn('group room', e));
}

let told = null;
onRender(() => {
  const now = state.room?.group ?? null;
  if (now?.id === told?.id && now?.room === told?.room) return;
  const ids = new Set([told?.id, now?.id]);
  told = now;
  for (const id of ids) if (groups.has(id)) spread(groups.get(id), { t: 'g-in', room: roomOf(groups.get(id), me) });
});

/* ---------- the banner: from whoever has it, the owner first ---------- */

const picturesOf = (g) => [g.info.banner?.still, prefs.autoplay === 'never' ? null : g.info.banner?.clip].filter(Boolean);
ownClips(() => [...groups.values()].flatMap((g) => [g.info.banner?.still, g.info.banner?.clip]).filter(Boolean));
async function fetchBanner(g, again = false) {
  for (const hash of picturesOf(g)) {
    if (isAsking(hash) || await find(hash) || isAsking(hash)) continue;
    const near = others(g).sort((a, b) => isOwner(g, b) - isOwner(g, a)).map(nearby).filter(Boolean);
    if (again) for (const c of near) c.without?.delete(hash);
    const c = near.find((x) => !x.without?.has(hash));
    if (c) askFor(c, hash);
  }
}
setInterval(() => groups.forEach((g) => fetchBanner(g)), 2000);
setInterval(() => groups.forEach((g) => fetchBanner(g, true)), 60000); // someone may have got it since

/* ---------- a new name, colour or sound ---------- */

const outdated = (g) => g.people[me].name !== cleanName(profile.name) || g.people[me].color !== profile.color || g.people[me].sound !== profile.sounds.group;
let refreshing = false;
onRender(() => {
  if (refreshing || ![...groups.values()].some(outdated)) return;
  refreshing = true;
  setTimeout(() => inTurn(async () => {
    refreshing = false;
    for (const g of groups.values()) {
      if (!outdated(g)) continue;
      g.people[me] = await signMe(g.id, profile, g.people[me]);
      saveGroup(g);
      spread(g, { t: 'g-people', list: [g.people[me]] });
    }
    changed();
  }), 1500);
});
