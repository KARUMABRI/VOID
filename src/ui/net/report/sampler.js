/* How the screens and voices have been running: a sample every two seconds,
   kept for ten minutes. People appear by seat number only. */
import { state, onRender } from '../../state.js';
import { members } from '../contact.js';
import { readStats } from '../stats.js';

export const EVERY = 2000;
const KEEP = 300;
const tracks = new Map(); // "show/3" -> { kind, seat, samples, link, last }

const per = (a, b) => (b > 0 ? a / b : undefined); // unknown when nothing went by
// How much each number grew since the previous reading.
const grown = (now, was) => Object.fromEntries(Object.keys(now).map((k) => [k, now[k] - was[k]]));
const doors = ({ mine, theirs } = {}) => mine && { mine: mine.candidateType, theirs: theirs?.candidateType, protocol: mine.protocol, v6: !!mine.address?.includes(':') };

// Each kind of link: the counters to follow, and what a sample says given how much they grew in `s` seconds.
const READ = {
  show(all) {
    const source = all.find('media-source', 'video'), out = all.find('outbound-rtp', 'video'), far = all.find('remote-inbound-rtp', 'video');
    if (!source || !out) return null;
    const picked = state.share?.stream.getVideoTracks()[0]?.stats;
    return {
      t: out.timestamp,
      counts: { captured: source.frames, sent: out.framesSent, bytes: out.bytesSent, work: out.totalEncodeTime, coded: out.framesEncoded, keys: out.keyFramesEncoded, again: out.retransmittedBytesSent, refused: picked?.discardedFrames, qp: out.qpSum, asked: (out.pliCount ?? 0) + (out.firCount ?? 0) },
      sample: (d, s) => ({
        captured: d.captured / s, sent: d.sent / s, refused: d.refused / s, mbps: d.bytes * 8e-6 / s, again: 100 * (per(d.again, d.bytes) ?? 0),
        work: per(d.work * 1000, d.coded), qp: per(d.qp, d.coded), keys: d.keys, asked: d.asked,
        loss: (far?.fractionLost ?? 0) * 100, ping: all.route?.ping, room: all.route?.room * 1e-6, doors: doors(all.route),
        width: out.frameWidth, height: out.frameHeight, limit: out.qualityLimitationReason, by: out.encoderImplementation, card: out.powerEfficientEncoder, codec: all.codec(out),
      }),
    };
  },
  watch(all) {
    const v = all.find('inbound-rtp', 'video');
    if (!v) return null;
    return {
      t: v.timestamp,
      counts: { shown: v.framesDecoded, dropped: v.framesDropped, frozen: v.freezeCount, still: v.totalFreezesDuration, lost: v.packetsLost, got: v.packetsReceived, bytes: v.bytesReceived, work: v.totalDecodeTime, waited: v.jitterBufferDelay, out: v.jitterBufferEmittedCount, asked: (v.pliCount ?? 0) + (v.firCount ?? 0), gaps: v.totalInterFrameDelay, gaps2: v.totalSquaredInterFrameDelay },
      sample: (d, s) => ({
        shown: d.shown / s, dropped: d.dropped, frozen: d.frozen, still: d.still, mbps: d.bytes * 8e-6 / s, asked: d.asked,
        loss: Math.max(0, 100 * d.lost / Math.max(1, d.lost + d.got)), work: per(d.work * 1000, d.shown), wait: per(d.waited * 1000, d.out),
        // How uneven the pictures arrive, in ms: 0 is a perfect rhythm.
        uneven: d.shown > 1 ? 1000 * Math.sqrt(Math.max(0, d.gaps2 / d.shown - (d.gaps / d.shown) ** 2)) : undefined,
        ping: all.route?.ping, doors: doors(all.route), width: v.frameWidth, height: v.frameHeight, by: v.decoderImplementation, card: v.powerEfficientDecoder, codec: all.codec(v),
      }),
    };
  },
  voice(all) {
    const a = all.find('inbound-rtp', 'audio'), out = all.find('outbound-rtp', 'audio');
    if (!a) return null;
    return {
      t: a.timestamp,
      counts: { waited: a.jitterBufferDelay, out: a.jitterBufferEmittedCount, patched: a.concealedSamples, heard: a.totalSamplesReceived, lost: a.packetsLost, got: a.packetsReceived, sent: out?.bytesSent },
      sample: (d, s) => d.heard > 0 && ({
        wait: per(1000 * d.waited, d.out), patched: 100 * d.patched / d.heard, loss: Math.max(0, 100 * d.lost / Math.max(1, d.lost + d.got)), kbps: d.sent * 8e-3 / s,
        ping: all.route?.ping, uneven: a.jitter * 1000, doors: doors(all.route), codec: all.codec(a),
      }),
    };
  },
};

async function sample(kind, c, link) {
  const key = `${kind}/${c.key}`;
  const read = READ[kind](await readStats(link.pc));
  if (!read || link.closed) return;
  let t = tracks.get(key);
  if (t?.link !== link) tracks.set(key, t = { kind, seat: c.key, link, samples: t?.samples ?? [], last: null });
  const was = t.last, seconds = was && (read.t - was.t) / 1000;
  t.last = read;
  const s = seconds > 0 && read.sample(grown(read.counts, was.counts), seconds);
  if (!s) return;
  t.samples.push({ at: Date.now(), ...s });
  if (t.samples.length > KEEP) t.samples.shift();
}

// Whether anything at all comes from my microphone: a quiet room still hisses, a dead one doesn't.
const mic = { peak: 0, open: 0, voice: null };
function listen() {
  const { voice } = state;
  if (mic.voice !== voice) Object.assign(mic, { peak: 0, open: 0, voice });
  if (!voice || voice.muted || voice.deaf || voice.mic.problem) return;
  mic.open += EVERY / 1000;
  mic.peak = Math.max(mic.peak, voice.mic.rawLevel());
}
export const heardFromMic = () => ({ peak: mic.peak, open: mic.open });

setInterval(() => {
  listen();
  if (!state.room) return;
  for (const c of members.values()) for (const [kind, link] of [['show', c.out], ['watch', c.in], ['voice', c.talk]]) if (link?.connected) sample(kind, c, link).catch(() => {});
}, EVERY);

export const recentTracks = () => [...tracks.values()]
  .map(({ kind, seat, samples, link }) => ({ kind, seat, live: !link.closed, samples: samples.filter((s) => Date.now() - s.at < KEEP * EVERY) }))
  .filter((t) => t.samples.length);

// The PC is looked at only while there is something to explain.
let watching = false;
onRender(() => {
  const on = !!state.room && (!!state.share || !!state.voice || [...members.values()].some((c) => c.in));
  if (on !== watching) { watching = on; window.desktop.watchUsage(on); }
});
