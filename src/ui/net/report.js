/* What happened in the latest attempts to connect, in words, so that people can
   send it to whoever is helping. No addresses, names or codes. */
const MOST = 30;
const attempts = [];

export function follow(conn, what) {
  const a = { at: new Date(), what, conn, pc: conn.peerConnection, started: performance.now(), end: null };
  attempts.push(a);
  if (attempts.length > MOST) attempts.shift();
  const finish = (text) => { a.end ??= `${text} (${((performance.now() - a.started) / 1000).toFixed(1).replace('.', ',')} s)`; };
  conn.on('open', () => finish('LIGOU'));
  conn.on('error', (e) => finish(`falhou: ${e.type}`));
  return finish;
}

const count = (t = {}) => `${t.host ?? 0} de casa, ${t.srflx ?? 0} de fora${t.relay ? `, ${t.relay} de passagem` : ''}`;
export function reportLines() {
  return attempts.map(({ at, what, pc, end }) => {
    return `${at.toLocaleTimeString('pt-BR')} ${what}: ${end ?? 'tentando'}; caminhos meus ${count(pc?.mine)}; do outro ${count(pc?.theirs)}; estado ${pc?.reached ?? '?'}`;
  });
}
export const forget = (conn) => { const i = attempts.findIndex((a) => a.conn === conn); if (i >= 0) attempts.splice(i, 1); };
