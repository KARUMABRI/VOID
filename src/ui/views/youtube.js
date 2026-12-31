// YouTube in the voice chat: its button, its screen in the room, its menu.
import { $, el, icon, memo } from '../util.js';
import { state, onRender } from '../state.js';
import { dj, stopMusic } from '../net/music.js';
import { video, videoHost, videos, askVideo, playVideo, toggleVideo, startVideos, stopVideos, mountPlayer, videoVolume, setVideoVolume, onVideoNews } from '../net/youtube.js';
import { queueBox } from './queue.js';
import { toast, VOID } from './toasts.js';

export const videoFace = () => el('span', { className: 'avatar soft brand' }, icon('youtube'));
export function videoGuest() {
  const now = video();
  if (!now) return null;
  const who = videoHost(), text = !now.id ? 'Adicione um vídeo' : now.playing ? now.title : `Pausado: ${now.title}`;
  return { key: 'video', name: 'YouTube', face: videoFace, menu: $('yt-menu'), text, title: state.video ? 'Você ligou o YouTube' : `Quem ligou foi ${who.name}`, playing: now.playing, deps: [text, who?.key] };
}

// The screen stays in the same place in the page for as long as it is on.
const box = el('div', { className: 'player' });
const empty = el('div', { className: 'invite' }, videoFace(), el('div', { textContent: 'Cole o link de um vídeo ou de uma música do YouTube' }), el('button', { className: 'primary', textContent: 'Adicionar', popoverTargetElement: $('yt-menu') }));
export const enlarge = el('button', { id: 'tv-big' }); // room.js answers it
const screen = el('div', { className: 'tile youtube' }, box, empty, enlarge);
screen.style.viewTransitionName = 'youtube';
export function placeVideo(stage) {
  const now = video();
  if (!now) { if (screen.isConnected) screen.remove(); mountPlayer(box); return false; }
  if (screen.parentElement !== stage) stage.append(screen);
  return true;
}

const drawQueue = queueBox($('yt-queue'), videos, {
  ask: askVideo, play: playVideo, placeholder: 'Cole o link do YouTube', how: 'Vale link de vídeo e do YouTube Music.',
  answers: { link: 'Esse não é o link de um vídeo do YouTube.', gone: 'O YouTube não achou esse vídeo.' },
});
onRender(() => {
  const now = video(), who = videoHost(), other = who ?? dj();
  $('youtube').hidden = !state.voice;
  $('youtube').disabled = !state.video && !!other;
  $('youtube').ariaPressed = !!state.video;
  $('youtube').title = $('youtube').ariaLabel = state.video ? 'Tirar o YouTube da call' : other ? `${other.name} já está tocando` : 'YouTube na call';
  empty.hidden = !!now?.id;
  if (now && screen.isConnected) mountPlayer(box);
  if (!now) { if ($('yt-menu').matches(':popover-open')) $('yt-menu').hidePopover(); return; }
  $('yt-title').textContent = now.title || 'YouTube';
  $('yt-who').textContent = state.video ? 'Todos na voz veem e ouvem junto. Cada PC carrega o vídeo direto do YouTube.' : `Quem comanda é ${who.name}. O vídeo vem direto do YouTube.`;
  $('yt-controls').hidden = !state.video || !now.id;
  memo($('yt-toggle'), [now.playing], () => icon(now.playing ? 'pause' : 'play'));
  $('yt-toggle').title = $('yt-toggle').ariaLabel = now.playing ? 'Pausar' : 'Tocar';
  $('yt-volume').value = videoVolume();
  $('yt-percent').textContent = `${videoVolume()}%`;
  drawQueue();
});
$('youtube').onclick = () => {
  if (state.video) { stopVideos(); return; }
  if (state.music) stopMusic();
  startVideos();
};
$('yt-toggle').onclick = toggleVideo;
$('yt-after').onclick = () => playVideo();
$('yt-volume').oninput = () => { setVideoVolume(Number($('yt-volume').value)); $('yt-percent').textContent = `${videoVolume()}%`; };
onVideoNews((what, x, person) => {
  if (what === 'asked') toast(person, `Adicionou ${x.title}`, { key: 'song' });
  else toast(VOID, `${x.title || 'Esse vídeo'} não pode tocar fora do YouTube, então pulei.`, { seconds: 10 });
});
