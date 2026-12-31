/* Better chances of a direct line. Whenever a connection picks a port on this
   PC, the router is asked to let calls reach it, and the other side is told
   about that way in too. Works for PeerJS's connections as well as ours. */
import { prefs } from '../prefs.js';

const Native = window.RTCPeerConnection;
const FOUNDATION = '90';

const count = (tally, c) => { const [, kind] = / typ (\w+)/.exec(c?.candidate ?? '') ?? []; if (kind) tally[kind] = (tally[kind] ?? 0) + 1; };

class Connection extends Native {
  #ports = new Set();
  mine = {};        // ways in, counted by kind, for the report
  theirs = {};
  reached = 'new';

  constructor(...args) {
    super(...args);
    this.addEventListener('icecandidate', ({ candidate }) => { count(this.mine, candidate); if (candidate?.type === 'host') this.#open(candidate); });
    this.addEventListener('iceconnectionstatechange', () => { if (this.iceConnectionState !== 'closed') this.reached = this.iceConnectionState; });
  }

  addIceCandidate(candidate, ...rest) {
    count(this.theirs, candidate);
    return super.addIceCandidate(candidate, ...rest);
  }

  async #open(host) {
    const { protocol, address, port } = host;
    if (!prefs.router || protocol !== 'udp' || !/^[\d.]+$/.test(address) || this.#ports.has(port)) return;
    this.#ports.add(port);
    const outside = await window.desktop.openPath(port, address);
    if (this.signalingState === 'closed') { window.desktop.closePath(port); return; }
    if (!outside) return;
    const candidate = new RTCIceCandidate({
      candidate: `candidate:${FOUNDATION}${port} 1 udp 1685987071 ${outside} ${port} typ srflx raddr ${address} rport ${port} generation 0 ufrag ${host.usernameFragment}`,
      sdpMid: host.sdpMid, sdpMLineIndex: host.sdpMLineIndex, usernameFragment: host.usernameFragment,
    });
    this.dispatchEvent(new RTCPeerConnectionIceEvent('icecandidate', { candidate }));
  }

  close() {
    super.close();
    for (const port of this.#ports) window.desktop.closePath(port);
    this.#ports.clear();
  }
}
window.RTCPeerConnection = Connection;

/* What this network is like for direct lines:
   'easy'    others can find us
   'hard'    it shows a different door to each person, so few can
   'blocked' it doesn't let this kind of connection out at all */
export async function lookAtNetwork(iceServers) {
  const pc = new Native({ iceServers });
  const started = performance.now(), networks = new Set();
  let v6 = false; // whether an IPv6 address opens to the world
  const doors = new Map(); // port here -> ports seen from outside
  try {
    pc.createDataChannel('');
    const done = new Promise((resolve) => {
      setTimeout(resolve, 6000);
      pc.onicecandidate = ({ candidate: c }) => {
        if (!c) { resolve(); return; }
        if (c.type === 'host') { if (c.address?.includes(':')) v6 ||= /^[23]/.test(c.address); else networks.add(c.address); }
        if (c.type !== 'srflx') return;
        const from = `${c.relatedAddress}:${c.relatedPort}`;
        doors.set(from, (doors.get(from) ?? new Set()).add(`${c.address}:${c.port}`));
      };
    });
    await pc.setLocalDescription(await pc.createOffer());
    await done;
  } finally { pc.close(); }
  const took = (performance.now() - started) / 1000;
  const router = prefs.router ? await window.desktop.lookForPath() : null;
  const kind = !doors.size ? 'blocked' : [...doors.values()].some((d) => d.size > 1) ? 'hard' : 'easy';
  return { kind, router: !!router, v6, networks: networks.size, took };
}
