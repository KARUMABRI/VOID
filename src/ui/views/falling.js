/* Light, water or snow falling behind the app, if chosen in the settings. What
   falls lands on messages, cards and the edges of the window, never over text:
   light bounces and goes out, water splashes and runs down the side, snow piles
   up and melts. It stops while another program is in front. */
import { $ } from '../util.js';
import { prefs, whenPrefsChange } from '../prefs.js';

const THINGS = '#g-messages :is(p, .photo, .file), #g-form, .box, .tile, #g-side .people-list, #toasts li, #my-card';
const LOOK_AGAIN = 250;   // ms between two looks at where things are
const FRAME = 1000 / 62;  // enough for a background, also on a 180 Hz screen
const CELL = 6;           // px of each column of a pile of snow
const canvas = $('falling'), ctx = canvas.getContext('2d');
const random = (from, to) => from + Math.random() * (to - from);

let width = 0, height = 0, left = 0, top = 0;
let things = new Map();   // element -> { x, y, w, h, snow }
let bits = [];            // what is in the air, or running down
let rings = [];           // short marks where something landed
const floor = { x: 0, y: 0, w: 0, h: 40, snow: null };

/* ---------- where things are ---------- */

function measure() {
  const box = $('page').getBoundingClientRect(), k = Math.min(devicePixelRatio, 1.5);
  [left, top] = [box.left, box.top];
  if (width === Math.round(box.width) && height === Math.round(box.height) && canvas.k === k) return;
  [width, height, canvas.k] = [Math.round(box.width), Math.round(box.height), k];
  Object.assign(canvas.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  [canvas.width, canvas.height] = [width * k, height * k];
  Object.assign(floor, { y: height, w: width, snow: null });
}
// With the light around the screens on, the bars beside a picture can't be seen:
// things land on the picture itself, not on the empty part of its tile.
const edges = (el) => ((el.matches('.ambient > .tile') && el.querySelector(':scope > video:not([hidden])')) || el).getBoundingClientRect();
function place(el, t) {
  const r = edges(el), area = t.area?.getBoundingClientRect();
  Object.assign(t, { x: r.left - left, y: r.top - top, w: r.width, h: r.height });
  if (t.snow && t.snow.length !== Math.max(1, Math.ceil(t.w / CELL))) t.snow = null; // another size
  // Scrolled away, or with its upper edge out of sight.
  t.off = !r.width || t.y > height || t.y + t.h < 0 || (area && (r.top < area.top - 1 || r.top > area.bottom));
}
function look() {
  measure();
  const now = new Map();
  for (const el of document.querySelectorAll(THINGS)) {
    const t = things.get(el) ?? { area: el.closest('#g-messages, .scroll'), snow: null, el };
    place(el, t);
    if (!t.off || t.snow) now.set(el, t);
  }
  things = now;
}

/* ---------- each kind ---------- */

const KINDS = {
  light: {
    most: 46,
    make: () => ({ x: random(0, width), y: -8, vx: random(-14, 14), vy: random(40, 92), r: random(1.3, 3), life: 1, bounces: 0, beat: random(0, 6) }),
    move(b, dt) {
      if (b.bounces) b.vy += 210 * dt;
      b.beat += dt * 2.4;
      if (b.bounces) b.life -= dt * 0.42;
    },
    land(b, y) {
      b.y = y - b.r;
      b.bounces++;
      b.vy = -random(60, 105) / b.bounces;
      b.vx += random(-26, 26);
      b.life -= 0.16;
      rings.push({ kind: 'flash', x: b.x, y, life: 1, size: random(26, 44) });
    },
    side(b) { b.vx *= -0.9; rings.push({ kind: 'spark', x: b.x, y: b.y, life: 1, size: 14 }); },
    draw(b, tint) {
      const glow = b.life * (0.62 + 0.3 * Math.sin(b.beat));
      ctx.globalAlpha = Math.max(0, glow);
      ctx.drawImage(tint.glow, b.x - b.r * 6, b.y - b.r * 6, b.r * 12, b.r * 12);
    },
  },
  water: {
    most: 95,
    make: () => ({ x: random(0, width), y: random(-160, -10), vx: 0, vy: random(520, 760), r: random(0.9, 1.6), life: 1 }),
    move(b, dt) {
      if (b.on) { run(b, dt); return; }
      if (b.small) { b.vy += 900 * dt; b.life -= dt * 1.7; }
    },
    land(b, y, t) {
      if (b.small) { b.life = 0; return; }
      rings.push({ kind: 'ripple', x: b.x, y, life: 1, size: random(9, 16) });
      for (let i = random(3, 6) | 0; i; i--) bits.push({ x: b.x, y: y - 1, vx: random(-90, 90), vy: random(-190, -70), r: random(0.6, 1.2), life: 1, small: true });
      if (t !== floor && Math.random() < 0.34 && bits.length < 160) bits.push({ on: t, x: b.x, y, r: random(1.5, 2.4), life: 1, vx: 0, vy: 0, way: b.x < t.x + t.w / 2 ? -1 : 1, along: b.x - t.x, down: 0, speed: random(38, 80) });
      b.life = 0;
    },
    side(b) { if (b.small) b.life = 0; },
    draw(b, tint) {
      ctx.globalAlpha = b.on ? 0.75 : b.small ? b.life * 0.8 : 0.46;
      ctx.fillStyle = ctx.strokeStyle = tint.water;
      if (b.on || b.small) { ctx.beginPath(); ctx.ellipse(b.x, b.y, b.r, b.r * (b.down ? 1.7 : 1), 0, 0, 7); ctx.fill(); return; }
      ctx.lineWidth = b.r; ctx.beginPath(); ctx.moveTo(b.x, b.y - b.vy * 0.026); ctx.lineTo(b.x, b.y); ctx.stroke();
    },
  },
  snow: {
    most: 90,
    make: () => ({ x: random(-20, width + 20), y: -6, vx: random(-9, 9), vy: random(34, 82), r: random(1.2, 3), life: 1, beat: random(0, 6) }),
    move(b, dt) { b.beat += dt * 1.3; b.x += Math.sin(b.beat) * 13 * dt; },
    land(b, y, t) { pile(t, b.x, b.r); b.life = 0; },
    side(b) { b.vx *= -0.5; },
    draw(b, tint) { ctx.globalAlpha = 0.72; ctx.fillStyle = tint.snow; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fill(); },
  },
};

// A drop on something: along its top to the nearer end, down the side, and off.
function run(b, dt) {
  const t = b.on;
  if (t.off || !t.el.isConnected) { b.life = 0; return; }
  const corner = Math.min(16, t.h / 2);
  if (!b.down) {
    b.along += b.way * b.speed * dt;
    const past = b.way < 0 ? corner - b.along : b.along - (t.w - corner); // how far round the corner
    if (past <= 0) { [b.x, b.y] = [t.x + b.along, t.y - 0.5]; return; }
    const turn = Math.min(Math.PI / 2, past / corner);
    b.x = (b.way < 0 ? t.x + corner : t.x + t.w - corner) + b.way * Math.sin(turn) * corner;
    b.y = t.y + corner - Math.cos(turn) * corner;
    if (turn >= Math.PI / 2) b.down = corner;
    return;
  }
  b.speed += 60 * dt;
  b.down += b.speed * dt;
  [b.x, b.y] = [b.way < 0 ? t.x : t.x + t.w, t.y + b.down];
  if (b.down > t.h - corner) Object.assign(b, { on: null, small: true, life: 1.6, vy: b.speed, vx: 0 });
}

function pile(t, x, r) {
  t.snow ??= new Float32Array(Math.max(1, Math.ceil(t.w / CELL)));
  const most = t === floor ? 20 : Math.min(9, t.h / 3), i = Math.floor((x - t.x) / CELL);
  for (const [j, part] of [[i - 1, 0.5], [i, 1], [i + 1, 0.5]]) if (j >= 0 && j < t.snow.length) t.snow[j] = Math.min(most, t.snow[j] + r * 1.5 * part);
}
function drawPile(t, dt, tint) {
  if (!t.snow) return;
  let any = false;
  const { snow } = t, n = snow.length;
  for (let i = 0; i < n; i++) {
    const flat = ((snow[i - 1] ?? snow[i]) + (snow[i + 1] ?? snow[i])) / 2;
    snow[i] = Math.max(0, snow[i] + (flat - snow[i]) * Math.min(1, dt * 0.8) - dt * (0.04 + snow[i] * 0.02)); // settles, and melts
    if (snow[i] > 0.05) any = true;
  }
  if (!any) { t.snow = null; return; }
  if (t.off) return;
  const round = t === floor ? 0 : Math.min(18, t.h / 2);
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = tint.snow;
  ctx.beginPath();
  // Follows the rounded corners below, and the snow above.
  const under = (x) => { const d = Math.max(0, round - Math.min(x, t.w - x)); return t.y + round - Math.sqrt(Math.max(0, round * round - d * d)); };
  for (let i = 0; i <= n; i++) { const x = Math.min(t.w, i * CELL); ctx.lineTo(t.x + x, under(x) - ((snow[i - 1] ?? 0) + (snow[i] ?? 0)) / 2); }
  for (let i = n; i >= 0; i--) { const x = Math.min(t.w, i * CELL); ctx.lineTo(t.x + x, under(x) + 0.5); }
  ctx.fill();
}

/* ---------- colours: the app's own for light ---------- */

let colours = null;
function tints() {
  const tint = getComputedStyle(document.body).getPropertyValue('--tint') || '#b9cf8a';
  if (colours?.from === `${tint}${prefs.theme}${prefs.hue}`) return colours;
  const glow = new OffscreenCanvas(48, 48), g = glow.getContext('2d');
  const probe = document.createElement('i');
  probe.style.color = 'var(--tint)';
  document.body.append(probe);
  const { color } = getComputedStyle(probe);
  probe.remove();
  const fade = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  fade.addColorStop(0, '#fff');
  fade.addColorStop(0.16, color);
  fade.addColorStop(1, 'transparent');
  g.fillStyle = fade;
  g.fillRect(0, 0, 48, 48);
  return colours = { from: `${tint}${prefs.theme}${prefs.hue}`, glow, light: color, water: '#b7dcf5', snow: '#f3f8fc' };
}

function drawRing(r, dt, tint) {
  r.life -= dt * (r.kind === 'ripple' ? 2.6 : 1.9);
  if (r.life <= 0) return;
  const size = r.size * (1.25 - r.life * 0.75);
  if (r.kind === 'ripple') {
    ctx.globalAlpha = r.life * 0.5; ctx.strokeStyle = tint.water; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(r.x, r.y, size, size * 0.22, 0, Math.PI, 0); ctx.stroke();
    return;
  }
  ctx.globalAlpha = r.life * 0.6; // light spilling along the edge it touched
  if (r.kind === 'flash') ctx.drawImage(tint.glow, r.x - size, r.y - 3, size * 2, 6);
  else ctx.drawImage(tint.glow, r.x - size, r.y - size, size * 2, size * 2);
}

/* ---------- running ---------- */

let asked = 0, last = 0, looked = 0, moved = false, owed = 0;
const wanted = () => prefs.falling !== 'off' && document.hasFocus() && !document.hidden && !document.fullscreenElement;

function step(dt) {
  const kind = KINDS[prefs.falling];
  owed = Math.min(6, owed + dt * kind.most * (width / 960) / (prefs.falling === 'water' ? 1.1 : 9));
  for (; owed >= 1; owed--) if (bits.length < kind.most * 3) bits.push(kind.make());
  const list = [...things.values()].filter((t) => !t.off);
  for (const b of [...bits]) {
    const y = b.y;
    kind.move(b, dt);
    if (b.on) continue;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if ((b.x < 1 && b.vx < 0) || (b.x > width - 1 && b.vx > 0)) kind.side(b);
    if (b.vy <= 0) continue;
    const foot = (t) => t.y - (t.snow?.[Math.floor((b.x - t.x) / CELL)] ?? 0);
    const hit = list.find((t) => b.x >= t.x && b.x <= t.x + t.w && y <= t.y + 2 && b.y >= foot(t));
    if (hit) kind.land(b, foot(hit), hit);
    else if (b.y >= foot(floor)) kind.land(b, foot(floor), floor);
    else if (!b.small && list.some((t) => b.x > t.x && b.x < t.x + t.w && b.y > t.y + 2 && b.y < t.y + t.h)) b.life = 0; // it appeared under it
  }
  bits = bits.filter((b) => b.life > 0 && b.x > -40 && b.x < width + 40 && b.y < height + 20);
}
function frame(now) {
  asked = 0;
  if (!wanted()) { stop(); return; }
  asked = requestAnimationFrame(frame);
  if (now - last < FRAME - 2) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (now - looked > LOOK_AGAIN) { looked = now; look(); } else if (moved) for (const [el, t] of things) place(el, t);
  moved = false;
  step(dt);
  const tint = tints(), kind = KINDS[prefs.falling];
  ctx.setTransform(canvas.k, 0, 0, canvas.k, 0, 0);
  ctx.clearRect(0, 0, width, height);
  for (const b of bits) kind.draw(b, tint);
  for (const r of rings) drawRing(r, dt, tint);
  rings = rings.filter((r) => r.life > 0);
  for (const t of things.values()) drawPile(t, dt, tint);
  drawPile(floor, dt, tint);
}
function stop() {
  cancelAnimationFrame(asked);
  asked = 0;
  canvas.hidden = true;
}
function start() {
  if (asked || !wanted()) return;
  canvas.hidden = false;
  last = performance.now();
  looked = 0;
  asked = requestAnimationFrame(frame);
}
function reset() { bits = []; rings = []; floor.snow = null; for (const t of things.values()) t.snow = null; }

addEventListener('scroll', () => { moved = true; }, { capture: true, passive: true });
addEventListener('focus', start);
addEventListener('blur', stop);
document.addEventListener('fullscreenchange', start);
whenPrefsChange((key) => { if (key !== 'falling') return; reset(); stop(); start(); });
start();

// For the tests.
export const falling = () => ({ running: !!asked, bits: bits.length, bounced: bits.filter((b) => b.bounces).length, running_down: bits.filter((b) => b.on).length, splashes: bits.filter((b) => b.small).length, rings: rings.length, piles: [...things.values()].filter((t) => t.snow).map((t) => Math.max(...t.snow)), floor: floor.snow ? Math.max(...floor.snow) : 0, things: things.size, places: [...things.values()].map(({ x, y, w, h }) => ({ x: x + left, y: y + top, w, h })) });
