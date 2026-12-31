// Decides when moving photos and banners play. Only the ones on screen ever do.
import { el } from '../util.js';
import { prefs, whenPrefsChange } from '../prefs.js';
import { clipUrl } from '../net/clips.js';

const visible = new Set();
const HOST = 'button, li, .card, #display, #g-head';
let pointed = null; // what the mouse or keyboard is on, for "hover"

export const away = () => prefs.pauseAway && !document.hasFocus();

function decide(video) {
  const wanted = visible.has(video) && !away() && (prefs.autoplay === 'always' || !!pointed?.contains(video));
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
export const clipOf = (p, kind) => (prefs.autoplay === 'never' ? null : clipUrl(p.clips?.[kind]));

export function moving(className, url, still) {
  const video = el('video', { className, muted: true, loop: true, playsInline: true, preload: 'auto', src: url, poster: still || '', draggable: false, disablePictureInPicture: true });
  video.setAttribute('aria-hidden', 'true');
  watcher.observe(video);
  return video;
}
