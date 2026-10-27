// Browser port of BastienGimbert/tiktok-quality (MIT), reviewed commit
// 5fc3907734a464c9c064233bfc3d341d8f4dbfdb. This deliberately produces
// the same experimental ghost-sample container, without running Python remotely.
const LIMIT = 2 * 1024 * 1024 * 1024;
const PAD = Uint8Array.of(0, 0, 0, 4, 0, 0, 0, 0);
const enc = new TextEncoder();
const latin = new TextDecoder('latin1');
function need(ok, message = 'Unsupported or damaged MP4.') { if (!ok) throw new Error(message); }
function u32(b, p) { need(p >= 0 && p + 4 <= b.length); return new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(p); }
function w32(b, p, n) { need(Number.isInteger(n) && n >= 0 && n <= 0xffffffff && p + 4 <= b.length, 'MP4 offset exceeds 32-bit range.'); new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(p, n); }
function w16(b, p, n) { need(p + 2 <= b.length); new DataView(b.buffer, b.byteOffset, b.byteLength).setUint16(p, n); }
function str(b) { return latin.decode(b); }
function ascii(s) { return enc.encode(s); }
function join(...parts) { const n = parts.reduce((x, b) => x + b.length, 0); need(n <= 0xffffffff, 'MP4 box exceeds 4 GB.'); const out = new Uint8Array(n); let p = 0; for (const b of parts) { out.set(b, p); p += b.length; } return out; }
function box(type, ...parts) { const body = join(...parts), out = new Uint8Array(body.length + 8); w32(out, 0, out.length); out.set(ascii(type), 4); out.set(body, 8); return out; }
function words(...v) { const b = new Uint8Array(v.length * 4); v.forEach((x, i) => w32(b, i * 4, x)); return b; }
function scan(b, type, start = 0, end = b.length) {
  need(start >= 0 && end <= b.length && start <= end);
  let p = start, count = 0;
  while (p + 8 <= end) {
    need(++count <= 10000, 'Too many MP4 boxes.');
    const size = u32(b, p), name = str(b.subarray(p + 4, p + 8));
    need(size >= 8 && p + size <= end, 'Invalid MP4 box size.');
    if (name === type) return { p, size };
    p += size;
  }
  return null;
}
function child(b, parent, type) { return parent && scan(b, type, parent.p + 8, parent.p + parent.size); }
function path(b, parent, names) { return names.reduce((x, name) => child(b, x, name), parent); }
function bytes(b, x) { need(x, 'Missing required MP4 box.'); return b.subarray(x.p, x.p + x.size); }
function track(b, moov, handler) {
  for (let p = moov.p + 8; p + 8 <= moov.p + moov.size;) {
    const size = u32(b, p); need(size >= 8 && p + size <= moov.p + moov.size);
    if (str(b.subarray(p + 4, p + 8)) === 'trak') {
      const x = { p, size }, h = path(b, x, ['mdia', 'hdlr']);
      if (h && str(b.subarray(h.p + 16, h.p + 20)) === handler) return x;
    }
    p += size;
  }
  return null;
}
function table(b, x, width, limit = 200000) {
  need(x && x.size >= 16, 'Missing sample table.');
  const n = u32(b, x.p + 12);
  need(n <= limit && 16 + n * width <= x.size, 'Invalid or oversized sample table.');
  return n;
}
function stco(b, x) { const n = table(b, x, 4); return Array.from({ length: n }, (_, i) => u32(b, x.p + 16 + 4 * i)); }
function stsz(b, x) { need(x && x.size >= 20); const uniform = u32(b, x.p + 12), n = u32(b, x.p + 16); need(n > 0 && n <= 200000 && (uniform || 20 + 4 * n <= x.size), 'Invalid sample sizes.'); return Array.from({ length: n }, (_, i) => uniform || u32(b, x.p + 20 + 4 * i)); }
function stts(b, x) { const n = table(b, x, 8); return Array.from({ length: n }, (_, i) => [u32(b, x.p + 16 + 8 * i), u32(b, x.p + 20 + 8 * i)]); }
function stsc(b, x) { const n = table(b, x, 12); return Array.from({ length: n }, (_, i) => [u32(b, x.p + 16 + 12 * i), u32(b, x.p + 20 + 12 * i), u32(b, x.p + 24 + 12 * i)]); }
function indexed(type, rows) { const width = rows[0]?.length || (type === 'stco' ? 1 : type === 'stsc' ? 3 : 2); const body = new Uint8Array(8 + rows.length * width * 4); w32(body, 4, rows.length); rows.forEach((row, i) => row.forEach((n, j) => w32(body, 8 + (i * width + j) * 4, n))); return box(type, body); }
function makeSizes(sizes) { const body = new Uint8Array(12 + 4 * sizes.length); w32(body, 8, sizes.length); sizes.forEach((n, i) => w32(body, 12 + i * 4, n)); return box('stsz', body); }
function makeOffsets(offsets) { const body = new Uint8Array(8 + offsets.length * 4); w32(body, 4, offsets.length); offsets.forEach((n, i) => w32(body, 8 + i * 4, n)); return box('stco', body); }
function optional(b, x) { return x ? bytes(b, x) : new Uint8Array(); }
function findRaw(b, text) { const q = ascii(text); outer: for (let i = 0; i + q.length <= b.length; i++) { for (let j = 0; j < q.length; j++) if (b[i + j] !== q[j]) continue outer; return i; } return -1; }
function makeUdta(comment) {
  const h = box('hdlr', words(0, 0), ascii('mdirappl'), new Uint8Array(9));
  const d = box('data', words(1, 0), ascii(comment));
  const c = new Uint8Array(8 + d.length); w32(c, 0, c.length); c.set([0xa9, 0x63, 0x6d, 0x74], 4); c.set(d, 8);
  return box('udta', box('meta', words(0), h, box('ilst', c)));
}

async function topLevel(file) {
  const boxes = [];
  for (let p = 0; p + 8 <= file.size;) {
    need(boxes.length < 10000, 'Too many MP4 boxes.');
    const header = new Uint8Array(await file.slice(p, p + 8).arrayBuffer());
    const size = u32(header, 0), type = str(header.subarray(4, 8));
    need(size >= 8 && p + size <= file.size, 'Invalid MP4 box size.');
    boxes.push({ p, size, type });
    p += size;
  }
  return boxes;
}

export async function transformGhost(file, { multiplier = 10, comment = 'TK8vY5VqBA6hUlo1yuGvNA' } = {}) {
  need(file instanceof Blob && file.size >= 32 && file.size <= LIMIT, 'Ghost-frame mode supports MP4 files up to 2 GB.');
  need(Number.isInteger(multiplier) && multiplier >= 2 && multiplier <= 15, 'Choose a ghost multiplier from 2× to 15×.');
  need(typeof comment === 'string' && enc.encode(comment).length <= 128, 'Metadata comment must be at most 128 bytes.');
  const boxes = await topLevel(file);
  const moovs = boxes.filter(x => x.type === 'moov'), mdats = boxes.filter(x => x.type === 'mdat');
  need(moovs.length === 1 && mdats.length === 1 && !boxes.some(x => x.type === 'moof'), 'Requires one standard, unfragmented MP4.');
  const mdat = mdats[0];
  need(moovs[0].size <= 64 * 1024 * 1024, 'MP4 metadata is too large.');
  const b = new Uint8Array(await file.slice(moovs[0].p, moovs[0].p + moovs[0].size).arrayBuffer());
  const moov = { p: 0, size: b.length };
  const vt = track(b, moov, 'vide'); need(vt, 'H.264 video track required.');
  const vstbl = path(b, vt, ['mdia', 'minf', 'stbl']); need(vstbl);
  need(!child(b, vstbl, 'co64'), '64-bit chunk offsets are unsupported by the source method.');
  const vc = stco(b, child(b, vstbl, 'stco'));
  const vs = stsz(b, child(b, vstbl, 'stsz'));
  const vsc = stsc(b, child(b, vstbl, 'stsc'));
  const vts = stts(b, child(b, vstbl, 'stts'));
  need(vc.length > 0 && vts.length > 0 && vts[0][1] > 0 && vts.reduce((n, [c]) => n + c, 0) === vs.length, 'Invalid video timing.');
  const count = vs.length, ghost = count * (multiplier - 1);
  need(count + ghost <= 200000, 'Too many ghost sample entries for browser processing.');
  const vmdhd = path(b, vt, ['mdia', 'mdhd']); need(vmdhd && b[vmdhd.p + 8] === 0, 'Requires version 0 media timing.');
  const scale = u32(b, vmdhd.p + 20), dur = u32(b, vmdhd.p + 24);
  need(scale > 0 && dur > 0);
  const fps = count * scale / dur;
  need(fps >= 23 && fps <= 60.1, 'Use a real 23–60 fps H.264 source for this experiment.');
  const first = vc[0], firstSize = vs[0], dataStart = mdat.p + 8;
  need(first >= dataStart && first + firstSize <= mdat.p + mdat.size, 'First video sample lies outside media data.');
  need(firstSize <= 64 * 1024 * 1024, 'First video sample is too large.');
  const sample = new Uint8Array(await file.slice(first, first + firstSize).arrayBuffer()), kept = [];
  for (let p = 0; p + 4 <= sample.length;) {
    const n = u32(sample, p); if (p + 4 + n > sample.length) break;
    const t = sample[p + 4] & 31;
    if (t === 1 || t === 5) kept.push(sample.subarray(p, p + 4 + n));
    p += 4 + n;
  }
  const firstNew = kept.length ? join(...kept) : sample;
  const removed = firstSize - firstNew.length;
  const at = track(b, moov, 'soun');
  let ac = [], as = [], ats = [], asc = null, astbl = null, amdhd = null, audioDur = 0, audioDurMs = 0, audioStsd = null;
  if (at) {
    astbl = path(b, at, ['mdia', 'minf', 'stbl']); need(astbl);
    need(!child(b, astbl, 'co64'), '64-bit audio offsets are unsupported.');
    ac = stco(b, child(b, astbl, 'stco'));
    as = stsz(b, child(b, astbl, 'stsz'));
    ats = stts(b, child(b, astbl, 'stts'));
    asc = child(b, astbl, 'stsc'); need(asc && ats.length > 0);
    amdhd = path(b, at, ['mdia', 'mdhd']); need(amdhd && b[amdhd.p + 8] === 0, 'Requires version 0 audio timing.');
    const ascale = u32(b, amdhd.p + 20);
    const elst = path(b, at, ['edts', 'elst']); need(elst && elst.size >= 24, 'Audio edit list required by source method.');
    audioDurMs = u32(b, elst.p + 16);
    audioDur = Math.floor(audioDurMs * ascale / 1000);
    const target = audioDur + u32(b, elst.p + 20);
    const last = target - (as.length - 1) * ats[0][1];
    const newAts = last > 0 && last <= ats[0][1] ? [[as.length - 1, ats[0][1]], [1, last]] : ats;
    if (newAts === ats) { audioDur = u32(b, amdhd.p + 24); audioDurMs = Math.floor(audioDur * 1000 / ascale); }
    const oldTicks = ats.reduce((n, [c, d]) => n + c * d, 0), newTicks = newAts.reduce((n, [c, d]) => n + c * d, 0);
    need(oldTicks > 0 && newTicks > 0);
    const total = as.reduce((n, s) => n + s, 0);
    const oldBr = Math.floor(total * 8 * ascale / oldTicks), newBr = Math.floor(total * 8 * ascale / newTicks);
    audioStsd = new Uint8Array(bytes(b, child(b, astbl, 'stsd')));
    for (let i = 0; i + 4 <= audioStsd.length; i++) if (u32(audioStsd, i) === oldBr) { w32(audioStsd, i, newBr); i += 3; }
    ats = newAts;
  }
  const stsd = bytes(b, child(b, vstbl, 'stsd'));
  need(str(stsd.subarray(20, 24)) === 'avc1' && stsd.length >= 94, 'Requires H.264 avc1 video.');
  const content = stsd.subarray(8), fixed = content.subarray(16, 94);
  const avccAt = findRaw(content, 'avcC') - 4;
  need(avccAt >= 0, 'Missing avcC.');
  const avccSize = u32(content, avccAt);
  need(avccAt + avccSize <= content.length);
  const avcc = box('avcC', content.subarray(avccAt + 8, avccAt + avccSize), Uint8Array.of(0xfd, 0xf8, 0xf8, 0));
  const optionalSampleBox = name => { const i = findRaw(content, name) - 4; return i < 0 ? new Uint8Array() : content.subarray(i, i + u32(content, i)); };
  const totalV = vs.reduce((n, s) => n + s, 0) - removed;
  const avgBr = Math.floor(totalV * 8 / (dur / scale));
  const btrtAt = findRaw(content, 'btrt');
  const maxBr = btrtAt >= 0 ? u32(content, btrtAt + 8) : avgBr;
  const videoStsd = box('stsd', words(0, 1), box('avc1', fixed, avcc, optionalSampleBox('colr'), optionalSampleBox('pasp'), box('btrt', words(0, maxBr, avgBr))));
  const vParts = [videoStsd, indexed('stts', [[count, vts[0][1]], [ghost, vts[0][1]]]), optional(b, child(b, vstbl, 'stss')), optional(b, child(b, vstbl, 'sdtp')), optional(b, child(b, vstbl, 'ctts')), indexed('stsc', [...vsc, [vc.length + 1, 1, 1]]), makeSizes([firstNew.length, ...vs.slice(1), ...Array(ghost).fill(8)]), makeOffsets(Array(vc.length + ghost).fill(0))];
  const vTkhd = bytes(b, child(b, vt, 'tkhd'));
  const vEdts = optional(b, child(b, vt, 'edts'));
  const vMdhd = bytes(b, vmdhd), vHdlr = bytes(b, path(b, vt, ['mdia', 'hdlr']));
  const vVmhd = bytes(b, path(b, vt, ['mdia', 'minf', 'vmhd'])), vDinf = bytes(b, path(b, vt, ['mdia', 'minf', 'dinf']));
  const makeVideo = () => box('trak', vTkhd, vEdts, box('mdia', vMdhd, vHdlr, box('minf', vVmhd, vDinf, box('stbl', ...vParts))));
  let aParts, makeAudio = () => new Uint8Array();
  if (at) {
    const aTkhd = new Uint8Array(bytes(b, child(b, at, 'tkhd'))); w32(aTkhd, 28, audioDurMs);
    const aEdts = optional(b, child(b, at, 'edts'));
    const aMdhd = new Uint8Array(bytes(b, amdhd)); w32(aMdhd, 24, audioDur); w16(aMdhd, 28, 0x55c4);
    const aHdlr = box('hdlr', words(0, 0), ascii('soun'), new Uint8Array(12), ascii('SoundHandler'), Uint8Array.of(0));
    const aSmhd = bytes(b, path(b, at, ['mdia', 'minf', 'smhd'])), aDinf = bytes(b, path(b, at, ['mdia', 'minf', 'dinf']));
    aParts = [audioStsd, indexed('stts', ats), bytes(b, asc), bytes(b, child(b, astbl, 'stsz')), makeOffsets(Array(ac.length).fill(0)), optional(b, child(b, astbl, 'sgpd')), optional(b, child(b, astbl, 'sbgp'))];
    makeAudio = () => box('trak', aTkhd, aEdts, box('mdia', aMdhd, aHdlr, box('minf', aSmhd, aDinf, box('stbl', ...aParts))));
  }
  const mvhd = new Uint8Array(bytes(b, child(b, moov, 'mvhd')));
  w32(mvhd, 24, at ? Math.max(u32(vTkhd, 28), audioDurMs) : u32(vTkhd, 28));
  const udta = makeUdta(comment);
  const makeMoov = () => box('moov', mvhd, makeVideo(), makeAudio(), udta);
  const preliminary = makeMoov();
  const newDataStart = 32 + 8 + preliminary.length + 8;
  const firstRel = first - dataStart;
  const padAbs = newDataStart + (mdat.size - 8 - removed + PAD.length) - PAD.length;
  vParts[vParts.length - 1] = makeOffsets([...vc.map(off => { const rel = off - dataStart; return newDataStart + rel - (rel > firstRel ? removed : 0); }), ...Array(ghost).fill(padAbs)]);
  if (at) aParts[4] = makeOffsets(ac.map(off => { const rel = off - dataStart; return newDataStart + rel - (rel < firstRel ? 0 : removed); }));
  const finalMoov = makeMoov(); need(finalMoov.length === preliminary.length);
  const ftyp = box('ftyp', ascii('isom'), words(512), ascii('isomiso2avc1mp41'));
  const free = box('free');
  const mdatHeader = new Uint8Array(8); w32(mdatHeader, 0, mdat.size - removed + PAD.length); mdatHeader.set(ascii('mdat'), 4);
  const result = new Blob([ftyp, free, finalMoov, mdatHeader, file.slice(dataStart, first), firstNew, file.slice(first + firstSize, mdat.p + mdat.size), PAD], { type: 'video/mp4' });
  return { blob: result, originalFrames: count, declaredFrames: count + ghost, ghostFrames: ghost, multiplier, inputSize: file.size, outputSize: result.size };
}
