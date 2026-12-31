// Voice chat controls: joining from the room, the buttons under my name, and
// "Voz" in the settings.
import { $, el, memo, icon } from '../util.js';
import { state, onRender } from '../state.js';
import { prefs, setPref, MUTE_KEYS } from '../prefs.js';
import { enterVoice, leaveVoice, isEntering, whenVoiceChanges, toggleMute, toggleDeaf, amSilent } from '../net/voice.js';
import { aim } from '../net/speaker.js';
import { openMic } from '../net/mic.js';
import { say } from './room.js';
import { go } from './shell.js';

/* ---------- in the room and under my name ---------- */

$('v-join').onclick = () => (state.voice ? leaveVoice() : enterVoice());
let told = null; // about a missing microphone, once each time I enter
whenVoiceChanges(() => {
  if (told === state.voice) return;
  told = state.voice;
  if (told?.mic.problem) say(`${told.mic.problem} Você só ouve.`);
});
$('v-mic').onclick = toggleMute;
$('v-deaf').onclick = toggleDeaf;

function toggle(button, off, name, title) {
  button.setAttribute('aria-pressed', off);
  button.title = button.ariaLabel = title;
  memo(button, [off], () => [icon(off ? `${name}-off` : name)]);
}

let key = null; // the shortcut Windows is watching for us
onRender(() => {
  const { voice } = state;
  $('v-mic').disabled = $('v-deaf').disabled = !voice;
  $('v-join').disabled = isEntering();
  $('voice-note').hidden = !prefs.autoVoice;
  $('v-join').textContent = voice ? 'Sair da voz' : isEntering() ? 'Abrindo o microfone…' : 'Entrar na voz';
  if (voice) {
    toggle($('v-mic'), amSilent(), 'mic', voice.mic.problem ? `${voice.mic.problem} Clique para tentar de novo.` : `${amSilent() ? 'Ligar' : 'Silenciar'} o microfone (${voice.mic.name})`);
    toggle($('v-deaf'), voice.deaf, 'phones', voice.deaf ? 'Voltar a ouvir' : 'Parar de ouvir todos');
  } else {
    toggle($('v-mic'), false, 'mic', 'Microfone: entre na voz da sala para usar');
    toggle($('v-deaf'), false, 'phones', 'Ouvir: entre na voz da sala para usar');
  }
  $('v-mic').classList.toggle('speaking', !!voice?.talking);
  const wanted = voice ? prefs.muteKey : '';
  if (key !== wanted) {
    key = wanted;
    window.desktop.muteKey(key).then((ok) => { if (key && !ok) say(`Outro programa já usa o atalho ${MUTE_KEYS[key]}. Escolha outro em Ajustes.`); });
  }
});
window.desktop.onMuteKey(toggleMute);

// The badge beside someone in the room.
export function voiceBadge(node, who) {
  const kind = !who ? '' : who.muted ? 'mic-off' : 'mic';
  node.title = { mic: 'Na voz', 'mic-off': 'Na voz, sem microfone' }[kind] ?? '';
  node.hidden = !kind;
  memo(node, [kind], () => (kind ? [icon(kind)] : []));
}

/* ---------- settings ---------- */

const HINT = 'A redução Forte tira até o teclado, mas abafa um pouco a voz; a Normal tira só ruídos contínuos, como ventilador. O teste grava 4 segundos e toca de volta, do jeito que seus amigos ouvem. Nada fica salvo.';
const NOISE = { off: 'Desligada', normal: 'Normal', strong: 'Forte' };
$('v-noise').append(...Object.entries(NOISE).map(([value, label]) => el('label', {},
  el('input', { type: 'radio', name: 'v-noise', value, onchange: () => setPref('noise', value) }), el('span', { textContent: label }))));
$('v-key').append(...Object.entries(MUTE_KEYS).map(([value, label]) => el('option', { value, textContent: label })));
$('v-key').onchange = () => setPref('muteKey', $('v-key').value);
for (const [id, name] of [['v-auto', 'autoVoice'], ['v-echo', 'echo'], ['v-gain', 'gain']]) $(id).onchange = () => setPref(name, $(id).checked);

// The same choice of microphone and of where to hear appears on the buttons under
// my name, as a list, and in the settings, as a select.
const pickers = [...document.querySelectorAll('[data-device]')], lists = [...document.querySelectorAll('[data-list]')];
for (const picker of pickers) picker.onchange = () => setPref(picker.dataset.device, picker.value);

let devices = { mic: [], speaker: [] }; // [{ id, name, detail }]
async function listDevices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  const found = (kind, chosen) => {
    const real = all.filter((d) => d.kind === kind && !['default', 'communications', ''].includes(d.deviceId));
    const usual = all.find((d) => d.kind === kind && d.deviceId === 'default')?.label.replace(/^.*? - /, ''); // Windows' own choice
    return [{ id: '', name: 'O mesmo do Windows', detail: usual }, ...real.map((d) => ({ id: d.deviceId, name: d.label || 'Sem nome' })),
      ...(chosen && !real.some((d) => d.deviceId === chosen) ? [{ id: chosen, name: 'Desligado do PC' }] : [])];
  };
  devices = { mic: found('audioinput', prefs.mic), speaker: found('audiooutput', prefs.speaker) };
  for (const picker of pickers) picker.replaceChildren(...devices[picker.dataset.device].map(({ id, name }) => el('option', { value: id, textContent: name })));
  for (const list of lists) {
    const kind = list.dataset.list;
    list.replaceChildren(...devices[kind].map(({ id, name, detail }) => el('label', {},
      el('input', { type: 'radio', name: `device-${kind}`, value: id, onchange: () => setPref(kind, id) }),
      el('span', {}, name, ...(detail ? [el('small', { textContent: detail })] : [])), icon('check'))));
  }
  showChosen();
}
function showChosen() {
  for (const picker of pickers) if (picker.value !== prefs[picker.dataset.device]) picker.value = prefs[picker.dataset.device];
  for (const list of lists) for (const input of list.querySelectorAll('input')) input.checked = input.value === prefs[list.dataset.list];
}
onRender(showChosen);
navigator.mediaDevices.addEventListener('devicechange', listDevices);
for (const [button, arrow, menu] of [['v-mic', 'v-mic-pick', 'mic-menu'], ['v-deaf', 'v-deaf-pick', 'phones-menu']]) {
  $(menu).addEventListener('toggle', (e) => { if (e.newState === 'open') listDevices(); });
  $(button).oncontextmenu = (e) => { e.preventDefault(); $(menu).togglePopover({ source: $(arrow) }); }; // the right button opens it too
}
for (const button of document.querySelectorAll('.v-all')) button.onclick = () => { button.closest('.menu').hidePopover(); go('settings', () => $('v-in').closest('.group').scrollIntoView()); };

// Records a few seconds and plays them back, exactly as friends would hear them.
const RECORD = 4000;
let testing = false;
async function tryMic() {
  if (testing) return;
  testing = true;
  const button = $('v-test'), bar = $('v-level');
  const mic = await openMic();
  let meter = null;
  try {
    if (mic.problem) { $('v-hint').textContent = mic.problem; return; }
    const parts = [], recorder = new MediaRecorder(new MediaStream([mic.track]), { audioBitsPerSecond: 64000 });
    recorder.ondataavailable = ({ data }) => parts.push(data);
    const done = new Promise((r) => { recorder.onstop = r; });
    meter = setInterval(() => { bar.style.scale = `${Math.min(1, Math.sqrt(mic.level()) * 1.8)} 1`; }, 60);
    button.textContent = 'Fale alguma coisa…';
    recorder.start();
    await new Promise((r) => { setTimeout(r, RECORD); });
    recorder.stop();
    await done;
    button.textContent = 'Ouvindo você…';
    const sound = new Audio(URL.createObjectURL(new Blob(parts, { type: recorder.mimeType })));
    await aim(sound);
    await sound.play();
    await new Promise((r) => { sound.onended = sound.onerror = r; });
    URL.revokeObjectURL(sound.src);
  } catch (e) { console.warn('test', e); $('v-hint').textContent = 'Não consegui testar o microfone.'; }
  finally {
    clearInterval(meter);
    bar.style.scale = '0 1';
    mic.close();
    button.textContent = 'Testar microfone';
    testing = false;
  }
}
$('v-test').onclick = tryMic;

let listed = false;
onRender(() => {
  if (state.view !== 'settings') { listed = false; return; }
  if (!listed) { listed = true; $('v-hint').textContent = HINT; listDevices(); }
  for (const input of $('v-noise').querySelectorAll('input')) input.checked = prefs.noise === input.value;
  $('v-auto').checked = prefs.autoVoice;
  $('v-echo').checked = prefs.echo;
  $('v-gain').checked = prefs.gain;
  $('v-key').value = prefs.muteKey;
});
