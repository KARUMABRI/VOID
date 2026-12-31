/* My microphone, cleaned up before it goes out. Chromium takes care of echo and
   loudness. "Strong" noise reduction is GTCRN, a small neural network that also
   takes out keyboards; it runs here, nothing leaves the PC. It keeps only the
   voice band, up to 8 kHz. (RNNoise let three times more typing through.) */
import { prefs } from '../prefs.js';

const LIBRARY = new URL('../../../node_modules/@sapphi-red/web-noise-suppressor/dist/', import.meta.url);
let network = null; // read from disk once
const loadNetwork = () => (network ??= fetch(new URL('gtcrn.wasm', LIBRARY)).then((r) => r.arrayBuffer()));

const PROBLEMS = {
  NotAllowedError: 'O Windows não deixou usar o microfone. Veja em Configurações, Privacidade, Microfone.',
  NotFoundError: 'Não achei nenhum microfone neste PC.',
  NotReadableError: 'Outro programa está usando o microfone sozinho.',
};

// Without a microphone it still opens, silent, so that one can at least listen.
export async function openMic(onLost = () => {}) {
  const ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  const out = new MediaStreamAudioDestinationNode(ctx, { channelCount: 1 });
  const meter = new AnalyserNode(ctx, { fftSize: 1024 });
  const wave = new Float32Array(meter.fftSize);
  const loudness = (from) => { from.getFloatTimeDomainData(wave); return Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length); };
  const raw = new AnalyserNode(ctx, { fftSize: 1024 }); // before the cleaning: even a quiet room is not zero
  let [track] = out.stream.getAudioTracks(), stream = null, problem = null, noise = prefs.noise;
  try {
    let clean = null;
    if (noise === 'strong') {
      try {
        const [wasmBinary] = await Promise.all([loadNetwork(), ctx.audioWorklet.addModule(new URL('gtcrn/workletProcessor.js', LIBRARY))]);
        clean = new AudioWorkletNode(ctx, '@sapphi-red/web-noise-suppressor/gtcrn', { channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1], processorOptions: { maxChannels: 1, wasmBinary } });
      } catch (e) { console.warn('noise', e); noise = 'normal'; }
    }
    const open = (device) => navigator.mediaDevices.getUserMedia({
      audio: { ...device, channelCount: 1, echoCancellation: prefs.echo, autoGainControl: prefs.gain, noiseSuppression: noise === 'normal' },
    });
    // "exact", because Chromium takes "ideal" as a hint and stays on the default one.
    stream = await (prefs.mic ? open({ deviceId: { exact: prefs.mic } }).catch((e) => {
      if (!['OverconstrainedError', 'NotFoundError'].includes(e.name)) throw e;
      return open(); // the chosen one is unplugged: use the default until it is back
    }) : open());
    const source = new MediaStreamAudioSourceNode(ctx, { mediaStream: stream });
    if (clean) source.connect(clean).connect(out);
    else [track] = stream.getAudioTracks();
    (clean ?? source).connect(meter);
    source.connect(raw);
    stream.getAudioTracks()[0].onended = onLost; // unplugged
  } catch (e) {
    console.warn('microphone', e.name);
    problem = PROBLEMS[e.name] ?? 'Não consegui abrir o microfone.';
  }
  track.contentHint = 'speech';
  return {
    track, problem, noise, name: stream?.getAudioTracks()[0].label ?? '',
    level: () => loudness(meter), // 0 to 1
    rawLevel: () => loudness(raw),
    close() {
      stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
      track.stop();
      if (ctx.state !== 'closed') ctx.close();
    },
  };
}
