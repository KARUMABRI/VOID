// Editing my own profile. Everything saves by itself.
import { $, memo } from '../util.js';
import { changed, onRender } from '../state.js';
import { profile, publish, setImage, textPart, gamePart, IMAGES } from '../net/profile.js';
import { allLooks, card } from './person.js';

const say = (text) => { $('p-status').textContent = text; };
const saved = (ok) => say(ok ? 'Salvo' : 'Não consegui salvar neste PC. Tente uma imagem menor.');

for (const kind of Object.keys(IMAGES)) {
  const input = $(`${kind}-file`);
  $(`${kind}-pick`).onclick = () => input.click();
  $(`${kind}-clear`).onclick = async () => saved(await setImage(kind, null));
  input.onchange = async () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    try { saved(await setImage(kind, file)); } catch (e) {
      console.warn('image', e);
      say('Não consegui abrir essa imagem. Use JPG, PNG, WebP ou GIF.');
    }
  };
}

let typing = null;
function edited() {
  profile.name = $('p-name').value.trim() || profile.name;
  profile.bio = $('p-bio').value.trim();
  profile.color = $('p-color').value;
  changed();
  clearTimeout(typing);
  typing = setTimeout(() => saved(publish(textPart())), 400);
}
for (const id of ['p-name', 'p-bio', 'p-color']) $(id).oninput = edited;
$('p-game').onchange = () => { profile.showGame = $('p-game').checked; saved(publish(gamePart())); };

$('p-bio').value = profile.bio;
$('p-color').value = profile.color;
$('p-game').checked = profile.showGame;
onRender(() => {
  if (document.activeElement !== $('p-name')) $('p-name').value = profile.name;
  memo($('my-card'), allLooks(profile).concat(profile.showGame), () => card(profile));
  for (const kind of Object.keys(IMAGES)) $(`${kind}-clear`).hidden = !profile[kind];
});
