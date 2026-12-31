/* Reads the facts like someone who knows the app would, and says what is wrong,
   why, and what to try. Only says what the numbers show. Pure: facts in,
   sentences out, so that the tests can feed it any situation. */
import { n, sum, share } from './numbers.js';

const SHORT = 30;    // s of samples before a verdict means much
const FULL = 90;     // %, a processor, card or memory with nothing left to give
const who = (t) => `pessoa ${t.seat + 1}`;

// What in this PC was at its limit while things ran, if anything.
function tired({ now, history }) {
  const cards = history.map((h) => h.card).filter(Boolean), list = [];
  const cpu = history.length ? sum(history, 'cpu').mid : now.cpu.load, threeD = cards.length ? sum(cards, 'threeD').mid : now.card.threeD;
  if (cpu >= FULL) list.push(`o processador ficou em ${n(cpu)}%`);
  if (threeD >= FULL) list.push(`a placa de vídeo ficou em ${n(threeD)}% (limitar os FPS do jogo libera espaço)`);
  return list;
}

function aboutShowing(t, facts, add) {
  const s = t.samples, want = facts.share?.fps, captured = sum(s, 'captured'), sent = sum(s, 'sent'), last = s.at(-1);
  if (want && captured.mid < want * 0.85) {
    const why = tired(facts);
    add(`A captura da tela entregou ${n(captured.mid)} dos ${want} quadros por segundo. Eles faltam antes do envio, então não é a internet. ${why.length ? `Causa provável: ${why.join(' e ')}.` : 'O PC não estava no limite. Compare com os FPS do jogo: tela parada ou jogo abaixo disso também dão menos quadros.'}`);
  }
  if (captured.mid > 5 && sent.mid < captured.mid * 0.9) {
    const [cpu, net] = ['cpu', 'bandwidth'].map((k) => share(s, (x) => x.limit === k));
    add(`Dos ${n(captured.mid)} quadros capturados, só ${n(sent.mid)} saíram para a ${who(t)}. ${net > cpu ? 'A internet não deu conta: escolha uma qualidade menor.' : cpu ? 'Codificar o vídeo pesou demais: escolha uma qualidade menor.' : 'O motivo não aparece nas medidas.'}`);
  } else if (share(s, (x) => x.limit === 'bandwidth') > 25) add(`A internet limitou a imagem para a ${who(t)} em ${n(share(s, (x) => x.limit === 'bandwidth'))}% do tempo: ela perde nitidez.`);
  if (want && sum(s, 'work').mid > 900 / want) add(`Cada quadro levou ${n(sum(s, 'work').mid, 1)} ms para codificar, e a ${want} fps só há ${n(1000 / want, 1)} ms.`);
  if (last.card === false && /openh264|libvpx|libaom/i.test(last.by ?? '')) add('O vídeo está sendo codificado pelo processador, e não pela placa de vídeo: isso pesa nos jogos. Atualize o driver da placa.');
  aboutLine(t, add);
}

function aboutWatching(t, facts, add) {
  const s = t.samples, seconds = s.length * facts.every, still = sum(s, 'still').all, dropped = sum(s, 'dropped').all, shown = sum(s, 'shown');
  if (still > seconds * 0.02) add(`A tela da ${who(t)} ficou travada por ${n(still, 1)} s em ${n(seconds)} s.`);
  if (dropped > shown.mid * seconds * 0.05 && dropped > 20) add(`Este PC pulou ${n(dropped)} quadros da ${who(t)}: chegaram, mas não deu tempo de mostrar.`);
  aboutLine(t, add);
}

function aboutVoice(t, facts, add) {
  const s = t.samples;
  if (sum(s, 'patched').mid > 2) add(`${n(sum(s, 'patched').mid, 1)}% da voz da ${who(t)} chegou com falhas.`);
  if (sum(s, 'wait').mid > 200) add(`A voz da ${who(t)} está atrasada ${n(sum(s, 'wait').mid)} ms, para compensar uma internet irregular.`);
  if (!facts.tracks.some((x) => x.seat === t.seat && x.kind !== 'voice')) aboutLine(t, add);
}

function aboutLine(t, add) {
  const loss = sum(t.samples, 'loss').mid, ping = sum(t.samples, 'ping').mid;
  if (loss > 1) add(`${n(loss, 1)}% dos dados entre você e a ${who(t)} se perdem no caminho. Cabo no lugar do Wi-Fi costuma resolver.`);
  if (ping > 120) add(`Os dados demoram ${n(ping)} ms entre você e a ${who(t)}, ida e volta.`);
}

const ABOUT = { show: aboutShowing, watch: aboutWatching, voice: aboutVoice };

export function findings(facts) {
  const list = [], add = (text) => { if (!list.includes(text)) list.push(text); };
  const { now, tracks, network, attempts, voice, crashes, errors, repairs } = facts;
  for (const t of tracks) ABOUT[t.kind](t, facts, add);

  if (voice?.problem) add(`O microfone não abriu: ${voice.problem}`);
  else if (voice && !voice.silent && voice.open > 20 && voice.peak < 1e-5) add('O microfone está aberto, mas dele não vem som nenhum, nem chiado. Veja se é o microfone certo nos Ajustes, e se ele não está desligado no próprio aparelho.');

  if (network.kind === 'blocked') add('Esta internet não deixa a ligação direta sair. Desligue a VPN ou tente outra rede.');
  if (network.kind === 'hard') add('Esta internet dificulta a ligação direta: só funciona com quem tem a internet boa.');
  if (!network.broker) add('O servidor que apresenta as pessoas não respondeu: ninguém novo consegue se ligar.');
  const failed = attempts.filter((a) => a.state === 'failed'), alone = failed.filter((a) => !a.theirs);
  if (failed.length && !attempts.some((a) => a.state === 'open')) {
    add(`${failed.length === 1 ? 'A única tentativa de ligação falhou' : `As ${failed.length} tentativas de ligação falharam`}. ${alone.length === failed.length ? 'O outro PC não mandou nenhum caminho: pode ter fechado o VOID ou perdido a internet.' : 'Os dois PCs trocaram caminhos, mas nenhum passou. Veja o relatório do outro PC.'}`);
  }
  if (repairs) add(`A ligação caiu e precisou de conserto ${repairs === 1 ? 'uma vez' : `${repairs} vezes`} nos últimos 10 minutos.`);

  const used = 100 * (1 - now.memory.free / now.memory.total);
  if (used >= FULL) add(`A memória do PC está em ${n(used)}%: feche programas que não estiver usando.`);
  if (!tracks.length) for (const why of tired({ now, history: [] })) add(`Agora, ${why}.`);
  if (now.battery) add('O notebook está na bateria, e o Windows deixa o PC mais lento assim.');
  if (now.card.encoder && !now.card.encoder.startsWith('enabled')) add('O VOID não está podendo usar a placa de vídeo para codificar.');
  if (crashes.length) add(`Uma parte do VOID fechou sozinha ${crashes.length === 1 ? 'uma vez' : `${crashes.length} vezes`} desde que ele foi aberto.`);
  if (errors) add(`O VOID teve ${errors === 1 ? 'um erro interno' : `${errors} erros internos`}: veja em Acontecimentos.`);

  const longest = Math.max(0, ...tracks.map((t) => t.samples.length)) * facts.every;
  const limits = !tracks.length ? 'Nenhuma tela ou voz nos últimos 10 minutos: não dá para avaliar a transmissão.'
    : longest < SHORT ? `A medida tem só ${n(longest)} s. Copie de novo depois de uns 2 minutos, com o problema acontecendo.` : null;
  return { problems: list, limits };
}
