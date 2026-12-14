import assert from 'node:assert/strict';
import { traceCorridors } from '../src/index.js';
import { traceCorridors as bundled } from '../dist/atlas-sdk.js';
const grid = {
  width: 6,
  height: 3,
  raster: [0, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0, 1, 1, 1],
  centres: [6, 11],
  cost: Array(18).fill(1),
  links: [
    { a: 0, b: 1 },
    { a: 1, b: 0 },
  ],
};
grid.cost[8] = 400;
const [there, back] = traceCorridors(grid);
assert.deepEqual(there.cells, back.cells.slice().reverse());
assert.equal(there.cells.includes(8), false);
assert.deepEqual(bundled(grid), traceCorridors(grid));
const shore = {
  ...grid,
  raster: [0, 0, -1, -1, 1, 1, 0, 0, -1, 2, 1, 1, 0, 0, -1, 2, 1, 1],
  centres: [6, 11, 9],
  links: [
    { a: 0, b: 1, sea: true },
    { a: 0, b: 1 },
  ],
};
const [boat, dry] = traceCorridors(shore);
assert.equal(dry, null);
assert.equal(shore.raster[boat.cells[boat.departure]], 0);
assert.equal(shore.raster[boat.cells[boat.arrival]], 1);
assert.deepEqual([...boat.cells.slice(boat.departure + 1, boat.arrival)], [2, 3]);
assert.throws(() => traceCorridors({ ...grid, centres: [6, 6] }), RangeError);
assert.throws(() => traceCorridors({ ...grid, cost: [1] }), RangeError);
assert.equal(
  traceCorridors({
    width: 3,
    height: 2,
    raster: [-1, -1, 0, 1, -1, -1],
    centres: [2, 3],
    links: [{ a: 0, b: 1 }],
  })[0],
  null,
);
console.log('PASS corridors.test.mjs');
