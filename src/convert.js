import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, Quality } from 'mediabunny';
import { inspectFile } from '../dist/safe-processor.js';

const MAX_CONVERT_BYTES = 250 * 1024 * 1024;
let active = null;

self.onmessage = async ({ data }) => {
  if (data.action === 'cancel') {
    if (active) await active.cancel();
    return;
  }
  if (data.action === 'inspect') {
    try {
      const input = new Input({ source: new BlobSource(data.file), formats: ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('No supported video track was found.');
      const [width, height, codec, duration] = await Promise.all([
        track.getCodedWidth(), track.getCodedHeight(), track.getCodec(), input.getDurationFromMetadata([track]),
      ]);
      self.postMessage({ action: 'inspected', width, height, codec: codec || 'unknown', duration });
      input.dispose();
    } catch (error) {
      self.postMessage({ action: 'error', error: error instanceof Error ? error.message : 'Could not read this video.' });
    }
    return;
  }
  if (data.action !== 'convert') return;
  try {
    const file = data.file;
    const bitrate = data.bitrate;
    if (!file || file.size > MAX_CONVERT_BYTES || file.size < 32) {
      throw new Error('Browser conversion supports clips up to 250 MB. Use the free FFmpeg command shown on the page for larger clips.');
    }
    if (![10_000_000, 20_000_000, 30_000_000].includes(bitrate)) {
      throw new Error('Choose a supported video bitrate.');
    }
    if (typeof VideoDecoder === 'undefined' || typeof VideoEncoder === 'undefined') {
      throw new Error('This browser does not support local video conversion. Use a recent Chrome or Edge, or the free FFmpeg command shown on the page.');
    }
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
    const conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      video: {
        frameRate: 60,
        codec: 'avc',
        quality: new Quality({ bitrate }),
        keyFrameInterval: 2,
        hardwareAcceleration: 'prefer-hardware',
      },
      audio: { codec: 'aac' },
      showWarnings: false,
    });
    if (!conversion.isValid || conversion.discardedTracks.some(item => item.track.type === 'video')) {
      throw new Error('This browser cannot decode and encode this clip as H.264 MP4. Use the free FFmpeg command shown on the page.');
    }
    active = conversion;
    let lastPercent = -1;
    conversion.onProgress = progress => {
      const percent = Math.min(99, Math.floor(progress * 100));
      if (percent > lastPercent) {
        lastPercent = percent;
        self.postMessage({ action: 'progress', percent });
      }
    };
    await conversion.execute();
    const buffer = output.target.buffer;
    if (!buffer || !buffer.byteLength) throw new Error('The browser produced an empty file.');
    const blob = new Blob([buffer], { type: 'video/mp4' });
    const checked = await inspectFile(blob);
    if (checked.fps < 59 || checked.fps > 60.1 || checked.codec !== 'H.264') {
      throw new Error('The output failed the 60 fps H.264 check. No download was offered.');
    }
    self.postMessage({ action: 'done', blob, checked });
  } catch (error) {
    self.postMessage({ action: 'error', error: error instanceof Error ? error.message : 'Could not convert this clip.' });
  } finally {
    active = null;
  }
};
