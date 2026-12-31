/* Searching GIFs on KLIPY, for photos and banners. The words go straight from
   this PC to them, with nothing that says who is asking. Their rules: show the
   results in the order they come, and never keep a copy (see isWeb in clips.js). */
import { isWeb } from './clips.js';

const API = 'https://api.klipy.com/api/v1';
const PAGE = 24;
const PICTURE = /^https:\/\/static\d?\.klipy\.com\/[^\s"'<>\\]{1,300}$/;

let key = ''; // comes with the installer; without it, only files from this PC
window.desktop.gifsKey().then((k) => { key = k; });
export const canSearch = () => !!key;

const first = (file, sizes, formats, fits) => sizes.flatMap((size) => formats.map((format) => file?.[size]?.[format]?.url)).find(fits) ?? null;
const readItem = (kind) => ({ title, file }) => ({
  title: String(title ?? '').slice(0, 100),
  url: first(file, kind === 'banner' ? ['hd', 'md', 'sm'] : ['md', 'hd', 'sm'], ['webm', 'mp4'], isWeb),
  preview: first(file, ['sm', 'md', 'xs', 'hd'], ['webp', 'gif'], (url) => PICTURE.test(url)),
  still: first(file, ['sm', 'md', 'xs', 'hd'], ['jpg'], (url) => PICTURE.test(url)),
});

// No words: what is popular now. Resolves to { list, more }.
export async function findGifs(kind, words, page, signal) {
  const where = new URL(`${API}/${key}/gifs/${words ? 'search' : 'trending'}`);
  const ask = { page, per_page: PAGE, locale: 'pt_BR', content_filter: 'medium', format_filter: 'webp,jpg,webm,mp4', ...(words && { q: words }), ...(kind === 'banner' && { aspect_ratio_min: 1.3 }) };
  for (const [name, value] of Object.entries(ask)) where.searchParams.set(name, value);
  const answer = await fetch(where, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!answer.ok) throw Object.assign(new Error(`KLIPY answered ${answer.status}`), { busy: answer.status === 429 });
  const { data } = await answer.json();
  return { list: data.data.map(readItem(kind)).filter((g) => g.url && g.preview), more: data.has_next === true };
}
