/* Photos and files in the chat of a group. The message carries only what the
   file is, signed by whoever sent it; the contents go from PC to PC, from
   anyone in the group who has them. Photos come by themselves, the rest when
   asked for. Everything kept here counts towards the limit people may set. */
import { hex } from '../util.js';
import { changed } from '../state.js';
import { prefs } from '../prefs.js';
import { handle, nearby } from './contact.js';
import { BLOCK, SUM_START, chain, fetchStored, sendStored, lending } from './files.js';
import { groups, isIn, peopleOf, say } from './groups.js';
import { LARGEST, isPhoto } from './group-data.js';
import { FILES_SINCE } from './profile.js';
import { identity } from './identity.js';

const { desktop } = window;
const AT_ONCE = 3, FROM_ONE = 2, LEND = 4;

const held = new Map(); // hash -> size, on this PC
for (const { hash, size } of await desktop.storeList()) held.set(hash, size);
const fetching = new Map(); // hash -> transfer
const wanted = new Map();   // hash -> file, asked for by hand
const saved = new Set();    // copied to Downloads since the app opened
let removed = new Set();    // deleted to make room: they don't come back by themselves
try { removed = new Set(JSON.parse(localStorage.removedFiles || '[]')); } catch { /* start fresh */ }

let version = 0;
const touch = () => { version++; changed(); };
const percent = (x) => (x.size ? Math.floor(x.bytes / x.size * 100) : 0);
export const filesVersion = () => `${version} ${[...fetching.values()].map(percent)}`; // for redrawing the chat

const listeners = [];
export const whenFull = (fn) => listeners.push(fn); // fn(size of what didn't fit in the limit)

/* ---------- room ---------- */

export const used = () => { let sum = 0; for (const size of held.values()) sum += size; return sum; };
export const count = () => held.size;
export const limit = () => prefs.storage * 1e6; // 0: none
const coming = () => { let sum = 0; for (const x of fetching.values()) sum += x.size; return sum; };
const fits = (size) => !limit() || used() + coming() + size <= limit();

// The oldest files, by when they were sent, until only `left` bytes would stay.
// Those whose message is gone from the chat come first.
export function oldest(left) {
  const sent = new Map();
  for (const g of groups.values()) for (const m of g.messages) if (m.file) sent.set(m.file.hash, Math.max(m.at, sent.get(m.file.hash) ?? 0));
  const list = [];
  let stay = used(), bytes = 0;
  for (const [hash, size] of [...held].sort((a, b) => (sent.get(a[0]) ?? 0) - (sent.get(b[0]) ?? 0))) {
    if (stay <= left) break;
    list.push(hash);
    stay -= size;
    bytes += size;
  }
  return { list, bytes };
}
export async function erase(list) {
  for (const hash of await desktop.storeDelete(list)) { held.delete(hash); removed.add(hash); saved.delete(hash); }
  removed = new Set([...removed].slice(-3000));
  localStorage.removedFiles = JSON.stringify([...removed]);
  touch();
}

/* ---------- sending ---------- */

// Resolves to 'ok', 'large', 'limit', 'full' or 'unreadable'.
export async function share(g, file, look = {}) {
  if (file.size > LARGEST) return 'large';
  if (!fits(file.size)) { listeners.forEach((fn) => fn(file.size)); return 'limit'; }
  const id = crypto.randomUUID();
  try {
    if (await desktop.fileOpen(id, file.name, file.size, true) === 'full') return 'full';
    let sum = SUM_START;
    for (let at = 0; at < file.size; at += BLOCK) {
      const block = new Uint8Array(await file.slice(at, at + BLOCK).arrayBuffer());
      sum = await chain(sum, block);
      await desktop.fileWrite(id, block);
    }
    const hash = hex(sum);
    await desktop.fileFinish(id, hash);
    held.set(hash, file.size);
    removed.delete(hash);
    await say(g, '', { hash, name: file.name, size: file.size, w: look.w ?? null, h: look.h ?? null });
    touch();
    return 'ok';
  } catch (e) {
    console.warn('share', e);
    desktop.fileDiscard(id);
    return 'unreadable';
  }
}

/* ---------- fetching ---------- */

const automatic = (file) => isPhoto(file) && !removed.has(file.hash);
// 'here', a percentage, 'waiting' (for someone who has it), 'limit', 'removed' or 'away' (nobody asked).
export function whereIs(file) {
  if (held.has(file.hash)) return saved.has(file.hash) ? 'saved' : 'here';
  if (fetching.has(file.hash)) return `${percent(fetching.get(file.hash))}%`;
  if (wanted.has(file.hash) || automatic(file)) return fits(file.size) ? 'waiting' : 'limit';
  return removed.has(file.hash) ? 'removed' : 'away';
}
export const pictureUrl = (file) => `void-file://photo/${file.hash}`;

export async function save(file) {
  await desktop.storeSave(file.hash, file.name);
  saved.add(file.hash);
  touch();
}
export const show = (file) => desktop.fileShow(file.hash);

// Asked for by hand: a photo to see, anything else straight to Downloads.
export function get(file) {
  removed.delete(file.hash);
  if (held.has(file.hash)) return save(file).catch((e) => console.warn('save', e));
  if (!fits(file.size)) { listeners.forEach((fn) => fn(file.size)); touch(); return undefined; }
  wanted.set(file.hash, file);
  touch();
  return work();
}

function from(g, m) { // who to ask: the sender first
  const near = peopleOf(g).map((p) => p.code).filter((code) => code !== identity.code).sort((a, b) => (b === m.by) - (a === m.by)).map(nearby);
  const busy = (c) => [...fetching.values()].filter((x) => x.c === c).length;
  return near.find((c) => c?.version >= FILES_SINCE && !c.lacks?.has(m.file.hash) && busy(c) < FROM_ONE);
}
function work() {
  for (const g of groups.values()) {
    for (const m of g.messages.toReversed()) { // the newest first
      if (fetching.size >= AT_ONCE) return;
      const { file } = m;
      if (!file || held.has(file.hash) || fetching.has(file.hash) || !(wanted.has(file.hash) || automatic(file)) || !fits(file.size)) continue;
      const c = from(g, m);
      if (c) fetchFrom(c, file);
    }
  }
}
function fetchFrom(c, file) {
  const x = fetchStored(c, file);
  fetching.set(file.hash, x);
  x.result.then(async (how) => {
    fetching.delete(file.hash);
    if (how !== 'done') (c.lacks ??= new Set()).add(file.hash); // try someone else, and them again later
    else {
      held.set(file.hash, file.size);
      if (wanted.delete(file.hash) && !isPhoto(file)) await save(file).catch((e) => console.warn('save', e));
    }
    touch();
    work();
  });
  touch();
}
setInterval(work, 1500);
setInterval(() => { for (const g of groups.values()) for (const p of peopleOf(g)) nearby(p.code)?.lacks?.clear(); }, 45000);

/* ---------- lending: only what is in a group we share ---------- */

handle('file-want', (c, m) => {
  const mine = [...groups.values()].some((g) => isIn(g, c.key) && g.messages.some((x) => x.file?.hash === m.hash));
  if (typeof m.id !== 'string' || !/^[0-9a-f-]{36}$/.test(m.id)) return;
  if (!mine || !held.has(m.hash) || lending(c) >= LEND) { c.send({ t: 'file-no', id: m.id }); return; }
  sendStored(c, m.id, m.hash, held.get(m.hash));
}, ['friend', 'mate']);
