import { createRng } from '../core/rng.js';

// A host supplies dimensions in its local units. Y is up, the entrance faces
// +Z. One unindexed buffer can be batched, exported or drawn without WebGL.
export function buildStructure(spec = {}) {
  return assembleStructure(spec);
}

// Optional window ranges let hosts relight individual rooms without guessing
// from paint colours. Positions, including side screens, are in model space.
export function buildStructureWithWindows(spec = {}) {
  const windows = [];
  const mesh = assembleStructure(spec, windows);
  return { mesh, windows };
}
function assembleStructure(spec, windows) {
  const num = (key, fallback, min, max, integer = false) => {
    const n = spec[key] === undefined ? fallback : spec[key];
    if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n)))
      throw new RangeError('Invalid structure ' + key);
    return n;
  };
  const rng = createRng(num('seed', 1, 0, 0xffffffff, true));
  const w = num('width', 12, 0.01, 1e5),
    d = num('depth', 8, 0.01, 1e5),
    h = num('height', 5, 0.01, 1e5);
  const bays = num('bays', 3, 1, 9, true),
    levels = num('storeys', 1, 1, 4, true);
  const rise = num('pitch', 0.36, 0.06, 0.85),
    sweep = num('sweep', 0, 0, 0.4);
  const eaves = num('overhang', 0.12, 0, 0.4) * Math.min(d, w);
  const base = num('foundation', 0.09, 0, 1.5) * h;
  const near = num('detail', 1, 0, 1, true) === 1;
  const form = spec.roof === undefined ? 'hip' : spec.roof;
  const finish = spec.cover === undefined ? 'tile' : spec.cover;
  if (!['hip', 'gable'].includes(form) || !['thatch', 'tile', 'board'].includes(finish))
    throw new RangeError('Unknown roof or cover');
  const wood = num('frame', 0x773f28, 0, 0xffffff, true),
    plaster = num('wall', 0xe8cda0, 0, 0xffffff, true);
  const cover = num('surface', finish === 'thatch' ? 0xc29450 : 0x38545c, 0, 0xffffff, true);
  const trim = num('trim', 0xc89b59, 0, 0xffffff, true),
    screen = num('window', 0x584436, 0, 0xffffff, true);
  const wear = num('wear', 0.2, 0, 1);
  const finishRng = createRng(rng.seed ^ 0x96a71235);
  const data = [];
  function tri(a, b, c, col, k = 1) {
    const r = Math.min(1, ((col >> 16) * k) / 255),
      g = Math.min(1, (((col >> 8) & 255) * k) / 255),
      blue = Math.min(1, ((col & 255) * k) / 255);
    for (const p of [a, b, c]) data.push(p[0], p[1], p[2], r, g, blue);
  }
  function quad(a, b, c, d, col, k) {
    tri(a, b, c, col, k);
    tri(a, c, d, col, k);
  }
  // Closed timber members, including the soffits seen from the courtyard.
  function block(x, y, z, width, height, depth, col, gain = 1) {
    const l = x - width / 2,
      r = x + width / 2,
      f = z + depth / 2,
      b = z - depth / 2,
      t = y + height;
    const ring = [
        [l, y, f],
        [r, y, f],
        [r, y, b],
        [l, y, b],
      ],
      cap = ring.map(([a, , c]) => [a, t, c]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      quad(ring[i], ring[j], cap[j], cap[i], col, gain * [1, 0.81, 0.74, 0.92][i]);
    }
    quad(cap[0], cap[1], cap[2], cap[3], col, gain * 1.04);
    quad(ring[3], ring[2], ring[1], ring[0], col, gain * 0.65);
  }
  function windowPanel(x, y, z, width, height, depth, nx, nz, brightness) {
    const first = data.length / 6;
    block(x, y, z, width, height, depth, screen, brightness);
    if (windows)
      windows.push({
        first,
        count: data.length / 6 - first,
        x,
        y: y + height / 2,
        z,
        nx,
        nz,
        width: nx ? depth : width,
        height,
      });
  }
  const thick = Math.min(h * 0.074, (w / bays) * 0.14, d * 0.1);
  function roof(y, width, depth, top) {
    const a = width / 2,
      b = depth / 2,
      peak = depth * rise;
    const ridge = form === 'hip' ? a - Math.min(b * 0.78, a * 0.72) : a;
    const straw = finish === 'thatch',
      tile = finish === 'tile';
    const strips = near ? Math.min(48, Math.max(14, Math.round((width / h) * 12))) : 6;
    const rings = near ? 6 : 2;
    const rim = Math.min(depth * 0.056, thick * (straw ? 1.7 : 0.95));
    // The four faces share hip lines. t is distance down the slope. A
    // fourth-power lift confines the flare to the ends of the eaves.
    function at(side, u, t, dy = 0) {
      const x = u * (ridge + (a - ridge) * t);
      const arc = 1 - t - (tile ? 0.54 : 0.14) * t * (1 - t);
      return [x, y + peak * (arc + sweep * t * u ** 4) + dy, side * b * t];
    }
    // Curl or lose the ends of small bundles while keeping adjacent edges
    // welded. A separate stream preserves the roof shape across repaints.
    const fringe = Array.from({ length: strips + 1 }, () => finishRng.range(0.21, 0.98) * wear);
    const below = ([x, p, z]) => [x, p - rim, z];
    for (const side of [-1, 1]) {
      for (let i = 0; i < strips; i++) {
        const l = (i * 2) / strips - 1,
          r = ((i + 1) * 2) / strips - 1;
        const tint = 1 + rng.range(-0.1, 0.07) * (1 + wear);
        const scuff = finishRng.range(0, 1) * wear;
        for (let j = 0; j < rings; j++) {
          const t = j / rings,
            v = (j + 1) / rings;
          const p = at(side, l, t),
            q = at(side, r, t),
            s = at(side, l, v),
            u = at(side, r, v);
          const band = (j % 2 ? 0.92 : 1) * (1 - 0.18 * scuff * finishRng.next());
          quad(p, q, u, s, cover, tint * (0.83 + 0.28 * t) * band);
          if (near && tile) {
            // Thin dark joint below each course. Offset above the slope.
            const gap = (v - t) * 0.085;
            quad(
              at(side, l, v - gap, rim * 0.052),
              at(side, r, v - gap, rim * 0.052),
              at(side, r, v, rim * 0.052),
              at(side, l, v, rim * 0.052),
              cover,
              0.56,
            );
          }
          if (near) {
            quad(below(p), below(q), below(u), below(s), wood, 0.62);
            if (tile) {
              // A raised seam and a narrow highlight alongside its shadow.
              const rib = (k, up) => at(side, l + 0.38 / strips, k, up);
              quad(p, rib(t, rim * 0.44), rib(v, rim * 0.44), s, cover, 1.3);
              quad(
                rib(t, rim * 0.44),
                at(side, l + 0.76 / strips, t),
                at(side, l + 0.76 / strips, v),
                rib(v, rim * 0.44),
                cover,
                0.71,
              );
            } else if (finish === 'board') {
              quad(p, at(side, l + 0.24 / strips, t), at(side, l + 0.24 / strips, v), s, cover, 0.59);
            } else if (straw) {
              const lip = rim * rng.range(0.24, 0.63);
              const edge = (u, k) => at(side, u, v + 0.028 + 0.039 * fringe[k], -lip * (1 + fringe[k]));
              quad(s, u, edge(r, i + 1), edge(l, i), cover, tint * 1.16);
              const tip = (l + r) / 2;
              tri(
                at(side, tip, t, rim * 0.09),
                edge(l, i),
                at(side, tip, v + 0.04, -lip),
                cover,
                tint * 0.81,
              );
            }
          }
        }
        const p = at(side, l, 1),
          q = at(side, r, 1);
        quad(p, q, below(q), below(p), straw ? cover : wood, straw ? tint * 0.73 : 0.77);
        if (near && !straw)
          quad(
            [p[0], p[1], p[2] + side * rim * 0.02],
            [q[0], q[1], q[2] + side * rim * 0.02],
            [q[0], q[1] - rim * 0.28, q[2] + side * rim * 0.02],
            [p[0], p[1] - rim * 0.28, p[2] + side * rim * 0.02],
            trim,
          );
      }
    }
    for (const sign of [-1, 1]) {
      if (form === 'gable') {
        // End wall fills the curved profile up to the verge.
        for (let j = 0; j < rings; j++) {
          const v = j / rings,
            t = (j + 1) / rings;
          const a = at(1, sign, v),
            b = at(-1, sign, v),
            c = at(-1, sign, t),
            f = at(1, sign, t);
          if (j === 0) tri(a, c, f, plaster, 0.84);
          else quad(a, b, c, f, plaster, 0.84);
        }
        const l = at(-1, sign, 1),
          r = at(1, sign, 1);
        quad(l, r, [r[0], y - rim, r[2]], [l[0], y - rim, l[2]], wood);
      } else {
        const steps = near ? 12 : 4;
        const end = (u, t) => {
          const p = at(1, sign, t);
          return [p[0], p[1] - peak * sweep * t * (1 - u ** 4), u * p[2]];
        };
        for (let i = 0; i < steps; i++) {
          const l = (2 * i) / steps - 1,
            r = (2 * (i + 1)) / steps - 1;
          for (let j = 0; j < rings; j++) {
            const t = j / rings,
              v = (j + 1) / rings;
            const p = end(l, t),
              q = end(r, t),
              a = end(r, v),
              b = end(l, v);
            if (j === 0) tri(p, a, b, cover, 0.8);
            else quad(p, q, a, b, cover, i % 2 ? 0.85 : 0.78);
          }
          const p = end(l, 1),
            q = end(r, 1);
          quad(p, q, below(q), below(p), wood, 0.76);
        }
      }
      if (near && tile)
        for (const side of [-1, 1])
          for (let j = 0; j < rings; j++) {
            const start = at(side, sign, j / rings),
              stop = at(side, sign, (j + 1) / rings);
            const rail = ([x, y, z], s) => [x + s * rim, y + rim * 0.72, z - side * sign * s * rim * 0.45];
            for (const s of [-1, 1])
              quad(start, stop, rail(stop, s), rail(start, s), cover, s === 1 ? 1.24 : 0.8);
            quad(rail(start, -1), rail(start, 1), rail(stop, 1), rail(stop, -1), trim, 0.88);
          }
    }
    block(0, y + peak - rim * 0.24, 0, ridge * 2 + rim * 2, rim * 1.4, rim * 1.75, straw ? wood : cover);
    if (near && tile && top) {
      block(0, y + peak + rim, 0, ridge * 2 + rim * 2, rim * 0.28, rim * 1.42, trim);
      if (sweep > 0.12)
        for (const s of [-1, 1])
          for (let i = 0; i < 3; i++)
            block(
              s * (ridge + rim * i * 0.53),
              y + peak + rim * (0.45 + i * 0.58),
              0,
              rim * 1.28,
              rim * 1.6,
              rim * 1.5,
              trim,
            );
    }
  }
  if (spec.roofOnly === true) {
    roof(0, w, d, true);
    return new Float32Array(data);
  }
  if (base > 0) {
    if (base > h * 0.25) {
      for (const z of [-0.42, 0.42])
        for (let i = 0; i <= bays; i++)
          block(w * 0.94 * (i / bays - 0.5), 0, d * z, thick * 1.24, base, thick * 1.24, wood);
    } else block(0, 0, 0, w * 1.03, base, d * 1.04, 0x897d68);
    block(0, base * 0.85, 0, w * 1.05, base * 0.15, d * 1.06, 0xb7aa8c);
  }
  for (let floor = 0; floor < levels; floor++) {
    const scale = 1 - floor * 0.105,
      W = w * scale,
      D = d * scale,
      H = h * (floor ? 0.84 : 1);
    const y = base + (floor ? 1 + (floor - 1) * 0.84 : 0) * h;
    const bay = W / bays,
      T = thick * scale,
      F = D * 0.39;
    block(0, y, 0, W, H, D * 0.78, plaster);
    // End frames and recessed side screens read from a street corner too.
    if (near)
      for (const side of [-1, 1]) {
        const x = side * W * 0.5;
        block(x, y + H * 0.84, 0, T, T * 1.6, D * 0.98, wood);
        windowPanel(x, y + H * 0.27, 0, T * 0.6, H * 0.47, D * 0.38, side, 0, 0.85);
        for (const s of [-1, 1]) {
          block(x, y, s * D * 0.34, T, H, T, wood);
          block(x + side * T * 0.32, y + H * 0.27, s * D * 0.18, T * 0.24, H * 0.47, T * 0.44, wood);
          block(x + side * T * 0.32, y + H * (0.49 + s * 0.235), 0, T * 0.38, T * 0.48, D * 0.43, wood);
        }
        block(x + side * T * 0.32, y + H * 0.27, 0, T * 0.34, H * 0.47, T * 0.32, wood);
      }
    for (const side of [-1, 1]) {
      for (let i = 0; i < bays; i++) {
        const x = (i + 0.5 - bays / 2) * bay;
        const door = floor === 0 && side === 1 && i === Math.floor(bays / 2);
        const start = door ? 0 : 0.26 * H,
          span = bay * (door ? 0.73 : 0.68),
          z = side * (F + T * 0.18);
        const value = rng.range(0.89, 1.04);
        if (door) {
          block(x, y, z, span, H * 0.78, T * 0.48, wood, value);
          // Broad vertical planks, narrow seams and two iron cross rails.
          if (near) {
            for (let k = 0; k < 6; k++) {
              const u = x + span * ((k + 0.5) / 6 - 0.5);
              // A thin finish on an already solid door only needs its front face.
              const at = (sign, t) => [u + sign * span * 0.0775, y + t * H, z + side * T * 0.29];
              quad(at(-1, 0), at(1, 0), at(1, 0.77), at(-1, 0.77), wood, finishRng.range(0.78, 1.18));
            }
            for (const t of [0.11, 0.54])
              block(x, y + t * H, z + side * T * 0.327, span, T * 0.32, T * 0.14, wood, 0.59);
          }
        } else windowPanel(x, y + start, z, span, H * 0.78 - start, T * 0.48, 0, side, value);
        if (near) {
          const front = z + side * T * 0.32;
          const bars = door ? 2 : 4;
          for (let k = 0; k <= bars; k++)
            block(
              x + span * (k / bars - 0.5),
              y + start,
              front,
              T * 0.23,
              H * 0.78 - start,
              T * 0.24,
              wood,
              0.74,
            );
          for (const k of [start, H * 0.62, H * 0.78])
            block(x, y + k, front, span + T * 0.6, T * 0.3, T * 0.28, wood, 0.81);
          if (door)
            for (const s of [-1, 1])
              block(
                x + s * T * 0.45,
                y + H * 0.36,
                front + side * T * 0.17,
                T * 0.3,
                T * 0.52,
                T * 0.25,
                trim,
              );
        }
      }
      const z = side * D * 0.477;
      block(0, y + H * 0.84, z, W + T, T * 1.6, T, wood);
      if (near) block(0, y + H * 0.876, z + side * T * 0.52, W + T, T * 0.27, T * 0.22, trim);
      for (let i = 0; i <= bays; i++) {
        const x = (i / bays - 0.5) * (W - T);
        block(x, y, z, T, H, T, wood, 1 - rng.next() * wear * 0.23);
        if (near) {
          block(x, y, z, T * 1.54, T * 1.32, T * 1.54, 0x897c69);
          block(x, y + H - T * 1.61, z, T * 2.15, T * 0.83, T * 2.15, wood);
          block(x, y + H - T * 0.92, z, T * 3.2, T * 0.93, T * 1.46, trim, 0.84);
          if (floor) block(x, y, z + side * T, T * 0.56, H * 0.36, T * 0.56, wood);
        }
      }
      if (floor) block(0, y + H * 0.31, z + side * T, W, T * 0.46, T * 0.65, wood);
    }
    // Water marks and joints at the foot of the wall. Low-cost angled
    // quads keep the perimeter irregular without increasing the footprint.
    if (near && floor === 0)
      for (const side of [-1, 1]) {
        const n = bays * 3;
        for (let j = 0; j < n; j++) {
          const a = W * (j / n - 0.5),
            b = W * ((j + 1) / n - 0.5),
            z = side * (F + T * 0.04);
          const patina = 0.81 - wear * finishRng.range(0.06, 0.27);
          const height = H * wear * finishRng.range(0.05, 0.21);
          if (height > 0)
            quad([a, y, z], [b, y, z], [b, y + height, z], [a, y + 0.62 * height, z], plaster, patina);
          if (base > 0 && base <= h * 0.25) {
            const x = W * 1.03 * ((j + 0.5) / n - 0.5);
            block(
              x,
              base * 0.03,
              side * D * 0.52,
              W / n,
              base * 0.76,
              T * 0.18,
              0x948677,
              finishRng.range(0.71, 1.12),
            );
          }
        }
      }
    const last = floor === levels - 1;
    if (near && last) {
      // Projecting rafters tie the columns into the eaves.
      for (let j = 0; j <= 2 * bays; j++)
        block(
          (j / bays - 1) * (W - T) * 0.5,
          y + H - T * 0.48,
          0,
          T * 0.44,
          T * 0.54,
          D + 1.86 * eaves,
          wood,
        );
    }
    if (last) roof(y + H, W + 2 * eaves, D + 2 * eaves, true);
    else {
      block(0, y + H - T, 0, W, T, D, wood);
      // Skirt roof stops at the next floor. Keep the centre clear.
      const ax = W / 2 + eaves,
        az = D / 2 + eaves;
      const corner = (s, t, k) => [
        s * (ax - eaves * k),
        y + H - T - eaves * 0.35 * (1 - k),
        t * (az - eaves * k),
      ];
      if (eaves > 0)
        for (const s of [-1, 1])
          for (const axis of [0, 1]) {
            const p = (j, k) => (axis ? corner(s, j, k) : corner(j, s, k));
            quad(p(-1, 0), p(1, 0), p(1, 1), p(-1, 1), cover);
          }
    }
  }
  return new Float32Array(data);
}

// Orthographic projection along a directional light. Store the highest
// occluder at each ground texel in model units. Reuse across camera moves.
export function bakeHeightShadow(mesh, { size = 512, span = 32, dx = 0.74, dz = -0.48 } = {}) {
  if (!(mesh instanceof Float32Array) || mesh.length % 18 !== 0)
    throw new TypeError('Expected XYZ RGB triangles');
  if (
    !Number.isInteger(size) ||
    size < 1 ||
    size > 2048 ||
    !Number.isFinite(span) ||
    span <= 0 ||
    !Number.isFinite(dx) ||
    !Number.isFinite(dz)
  )
    throw new RangeError('Invalid shadow projection');
  const heights = new Float32Array(size * size);
  const mid = (size - 1) / 2,
    scale = size / span;
  for (let i = 0; i < mesh.length; i += 18) {
    const ay = mesh[i + 1],
      by = mesh[i + 7],
      cy = mesh[i + 13];
    if (Math.max(ay, by, cy) <= 0) continue;
    const ax = (mesh[i] + ay * dx) * scale + mid,
      az = (mesh[i + 2] + ay * dz) * scale + mid;
    const bx = (mesh[i + 6] + by * dx) * scale + mid,
      bz = (mesh[i + 8] + by * dz) * scale + mid;
    const cx = (mesh[i + 12] + cy * dx) * scale + mid,
      cz = (mesh[i + 14] + cy * dz) * scale + mid;
    const ux = bx - ax,
      uz = bz - az,
      vx = cx - ax,
      vz = cz - az;
    const area = ux * vz - uz * vx;
    if (Math.abs(area) < 1e-8) continue;
    const left = Math.max(0, Math.ceil(Math.min(ax, bx, cx))),
      right = Math.min(size - 1, Math.floor(Math.max(ax, bx, cx)));
    const top = Math.max(0, Math.ceil(Math.min(az, bz, cz))),
      bottom = Math.min(size - 1, Math.floor(Math.max(az, bz, cz)));
    for (let z = top; z <= bottom; z++) {
      for (let x = left; x <= right; x++) {
        const s = ((x - ax) * vz - (z - az) * vx) / area,
          t = ((z - az) * ux - (x - ax) * uz) / area;
        if (s < 0 || t < 0 || s + t > 1) continue;
        const index = z * size + x;
        heights[index] = Math.max(heights[index], ay + (by - ay) * s + (cy - ay) * t);
      }
    }
  }
  return { size, span, dx, dz, heights };
}

// A compact light mask for a settlement. Each window can illuminate a half
// space along its outward normal. Free-standing lamps radiate in all directions.
export function bakeLightField(lights, { size = 512, span = 32 } = {}) {
  if (!Number.isInteger(size) || size < 1 || size > 2048 || !Number.isFinite(span) || span <= 0)
    throw new RangeError('Invalid light field dimensions');
  const intensity = new Uint8Array(size * size);
  const scale = size / span,
    centre = (size - 1) / 2;
  for (const { x, z, radius, power = 1, nx = 0, nz = 0 } of lights) {
    if (![x, z, radius, power, nx, nz].every(Number.isFinite) || radius <= 0 || power < 0)
      throw new RangeError('Invalid lamp');
    const cx = centre + scale * x,
      cz = centre + scale * z,
      r = scale * radius;
    const direction = Math.hypot(nx, nz);
    const left = Math.max(0, Math.ceil(cx - r)),
      right = Math.min(size - 1, Math.floor(cx + r));
    const top = Math.max(0, Math.ceil(cz - r)),
      bottom = Math.min(size - 1, Math.floor(cz + r));
    for (let j = top; j <= bottom; j++)
      for (let i = left; i <= right; i++) {
        const u = (i - cx) / r,
          v = (j - cz) / r,
          d = u * u + v * v;
        if (d >= 1) continue;
        const cone = direction ? Math.min(1, Math.max(0, 0.32 + (4 * (nx * u + nz * v)) / direction)) : 1;
        const strength = (power * cone * (1 - d) ** 2) / (1 + 3 * d);
        const k = j * size + i;
        intensity[k] = Math.min(255, intensity[k] + Math.round(255 * strength));
      }
  }
  return { size, span, intensity };
}
