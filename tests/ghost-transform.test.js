import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transformGhost } from '../dist/ghost-transform.js';

test('browser ghost transform matches upstream Python output on H.264/AAC fixture', async () => {
  const source = readFileSync(new URL('./fixture.mp4', import.meta.url));
  const result = await transformGhost(new Blob([source], { type: 'video/mp4' }));
  assert.equal(result.originalFrames, 120);
  assert.equal(result.declaredFrames, 1200);
  assert.equal(result.outputSize, 112241);
  const hash = createHash('sha256').update(new Uint8Array(await result.blob.arrayBuffer())).digest('hex');
  assert.equal(hash, '8687bf27a3c36cb2f4684203294e1638fbf140db1a3c30c8df051d87055ad87e');
});
