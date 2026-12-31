/* The report people send to whoever is helping: what is wrong first, then the
   numbers, then what happened. No names, codes, addresses, titles or devices. */
import { state } from '../../state.js';
import { prefs } from '../../prefs.js';
import { reachable } from '../friends.js';
import { members } from '../contact.js';
import { profile } from '../profile.js';
import { amSilent } from '../voice.js';
import { isReplaying } from '../replay.js';
import { recentTracks, heardFromMic, EVERY } from './sampler.js';
import { reportLines, outcomes, happened, repairsSince, errorCount } from './journal.js';
import { findings } from './findings.js';
import { n, gb, mb, sum, share } from './numbers.js';

const RECENT = 10 * 60000;

/* ---------- gathering ---------- */

export async function gather(network) {
  const { share: mine, voice } = state;
  const now = await window.desktop.usage(), { history, crashes } = now, heard = heardFromMic();
  const settings = mine?.stream.getVideoTracks()[0]?.getSettings();
  return {
    now, history, crashes, every: EVERY / 1000, errors: errorCount(), repairs: repairsSince(Date.now() - RECENT),
    share: mine && { whole: mine.whole, sound: mine.sound, height: mine.height, fps: mine.fps, given: settings },
    voice: voice && { problem: voice.mic.problem, noise: voice.mic.noise, silent: amSilent(), muted: voice.muted, deaf: voice.deaf, loudest: voice.loudest, ...heard },
    tracks: recentTracks(), attempts: outcomes(), people: members.size + 1,
    network: { ...network, broker: reachable() },
  };
}

/* ---------- each part, in words ---------- */

const isOn = (on) => (on ? 'sim' : 'não');
const range = (x, digits = 0) => `${n(x.mid, digits)}% (de ${n(x.min, digits)} a ${n(x.max, digits)})`;
const windowsName = (release) => `Windows ${Number(release.split('.')[2]) >= 22000 ? 11 : 10} (${release})`;
const PARTS = { main: 'principal', page: 'janela', card: 'vídeo', helpers: 'auxiliares' };

function machine({ now, history }) {
  const { app, cpu, memory, card, screen } = now, cards = history.map((h) => h.card).filter(Boolean);
  const lines = [
    `VOID: ${n(app.load, 1)}% do processador, ${mb(app.memory)} de memória, aberto há ${n(app.up / 60)} min`,
    `VOID por partes: ${Object.entries(app.parts).map(([k, p]) => `${PARTS[k]} ${n(p.load, 1)}% e ${mb(p.memory)}`).join('; ')}`,
    `PC: processador ${n(cpu.load)}% (${cpu.name}, ${cpu.cores} núcleos lógicos), memória ${gb(memory.total - memory.free)} de ${gb(memory.total)}${now.battery ? ', na bateria' : ''}`,
    `Placa de vídeo: ${card.threeD === undefined ? 'uso desconhecido' : `${n(card.threeD)}% em jogos e janelas (VOID ${n(card.own3d)}%, o programa que mais usa ${n(card.other3d)}%), ${n(card.encode)}% enviando vídeo, ${n(card.decode)}% recebendo vídeo, ${n(card.copy)}% copiando`}${card.memory ? `, ${n(card.memory / 1024, 1)} GB de memória de vídeo em uso` : ''}`,
    `Modelo da placa: ${card.name ?? 'desconhecido'}, driver ${card.driver ?? 'desconhecido'}; codificar pela placa: ${isOn(card.encoder?.startsWith('enabled'))}; decodificar pela placa: ${isOn(card.decoder?.startsWith('enabled'))}`,
    `Tela: ${screen.width}x${screen.height} a ${screen.hz} Hz, escala ${n(screen.scale * 100)}%, ${screen.count === 1 ? '1 monitor' : `${screen.count} monitores`}; ${windowsName(now.windows)}; jogo aberto: ${isOn(!!profile.game)}`,
  ];
  if (history.length) {
    const used = history.map((h) => ({ used: 100 * (1 - h.free / memory.total) }));
    lines.push(`Nos últimos ${n(history.length * 10 / 60, 1)} min: processador ${range(sum(history, 'cpu'))}, VOID ${range(sum(history, 'app'), 1)}, memória ${range(sum(used, 'used'))}${cards.length ? `, placa em jogos e janelas ${range(sum(cards, 'threeD'))}` : ''}; VOID escondido em ${n(share(history, (h) => h.hidden))}% do tempo`);
  }
  return lines;
}

const LIMIT = { cpu: 'processador', bandwidth: 'internet', other: 'outro' };
const DOOR = { host: 'casa', srflx: 'fora', prflx: 'fora', relay: 'passagem' };
const path = ({ doors }) => (doors ? `caminho ${doors.mine === 'host' && doors.theirs === 'host' ? 'dentro da mesma rede' : `pela internet (${DOOR[doors.mine] ?? '?'} para ${DOOR[doors.theirs] ?? '?'})`}, ${doors.protocol?.toUpperCase() ?? '?'}${doors.v6 ? ', IPv6' : ''}` : 'caminho desconhecido');
const line = (s, last) => `perda ${n(sum(s, 'loss').mid, 1)}%; ping ${n(sum(s, 'ping').mid)} ms (máximo ${n(sum(s, 'ping').max)}); ${path(last)}`;
const TELL = {
  show(s, last, { share: mine }) {
    const held = Object.entries(LIMIT).map(([k, word]) => [word, share(s, (x) => x.limit === k)]).filter(([, p]) => p).map(([word, p]) => `${word} em ${n(p)}% do tempo`);
    const low = mine && `; abaixo de ${n(mine.fps * 0.9)} em ${n(share(s, (x) => x.captured < mine.fps * 0.9))}% do tempo`;
    return [
      `capturei ${n(sum(s, 'captured').mid)} fps (mínimo ${n(sum(s, 'captured').min)})${low || ''}; recusei ${n(sum(s, 'refused').mid, 1)} por segundo`,
      `enviei ${n(sum(s, 'sent').mid)} fps (mínimo ${n(sum(s, 'sent').min)}) em ${last.width}x${last.height}, ${n(sum(s, 'mbps').mid, 1)} Mbps${sum(s, 'room').known ? ` (cabem ${n(sum(s, 'room').mid, 1)})` : ''}; ${n(sum(s, 'again').mid, 1)}% repetido`,
      `codificar: ${n(sum(s, 'work').mid, 1)} ms por quadro (máximo ${n(sum(s, 'work').max, 1)}), ${last.codec ?? '?'} em ${last.by ?? '?'}, pela placa: ${isOn(last.card)}; compressão ${n(sum(s, 'qp').mid)}; ${n(sum(s, 'keys').all)} quadros inteiros, ${n(sum(s, 'asked').all)} pedidos por quem assiste`,
      `limitado por: ${held.join(', ') || 'nada'}; ${line(s, last)}`,
    ];
  },
  watch: (s, last) => [
    `recebi ${n(sum(s, 'shown').mid)} fps (mínimo ${n(sum(s, 'shown').min)}) em ${last.width}x${last.height}, ${n(sum(s, 'mbps').mid, 1)} Mbps; ritmo irregular em ${n(sum(s, 'uneven').mid, 1)} ms`,
    `${n(sum(s, 'dropped').all)} quadros pulados, ${n(sum(s, 'frozen').all)} travadas somando ${n(sum(s, 'still').all, 1)} s; pedi ${n(sum(s, 'asked').all)} quadros inteiros`,
    `decodificar: ${n(sum(s, 'work').mid, 1)} ms por quadro, ${last.codec ?? '?'} em ${last.by ?? '?'}, pela placa: ${isOn(last.card)}; espera de ${n(sum(s, 'wait').mid)} ms`,
    line(s, last),
  ],
  voice: (s, last) => [`espera de ${n(sum(s, 'wait').mid)} ms (máximo ${n(sum(s, 'wait').max)}); ${n(sum(s, 'patched').mid, 1)}% do som remendado; ${last.codec ?? '?'}, enviando ${n(sum(s, 'kbps').mid)} kbps; ${line(s, last)}`],
};
const TITLE = { show: 'Mostrando a tela para a', watch: 'Assistindo a tela da', voice: 'Voz com a' };

function talk(t, facts) {
  const [first, ...more] = TELL[t.kind](t.samples, t.samples.at(-1), facts);
  return [`${TITLE[t.kind]} pessoa ${t.seat + 1}${t.live ? '' : ' (já acabou)'}, últimos ${n(t.samples.length * facts.every)} s: ${first}`, ...more.map((l) => `  ${l}`)];
}

const SOUND = { pc: 'com o som do PC', window: 'com o som da janela', none: 'sem som' };
function transmission(facts) {
  const { share: mine, tracks } = facts;
  return [
    mine ? `Mostrando agora ${mine.whole ? 'a tela inteira' : 'uma janela'} em ${mine.height}p a ${mine.fps} fps, ${SOUND[mine.sound]}; a captura entrega ${mine.given?.width ?? '?'}x${mine.given?.height ?? '?'}` : 'Não estou mostrando a tela agora',
    `Pessoas na sala: ${state.room ? facts.people : 'fora de uma sala'}; guardando clipe agora: ${isOn(isReplaying())}`,
    ...tracks.filter((t) => t.kind !== 'voice').flatMap((t) => talk(t, facts)),
  ];
}

const NOISE = { off: 'desligada', normal: 'normal', strong: 'forte' };
function voices(facts) {
  const { voice } = facts;
  const me = !voice ? 'Fora da voz agora'
    : `Na voz agora, ${voice.deaf ? 'sem ouvir' : voice.muted ? 'microfone mudo' : 'microfone aberto'}, redução de ruído ${NOISE[voice.noise]}; ${voice.problem ? 'microfone com problema' : `som mais alto que saiu ${n(voice.loudest * 100, 1)}%, chegando do aparelho ${n(voice.peak * 100, 2)}%, em ${n(voice.open)} s aberto`}`;
  return [me, ...facts.tracks.filter((t) => t.kind === 'voice').flatMap((t) => talk(t, facts))];
}

// Minute by minute, to see when it got worse and what the PC was doing then.
function timeline({ tracks, history }) {
  const minutes = new Map(), minute = (at) => Math.floor(at / 60000);
  const put = (at, key, x) => { const m = minutes.get(minute(at)) ?? minutes.set(minute(at), {}).get(minute(at)); (m[key] ??= []).push(x); };
  for (const t of tracks) for (const s of t.samples) put(s.at, t.kind, s);
  for (const h of history) { put(h.at, 'pc', h); if (h.card) put(h.at, 'card', h.card); }
  return [...minutes].sort(([a], [b]) => a - b).slice(-10).map(([at, m]) => [
    new Date(at * 60000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    m.show && `capturei ${n(sum(m.show, 'captured').mid)}, enviei ${n(sum(m.show, 'sent').mid)} fps, ${n(sum(m.show, 'mbps').mid, 1)} Mbps`,
    m.watch && `recebi ${n(sum(m.watch, 'shown').mid)} fps`,
    (m.show ?? m.watch ?? m.voice) && `ping ${n(sum(m.show ?? m.watch ?? m.voice, 'ping').mid)} ms, perda ${n(sum(m.show ?? m.watch ?? m.voice, 'loss').mid, 1)}%`,
    m.pc && `processador ${n(sum(m.pc, 'cpu').mid)}%`,
    m.card && `placa ${n(sum(m.card, 'threeD').mid)}%`,
  ].filter(Boolean).join('; '));
}

const settings = () => [
  `Animações ${isOn(prefs.motion)}, desfoque ${n(prefs.blur * 100)}%, luz em volta da tela ${isOn(prefs.ambient)}, animação de fundo ${{ off: 'desligada', light: 'luz', water: 'água', snow: 'neve' }[prefs.falling]}, clipes ${isOn(!!prefs.clipKey)}`,
  `Eco ${isOn(prefs.echo)}, volume automático ${isOn(prefs.gain)}, microfone escolhido ${isOn(!!prefs.mic)}, saída escolhida ${isOn(!!prefs.speaker)}, pedir caminho ao roteador ${isOn(prefs.router)}`,
];

/* ---------- the whole thing ---------- */

const CRASH = { crashed: 'travou', oom: 'ficou sem memória', killed: 'foi fechada', 'launch-failed': 'não abriu' };
export function write(facts, { version, words }) {
  const { problems, limits } = findings(facts), attempts = reportLines(), moments = happened(), minutes = timeline(facts);
  const part = (title, lines) => ['', title, ...lines];
  return [
    `VOID ${version}, ${new Date().toLocaleString('pt-BR')}, Electron ${facts.now.electron}`,
    ...part('RESUMO', [...(limits ? [limits] : []), ...(problems.length ? problems.map((p) => `- ${p}`) : ['Nenhum problema encontrado nas medidas.'])]),
    ...part('DESEMPENHO', machine(facts)),
    ...part('TRANSMISSÃO', transmission(facts)),
    ...part('VOZ', voices(facts)),
    ...(minutes.length ? part('MINUTO A MINUTO', minutes) : []),
    ...part('CONEXÃO', [
      `Internet: ${words}`,
      `Servidor que apresenta: ${facts.network.broker ? 'ligado' : 'sem resposta'}; IPv6: ${isOn(facts.network.v6)}; redes neste PC: ${facts.network.networks ?? '?'}; teste em ${n(facts.network.took, 1)} s`,
      'Tentativas:', ...(attempts.length ? attempts : ['nenhuma ainda']),
    ]),
    ...part('ACONTECIMENTOS', [...facts.crashes.map((c) => `${new Date(c.at).toLocaleTimeString('pt-BR')} a parte de ${c.part} do VOID ${CRASH[c.reason] ?? 'fechou'}`), ...(moments.length ? moments : ['nenhum'])]),
    ...part('AJUSTES', settings()),
  ].join('\n');
}
