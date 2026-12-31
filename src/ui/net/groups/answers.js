// What members of a group say to each other, and what I answer.
import { changed } from '../../state.js';
import { online, nearby, whenJoined, whenGone } from '../contact.js';
import { circle, friends, isFriend } from '../friends.js';
import { profile, textPart, imageParts } from '../profile.js';
import { PEOPLE, KEEP, cleanTitle, signMe, checkInfo, lacksFile, lockOf, proofOf, saveGroup } from '../group-data.js';
import { groups, chatOf, past, here, joining, isIn, isOut, peopleOf, others, removal, roomOf, tell, inTurn, inParts, bare, news, spread, hadIt, isLooking, me, KEY } from './book.js';
import { takePeople, takeInfo, takeMessages, takeFelt, isKept, place } from './take.js';

/* ---------- meeting ---------- */

const greeted = new WeakMap(); // contact -> groups already compared with them
async function greet(g, c) {
  const done = greeted.get(c) ?? greeted.set(c, new Set()).get(c);
  if (done.has(g.id)) return;
  done.add(g.id);
  c.send(await hello(g));
}
// Only once they have said hello: before that, they may not know I'm in.
function introduce(c) {
  if (c?.scope !== 'mate' || c.introduced) return;
  c.introduced = true;
  for (const part of [textPart(), ...imageParts('avatar'), ...imageParts('banner')]) c.send(part);
}
const hello = async (g) => ({
  t: 'g-hi', g: g.id, rev: g.info.rev, me: bare(g.people[me]), proof: await proofOf(g, me), room: roomOf(g, me),
  who: Object.fromEntries(Object.values(g.people).slice(-100).map((p) => [p.code, p.at])),
  have: g.messages.filter((m) => !lacksFile(m)).map((m) => m.id), from: g.messages.length < KEEP ? 0 : g.messages[0].at,
});

whenJoined((c) => {
  if (c.scope === 'room') return;
  if (c.scope === 'mate') c.send({ t: 'mate', asking: friends.has(c.key) });
  inTurn(async () => {
    if (joining.has(c.key)) c.send({ t: 'g-join', key: joining.get(c.key).key });
    for (const g of groups.values()) if (isIn(g, c.key)) await greet(g, c);
  });
});
whenGone((c) => {
  if (c.scope !== 'room') for (const g of groups.values()) here.delete(`${g.id}/${c.key}`);
});

/* ---------- what the others say ---------- */

// What someone with these messages is missing.
export const handOver = (g, have, from) => {
  const known = new Set(have);
  return [...inParts('g-msgs', g.messages.filter((x) => !known.has(x.id) && !(x.at < from))), ...inParts('g-felt', Object.values(g.felt))].map((part) => ({ ...part, g: g.id }));
};
const talking = (code, m) => { const g = chatOf(m.g); return g && isIn(g, code) && (!g.dm || isFriend(code)) ? g : null; };

const answers = {
  // Someone with an invitation.
  'g-join'(code, m, { reply }) {
    const g = [...groups.values()].find((x) => x.key === m.key);
    const no = (why) => reply({ t: 'g-no', key: m.key, why });
    if (!g) return no('gone');
    if (isOut(g.info, code)) return no('removed');
    if (!isIn(g, code) && peopleOf(g).length >= PEOPLE) return no('full');
    return reply({ ...news(g), t: 'g-welcome' });
  },
  'g-no'(code, m) {
    const j = joining.get(code);
    if (j?.key === m.key) j.end(['removed', 'full'].includes(m.why) ? m.why : 'gone');
  },
  async 'g-welcome'(code, m, { reply }) {
    const j = joining.get(code);
    if (!j || j.key !== m.key) return;
    const info = await checkInfo(m.info);
    if (!info || info.gone || isOut(info, me) || info.lock !== await lockOf(m.key)) { j.end('gone'); return; }
    const known = groups.get(info.id), was = known ?? past.get(info.id);
    if (was && was.info.owner !== info.owner) { j.end('gone'); return; }
    if (known) { await takeInfo(known, info, m.key); j.end('already', known); return; }
    const g = { id: info.id, key: m.key, info, people: was?.people ?? {}, messages: [], felt: {}, unread: 0, quiet: false };
    g.people[me] = await signMe(g.id, profile, g.people[me], { after: removal(info, me)?.at });
    past.delete(g.id);
    groups.set(g.id, g);
    saveGroup(g);
    if (nearby(code)) await greet(g, nearby(code)); else reply(await hello(g));
    j.end('ok', g);
    tell('entered', g);
    changed();
  },

  // Someone comparing their copy with mine.
  async 'g-hi'(code, m, { reply, admit }) {
    const left = past.get(m.g), g = groups.get(m.g);
    if (left) reply({ g: left.id, ...(left.info.gone ? news(left, null) : { t: 'g-people', list: [bare(left.people[me])] }) });
    if (!g) return;
    if (isOut(g.info, code)) { reply({ ...news(g, null), g: g.id }); return; }
    if (!isIn(g, code) && (m.me?.code !== code || m.proof !== await proofOf(g, code))) {
      if (m.rev > g.info.rev) reply({ t: 'g-old', g: g.id, rev: g.info.rev }); // perhaps my key is the old one
      return;
    }
    const fresh = m.me?.code === code ? await takePeople(g, [m.me]) : [];
    if (!isIn(g, code)) return;
    admit();
    place(g, code, m.room);
    spread(g, inParts('g-people', fresh), [code]);
    if (nearby(code)) await greet(g, nearby(code));
    introduce(nearby(code));
    if (m.rev < g.info.rev) reply({ ...news(g), g: g.id });
    const missing = [
      ...inParts('g-people', Object.values(g.people).filter((p) => p.code !== code && !(m.who?.[p.code] >= p.at)).map(bare)),
      ...handOver(g, Array.isArray(m.have) ? m.have : [], m.from),
    ];
    for (const part of missing) reply({ ...part, g: g.id });
  },
  async 'g-old'(code, m, { reply }) {
    const g = groups.get(m.g);
    if (!g || !isIn(g, code) || !(g.info.rev > m.rev)) return;
    reply({ ...news(g), g: g.id });
    reply(await hello(g));
  },

  async 'g-info'(code, m) {
    const g = groups.get(m.g), info = g && await checkInfo(m.info);
    if (!info || info.id !== g.id) return;
    const told = others(g).filter(nearby); // before a farewell empties the group
    if (!await takeInfo(g, info, m.key)) return;
    if (groups.has(g.id)) spread(g, news(g), hadIt(m, code));
    else if (info.gone) for (const c of told) if (!hadIt(m, code).includes(c)) nearby(c)?.send({ ...news(g, null), g: g.id, had: [...told, me] });
  },
  async 'g-people'(code, m) {
    const g = groups.get(m.g);
    if (g && isIn(g, code)) spread(g, inParts('g-people', await takePeople(g, m.list)), hadIt(m, code));
  },
  async 'g-felt'(code, m) {
    const g = talking(code, m);
    if (g) spread(g, inParts('g-felt', await takeFelt(g, m.list)), hadIt(m, code));
  },
  async 'g-msgs'(code, m, { reply }) {
    const g = talking(code, m);
    if (!g) return;
    const fresh = await takeMessages(g, m.list);
    if (g.dm) reply({ t: 'g-got', g: g.id, ids: (Array.isArray(m.list) ? m.list : []).map((x) => x?.id).filter((id) => isKept(g, id)) });
    spread(g, inParts('g-msgs', fresh), hadIt(m, code));
    const unseen = fresh.filter((x) => x.by !== me);
    if (!unseen.length || isLooking(g)) return;
    g.unread += unseen.length;
    changed();
    tell('messages', g, unseen);
  },
  'g-in'(code, m) {
    const g = groups.get(m.g);
    if (g && isIn(g, code)) place(g, code, m.room);
  },
  'g-invite'(code, m) {
    const c = online.get(code), name = cleanTitle(m.name);
    if (!c || !name || !KEY.test(m.key) || [...groups.values()].some((g) => g.key === m.key)) return;
    tell('invite', null, { from: c, name, key: m.key });
  },
};
export const onChatMessage = (type, fn) => { answers[type] = fn; };
circle.message = (code, m, how) => (Object.hasOwn(answers, m.t) ? inTurn(() => answers[m.t](code, m, how)) : undefined);
