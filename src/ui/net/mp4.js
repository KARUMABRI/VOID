/* Keeps only the end of a recording. MediaRecorder writes an MP4 as a header
   and then one fragment per key picture; the oldest fragments are let go, and
   the clocks of the ones left start again from zero. */
const text = (v, at) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
function* boxes(v, from = 0, to = v.byteLength) {
  for (let at = from; at + 8 <= to;) {
    let size = v.getUint32(at), head = 8;
    if (size === 1) { if (at + 16 > to) return; size = Number(v.getBigUint64(at + 8)); head = 16; }
    if (size < head || at + size > to) return;
    yield { type: text(v, at + 4), at, body: at + head, end: at + size };
    at += size;
  }
}
function find(v, path, from, to) {
  for (const b of boxes(v, from, to)) if (b.type === path[0]) return path.length > 1 ? find(v, path.slice(1), b.body, b.end) : b;
  return null;
}
const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function scalesOf(moov) { // track -> ticks per second
  const v = view(moov), scales = new Map(), all = find(v, ['moov']);
  for (const trak of boxes(v, all.body, all.end)) {
    if (trak.type !== 'trak') continue;
    const id = find(v, ['tkhd'], trak.body, trak.end), clock = find(v, ['mdia', 'mdhd'], trak.body, trak.end);
    scales.set(v.getUint32(id.body + (v.getUint8(id.body) ? 20 : 12)), v.getUint32(clock.body + (v.getUint8(clock.body) ? 20 : 12)));
  }
  return scales;
}
// Where each track's clock is written in a fragment: [{ track, at, long }].
function clocks(moof) {
  const v = view(moof), all = find(v, ['moof']), list = [];
  for (const traf of boxes(v, all.body, all.end)) {
    if (traf.type !== 'traf') continue;
    const id = find(v, ['tfhd'], traf.body, traf.end), clock = find(v, ['tfdt'], traf.body, traf.end);
    if (id && clock) list.push({ track: v.getUint32(id.body + 4), at: clock.body + 4, long: v.getUint8(clock.body) === 1 });
  }
  return list;
}
const read = (v, c) => (c.long ? Number(v.getBigUint64(c.at)) : v.getUint32(c.at));

export class Tail {
  #rest = new Uint8Array(0);
  #head = [];
  #scales = null;
  #fragments = []; // { start, parts: [moof, mdat] }

  constructor(seconds) { this.seconds = seconds; }

  add(bytes) {
    const all = new Uint8Array(this.#rest.length + bytes.length);
    all.set(this.#rest);
    all.set(bytes, this.#rest.length);
    let used = 0;
    for (const b of boxes(view(all))) {
      const part = all.slice(b.at, b.end);
      if (b.type === 'moov') this.#scales = scalesOf(part);
      if (b.type === 'ftyp' || b.type === 'moov') this.#head.push(part);
      else if (b.type === 'moof') {
        const starts = clocks(part).map((c) => read(view(part), c) / this.#scales.get(c.track));
        this.#fragments.push({ start: Math.min(...starts), parts: [part] });
      } else if (b.type === 'mdat') this.#fragments.at(-1)?.parts.push(part);
      used = b.end;
    }
    this.#rest = all.slice(used);
    while (this.#fragments.length > 1 && this.#fragments.at(-1).start - this.#fragments[1].start >= this.seconds) this.#fragments.shift();
  }

  get end() { return this.#fragments.at(-1)?.start ?? 0; } // the last fragment is just beginning here
  get length() { return this.#fragments.length ? this.end - this.#fragments[0].start : 0; }

  file() {
    const whole = this.#fragments.filter((f) => f.parts.length === 2);
    if (!whole.length || !this.#scales) return null;
    const zero = whole[0].start;
    return new Blob([...this.#head, ...whole.flatMap(({ parts: [moof, mdat] }) => {
      const copy = moof.slice(), v = view(copy);
      for (const c of clocks(copy)) {
        const now = Math.max(0, read(v, c) - Math.round(zero * this.#scales.get(c.track)));
        if (c.long) v.setBigUint64(c.at, BigInt(now)); else v.setUint32(c.at, now);
      }
      return [copy, mdat];
    })], { type: 'video/mp4' });
  }
}
