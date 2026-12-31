/* The friends list. Each app answers at an address derived from its friend code;
   friends call each other there, prove who they are, and stay connected while
   both are open. That connection is what "online" means: no server knows. */
import { hex, sha256 } from '../util.js';
import { changed } from '../state.js';
import { openPeer, keepPeer, dial, onIncoming, wire } from './broker.js';
import { online, handle, SESSION, DEFAULT_COLOR } from './contact.js';
import { identity, codeOf, verify } from './identity.js';
import { profile, wholeProfile, cleanName, cleanColor, whenProfileArrives } from './profile.js';

const CALL_EVERY = 20000;
const MAX_REQUESTS = 20;
const CODE = /^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/;

export const friends = new Map();  // code -> { code, status: 'friend' | 'asked', name, color, bio, avatar, lastSeen }
export const requests = new Map(); // code -> { code, name, color }
export const blocked = new Set();  // codes: they are there, but no direct line could be made
const strangers = new Map();       // code -> conn: verified, but not friends (yet)

try { for (const f of JSON.parse(localStorage.friends || '[]')) friends.set(f.code, f); } catch { /* empty list */ }
function save() {
  try { localStorage.friends = JSON.stringify([...friends.values()]); } catch (e) { console.warn('friends not saved', e); }
  changed();
}

const news = [];
export const onFriendNews = (fn) => news.push(fn); // fn(kind, person)
const tell = (kind, person) => news.forEach((fn) => fn(kind, person));

/* ---------- what the interface does ---------- */

export const normalCode = (text) => {
  const c = String(text).toLowerCase().replace(/[^a-z0-9]/g, '').replace(/.{4}(?=.)/g, '$&-');
  return CODE.test(c) ? c : null;
};

// Returns 'self', 'already' or 'ok'.
export function ask(code, person = {}) {
  if (code === identity.code) return 'self';
  if (requests.has(code)) { acceptRequest(code); return 'ok'; }
  if (friends.has(code)) return 'already';
  friends.set(code, { code, status: 'asked', name: person.name || '', color: person.color || DEFAULT_COLOR, bio: '', avatar: person.avatar || null, lastSeen: null });
  save();
  const conn = strangers.get(code);
  if (conn?.open) sendAsk(conn); else call(code);
  return 'ok';
}

export function acceptRequest(code) {
  const r = requests.get(code);
  if (!r) return;
  requests.delete(code);
  friends.set(code, { ...r, status: 'friend', bio: '', avatar: null, lastSeen: Date.now() });
  save();
  const conn = strangers.get(code);
  if (conn?.open) { conn.send({ t: 'accept', name: profile.name, color: profile.color }); connected(code, conn); } else call(code);
}

export function refuseRequest(code) {
  requests.delete(code);
  sayNotFriends(strangers.get(code));
  changed();
}

export function removeFriend(code) {
  sayNotFriends(online.get(code)?.conn ?? strangers.get(code));
  friends.delete(code);
  setTimeout(() => { if (!friends.has(code)) online.drop(code); }, 300); // let the message out first
  save();
}

/* ---------- calling and proving who we are ---------- */

const address = async (code) => `telinha-u-${hex(await sha256(`user:${code}`)).slice(0, 32)}`;
let peer = null;
export const reachable = () => !!peer?.open;

async function call(code) {
  if (!peer || online.has(code)) return;
  const id = await address(code);
  dial(peer, id, (conn) => setup(conn, code), { what: 'amigo', onBlocked() { if (!online.has(code)) { blocked.add(code); changed(); } } });
}
function callEveryone() {
  for (const code of friends.keys()) call(code);
}

export async function start() {
  const id = await address(identity.code);
  while (!peer) {
    peer = await openPeer(id).catch(() => null); // null also while a crashed session still holds it
    if (!peer) await new Promise((r) => setTimeout(r, 4000));
  }
  keepPeer(peer);
  onIncoming(peer, (conn) => setup(conn, null), { what: 'amigo' });
  peer.on('open', () => { callEveryone(); changed(); });
  peer.on('disconnected', changed);
  callEveryone();
  setInterval(callEveryone, CALL_EVERY);
  changed();
}

const fingerprint = (d) => /a=fingerprint:(\S+ \S+)/.exec(d.sdp)[1];
// Tied to this exact encrypted line, so a signature can't be replayed or relayed.
function statement(conn, nonce, code) {
  const { localDescription, remoteDescription } = conn.peerConnection;
  return ['telinha', nonce, code, ...[localDescription, remoteDescription].map(fingerprint).sort()].join('|');
}

function setup(conn, expected) {
  const nonce = crypto.randomUUID();
  let pub = null, code = null, session = null;

  async function handshake(m) {
    if (m.t === 'hi' && !pub && /^[\w-]{43}\.[\w-]{43}$/.test(m.pub)) {
      pub = m.pub;
      session = String(m.session).slice(0, 40);
      conn.send({ t: 'proof', signature: await identity.sign(statement(conn, String(m.nonce).slice(0, 40), identity.code)) });
    } else if (m.t === 'proof' && pub) {
      const claimed = await codeOf(pub);
      const valid = claimed !== identity.code && (!expected || expected === claimed)
        && await verify(pub, statement(conn, nonce, claimed), String(m.signature));
      if (!valid) { conn.close(); return; }
      code = claimed;
      blocked.delete(code);
      greet(code, conn, session);
    }
  }

  wire(conn, {
    open: () => conn.send({ t: 'hi', pub: identity.pub, nonce, session: SESSION }),
    message: (m) => (code ? friendMessage(code, conn, session, m) : handshake(m)),
    gone() {
      if (!code) return;
      if (strangers.get(code) === conn) strangers.delete(code);
      const was = online.has(code);
      online.lost(code, conn);
      if (was && !online.has(code) && friends.has(code)) setTimeout(() => call(code), 3000);
    },
  });
}

const sendAsk = (conn) => conn.send({ t: 'ask', name: profile.name, color: profile.color });
function sayNotFriends(conn) {
  if (!conn?.open) return;
  conn.send({ t: 'unfriend' });
  setTimeout(() => conn.close(), 500);
}

function greet(code, conn, session) {
  conn.session = session;
  if (friends.get(code)?.status === 'friend') { connected(code, conn); return; }
  strangers.set(code, conn);
  if (friends.has(code)) sendAsk(conn);
  // A stranger who says nothing doesn't get to stay on the line.
  setTimeout(() => { if (strangers.get(code) === conn && !friends.has(code) && !requests.has(code)) conn.close(); }, 20000);
}

function connected(code, conn) {
  strangers.delete(code);
  const f = friends.get(code);
  f.status = 'friend';
  f.lastSeen = Date.now();
  const { name, color, bio, avatar, style, clips } = f;
  const c = online.connect(code, conn, conn.session, { name, color, bio, avatar, code, ...(style && { style }), ...(clips && { clips }) });
  wholeProfile().forEach((part) => c.send(part));
  save();
}

function friendMessage(code, conn, session, m) {
  const f = friends.get(code);
  if (m.t === 'unfriend') {
    requests.delete(code);
    if (f) { friends.delete(code); tell(f.status === 'asked' ? 'refused' : 'removed', f); }
    online.drop(code);
    conn.close();
    save();
    return undefined;
  }
  if (m.t === 'ask') {
    if (f) {
      const isNew = f.status === 'asked';
      if (isNew) Object.assign(f, { name: cleanName(m.name), color: cleanColor(m.color) });
      conn.send({ t: 'accept', name: profile.name, color: profile.color });
      connected(code, conn);
      if (isNew) tell('accepted', online.get(code));
    } else if (requests.size < MAX_REQUESTS || requests.has(code)) {
      const r = { code, name: cleanName(m.name), color: cleanColor(m.color) };
      const isNew = !requests.has(code);
      requests.set(code, r);
      if (isNew) tell('request', r);
      changed();
    }
    return undefined;
  }
  if (!f) { if (m.t !== 'ping') sayNotFriends(conn); return undefined; }
  if (f.status === 'asked') { // anything else from them means they have us as a friend
    if (m.t === 'ping') return undefined;
    if (m.name) Object.assign(f, { name: cleanName(m.name), color: cleanColor(m.color) });
    connected(code, conn);
    tell('accepted', online.get(code));
  }
  return m.t === 'accept' ? undefined : online.get(code)?.receive(m);
}

// Remember how friends look, for when they are offline.
whenProfileArrives((c) => {
  const f = c.scope === 'friend' && friends.get(c.key);
  if (!f) return;
  const { name, color, bio, avatar, style, clips } = c;
  const now = { name, color, bio, avatar, style, clips };
  if (Object.entries(now).every(([k, v]) => JSON.stringify(f[k]) === JSON.stringify(v))) return;
  Object.assign(f, now);
  save();
});

/* ---------- inviting to a room ---------- */

export const invite = (code, room) => online.get(code)?.send({ t: 'invite', room });
handle('invite', (c, m) => {
  if (/^[a-z0-9-]{8,40}$/.test(m.room)) tell('invite', { code: c.key, name: c.name, color: c.color, avatar: c.avatar, room: m.room });
}, ['friend']);
