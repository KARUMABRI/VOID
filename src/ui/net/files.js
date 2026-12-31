/* Files go over their own direct Link. Offer -> the friend accepts -> chunks,
   with the receiver confirming what it has written so a slow disk never piles
   data up in memory. */
import { hex, cleanFileName } from '../util.js';
import { changed } from '../state.js';
import { Link } from './link.js';
import { handle, whenGone } from './contact.js';

const CHUNK = 64 * 1024;
export const BLOCK = 1024 * 1024;       // read from and written to disk in these
const IN_FLIGHT = 16 * BLOCK;    // sent but not yet confirmed
const TOO_FAST = 4 * IN_FLIGHT;  // more than this waiting for the disk: they aren't listening to us
const MAX_OFFERS = 20;           // waiting offers accepted from one friend
const OPEN_WITHIN = 25000;
const { desktop } = window;

/* Both sides work the same blocks into one SHA-256 chain. The sender ends with
   its result, and the receiver only keeps a file that gives the same one. */
export const SUM_START = new Uint8Array(32);
export async function chain(sum, block) {
  const both = new Uint8Array(64);
  both.set(sum);
  both.set(new Uint8Array(await crypto.subtle.digest('SHA-256', block)), 32);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', both));
}

// id -> { id, c, who, dir: 'in' | 'out', name, size, state, bytes, note, saved }
// Those of a group also have { quiet: true, hash } and don't show in the strip.
// state: offer -> connecting -> active -> done | failed
export const transfers = new Map();
const running = (x) => x.state === 'connecting' || x.state === 'active';

const offers = [];
export const onOffer = (fn) => offers.push(fn);

function create(id, c, dir, name, size, more = {}) {
  const x = { id, c, who: c.name, dir, name, size, state: 'offer', bytes: 0, note: '', ...more };
  transfers.set(id, x);
  changed();
  return x;
}

/* ---------- sending ---------- */

export function sendFiles(c, files) {
  for (const file of files) {
    const x = create(crypto.randomUUID(), c, 'out', file.name, file.size);
    x.read = (at, n) => file.slice(at, at + n).arrayBuffer();
    if (c.files) c.send({ t: 'file', id: x.id, name: file.name, size: file.size, sum: true });
    else end(x, 'failed', `${c.name} precisa atualizar o app para receber arquivos.`);
  }
}

async function startSending(x) {
  setState(x, 'connecting');
  const link = connect(x);
  const dc = link.pc.createDataChannel('file');
  dc.binaryType = 'arraybuffer';
  dc.bufferedAmountLowThreshold = BLOCK;
  dc.onopen = () => pump(x, dc).catch((e) => {
    console.warn('send file', e);
    if (running(x)) cancel(x, 'Não consegui ler o arquivo. Se for uma pasta, compacte em ZIP antes.');
  });
  dc.onmessage = ({ data }) => { // the receiver reports bytes safely written, then "done"
    if (data === 'done') { end(x, 'done', 'Enviado'); return; }
    const n = Number(data);
    if (Number.isFinite(n)) { progress(x, Math.min(x.size, n)); x.wake?.(); }
  };
  dc.onclose = () => lost(x);
  await link.offer();
}

async function pump(x, dc) {
  setState(x, 'active');
  let sum = SUM_START;
  const mustWait = (sent) => x.state === 'active' && (dc.bufferedAmount > 4 * BLOCK || sent - x.bytes > IN_FLIGHT);
  dc.onbufferedamountlow = () => x.wake?.();
  for (let at = 0; at < x.size;) {
    const block = await x.read(at, BLOCK);
    if (!block.byteLength) throw new Error('file changed');
    sum = await chain(sum, block);
    for (let i = 0; i < block.byteLength; i += CHUNK) {
      while (mustWait(at + i)) await new Promise((r) => { x.wake = r; });
      if (x.state !== 'active') return;
      dc.send(block.slice(i, i + CHUNK));
    }
    at += block.byteLength;
  }
  if (x.state === 'active') dc.send(`sum ${hex(sum)}`);
}

/* ---------- receiving ---------- */

export const accept = (x) => receive(x, { t: 'file-ok', id: x.id });
async function receive(x, ask) {
  setState(x, 'connecting');
  try {
    if (await desktop.fileOpen(x.id, x.name, x.size, !!x.hash) === 'full') { cancel(x, 'Não há espaço suficiente no disco.'); return; }
  } catch (e) {
    console.warn('open file', e);
    cancel(x, 'Não consegui criar o arquivo em Downloads.');
    return;
  }
  if (x.state !== 'connecting') { desktop.fileDiscard(x.id); return; } // cancelled meanwhile
  connect(x).pc.ondatachannel = ({ channel }) => { if (x.state === 'connecting') receiveInto(x, channel); else channel.close(); }; // one is enough
  x.c.send(ask);
}

/* ---------- files of a group: whoever needs one asks someone who has it ---------- */

// `result` resolves to 'done' or 'failed'.
export function fetchStored(c, { hash, name, size }) {
  const x = create(crypto.randomUUID(), c, 'in', name, size, { quiet: true, hash });
  x.result = new Promise((r) => { x.settle = r; });
  receive(x, { t: 'file-want', id: x.id, hash });
  return x;
}
export function sendStored(c, id, hash, size) {
  if (transfers.has(id)) return;
  startSending(create(id, c, 'out', '', size, { quiet: true, hash, read: (at, n) => desktop.storeRead(hash, at, n) })).catch((e) => console.warn('lend', e));
}
export const lending = (c) => [...transfers.values()].filter((x) => x.quiet && x.c === c && x.dir === 'out').length;

function receiveInto(x, dc) {
  dc.binaryType = 'arraybuffer';
  setState(x, 'active');
  let got = 0, held = [], heldBytes = 0, disk = Promise.resolve(), sum = SUM_START, tellSum;
  const theirSum = x.hash ? Promise.resolve(x.hash) : x.checked ? new Promise((r) => { tellSum = r; }) : null; // older versions don't send one
  const fail = (e) => { console.warn('write file', e); if (running(x)) cancel(x, 'Não consegui gravar o arquivo no disco.'); };

  const writeHeld = () => {
    const block = new Uint8Array(heldBytes);
    let at = 0;
    for (const part of held) { block.set(part, at); at += part.length; }
    held = [];
    heldBytes = 0;
    disk = disk.then(async () => {
      if (x.state !== 'active') return;
      sum = await chain(sum, block);
      await desktop.fileWrite(x.id, block);
      progress(x, x.bytes + block.length);
      if (x.state === 'active') dc.send(String(x.bytes));
    });
    disk.catch(fail);
  };
  const finish = () => disk.then(async () => {
    if (theirSum && await theirSum !== hex(sum)) { if (running(x)) cancel(x, 'O arquivo chegou diferente do original e foi apagado. Peça de novo.'); return; }
    if (x.state !== 'active') return;
    x.saved = await desktop.fileFinish(x.id, x.hash);
    dc.send('done');
    end(x, 'done', x.checked ? 'Conferido e salvo em Downloads\\VOID' : 'Salvo em Downloads\\VOID', 1000);
  }).catch(fail);

  dc.onmessage = ({ data }) => {
    if (typeof data === 'string' && data.startsWith('sum ')) { tellSum?.(data.slice(4)); return; }
    if (x.state !== 'active' || !(data instanceof ArrayBuffer)) return;
    got += data.byteLength;
    if (got > x.size || got - x.bytes > TOO_FAST) { fail(new Error('too much data')); return; }
    held.push(new Uint8Array(data));
    heldBytes += data.byteLength;
    if (heldBytes >= BLOCK || got === x.size) writeHeld();
    if (got === x.size) finish();
  };
  dc.onclose = () => lost(x);
  if (x.size === 0) finish();
}

/* ---------- shared ---------- */

function connect(x) {
  x.link = new Link(x.id, {
    canRepair: () => x.c.version >= 2,
    sendSdp: (type, sdp) => x.c.send({ t: 'file-sdp', id: x.id, type, sdp }),
    sendIce: (candidate) => x.c.send({ t: 'file-ice', id: x.id, c: candidate }),
    onLost: () => lost(x),
  });
  x.timer = setTimeout(() => { if (x.state === 'connecting') cancel(x, 'A conexão direta não abriu. Tente de novo.'); }, OPEN_WITHIN);
  return x.link;
}

function setState(x, value) {
  x.state = value;
  if (value === 'active') x.started = Date.now();
  changed();
}

function progress(x, bytes) {
  x.bytes = bytes;
  const now = Date.now();
  if (now - (x.shownAt || 0) < 200) return;
  x.shownAt = now;
  changed();
}

// The receiver lingers a moment so its last message ("done") gets out.
function end(x, value, note, linger = 0) {
  if (x.state === 'done' || x.state === 'failed') return;
  x.note = note;
  setState(x, value);
  clearTimeout(x.timer);
  x.wake?.();
  if (value === 'failed' && x.dir === 'in') desktop.fileDiscard(x.id);
  const { link } = x;
  if (link) setTimeout(() => link.close(), linger);
  x.read = null;
  if (x.quiet) { transfers.delete(x.id); x.settle?.(value); }
}

export function cancel(x, note) {
  x.c.send({ t: 'file-no', id: x.id });
  end(x, 'failed', note);
}
const lost = (x) => { if (running(x)) end(x, 'failed', 'A conexão caiu antes de terminar.'); };

export function dismiss(x) {
  transfers.delete(x.id);
  changed();
}

whenGone((c) => {
  for (const x of transfers.values()) if (x.c === c) end(x, 'failed', `${x.who} saiu.`);
});

/* ---------- messages ---------- */

const about = (type, fn) => handle(type, (c, m) => {
  const x = transfers.get(m.id);
  return x?.c === c ? fn(x, m) : undefined;
});

handle('file', (c, m) => {
  const waiting = [...transfers.values()].filter((x) => x.c === c && x.dir === 'in' && x.state === 'offer').length;
  if (typeof m.id !== 'string' || !/^[0-9a-f-]{36}$/.test(m.id) || transfers.has(m.id)) return;
  if (!Number.isSafeInteger(m.size) || m.size < 0 || waiting >= MAX_OFFERS) return;
  const x = create(m.id, c, 'in', cleanFileName(m.name), m.size);
  x.checked = m.sum === true;
  offers.forEach((fn) => fn(x));
}, ['room', 'friend']);
about('file-ok', (x) => (x.dir === 'out' && x.state === 'offer' ? startSending(x) : undefined));
about('file-no', (x) => end(x, 'failed', x.state === 'offer' && x.dir === 'out' ? `${x.who} recusou` : `${x.who} cancelou`));
about('file-sdp', (x, m) => {
  if (m.type === 'offer' && x.dir === 'in') return x.link?.takeOffer(m.sdp);
  if (m.type === 'answer' && x.dir === 'out') return x.link?.takeAnswer(m.sdp);
  return undefined;
});
about('file-ice', (x, m) => x.link?.takeIce(m.c));
