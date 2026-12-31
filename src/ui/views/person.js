// How a person is drawn everywhere: photo, one-line summary, full card.
import { el, elapsed, inkOn } from '../util.js';
import { profile, shownGame } from '../net/profile.js';
import { clipOf, moving } from './moving.js';

const paint = (p) => (p.style?.color2 ? `linear-gradient(135deg, ${p.color}, ${p.style.color2})` : p.color);
const middle = (a, b = a) => `#${[1, 3, 5].map((i) => Math.round((parseInt(a.slice(i, i + 2), 16) + parseInt(b.slice(i, i + 2), 16)) / 2).toString(16).padStart(2, '0')).join('')}`;

export function avatar(p) {
  const className = `avatar ${p.style?.shape ?? 'circle'}`;
  const clip = clipOf(p, 'avatar');
  if (clip) return moving(className, clip, p.avatar);
  if (p.avatar) return el('img', { className, src: p.avatar, alt: '', draggable: false });
  const node = el('span', { className, textContent: ([...(p.name || '').trim()][0] || '?').toUpperCase() });
  node.style.background = paint(p);
  node.style.color = inkOn(middle(p.color, p.style?.color2 ?? undefined));
  return node;
}

// The photo with its frame, where there is room for one.
export function portrait(p) {
  const node = el('div', { className: `portrait ${p.style?.shape ?? 'circle'} ${p.style?.frame ?? 'none'}` }, avatar(p));
  colours(node, p);
  return node;
}
function colours(node, p) {
  node.style.setProperty('--c1', p.color);
  node.style.setProperty('--c2', p.style?.color2 ?? p.color);
}

export const displayName = (p) => (p === profile ? `${p.name || 'Seu perfil'} (você)` : p.name || p.code);

export function summary(p, detail, name = displayName(p)) {
  const game = shownGame(p);
  const line = detail ?? (game ? `Jogando ${game.name}` : '');
  return [avatar(p), el('span', { className: 'who' }, el('b', { textContent: name }), ...(line ? [el('small', { textContent: line, title: line })] : []))];
}

// What summary() and card() show, for memo().
export const looks = (p) => [p.name, p.color, p.avatar, p.style, clipOf(p, 'avatar'), shownGame(p)?.name];
export const allLooks = (p) => [...looks(p), p.bio, p.banner, clipOf(p, 'banner'), shownGame(p) && elapsed(shownGame(p).since), hoursText(p)];

const inHours = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`; };
const hoursText = (p) => (p.hours ?? []).map((g) => `${g.name} ${inHours(g.ms)}`).join(', ');
function week(p) { // the games of the last seven days
  const most = p.hours[0].ms;
  return el('section', { className: 'week' }, el('h4', { textContent: 'Últimos 7 dias' }), el('ul', {}, ...p.hours.map((g) => {
    const bar = el('i');
    bar.style.width = `${Math.max(3, (g.ms / most) * 100)}%`;
    return el('li', {}, el('b', { textContent: g.name, title: g.name }), el('span', { textContent: inHours(g.ms) }), bar);
  })));
}

export function banner(p, { still = false } = {}) {
  const clip = still ? null : clipOf(p, 'banner');
  if (clip) return moving('banner', clip, p.banner);
  if (p.banner) return el('img', { className: 'banner', src: p.banner, alt: '' });
  const node = el('div', { className: 'banner' });
  node.style.background = paint(p);
  return node;
}

export function card(p, idle = 'Não está jogando nada agora') {
  const game = shownGame(p);
  const time = game && elapsed(game.since);
  const doing = game
    ? ['Jogando', el('strong', { textContent: game.name }), el('small', { textContent: time ? `Há ${time}` : 'Começou agora' })]
    : [idle];
  const node = el('article', { className: p.style?.tint ? 'card tinted' : 'card' }, banner(p), portrait(p), el('h3', { textContent: p.name || 'Seu nome' }),
    ...(p.bio ? [el('p', { className: 'bio', textContent: p.bio })] : []),
    el('div', { className: 'game' }, ...doing), ...(p.hours?.length ? [week(p)] : []));
  colours(node, p);
  return node;
}
