// Lay roads over a host's fixed county graph. One least-cost tree per county
// lets neighbouring journeys use the same trunk down a valley. No DOM or RNG.
export function traceCorridors({ width, height, raster, centres, links, cost, altitude }) {
  const size = width * height;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    size > 16777216 ||
    raster.length !== size ||
    (cost && cost.length !== size) ||
    (altitude && altitude.length !== size)
  )
    throw new RangeError('Invalid corridor grid');
  const n = centres.length,
    roots = new Set(centres);
  if (roots.size !== n) throw new RangeError('Duplicate centre');
  for (let i = 0; i < size; i++) {
    const c = raster[i];
    if (
      !Number.isInteger(c) ||
      c < -1 ||
      c >= n ||
      (cost && (!Number.isInteger(cost[i]) || cost[i] < 1 || cost[i] > 65535)) ||
      (altitude && (!Number.isInteger(altitude[i]) || Math.abs(altitude[i]) > 100000))
    )
      throw new RangeError('Invalid corridor cell');
  }
  const dist = new Float64Array(size).fill(Infinity);
  const parent = new Int32Array(size).fill(-1);
  // A heap of grid indices, including a reverse index for decrease-key.
  const entries = [],
    where = new Int32Array(size).fill(-1);
  function before(a, b) {
    return dist[a] < dist[b] || (dist[a] === dist[b] && a < b);
  }
  function write(i, cell) {
    entries[i] = cell;
    where[cell] = i;
  }
  function relax(cell, from, value) {
    if (value >= dist[cell]) return;
    parent[cell] = from;
    dist[cell] = value;
    let k = where[cell] < 0 ? entries.length : where[cell];
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (!before(cell, entries[p])) break;
      write(k, entries[p]);
      k = p;
    }
    write(k, cell);
  }
  function take() {
    const a = entries[0],
      tail = entries.pop();
    where[a] = -1;
    if (entries.length) {
      let k = 0;
      while (2 * k + 1 < entries.length) {
        let j = 2 * k + 1;
        if (j + 1 < entries.length && before(entries[j + 1], entries[j])) j++;
        if (!before(entries[j], tail)) break;
        write(k, entries[j]);
        k = j;
      }
      write(k, tail);
    }
    return a;
  }
  for (let id = 0; id < n; id++) {
    const i = centres[id];
    if (!Number.isInteger(i) || raster[i] !== id) throw new RangeError('Centre outside county');
    relax(i, -1, 0);
  }
  const shores = Array.from({ length: n }, () => []);
  const gates = new Map();
  const key = (a, b) => Math.min(a, b) * n + Math.max(a, b);
  function crossing(i, j, diag = false) {
    const slope = altitude ? Math.abs(altitude[i] - altitude[j]) : 0;
    return (diag ? 14 : 10) * ((cost ? cost[i] + cost[j] : 2) + Math.floor(slope / 24));
  }
  const offsets = [-width, 1, width, -1, -width + 1, width + 1, width - 1, -width - 1];
  while (entries.length) {
    const i = take(),
      a = raster[i],
      x = i % width;
    for (let d = 0; d < 8; d++) {
      const j = i + offsets[d];
      if (
        j < 0 ||
        j >= size ||
        ((d === 1 || d === 4 || d === 5) && x === width - 1) ||
        ((d === 3 || d === 6 || d === 7) && x === 0)
      )
        continue;
      const b = raster[j];
      if (d >= 4) {
        const dx = d < 6 ? 1 : -1;
        if (b !== a || raster[i + dx] !== a || raster[j - dx] !== a) continue;
      }
      if (b === a) relax(j, i, dist[i] + crossing(i, j, d >= 4));
      else if (b === -1) shores[a].push([i, j]);
      else if (Number.isFinite(dist[j])) {
        const id = key(a, b),
          score = dist[i] + dist[j] + crossing(i, j);
        const old = gates.get(id);
        if (!old || old.score > score) gates.set(id, { score, left: a < b ? i : j, right: a < b ? j : i });
      }
    }
  }
  function inland(i) {
    const cells = [];
    while (i !== -1) {
      cells.push(i);
      i = parent[i];
    }
    return cells;
  }
  // Start and land only on the two requested shores. A water search avoids
  // drawing a straight ferry across a headland or through a third county.
  function ferry(a, b) {
    const seen = new Int32Array(size).fill(-1),
      q = [];
    for (const [land, water] of shores[a])
      if (seen[water] < 0) {
        seen[water] = land;
        q.push(water);
      }
    for (const i of q) {
      for (let d = 0; d < 4; d++) {
        if ((d === 1 && i % width === width - 1) || (d === 3 && i % width === 0)) continue;
        const j = i + offsets[d];
        if (raster[j] === b && Number.isFinite(dist[j])) {
          const water = [];
          let k = i;
          while (raster[k] === -1) {
            water.push(k);
            k = seen[k];
          }
          return { left: k, right: j, water: water.reverse() };
        }
        if (raster[j] === -1 && seen[j] < 0) {
          q.push(j);
          seen[j] = i;
        }
      }
    }
    return null;
  }
  return links.map(({ a, b, sea = false }) => {
    if (!Number.isInteger(a) || !Number.isInteger(b) || a === b || Math.min(a, b) < 0 || Math.max(a, b) >= n)
      throw new RangeError('Invalid corridor endpoints');
    const gate = sea ? ferry(a, b) : gates.get(key(a, b));
    if (!gate) return null;
    const left = sea || a < b ? gate.left : gate.right,
      right = sea || a < b ? gate.right : gate.left;
    const approach = inland(left).reverse(),
      water = gate.water ?? [];
    return {
      cells: Uint32Array.from([...approach, ...water, ...inland(right)]),
      departure: approach.length - 1,
      arrival: approach.length + water.length,
    };
  });
}
