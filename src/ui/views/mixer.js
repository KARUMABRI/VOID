// How loud each person sounds to me: one slider each, under my name.
import { $, el, memo, icon } from '../util.js';
import { state, changed, onRender } from '../state.js';
import { syncList } from '../motion.js';
import { members } from '../net/contact.js';
import { LOUDEST } from '../net/speaker.js';
import { volumeOf, setVolume } from '../net/voice.js';
import { avatar, looks } from './person.js';

export const percent = (v) => `${Math.round(v * 100)}%`;

// A volume slider from 0 to 200%, with the number beside it. Clicking the
// number goes back to 100%.
export function volumeSlider(label, get, set) {
  const range = el('input', { type: 'range', className: 'volume', min: 0, max: LOUDEST, step: 0.05, ariaLabel: label });
  const number = el('button', { className: 'percent', title: 'Voltar para 100%' });
  const show = () => {
    const v = get();
    if (Number(range.value) !== v) range.value = v;
    range.style.setProperty('--at', v / LOUDEST);
    number.textContent = percent(v);
  };
  const change = (v) => { set(v); show(); changed(); };
  range.oninput = () => change(Math.abs(range.value - 1) < 0.04 ? 1 : Number(range.value)); // it settles on 100%
  number.onclick = () => change(1);
  show();
  return { range, number, show };
}

const before = new Map(); // who I silenced -> the volume they had
function makeRow({ who, name, get, set }) {
  const mute = el('button', { className: 'icon-button' });
  mute.onclick = () => {
    const v = get();
    if (v) before.set(name, v);
    set(v ? 0 : before.get(name) || 1);
    changed();
  };
  const slider = volumeSlider(`Volume de ${name}`, get, set);
  return Object.assign(el('li', {}, el('span', { className: 'face' }), el('b'), slider.number, mute, slider.range), { slider, mute, who });
}
function updateRow(row, x) {
  memo(row.children[0], x.deps, x.face);
  row.children[1].textContent = x.name;
  row.slider.show();
  const off = !x.get();
  row.mute.title = row.mute.ariaLabel = off ? `Voltar a ouvir ${x.name}` : `Não ouvir ${x.name}`;
  row.mute.setAttribute('aria-pressed', off);
  memo(row.mute, [off], () => [icon(off ? 'volume-off' : 'volume')]);
}

const extra = []; // the music adds its own
export const alsoMix = (fn) => extra.push(fn);

onRender(() => {
  const people = !state.voice ? [] : [...members.values()].filter((c) => c.voice).map((c) => ({
    key: `${c.key}/${c.session}`, name: c.name, deps: looks(c), face: () => [avatar(c)], get: () => volumeOf(c), set: (v) => setVolume(c, v),
  }));
  const rows = [...people, ...(state.voice ? extra.flatMap((fn) => fn()) : [])];
  syncList($('mix-list'), rows, (x) => x.key, makeRow, updateRow);
  $('mix-empty').hidden = rows.length > 0;
  $('mix-empty').textContent = state.voice ? 'Quando alguém entrar na voz, o volume da pessoa aparece aqui.' : 'Entre na voz de uma sala para ajustar o volume de cada pessoa.';
});
