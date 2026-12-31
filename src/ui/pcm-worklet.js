// Plays the raw PC audio coming from audiocap into a Web Audio graph.
class PcmPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 48000 * 2;
    this.ring = new Float32Array(this.size);
    this.read = 0;
    this.count = 0;
    this.primed = false;
    this.port.onmessage = ({ data }) => {
      const x = new Float32Array(data);
      for (let i = 0; i < x.length; i++) this.ring[(this.read + this.count + i) % this.size] = x[i];
      this.count += x.length;
      const max = 4800 * 2; // over 100 ms behind: jump back to 40 ms
      if (this.count > max) {
        const drop = this.count - 1920 * 2;
        this.read = (this.read + drop) % this.size;
        this.count -= drop;
      }
    };
  }
  process(_in, [out]) {
    const n = out[0].length;
    if (!this.primed) {
      if (this.count < 1920 * 2) return true;
      this.primed = true;
    }
    if (this.count < n * 2) { this.primed = false; return true; }
    for (let i = 0; i < n; i++) {
      out[0][i] = this.ring[this.read];
      out[1][i] = this.ring[this.read + 1];
      this.read = (this.read + 2) % this.size;
    }
    this.count -= n * 2;
    return true;
  }
}
registerProcessor('pcm-player', PcmPlayer);
