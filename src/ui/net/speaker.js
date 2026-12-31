/* Plays one incoming sound on the speakers chosen in the settings. An <audio>
   element stops at 100%, so anyone turned up further goes through Web Audio. */
import { prefs, whenPrefsChange } from '../prefs.js';

export const LOUDEST = 2;
const playing = new Set();
let louder = null; // one AudioContext for everybody above 100%

// The chosen speakers; if they are gone, the usual ones.
export const aim = (sound) => sound.setSinkId(prefs.speaker).catch(() => sound.setSinkId('').catch(() => {}));
whenPrefsChange((key) => {
  if (key !== 'speaker') return;
  for (const s of playing) aim(s.element);
  if (louder) aim(louder);
});

export class Speaker {
  #volume = 1;
  #muted = false;
  boost = null; // { source, gain } while above 100%

  constructor(track, { volume = 1, muted = false } = {}) {
    this.stream = new MediaStream([track]);
    this.element = Object.assign(new Audio(), { autoplay: true, srcObject: this.stream });
    this.#volume = volume;
    this.#muted = muted;
    playing.add(this);
    aim(this.element);
    this.#apply();
  }

  get volume() { return this.#volume; }
  set volume(v) { this.#volume = v; this.#apply(); }
  get muted() { return this.#muted; }
  set muted(m) { this.#muted = m; this.#apply(); }

  #apply() {
    const over = this.#volume > 1;
    if (over && !this.boost) this.#raise(); else if (!over) this.#lower();
    this.element.volume = Math.min(1, this.#volume);
    this.element.muted = this.#muted || over; // it must keep playing: that is what makes the sound flow
    this.boost?.gain.gain.setTargetAtTime(this.#muted ? 0 : this.#volume, louder.currentTime, 0.015); // no clicks while sliding
  }

  #raise() {
    if (!louder) {
      louder = new AudioContext({ latencyHint: 'interactive' });
      louder.limit = new DynamicsCompressorNode(louder, { threshold: -4, knee: 4, ratio: 20, attack: 0.002, release: 0.1 }); // no crackling
      louder.limit.connect(louder.destination);
      aim(louder);
    }
    const source = new MediaStreamAudioSourceNode(louder, { mediaStream: this.stream }), gain = new GainNode(louder);
    source.connect(gain).connect(louder.limit);
    this.boost = { source, gain };
  }

  #lower() {
    if (!this.boost) return;
    this.boost.source.disconnect();
    this.boost.gain.disconnect();
    this.boost = null;
    if ([...playing].some((s) => s.boost)) return;
    louder.close();
    louder = null;
  }

  close() {
    this.#lower();
    this.element.srcObject = null;
    playing.delete(this);
  }
}
