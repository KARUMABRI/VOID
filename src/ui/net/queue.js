/* What comes next, for music and for videos. The list lives on the PC of whoever
   is playing; the others ask, and may take back what they asked for. Only the
   id of a song or video travels, never an address. */
import { changed, state } from '../state.js';
import { prefs } from '../prefs.js';
import { members, handle, whenJoined } from './contact.js';

const MOST = 30, EACH = 8; // waiting, in all and from one person

export const cleanTitle = (t, otherwise) => String(t ?? '').replace(/[\u0000-\u001f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 120) || otherwise;

// The title behind a link, from the site's own public address for it. Null when there is no such thing.
export async function titleAt(address, otherwise) {
  try {
    const r = await fetch(address, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(6000) });
    return [400, 404].includes(r.status) ? null : cleanTitle((await r.json()).title, otherwise);
  } catch { return otherwise; }
}

// playing: is it my PC that plays; host: the contact whose PC does; asks: do they take requests.
export function makeQueue(name, { id: isId, untitled, playing, host, asks, onAdd }) {
  let mine = [];
  const list = () => (playing() ? mine : host()?.next?.[name] ?? []);
  const isMine = (x) => (playing() ? !x.key : x.by === state.room?.seat);
  const wire = () => ({ t: `${name}-next`, list: mine.map(({ id, what, title, key }) => ({ id, what, title, by: key ?? state.room?.seat })) });
  const share = () => { members.broadcast(wire()); changed(); };

  function add(what, title, c = null) {
    if (mine.length >= MOST || (c && mine.filter((x) => x.key === c.key).length >= EACH)) return 'full';
    const x = { id: crypto.randomUUID(), what, title, key: c?.key, by: c?.key ?? state.room?.seat };
    mine.push(x);
    share();
    onAdd(x, c);
    return 'ok';
  }
  handle(`${name}-ask`, (c, m) => { if (playing() && prefs.asks && c.voice && isId(m.what)) add(m.what, cleanTitle(m.title, untitled), c); }, ['room']);
  handle(`${name}-drop`, (c, m) => { const x = mine.find((y) => y.id === m.id); if (x?.key === c.key) queue.take(x); }, ['room']);
  handle(`${name}-next`, (c, m) => {
    (c.next ??= {})[name] = (Array.isArray(m.list) ? m.list.slice(0, MOST) : []).filter((x) => isId(x?.what) && typeof x.id === 'string')
      .map((x) => ({ id: x.id.slice(0, 40), what: x.what, title: cleanTitle(x.title, untitled), by: x.by }));
    changed();
  }, ['room']);
  whenJoined((c) => { if (c.scope === 'room' && playing() && mine.length) c.send(wire()); });

  const queue = {
    list, isMine,
    playing,
    get length() { return mine.length; },
    canAsk: () => playing() || (!!host() && asks(host())),
    // Resolves to 'ok', 'off' or 'full'.
    ask(what, title) {
      if (playing()) return add(what, title);
      if (!queue.canAsk()) return 'off';
      if (list().length >= MOST || list().filter(isMine).length >= EACH) return 'full';
      host().send({ t: `${name}-ask`, what, title });
      return 'ok';
    },
    drop(x) { if (playing()) queue.take(x); else host()?.send({ t: `${name}-drop`, id: x.id }); },
    take(x = mine[0]) { mine = mine.filter((y) => y.id !== x?.id); share(); return x; },
    clear() { mine = []; if (state.room) share(); },
  };
  return queue;
}
