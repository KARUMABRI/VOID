// Editing my own profile. Everything saves by itself.
import { $, memo } from '../util.js';
import { changed, onRender } from '../state.js';
import { profile, publish, setImage, setWeb, cleanStyle, textPart, gamePart, IMAGES } from '../net/profile.js';
import { allLooks, card } from './person.js';
import { fitted } from '../net/clips.js';
import { pickMoving } from './gifs.js';
import { fit } from './fit.js';

const say = (text) => { $('p-status').textContent = text; };
const saved = (ok) => say(ok ? 'Salvo' : 'Não consegui salvar neste PC. Tente uma imagem menor.');

const failed = (e) => { console.warn('image', e); say('Não consegui abrir esse arquivo. Use JPG, PNG, WebP, GIF, MP4 ou WebM.'); };

const busy = (on) => { for (const kind of Object.keys(IMAGES)) $(`${kind}-pick`).disabled = $(`${kind}-clear`).disabled = on; };

for (const kind of Object.keys(IMAGES)) {
  const input = $(`${kind}-file`);
  $(`${kind}-pick`).onclick = () => pickMoving(kind, { onGif: (url) => fit(kind, url).then((box) => { if (box) saved(setWeb(kind, fitted(url, box))); }).catch(failed), onFile: () => input.click() });
  $(`${kind}-clear`).onclick = async () => saved(await setImage(kind, null));
  input.onchange = async () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    try {
      const box = await fit(kind, file);
      if (!box) return;
      busy(true);
      say('Preparando…');
      saved(await setImage(kind, file, (done) => say(`Preparando… ${Math.round(done * 100)}%`), box));
    } catch (e) { failed(e); }
    busy(false);
  };
}

let typing = null;
function edited() {
  profile.name = $('p-name').value.trim() || profile.name;
  profile.bio = $('p-bio').value.trim();
  profile.color = $('p-color').value;
  profile.style = cleanStyle({ color2: $('p-two').checked ? $('p-color2').value : null, frame: $('p-frame').value, shape: $('p-shape').value, tint: $('p-tint').checked });
  $('p-color2').hidden = !$('p-two').checked;
  changed();
  clearTimeout(typing);
  typing = setTimeout(() => saved(publish(textPart())), 400);
}
for (const id of ['p-name', 'p-bio', 'p-color', 'p-color2', 'p-two', 'p-frame', 'p-shape', 'p-tint']) $(id).oninput = edited;
$('p-game').onchange = () => { profile.showGame = $('p-game').checked; saved(publish(gamePart())); };

$('p-bio').value = profile.bio;
$('p-color').value = profile.color;
$('p-color2').value = profile.style.color2 ?? '#c9a45c';
$('p-color2').hidden = !profile.style.color2;
$('p-two').checked = !!profile.style.color2;
$('p-frame').value = profile.style.frame;
$('p-shape').value = profile.style.shape;
$('p-tint').checked = profile.style.tint;
$('p-game').checked = profile.showGame;
onRender(() => {
  if (document.activeElement !== $('p-name')) $('p-name').value = profile.name;
  memo($('my-card'), allLooks(profile).concat(profile.showGame), () => card(profile));
  for (const kind of Object.keys(IMAGES)) $(`${kind}-clear`).hidden = !profile[kind] && !profile.clips[kind];
});
