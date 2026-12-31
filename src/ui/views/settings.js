// The settings page: how the app looks and moves on this PC.
import { $, el, memo } from '../util.js';
import { onRender } from '../state.js';
import { prefs, setPref, resetLook, whenPrefsChange, THEMES } from '../prefs.js';
import { profile } from '../net/profile.js';

/* ---------- applying ---------- */

function apply() {
  const { hue, strength } = THEMES[prefs.theme] ?? prefs;
  const root = document.documentElement.style;
  root.setProperty('--h', hue);
  root.setProperty('--s', strength);
  root.setProperty('--b', prefs.blur);
  document.body.dataset.background = prefs.background;
  document.body.classList.toggle('glass', prefs.theme === 'glass');
  document.body.classList.toggle('clear', !prefs.blur);
  document.body.classList.toggle('calm', !prefs.motion);
  window.desktop.zoom(prefs.size / 100);
}

// My banner behind everything. A tiny blurred drawing, stretched: costs nothing to keep there.
async function paintBackdrop() {
  const canvas = $('backdrop'), { width: w, height: h } = canvas;
  const ctx = canvas.getContext('2d');
  const fill = ctx.createLinearGradient(0, 0, w, h);
  fill.addColorStop(0, profile.color);
  fill.addColorStop(1, profile.style.color2 ?? profile.color);
  let image = null;
  if (profile.banner) {
    image = Object.assign(new Image(), { src: profile.banner });
    await image.decode();
  }
  ctx.filter = 'none';
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, w, h);
  if (!image) return;
  ctx.filter = 'blur(4px)';
  const k = Math.max(w / image.width, h / image.height) * 1.25; // the blur needs something beyond the edges
  ctx.drawImage(image, (w - image.width * k) / 2, (h - image.height * k) / 2, image.width * k, image.height * k);
}

/* ---------- choosing ---------- */

const refresh = []; // puts each control back in step with prefs

function choices(id, key, options, look = () => {}) {
  $(id).append(...options.map(([value, label]) => {
    const input = el('input', { type: 'radio', name: id, onchange: () => setPref(key, value) });
    refresh.push(() => { input.checked = prefs[key] === value; });
    const node = el('label', { title: label }, input, el('span', { textContent: label }));
    look(node, value);
    return node;
  }));
}
choices('s-theme', 'theme', [...Object.entries(THEMES).map(([id, { name }]) => [id, name]), ['own', 'Sua cor']], (node, id) => {
  const theme = THEMES[id];
  if (!theme) { node.classList.add('own'); return; }
  node.dataset.theme = id;
  node.style.setProperty('--h', theme.hue);
  node.style.setProperty('--s', theme.strength);
});
choices('s-background', 'background', [['glow', 'Brilho'], ['plain', 'Liso'], ['banner', 'Meu banner']]);
choices('s-falling', 'falling', [['off', 'Desligada'], ['light', 'Luz'], ['water', 'Água'], ['snow', 'Neve']]);
choices('s-size', 'size', [[90, 'Menor'], [100, 'Normal'], [110, 'Maior'], [125, 'Bem maior']]);
choices('s-approve', 'approve', [['all', 'Todos'], ['strangers', 'Quem não é amigo'], ['none', 'Ninguém']]);
choices('s-autoplay', 'autoplay', [['always', 'Sempre'], ['hover', 'Com o mouse em cima'], ['never', 'Nunca']]);

for (const [id, key] of [['s-ambient', 'ambient'], ['s-motion', 'motion'], ['s-away', 'pauseAway']]) {
  $(id).onchange = () => setPref(key, $(id).checked);
  refresh.push(() => { $(id).checked = prefs[key]; });
}
for (const [id, key] of [['s-hue', 'hue'], ['s-strength', 'strength'], ['s-blur', 'blur']]) {
  $(id).oninput = () => setPref(key, Number($(id).value));
  refresh.push(() => { $(id).value = prefs[key]; });
}
$('s-reset').onclick = resetLook;

function update() {
  apply();
  refresh.forEach((fn) => fn());
  $('s-blur-now').textContent = prefs.blur ? `${Math.round(prefs.blur * 100)}%` : 'Desligado';
  $('s-own').hidden = prefs.theme !== 'own';
  $('s-away-row').hidden = prefs.autoplay === 'never';
  $('s-autoplay-hint').textContent = {
    always: 'Fotos e banners animados ficam tocando, sem som.',
    hover: 'Tocam só quando você passa o mouse em cima.',
    never: 'Aparece só a imagem parada, e os vídeos dos amigos nem são baixados.',
  }[prefs.autoplay];
}
whenPrefsChange(update);
update();

onRender(() => {
  if (prefs.background !== 'banner') return;
  const deps = [profile.banner, profile.color, profile.style.color2];
  memo($('backdrop'), deps, () => { paintBackdrop().catch((e) => console.warn('backdrop', e)); return []; });
});
