// What the whole app shares, and the one way to say "something changed".
export const state = {
  view: 'room',  // room | friends | profile
  room: null,    // { code, peer, slot, prefix, auth, stop }
  share: null,   // { stream, quality, label }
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
