// Decides when moving photos and banners play. Only the ones on screen ever do.
import { el } from '../util.js';
import { prefs, whenPrefsChange } from '../prefs.js';
import { clipUrl, isWeb, partOf, webFailed } from '../net/clips.js';

const visible = new Set();
const HOST = 'button, li, .card, #display, #g-head';
let pointed = null; // what the mouse or keyboard is on, for "hover"

export const away = () => prefs.pauseAway && !document.hasFocus();

function decide(video) {
  const wanted = visible.has(video) && !away() && (prefs.autoplay === 'always' || (prefs.autoplay === 'hover' && !!pointed?.contains(video)));
  if (wanted === !video.paused) return;
  if (wanted) { video.play().catch(() => {}); return; } // cut short by a pause: nothing to do
  video.pause();
  if (prefs.autoplay === 'hover' && !away()) video.currentTime = 0;
}
const decideAll = () => {
  document.body.classList.toggle('away', away());
  visible.forEach(decide);
};

const watcher = new IntersectionObserver((entries) => {
  for (const { target: video, isIntersecting } of entries) {
    if (isIntersecting) visible.add(video); else visible.delete(video);
    decide(video);
    if (video.isConnected) continue;
    watcher.unobserve(video); // redrawn without it: let go of the decoder
    video.removeAttribute('src');
    video.load();
  }
});

for (const event of ['focus', 'blur']) addEventListener(event, decideAll);
for (const event of ['pointerover', 'focusin']) {
  document.addEventListener(event, ({ target }) => {
    const host = target.closest?.(HOST) ?? null;
    if (host === pointed) return;
    pointed = host;
    if (prefs.autoplay === 'hover') decideAll();
  });
}
document.documentElement.addEventListener('pointerleave', () => { pointed = null; if (prefs.autoplay === 'hover') decideAll(); });
whenPrefsChange(decideAll);
decideAll();

// Where to play this person's clip from, or null when only the still will do.
// One from the web has no still: with autoplay off it stays on its first picture.
export const clipOf = (p, kind) => (prefs.autoplay === 'never' && !isWeb(p.clips?.[kind]) ? null : clipUrl(p.clips?.[kind]));

export function moving(className, url, still) {
  const [src, part] = partOf(url);
  const video = el('video', { className, muted: true, loop: true, playsInline: true, preload: 'auto', src, poster: still || '', draggable: false, disablePictureInPicture: true });
  video.setAttribute('aria-hidden', 'true');
  if (part) Object.assign(video.style, { objectViewBox: `inset(${part.y}% ${100 - part.x - part.w}% ${100 - part.y - part.h}% ${part.x}%)`, background: '#0b0d08' });
  video.onerror = () => { if (video.isConnected) webFailed(url); };
  watcher.observe(video);
  return video;
}
