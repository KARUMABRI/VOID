/* One direct RTCPeerConnection, for a video or a file. When the network
   hiccups it repairs itself in place (ICE restart) instead of starting over. */
import { RTC } from './broker.js';
import { note } from './report/journal.js';

const HICCUP = 2000;       // short dropouts heal alone
const REPAIR_EVERY = 5000;
const REPAIRS = 4;

export class Link {
  /* what: what it is for, in the report
     sendSdp(type, sdp), sendIce(candidate): how to reach the other side
     canRepair(): whether the other side understands a repair
     onChange(), onLost(): connection news
     tweakLocal(sdp), tweakAnswer(sdp): optional edits */
  constructor(id, options) {
    this.id = id;
    Object.assign(this, { tweakLocal: (s) => s, tweakAnswer: (s) => s, onChange() {}, onLost() {}, ...options });
    this.pending = [];
    this.ready = false;   // may candidates be added yet?
    this.offering = false;
    this.repairs = 0;
    this.closed = false;
    this.pc = new RTCPeerConnection(RTC);
    this.pc.onicecandidate = ({ candidate }) => this.sendIce(candidate);
    this.pc.onconnectionstatechange = () => this.#stateChanged();
  }

  get connected() { return this.pc.connectionState === 'connected'; }

  #stateChanged() {
    clearTimeout(this.timer);
    const s = this.pc.connectionState;
    if (s === 'connected') {
      if (this.repairs) note(`${this.what}: ligação consertada`, 'repair');
      this.repairs = 0;
      this.wasConnected = true;
    }
    else if (s === 'disconnected') this.timer = setTimeout(() => this.repair(), HICCUP);
    else if (s === 'failed') this.repair();
    this.onChange();
  }

  repair() {
    clearTimeout(this.timer);
    if (this.closed || this.connected) return;
    if (!this.canRepair()) { if (this.pc.connectionState === 'failed') this.#lose(); return; }
    if (this.repairs++ >= REPAIRS) { this.#lose(); return; }
    if (this.offering) this.offer(true).catch((e) => console.warn('repair', e));
    this.timer = setTimeout(() => this.repair(), REPAIR_EVERY);
  }

  #lose() {
    if (this.closed) return;
    note(`${this.what}: ligação perdida`);
    this.close();
    this.onLost();
  }

  async offer(iceRestart = false) {
    this.offering = true;
    this.ready = false;
    const { sdp } = await this.pc.createOffer({ iceRestart });
    await this.pc.setLocalDescription({ type: 'offer', sdp: this.tweakLocal(sdp) });
    this.sendSdp('offer', this.pc.localDescription.sdp);
  }

  async takeOffer(sdp) {
    this.ready = false;
    await this.pc.setRemoteDescription({ type: 'offer', sdp });
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription({ type: 'answer', sdp: this.tweakLocal(answer.sdp) });
    this.sendSdp('answer', this.pc.localDescription.sdp);
    await this.#flush();
  }

  async takeAnswer(sdp) {
    if (this.pc.signalingState !== 'have-local-offer') return;
    await this.pc.setRemoteDescription({ type: 'answer', sdp: this.tweakAnswer(sdp) });
    await this.#flush();
  }

  async takeIce(candidate) {
    if (!this.ready) this.pending.push(candidate);
    else await this.#add(candidate);
  }

  async #flush() {
    this.ready = true;
    for (const c of this.pending.splice(0)) await this.#add(c);
  }

  async #add(candidate) { // a leftover from before a repair is harmless
    if (!this.closed) await this.pc.addIceCandidate(candidate ?? undefined).catch(() => {});
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.pc.close();
  }
}
