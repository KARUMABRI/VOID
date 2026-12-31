// Sound captured from other programs, turned into a track that can be sent.
const players = new Map(); // 'pc' | 'music' -> worklet
window.desktop.onPcm((name, bytes) => {
  const player = players.get(name);
  if (!player) return;
  const copy = bytes.slice().buffer;
  player.port.postMessage(copy, [copy]);
});

export async function openPcm(name, start, { volume = 1 } = {}) {
  const context = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
  await context.audioWorklet.addModule('pcm-worklet.js');
  const player = new AudioWorkletNode(context, 'pcm-player', { numberOfInputs: 0, outputChannelCount: [2] });
  const out = new MediaStreamAudioDestinationNode(context, { channelCount: 2 });
  player.connect(new GainNode(context, { gain: volume })).connect(out);
  players.set(name, player);
  const close = () => { if (players.get(name) === player) players.delete(name); context.close(); };
  await start().catch((e) => { close(); throw e; });
  const [track] = out.stream.getAudioTracks();
  track.contentHint = 'music';
  return { track, close };
}
