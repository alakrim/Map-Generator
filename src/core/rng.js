// Deterministic PRNG, hashing, and multi-octave procedural noise utilities.
// Guarantees identical worlds for identical text + seed across platforms.

export function hashString(str) {
  let h = 2166136261 >>> 0;
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Murmur3 finalizer for strong avalanche
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function createRng(seed) {
  let state = (typeof seed === 'number' ? seed : hashString(seed)) >>> 0;
  if (state === 0) state = 0x9e3779b9;

  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    seed: state,
    range: (min, max) => min + (max - min) * next(),
    int: (min, max) => Math.floor(min + (max - min + 1) * next()),
    chance: (p) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    weightedPick: (items, weightFn) => {
      let total = 0;
      for (const item of items) total += Math.max(0, weightFn(item));
      if (total <= 0) return items[0];
      let r = next() * total;
      for (const item of items) {
        r -= Math.max(0, weightFn(item));
        if (r <= 0) return item;
      }
      return items[items.length - 1];
    },
    shuffle: (arr) => {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    gaussian: () => {
      const u = Math.max(1e-7, next());
      const v = next();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
    fork: (salt) => createRng((state ^ hashString(salt)) >>> 0),
  };
}

// Fast 2D Gradient Noise (Perlin/Simplex-grade smoothness, zero directional artifacts)
const GRADS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [0.70710678, 0.70710678], [-0.70710678, 0.70710678],
  [0.70710678, -0.70710678], [-0.70710678, -0.70710678],
  [0.92387953, 0.38268343], [-0.92387953, 0.38268343],
  [0.92387953, -0.38268343], [-0.92387953, -0.38268343],
  [0.38268343, 0.92387953], [-0.38268343, 0.92387953],
  [0.38268343, -0.92387953], [-0.38268343, -0.92387953],
];

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function createNoise2D(seed) {
  const rng = createRng(seed);
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = p[i];
    p[i] = p[j];
    p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const offsetX = rng.range(-1000, 1000);
  const offsetY = rng.range(-1000, 1000);

  function noise(x, y) {
    const px = x + offsetX;
    const py = y + offsetY;
    const xi = Math.floor(px);
    const yi = Math.floor(py);
    const xf = px - xi;
    const yf = py - yi;
    const X = xi & 255;
    const Y = yi & 255;

    const u = fade(xf);
    const v = fade(yf);

    const aa = perm[perm[X] + Y] & 15;
    const ab = perm[perm[X] + Y + 1] & 15;
    const ba = perm[perm[X + 1] + Y] & 15;
    const bb = perm[perm[X + 1] + Y + 1] & 15;

    const gaa = GRADS[aa];
    const gab = GRADS[ab];
    const gba = GRADS[ba];
    const gbb = GRADS[bb];

    const x1 = (gaa[0] * xf + gaa[1] * yf) * (1 - u) + (gba[0] * (xf - 1) + gba[1] * yf) * u;
    const x2 = (gab[0] * xf + gab[1] * (yf - 1)) * (1 - u) + (gbb[0] * (xf - 1) + gbb[1] * (yf - 1)) * u;
    return x1 * (1 - v) + x2 * v; // roughly [-0.75, 0.75]
  }

  function fbm(x, y, octaves = 5, lacunarity = 2.02, gain = 0.5) {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm; // [-0.75, 0.75]
  }

  // Ridged multifractal for tectonic mountain spines and alpine valleys
  function ridged(x, y, octaves = 5, lacunarity = 2.1, gain = 0.52) {
    let sum = 0;
    let amp = 0.5;
    let freq = 1;
    let weight = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      let n = 1 - Math.abs(noise(x * freq, y * freq) * 1.45);
      n = Math.max(0, n);
      n = n * n * weight;
      weight = Math.min(1, Math.max(0, n * 1.9));
      sum += n * amp;
      norm += amp;
      freq *= lacunarity;
      amp *= gain;
    }
    return sum / norm; // [0, 1]
  }

  // Domain-warped FBM produces realistic coastlines, fjords, peninsulas
  function warpedFbm(x, y, warp = 0.65, octaves = 5) {
    const qx = fbm(x + 1.7, y + 9.2, 3);
    const qy = fbm(x + 8.3, y + 2.8, 3);
    return fbm(x + warp * qx, y + warp * qy, octaves);
  }

  // Cellular Worley noise returning nearest-point distance [0..1]
  function worley(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let minD = 9;
    let secondD = 9;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const h1 = perm[(perm[cx & 255] + (cy & 255)) & 255] / 255;
        const h2 = perm[(perm[(cx + 37) & 255] + ((cy + 91) & 255)) & 255] / 255;
        const px = cx + h1;
        const py = cy + h2;
        const d = Math.hypot(px - x, py - y);
        if (d < minD) {
          secondD = minD;
          minD = d;
        } else if (d < secondD) {
          secondD = d;
        }
      }
    }
    return { f1: minD, f2: secondD, edge: secondD - minD };
  }

  return { noise, fbm, ridged, warpedFbm, worley };
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}
