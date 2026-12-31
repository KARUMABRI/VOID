/* A room I opened can be visible to my friends: they are told its code over our
   direct line, so they can come in without asking. Guests never pass it on. */
import { state, changed, onRender } from '../state.js';
import { prefs } from '../prefs.js';
import { handle, members, online, whenJoined } from './contact.js';
import { SEATS } from './room.js';

const CODE = /^[a-z0-9-]{8,40}$/;

export const wantsOpen = () => localStorage.openRooms !== '0';
export function setOpen(open) {
  localStorage.openRooms = open ? '1' : '0';
  if (state.room?.mine) state.room.open = open;
  changed();
}

const part = () => (state.room?.mine && state.room.open && prefs.status !== 'hidden'
  ? { t: 'room', code: state.room.code, people: members.size + 1 }
  : { t: 'room', code: null });

let told = JSON.stringify(part());
onRender(() => {
  const now = part(), text = JSON.stringify(now);
  if (text === told) return;
  told = text;
  online.broadcast(now);
});
whenJoined((c) => { if (c.scope === 'friend' && part().code) c.send(part()); });

handle('room', (c, m) => {
  const valid = typeof m.code === 'string' && CODE.test(m.code) && Number.isInteger(m.people) && m.people > 0 && m.people <= SEATS;
  c.room = valid ? { code: m.code, people: m.people, full: m.people === SEATS } : null;
  changed();
}, ['friend']);

export const roomText = (c) => c.room && (c.room.people === 1 ? 'Com uma sala aberta' : `Em uma sala, ${c.room.people} pessoas`);
export const canEnter = (c) => !!c?.room && !c.room.full && c.room.code !== state.room?.code;
