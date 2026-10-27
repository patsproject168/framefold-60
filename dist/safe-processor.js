// Browser-local MP4 inspection and lossless fast-start relocation.
// Media samples are never decoded, re-encoded, or fabricated.
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_MOOV_BYTES = 64 * 1024 * 1024;
const MAX_BOXES = 10000;
const MAX_SAMPLES = 200000;
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

function check(value, message) { if (!value) throw new Error(message); }
function view(bytes) { return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); }
function u16(bytes, at) { check(at >= 0 && at + 2 <= bytes.length, 'Truncated MP4 metadata.'); return view(bytes).getUint16(at); }
function u32(bytes, at) { check(at >= 0 && at + 4 <= bytes.length, 'Truncated MP4 metadata.'); return view(bytes).getUint32(at); }
function u64(bytes, at) {
  check(at >= 0 && at + 8 <= bytes.length, 'Truncated MP4 metadata.');
  const number = view(bytes).getBigUint64(at);
  check(number <= BigInt(Number.MAX_SAFE_INTEGER), 'MP4 offset exceeds the supported range.');
  return Number(number);
}
function put32(bytes, at, value) {
  check(Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff, 'MP4 offset exceeds 32-bit limits.');
  view(bytes).setUint32(at, value);
}
function put64(bytes, at, value) {
  check(Number.isSafeInteger(value) && value >= 0, 'MP4 offset exceeds the supported range.');
  view(bytes).setBigUint64(at, BigInt(value));
}
function typeAt(bytes, at) {
  check(at >= 0 && at + 4 <= bytes.length, 'Truncated MP4 metadata.');
  return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
}
function parseBoxes(bytes, start, end, depth = 0, tally = { count: 0 }) {
  check(depth <= 6, 'MP4 metadata is nested too deeply.');
  const boxes = [];
  for (let at = start; at < end;) {
    check(++tally.count <= MAX_BOXES && at + 8 <= end, 'Invalid MP4 box layout.');
    const declaredSize = u32(bytes, at);
    check(declaredSize !== 1, 'Extended MP4 metadata boxes are unsupported.');
    const size = declaredSize || end - at;
    check(size >= 8 && at + size <= end, 'Invalid MP4 box size.');
    const item = { type: typeAt(bytes, at + 4), at, size };
    if (CONTAINERS.has(item.type)) item.children = parseBoxes(bytes, at + 8, at + size, depth + 1, tally);
    boxes.push(item);
    at += size;
  }
  return boxes;
}
function child(node, type) { return node?.children?.find(item => item.type === type); }
function path(node, names) { return names.reduce((at, name) => child(at, name), node); }
function tableCount(bytes, box, width) {
  check(box && box.size >= 16, 'Missing or truncated MP4 sample table.');
  const count = u32(bytes, box.at + 12);
  check(count <= MAX_SAMPLES && 16 + count * width <= box.size, 'MP4 sample table is too large or invalid.');
  return count;
}

async function topLevel(file) {
  check(file && Number.isSafeInteger(file.size) && file.size >= 32 && file.size <= MAX_FILE_BYTES, 'Choose an MP4 up to 2 GB.');
  const boxes = [];
  for (let at = 0; at < file.size;) {
    check(boxes.length < MAX_BOXES && at + 8 <= file.size, 'Invalid MP4 box layout.');
    const header = new Uint8Array(await file.slice(at, Math.min(at + 16, file.size)).arrayBuffer());
    const declaredSize = u32(header, 0);
    const type = typeAt(header, 4);
    const headerSize = declaredSize === 1 ? 16 : 8;
    const size = declaredSize === 1 ? u64(header, 8) : declaredSize || file.size - at;
    check(size >= headerSize && at + size <= file.size, 'Invalid MP4 box size.');
    boxes.push({ type, at, size, headerSize });
    at += size;
  }
  const selectOne = type => {
    const found = boxes.filter(box => box.type === type);
    check(found.length === 1, `A standard MP4 with one ${type} box is required.`);
    return found[0];
  };
  check(!boxes.some(box => box.type === 'moof'), 'Fragmented MP4 is unsupported.');
  const ftyp = selectOne('ftyp');
  const moov = selectOne('moov');
  const mdat = selectOne('mdat');
  check(ftyp.size <= 4096 && moov.size <= MAX_MOOV_BYTES, 'MP4 metadata exceeds the browser limit.');
  check(ftyp.at < mdat.at, 'MP4 file type box is out of order.');
  const metadata = new Uint8Array(await file.slice(moov.at, moov.at + moov.size).arrayBuffer());
  return { ftyp, moov, mdat, metadata };
}

function inspectMetadata(parts, fileSize) {
  const root = parseBoxes(parts.metadata, 0, parts.metadata.length);
  check(root.length === 1 && root[0].type === 'moov', 'Invalid MP4 metadata.');
  const tracks = root[0].children.filter(box => box.type === 'trak');
  check(tracks.length >= 1 && tracks.length <= 8, 'Unsupported number of MP4 tracks.');
  const offsetTables = [];
  let video = null;
  const mediaStart = parts.mdat.at + parts.mdat.headerSize;
  const mediaEnd = parts.mdat.at + parts.mdat.size;
  for (const track of tracks) {
    const handler = path(track, ['mdia', 'hdlr']);
    check(handler && handler.size >= 20, 'Missing MP4 track handler.');
    const kind = typeAt(parts.metadata, handler.at + 16);
    const stbl = path(track, ['mdia', 'minf', 'stbl']);
    check(stbl, 'Missing MP4 sample table.');
    const stco = child(stbl, 'stco');
    const co64 = child(stbl, 'co64');
    check(Boolean(stco) !== Boolean(co64), 'Each track needs one chunk offset table.');
    const offsets = stco || co64;
    const width = stco ? 4 : 8;
    const count = tableCount(parts.metadata, offsets, width);
    check(count > 0, 'Empty MP4 chunk offset table.');
    for (let i = 0; i < count; i++) {
      const position = offsets.at + 16 + i * width;
      const offset = width === 4 ? u32(parts.metadata, position) : u64(parts.metadata, position);
      check(offset >= mediaStart && offset < mediaEnd, 'A media chunk points outside the video data.');
    }
    offsetTables.push({ box: offsets, width, count });
    if (kind !== 'vide') continue;
    check(!video, 'Multiple video tracks are unsupported.');
    const stsd = child(stbl, 'stsd');
    const stsz = child(stbl, 'stsz');
    const stts = child(stbl, 'stts');
    check(stsd && stsd.size >= 52 && u32(parts.metadata, stsd.at + 12) === 1, 'Unsupported video sample description.');
    const codec = typeAt(parts.metadata, stsd.at + 20);
    check(['avc1', 'avc3', 'hvc1', 'hev1'].includes(codec), 'Only H.264 or H.265 MP4 video is supported.');
    const widthPixels = u16(parts.metadata, stsd.at + 48);
    const heightPixels = u16(parts.metadata, stsd.at + 50);
    check(widthPixels > 0 && heightPixels > 0, 'Invalid video dimensions.');
    check(stsz && stsz.size >= 20, 'Missing MP4 sample sizes.');
    const samples = u32(parts.metadata, stsz.at + 16);
    check(samples > 0 && samples <= MAX_SAMPLES, 'Video has too many samples for this browser tool.');
    const fixedSampleSize = u32(parts.metadata, stsz.at + 12);
    check(fixedSampleSize !== 0 || stsz.size >= 20 + 4 * samples, 'Truncated MP4 sample sizes.');
    let sampleBytes = fixedSampleSize * samples;
    if (!fixedSampleSize) {
      for (let i = 0; i < samples; i++) sampleBytes += u32(parts.metadata, stsz.at + 20 + 4 * i);
    }
    const timingEntries = tableCount(parts.metadata, stts, 8);
    check(timingEntries > 0, 'Missing MP4 frame timing.');
    let timedSamples = 0;
    let timedTicks = 0;
    let minDelta = Infinity;
    let maxDelta = 0;
    for (let i = 0; i < timingEntries; i++) {
      const count = u32(parts.metadata, stts.at + 16 + 8 * i);
      const delta = u32(parts.metadata, stts.at + 20 + 8 * i);
      check(count > 0 && delta > 0, 'Invalid MP4 frame timing.');
      timedSamples += count;
      timedTicks += count * delta;
      minDelta = Math.min(minDelta, delta);
      maxDelta = Math.max(maxDelta, delta);
    }
    check(timedSamples === samples, 'Frame timing does not match the video sample count.');
    const mdhd = path(track, ['mdia', 'mdhd']);
    check(mdhd && mdhd.size >= 32, 'Missing MP4 media timing.');
    const version = parts.metadata[mdhd.at + 8];
    check(version === 0 || version === 1, 'Unsupported MP4 media timing version.');
    const timescale = u32(parts.metadata, mdhd.at + (version ? 28 : 20));
    check(timescale > 0 && timedTicks > 0, 'Invalid MP4 timescale.');
    const duration = timedTicks / timescale;
    const fps = samples / duration;
    check(Number.isFinite(fps) && fps >= 1 && fps <= 240, 'Invalid video frame rate.');
    video = { codec: codec.startsWith('avc') ? 'H.264' : 'H.265', width: widthPixels, height: heightPixels, fps, duration, samples, bitrate: sampleBytes * 8 / duration, variableTiming: maxDelta - minDelta > 1 };
  }
  check(video, 'No video track was found.');
  const findings = [];
  if (video.fps < 55) findings.push('This source is below 60 fps. Container changes cannot create missing real frames.');
  if (video.fps > 60.1) findings.push('This source is above TikTok’s documented 60 fps maximum. Use the combined conversion and ghost-frame button below.');
  if (video.width < 360 || video.height < 360) findings.push('One video dimension is below TikTok’s documented 360 px minimum.');
  if (video.width > 4096 || video.height > 4096) findings.push('One video dimension is above TikTok’s documented 4096 px maximum.');
  if (video.variableTiming) findings.push('Frame timing varies; check that your export uses a steady frame rate.');
  const faststart = parts.moov.at < parts.mdat.at;
  return { ...video, faststart, fileSize, findings, offsetTables };
}

export async function inspectFile(file) {
  const parts = await topLevel(file);
  const result = inspectMetadata(parts, file.size);
  const { offsetTables, ...publicResult } = result;
  return publicResult;
}

export async function prepareFile(file) {
  const parts = await topLevel(file);
  const result = inspectMetadata(parts, file.size);
  const { offsetTables, ...publicResult } = result;
  if (result.faststart) return { blob: file, changed: false, ...publicResult };
  const patchedMoov = parts.metadata.slice();
  for (const table of offsetTables) {
    for (let i = 0; i < table.count; i++) {
      const position = table.box.at + 16 + i * table.width;
      const oldOffset = table.width === 4 ? u32(patchedMoov, position) : u64(patchedMoov, position);
      const newOffset = oldOffset + parts.moov.size;
      if (table.width === 4) put32(patchedMoov, position, newOffset);
      else put64(patchedMoov, position, newOffset);
    }
  }
  // Insert moov immediately before mdat; retain every other top-level box and all media bytes.
  const blob = new Blob([
    file.slice(0, parts.mdat.at),
    patchedMoov,
    file.slice(parts.mdat.at, parts.moov.at),
    file.slice(parts.moov.at + parts.moov.size, file.size),
  ], { type: 'video/mp4' });
  check(blob.size === file.size, 'Prepared MP4 size changed unexpectedly.');
  return { blob, changed: true, ...publicResult };
}
