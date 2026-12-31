/* The PeerJS broker only introduces PCs to each other. Everything after that is
   encrypted and goes straight between them. */
import './paths.js';
import { follow, forget } from './report/journal.js';

export const RTC = {
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }],
};
const BROKER_TIMEOUT = 15000;

// Resolves to a Peer, or to null when someone else is using the id.
export function openPeer(id) {
  return new Promise((resolve, reject) => {
    const peer = new window.Peer(id, { config: RTC });
    const settle = (fn, value) => { clearTimeout(timer); peer.off('error', onError); fn(value); };
    const timer = setTimeout(() => { settle(reject, new Error('timeout')); peer.destroy(); }, BROKER_TIMEOUT);
    function onError(e) {
      if (e.type === 'unavailable-id') settle(resolve, null); else settle(reject, e);
      peer.destroy();
    }
    peer.on('error', onError);
    peer.once('open', () => settle(resolve, peer));
  });
}

// Reconnects to the broker whenever the line drops, sooner once Windows says
// the internet is back. Returns a function that ends it all.
export function keepPeer(peer) {
  let timer = null, tries = 0;
  const reconnect = () => {
    clearTimeout(timer);
    if (peer.disconnected && !peer.destroyed) peer.reconnect();
  };
  const onDrop = () => {
    clearTimeout(timer);
    timer = setTimeout(reconnect, Math.min(20000, 1500 * 2 ** tries++));
  };
  peer.on('error', () => {}); // "peer-unavailable" just means nobody is there
  peer.on('open', () => { tries = 0; });
  peer.on('disconnected', onDrop);
  addEventListener('online', reconnect);
  addEventListener('pagehide', () => peer.destroy()); // closing the app: say goodbye
  return () => {
    clearTimeout(timer);
    removeEventListener('online', reconnect);
    peer.off('disconnected', onDrop);
    peer.destroy();
  };
}

/* Opening a line can take long when the internet is slow or loses packets, and
   giving up early means starting from nothing. So attempts are left alone, new
   ones are made meanwhile, and the first to open wins. */
const WARN = 20000;     // tell people it isn't working, but keep trying
const PATIENCE = 45000;

// onBlocked: the other PC is there, but no direct line could be made so far.
function waitFor(conn, what, { isThere = () => true, onBlocked, onEnd = () => {} }) {
  const finish = follow(conn, what);
  const waiting = () => !conn.open && !conn.over;
  const warn = setTimeout(() => { if (waiting() && isThere()) onBlocked(); }, WARN);
  const giveUp = setTimeout(() => { if (waiting()) { finish('NÃO LIGOU'); conn.close(); } end(); }, PATIENCE);
  function end() { clearTimeout(warn); clearTimeout(giveUp); conn.over = true; onEnd(); }
  conn.on('open', end);
  return { end, finish };
}

// Calls another id.
const calling = new Map(); // id -> attempts that haven't opened yet
export function dial(peer, id, setup, { what, onBlocked = () => {}, onMissing = () => {} }) {
  if (!peer.open) return;
  const conn = peer.connect(id, { serialization: 'json', reliable: true });
  if (!conn) return;
  const others = calling.get(id) ?? calling.set(id, new Set()).get(id);
  others.add(conn);
  let missing = false;
  const onError = (e) => { // the broker says nobody is using that id
    if (e.type !== 'peer-unavailable' || !e.message.endsWith(` ${id}`) || conn.open) return;
    missing = true;
    forget(conn);
    end();
    conn.close();
    onMissing();
  };
  peer.on('error', onError);
  const { end, finish } = waitFor(conn, `${what}, eu chamei`, {
    isThere: () => !missing && peer.open,
    onBlocked,
    onEnd() {
      peer.off('error', onError);
      others.delete(conn);
      if (!others.size && calling.get(id) === others) calling.delete(id);
    },
  });
  conn.on('open', () => { for (const other of [...others]) { other.stop(); other.close(); } });
  conn.stop = () => { finish('outra tentativa ligou antes', 'dropped'); end(); };
  setup(conn);
}

export function onIncoming(peer, setup, { what, onBlocked = () => {} }) {
  peer.on('connection', (conn) => {
    if (conn.serialization !== 'json') { conn.close(); return; } // never ours, and the others gather parts without limit
    waitFor(conn, `${what}, me chamaram`, { onBlocked: () => onBlocked(conn) });
    setup(conn);
  });
}

// Messages are handled strictly one after the other. Nobody honest is ever this far ahead.
const BACKLOG = 500;
export function wire(conn, { open, message, gone }) {
  let line = Promise.resolve(), waiting = 0;
  if (conn.open) open(); else conn.on('open', open);
  conn.on('data', (m) => {
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    if (waiting >= BACKLOG) { conn.close(); return; }
    waiting++;
    line = line.then(() => message(m)).catch((e) => console.warn('message', m.t, e)).then(() => { waiting--; });
  });
  let ended = false;
  const end = () => { if (!ended) { ended = true; gone(); } };
  conn.on('close', end);
  conn.on('error', end);
}
