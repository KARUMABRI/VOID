// Spotify as one more in the voice chat: its chip, its controls, its volume.
import { $, el, icon, memo } from '../util.js';
import { state, onRender } from '../state.js';
import { members } from '../net/contact.js';
import { dj, startMusic, stopMusic, musicVolume, setMusicVolume, NOTHING } from '../net/music.js';
import { alsoMix, volumeSlider } from './mixer.js';

export const musicFace = () => el('span', { className: 'avatar soft music-face' }, icon('music'));
const WORDS = { closed: 'Abra o Spotify e escolha uma música', waiting: 'Escolha uma música no Spotify', paused: 'Pausado' };
const line = ({ open, playing, title, artist }) => (!open ? WORDS.closed : !title ? WORDS.waiting : `${playing ? '' : `${WORDS.paused}: `}${artist ? `${title}, ${artist}` : title}`);

// For the list of people in the room.
export function musicGuest() {
  const who = dj(), now = state.music?.now ?? who?.music;
  if (!now) return null;
  const text = !state.music && !now.open ? 'Esperando a música' : line(now);
  return { text, title: state.music ? 'Você está tocando' : `Quem toca é ${who.name}`, playing: now.playing, deps: [text, who?.key, !!state.music] };
}
export const guestChip = (x) => [musicFace(), el('span', { className: 'who' }, el('b', { textContent: 'Spotify' }), el('small', { textContent: x.text, title: x.text }))];

let slider = null;
onRender(() => {
  const who = dj();
  $('music').hidden = !state.voice;
  $('music').disabled = !state.music && !!who;
  $('music').textContent = state.music ? 'Tirar o Spotify' : 'Spotify na call';
  $('music').title = who ? `${who.name} já está tocando` : 'Tocar o seu Spotify para quem está na voz';
  const now = state.music?.now ?? who?.music ?? NOTHING;
  if (!state.music && !who) { if ($('music-menu').matches(':popover-open')) $('music-menu').hidePopover(); return; }
  $('m-title').textContent = now.title || 'Spotify';
  $('m-artist').textContent = now.title ? now.artist : line(now);
  $('m-who').textContent = state.music ? 'Todos na voz ouvem o som do seu Spotify, e só dele.' : `Vem do PC de ${who.name}.`;
  $('m-controls').hidden = !state.music;
  $('m-open').hidden = !state.music || now.open;
  $('m-before').disabled = $('m-toggle').disabled = $('m-after').disabled = !now.title;
  memo($('m-toggle'), [now.playing], () => icon(now.playing ? 'pause' : 'play'));
  $('m-toggle').title = $('m-toggle').ariaLabel = now.playing ? 'Pausar' : 'Tocar';
  $('m-volume').hidden = !!state.music;
  memo($('m-volume'), [who], () => {
    if (!who) return [];
    slider = volumeSlider('Volume da música', () => musicVolume(who), (v) => setMusicVolume(who, v));
    return [slider.range, slider.number];
  });
  slider?.show();
});

$('music').onclick = async () => {
  if (state.music) { stopMusic(); return; }
  await startMusic();
};
for (const [id, order] of [['m-before', 'previous'], ['m-toggle', 'toggle'], ['m-after', 'next']]) $(id).onclick = () => window.desktop.orderMusic(order);
$('m-open').onclick = async () => { if (!await window.desktop.openMusic()) $('m-artist').textContent = 'Não achei o Spotify neste PC'; };

alsoMix(() => [...members.values()].filter((c) => c.music).map((c) => ({
  key: `music/${c.key}/${c.session}`, name: 'Spotify', deps: ['music'], face: () => [musicFace()], get: () => musicVolume(c), set: (v) => setMusicVolume(c, v),
})));
