/* Asks the home router (UPnP) to let one UDP port reach this PC, which lets a
   friend call straight in when their own network is a difficult one. Every path
   has a deadline, is closed with its connection, and only leads to VOID. */
const { ipcMain } = require('electron');
const dgram = require('dgram');
const os = require('os');

const LEASE = 3600; // seconds; the router closes it alone if this PC crashes
const MOST = 40;
const TEST = process.env.VOID_ROUTER; // tests: "off", or "address:port" of a pretend router
const isIPv4 = (ip) => /^\d{1,3}(\.\d{1,3}){3}$/.test(ip);
const isHome = (ip) => isIPv4(ip) && (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) || !!TEST);
const number = (ip) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);

// This PC's address on the router's network.
function addressTowards(router) {
  for (const { family, internal, address, netmask } of Object.values(os.networkInterfaces()).flat()) {
    if (family !== 'IPv4' || (internal && !TEST)) continue;
    const mask = number(netmask);
    if (((number(address) & mask) >>> 0) === ((number(router) & mask) >>> 0)) return address;
  }
  return null;
}

function search() {
  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const found = new Set();
    let timer = null, over = false;
    const finish = () => { if (over) return; over = true; clearTimeout(timer); socket.close(); resolve([...found]); };
    timer = setTimeout(finish, 2500);
    socket.on('error', finish);
    socket.on('message', (text, from) => {
      const location = /^location:\s*(\S+)/im.exec(text.toString())?.[1];
      try { // a device may only speak for itself
        const url = new URL(location);
        if (url.protocol === 'http:' && url.hostname === from.address && isHome(url.hostname)) {
          found.add(url.href);
          clearTimeout(timer);
          timer = setTimeout(finish, 200); // others may answer too, but not much later
        }
      } catch { /* not a router's answer */ }
    });
    const [host, port] = TEST ? TEST.split(':') : ['239.255.255.250', 1900];
    for (const kind of ['device:InternetGatewayDevice:1', 'device:InternetGatewayDevice:2']) {
      socket.send(`M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: urn:schemas-upnp-org:${kind}\r\n\r\n`, Number(port), host);
    }
  });
}

async function read(url, options = {}) {
  const answer = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000), ...options });
  const text = (await answer.text()).slice(0, 300000);
  if (!answer.ok) throw new Error(`router: ${answer.status} ${/<errorCode>(\d+)/.exec(text)?.[1] ?? ''}`);
  return text;
}
const tag = (xml, name) => new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`, 'i').exec(xml)?.[1] ?? '';

async function connect(location) {
  const xml = await read(location);
  for (const [, service] of xml.matchAll(/<service>([\s\S]*?)<\/service>/gi)) {
    const type = tag(service, 'serviceType');
    if (!/^urn:schemas-upnp-org:service:WAN(IP|PPP)Connection:[12]$/.test(type)) continue;
    const url = new URL(tag(service, 'controlURL'), location);
    if (url.host !== new URL(location).host) continue;
    const ask = (action, fields = {}) => read(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${type}#${action}"` },
      body: `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${type}">${Object.entries(fields).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</u:${action}></s:Body></s:Envelope>`,
    });
    const outside = tag(await ask('GetExternalIPAddress'), 'NewExternalIPAddress');
    const inside = TEST ? addressTowards(outside) : addressTowards(url.hostname);
    if (isIPv4(outside) && outside !== '0.0.0.0' && inside) return { ask, outside, inside };
  }
  return null;
}

async function find() {
  if (TEST === 'off') return null;
  for (const location of await search()) {
    const router = await connect(location).catch(() => null);
    if (router) return router;
  }
  return null;
}

module.exports = function paths(app) {
  let finding = null;
  const router = () => (finding ??= find());
  const open = new Map(); // port -> router
  router(); // so the way in is ready before the first call

  async function close(port) {
    const r = open.get(port);
    if (!open.delete(port)) return;
    await r.ask('DeletePortMapping', { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'UDP' }).catch(() => {});
  }

  ipcMain.handle('path-open', async (_e, port, address) => {
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
    const r = await router();
    if (!r || address !== r.inside || (open.size >= MOST && !open.has(port))) return null;
    try {
      await r.ask('AddPortMapping', { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'UDP', NewInternalPort: port, NewInternalClient: r.inside, NewEnabled: 1, NewPortMappingDescription: 'VOID', NewLeaseDuration: LEASE });
    } catch { return null; } // refused, or only keeps paths forever: then we do without
    open.set(port, r);
    return r.outside;
  });
  ipcMain.handle('path-close', (_e, port) => close(port));
  ipcMain.handle('path-look', async () => { finding = null; return (await router())?.outside ?? null; });

  let tidy = false;
  app.on('will-quit', (e) => {
    if (tidy || !open.size) return;
    e.preventDefault();
    tidy = true;
    Promise.race([Promise.all([...open.keys()].map(close)), new Promise((r) => { setTimeout(r, 1000); })]).then(() => app.quit());
  });
};
module.exports.find = find;
