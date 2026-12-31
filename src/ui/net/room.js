/* A room is up to 8 numbered seats on the broker, derived from its code.
   Whoever knows the code can take a seat; the code itself never leaves the PCs. */
import { sha256, hex, randomCode } from '../util.js';
import { state, changed } from '../state.js';
import { openPeer, keepPeer, dial, onIncoming, wire } from './broker.js';
import { members, SESSION } from './contact.js';
import { profile, wholeProfile, cleanName } from './profile.js';

export const SEATS = 8;
const RECALL = 8000;

const onEntering = [], onLeaving = [];
export const whenEntered = (fn) => onEntering.push(fn);
export const beforeLeaving = (fn) => onLeaving.push(fn);

export const newRoomCode = () => randomCode(3);

export async function join(rawCode, { mine = false, open = false } = {}) {
  const code = rawCode.trim().toLowerCase();
  if (state.room) leave();
  const prefix = `telinha-${hex(await sha256(`room:${code}`)).slice(0, 32)}-`;
  const auth = hex(await sha256(`auth:${code}`));
  let peer = null, seat = 0;
  while (seat < SEATS && !(peer = await openPeer(prefix + seat))) seat++;
  if (!peer) return 'full';
  if (state.room) { peer.destroy(); return 'ok'; }

  const room = state.room = { code, prefix, auth, seat, peer, mine, open, blocked: false };
  localStorage.code = code;
  const stopPeer = keepPeer(peer);
  onIncoming(peer, (conn) => {
    const from = Number(conn.peer.slice(prefix.length));
    if (conn.peer.startsWith(prefix) && Number.isInteger(from) && from >= 0 && from < SEATS) setup(room, from, conn);
    else conn.close();
  }, { what: 'sala', onBlocked: () => cannotReach(room) });
  const call = (s) => { if (!members.has(s)) dial(peer, prefix + s, (conn) => setup(room, s, conn), { what: 'sala', onBlocked: () => cannotReach(room) }); };
  for (let s = 0; s < SEATS; s++) if (s !== seat) call(s);
  // Later on, the higher seat is the one that calls again after a dropout.
  const timer = setInterval(() => { for (let s = 0; s < seat; s++) call(s); }, RECALL);
  room.stop = () => { clearInterval(timer); stopPeer(); };
  onEntering.forEach((fn) => fn());
  changed();
  return 'ok';
}

export function leave() {
  if (!state.room) return;
  onLeaving.forEach((fn) => fn());
  const { room } = state;
  state.room = null;
  for (const seat of [...members.keys()]) members.drop(seat);
  room.stop();
  changed();
}

// Someone is in the room, but our networks don't let the PCs meet.
function cannotReach(room) {
  if (state.room !== room || members.size) return;
  room.blocked = true;
  changed();
}

function setup(room, seat, conn) {
  wire(conn, {
    open: () => conn.send({ t: 'hello', auth: room.auth, name: profile.name, live: state.share?.label ?? null, session: SESSION }),
    message(m) {
      if (state.room !== room) { conn.close(); return; }
      if (m.t !== 'hello') {
        const c = members.get(seat);
        return c?.owns(conn) ? c.receive(m) : undefined;
      }
      if (m.auth !== room.auth) { conn.close(); return; }
      const name = cleanName(m.name);
      const c = members.connect(seat, conn, String(m.session ?? `old:${name}`), { name });
      room.blocked = false;
      c.receive({ t: 'live', label: m.live });
      wholeProfile().forEach((part) => c.send(part));
    },
    gone: () => members.lost(seat, conn),
  });
}

