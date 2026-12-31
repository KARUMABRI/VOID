/* The door of my room: who is asking to come in, and temporary invitations.
   An invitation leads to this PC, not to the room. Only after I say yes does the
   guest learn where the room is, so one that expired leads nowhere. */
import { hex, sha256, randomCode } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { prefs } from '../prefs.js';
import { openPeer, keepPeer, dial, onIncoming } from './broker.js';
import { invite, isFriend } from './friends.js';
import { identity } from './identity.js';
import { isOrigin, signPass } from './pass.js';
import { profile, cleanName, cleanColor } from './profile.js';
import { prove, knows } from './proof.js';
import { atTheDoor, beforeLeaving, inCharge, join, leave, letIn, settle, turnDown, wasRefused } from './room.js';

const GOODBYE = 1000; // lets the last message out
const LATE = 20000;

const addressOf = async (code) => `telinha-i-${hex(await sha256(`invite:${code}`)).slice(0, 32)}`;
const INVITE = /^[a-z2-9]{4}-?[a-z2-9]{4}$/;
export const readTicket = (text) => (INVITE.test(String(text).trim().toLowerCase()) ? text.trim().toLowerCase().replace(/^(.{4})-?/, '$1-') : null);

/* ---------- who is asking ---------- */

const byInvite = new Map(); // conn -> someone who came with an invitation

// { key, code, name, color, yes(), no() }
export const asking = () => [
  ...atTheDoor().map((k) => ({ key: `${k.seat}/${k.session}`, code: k.code, name: k.name, color: k.color, yes: () => letIn(k), no: () => turnDown(k) })),
  ...byInvite.values(),
];
const welcomeAnyway = (code) => prefs.approve === 'none' || (prefs.approve === 'strangers' && isFriend(code)) || state.room.guests.has(code);

onRender(() => {
  const { room } = state;
  if (!room) return;
  if (room.allowed) { if (room.knocks.size) settle(room); return; } // the group's list may have changed
  for (const who of asking()) if (wasRefused(room, who.code)) who.no(); else if (welcomeAnyway(who.code)) who.yes();
});

/* ---------- temporary invitations ---------- */

export const invitations = new Map(); // code -> { code, until, limit, used }
const peers = new Map();              // code -> stop()

// minutes: how long it lasts. limit: how many people can use it.
export async function makeInvitation({ minutes, limit }) {
  const { room } = state;
  let code = null, peer = null;
  while (!peer) { code = randomCode(2); peer = await openPeer(await addressOf(code)); }
  if (state.room !== room || !inCharge(room)) { peer.destroy(); return null; }
  const it = { code, until: Date.now() + minutes * 60000, limit, used: 0 };
  const stop = keepPeer(peer), timer = setTimeout(() => endInvitation(code), minutes * 60000);
  invitations.set(code, it);
  peers.set(code, () => { clearTimeout(timer); stop(); });
  onIncoming(peer, (conn) => receive(it, room, conn), { what: 'convite' });
  changed();
  return it;
}

export function endInvitation(code) {
  if (!invitations.delete(code)) return;
  for (const who of [...byInvite.values()]) if (who.invitation.code === code) who.no('gone');
  setTimeout(peers.get(code), GOODBYE);
  peers.delete(code);
  changed();
}
beforeLeaving(() => { for (const code of [...invitations.keys()]) endInvitation(code); });

const isGood = (it, room) => state.room === room && invitations.get(it.code) === it && it.used < it.limit;

function receive(it, room, conn) {
  const done = (message) => { byInvite.delete(conn); conn.send(message); setTimeout(() => conn.close(), GOODBYE); changed(); };
  prove(conn, {
    proven() { setTimeout(() => { if (!byInvite.has(conn)) conn.close(); }, LATE); },
    async message(code, m) {
      if (m.t !== 'knock' || byInvite.has(conn) || m.auth !== await knows(conn, `invite:${it.code}`, code)) return;
      if (!isGood(it, room)) { done({ t: 'no', why: 'gone' }); return; }
      byInvite.set(conn, {
        key: `invite/${code}`, code, name: cleanName(m.name), color: cleanColor(m.color), invitation: it,
        async yes() {
          byInvite.delete(conn);
          if (!isGood(it, room)) { done({ t: 'no', why: 'gone' }); return; }
          it.used++;
          done({ t: 'room', code: room.code, origin: room.origin, pass: await signPass(room, code) });
          if (it.used >= it.limit) endInvitation(it.code);
        },
        no(why = 'refused') {
          if (why === 'refused' && !wasRefused(room, code)) room.refused.set(code, Date.now() + 60000);
          done({ t: 'no', why });
        },
      });
      conn.send({ t: 'wait', name: profile.name });
      changed();
    },
    gone() { if (byInvite.delete(conn)) changed(); },
  });
}

/* Using one. Resolves to 'waiting'; the answer comes later, as with a room.
   onEnd(why): 'refused' or 'gone'. */
export async function useInvitation(code, onEnd) {
  leave();
  const peer = await openPeer(`telinha-g-${crypto.randomUUID()}`);
  let over = false;
  const stop = () => { over = true; peer?.destroy(); };
  const waiting = state.waiting = { host: null, blocked: false, stop };
  changed();
  const end = (why) => { if (over) return; leave(); onEnd(why); };
  const address = await addressOf(code);
  if (over) return 'waiting';
  dial(peer, address, (conn) => prove(conn, {
    async proven(host) {
      conn.send({ t: 'knock', auth: await knows(conn, `invite:${code}`, identity.code), name: profile.name, color: profile.color });
      waiting.code = host;
    },
    async message(_host, m) {
      if (over) return;
      if (m.t === 'wait') { waiting.host = cleanName(m.name); changed(); }
      if (m.t === 'no') end(m.why === 'gone' ? 'gone' : 'refused');
      if (m.t === 'room' && typeof m.code === 'string' && /^[a-z0-9-]{8,60}$/.test(m.code) && isOrigin(m.origin)) {
        await join(m.code, { origin: m.origin, pass: m.pass });
      }
    },
    gone: () => end('gone'),
  }), { what: 'convite', onBlocked() { waiting.blocked = true; changed(); }, onMissing: () => end('gone') });
  return 'waiting';
}

/* ---------- calling a friend ---------- */

// Whom I call myself needs no other yes.
export async function callFriend(code) {
  const { room } = state;
  invite(code, room.code, inCharge(room) ? { origin: room.origin, pass: await signPass(room, code) } : {});
}
