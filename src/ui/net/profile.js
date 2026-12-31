/* My profile, and applying the ones friends send. Profiles live on each PC and
   travel straight to the people we are connected to. */
import { visible } from '../util.js';
import { changed } from '../state.js';
import { handle, broadcast, DEFAULT_COLOR } from './contact.js';
import { prefs, whenPrefsChange } from '../prefs.js';
import { cleanStatus } from './status.js';
import { cleanSound } from '../entrances.js';
import { cleanClips, drawFitted, isMoving, makeClip, ownClips, wantClips } from './clips.js';

export const IMAGES = { avatar: { w: 256, h: 256 }, banner: { w: 1020, h: 340 } };
const PROTOCOL = 5; // 3: knows groups, 4: files in groups, 5: private chats, replies and reactions
const PART = 12000; // characters per message; the data channel refuses 16 KB or more
const MAX_PARTS = 40;

export const cleanName = (n) => visible(n).trim().slice(0, 24) || 'Amigo';
export const GROUPS_SINCE = 3;
export const FILES_SINCE = 4;
export const CHATS_SINCE = 5;
export const cleanColor = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : DEFAULT_COLOR);

export const FRAMES = ['none', 'ring', 'glow', 'spin'];
export const SHAPES = ['circle', 'soft', 'hexagon'];
export const cleanStyle = (s) => ({
  color2: /^#[0-9a-f]{6}$/i.test(s?.color2) ? s.color2 : null, // null: just the one colour
  frame: FRAMES.includes(s?.frame) ? s.frame : 'none',
  shape: SHAPES.includes(s?.shape) ? s.shape : 'circle',
  tint: s?.tint === true,
});

export const profile = { name: '', bio: '', color: DEFAULT_COLOR, avatar: null, banner: null, showGame: true };
try { Object.assign(profile, JSON.parse(localStorage.profile || '{}')); } catch { /* start fresh */ }
profile.name ||= localStorage.name || '';
profile.game = null;
profile.hours = []; // hours.js
profile.style = cleanStyle(profile.style);
profile.clips = cleanClips(profile.clips);
// When I come in. cleanSound lets 'undefined' through, and has to: up to 2.5.8 that is what people signed in their groups.
profile.sounds = { call: cleanSound(profile.sounds?.call ?? 'suave'), group: cleanSound(profile.sounds?.group ?? 'suave') };
ownClips(() => Object.values(profile.clips));
if (profile.color === '#ffc247') profile.color = DEFAULT_COLOR; // the default before 2.1

export function saveProfile() {
  const { game, hours, ...saved } = profile;
  try { localStorage.profile = JSON.stringify(saved); return true; } catch { return false; }
}

export const shownGame = (p) => (p === profile && !p.showGame ? null : p.game);

/* ---------- sending ---------- */

export const textPart = () => ({ t: 'profile', v: PROTOCOL, files: true, name: profile.name, bio: profile.bio, color: profile.color, style: profile.style, clips: profile.clips, status: prefs.status });
export function gamePart() {
  const g = prefs.status === 'hidden' ? null : shownGame(profile);
  return { t: 'game', name: g?.name ?? null, ms: g ? Date.now() - g.since : 0 }; // elapsed: clocks differ between PCs
}
export function imageParts(kind) {
  const data = profile[kind] || '';
  const n = Math.ceil(data.length / PART);
  if (!n) return [{ t: 'img', kind, i: 0, n: 0, d: '' }];
  return Array.from({ length: n }, (_, i) => ({ t: 'img', kind, i, n, d: data.slice(i * PART, (i + 1) * PART) }));
}
export const wholeProfile = () => [textPart(), gamePart(), ...imageParts('avatar'), ...imageParts('banner')];

// Saves, tells everyone, redraws. False when this PC could not store it.
export function publish(...parts) {
  const saved = saveProfile();
  broadcast(...parts);
  changed();
  return saved;
}

export function setName(name) {
  if (!name || name === profile.name) return;
  profile.name = name;
  publish(textPart());
}

// From a picture, a GIF or a video: { still, clip }. The clip is null when
// nothing moves. `box` is the part to show, from views/fit.js.
export async function prepare(kind, file, onProgress, box = null) {
  const { w, h } = IMAGES[kind];
  const moving = await isMoving(file) ? await makeClip(kind, file, onProgress, box) : null;
  const bitmap = await createImageBitmap(moving?.still ?? file);
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  drawFitted(ctx, bitmap, bitmap.width, bitmap.height, moving ? null : box);
  bitmap.close();
  let still;
  for (const quality of [0.88, 0.7, 0.5, 0.3]) {
    still = canvas.toDataURL('image/webp', quality);
    if (still.length <= PART * MAX_PARTS) break;
  }
  return { still, clip: moving?.hash ?? null };
}

// null removes it. Everyone gets the still, which is what versions before 2.5
// show, and the clip goes to whoever asks for it.
export async function setImage(kind, file, onProgress, box) {
  const { still, clip } = file ? await prepare(kind, file, onProgress, box) : { still: null, clip: null };
  profile[kind] = still;
  profile.clips[kind] = clip;
  return publish(textPart(), ...imageParts(kind));
}

// A GIF from the web: only its address. Versions before this one show the colour.
export function setWeb(kind, url) {
  profile[kind] = null;
  profile.clips[kind] = url;
  return publish(textPart(), ...imageParts(kind));
}

/* ---------- receiving: all of it comes from another PC, so check it ---------- */

const onUpdate = [];
export const whenProfileArrives = (fn) => onUpdate.push(fn);
const updated = (c) => { onUpdate.forEach((fn) => fn(c)); changed(); };

handle('profile', (c, m) => {
  c.name = cleanName(m.name);
  c.bio = String(m.bio ?? '').slice(0, 160);
  c.color = cleanColor(m.color);
  c.style = cleanStyle(m.style);
  c.clips = cleanClips(m.clips);
  c.status = cleanStatus(m.status);
  c.files = m.files === true;
  c.version = Number.isInteger(m.v) ? m.v : 1;
  updated(c);
  wantClips(c);
});

handle('game', (c, m) => {
  const ms = Number.isFinite(m.ms) ? Math.max(0, m.ms) : 0;
  c.game = m.name ? { name: visible(m.name).slice(0, 80), since: Date.now() - ms } : null;
  updated(c);
});

handle('img', (c, m) => {
  if (!Object.hasOwn(IMAGES, m.kind)) return;
  if (m.n === 0) { c[m.kind] = null; updated(c); return; }
  if (!Number.isInteger(m.n) || m.n < 0 || m.n > MAX_PARTS || typeof m.d !== 'string' || m.d.length > PART) return;
  c.parts ??= {};
  if (m.i === 0) c.parts[m.kind] = [];
  const parts = c.parts[m.kind];
  if (!parts || m.i !== parts.length) return;
  parts.push(m.d);
  if (parts.length < m.n) return;
  delete c.parts[m.kind];
  const data = parts.join('');
  if (/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+=*$/.test(data)) { c[m.kind] = data; updated(c); }
});

whenPrefsChange((key) => { if (key === 'status') broadcast(textPart(), gamePart()); });
window.desktop.onGame((game) => {
  profile.game = game;
  broadcast(gamePart());
  changed();
});
