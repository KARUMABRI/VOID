// The sound board of the voice chat: its buttons, and playing what people press.
import { $, el } from '../util.js';
import { state, onRender } from '../state.js';
import { prefs, setPref, whenPrefsChange } from '../prefs.js';
import { EFFECTS } from '../effects.js';
import { play } from '../motion.js';
import { aim } from '../net/speaker.js';
import { playEffect, whenEffect } from '../net/react.js';
import { schedule } from './sounds.js';
import { say } from './room.js';

let ctx = null, out = null, noise = null, rest = null;
function sound({ notes = [], air = [] }) {
  if (!ctx) {
    ctx = new AudioContext();
    out = new GainNode(ctx);
    out.connect(new DynamicsCompressorNode(ctx, { threshold: -10, ratio: 12 })).connect(ctx.destination);
    noise = new AudioBuffer({ length: ctx.sampleRate * 2, sampleRate: ctx.sampleRate });
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  clearTimeout(rest);
  aim(ctx);
  ctx.resume();
  out.gain.value = prefs.effects * 2;
  const start = ctx.currentTime + 0.03;
  schedule(ctx, notes, start, out);
  for (const [at, long, level, frequency, Q] of air) {
    const source = new AudioBufferSourceNode(ctx, { buffer: noise, loop: true }), volume = new GainNode(ctx, { gain: 0 }), t = start + at;
    volume.gain.setValueAtTime(level * 0.12, t);
    volume.gain.exponentialRampToValueAtTime(0.0001, t + long);
    source.connect(new BiquadFilterNode(ctx, { type: 'bandpass', frequency, Q })).connect(volume).connect(out);
    source.start(t, Math.random());
    source.stop(t + long);
  }
  rest = setTimeout(() => ctx.suspend(), 5000);
}
whenPrefsChange((key) => { if (key === 'effects' && out) out.gain.value = prefs.effects * 2; });

const buttons = new Map(Object.entries(EFFECTS).map(([id, { name, face }]) => [id, el('button', { type: 'button', onclick: () => playEffect(id) }, el('span', { textContent: face }), name)]));
$('board-list').append(...buttons.values());
$('board-volume').oninput = () => setPref('effects', Number($('board-volume').value));

whenEffect((c, id) => {
  if (!Object.hasOwn(EFFECTS, id)) return; // a newer version has more
  play(buttons.get(id), 'hit');
  if (c) say(`${c.name} tocou ${EFFECTS[id].name}`);
  if (prefs.effects && !state.voice.deaf) sound(EFFECTS[id]);
});
onRender(() => {
  $('board').hidden = !state.voice;
  if (!state.voice && $('board-menu').matches(':popover-open')) $('board-menu').hidePopover();
  $('board-volume').value = prefs.effects;
});
