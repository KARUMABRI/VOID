// Fitting a photo, GIF or video into its frame: drag to move it, and the wheel
// or the slider to resize it, down to the whole picture with nothing cut off.
import { $, el } from '../util.js';
import { profile, IMAGES } from '../net/profile.js';
import { SECONDS, isWeb, drawFitted, startVideo } from '../net/clips.js';

const CLOSEST = 5; // times the size that fills the frame
const NAMES = { avatar: 'Ajustar a foto', banner: 'Ajustar o banner' };
const stage = $('fit-stage');
let media = null, answer = null;
let frame = null; // { x, y, w, h } on the stage
let own = null;   // the picture's own size
let at = null;    // { x, y, k }: the point of the picture in the middle of the frame, and its scale

const size = (node) => ({ w: node.naturalWidth || node.videoWidth, h: node.naturalHeight || node.videoHeight });
const whole = () => Math.min(frame.w / own.w, frame.h / own.h);
const full = () => Math.max(frame.w / own.w, frame.h / own.h);
const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

function outline(shape) {
  const { x, y, w, h } = frame;
  if (shape === 'hexagon') return `M${[[50, 0], [95, 25], [95, 75], [50, 100], [5, 75], [5, 25]].map(([a, b]) => `${x + w * a / 100} ${y + h * b / 100}`).join('L')}Z`;
  const r = shape === 'circle' ? w / 2 : shape === 'soft' ? w * 0.27 : 14;
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
}

function place(change = {}) {
  Object.assign(at, change);
  at.k = clamp(at.k, whole(), full() * CLOSEST);
  for (const [axis, side] of [['x', 'w'], ['y', 'h']]) { // no gap on a side that could be filled
    const half = frame[side] / 2 / at.k;
    at[axis] = half * 2 >= own[side] ? own[side] / 2 : clamp(at[axis], half, own[side] - half);
  }
  $('fit-behind').hidden = at.k > full() * 0.998;
  Object.assign(media.style, { width: `${own.w * at.k}px`, height: `${own.h * at.k}px`, translate: `${frame.x + frame.w / 2 - at.x * at.k}px ${frame.y + frame.h / 2 - at.y * at.k}px` });
  $('fit-size').value = Math.log(at.k / whole()) / Math.log(full() * CLOSEST / whole());
}
// Zooms around a point of the stage, which stays where it is.
function zoom(k, x = frame.x + frame.w / 2, y = frame.y + frame.h / 2) {
  const wanted = clamp(k, whole(), full() * CLOSEST);
  const dx = x - frame.x - frame.w / 2, dy = y - frame.y - frame.h / 2;
  place({ x: at.x + dx / at.k - dx / wanted, y: at.y + dy / at.k - dy / wanted, k: wanted });
}

// `source`: a file, or the address of a GIF. Resolves to the part of the
// picture that fills the frame, in fractions of it, or null if they gave up.
export async function fit(kind, source, shape = kind === 'banner' ? 'banner' : profile.style.shape) {
  const web = isWeb(source), url = web ? source : URL.createObjectURL(source);
  const video = web || source.type.startsWith('video/');
  media = video ? el('video', { muted: true, loop: true, playsInline: true }) : el('img', { alt: '', draggable: false });
  try {
    await new Promise((resolve, reject) => {
      media[video ? 'onloadeddata' : 'onload'] = resolve;
      media.onerror = () => reject(new Error('unreadable picture'));
      media.src = url;
    });
    own = size(media);
    if (!own.w || !own.h) throw new Error('no picture in this file');
    if (video) {
      media.ontimeupdate = () => { if (!web && media.currentTime > SECONDS) media.currentTime = 0; };
      await startVideo(media).catch(() => {});
    }
    $('fit-title').textContent = NAMES[kind];
    $('fit').showModal();
    stage.insertBefore(media, $('fit-shade'));
    const { clientWidth: sw, clientHeight: sh } = stage, ratio = IMAGES[kind].w / IMAGES[kind].h;
    const w = Math.min(sw - 48, (sh - 40) * ratio), h = w / ratio;
    frame = { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
    $('fit-shade').firstElementChild.setAttribute('d', `M0 0H${sw}V${sh}H0Z${outline(shape)}`);
    $('fit-shade').lastElementChild.setAttribute('d', outline(shape));
    const behind = $('fit-behind');
    Object.assign(behind, { width: w, height: h });
    Object.assign(behind.style, { left: `${frame.x}px`, top: `${frame.y}px` });
    if (!web) drawFitted(behind.getContext('2d'), media, own.w, own.h, { x: -9, y: -9, w: 1, h: 1 }); // only what goes behind it
    at = { x: own.w / 2, y: own.h / 2, k: full() };
    place();
    stage.focus({ focusVisible: false });
    return await new Promise((resolve) => { answer = resolve; });
  } finally {
    answer = null;
    media.remove();
    media.removeAttribute('src');
    if (!web) URL.revokeObjectURL(url);
  }
}

$('fit-ok').onclick = () => {
  const w = frame.w / at.k / own.w, h = frame.h / at.k / own.h;
  answer?.({ x: at.x / own.w - w / 2, y: at.y / own.h - h / 2, w, h });
  $('fit').close();
};
$('fit').addEventListener('close', () => answer?.(null));
$('fit-all').onclick = () => place({ k: whole() });
$('fit-fill').onclick = () => place({ k: full() });
$('fit-size').oninput = () => zoom(whole() * (full() * CLOSEST / whole()) ** Number($('fit-size').value));
let held = null; // where the pointer was
stage.onpointerdown = (e) => { if (e.button === 0) { stage.setPointerCapture(e.pointerId); held = [e.clientX, e.clientY]; } };
stage.onpointermove = (e) => {
  if (!held || !stage.hasPointerCapture(e.pointerId)) return;
  place({ x: at.x - (e.clientX - held[0]) / at.k, y: at.y - (e.clientY - held[1]) / at.k });
  held = [e.clientX, e.clientY];
};
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  const box = stage.getBoundingClientRect();
  zoom(at.k * Math.exp(-e.deltaY / 500), e.clientX - box.x, e.clientY - box.y);
}, { passive: false });
stage.onkeydown = (e) => {
  const [x, y] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [];
  if (x === undefined) return;
  e.preventDefault();
  place({ x: at.x + x * 10 / at.k, y: at.y + y * 10 / at.k });
};
