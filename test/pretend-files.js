// Moving pictures made on the spot. Each "file" is code that makes a File in the page.
// A GIF whose frames are each one flat colour, `cs` hundredths of a second apart.
function gif(size, colours, cs) {
  const table = colours.concat(Array(4).fill([0, 0, 0])).slice(0, 4).flat();
  const out = [...Buffer.from('GIF89a'), size, 0, size, 0, 0x91, 0, 0, ...table, 0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0];
  colours.forEach((_, k) => {
    out.push(0x21, 0xf9, 4, 4, cs, 0, 0, 0, 0x2c, 0, 0, 0, 0, size, 0, size, 0, 0, 2);
    let bits = 0, held = 0;
    const bytes = [];
    const put = (code) => { bits |= code << held; held += 3; while (held >= 8) { bytes.push(bits & 255); bits >>= 8; held -= 8; } };
    for (let i = 0; i < size * size; i++) { if (i % 2 === 0) put(4); put(k); } // 4 clears the table, so codes stay 3 bits wide
    put(5);
    bytes.push(bits & 255);
    for (let i = 0; i < bytes.length; i += 255) { const part = bytes.slice(i, i + 255); out.push(part.length, ...part); }
    out.push(0);
  });
  return Buffer.from([...out, 0x3b]).toString('base64');
}
const GIF = gif(40, [[220, 40, 40], [40, 80, 220]], 40);

const gifFile = `async () => new File([Uint8Array.from(atob('${GIF}'), (c) => c.charCodeAt(0))], 'x.gif', { type: 'image/gif' })`;
const videoFile = (type, seconds) => `async () => {
  const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }), x = c.getContext('2d');
  const r = new MediaRecorder(c.captureStream(30), { mimeType: '${type}' }), parts = []; r.ondataavailable = (e) => parts.push(e.data);
  const end = new Promise((ok) => { r.onstop = ok; }); r.start(); const start = performance.now();
  while (performance.now() - start < ${seconds * 1000}) { const s = (performance.now() - start) / 1000;
    const g = x.createLinearGradient(0, 0, 640, 360); g.addColorStop(0, 'hsl(' + (200 + s * 30) + ' 60% 45%)'); g.addColorStop(1, 'hsl(' + (300 + s * 30) + ' 60% 35%)'); x.fillStyle = g; x.fillRect(0, 0, 640, 360);
    x.fillStyle = '#fff'; x.beginPath(); x.arc(80 + (s * 90) % 500, 180, 40, 0, 7); x.fill(); await new Promise((ok) => setTimeout(ok, 33)); }
  r.stop(); await end; return new File(parts, 'x', { type: '${type.split(';')[0]}' }); }`;

module.exports = { gifFile, videoFile };
