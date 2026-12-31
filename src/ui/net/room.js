/* A room is up to 8 numbered seats on the broker, derived from its code. The
   code only leads people to each other. Everyone proves who they are (proof.js)
   and needs a pass from the host to come in (pass.js); until then nothing about
   the others, their screens or their voices goes to them. */
import { cleanSound } from '../entrances.js';
import { sha256, hex, randomCode } from '../util.js';
import { state, changed } from '../state.js';
import { openPeer, keepPeer, dial, onIncoming } from './broker.js';
import { members } from './contact.js';
import { identity } from './identity.js';
import { newOrigin, isOrigin, hostOf, signPass, mayStay } from './pass.js';
import { profile, wholeProfile, cleanName, cleanColor } from './profile.js';
import { knows, prove } from './proof.js';

export const SEATS = 8;
const RECALL = 8000;
const SOON = 1200; // a line that dropped is tried again right away, then every RECALL
const HOST_AWAY = 10 * 60000; // a host who crashed and returns within this finds the same room
const SULK = 60000;           // someone refused may ask again after this
const SILENCE = 20000;        // someone at the door who crashed never says goodbye

const onEntering = [], onLeaving = [], onTurnedAway = [], onOld = [];
export const whenEntered = (fn) => onEntering.push(fn);
export const beforeLeaving = (fn) => onLeaving.push(fn);
export const whenTurnedAway = (fn) => onTurnedAway.push(fn); // fn(why): 'refused', 'outdated' or 'gone'
export const whenOldVersionKnocks = (fn) => onOld.push(fn);  // fn(name)

export const newRoomCode = () => randomCode(3);

/* ---------- my pass, in case I drop and come back ---------- */

function remembered(code) {
  try {
    const kept = JSON.parse(localStorage.pass);
    if (kept.code === code && isOrigin(kept.origin)) return { ...kept, host: hostOf(kept.origin) === identity.code && Date.now() - kept.seen < HOST_AWAY };
  } catch { /* nothing kept */ }
  return { origin: null, pass: null, host: false };
}
const remember = ({ code, origin, pass, group }) => { if (!group) localStorage.pass = JSON.stringify({ code, origin, pass, seen: Date.now() }); };

/* ---------- going in and out ---------- */

/* mine: I'm opening it. group: { id, room } when it belongs to a group, where
   allowed(code) says who may come in. origin, pass: from an invitation.
   voice: how to enter the voice chat, { muted, deaf }, or false not to; left
   out, the settings decide.
   Returns 'in', 'waiting' (state.waiting has the room until someone lets me in),
   'full' or 'gave up'. */
let turn = 0;
export async function join(rawCode, { mine = false, open = false, group = null, allowed = null, origin = null, pass = null, voice } = {}) {
  const code = rawCode.trim().toLowerCase();
  leave();
  const me = ++turn;
  const kept = mine || group || origin ? { origin, pass, host: false } : remembered(code);
  const prefix = `telinha-${hex(await sha256(`room:${code}`)).slice(0, 32)}-`;
  const auth = hex(await sha256(`auth:${code}`));
  let peer = null, seat = 0;
  while (seat < SEATS && !(peer = await openPeer(prefix + seat))) seat++;
  if (!peer) return 'full';
  if (me !== turn) { peer.destroy(); return 'gave up'; } // meanwhile, another room was chosen

  const room = {
    code, prefix, auth, seat, peer, mine, open, group, allowed, voice, blocked: false, over: false, inside: false,
    origin: mine || group ? newOrigin() : kept.origin, pass: kept.pass,
    knocks: new Map(),   // seat -> someone who said who they are and isn't in the room with me (yet)
    empty: new Set(),    // seats where nobody answered
    old: new Set(),      // seats of people whose version is too old to come in
    refused: new Map(),  // code -> until when
    guests: new Set(),   // codes of who has been in, and may come back
    lines: new Set(),    // every connection, whoever is on it
    line: Promise.resolve(),
  };
  const stopPeer = keepPeer(peer);
  onIncoming(peer, (conn) => {
    const from = Number(conn.peer.slice(prefix.length));
    if (conn.peer.startsWith(prefix) && Number.isInteger(from) && from >= 0 && from < SEATS) setup(room, from, conn);
    else conn.close();
  }, { what: 'sala', onBlocked: () => cannotReach(room) });
  const call = room.call = (s) => {
    if (room.over || s === seat || members.has(s) || room.knocks.has(s)) return;
    dial(peer, prefix + s, (conn) => setup(room, s, conn), { what: 'sala', onBlocked: () => cannotReach(room), onMissing() { room.empty.add(s); settle(room); } });
  };
  // Later on, the higher seat is the one that calls again after a dropout.
  const timer = setInterval(() => {
    if (room.inside) remember(room);
    for (const k of room.knocks.values()) {
      if (Date.now() - k.seen > SILENCE) for (const conn of k.lines) conn.close(); else k.lines.at(-1).send({ t: 'ping' });
    }
    for (let s = 0; s < (room.inside ? seat : SEATS); s++) if (room.inside || !room.empty.has(s)) call(s);
  }, RECALL);
  // Closing the peer alone leaves some of its lines open.
  room.stop = () => { room.over = true; clearInterval(timer); for (const conn of [...room.lines]) conn.close(); stopPeer(); };
  if (mine || group || kept.host) enter(room); else { state.waiting = room; changed(); }
  for (let s = 0; s < SEATS; s++) call(s);
  return room.inside ? 'in' : 'waiting';
}

function enter(room) {
  room.inside = true;
  room.blocked = false;
  state.waiting = null;
  state.room = room;
  if (!room.group) localStorage.code = room.code;
  remember(room);
  onEntering.forEach((fn) => fn());
  changed();
}

export function leave() {
  turn++;
  const { room, waiting } = state;
  state.waiting = null;
  waiting?.stop();
  if (room) {
    onLeaving.forEach((fn) => fn());
    state.room = null;
    for (const seat of [...members.keys()]) members.drop(seat);
    room.stop();
  }
  if (room || waiting) changed();
}

function turnAway(room, why) {
  if (state.waiting !== room) return;
  leave();
  onTurnedAway.forEach((fn) => fn(why));
}

// Someone is there, but our networks don't let the PCs meet.
function cannotReach(room) {
  if (room.over || room.knocks.size || (room.inside && members.size)) return;
  room.blocked = true;
  changed();
}

/* ---------- meeting the others ---------- */

async function greet(room, conn) {
  const auth = await knows(conn, room.auth, identity.code);
  conn.told = room.inside && room.origin; // what they know about me
  conn.send({
    t: 'hello', auth, name: profile.name, color: profile.color, entrance: profile.sounds.call,
    live: state.share?.label ?? null, inside: room.inside, origin: room.origin, pass: room.pass,
  });
}

function setup(room, seat, conn) {
  room.lines.add(conn);
  prove(conn, {
    proven(_code, session) { conn.session = session; room.empty.delete(seat); return greet(room, conn); },
    message(code, m) {
      if (room.over) { conn.close(); return undefined; }
      if (m.t === 'hello') return meet(room, seat, conn, code, m);
      if (m.t === 'pass') return takePass(room, m);
      if (m.t === 'no') { if (room.knocks.get(seat)?.inside) turnAway(room, 'refused'); return undefined; }
      const k = room.knocks.get(seat);
      if (k?.lines.includes(conn)) k.seen = Date.now();
      const c = members.get(seat);
      return state.room === room && c?.owns(conn) ? c.receive(m) : undefined;
    },
    odd(m) { // before 2.5.5 nobody proved who they were
      if (m.t !== 'hello' || m.auth !== room.auth) return;
      if (room.inside) onOld.forEach((fn) => fn(cleanName(m.name)));
      room.old.add(seat);
      room.empty.add(seat); // they may be at the door of a room that is fine
      conn.close();
      settle(room);
    },
    gone() {
      room.lines.delete(conn);
      const k = room.knocks.get(seat);
      if (k?.lines.includes(conn)) {
        k.lines = k.lines.filter((line) => line !== conn);
        if (!k.lines.length) { room.knocks.delete(seat); changed(); settle(room); }
      }
      if (state.room === room) members.lost(seat, conn);
      if (seat < room.seat && !room.over) setTimeout(() => room.call(seat), SOON);
    },
  });
}

async function meet(room, seat, conn, code, m) {
  if (m.auth !== await knows(conn, room.auth, code)) { conn.close(); return; }
  if (state.room === room && members.get(seat)?.owns(conn)) return; // said again, now with a pass
  let k = room.knocks.get(seat);
  if (k?.session !== conn.session) k = { room, seat, code, session: conn.session, lines: [] };
  if (!k.lines.includes(conn)) k.lines.push(conn);
  Object.assign(k, {
    seen: Date.now(), name: cleanName(m.name), color: cleanColor(m.color), entrance: cleanSound(m.entrance), live: m.live,
    inside: m.inside === true, origin: isOrigin(m.origin) ? m.origin : null, pass: m.pass ?? null,
  });
  room.knocks.set(seat, k);
  room.blocked = false;
  changed();
  await settle(room);
}

async function takePass(room, m) {
  const settled = room.inside && (room.mine || members.size); // alone, I can still join the others
  if (settled || !await mayStay(room, m.origin, m.pass, identity.code)) return;
  Object.assign(room, { origin: m.origin, pass: m.pass });
  await settle(room);
}

async function belongs(room, { seat, session, origin, pass, code }) {
  const c = members.get(seat);
  if (state.room === room && c?.session === session && c.code === code) return true; // another line to the same person
  return room.allowed ? room.allowed(code) : origin === room.origin && mayStay(room, origin, pass, code);
}

// Goes over who is here and who may come in, one time after another.
export const settle = (room) => (room.line = room.line.then(() => goOver(room)).catch((e) => console.warn('room', e)));
async function goOver(room) {
  if (room.over) return;
  if (!room.inside) {
    const insiders = [...room.knocks.values()].filter((k) => k.inside);
    const mine = room.origin && await mayStay(room, room.origin, room.pass, identity.code);
    for (const k of insiders) if (mine && !room.inside && await belongs(room, k)) enter(room);
    // Nobody is inside, and nobody sat down before me: the room is mine to open.
    const free = (s) => s === room.seat || room.empty.has(s) || (s > room.seat && room.knocks.has(s));
    if (!room.inside && !insiders.length && Array.from({ length: SEATS }, (_, s) => s).every(free)) {
      if (room.old.size) { turnAway(room, 'outdated'); return; }
      Object.assign(room, { origin: newOrigin(), pass: null });
      enter(room);
    }
  }
  if (!room.inside) return;
  // Those I greeted from outside learn that I'm in, and see my pass.
  for (const k of room.knocks.values()) for (const conn of k.lines) if (conn.told !== room.origin) await greet(room, conn);
  for (const k of [...room.knocks.values()]) if (await belongs(room, k) && !room.over && room.knocks.get(k.seat) === k) welcome(room, k);
}

function welcome(room, k) {
  room.knocks.delete(k.seat);
  const { seat, session, name, color, entrance, code } = k;
  let c = null;
  for (const conn of k.lines) c = members.connect(seat, conn, session, { name, color, entrance, code });
  if (!c) return;
  room.guests.add(code);
  c.receive({ t: 'live', label: k.live });
  wholeProfile().forEach((part) => c.send(part));
}

/* ---------- letting people in ---------- */

// The host answers the door. While the host is away, whoever sat down first.
export function inCharge(room = state.room) {
  if (!room?.inside || room.group) return false;
  const host = hostOf(room.origin);
  if (host === identity.code) return true;
  return ![...members.values()].some((c) => c.code === host || c.key < room.seat);
}

// Whoever is at the door, waiting for an answer that is mine to give.
export function atTheDoor(room = state.room) {
  if (!inCharge(room)) return [];
  // Two rooms opened with the same code become one: the first seat answers.
  return [...room.knocks.values()].filter((k) => !k.answered && !(k.inside && k.seat < room.seat));
}

export async function letIn(k) {
  k.answered = true;
  const { room } = k;
  const pass = await signPass(room, k.code);
  k.lines.at(-1)?.send({ t: 'pass', origin: room.origin, pass });
  Object.assign(k, { origin: room.origin, pass });
  await settle(room);
}

export function turnDown(k) {
  k.answered = true;
  k.room.refused.set(k.code, Date.now() + SULK);
  for (const conn of k.lines) { conn.send({ t: 'no' }); setTimeout(() => conn.close(), 500); }
  changed();
}
export const wasRefused = (room, code) => (room.refused.get(code) ?? 0) > Date.now();
