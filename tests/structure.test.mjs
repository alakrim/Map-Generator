import { MapCamera } from '../src/renderer/camera.js';
import assert from 'node:assert/strict';
import { buildStructure, bakeHeightShadow } from '../src/index.js';
import { buildStructure as bundled } from '../dist/atlas-sdk.js';

for (const roof of ['hip', 'gable'])
  for (const cover of ['board', 'tile', 'thatch']) {
    const spec = Object.freeze({
      roof,
      cover,
      seed: 323,
      storeys: 2,
      bays: 5,
      sweep: 0.17,
      foundation: 0.34,
    });
    const mesh = buildStructure(spec);
    assert.deepEqual(mesh, bundled(spec));
    assert.deepEqual(mesh, buildStructure(spec));
    assert.notDeepEqual(mesh, buildStructure({ ...spec, seed: 324 }));
    assert.ok(mesh instanceof Float32Array && mesh.length % 18 === 0);
    assert.ok(mesh.every((v, i) => Number.isFinite(v) && (i % 6 < 3 || (v >= 0 && v <= 1))));
    assert.ok(buildStructure({ ...spec, detail: 0 }).length < mesh.length / 2);
    assert.ok(buildStructure({ ...spec, roofOnly: true }).length < mesh.length);
  }
for (const bad of [
  { seed: -1 },
  { pitch: Infinity },
  { width: 0 },
  { sweep: NaN },
  { cover: 'fire' },
  { bays: 2.1 },
  { storeys: 200 },
  { frame: -1 },
]) {
  assert.throws(() => buildStructure(bad), RangeError);
}
assert.ok(buildStructure({ storeys: 4, bays: 9, roof: 'hip' }).length < 18 * 25000);
console.log('Structure geometry, limits, materials and SDK parity passed.');
const camera = new MapCamera();
camera.minDistance = 0.004;
camera.distance = 0.006;
camera.updateMatrices();
// Extract the near plane from the perspective projection.
const near = camera.proj[14] / (camera.proj[10] - 1);
assert.ok(near > 0 && near < camera.distance * 0.2);
camera.distance = 0.13;
camera.updateMatrices();
assert.ok(Math.abs(camera.proj[14] / (camera.proj[10] - 1) - 0.012) < 1e-6);
const vertices = (y) => [-1, y, -1, 1, 1, 1, 1, y, -1, 1, 1, 1, 0, y, 1, 1, 1, 1];
const plane = new Float32Array([...vertices(2), ...vertices(1)]);
const shadow = bakeHeightShadow(plane, { span: 9, size: 9, dx: 1, dz: 0 });
assert.equal(shadow.heights[4 * 9 + 6], 2);
assert.equal(shadow.heights[4 * 9 + 4], 0);
assert.deepEqual(
  shadow,
  bakeHeightShadow(new Float32Array([...vertices(1), ...vertices(2)]), { span: 9, size: 9, dx: 1, dz: 0 }),
);
assert.throws(() => bakeHeightShadow(plane, { size: 5000 }), RangeError);
assert.throws(() => bakeHeightShadow(new Float32Array(2)), TypeError);
