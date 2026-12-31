// The way in through the router, against a pretend one, and what people read
// when two PCs cannot meet.
const dgram = require('dgram');
const http = require('http');
const os = require('os');

const ROUTER = '127.0.0.1:9551';
process.env.VOID_ROUTER = ROUTER;
const { scenario, sleep, assert } = require('./harness');

const lan = Object.values(os.networkInterfaces()).flat().find((n) => n.family === 'IPv4' && !n.internal).address;
const open = new Map(), history = [];
let refuse = false;
const ssdp = dgram.createSocket('udp4').on('message', (_m, from) => ssdp.send(`HTTP/1.1 200 OK\r\nLOCATION: http://${ROUTER}/desc.xml\r\n\r\n`, from.port, from.address)).bind(9551, '127.0.0.1');
const web = http.createServer((req, res) => {
  if (req.url === '/desc.xml') { res.end('<root><service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>/ctl</controlURL></service></root>'); return; }
  let body = '';
  req.on('data', (d) => { body += d; }).on('end', () => {
    const get = (name) => new RegExp(`<${name}>([^<]*)<`).exec(body)?.[1];
    if (body.includes('GetExternalIPAddress')) { res.end(`<NewExternalIPAddress>${lan}</NewExternalIPAddress>`); return; }
    if (refuse) { res.statusCode = 500; res.end('<errorCode>718</errorCode>'); return; }
    const port = Number(get('NewExternalPort'));
    if (body.includes('AddPortMapping')) { open.set(port, body); history.push({ port, inside: Number(get('NewInternalPort')), client: get('NewInternalClient'), lease: Number(get('NewLeaseDuration')) }); }
    if (body.includes('DeletePortMapping')) open.delete(port);
    res.end('<ok/>');
  });
}).listen(9551, '127.0.0.1');

scenario('caminhos', async ({ step, open: start }) => {
  const [a, b] = await Promise.all([start('A', 9552), start('B', 9553)]);
  await a.type('name', 'Ana'); await b.type('name', 'Beto');
  const seen = (x) => x.ev(`(async () => { const p = new RTCPeerConnection(), found = []; p.onicecandidate = (e) => { if (e.candidate) found.push(e.candidate.candidate); }; p.createDataChannel(''); await p.setLocalDescription(); await new Promise((r) => setTimeout(r, 1200)); window.probe = p; return found.filter((c) => c.startsWith('candidate:90') && c.includes('typ srflx')).join(); })()`);

  await step('o roteador abre só a porta usada, com prazo, e fecha depois', async () => {
    await a.ev("window.desktop.lookForPath()");
    const text = await seen(a);
    assert(text.includes(lan), `no way in announced: ${text}`);
    const last = history.at(-1);
    assert(last.port === last.inside && last.client === lan && last.lease === 3600, JSON.stringify(last));
    const before = open.size;
    await a.ev('window.probe.close()'); await sleep(500);
    assert(open.size < before, 'left open');
  });
  await step('a sala funciona só por esse caminho', async () => {
    // Everything but the router's way in is thrown away, as in a difficult network.
    for (const x of [a, b]) await x.ev("(() => { const add = RTCPeerConnection.prototype.addIceCandidate; RTCPeerConnection.prototype.addIceCandidate = function (c) { return c && !String(c.candidate).startsWith('candidate:90') ? Promise.resolve() : add.call(this, c); }; })()");
    await a.click('#create'); await a.until('T.state.room');
    await b.type('code', await a.ev('T.state.room.code')); await b.click('#enter');
    await Promise.all([a, b].map((x) => x.until('T.members.size === 1')));
    await b.click('#leave'); await a.click('#leave'); await a.until('!T.state.room');
  });
  await step('roteador que recusa não atrapalha', async () => {
    refuse = true;
    assert(await seen(a) === '', 'announced a closed way'); await a.ev('window.probe.close()');
    refuse = false;
  });
  await step('desligado, não pede nada', async () => {
    for (const x of [a, b]) await x.ev("T.setPref('router', false)");
    await sleep(500); const n = history.length;
    await seen(a); await a.ev('window.probe.close()'); assert(history.length === n, `asked anyway: ${JSON.stringify(history.slice(n))}, ${await a.ev('T.prefs.router')}`);
  });
  await step('sem ligação possível, os dois são avisados', async () => {
    await a.click('#create'); await a.until('T.state.room');
    await b.type('code', await a.ev('T.state.room.code')); await b.click('#enter');
    const ms = await Promise.all([[a, 'stage'], [b, 'home-status']].map(([x, id]) => x.until(`$('${id}').innerText.includes('não consegui ligar vocês')`, 30000)));
    await b.shot('paths-room');
    return `${Math.round(Math.max(...ms) / 1000)} s`;
  });
  await step('sozinho de verdade, não há aviso falso', async () => {
    await b.click('#enter'); await b.until('!T.state.waiting'); await a.click('#leave'); await b.click('#create'); await b.until('T.state.room'); await sleep(17000);
    assert(await b.ev("$('stage').innerText.includes('Só você')"), 'false alarm');
  });
  await step('teste de conexão nos Ajustes', async () => {
    await a.click('[data-view=settings]'); await a.until("['Boa', 'Difícil', 'Bloqueada'].includes($('n-result').textContent)");
    await a.ev("$('n-look').scrollIntoView({ block: 'center' })"); await sleep(400); await a.shot('paths-settings');
    return a.ev("$('n-result').textContent");
  });
  await step('fechar o app fecha tudo no roteador', async () => {
    await b.ev("T.setPref('router', true)"); await seen(b); assert(open.size > 0, 'nothing open');
    b.close(); for (let i = 0; i < 40 && open.size; i++) await sleep(100);
    assert(!open.size, `${open.size} left open`);
  });
  ssdp.close(); web.close();
});
