// What makes a chat a conversation: answering a message, reacting to it and calling someone with @.
import { $, el, icon } from '../util.js';
import { state, onRender } from '../state.js';
import { EMOJI } from '../net/emoji.js';
import { identity } from '../net/identity.js';
import { chatOf, feel, isIn, peopleOf, personIn } from '../net/groups.js';
import { profile } from '../net/profile.js';
import { avatar } from './person.js';

const me = identity.code;
const EVERYONE = 'todos';
const nameOf = (g, code) => personIn(g, code).name || 'Alguém';

/* ---------- @ ---------- */

const lower = (s) => s.toLocaleLowerCase('pt-BR');
const wordy = /[\p{L}\p{N}_]/u;
// Splits a text into plain strings and { name, me } for each person called in it.
export function mentionsIn(g, text) {
  if (!text.includes('@')) return [text];
  const names = [...(g.dm ? [] : [{ name: EVERYONE, me: true }]), ...peopleOf(g).map((p) => ({ name: nameOf(g, p.code), me: p.code === me }))].sort((a, b) => b.name.length - a.name.length);
  const parts = [], low = lower(text);
  let from = 0;
  for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
    if (i < from || (i && wordy.test(text[i - 1]))) continue; // an e-mail address
    const who = names.find((n) => low.startsWith(lower(n.name), i + 1) && !wordy.test(text[i + 1 + n.name.length] ?? ''));
    if (!who) continue;
    parts.push(text.slice(from, i), who);
    from = i + 1 + who.name.length;
  }
  return [...parts, text.slice(from)].filter((p) => p !== '');
}
const isAnswerToMe = (g, m) => !!m.re && g.messages.find((x) => x.id === m.re.id)?.by === me;
export const callsMe = (g, m) => !g.dm && m.by !== me && (isAnswerToMe(g, m) || mentionsIn(g, m.text).some((p) => p.me));

const box = $('g-text'), list = $('g-names');
let choices = [], at = 0;
function typed() { // the "@bea" right before the cursor
  const before = box.value.slice(0, box.selectionStart), found = /(?:^|[^\p{L}\p{N}_])@([^@\n]{0,24})$/u.exec(before);
  return found ? { start: before.length - found[1].length, text: lower(found[1]) } : null;
}
function suggest() {
  const g = chatOf(state.group), now = g && !g.dm && document.activeElement === box ? typed() : null;
  choices = now ? [...peopleOf(g).filter((p) => p.code !== me).map((p) => ({ name: nameOf(g, p.code), p: personIn(g, p.code) })), { name: EVERYONE }].filter((c) => lower(c.name).startsWith(now.text)).slice(0, 6) : [];
  at = 0;
  drawNames();
}
function drawNames() {
  list.hidden = !choices.length;
  list.replaceChildren(...choices.map((c, i) => el('li', { role: 'option', ariaSelected: String(i === at), onmousedown: (e) => { e.preventDefault(); choose(i); } },
    c.p ? avatar(c.p) : el('span', { className: 'avatar soft' }, icon('friends')), el('b', { textContent: c.name }))));
}
function choose(i) {
  const now = typed(), after = box.value.slice(box.selectionStart), name = `${choices[i].name} `;
  box.value = box.value.slice(0, now.start) + name + after;
  box.selectionStart = box.selectionEnd = now.start + name.length;
  choices = [];
  drawNames();
}
for (const event of ['input', 'click', 'focus']) box.addEventListener(event, suggest);
box.addEventListener('blur', () => { choices = []; drawNames(); });
// Before the box itself gets the key. True: it was for the list, or for the answer being written.
export function takeKey(e) {
  if (choices.length) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + choices.length) % choices.length; drawNames(); return true; }
    if (e.key === 'Enter' || e.key === 'Tab') { choose(at); return true; }
    if (e.key === 'Escape') { choices = []; drawNames(); return true; }
  } else if (e.key === 'Escape' && answering) { stopAnswering(); return true; }
  return false;
}

/* ---------- answering ---------- */

let answering = null; // { g, id }
const words = (m) => m.text || m.file?.name || '';
export function answer(g, m) {
  answering = { g: g.id, id: m.id };
  $('g-answer').replaceChildren(icon('reply'), el('span', {}, el('b', { textContent: m.by === me ? 'Você' : nameOf(g, m.by) }), el('small', { textContent: words(m) })),
    el('button', { type: 'button', className: 'icon-button', title: 'Não responder mais', ariaLabel: 'Não responder mais', onclick: stopAnswering }, icon('x')));
  $('g-answer').hidden = false;
  box.focus();
}
function stopAnswering() { answering = null; $('g-answer').hidden = true; }
// The message being answered, once: the next one starts afresh.
export function takeAnswer() { const id = answering?.id ?? null; stopAnswering(); return id; }
onRender(() => { if (answering && (answering.g !== state.group || !chatOf(answering.g)?.messages.some((m) => m.id === answering.id))) stopAnswering(); });

// The message above the answer; a click goes to it.
export function quote(g, m, goTo) {
  const to = g.messages.find((x) => x.id === m.re.id);
  return to ? el('button', { type: 'button', className: 'quote', onclick: () => goTo(to.id) }, el('b', { textContent: to.by === me ? 'Você' : nameOf(g, to.by) }), el('span', { textContent: words(to) }))
    : el('span', { className: 'quote gone', textContent: 'Mensagem que não está mais aqui' });
}

/* ---------- reacting ---------- */

const picker = $('emoji-menu');
let picking = null, staying = false; // fn(emoji); open after one is chosen?
picker.append(...EMOJI.map((e) => el('button', { type: 'button', textContent: e, ariaLabel: `Reagir com ${e}`, onclick: () => { picking?.(e); if (!staying) picker.hidePopover(); } })));
export function pickEmoji(source, fn, stay = false) { picking = fn; staying = stay; picker.showPopover({ source }); }

export function tools(g, m) {
  const tool = (name, title, onclick) => el('button', { type: 'button', className: 'icon-button', title, ariaLabel: title, onclick }, icon(name));
  const smile = tool('smile', 'Reagir', () => pickEmoji(smile, (e) => feel(g, m.id, e)));
  return el('span', { className: 'tools' }, smile, tool('reply', 'Responder', () => answer(g, m)));
}
// [{ emoji, who: codes }], the first used first.
export function feelings(g, id) {
  const all = new Map();
  for (const f of Object.values(g.felt).filter((x) => x.m === id && isIn(g, x.by)).sort((a, b) => a.at - b.at)) for (const e of f.e) all.set(e, [...(all.get(e) ?? []), f.by]);
  return [...all].map(([emoji, who]) => ({ emoji, who }));
}
export const feelingsLook = (list) => list.map((f) => `${f.emoji}${f.who.join()}`).join(' ');
export function reactions(g, m, list) {
  return el('span', { className: 'felt' }, ...list.map(({ emoji, who }) => {
    const names = who.map((c) => (c === me ? profile.name || 'Você' : nameOf(g, c))).join(', ');
    return el('button', { type: 'button', ariaPressed: String(who.includes(me)), title: names, ariaLabel: `${emoji}, ${names}`, onclick: () => feel(g, m.id, emoji) }, el('span', { textContent: emoji }), String(who.length));
  }));
}
