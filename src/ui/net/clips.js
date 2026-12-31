/* Moving pictures: a GIF or video becomes a short silent clip on this PC. A
   profile only carries the clip's fingerprint; friends who don't have it yet
   ask for it once and keep it. The banner of a group travels the same way,
   from any member who has it. */
import { hex } from '../util.js';
import { changed } from '../state.js';
import { prefs, whenPrefsChange } from '../prefs.js';
import { handle, members, online, mates, whenGone } from './contact.js';

export const SECONDS = 6;
const FPS = 24;
const SIZES = { avatar: { w: 256, h: 256, rate: 5e5 }, banner: { w: 900, h: 300, rate: 14e5 } };
const LARGEST = 1.6e6; // bytes
const PART = 12000;    // characters per message, as in profile.js
const KEEP = 60;       // clips from other people
const HASH = /^[0-9a-f]{64}$/;

// A GIF picked inside VOID stays on KLIPY's site, as their rules ask: a profile
// carries its address, and each PC plays it straight from there.
const WEB = /^https:\/\/static\d?\.klipy\.com\/[\w\-./%]{1,200}\.(webm|mp4)(\?[\w\-.=&%]{0,100})?(#xywh=percent:-?\d{1,4}(\.\d)?(,-?\d{1,4}(\.\d)?){3})?$/;
export const isWeb = (ref) => typeof ref === 'string' && WEB.test(ref);
// How it was fitted into the frame goes after the address, where the site never sees it.
export const fitted = (url, { x, y, w, h }) => `${url}#xywh=percent:${[x, y, w, h].map((v) => (v * 100).toFixed(1)).join()}`;
export function partOf(ref) { // [address, part of the picture to show or null]
  const [url, part] = ref.split('#xywh=percent:');
  const [x, y, w, h] = part?.split(',').map(Number) ?? [];
  return [url, w >= 1 && h >= 1 ? { x, y, w, h } : null];
}
const broken = new Set(); // didn't load: the still or the colour shows instead
export function webFailed(url) {
  if (!isWeb(url) || broken.has(url)) return;
  broken.add(url);
  changed();
  setTimeout(tryAgain, 5 * 60000);
}
const tryAgain = () => { if (broken.size) { broken.clear(); changed(); } };
addEventListener('online', tryAgain);

export const cleanClips = (m) => Object.fromEntries(Object.keys(SIZES).map((kind) => [kind, HASH.test(m?.[kind]) || isWeb(m?.[kind]) ? m[kind] : null]));
const owners = [];
export const ownClips = (fn) => owners.push(fn); // the ones my profile and my groups use: kept, and given to whoever asks
const mine = () => owners.flatMap((fn) => fn());

/* ---------- making one ---------- */

// Draws a picture so that `box`, a part of it in fractions, fills the canvas;
// without one, as much as fits from the centre. A box that goes beyond the
// picture shows a blurred copy of it around the edges.
export function drawFitted(ctx, picture, pw, ph, box) {
  const { width: w, height: h } = ctx.canvas;
  const k = Math.max(w / pw, h / ph);
  const { x, y, w: bw, h: bh } = box ?? { x: 0.5 - w / k / pw / 2, y: 0.5 - h / k / ph / 2, w: w / k / pw, h: h / k / ph };
  if (Math.min(x, y, 1 - x - bw, 1 - y - bh) < -0.002) {
    const big = k * 1.2; // so the blur has no edges of its own
    ctx.save();
    ctx.filter = `blur(${Math.round(h / 14)}px) brightness(.62)`;
    ctx.drawImage(picture, (w - pw * big) / 2, (h - ph * big) / 2, pw * big, ph * big);
    ctx.restore();
  }
  ctx.drawImage(picture, -x * w / bw, -y * h / bh, w / bw, h / bh);
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function isMoving(file) {
  if (file.type.startsWith('video/')) return true;
  if (!/^image\/(gif|webp|png|apng|avif)$/.test(file.type)) return false;
  const decoder = new ImageDecoder({ data: file.stream(), type: file.type });
  try {
    await Promise.all([decoder.completed, decoder.tracks.ready]);
    return decoder.tracks.selectedTrack.frameCount > 1;
  } catch { return false; } finally { decoder.close(); }
}

async function playImage(file, show) {
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
  try {
    await Promise.all([decoder.completed, decoder.tracks.ready]);
    const start = performance.now();
    let due = 0;
    for (let i = 0; i < decoder.tracks.selectedTrack.frameCount && due < SECONDS * 1000; i++) {
      const { image } = await decoder.decode({ frameIndex: i });
      show(image, image.displayWidth, image.displayHeight, due / 1000 / SECONDS);
      const ms = image.duration / 1000;
      image.close();
      due += ms > 10 ? ms : 100; // as browsers do with "no delay" GIFs
      await wait(start + Math.min(due, SECONDS * 1000) - performance.now());
    }
  } finally { decoder.close(); }
}

// Starts it and waits for a picture: "loaded" comes before there is one to draw.
export async function startVideo(video) {
  const drawn = new Promise((r) => { video.requestVideoFrameCallback(r); });
  await video.play();
  await Promise.race([drawn, wait(700)]);
}

async function playVideo(file, show) {
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, src: URL.createObjectURL(file) });
  try {
    await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(new Error('unreadable video')); });
    if (!video.videoWidth) throw new Error('no picture in this video');
    const length = Math.min(SECONDS, video.duration || SECONDS);
    await startVideo(video);
    show(video, video.videoWidth, video.videoHeight, 0);
    const limit = performance.now() + length * 3000; // a video that stalls must not hang us
    while (!video.ended && video.currentTime < SECONDS && performance.now() < limit) {
      await wait(1000 / FPS);
      show(video, video.videoWidth, video.videoHeight, video.currentTime / length);
    }
  } finally { video.pause(); URL.revokeObjectURL(video.src); }
}

// How much there is to see in a picture: 0 for a plain colour, such as a black start.
const probe = new OffscreenCanvas(16, 16).getContext('2d', { willReadFrequently: true });
function detail(canvas) {
  probe.drawImage(canvas, 0, 0, 16, 16);
  const { data } = probe.getImageData(0, 0, 16, 16);
  const light = Array.from({ length: 256 }, (_, i) => data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]);
  const mean = light.reduce((a, b) => a + b) / 256;
  return Math.sqrt(light.reduce((a, b) => a + (b - mean) ** 2, 0) / 256);
}

// Resolves to { clip, still }: the clip's bytes and a canvas with a good picture
// from it, the first one unless a later one shows much more.
async function record(kind, file, rate, onProgress, box) {
  const { w, h } = SIZES[kind];
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const stream = canvas.captureStream(0);
  const [track] = stream.getVideoTracks();
  const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: rate });
  const chunks = [];
  recorder.ondataavailable = ({ data }) => chunks.push(data);
  const stopped = new Promise((r) => { recorder.onstop = r; });
  const still = Object.assign(document.createElement('canvas'), { width: w, height: h });
  let best = -1, nextLook = 0;
  recorder.start();
  try {
    await (file.type.startsWith('video/') ? playVideo : playImage)(file, (picture, pw, ph, done) => {
      ctx.fillStyle = '#15180f';
      ctx.fillRect(0, 0, w, h);
      drawFitted(ctx, picture, pw, ph, box);
      if (done >= nextLook) {
        nextLook = done + 0.08;
        const found = detail(canvas);
        if (best < 0 || found > best * 1.5 + 5) { best = found; still.getContext('2d').drawImage(canvas, 0, 0); }
      }
      track.requestFrame();
      onProgress(Math.min(1, done));
    });
    track.requestFrame(); // so the last picture stays up as long as the others
    await wait(60);
  } finally { recorder.stop(); await stopped; track.stop(); }
  return { clip: await new Blob(chunks).arrayBuffer(), still };
}

export async function makeClip(kind, file, onProgress = () => {}, box = null) {
  for (const share of [1, 0.45]) {
    const made = await record(kind, file, SIZES[kind].rate * share, onProgress, box);
    if (made.clip.byteLength > LARGEST) continue;
    return { still: made.still, hash: await save(made.clip) };
  }
  throw new Error('clip too large');
}

/* ---------- keeping them ---------- */

let opening = null;
async function store(mode, work) {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('void', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('clips', { keyPath: 'hash' }).createIndex('added', 'added');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const db = await opening;
  return new Promise((resolve, reject) => {
    const t = db.transaction('clips', mode);
    const request = work(t.objectStore('clips'));
    t.oncomplete = () => resolve(request?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

const fingerprint = async (bytes) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));

const isAt = (bytes, at, ...values) => values.every((b, i) => bytes[at + i] === b);
function kindOf(bytes) { // what the first bytes say it is
  if (isAt(bytes, 0, 0x1a, 0x45, 0xdf, 0xa3)) return 'video/webm';
  return isAt(bytes, 0, 0x52, 0x49, 0x46, 0x46) && isAt(bytes, 8, 0x57, 0x45, 0x42, 0x50) ? 'image/webp' : null;
}

const urls = new Map(); // hash -> address to play it from, or null when it isn't here (yet)
const ready = (hash, bytes) => { if (!urls.get(hash)) urls.set(hash, URL.createObjectURL(new Blob([bytes], { type: kindOf(new Uint8Array(bytes, 0, 12)) }))); changed(); };

const fromBase64 = (text) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));
export const keepPicture = (dataUrl) => save(fromBase64(dataUrl.split(',')[1]).buffer);
async function save(bytes) {
  const hash = await fingerprint(bytes);
  await store('readwrite', (s) => {
    s.put({ hash, bytes, added: Date.now() });
    let kept = 0;
    s.index('added').openKeyCursor(null, 'prev').onsuccess = ({ target: { result: at } }) => {
      if (!at) return;
      if (at.primaryKey !== hash && !mine().includes(at.primaryKey) && ++kept > KEEP) s.delete(at.primaryKey);
      at.continue();
    };
  });
  ready(hash, bytes);
  return hash;
}

export async function find(hash) {
  if (urls.get(hash)) return true;
  const row = await store('readonly', (s) => s.get(hash)).catch(() => null);
  if (row) ready(hash, row.bytes);
  return !!row;
}

export function clipUrl(hash) {
  if (!hash) return null;
  if (isWeb(hash)) return broken.has(hash) ? null : hash;
  if (!urls.has(hash)) { urls.set(hash, null); find(hash); }
  return urls.get(hash);
}

/* ---------- asking and answering ---------- */

const asking = new Map(); // hash -> { from: contact, parts }
export const isAsking = (hash) => asking.has(hash);
export function askFor(c, hash) {
  asking.set(hash, { from: c, parts: [] });
  c.send({ t: 'clip?', hash });
}

export async function wantClips(c) {
  if (prefs.autoplay === 'never') return; // nothing to play, nothing to download
  for (const [hash, a] of asking) if (a.from === c && !Object.values(c.clips).includes(hash) && !mine().includes(hash)) asking.delete(hash);
  for (const hash of Object.values(c.clips)) {
    if (!hash || isWeb(hash) || asking.has(hash) || await find(hash) || asking.has(hash)) continue;
    askFor(c, hash);
  }
}
const everyone = () => [...members.values(), ...online.values(), ...mates.values()];
whenPrefsChange((key) => { if (key === 'autoplay') everyone().forEach(wantClips); });
whenGone((c) => {
  for (const [hash, a] of asking) if (a.from === c) asking.delete(hash);
  everyone().forEach(wantClips); // someone else may have the same one
});

handle('clip', async (c, m) => {
  const a = asking.get(m.hash);
  if (a?.from !== c || typeof m.d !== 'string' || m.d.length > PART || m.i !== a.parts.length || !(m.n > 0 && m.n <= Math.ceil(LARGEST * 4 / 3 / PART) + 1)) return;
  a.parts.push(m.d);
  if (a.parts.length < m.n) return;
  asking.delete(m.hash);
  const bytes = fromBase64(a.parts.join(''));
  if (kindOf(bytes) && bytes.length <= LARGEST && await fingerprint(bytes) === m.hash) await save(bytes.buffer);
});

// They don't have it after all.
handle('clip!', (c, m) => {
  if (asking.get(m.hash)?.from !== c) return;
  asking.delete(m.hash);
  (c.without ??= new Set()).add(m.hash);
});

handle('clip?', (c, m) => {
  if (!mine().includes(m.hash)) return;
  c.sending ??= new Set();
  if (c.sending.has(m.hash)) return;
  c.sending.add(m.hash);
  send(c, m.hash).catch((e) => console.warn('clip', e)).then(() => c.sending.delete(m.hash));
});

// Gently, so calls and pings on the same line are never held up.
async function send(c, hash) {
  const row = await store('readonly', (s) => s.get(hash));
  if (!row) { c.send({ t: 'clip!', hash }); return; }
  const bytes = new Uint8Array(row.bytes);
  const SLICE = PART / 4 * 3;
  const n = Math.ceil(bytes.length / SLICE);
  for (let i = 0; i < n && c.conn.open; i++) {
    while (c.conn.open && c.conn.dataChannel?.bufferedAmount > 5 * PART) await wait(30);
    c.send({ t: 'clip', hash, i, n, d: btoa(String.fromCharCode(...bytes.subarray(i * SLICE, (i + 1) * SLICE))) });
    if (i % 4 === 3) await wait(10);
  }
}
