import assert from 'node:assert/strict';
import { bakeRelief, brushPigments } from '../src/renderer/textures.js';
import { gridBounds, intersectsRelief, roadChunks } from '../src/renderer/webgl-renderer.js';

const pen = brushPigments();
assert.deepEqual(pen, brushPigments());
assert.equal(pen.byteLength, 256 * 256 * 4);
for (let channel = 0; channel < 4; channel++) {
  const values = pen.filter((_, i) => i % 4 === channel);
  assert.ok(values.some(v => v > 150) && values.some(v => v < 5));
}

const flat = () => new Float32Array(96 * 48).fill(0.5);
const terrain = {
  width: 96,
  height: 48,
  seaLevel: 0.42,
  elevation: flat(),
  vegetation: flat(),
  moisture: flat(),
  temperature: flat(),
};
const index = 24 * 96 + 48;
const { surface, minerals } = bakeRelief(terrain);
assert.equal(surface.byteLength + minerals.byteLength, 8 * 96 * 48);
assert.deepEqual([...surface.slice(index * 4, index * 4 + 4)], [128, 128, 0, 0]);
terrain.elevation[index + 1] = 1;
const ridge = bakeRelief(terrain);
assert.ok(ridge.surface[index * 4] < 128);
assert.equal(ridge.surface[index * 4 + 2], 0);
assert.ok(ridge.minerals[index * 4 + 3] > 0);
for (const focus of [-1, -0.44, 0, 0.7, 1])
  for (const zoom of [0, 0.28, 0.54, 0.75, 1]) {
    const bounds = gridBounds(focus, zoom, 8);
    assert.equal(bounds[0], -1);
    assert.equal(bounds.at(-1), 1);
    assert.ok(bounds.every((x, i) => !i || bounds[i - 1] < x));
  }
const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -1.25, 0, 1];
assert.ok(!intersectsRelief(m, -1, -1, 1, 1, 0.1));
assert.ok(intersectsRelief(m, -1, -1, 1, 1, 0.4));
assert.ok(!intersectsRelief(m, 2, -1, 3, 1, 0.4));
const vertices = [];
for (const [x, z, kind] of [
  [0.9, 0.8, 4],
  [0.2, 0.25, 4],
  [0.8, 0.7, 0],
  [0.65, 0.5, 0],
  [0.1, 0.2, 0],
  [0.4, 0.15, 0],
]) {
  for (let side = 0; side < 2; side++) vertices.push(x, z, 0, 0, side, 0, kind, 1);
}
const indices = [0, 2, 1, 1, 2, 3, 4, 6, 5, 5, 6, 7, 8, 10, 9, 9, 10, 11];
const { sorted, chunks } = roadChunks(vertices, indices);
assert.deepEqual(
  [...sorted].sort((a, b) => a - b),
  indices.slice().sort((a, b) => a - b),
);
assert.deepEqual([...sorted.slice(-6)], indices.slice(0, 6));
for (const b of chunks)
  for (const j of sorted.slice(b.start, b.end)) {
    assert.ok(b.x0 < vertices[j * 8] * 2 - 1 && b.x1 > vertices[j * 8] * 2 - 1);
    assert.ok(b.z0 < vertices[j * 8 + 1] * 2 - 1 && b.z1 > vertices[j * 8 + 1] * 2 - 1);
  }

import { seasonalPigments } from '../src/renderer/webgl-renderer.js';
assert.deepEqual(seasonalPigments(), [0, 0, 0, 0]);
for (const [season, term] of [3, 8, 16, 22].entries()) {
  const values = seasonalPigments(term);
  assert.ok(values[season] > .95);
  assert.equal(values, seasonalPigments(term + 24));
  assert.equal(values, seasonalPigments(term - 24));
}

// Atmospheric effects share one immutable strip per material. The pen
// must come to a point at both ends of each stroke.
const {airMeshes,airKinds} = await import('../src/renderer/air.js');
for (const [name, mesh] of Object.entries(airMeshes)) {
  assert.ok(airKinds[name] > 5);
  assert.ok(mesh.every(Number.isFinite));
  assert.equal(mesh.length % 18, 0);
}
const curl = airMeshes.curl;
assert.deepEqual(curl.slice(0, 3), curl.slice(6, 9));
assert.deepEqual(curl.slice(-18, -15), curl.slice(-6, -3));
assert.ok(airMeshes.steam.length/18 <= 80);
console.log('PASS relief.test.mjs');
