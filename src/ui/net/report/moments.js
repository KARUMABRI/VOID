// Writes down in the journal what the rest of the app does.
import { state, onRender } from '../../state.js';
import { whenJoined, whenGone, members } from '../contact.js';
import { whenEntered, beforeLeaving } from '../room.js';
import { whenTheirVoiceChanges } from '../voice.js';
import { reachable } from '../friends.js';
import { note } from './journal.js';

whenEntered(() => note(`entrei na sala${state.room.group ? ' de um grupo' : ''}, lugar ${state.room.seat + 1}`));
beforeLeaving(() => note('saí da sala'));
whenJoined((c) => { if (c.scope === 'room') note(`pessoa ${c.key + 1} entrou`); });
whenGone((c) => { if (c.scope === 'room') note(`pessoa ${c.key + 1} saiu`); });
whenTheirVoiceChanges((c) => note(`pessoa ${c.key + 1} ${c.voice ? 'entrou na voz' : 'saiu da voz'}`));
window.desktop.onAudioFailed((name) => note(name === 'pc' ? 'o som do PC parou de ser captado' : 'o som do Spotify parou de ser captado'));

// Things that have no event of their own: noticed when they change.
const WATCHED = {
  voice: [() => !!state.voice, (now) => (now ? 'entrei na voz' : 'saí da voz')],
  share: [() => state.share && `${state.share.quality}/${state.share.stream.id}`, () => (state.share ? `comecei a mostrar ${state.share.whole ? 'a tela inteira' : 'uma janela'} em ${state.share.height}p a ${state.share.fps} fps` : 'parei de mostrar a tela')],
  watching: [() => [...members.values()].filter((c) => c.in?.connected).map((c) => c.key + 1).join(', '), (now) => (now ? `assistindo: pessoa ${now}` : 'não estou assistindo a ninguém')],
  broker: [() => reachable(), (now) => (now ? 'servidor que apresenta: ligado' : 'servidor que apresenta: caiu')],
};
const known = {};
function compare() {
  for (const [key, [read, tell]] of Object.entries(WATCHED)) {
    const now = read() || null;
    if (now === (known[key] ?? null)) continue;
    known[key] = now;
    note(tell(now));
  }
}
onRender(compare);
setInterval(compare, 5000);
