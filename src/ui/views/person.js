// How a person is drawn everywhere: photo, one-line summary, full card.
import { el, elapsed, inkOn } from '../util.js';
import { profile, shownGame } from '../net/profile.js';

export function avatar(p) {
  if (p.avatar) return el('img', { className: 'avatar', src: p.avatar, alt: '', draggable: false });
  const node = el('span', { className: 'avatar', textContent: ([...(p.name || '').trim()][0] || '?').toUpperCase() });
  node.style.background = p.color;
  node.style.color = inkOn(p.color);
  return node;
}

export const displayName = (p) => (p === profile ? `${p.name || 'Seu perfil'} (você)` : p.name || p.code);

export function summary(p, detail) {
  const game = shownGame(p);
  const line = detail ?? (game ? `Jogando ${game.name}` : '');
  return [avatar(p), el('span', { className: 'who' }, el('b', { textContent: displayName(p) }), ...(line ? [el('small', { textContent: line, title: line })] : []))];
}

// What summary() and card() show, for memo().
export const looks = (p) => [p.name, p.color, p.avatar, shownGame(p)?.name];
export const allLooks = (p) => [...looks(p), p.bio, p.banner, shownGame(p) && elapsed(shownGame(p).since)];

export function banner(p) {
  if (p.banner) return el('img', { className: 'banner', src: p.banner, alt: '' });
  const node = el('div', { className: 'banner' });
  node.style.background = p.color;
  return node;
}

export function card(p, away = false) {
  const game = shownGame(p);
  const time = game && elapsed(game.since);
  const doing = game
    ? ['Jogando', el('strong', { textContent: game.name }), el('small', { textContent: time ? `Há ${time}` : 'Começou agora' })]
    : [away ? 'Offline' : 'Não está jogando nada agora'];
  return el('article', { className: 'card' }, banner(p), avatar(p), el('h3', { textContent: p.name || 'Seu nome' }),
    ...(p.bio ? [el('p', { className: 'bio', textContent: p.bio })] : []),
    el('div', { className: 'game' }, ...doing));
}
