// What a group needs from time to time: read marks, its banner, and my own entry in it.
import { state, changed, onRender } from '../../state.js';
import { prefs } from '../../prefs.js';
import { nearby } from '../contact.js';
import { ownClips, find, askFor, isAsking } from '../clips.js';
import { profile, cleanName } from '../profile.js';
import { signMe, saveGroup } from '../group-data.js';
import { groups, chatOf, others, isOwner, inTurn, spread, isLooking, me } from './book.js';

/* ---------- reading ---------- */

onRender(() => {
  const g = chatOf(state.group);
  if (g?.unread && isLooking(g)) { g.unread = 0; saveGroup(g); changed(); }
});
addEventListener('focus', changed);

/* ---------- the banner: from whoever has it, the owner first ---------- */

const picturesOf = (g) => [g.info.banner?.still, prefs.autoplay === 'never' ? null : g.info.banner?.clip].filter(Boolean);
ownClips(() => [...groups.values()].flatMap((g) => [g.info.banner?.still, g.info.banner?.clip]).filter(Boolean));
async function fetchBanner(g, again = false) {
  for (const hash of picturesOf(g)) {
    if (isAsking(hash) || await find(hash) || isAsking(hash)) continue;
    const near = others(g).sort((a, b) => isOwner(g, b) - isOwner(g, a)).map(nearby).filter(Boolean);
    if (again) for (const c of near) c.without?.delete(hash);
    const c = near.find((x) => !x.without?.has(hash));
    if (c) askFor(c, hash);
  }
}
setInterval(() => groups.forEach((g) => fetchBanner(g)), 2000);
setInterval(() => groups.forEach((g) => fetchBanner(g, true)), 60000); // someone may have got it since

/* ---------- a new name, colour or sound ---------- */

const outdated = (g) => g.people[me].name !== cleanName(profile.name) || g.people[me].color !== profile.color || g.people[me].sound !== profile.sounds.group;
let refreshing = false;
onRender(() => {
  if (refreshing || ![...groups.values()].some(outdated)) return;
  refreshing = true;
  setTimeout(() => inTurn(async () => {
    refreshing = false;
    for (const g of groups.values()) {
      if (!outdated(g)) continue;
      g.people[me] = await signMe(g.id, profile, g.people[me]);
      saveGroup(g);
      spread(g, { t: 'g-people', list: [g.people[me]] });
    }
    changed();
  }), 1500);
});
