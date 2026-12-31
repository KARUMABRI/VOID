// The rooms of a group: getting in, following the group, and telling the others where I am.
import { state, onRender } from '../../state.js';
import { join, leave } from '../room.js';
import { roomCode } from '../group-data.js';
import { groups, isIn, roomOf, spread, me } from './book.js';

// For home.js: the code never shows, and stays in the group.
export const roomTicket = async (g, room, more) => [await roomCode(g, room), { group: { id: g.id, room }, allowed: (code) => isIn(g, code), ...more }];

// The group changed while I was in one of its rooms: follow it.
export async function settle(g) {
  const at = state.room?.group;
  if (at?.id !== g.id) return;
  if (!g.info.rooms.some((r) => r.id === at.room)) { leave(); return; }
  const { voice } = state;
  const [code, options] = await roomTicket(g, at.room, { voice: voice ? { muted: voice.muted, deaf: voice.deaf } : false });
  if (state.room?.group === at && state.room.code !== code) join(code, options).catch((e) => console.warn('group room', e));
}

let told = null;
onRender(() => {
  const now = state.room?.group ?? null;
  if (now?.id === told?.id && now?.room === told?.room) return;
  const ids = new Set([told?.id, now?.id]);
  told = now;
  for (const id of ids) if (groups.has(id)) spread(groups.get(id), { t: 'g-in', room: roomOf(groups.get(id), me) });
});
