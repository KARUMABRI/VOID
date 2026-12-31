/* A direct line that carries one sound: voices both ways, music one way. The
   three messages it needs travel as "<name>-offer", "-answer" and "-ice". */
import { changed } from '../state.js';
import { Link } from './link.js';
import { handle } from './contact.js';

const KINDS = {
  voice: { bitrate: 64000 },                // Opus, as clear as speech gets
  music: { bitrate: 160000, stereo: true },
};

const tweak = ({ bitrate, stereo }) => (sdp) => sdp.replace(/(a=fmtp:\d+ [^\r\n]*useinbandfec=1)/g,
  `$1;maxaveragebitrate=${bitrate}${stereo ? ';stereo=1;sprop-stereo=1' : ''}`);

/* `safe` sends every bit of sound twice, the second time along with the next
   one. On a bad Wi-Fi that left 30 times fewer holes; it costs 64 kbps more.
   A longer buffer was measured too, and only added delay. */
export function soundLine(c, name, id, { track = null, safe = false, onTrack = () => {}, onLost }) {
  const link = new Link(id, {
    what: `${name === 'voice' ? 'voz com a' : 'música com a'} pessoa ${c.key + 1}`,
    tweakLocal: tweak(KINDS[name]),
    canRepair: () => true,
    sendSdp: (type, sdp) => c.send({ t: `${name}-${type}`, id, sdp }),
    sendIce: (candidate) => c.send({ t: `${name}-ice`, id, c: candidate }),
    onChange: changed,
    onLost: () => onLost(link),
  });
  link.pc.ontrack = (e) => onTrack(e.track, link, e.receiver);
  if (!track) return link;
  const sender = link.pc.addTrack(track);
  if (safe) {
    const { codecs } = RTCRtpSender.getCapabilities('audio');
    const twice = codecs.filter((codec) => codec.mimeType === 'audio/red');
    link.pc.getTransceivers().find((t) => t.sender === sender).setCodecPreferences([...twice, ...codecs.filter((codec) => !twice.includes(codec))]);
  }
  return link;
}

// Sound goes ahead of the picture when the internet is full.
async function goFirst(link) {
  for (const sender of link.pc.getSenders()) {
    const p = sender.getParameters();
    if (!p.encodings?.length) continue;
    Object.assign(p.encodings[0], { priority: 'high', networkPriority: 'high' });
    await sender.setParameters(p).catch((e) => console.warn('priority', e.message));
  }
}

// lines(c): the ones open with someone. answer(c, id): opens one to take their
// offer, or returns nothing to refuse. Only people in the room get here.
export function handleLines(name, { lines, answer }) {
  const find = (c, m) => lines(c).find((link) => link?.id === m.id);
  const on = (what, fn) => handle(`${name}-${what}`, fn, ['room']);
  on('offer', async (c, m) => {
    const link = find(c, m) ?? answer(c, String(m.id)); // same id: a repair
    if (!link) return;
    await link.takeOffer(m.sdp);
    await goFirst(link);
  });
  on('answer', async (c, m) => {
    const link = find(c, m);
    if (!link) return;
    await link.takeAnswer(m.sdp);
    await goFirst(link);
  });
  on('ice', (c, m) => find(c, m)?.takeIce(m.c));
}
