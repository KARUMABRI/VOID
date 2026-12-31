/* Groups: a lasting circle of people with a chat and rooms of its own. No server
   keeps them. Every member has a copy, and when two members meet, each hands
   over what the other is missing. What is new is passed on to whoever the
   sender could not reach. The work is done in the folder groups; this is the
   part the rest of the app uses. */
import './groups/upkeep.js';

export { groups, privates, chatOf, chats, onGroupNews, isIn, peopleOf, isOwner, roomOf, personIn } from './groups/book.js';
export { handOver, onChatMessage } from './groups/answers.js';
export { roomTicket } from './groups/rooms.js';
export { createGroup, editGroup, removePerson, say, feel, setQuiet, leaveGroup, deleteGroup, inviteCode, readInvite, inviteTo, joinGroup } from './groups/acts.js';
