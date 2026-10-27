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

test('repository multiplier and metadata comment options change only the declared output', async () => {
  const source = readFileSync(new URL('./fixture.mp4', import.meta.url));
  const result = await transformGhost(new Blob([source], { type: 'video/mp4' }), { multiplier: 2, comment: 'TestTag123' });
  assert.equal(result.originalFrames, 120);
  assert.equal(result.declaredFrames, 240);
  assert.equal(result.multiplier, 2);
  const output = new Uint8Array(await result.blob.arrayBuffer());
  assert.ok(Buffer.from(output).includes(Buffer.from('TestTag123')));
  assert.equal(createHash('sha256').update(output).digest('hex'), 'e18e0ddb06a889718581f682d23ea01f7c07c99ba33c841cf2d744f17c527468');
});
