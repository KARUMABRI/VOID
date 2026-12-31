/* How the screens and voices have been running, for the report: a sample every
   two seconds, kept for five minutes. People appear by seat number only. */
import { state } from '../state.js';
import { members } from './contact.js';

const EVERY = 2000, KEEP = 150;
const tracks = new Map(); // "show/3" -> { kind, seat, samples, last }

const stats = async (link) => [...(await link.pc.getStats()).values()];
const find = (all, type, kind) => all.find((s) => s.type === type && (!kind || s.kind === kind));
const ping = (all) => {
  const line = all.find((s) => s.id === find(all, 'transport')?.selectedCandidatePairId);
  return line ? (line.currentRoundTripTime ?? 0) * 1000 : undefined;
};

// Each kind of link: what to read, given the previous reading.
const READ = {
  show(all, was) {
    const source = find(all, 'media-source', 'video'), out = find(all, 'outbound-rtp', 'video'), far = find(all, 'remote-inbound-rtp', 'video');
    if (!source || !out) return null;
    const now = { t: out.timestamp, captured: source.frames, sent: out.framesSent, bytes: out.bytesSent, work: out.totalEncodeTime, coded: out.framesEncoded };
    const s = was && (now.t - was.t) / 1000;
    return [now, s && {
      captured: (now.captured - was.captured) / s, sent: (now.sent - was.sent) / s, mbps: (now.bytes - was.bytes) * 8e-6 / s,
      work: (now.work - was.work) * 1000 / Math.max(1, now.coded - was.coded), loss: (far?.fractionLost ?? 0) * 100, ping: ping(all),
      height: out.frameHeight, limit: out.qualityLimitationReason, by: out.encoderImplementation,
    }];
  },
  watch(all, was) {
    const v = find(all, 'inbound-rtp', 'video');
    if (!v) return null;
    const now = { t: v.timestamp, shown: v.framesDecoded, dropped: v.framesDropped, frozen: v.freezeCount, lost: v.packetsLost, got: v.packetsReceived };
    const s = was && (now.t - was.t) / 1000, lost = was && now.lost - was.lost;
    return [now, s && {
      shown: (now.shown - was.shown) / s, dropped: now.dropped - was.dropped, frozen: now.frozen - was.frozen,
      loss: Math.max(0, 100 * lost / Math.max(1, lost + now.got - was.got)), ping: ping(all), height: v.frameHeight,
    }];
  },
  voice(all, was) {
    const a = find(all, 'inbound-rtp', 'audio');
    if (!a) return null;
    const now = { t: a.timestamp, waited: a.jitterBufferDelay, out: a.jitterBufferEmittedCount, patched: a.concealedSamples, heard: a.totalSamplesReceived };
    return [now, was && now.heard > was.heard && {
      wait: 1000 * (now.waited - was.waited) / Math.max(1, now.out - was.out), patched: 100 * (now.patched - was.patched) / (now.heard - was.heard), ping: ping(all),
    }];
  },
};

async function sample(kind, c, link) {
  const key = `${kind}/${c.key}`;
  const all = await stats(link);
  let t = tracks.get(key);
  if (t?.link !== link) t = { kind, seat: c.key, link, samples: t?.samples ?? [], last: null };
  const read = READ[kind](all, t.last);
  if (!read) return;
  [t.last] = read;
  if (read[1]) t.samples.push({ at: Date.now(), ...read[1] });
  if (t.samples.length > KEEP) t.samples.shift();
  tracks.set(key, t);
}

setInterval(() => {
  if (!state.room) return;
  for (const c of members.values()) for (const [kind, link] of [['show', c.out], ['watch', c.in], ['voice', c.talk]]) if (link?.connected) sample(kind, c, link).catch(() => {});
}, EVERY);

/* ---------- in words ---------- */

const n = (v, digits = 0) => v.toLocaleString('pt-BR', { maximumFractionDigits: digits });
const gb = (bytes) => `${n(bytes / 2 ** 30, 1)} GB`;
function sum(samples, key) {
  const list = samples.map((s) => s[key]).filter(Number.isFinite);
  return list.length ? { mid: list.reduce((a, b) => a + b, 0) / list.length, min: Math.min(...list), max: Math.max(...list), all: list.reduce((a, b) => a + b, 0) } : { mid: 0, min: 0, max: 0, all: 0 };
}
const LIMIT = { cpu: 'processador', bandwidth: 'internet', other: 'outro' };
const TELL = {
  show(s, last) {
    const held = Object.entries(LIMIT).map(([k, word]) => [word, s.filter((x) => x.limit === k).length]).filter(([, times]) => times).map(([word, times]) => `${word} em ${n(100 * times / s.length)}% do tempo`);
    return `capturei ${n(sum(s, 'captured').mid)} fps (mínimo ${n(sum(s, 'captured').min)}), enviei ${n(sum(s, 'sent').mid)} (mínimo ${n(sum(s, 'sent').min)}) em ${last.height}p, ${n(sum(s, 'mbps').mid, 1)} Mbps; ${n(sum(s, 'work').mid, 1)} ms por quadro em ${last.by}; limitado por: ${held.join(', ') || 'nada'}; perda ${n(sum(s, 'loss').mid, 1)}%; ping ${n(sum(s, 'ping').mid)} ms`;
  },
  watch: (s, last) => `recebi ${n(sum(s, 'shown').mid)} fps (mínimo ${n(sum(s, 'shown').min)}) em ${last.height}p; ${n(sum(s, 'dropped').all)} quadros pulados, ${n(sum(s, 'frozen').all)} travadas; perda ${n(sum(s, 'loss').mid, 1)}%; ping ${n(sum(s, 'ping').mid)} ms`,
  voice: (s) => `espera de ${n(sum(s, 'wait').mid)} ms (máximo ${n(sum(s, 'wait').max)}); ${n(sum(s, 'patched').mid, 1)}% do som remendado; ping ${n(sum(s, 'ping').mid)} ms`,
};
const TITLE = { show: 'Mostrando a tela para a', watch: 'Assistindo a tela da', voice: 'Voz com a' };

export async function healthLines() {
  const u = await window.desktop.usage();
  const { card } = u;
  const recent = [...tracks.values()].map((t) => ({ ...t, samples: t.samples.filter((s) => Date.now() - s.at < KEEP * EVERY) })).filter((t) => t.samples.length);
  return [
    `VOID: ${n(u.app.load, 1)}% do processador, ${n(u.app.memory / 2 ** 20)} MB de memória, aberto há ${n(u.app.up / 60)} min`,
    `PC: processador ${n(u.cpu.load)}% (${u.cpu.name}, ${u.cpu.cores} núcleos lógicos), memória ${gb(u.memory.total - u.memory.free)} de ${gb(u.memory.total)}`,
    `Placa de vídeo: ${card.threeD === undefined ? 'uso desconhecido' : `${card.threeD}% em jogos e janelas, ${card.encode}% enviando vídeo, ${card.decode}% recebendo vídeo`} (${card.name ?? 'modelo desconhecido'}); codificar pela placa: ${card.encoder?.startsWith('enabled') ? 'sim' : 'não'}`,
    `Tela: ${u.screen.width}x${u.screen.height} a ${u.screen.hz} Hz; Windows ${u.windows}`,
    state.share ? `Mostrando agora em ${state.share.quality.replace('-', 'p, ')} fps` : 'Não estou mostrando a tela agora',
    ...(state.voice ? [`Na voz agora, redução de ruído ${{ off: 'desligada', normal: 'normal', strong: 'forte' }[state.voice.mic.noise]}`] : []),
    ...(recent.length ? recent.map((t) => `${TITLE[t.kind]} pessoa ${t.seat + 1}, últimos ${n(t.samples.length * EVERY / 1000)} s: ${TELL[t.kind](t.samples, t.samples.at(-1))}`) : ['Nenhuma tela ou voz nos últimos 5 minutos']),
  ];
}
