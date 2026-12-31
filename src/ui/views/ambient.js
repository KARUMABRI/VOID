/* Cinematic light: the colours of the screens on stage, spread softly around
   them. One tiny canvas behind them all, blurred by the graphics card. */
import { $, el } from '../util.js';
import { state, onRender } from '../state.js';
import { prefs } from '../prefs.js';
import { video } from '../net/youtube.js';

const EVERY = 110, WIDE = 112; // ms between two looks at the screens; pixels
const BEYOND = 46;             // how far the light reaches past the stage, in CSS pixels
const FADE = 0.22;             // each look counts this much, so a cut to another scene melts in

const canvas = el('canvas', { id: 'ambient', ariaHidden: 'true', width: WIDE, height: 64 }), ctx = canvas.getContext('2d');
const stage = $('stage');
stage.prepend(canvas);

// YouTube's player doesn't show us its picture, so its light comes from the cover of the video.
let cover = null;
function coverOf(id) {
  if (cover?.id !== id) {
    const image = new Image();
    cover = { id, image };
    image.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  }
  return cover.image.complete && cover.image.naturalWidth ? cover.image : null;
}

function sources() {
  const list = [];
  for (const tile of stage.querySelectorAll('.tile')) {
    const screen = tile.querySelector('video');
    const picture = tile.classList.contains('youtube') ? video()?.id && coverOf(video().id) : screen && !screen.hidden && screen.readyState > 1 ? screen : null;
    if (picture) list.push([tile, picture]);
  }
  return list;
}

function draw() {
  const box = stage.getBoundingClientRect(), wide = box.width + 2 * BEYOND, tall = box.height + 2 * BEYOND, k = WIDE / wide;
  const height = Math.max(1, Math.round(tall * k));
  if (canvas.height !== height) canvas.height = height;
  ctx.globalCompositeOperation = 'destination-out'; // what is no longer there fades away
  ctx.fillStyle = `rgb(0 0 0 / ${FADE})`;
  ctx.fillRect(0, 0, WIDE, height);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = FADE;
  for (const [tile, picture] of sources()) {
    const t = tile.getBoundingClientRect(), pw = picture.videoWidth || picture.naturalWidth, ph = picture.videoHeight || picture.naturalHeight;
    const fit = Math.min(t.width / pw, t.height / ph) * 1.06, w = pw * fit, h = ph * fit;
    ctx.drawImage(picture, (t.x + (t.width - w) / 2 - box.x + BEYOND) * k, (t.y + (t.height - h) / 2 - box.y + BEYOND) * k, w * k, h * k);
  }
  ctx.globalAlpha = 1;
}

// Each screen takes the shape of its picture, so the round corners are the picture's own.
for (const event of ['loadedmetadata', 'resize']) document.addEventListener(event, ({ target: v }) => { if (v.matches?.('.tile > video') && v.videoWidth) v.style.setProperty('--shape', v.videoWidth / v.videoHeight); }, true);

let timer = null;
function decide() {
  const on = prefs.ambient && state.view === 'room' && !!state.room && !document.hidden && !document.fullscreenElement && !!stage.querySelector('.tile');
  stage.classList.toggle('ambient', on);
  if (on && !timer) timer = setInterval(draw, EVERY);
  if (!on && timer) { clearInterval(timer); timer = null; ctx.clearRect(0, 0, canvas.width, canvas.height); }
}
onRender(decide);
for (const event of ['visibilitychange', 'fullscreenchange']) document.addEventListener(event, decide);
export const isLit = () => !!timer; // for the tests
