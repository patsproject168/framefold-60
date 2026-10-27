// Reproduces the container-only differences observed between the user's
// original MP4 and a CompressBase-treated copy. No video/audio samples change.
const LIMIT = 2 * 1024 * 1024 * 1024;
const META_LIMIT = 64 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('latin1');
const COMMENT_TYPE = Uint8Array.of(0xa9, 0x63, 0x6d, 0x74);

function need(ok, message = 'Unsupported or damaged MP4.') { if (!ok) throw new Error(message); }
function u32(b, p) { need(p >= 0 && p + 4 <= b.length); return new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(p); }
function w32(b, p, n) { need(Number.isInteger(n) && n >= 8 && n <= 0xffffffff); new DataView(b.buffer, b.byteOffset, b.byteLength).setUint32(p, n); }
function join(parts) { const n = parts.reduce((sum, part) => sum + part.length, 0); need(n <= 0xffffffff, 'MP4 metadata is too large.'); const out = new Uint8Array(n); let p = 0; for (const part of parts) { out.set(part, p); p += part.length; } return out; }
function box(type, ...body) { const content = join(body); const out = new Uint8Array(content.length + 8); w32(out, 0, out.length); out.set(typeof type === 'string' ? encoder.encode(type) : type, 4); out.set(content, 8); return out; }
function children(b, start, end) {
  const out = [];
  for (let p = start; p + 8 <= end;) {
    need(out.length < 10000, 'Too many MP4 metadata boxes.');
    const size = u32(b, p);
    need(size >= 8 && p + size <= end, 'Invalid MP4 metadata box.');
    out.push({ p, size, type: decoder.decode(b.subarray(p + 4, p + 8)) });
    p += size;
  }
  return out;
}
function raw(b, x) { return b.subarray(x.p, x.p + x.size); }
function replaceChild(b, start, end, type, replacement) {
  const parts = [];
  let found = false;
  for (const x of children(b, start, end)) {
    if (x.type === type) { if (!found) parts.push(replacement); found = true; }
    else parts.push(raw(b, x));
  }
  if (!found) parts.push(replacement);
  return join(parts);
}
function commentBox(comment) { return box(COMMENT_TYPE, box('data', Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 0), encoder.encode(comment))); }
function metaHandler() { return box('hdlr', new Uint8Array(8), encoder.encode('mdirappl'), new Uint8Array(9)); }
function patchedUdta(b, udta, comment) {
  const c = commentBox(comment);
  const meta = udta && children(b, udta.p + 8, udta.p + udta.size).find(x => x.type === 'meta');
  const ilst = meta && children(b, meta.p + 12, meta.p + meta.size).find(x => x.type === 'ilst');
  const ilstNew = box('ilst', ilst ? replaceChild(b, ilst.p + 8, ilst.p + ilst.size, '©cmt', c) : c);
  let metaNew;
  if (meta) {
    metaNew = box('meta', b.subarray(meta.p + 8, meta.p + 12), replaceChild(b, meta.p + 12, meta.p + meta.size, 'ilst', ilstNew));
  } else {
    metaNew = box('meta', new Uint8Array(4), metaHandler(), ilstNew);
  }
  return box('udta', udta ? replaceChild(b, udta.p + 8, udta.p + udta.size, 'meta', metaNew) : metaNew);
}
function patchedMvhd(b, mvhd) {
  const old = raw(b, mvhd);
  need(old.length >= 108 && old[8] === 0, 'Requires a version 0 MP4 movie header.');
  const versionFlags = new Uint8Array(old.subarray(8, 12)); versionFlags[0] = 1;
  return box('mvhd', versionFlags, new Uint8Array(4), old.subarray(12, 16), new Uint8Array(4), old.subarray(16, 20), old.subarray(20, 24), new Uint8Array(8).fill(255), old.subarray(28));
}
async function topLevel(file) {
  const out = [];
  for (let p = 0; p + 8 <= file.size;) {
    need(out.length < 10000, 'Too many MP4 boxes.');
    const h = new Uint8Array(await file.slice(p, p + 8).arrayBuffer());
    const size = u32(h, 0);
    need(size >= 8 && p + size <= file.size, 'Invalid MP4 box size.');
    out.push({ p, size, type: decoder.decode(h.subarray(4, 8)) });
    p += size;
  }
  return out;
}

export async function patchDuration(file, { comment = 'Patched by Compressbase' } = {}) {
  need(file instanceof Blob && file.size >= 32 && file.size <= LIMIT, 'Duration patch supports MP4 files up to 2 GB.');
  need(typeof comment === 'string' && encoder.encode(comment).length <= 128, 'Metadata comment must be at most 128 bytes.');
  const top = await topLevel(file);
  const moovs = top.filter(x => x.type === 'moov'), mdats = top.filter(x => x.type === 'mdat');
  need(moovs.length === 1 && mdats.length === 1 && !top.some(x => x.type === 'moof'), 'Requires one standard, unfragmented MP4.');
  const moov = moovs[0];
  need(moov.size <= META_LIMIT, 'MP4 metadata is too large.');
  const b = new Uint8Array(await file.slice(moov.p, moov.p + moov.size).arrayBuffer());
  const root = children(b, 8, b.length);
  const mvhd = root.find(x => x.type === 'mvhd'); need(mvhd, 'Missing MP4 movie header.');
  const udta = root.find(x => x.type === 'udta');
  const newMvhd = patchedMvhd(b, mvhd);
  const newUdta = patchedUdta(b, udta, comment);
  const newMoov = box('moov', replaceChild(b, 8, b.length, 'mvhd', newMvhd));
  const finalMoov = box('moov', replaceChild(newMoov, 8, newMoov.length, 'udta', newUdta));
  let output;
  if (moov.p > mdats[0].p) {
    output = new Blob([file.slice(0, moov.p), finalMoov, file.slice(moov.p + moov.size)], { type: 'video/mp4' });
  } else {
    const freeHeader = new Uint8Array(await file.slice(moov.p, moov.p + 8).arrayBuffer());
    freeHeader.set(encoder.encode('free'), 4);
    output = new Blob([file.slice(0, moov.p), freeHeader, file.slice(moov.p + 8), finalMoov], { type: 'video/mp4' });
  }
  return { blob: output, inputSize: file.size, outputSize: output.size, metadataOnly: true };
}
