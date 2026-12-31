// Used on GitHub: clicks the update button of an open VOID once it is ready.
// node test/click-update.js <debugging port> [seconds to wait]
const [port, seconds = 60] = process.argv.slice(2).map(Number);
// The app closes at once, so it answers before clicking.
const CLICK = "(() => { const b = document.getElementById('update'); if (b.className !== 'ready') return b.className; setTimeout(() => b.click(), 300); return 'clicou'; })()";
(async () => {
  let state = 'sem janela';
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 1000))) {
    const pages = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []);
    const page = pages.find((p) => p.type === 'page' && p.url.includes('index.html'));
    if (!page) continue;
    const socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => { socket.onopen = r; });
    const answer = new Promise((r) => { socket.onmessage = (m) => r(JSON.parse(m.data).result.result.value); socket.onclose = () => r('fechou'); });
    socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: CLICK, userGesture: true } }));
    state = await answer;
    socket.close();
    if (state === 'clicou') { console.log('Clicou em Reiniciar para atualizar.'); process.exit(0); }
  }
  console.log(`O botão não ficou pronto: ${state}`);
  process.exit(1);
})();
