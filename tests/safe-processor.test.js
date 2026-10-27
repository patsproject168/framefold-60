import { mkdtempSync, readFileSync, rmSync, rmdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectFile, prepareFile } from '../dist/safe-processor.js';

const fixtureDirectory = mkdtempSync(join(tmpdir(), 'framefold-tests-'));
after(() => {
  for (const name of ['fixture.mp4', 'fixture-tail.mp4']) rmSync(join(fixtureDirectory, name), { force: true });
  rmdirSync(fixtureDirectory);
});
const fixture = (name, faststart) => {
  const output = join(fixtureDirectory, name);
  execFileSync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=60',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '2',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    ...(faststart ? ['-movflags', '+faststart'] : []), output,
  ], { stdio: 'pipe' });
  return new Blob([readFileSync(output)], { type: 'video/mp4' });
};
const boxTypes = bytes => {
  const types = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at + 8 <= bytes.length;) {
    const size = view.getUint32(at);
    types.push(String.fromCharCode(...bytes.subarray(at + 4, at + 8)));
    at += size;
  }
  return types;
};

test('keeps an already fast-start 60 fps clip byte-for-byte', async () => {
  const input = fixture('fixture.mp4', true);
  const inspection = await inspectFile(input);
  assert.equal(inspection.faststart, true);
  assert.equal(inspection.fps, 60);
  const prepared = await prepareFile(input);
  assert.equal(prepared.changed, false);
  assert.deepEqual(new Uint8Array(await prepared.blob.arrayBuffer()), new Uint8Array(await input.arrayBuffer()));
});

test('moves metadata before media without changing frame count or file size', async () => {
  const input = fixture('fixture-tail.mp4', false);
  const before = await inspectFile(input);
  assert.equal(before.faststart, false);
  assert.equal(before.fps, 60);
  const prepared = await prepareFile(input);
  assert.equal(prepared.changed, true);
  assert.equal(prepared.blob.size, input.size);
  const after = await inspectFile(prepared.blob);
  assert.equal(after.faststart, true);
  assert.equal(after.samples, before.samples);
  assert.equal(after.fps, before.fps);
  const types = boxTypes(new Uint8Array(await prepared.blob.arrayBuffer()));
  assert.ok(types.indexOf('moov') < types.indexOf('mdat'));
});

test('rejects broken MP4 and oversized files before processing', async () => {
  await assert.rejects(inspectFile(new Blob([new Uint8Array(32)])), /MP4/);
  await assert.rejects(inspectFile({ size: 2 * 1024 * 1024 * 1024 + 1 }), /2 GB/);
});
