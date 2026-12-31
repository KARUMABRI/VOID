/* Screen sharing. Each person watching gets their own direct Link from the
   sharer; the viewer asks ("watch") and asks again if the picture is lost. */
import { state, changed } from '../state.js';
import { Link } from './link.js';
import { members, handle, whenJoined, whenGone } from './contact.js';
import { beforeLeaving } from './room.js';

const BITRATE = { '720-30': 3e6, '720-60': 5e6, '1080-30': 6e6, '1080-60': 9e6, '1440-60': 16e6 };
const AUDIO_BITRATE = 192000;
const ANSWER_WITHIN = 20000;
const TRIES = 4;
const COMEBACK = 90000; // someone who drops and returns within this is watched again
const DELAY = { calm: 60, rough: 180 }; // playback buffer, ms

export const isQuality = (q) => Object.hasOwn(BITRATE, q);

/* ---------- my screen ---------- */

let audioContext = null, player = null;
window.desktop.onPcm((bytes) => {
  if (!player) return;
  const copy = bytes.slice().buffer;
  player.port.postMessage(copy, [copy]);
});

async function pcAudioTrack(mode, sourceId) {
  audioContext = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  await audioContext.audioWorklet.addModule('pcm-worklet.js');
  player = new AudioWorkletNode(audioContext, 'pcm-player', { numberOfInputs: 0, outputChannelCount: [2] });
  const out = new MediaStreamAudioDestinationNode(audioContext, { channelCount: 2 });
  player.connect(out);
  await window.desktop.startAudio(mode, sourceId);
  const [track] = out.stream.getAudioTracks();
  track.contentHint = 'music';
  return track;
}

function stopAudio() {
  window.desktop.stopAudio();
  player = null;
  audioContext?.close();
  audioContext = null;
}

// sound: 'pc' (everything but Discord), 'window' (that program only) or 'none'
export async function startShare({ id, label, quality, sound }) {
  const [height, fps] = quality.split('-').map(Number);
  let stream;
  try {
    await window.desktop.choose(id);
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { max: Math.round(height * 32 / 9) }, height: { max: height }, frameRate: { ideal: fps, max: fps } },
      audio: false,
    });
    const [video] = stream.getVideoTracks();
    video.contentHint = 'motion';
    video.onended = stopShare;
    if (sound !== 'none') stream.addTrack(await pcAudioTrack(sound, id));
    if (!state.room) throw new Error('left the room');
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop());
    stopAudio();
    throw e;
  }
  state.share = { stream, quality, label };
  window.desktop.sharing(true);
  members.broadcast({ t: 'live', label });
  changed();
}

export function stopShare() {
  if (!state.share) return;
  state.share.stream.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  state.share = null;
  stopAudio();
  window.desktop.sharing(false);
  for (const c of members.values()) closeOut(c);
  members.broadcast({ t: 'live', label: null });
  changed();
}

/* ---------- links ---------- */

const stereo = (sdp) => sdp.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)/g, `$1;stereo=1;sprop-stereo=1;maxaveragebitrate=${AUDIO_BITRATE}`);
// Start near the target instead of climbing from a blurry 300 kbps.
const startSharp = (kbps) => (sdp) => sdp.replace(/(a=fmtp:\d+ [^\r\n]*profile-level-id=[^\r\n]*)/g, `$1;x-google-start-bitrate=${kbps}`);

// side: 'out' when I am the one sharing. The names match older versions.
function openLink(c, side, id, options) {
  return new Link(id, {
    tweakLocal: stereo,
    canRepair: () => c.version >= 2,
    sendSdp: (type, sdp) => c.send({ t: type, id, sdp }),
    sendIce: (candidate) => c.send({ t: 'ice', from: side, id, c: candidate }),
    ...options,
  });
}
function closeOut(c) { c.out?.close(); c.out = null; }
function closeIn(c) {
  clearTimeout(c.watchTimer);
  c.in?.close();
  c.in = c.stats = null;
}

async function sendTo(c) {
  closeOut(c);
  const { stream, quality } = state.share;
  const bitrate = BITRATE[quality];
  const link = c.out = openLink(c, 'out', crypto.randomUUID(), {
    tweakAnswer: startSharp(Math.min(4000, Math.round(bitrate / 3000))),
    onLost() { if (c.out === link) c.out = null; changed(); },
  });
  const [video] = stream.getVideoTracks(), [audio] = stream.getAudioTracks();
  const sender = link.pc.addTransceiver(video, {
    direction: 'sendonly', streams: [stream],
    sendEncodings: [{ maxBitrate: bitrate, maxFramerate: Number(quality.split('-')[1]) }],
  });
  // H.264 first: most graphics cards encode it, which keeps games smooth.
  const { codecs } = RTCRtpSender.getCapabilities('video');
  const isH264 = (codec) => codec.mimeType === 'video/H264';
  sender.setCodecPreferences([...codecs.filter(isH264), ...codecs.filter((codec) => !isH264(codec))]);
  if (audio) link.pc.addTransceiver(audio, { direction: 'sendonly', streams: [stream], sendEncodings: [{ maxBitrate: AUDIO_BITRATE, priority: 'high' }] });
  await link.offer();
  changed();
}

function receiveFrom(c, id) {
  closeIn(c);
  const link = c.in = openLink(c, 'in', id, {
    onChange() {
      if (c.in !== link) return;
      if (link.connected) { clearTimeout(c.watchTimer); c.tries = 0; }
      changed();
    },
    onLost() { if (c.in === link) again(c); },
  });
  link.stream = new MediaStream();
  link.pc.ontrack = ({ track, receiver }) => {
    link.stream.addTrack(track);
    receiver.jitterBufferTarget = DELAY.calm;
    changed();
  };
  expectAnswer(c);
  return link;
}

/* ---------- watching ---------- */

export function watch(c) {
  c.wanted = true;
  c.error = null;
  c.tries = 0;
  request(c);
  changed();
}

export function unwatch(c) {
  c.wanted = false;
  closeIn(c);
  c.send({ t: 'unwatch' });
  changed();
}

function expectAnswer(c) {
  clearTimeout(c.watchTimer);
  c.watchTimer = setTimeout(() => { if (!c.in?.connected) again(c); }, ANSWER_WITHIN);
}
function request(c) {
  closeIn(c);
  c.send({ t: 'watch' });
  expectAnswer(c);
}
function again(c) {
  if (!c.wanted || members.get(c.key) !== c) return;
  if (++c.tries < TRIES) request(c);
  else {
    unwatch(c);
    c.error = 'A conexão direta não abriu. Tentem de novo ou usem Radmin VPN ou Tailscale nos dois PCs.';
  }
  changed();
}

/* ---------- messages, only from people in the room ---------- */

const inRoom = (types, fn) => handle(types, fn, ['room']);
const linkFor = (c, m, side) => (c[side]?.id === m.id ? c[side] : null);

inRoom('live', (c, m) => {
  const label = m.label == null ? null : String(m.label).slice(0, 80);
  if (label === null) { c.wanted = false; closeIn(c); }
  c.live = label;
  c.error = null;
  changed();
});
inRoom('watch', (c) => (state.share ? sendTo(c) : undefined));
inRoom('unwatch', (c) => { closeOut(c); changed(); });
inRoom('offer', (c, m) => {
  if (!c.wanted) return undefined;
  return (linkFor(c, m, 'in') ?? receiveFrom(c, m.id)).takeOffer(m.sdp); // same id: a repair
});
inRoom('answer', (c, m) => linkFor(c, m, 'out')?.takeAnswer(m.sdp));
inRoom('ice', (c, m) => linkFor(c, m, m.from === 'out' ? 'in' : 'out')?.takeIce(m.c)); // their "out" is my "in"

// Someone I was watching dropped and came back: pick up where we were.
const missed = new Map(); // name -> when
whenGone((c) => {
  if (c.scope !== 'room') return;
  if (c.wanted && state.room) missed.set(c.name, Date.now());
  closeIn(c);
  closeOut(c);
});
whenJoined((c) => {
  if (c.scope !== 'room') return;
  const at = missed.get(c.name);
  missed.delete(c.name);
  if (Date.now() - at < COMEBACK) setTimeout(() => { if (members.get(c.key) === c && c.live !== null && !c.wanted) watch(c); }, 0);
});
beforeLeaving(() => { stopShare(); missed.clear(); });

/* ---------- how good is the picture? ---------- */

async function measure(c) {
  const link = c.in;
  const report = [...(await link.pc.getStats()).values()];
  if (c.in !== link) return;
  const video = report.find((s) => s.type === 'inbound-rtp' && s.kind === 'video');
  const transport = report.find((s) => s.type === 'transport');
  const route = report.find((s) => s.id === transport?.selectedCandidatePairId);
  if (!video || !route) return;
  const before = link.counted ?? { lost: 0, received: 0 };
  link.counted = { lost: video.packetsLost, received: video.packetsReceived };
  const lost = Math.max(0, video.packetsLost - before.lost);
  const loss = lost / Math.max(1, lost + video.packetsReceived - before.received);
  const ping = Math.round((route.currentRoundTripTime || 0) * 1000);
  c.stats = {
    height: video.frameHeight || 0, fps: Math.round(video.framesPerSecond || 0), ping,
    grade: loss > 0.05 || ping > 250 ? 'bad' : loss > 0.01 || ping > 120 ? 'fair' : 'good',
  };
  // A rough line gets a longer buffer: a little later, but without stutter.
  link.rough = loss > 0.02 ? 15 : Math.max(0, (link.rough || 0) - 1);
  for (const r of link.pc.getReceivers()) r.jitterBufferTarget = link.rough ? DELAY.rough : DELAY.calm;
  changed();
}
setInterval(() => { for (const c of members.values()) if (c.in?.connected) measure(c).catch(() => {}); }, 2000);
