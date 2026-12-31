/* What happened lately, in words, for the report: attempts to connect, and
   moments worth knowing about. People are seat numbers: no addresses, names,
   codes or titles ever get in here. */
const ATTEMPTS = 30, MOMENTS = 60;
const attempts = [], moments = [];
const clock = (at) => new Date(at).toLocaleTimeString('pt-BR');

/* ---------- attempts to connect ---------- */

export function follow(conn, what) {
  const a = { at: Date.now(), what, conn, pc: conn.peerConnection, started: performance.now(), end: null, state: 'tentando' };
  attempts.push(a);
  if (attempts.length > ATTEMPTS) attempts.shift();
  const finish = (text, how = 'failed') => {
    if (a.end) return;
    a.state = how;
    a.end = `${text} (${((performance.now() - a.started) / 1000).toFixed(1).replace('.', ',')} s)`;
  };
  conn.on('open', () => finish('LIGOU', 'open'));
  conn.on('error', (e) => finish(`falhou: ${e.type}`));
  return finish;
}
export const forget = (conn) => { const i = attempts.findIndex((a) => a.conn === conn); if (i >= 0) attempts.splice(i, 1); };

const count = (t = {}) => `${t.host ?? 0} de casa, ${t.srflx ?? 0} de fora${t.relay ? `, ${t.relay} de passagem` : ''}`;
export function reportLines() {
  return attempts.map(({ at, what, pc, end }) => `${clock(at)} ${what}: ${end ?? 'tentando'}; caminhos meus ${count(pc?.mine)}; do outro ${count(pc?.theirs)}; estado ${pc?.reached ?? '?'}`);
}
export const outcomes = () => attempts.map(({ state, pc }) => ({ state, theirs: Object.values(pc?.theirs ?? {}).reduce((a, b) => a + b, 0) }));

/* ---------- moments ---------- */

// The same thing over and over takes one line.
export function note(text, kind = null) {
  const last = moments.at(-1), now = Date.now();
  if (last?.text === text) { last.times++; last.until = now; return; }
  moments.push({ at: now, until: now, text, kind, times: 1 });
  if (moments.length > MOMENTS) moments.shift();
}
export const happened = () => moments.map((m) => `${clock(m.at)} ${m.text}${m.times > 1 ? ` (${m.times} vezes, a última às ${clock(m.until)})` : ''}`);
export const repairsSince = (at) => moments.filter((m) => m.kind === 'repair' && m.until >= at).reduce((sum, m) => sum + m.times, 0);

// Errors: what kind, and where in the app. Their messages may quote something private.
const where = (e) => /\/([\w-]+\.js):(\d+)/.exec(e?.stack ?? '')?.slice(1).join(':');
let errors = 0;
export const errorCount = () => errors;
function noteError(e, fallback) {
  errors++;
  note(`erro no app: ${/^\w{1,40}$/.test(e?.name) ? e.name : 'desconhecido'}${where(e) ?? fallback ? ` em ${where(e) ?? fallback}` : ''}`);
}
addEventListener('error', (e) => { if (e.error || e.lineno) noteError(e.error, e.filename && `${e.filename.split('/').at(-1)}:${e.lineno}`); });
addEventListener('unhandledrejection', (e) => noteError(e.reason));
// What went wrong and was dealt with is logged as console.warn(what, error) all over the app.
const warn = console.warn.bind(console);
console.warn = (what, ...more) => {
  warn(what, ...more);
  if (!/^[a-z][a-z -]{1,30}$/.test(what)) return;
  const e = more.find((x) => x instanceof Error || x instanceof DOMException);
  note(`falha contornada: ${what}${e ? ` (${e.name}${where(e) ? ` em ${where(e)}` : ''})` : ''}`);
};
document.addEventListener('visibilitychange', () => note(document.hidden ? 'janela escondida ou minimizada' : 'janela à vista'));
