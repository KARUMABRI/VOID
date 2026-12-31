/* Knowing who is on the other end of a line. Each side signs something tied to
   this exact encrypted line, so a signature can't be replayed or passed along
   by someone in the middle. */
import { hex, sha256 } from '../util.js';
import { wire } from './broker.js';
import { SESSION } from './contact.js';
import { identity, codeOf, verify } from './identity.js';

const PUB = /^[\w-]{43}\.[\w-]{43}$/;
const TIME = 20000; // to say who they are
function fingerprint({ sdp }) { // one for the whole line, or someone in the middle could show us another's
  const [print, ...others] = new Set([...sdp.matchAll(/^a=fingerprint:(\S+ \S+)/gm)].map(([, p]) => p));
  if (!print || others.length) throw new Error('unclear line');
  return print;
}
function lineOf(conn) {
  const { localDescription, remoteDescription } = conn.peerConnection;
  return [localDescription, remoteDescription].map(fingerprint).sort().join('|');
}
const statement = (conn, nonce, code) => ['telinha', nonce, code, lineOf(conn)].join('|');

// Shows that `code` knows a secret without sending it. Good for this line only.
export const knows = async (conn, secret, code) => hex(await sha256(['void-knows', secret, code, lineOf(conn)].join('|')));

/* expected: the only friend code that will do, or null for anyone.
   proven(code, session): now we know who it is. message(code, m): what comes after.
   odd(m): something else came first, as from versions before 2.5.5.
   gone(code): the line closed; the code is null if they never proved it. */
export function prove(conn, { expected = null, proven, message, odd = () => {}, gone }) {
  const nonce = crypto.randomUUID();
  let pub = null, code = null, session = null, timer = null;

  async function handshake(m) {
    if (m.t === 'hi' && !pub && PUB.test(m.pub)) {
      pub = m.pub;
      session = String(m.session).slice(0, 40);
      conn.send({ t: 'proof', signature: await identity.sign(statement(conn, String(m.nonce).slice(0, 40), identity.code)) });
    } else if (m.t === 'proof' && pub) {
      const claimed = await codeOf(pub);
      const valid = claimed !== identity.code && (!expected || expected === claimed)
        && await verify(pub, statement(conn, nonce, claimed), String(m.signature));
      if (!valid) { conn.close(); return; }
      clearTimeout(timer);
      code = claimed;
      await proven(code, session);
    } else odd(m);
  }

  wire(conn, {
    open() {
      timer = setTimeout(() => conn.close(), TIME);
      conn.send({ t: 'hi', pub: identity.pub, nonce, session: SESSION });
    },
    message: (m) => (code ? message(code, m) : handshake(m)),
    gone() { clearTimeout(timer); gone(code); },
  });
}
