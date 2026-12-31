// What the whole app shares, and the one way to say "something changed".
export const state = {
  view: 'room',  // room | friends | settings | profile
  room: null,    // { code, peer, seat, prefix, auth, stop, mine: I opened it, open: friends see it }
  share: null,   // { stream, quality, label }
  voice: null,   // { mic, muted, deaf, talking } while I'm in the voice chat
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
