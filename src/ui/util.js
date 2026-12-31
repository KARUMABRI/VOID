// Small helpers with no knowledge of the app.
export const $ = (id) => document.getElementById(id);

export function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

// Rebuilds a node's children only when one of `deps` changed, so clicks, focus
// and animations survive the frequent re-renders.
export function memo(node, deps, build) {
  const old = node.memoDeps;
  if (old && old.length === deps.length && old.every((d, i) => Object.is(d, deps[i]))) return;
  node.memoDeps = deps;
  node.replaceChildren(...[build()].flat());
}

// Without the characters nobody sees, which can make text read backwards: "fotogpj.exe" as "fotoexe.jpg".
export const visible = (text) => String(text ?? '').replace(/[\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
export const cleanFileName = (name) => visible(name).slice(-120).trim() || 'arquivo';

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // 31 characters, none easily confused
export function randomCode(groups) {
  const pick = () => {
    let b;
    do [b] = crypto.getRandomValues(new Uint8Array(1)); while (b >= 248);
    return ALPHABET[b % 31];
  };
  return Array.from({ length: groups }, () => Array.from({ length: 4 }, pick).join('')).join('-');
}
export const bytesToCode = (bytes) => Array.from(bytes, (b) => ALPHABET[b % 31]).join('').replace(/.{4}(?=.)/g, '$&-');

export async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
export const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function sizeText(n) {
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1000 && i < 4) { n /= 1000; i++; }
  return `${n.toLocaleString('pt-BR', { maximumFractionDigits: i > 1 ? 1 : 0 })} ${units[i]}`;
}

export function elapsed(since) {
  const min = Math.floor((Date.now() - since) / 60000);
  if (min < 1) return null;
  if (min < 60) return `${min} min`;
  if (min < 1440) return `${Math.floor(min / 60)} h ${min % 60} min`;
  const days = Math.floor(min / 1440);
  return days === 1 ? '1 dia' : `${days} dias`;
}

export function inkOn(color) { // readable text over a chosen colour
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 140 ? '#15181a' : '#ffffff';
}
