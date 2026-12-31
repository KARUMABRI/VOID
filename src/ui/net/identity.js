/* This PC's permanent identity: a key pair. The friend code is a fingerprint of
   the public key, so nobody can pose as someone just by knowing their code. */
import { bytesToCode, sha256 } from '../util.js';

const ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGNING = { name: 'ECDSA', hash: 'SHA-256' };
const encode = (text) => new TextEncoder().encode(text);

export async function codeOf(pub) { return bytesToCode((await sha256(`telinha:${pub}`)).slice(0, 16)); }

async function load() {
  let jwk = null;
  try { jwk = JSON.parse(localStorage.identity || 'null'); } catch { /* make a new one */ }
  if (!jwk) {
    const pair = await crypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify']);
    jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
    localStorage.identity = JSON.stringify(jwk);
  }
  const key = await crypto.subtle.importKey('jwk', jwk, ALGORITHM, false, ['sign']);
  const pub = `${jwk.x}.${jwk.y}`;
  return {
    pub,
    code: await codeOf(pub),
    async sign(text) {
      const signature = await crypto.subtle.sign(SIGNING, key, encode(text));
      return btoa(String.fromCharCode(...new Uint8Array(signature)));
    },
  };
}

export async function verify(pub, text, signature) {
  try {
    const [x, y] = pub.split('.');
    const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y }, ALGORITHM, false, ['verify']);
    return await crypto.subtle.verify(SIGNING, key, Uint8Array.from(atob(signature), (c) => c.charCodeAt(0)), encode(text));
  } catch { return false; }
}

export const identity = await load();

// The same number on both PCs, made from both people's keys. If someone stood in
// for one of them, the numbers would differ.
export async function safetyNumber(other) {
  const bytes = await sha256(`void-check:${[identity.code, other].sort().join('|')}`);
  return Array.from({ length: 6 }, (_, i) => String(bytes.slice(i * 5, i * 5 + 5).reduce((n, b) => n * 256 + b, 0) % 100000).padStart(5, '0'));
}
