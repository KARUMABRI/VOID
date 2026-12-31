/* Being allowed into a room. Whoever opened it is its host, and signs a pass for
   each person they let in. When the host is away, someone with a pass signs for
   the next ones, so a pass can carry the passes that led to it. */
import { identity, codeOf, verify } from './identity.js';

const LINKS = 8;
const ORIGIN = /^[a-z2-9]{4}(-[a-z2-9]{4}){3}\/[\w-]{36}$/;

// The host and this one opening of the room: yesterday's passes don't work today.
export const newOrigin = () => `${identity.code}/${crypto.randomUUID()}`;
export const isOrigin = (text) => typeof text === 'string' && ORIGIN.test(text);
export const hostOf = (origin) => origin?.split('/')[0] ?? null;

const words = (prefix, origin, code) => `void-pass|${prefix}|${origin}|${code}`;

export const signPass = async ({ prefix, origin, pass }, code) => ({ by: identity.pub, sig: await identity.sign(words(prefix, origin, code)), up: pass });

// May this person be in the room? The host always; others need a pass.
export async function mayStay({ prefix }, origin, pass, code, links = LINKS) {
  if (!isOrigin(origin)) return false;
  if (code === hostOf(origin)) return true;
  if (!links || typeof pass?.by !== 'string' || typeof pass.sig !== 'string') return false;
  return await verify(pass.by, words(prefix, origin, code), pass.sig) && mayStay({ prefix }, origin, pass.up, await codeOf(pass.by), links - 1);
}
