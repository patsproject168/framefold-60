const fileInput = document.querySelector('#file');
const drop = document.querySelector('#drop');
const info = document.querySelector('#file-info');
const processButton = document.querySelector('#process');
const ghostButton = document.querySelector('#ghost');
const durationButton = document.querySelector('#duration-patch');
const ghostMultiplier = document.querySelector('#ghost-multiplier');
const ghostComment = document.querySelector('#ghost-comment');
const status = document.querySelector('#status');
const download = document.querySelector('#download');
const safeDownload = document.querySelector('#safe-download');
const openStudio = document.querySelector('#open-studio');
const exportHelp = document.querySelector('#export-help');
const copyCommand = document.querySelector('#copy-command');
const exportCommand = document.querySelector('#export-command');
const bitrateSelect = document.querySelector('#bitrate');
const convertButton = document.querySelector('#convert');
const cancelConvert = document.querySelector('#cancel-convert');
const convertNote = document.querySelector('#convert-note');
let currentFile = null;
let worker = null;
let convertWorker = null;
let downloadUrl = null;
let safeDownloadUrl = null;
let sourceInfo = null;
let pendingConverted = null;

function setStatus(message, kind = '') { status.textContent = message; status.dataset.kind = kind; }
function ghostOptions() { return { multiplier: Number(ghostMultiplier.value), comment: ghostComment.value }; }
function updateExportCommand() {
  const mbps = Number(bitrateSelect.value) / 1_000_000;
  exportCommand.textContent = `ffmpeg -i input-video -vf fps=60 -c:v libx264 -preset medium -b:v ${mbps}M -maxrate ${mbps * 1.2}M -bufsize ${mbps * 2.4}M -pix_fmt yuv420p -profile:v high -level:v 4.2 -c:a aac -b:a 192k -movflags +faststart output-60fps.mp4`;
}
function resetDownload() {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  if (safeDownloadUrl) URL.revokeObjectURL(safeDownloadUrl);
  downloadUrl = null;
  safeDownloadUrl = null;
  download.hidden = true;
  safeDownload.hidden = true;
  openStudio.hidden = true;
  download.removeAttribute('href');
}
function stopConversion() {
  if (convertWorker) convertWorker.terminate();
  convertWorker = null;
  convertButton.disabled = false;
  cancelConvert.hidden = true;
}
function offerDownload(blob, suffix) {
  resetDownload();
  downloadUrl = URL.createObjectURL(blob);
  download.href = downloadUrl;
  download.download = currentFile.name.replace(/\.[^.]+$/i, '') + suffix;
  download.innerHTML = suffix === '-60fps-tiktok-quality.mp4' ? 'Download converted + ghost-frame MP4 <span>↓</span>' :
    suffix === '-tiktok-quality.mp4' ? 'Download ghost-frame MP4 <span>↓</span>' :
    suffix === '-duration-patch.mp4' ? 'Download duration-patched MP4 <span>↓</span>' :
    suffix === '-60fps.mp4' ? 'Download verified 60 fps MP4 <span>↓</span>' :
    suffix === '-faststart.mp4' ? 'Download fast-start MP4 <span>↓</span>' :
    'Download original MP4 (unchanged) <span>↓</span>';
  download.hidden = false;
  openStudio.hidden = false;
}
function freshWorker() {
  if (worker) worker.terminate();
  worker = new Worker('./worker.js', { type: 'module' });
  worker.onerror = () => {
    if (pendingConverted) {
      offerDownload(pendingConverted.blob, '-60fps.mp4');
      pendingConverted = null;
      convertButton.disabled = false;
      setStatus('Conversion passed, but the ghost-frame worker stopped. Download the verified 60 fps file or try again.', 'error');
    } else {
      setStatus('Processing stopped. Try a smaller or different MP4.', 'error');
    }
    processButton.disabled = true;
    durationButton.disabled = true;
    worker.terminate();
    worker = null;
  };
  worker.onmessage = ({ data }) => {
    if (!data.ok) {
      if (data.action === 'ghost' && pendingConverted) {
        offerDownload(pendingConverted.blob, '-60fps.mp4');
        pendingConverted = null;
        convertButton.disabled = false;
        setStatus(`Conversion to 60 fps passed, but the ghost-frame step failed: ${data.error} Download the verified 60 fps file or try again.`, 'error');
        return;
      }
      setStatus(data.error, 'error');
      if (data.action === 'ghost') ghostButton.disabled = false;
      else if (data.action === 'duration') durationButton.disabled = false;
      else processButton.disabled = true;
      return;
    }
    if (data.action === 'inspect') showInspection(data);
    if (data.action === 'process') showOutput(data);
    if (data.action === 'ghost') showGhostOutput(data);
    if (data.action === 'duration') showDurationOutput(data);
  };
}
function line(tag, className, value) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = value;
  return element;
}
function showInspection(result) {
  sourceInfo = result;
  const fps = result.fps.toFixed(2).replace(/\.00$/, '');
  info.replaceChildren(
    line('span', 'info-label', 'VIDEO FOUND'),
    line('strong', '', `${result.codec} · ${result.width}×${result.height} · ${fps} fps`),
    line('small', '', `${result.duration.toFixed(1)} sec · ${result.samples.toLocaleString()} real frames · ${(result.bitrate / 1_000_000).toFixed(1)} Mbps video · ${result.faststart ? 'fast-start ready' : 'metadata can be moved to front'}`),
  );
  if (result.findings.length) {
    const list = document.createElement('ul');
    for (const finding of result.findings) list.append(line('li', '', finding));
    info.append(list);
  }
  info.hidden = false;
  exportHelp.hidden = result.codec === 'H.264' && result.fps >= 59 && result.fps <= 60.1;
  convertButton.disabled = currentFile.size > 250 * 1024 * 1024 ||
    typeof VideoDecoder === 'undefined' || typeof VideoEncoder === 'undefined';
  convertNote.textContent = currentFile.size > 250 * 1024 * 1024 ?
    'This clip exceeds the 250 MB browser conversion limit. Use the free FFmpeg command below, then select that file here for the ghost-frame step.' :
    'This runs both steps in order. Conversion is checked at real 60 fps before ghost frames are added. Your clip keeps its dimensions.';
  const suitable = result.fps >= 59 && result.fps <= 60.1 &&
    result.width >= 360 && result.height >= 360 && result.width <= 4096 && result.height <= 4096;
  processButton.disabled = !suitable;
  ghostButton.disabled = result.codec !== 'H.264' || result.fps < 23 || result.fps > 60.1 || currentFile.size > 2 * 1024 * 1024 * 1024;
  durationButton.disabled = result.fps < 23 || result.fps > 60.1 || currentFile.size > 2 * 1024 * 1024 * 1024;
  processButton.innerHTML = result.faststart ? 'Download original MP4 (unchanged) <span>↗</span>' : 'Prepare fast-start MP4 <span>↗</span>';
  if (!suitable) {
    setStatus(result.fps > 60.1 ? 'Use the combined button above: conversion to 60 fps is verified before ghost frames are added.' :
      result.fps < 59 ? 'This clip is below 60 fps. Use a real 60 fps source for a 60 fps upload.' :
      'Re-export at a supported resolution before uploading.', 'error');
  } else {
    setStatus(result.faststart ? 'Your source is already fast-start. The download will be unchanged. This tool does not add ghost frames.' :
      'This tool will move MP4 metadata to the front without changing frames. It does not add ghost frames.', 'success');
  }
}
function inspectOtherVideo(file) {
  exportHelp.hidden = false;
  processButton.disabled = true;
  ghostButton.disabled = true;
  durationButton.disabled = true;
  convertButton.disabled = true;
  setStatus('Checking video format locally…');
  const probe = new Worker('./convert-bundle.js', { type: 'module' });
  probe.onerror = () => { probe.terminate(); if (file === currentFile) setStatus('Could not read this video in this browser. Use the FFmpeg command shown above.', 'error'); };
  probe.onmessage = ({ data }) => {
    probe.terminate();
    if (file !== currentFile) return;
    if (data.action === 'error') { setStatus(data.error, 'error'); return; }
    sourceInfo = { width: data.width, height: data.height, codec: data.codec, fps: 0 };
    info.replaceChildren(
      line('span', 'info-label', 'VIDEO FOUND'),
      line('strong', '', `${String(data.codec).toUpperCase()} · ${data.width}×${data.height}`),
      line('small', '', `${data.duration ? data.duration.toFixed(1) + ' sec · ' : ''}Convert to 60 fps H.264 MP4 before ghost frames`),
    );
    convertButton.disabled = file.size > 250 * 1024 * 1024 || typeof VideoDecoder === 'undefined' || typeof VideoEncoder === 'undefined';
    convertNote.textContent = convertButton.disabled ? 'This clip needs free FFmpeg conversion on your computer. Select the resulting MP4 here to apply ghost frames.' :
      'This runs MP4 conversion and verifies real 60 fps before adding ghost frames. Your clip keeps its dimensions.';
    setStatus(convertButton.disabled ? 'Use the FFmpeg command above, then select its MP4 output.' : 'Ready to convert to MP4, then apply ghost frames.');
  };
  probe.postMessage({ action: 'inspect', file });
}
function showOutput(result) {
  offerDownload(result.blob, result.changed ? '-faststart.mp4' : '-checked.mp4');
  processButton.disabled = false;
  setStatus(result.changed ? 'Fast-start MP4 prepared; video and audio samples are unchanged. No ghost frames were added.' :
    'This download is exactly your original file. No ghost-frame transform was applied.', 'success');
}
function showDurationOutput(result) {
  offerDownload(result.blob, '-duration-patch.mp4');
  durationButton.disabled = false;
  setStatus(`Duration metadata patch complete. Video and audio samples are unchanged; file size changed by ${(result.outputSize - result.inputSize).toLocaleString()} bytes. TikTok may still recompress or reject it.`, 'success');
}
function showGhostOutput(result) {
  const converted = pendingConverted;
  pendingConverted = null;
  offerDownload(result.blob, converted ? '-60fps-tiktok-quality.mp4' : '-tiktok-quality.mp4');
  download.download = currentFile.name.replace(/\.[^.]+$/i, '') + `${converted ? '-60fps' : ''}-x${result.multiplier}-tiktok-quality.mp4`;
  const playable = converted?.blob || currentFile;
  safeDownloadUrl = URL.createObjectURL(playable);
  safeDownload.href = safeDownloadUrl;
  safeDownload.download = currentFile.name.replace(/\.[^.]+$/i, '') + (converted ? '-60fps-playable.mp4' : '-original-playable.mp4');
  safeDownload.textContent = 'Download playable MP4 instead ↗';
  safeDownload.hidden = false;
  ghostButton.disabled = !sourceInfo || sourceInfo.fps > 60.1 || sourceInfo.fps < 23 || sourceInfo.codec !== 'H.264' || currentFile.size > 2 * 1024 * 1024 * 1024;
  if (converted) convertButton.disabled = false;
  setStatus(`${converted ? `Verified ${converted.checked.width}×${converted.checked.height} at ${converted.checked.fps.toFixed(2)} fps, then applied ghost frames. ` : 'Ghost-frame experiment complete. '}${result.originalFrames.toLocaleString()} real frames, ${result.declaredFrames.toLocaleString()} declared samples (${result.multiplier}×). TikTok may stall while processing this file. If it does, use the playable download instead.`, 'error');
}
function choose(file) {
  stopConversion();
  pendingConverted = null;
  sourceInfo = null;
  resetDownload();
  info.hidden = true;
  exportHelp.hidden = true;
  processButton.disabled = true;
  ghostButton.disabled = true;
  durationButton.disabled = true;
  currentFile = null;
  if (!file) { setStatus('Choose a file to check its format.'); return; }
  if (!/\.(mp4|m4v|mov|webm|mkv|avi|ts|mts|m2ts)$/i.test(file.name)) { setStatus('Choose a common video file such as MP4, MOV, WebM, MKV, AVI, or TS.', 'error'); return; }
  if (file.size > 2 * 1024 * 1024 * 1024 || file.size < 32) { setStatus('Choose a video between 32 bytes and 2 GB.', 'error'); return; }
  currentFile = file;
  info.textContent = `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`;
  info.hidden = false;
  if (/\.mp4$/i.test(file.name)) {
    setStatus('Checking MP4 structure locally…');
    freshWorker();
    worker.postMessage({ action: 'inspect', file });
  } else {
    inspectOtherVideo(file);
  }
}
freshWorker();
fileInput.addEventListener('change', () => choose(fileInput.files[0]));
for (const event of ['dragenter', 'dragover']) drop.addEventListener(event, e => { e.preventDefault(); drop.classList.add('dragging'); });
for (const event of ['dragleave', 'drop']) drop.addEventListener(event, e => { e.preventDefault(); drop.classList.remove('dragging'); });
drop.addEventListener('drop', e => choose(e.dataTransfer.files[0]));
processButton.addEventListener('click', () => {
  if (!currentFile) return;
  resetDownload();
  processButton.disabled = true;
  setStatus('Preparing a valid MP4 locally…');
  worker.postMessage({ action: 'process', file: currentFile });
});
ghostButton.addEventListener('click', () => {
  if (!currentFile || ghostButton.disabled) return;
  resetDownload();
  ghostButton.disabled = true;
  setStatus('Applying the GitHub ghost-frame method locally. Keep this tab open…');
  worker.postMessage({ action: 'ghost', file: currentFile, options: ghostOptions() });
});
durationButton.addEventListener('click', () => {
  if (!currentFile || durationButton.disabled) return;
  resetDownload();
  durationButton.disabled = true;
  setStatus('Changing MP4 duration metadata locally. Video and audio stay untouched…');
  worker.postMessage({ action: 'duration', file: currentFile });
});
convertButton.addEventListener('click', () => {
  if (!currentFile || convertButton.disabled) return;
  resetDownload();
  const file = currentFile;
  const options = ghostOptions();
  convertButton.disabled = true;
  cancelConvert.hidden = false;
  setStatus('Converting locally to 60 fps. Keep this tab open…');
  convertWorker = new Worker('./convert-bundle.js', { type: 'module' });
  convertWorker.onerror = () => {
    stopConversion();
    setStatus('Browser conversion stopped. Try the FFmpeg command shown above.', 'error');
  };
  convertWorker.onmessage = ({ data }) => {
    if (file !== currentFile) return;
    if (data.action === 'progress') setStatus(`Converting locally: ${data.percent}%`);
    if (data.action === 'error') {
      stopConversion();
      setStatus(data.error, 'error');
    }
    if (data.action === 'done') {
      stopConversion();
      if (!sourceInfo || data.checked.width !== sourceInfo.width || data.checked.height !== sourceInfo.height) {
        setStatus('The converted dimensions changed. The ghost-frame step was not run.', 'error');
        return;
      }
      pendingConverted = { blob: data.blob, checked: data.checked };
      convertButton.disabled = true;
      setStatus(`Conversion verified: ${data.checked.width}×${data.checked.height}, ${data.checked.fps.toFixed(2)} fps H.264. Applying ghost frames now…`);
      freshWorker();
      worker.postMessage({ action: 'ghost', file: data.blob, options });
    }
  };
  convertWorker.postMessage({ action: 'convert', file, bitrate: Number(bitrateSelect.value) });
});
cancelConvert.addEventListener('click', () => {
  stopConversion();
  setStatus('Conversion cancelled. Your original file is unchanged.');
});
copyCommand.addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(exportCommand.textContent); copyCommand.textContent = 'Copied'; }
  catch { copyCommand.textContent = 'Select and copy the command'; }
});
bitrateSelect.addEventListener('change', updateExportCommand);
updateExportCommand();
window.addEventListener('pagehide', resetDownload);
