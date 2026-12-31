/* A Contact is one person we are connected to right now: in the room, from the
   friends list, or a "mate", who shares a group with me without being a friend.
   Features register the messages they understand. */
import { changed } from '../state.js';

const PING = 3000;
const SILENCE = 15000; // a crashed PC never says goodbye

export const SESSION = crypto.randomUUID(); // changes when the app restarts
export const DEFAULT_COLOR = '#75884a';

const handlers = { room: new Map(), friend: new Map(), mate: new Map() };
export function handle(types, fn, scopes = ['room', 'friend', 'mate']) {
  for (const scope of scopes) for (const t of [types].flat()) handlers[scope].set(t, fn);
}

const onJoin = [], onLeave = [];
export const whenJoined = (fn) => onJoin.push(fn);
export const whenGone = (fn) => onLeave.push(fn);

export class Contact {
  constructor(scope, key, conn, session, person) {
    Object.assign(this, {
      name: '', bio: '', color: DEFAULT_COLOR, avatar: null, banner: null, game: null, room: null, code: null, style: {}, clips: {}, status: 'free', hours: [],
      version: null, files: false, live: null, entrance: 'suave',
      ...person, scope, key, conn, session, spare: null, seen: Date.now(),
    });
  }

  send(message) { if (this.conn.open) this.conn.send(message); }
  owns(conn) { return this.conn === conn || this.spare === conn; }

  receive(message) {
    this.seen = Date.now();
    return handlers[this.scope].get(message.t)?.(this, message);
  }

  // Both sides may call at once: keep the newer line in use and the other as backup.
  addLine(conn) {
    if (this.conn === conn) return;
    if (this.spare && this.spare !== conn) this.spare.close();
    this.spare = this.conn;
    this.conn = conn;
  }

  // Returns true when no line is left.
  loseLine(conn) {
    if (this.spare === conn) this.spare = null;
    if (this.conn !== conn) return false;
    if (!this.spare?.open) return true;
    this.conn = this.spare;
    this.spare = null;
    return false;
  }
}

class Book extends Map {
  constructor(scope) { super(); this.scope = scope; }

  // A verified line to `key`: returns its contact, new or already known.
  connect(key, conn, session, person) {
    const known = this.get(key);
    if (known?.session === session) { known.addLine(conn); known.seen = Date.now(); return known; }
    if (known) this.drop(key); // the app was restarted, or the seat changed hands
    const contact = new Contact(this.scope, key, conn, session, person);
    this.set(key, contact);
    onJoin.forEach((fn) => fn(contact));
    changed();
    return contact;
  }

  lost(key, conn) { if (this.get(key)?.loseLine(conn)) this.drop(key); }

  drop(key) {
    const contact = this.get(key);
    if (!contact) return;
    this.delete(key);
    onLeave.forEach((fn) => fn(contact));
    contact.conn.close();
    contact.spare?.close();
    changed();
  }

  // Lets go of someone without hanging up, because another book takes over.
  release(key) {
    const contact = this.get(key);
    if (!contact) return null;
    this.delete(key);
    onLeave.forEach((fn) => fn(contact));
    return contact;
  }

  broadcast(message) { for (const c of this.values()) c.send(message); }
}

export const members = new Book('room');  // seat number -> Contact
export const online = new Book('friend'); // friend code -> Contact
export const mates = new Book('mate');    // friend code -> Contact, never someone who is in `online`
export const nearby = (code) => online.get(code) ?? mates.get(code);

// What I'm playing is for friends and the room, not for everyone in a group.
export function broadcast(...messages) {
  for (const m of messages) for (const book of m.t === 'game' ? [members, online] : [members, online, mates]) book.broadcast(m);
}

setInterval(() => {
  for (const book of [members, online, mates]) {
    book.broadcast({ t: 'ping' });
    for (const [key, c] of [...book]) if (Date.now() - c.seen > SILENCE) book.drop(key);
  }
}, PING);
