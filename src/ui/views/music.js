// Spotify as one more in the voice chat: its chip, its controls, its volume.
import { $, el, icon, memo } from '../util.js';
import { state, onRender } from '../state.js';
import { members } from '../net/contact.js';
import { dj, startMusic, stopMusic, musicVolume, setMusicVolume, NOTHING } from '../net/music.js';
import { songs, askSong, playSong, nextSong, previousSong, onSongNews } from '../net/songs.js';
import { videoHost, stopVideos } from '../net/youtube.js';
import { alsoMix, volumeSlider } from './mixer.js';
import { queueBox } from './queue.js';
import { toast, getAttention, VOID } from './toasts.js';

export const musicFace = () => el('span', { className: 'avatar soft brand' }, icon('spotify'));
const WORDS = { closed: 'Abra o Spotify e escolha uma música', waiting: 'Escolha uma música no Spotify', paused: 'Pausado' };
const line = ({ open, playing, title, artist }) => (!open ? WORDS.closed : !title ? WORDS.waiting : `${playing ? '' : `${WORDS.paused}: `}${artist ? `${title}, ${artist}` : title}`);

// For the list of people in the room.
export function musicGuest() {
  const who = dj(), now = state.music?.now ?? who?.music;
  if (!now) return null;
  const text = !state.music && !now.open ? 'Esperando a música' : line(now);
  return { key: 'music', name: 'Spotify', face: musicFace, menu: $('music-menu'), text, title: state.music ? 'Você está tocando' : `Quem toca é ${who.name}`, playing: now.playing, deps: [text, who?.key, !!state.music] };
}
export const guestChip = (x) => [x.face(), el('span', { className: 'who' }, el('b', { textContent: x.name }), el('small', { textContent: x.text, title: x.text }))];

const drawQueue = queueBox($('m-queue'), songs, {
  ask: askSong, play: playSong, placeholder: 'Cole o link de uma música', how: 'No Spotify: Compartilhar, Copiar link da música.',
  answers: { link: 'Esse não é o link de uma música do Spotify.', gone: 'O Spotify não achou essa música.' },
});
onSongNews((what, song, person) => {
  if (what === 'asked') { toast(person, `Adicionou ${song.title}`, { key: 'song' }); return; }
  toast(VOID, `O Spotify não começou ${song.title} sozinho. Aperte tocar nele.`, { key: 'stuck', seconds: 20 });
  getAttention(VOID, `Aperte tocar no Spotify: ${song.title}`);
});

let slider = null;
onRender(() => {
  const who = dj(), other = who ?? videoHost();
  $('music').hidden = !state.voice;
  $('music').disabled = !state.music && !!other;
  $('music').ariaPressed = !!state.music;
  $('music').title = $('music').ariaLabel = state.music ? 'Tirar o Spotify da call' : other ? `${other.name} já está tocando` : 'Spotify na call';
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
  drawQueue();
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
  if (state.video) stopVideos();
  await startMusic();
};
$('m-before').onclick = previousSong;
$('m-toggle').onclick = () => window.desktop.orderMusic('toggle');
$('m-after').onclick = nextSong;
$('m-open').onclick = async () => { if (!await window.desktop.openMusic()) $('m-artist').textContent = 'Não achei o Spotify neste PC'; };

alsoMix(() => [...members.values()].filter((c) => c.music).map((c) => ({
  key: `music/${c.key}/${c.session}`, name: 'Spotify', deps: ['music'], face: () => [musicFace()], get: () => musicVolume(c), set: (v) => setMusicVolume(c, v),
})));
