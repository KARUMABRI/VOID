/* The PeerJS broker only introduces PCs to each other. Everything after that is
   encrypted and goes straight between them. */

export const RTC = {
  iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }],
  bundlePolicy: 'max-bundle',
};
const DIAL_TIMEOUT = 15000;

// Resolves to a Peer, or to null when someone else is using the id.
export function openPeer(id) {
  return new Promise((resolve, reject) => {
    const peer = new window.Peer(id, { config: RTC });
    const settle = (fn, value) => { clearTimeout(timer); peer.off('error', onError); fn(value); };
    const timer = setTimeout(() => { settle(reject, new Error('timeout')); peer.destroy(); }, DIAL_TIMEOUT);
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

const giveUpUnopened = (conn) => setTimeout(() => { if (!conn.open) conn.close(); }, DIAL_TIMEOUT);

// Calls another id. One attempt at a time per id; unanswered ones are released.
const dialing = new Set();
export function dial(peer, id, setup) {
  if (!peer.open || dialing.has(id)) return;
  const conn = peer.connect(id, { serialization: 'json', reliable: true });
  if (!conn) return;
  dialing.add(id);
  const free = () => dialing.delete(id);
  conn.on('open', free);
  setTimeout(free, DIAL_TIMEOUT);
  giveUpUnopened(conn);
  setup(conn);
}

export function onIncoming(peer, setup) {
  peer.on('connection', (conn) => { giveUpUnopened(conn); setup(conn); });
}

// Messages are handled strictly one after the other.
export function wire(conn, { open, message, gone }) {
  let line = Promise.resolve();
  if (conn.open) open(); else conn.on('open', open);
  conn.on('data', (m) => {
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    line = line.then(() => message(m)).catch((e) => console.warn('message', m.t, e));
  });
  let ended = false;
  const end = () => { if (!ended) { ended = true; gone(); } };
  conn.on('close', end);
  conn.on('error', end);
}
