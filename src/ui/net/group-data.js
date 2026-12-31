/* What a group is made of, how each piece is signed, and where it is kept. The
   owner signs the group itself; each person signs their own entry and what they
   write. So a copy can come from anyone, and nobody can change what isn't theirs. */
import { bytesToCode, cleanFileName, hex, sha256, sizeText } from '../util.js';
import { identity, codeOf, verify } from './identity.js';
import { cleanSound } from '../entrances.js';
import { cleanColor, cleanName } from './profile.js';
import { isWeb } from './clips.js';
import { isEmoji } from './emoji.js';

export const PEOPLE = 30; // everybody online has a direct line to everybody else
export const ROOMS = 12;
export const KEEP = 300;  // messages
export const FEELINGS = 6; // different emojis from one person on one message
export const TEXT = 2000; // characters in one
export const PHOTO = 9000; // of the group
export const LARGEST = 500e6; // a file in the chat, in bytes
const PICTURE_LARGEST = 25e6;

const CODE = /^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/;
const ID = /^[\w-]{6,40}$/;
const HASH = /^[0-9a-f]{64}$/;
const PICTURE = /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/;
const DAY = 86400000;
const whole = (n) => Number.isSafeInteger(n) && n > 0;

export const isCode = (c) => CODE.test(c);
export const cleanTitle = (t, longest = 32) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, longest);

/* ---------- what is signed ---------- */

const infoText = (i) => JSON.stringify(['group', i.id, i.rev, i.owner, i.name, i.color, i.photo, i.banner && [i.banner.still, i.banner.clip], i.rooms.map((r) => [r.id, r.name]), i.removed.map((r) => [r.code, r.at, r.back]), i.lock, i.gone]);
// Signed apart: 2.5.5 doesn't know about it, and would refuse the whole group.
const webText = (i) => JSON.stringify(['group-web', i.id, i.rev, i.web]);
const personText = (id, p) => JSON.stringify(['person', id, p.code, p.name, p.color, p.sound, p.at, p.since, p.out]);
const fileText = (id, m, f) => JSON.stringify(['group-file', id, m.id, f.hash, f.name, f.size, f.w, f.h]); // apart, as above
const replyText = (id, m, to) => JSON.stringify(['group-reply', id, m.id, to]);
const feltText = (id, f) => JSON.stringify(['group-felt', id, f.m, f.by, f.at, f.e]);
const messageText = (id, m) => JSON.stringify(['message', id, m.id, m.by, m.at, m.text]);

export async function signInfo(info) {
  const { sig, ...rest } = { ...info, owner: identity.code, pub: identity.pub };
  return { ...rest, sig: await identity.sign(infoText(rest)), webSig: rest.web ? await identity.sign(webText(rest)) : null };
}
export async function signMe(id, { name, color, sounds }, was, { out = false, after = 0 } = {}) {
  const now = Date.now();
  const p = { code: identity.code, pub: identity.pub, name: cleanName(name), color, sound: sounds.group, at: Math.max(now, (was?.at ?? 0) + 1, after + 1), since: was && !was.out ? was.since : now, out };
  return { ...p, sig: await identity.sign(personText(id, p)) };
}
// 2.5.5 only knows text, so a file also says there what it is.
const CLIP = '📎 ';
export const lacksFile = (m) => !m.file && m.text.startsWith(CLIP); // or came through someone who dropped it
export const isPhoto = (f) => !!f.w && f.size <= PICTURE_LARGEST;

// re: the id of the message this one answers.
export async function signMessage(id, words, after, file = null, re = null) {
  const f = file && { ...file, name: cleanFileName(file.name) }, text = f ? `${CLIP}${f.name}, ${sizeText(f.size)}` : words;
  const m = { id: hex(crypto.getRandomValues(new Uint8Array(6))), by: identity.code, at: Math.max(Date.now(), after + 1), text };
  return { ...m, sig: await identity.sign(messageText(id, m)), ...(f && { file: { ...f, sig: await identity.sign(fileText(id, m, f)) } }), ...(re && { re: { id: re, sig: await identity.sign(replyText(id, m, re)) } }) };
}

// How I feel about a message: all my emojis on it, replacing the ones before.
export async function signFelt(id, m, e, after = 0) {
  const f = { m, by: identity.code, at: Math.max(Date.now(), after + 1), e };
  return { ...f, sig: await identity.sign(feltText(id, f)) };
}

/* ---------- checking what arrives: each returns a clean copy, or null ---------- */

export async function checkInfo(i) {
  if (!i || !ID.test(i.id) || !whole(i.rev) || !CODE.test(i.owner) || !HASH.test(i.lock) || !Array.isArray(i.rooms) || !Array.isArray(i.removed)) return null;
  const clean = {
    id: i.id, rev: i.rev, owner: i.owner, pub: String(i.pub), name: cleanTitle(i.name), color: cleanColor(i.color),
    photo: PICTURE.test(i.photo) && i.photo.length <= PHOTO ? i.photo : null,
    banner: HASH.test(i.banner?.still) ? { still: i.banner.still, clip: HASH.test(i.banner.clip) ? i.banner.clip : null } : null,
    rooms: i.rooms.slice(0, ROOMS).map((r) => ({ id: String(r?.id), name: cleanTitle(r?.name, 24) })).filter((r) => ID.test(r.id) && r.name),
    removed: i.removed.slice(-200).map((r) => ({ code: String(r?.code), at: Number(r?.at), back: r?.back === true })), // back: invited again
    lock: i.lock, gone: i.gone === true, sig: String(i.sig),
  };
  if (!clean.name || await codeOf(clean.pub) !== clean.owner || !await verify(clean.pub, infoText(clean), clean.sig)) return null;
  const web = { id: clean.id, rev: clean.rev, web: isWeb(i.web) ? i.web : null }; // the banner, when it is a GIF from the web
  const good = web.web && await verify(clean.pub, webText(web), String(i.webSig));
  return { ...clean, web: good ? web.web : null, webSig: good ? String(i.webSig) : null };
}
export async function checkPerson(id, p) {
  if (!p || !CODE.test(p.code) || !whole(p.at) || !whole(p.since) || p.at > Date.now() + DAY) return null;
  const clean = { code: p.code, pub: String(p.pub), name: cleanName(p.name), color: cleanColor(p.color), sound: cleanSound(p.sound), at: p.at, since: p.since, out: p.out === true, sig: String(p.sig) };
  return await codeOf(clean.pub) === clean.code && await verify(clean.pub, personText(id, clean), clean.sig) ? clean : null;
}
export async function checkMessage(id, m, pub) {
  if (!pub || !ID.test(m.id) || !whole(m.at) || m.at > Date.now() + DAY || typeof m.text !== 'string' || !m.text.trim() || m.text.length > TEXT) return null;
  const clean = { id: m.id, by: m.by, at: m.at, text: m.text, sig: String(m.sig) };
  if (!await verify(pub, messageText(id, clean), clean.sig)) return null;
  const file = m.file && await checkFile(id, clean, m.file, pub);
  const re = m.re && ID.test(m.re.id) && await verify(pub, replyText(id, clean, m.re.id), String(m.re.sig)) ? { id: m.re.id, sig: String(m.re.sig) } : null;
  return { ...clean, ...(file && { file }), ...(re && { re }) };
}
export async function checkFelt(id, f, pub) {
  if (!pub || !whole(f.at) || f.at > Date.now() + DAY || !Array.isArray(f.e) || f.e.length > FEELINGS || !f.e.every(isEmoji) || new Set(f.e).size !== f.e.length) return null;
  const clean = { m: f.m, by: f.by, at: f.at, e: [...f.e], sig: String(f.sig) };
  return await verify(pub, feltText(id, clean), clean.sig) ? clean : null;
}
const side = (n) => (Number.isSafeInteger(n) && n > 0 && n <= 30000 ? n : null);
async function checkFile(id, m, f, pub) {
  if (!HASH.test(f.hash) || !Number.isSafeInteger(f.size) || f.size < 0 || f.size > LARGEST || f.name !== cleanFileName(f.name)) return null;
  const clean = { hash: f.hash, name: f.name, size: f.size, w: side(f.w), h: side(f.h), sig: String(f.sig) };
  return !clean.w === !clean.h && await verify(pub, fileText(id, m, clean), clean.sig) ? clean : null;
}

/* ---------- the key: whoever has it can come in ---------- */

const digest = async (...words) => sha256(words.join(':'));
export const lockOf = async (key) => hex(await digest('group-lock', key));
export const proofOf = async (g, code) => hex(await digest('group-proof', g.id, g.key, code));
export const roomCode = async (g, room) => bytesToCode((await digest('group-room', g.key, room)).slice(0, 20));

/* ---------- on this PC ---------- */

let opening = null;
async function store(mode, work) {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('void-groups', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('groups', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const db = await opening;
  return new Promise((resolve, reject) => {
    const t = db.transaction('groups', mode);
    const request = work(t.objectStore('groups'));
    t.oncomplete = () => resolve(request?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}
export const loadGroups = () => store('readonly', (s) => s.getAll()).catch((e) => { console.warn('groups', e); return []; });
export const forgetGroup = (id) => store('readwrite', (s) => s.delete(id)).catch((e) => console.warn('groups', e));

const dirty = new Map();
let timer = null;
export function saveGroup(g) { // several changes in a row are written once
  dirty.set(g.id, g);
  timer ??= setTimeout(saveNow, 150);
}
export async function saveNow() {
  clearTimeout(timer);
  timer = null;
  const list = [...dirty.values()];
  dirty.clear();
  if (list.length) await store('readwrite', (s) => { for (const x of list) s.put(x); }).catch((e) => console.warn('groups', e));
}
addEventListener('pagehide', saveNow);
export const dontSave = (id) => dirty.delete(id);
