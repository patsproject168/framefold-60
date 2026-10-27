import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { patchDuration } from '../dist/duration-patch.js';
import { inspectFile } from '../dist/safe-processor.js';

function mdat(file) {
  const b = Buffer.from(file);
  for (let p = 0; p + 8 <= b.length;) {
    const size = b.readUInt32BE(p);
    if (size < 8 || p + size > b.length) break;
    if (b.toString('ascii', p + 4, p + 8) === 'mdat') return b.subarray(p, p + size);
    p += size;
  }
  throw new Error('Missing mdat');
}

test('duration patch preserves encoded samples and real frame rate when moov precedes mdat', async () => {
  const source = readFileSync(new URL('./fixture.mp4', import.meta.url));
  const { blob } = await patchDuration(new Blob([source], { type: 'video/mp4' }));
  const output = Buffer.from(await blob.arrayBuffer());
  const checked = await inspectFile(blob);
  assert.equal(checked.samples, 120);
  assert.equal(checked.fps, 60);
  assert.deepEqual(mdat(output), mdat(source));
  assert.ok(output.includes(Buffer.from('Patched by Compressbase')));
  assert.equal(output.subarray(4, 8).toString('ascii'), 'ftyp');
});
