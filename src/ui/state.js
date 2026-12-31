// What the whole app shares, and the one way to say "something changed".
export const state = {
  view: 'room',  // room | friends | group | settings | profile
  group: null,   // id of the group on screen
  room: null,    // see join() in net/room.js; mine: I opened it, open: friends see it
  waiting: null, // the room whose door I'm at, until someone lets me in
  share: null,   // { stream, quality, label }
  voice: null,   // { mic, muted, deaf, talking } while I'm in the voice chat
  video: null,   // { id, title, playing, at } while I run YouTube in the voice chat
  music: null,   // { sound, now } while my Spotify plays in the voice chat
  focus: null,   // the contact whose screen is enlarged
};

const renderers = [];
export const onRender = (fn) => renderers.push(fn);

let queued = false;
export function changed() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    for (const render of renderers) {
      try { render(); } catch (e) { console.error('render', e); }
    }
  });
}
