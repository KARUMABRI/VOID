/* Free, busy or hidden. A hidden friend is still on the line, so messages
   arrive, but the app shows them as offline, with no game and no room. */
import { online, nearby } from './contact.js';

export const STATUSES = ['free', 'busy', 'hidden'];
export const cleanStatus = (s) => (STATUSES.includes(s) ? s : 'free');
// Until a friend's first message says otherwise, we don't know if they want to be seen.
export const isShown = (c) => !!c && c.status !== 'hidden' && (c.scope !== 'friend' || c.version !== null);
export const shownFriend = (code) => (isShown(online.get(code)) ? online.get(code) : undefined);
export const isHere = (code) => isShown(nearby(code));
