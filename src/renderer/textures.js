// GPU Data Texture Packer + High-Frequency Mipmapped Geological/Forest/Ink Detail Atlas.
// Eliminates "blurry shapes from a distance" by supplying crisp rock crags, individual tree canopies,
// rough earth strata, and copperplate/sumi-e ink brush strokes directly to the fragment shader!

import { clamp, lerp, createRng } from '../core/rng.js';

function createPeriodicNoise(seed) {
  const rng = createRng(seed);
  const perm = new Uint8Array(512);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    const tmp = p[i]; p[i] = p[j]; p[j] = tmp;
  }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const grads = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071],
  ];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);

  function periodic(u, v, period) {
    const px = u * period;
    const py = v * period;
    const xi = Math.floor(px);
    const yi = Math.floor(py);
    const xf = px - xi;
    const yf = py - yi;
    const x0 = ((xi % period) + period) % period;
    const y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const fx = fade(xf);
    const fy = fade(yf);

    const g00 = grads[perm[(perm[x0 & 255] + (y0 & 255)) & 255] & 7];
    const g10 = grads[perm[(perm[x1 & 255] + (y0 & 255)) & 255] & 7];
    const g01 = grads[perm[(perm[x0 & 255] + (y1 & 255)) & 255] & 7];
    const g11 = grads[perm[(perm[x1 & 255] + (y1 & 255)) & 255] & 7];

    const a = (g00[0] * xf + g00[1] * yf) * (1 - fx) + (g10[0] * (xf - 1) + g10[1] * yf) * fx;
    const b = (g01[0] * xf + g01[1] * (yf - 1)) * (1 - fx) + (g11[0] * (xf - 1) + g11[1] * (yf - 1)) * fx;
    return a * (1 - fy) + b * fy;
  }

  // Tileable cellular Worley crowns (for crisp individual forest tree canopies & rocky crags!)
  function periodicWorley(u, v, cells) {
    const px = u * cells;
    const py = v * cells;
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    let minD = 9;
    let secondD = 9;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = ix + dx;
        const cy = iy + dy;
        const wx = ((cx % cells) + cells) % cells;
        const wy = ((cy % cells) + cells) % cells;
        const h1 = perm[(perm[wx & 255] + (wy & 255)) & 255] / 255;
        const h2 = perm[(perm[(wx + 41) & 255] + ((wy + 83) & 255)) & 255] / 255;
        const d = Math.hypot(cx + h1 - px, cy + h2 - py);
        if (d < minD) { secondD = minD; minD = d; }
        else if (d < secondD) secondD = d;
      }
    }
    return { f1: minD, edge: secondD - minD };
  }

  return { periodic, periodicWorley };
}

// 1. Tileable 256x256 Cloud & Atmospheric Texture (R=cloud bank, G=curl wisps, B=paper/silk fiber, A=water shimmer)
export function createTileableNoiseTexture(gl, size = 256) {
  const nA = createPeriodicNoise(104729);
  const nB = createPeriodicNoise(224737);
  const nC = createPeriodicNoise(350377);
  const bytes = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const r = 0.5 + 0.44 * nA.periodic(u, v, 4) + 0.24 * nA.periodic(u, v, 8) + 0.14 * nA.periodic(u, v, 16) + 0.08 * nA.periodic(u, v, 32);
      const g = 0.5 + 0.42 * nB.periodic(u, v, 6) + 0.24 * nB.periodic(u, v, 12) + 0.14 * nB.periodic(u, v, 24) + 0.08 * nB.periodic(u, v, 48);
      const b = 0.5 + 0.34 * nC.periodic(u, v, 8) + 0.24 * nC.periodic(u, v, 16) + 0.16 * nC.periodic(u, v, 32) + 0.12 * nC.periodic(u, v, 64);
      const a = 0.5 + 0.38 * nA.periodic(u + 0.37, v + 0.61, 24) + 0.28 * nB.periodic(u + 0.13, v + 0.83, 48) + 0.18 * nC.periodic(u, v, 96);
      const o = (y * size + x) * 4;
      bytes[o] = clamp(Math.round(r * 255), 0, 255);
      bytes[o + 1] = clamp(Math.round(g * 255), 0, 255);
      bytes[o + 2] = clamp(Math.round(b * 255), 0, 255);
      bytes[o + 3] = clamp(Math.round(a * 255), 0, 255);
    }
  }

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  return tex;
}

// 2. High-Frequency Mipmapped 256x256 Geological, Tree-Canopy & Brush-Stroke Detail Atlas!
// R = Sharp faceted mountain rock crags & vertical cliff strata (cunfa)
// G = Crisp dense individual forest tree-crown stipple domes (pine/bamboo canopies!)
// B = Rough eroded steppe / desert dune / terrain micro-grit
// A = Etched copperplate / sumi-e ink brush hatch & silk weave
export function createDetailAtlasTexture(gl, size = 256) {
  const nR = createPeriodicNoise(611953);
  const nG = createPeriodicNoise(746773);
  const nB = createPeriodicNoise(882377);
  const bytes = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // R: Sharp faceted rock ridges + vertical striated cliff fractures (amazing on both Skyrim & Chinese karst cliffs!)
      const rid1 = 1 - Math.abs(nR.periodic(u, v, 8) * 1.6);
      const rid2 = 1 - Math.abs(nR.periodic(u * 1.0, v * 0.5, 16) * 1.6); // slightly elongated strata!
      const rid3 = 1 - Math.abs(nR.periodic(u, v, 32) * 1.6);
      const crag = clamp(rid1 * rid1 * 0.45 + rid2 * rid2 * 0.35 + rid3 * rid3 * 0.25, 0, 1);

      // G: Crisp individual tree crowns (Worley cellular domes at 24 & 48 density!)
      const wTree1 = nG.periodicWorley(u, v, 24);
      const wTree2 = nG.periodicWorley(u + 0.31, v + 0.57, 44);
      const crown1 = clamp(1 - wTree1.f1 * 1.55, 0, 1);
      const crown2 = clamp(1 - wTree2.f1 * 1.65, 0, 1);
      const canopy = clamp(Math.max(crown1 * crown1, crown2 * 0.78), 0, 1);

      // B: Eroded rough ground & wind-rippled terrain grit
      const grit = clamp(
        0.5 + 0.32 * nB.periodic(u, v, 12) + 0.24 * nB.periodic(u, v, 24) + 0.18 * nB.periodic(u, v, 48) + 0.12 * nR.periodic(u, v, 96),
        0, 1
      );

      // A: Directional hand-drawn hatching / sumi-e dry-brush strokes
      const diag = Math.sin((u * 48 + v * 24 + nB.periodic(u, v, 8) * 1.6) * Math.PI * 2) * 0.5 + 0.5;
      const silk = Math.sin(u * 128 * Math.PI * 2) * 0.12 + Math.sin(v * 128 * Math.PI * 2) * 0.12;
      const inkHatch = clamp(diag * 0.72 + (0.5 + silk) * 0.28, 0, 1);

      const o = (y * size + x) * 4;
      bytes[o] = clamp(Math.round(crag * 255), 0, 255);
      bytes[o + 1] = clamp(Math.round(canopy * 255), 0, 255);
      bytes[o + 2] = clamp(Math.round(grit * 255), 0, 255);
      bytes[o + 3] = clamp(Math.round(inkHatch * 255), 0, 255);
    }
  }

  return repeatTexture(gl, size, bytes);
}

// Fixed in world space. A dry brush splits into bristles as it lifts.
// R carries the sediment, G the shadow of a tuft, B its sunlit tips,
// A the tooth of the paper. Wrap the brush itself across tile seams.
export function brushPigments() {
  const size = 256, data = new Uint8Array(size * size * 4);
  const rng = createRng('atlas/reed-pen');
  for (let i = 3; i < data.length; i += 4) data[i] = rng.int(0, 255);
  function stroke(x, y, dx, dy, width, channel, value) {
    const steps = Math.ceil(1.3 * Math.hypot(dx, dy));
    const bend = rng.range(-.21, .21);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, bow = bend * t * (1 - t);
      const u = x + t * dx + bow * dy, v = y + t * dy - bow * dx;
      const r = .55 + width * (1 - t) * (.58 + t);
      const strength = value * (.65 + .35 * rng.next()) * (1 - .43 * t);
      for (let j = Math.ceil(v - r); j <= v + r; j++) {
        for (let k = Math.ceil(u - r); k <= u + r; k++) {
          const d = 1 - ((u - k) ** 2 + (v - j) ** 2) / (r * r);
          if (d <= 0) continue;
          const o = 4 * ((k & 255) + size * (j & 255)) + channel;
          data[o] = Math.max(data[o], strength * d);
        }
      }
    }
  }
  for (let i = 0; i < 215; i++) {
    const x = rng.next() * size, y = rng.next() * size;
    const dx = rng.range(7, 37), dy = rng.range(-11, 6);
    stroke(x, y, dx, dy, rng.range(3, 10), 0, rng.int(70, 165));
    for (let j = 0; j < 5; j++) {
      const t = rng.next() * .5, s = rng.range(.3, 1);
      stroke(x + t * dx, y + t * dy + rng.range(-4, 4), dx * s, dy * s, rng.range(.4, 1.8), 0, rng.int(70, 255));
    }
  }
  for (let i = 0; i < 246; i++) {
    const x = rng.next() * size, y = rng.next() * size;
    for (let j = 0; j < 9; j++) {
      const u = x + rng.range(-9, 9), v = y + rng.range(-4, 4);
      const r = rng.range(1, 4);
      stroke(u, v, r * 1.5, -.8, 1.7, 1, rng.int(105, 235));
      stroke(u, v, rng.range(-1, 2), -r, 1, 2, rng.int(90, 255));
    }
  }
  return data;
}

export function createBrushTexture(gl) {
  return repeatTexture(gl, 256, brushPigments());
}

function repeatTexture(gl, size, bytes) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
  gl.generateMipmap(gl.TEXTURE_2D);
  return tex;
}

function createTex2D(gl, width, height, data, filter) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  return tex;
}

function updateTex2D(gl, tex, width, height, data) {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
}

const DIPLO_COLORS = {
  self: [232, 186, 84, 240],
  ally: [64, 192, 140, 225],
  war: [224, 62, 62, 245],
  rival: [226, 134, 52, 200],
  vassal: [68, 178, 194, 210],
  overlord: [86, 148, 224, 210],
  neutral: [96, 108, 126, 95],
};

// Fast IEEE-754 float32 [0..1] -> float16 (uint16) encoder for core WebGL2 RGBA16F heightfields!
// Gives ~8x finer elevation precision than 8-bit RGBA8 (eliminating mountain micro-terracing!) with linear filtering core in ES 3.0.
const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);
function floatToHalf(val) {
  _f32[0] = val;
  const x = _u32[0];
  const sign = (x >> 16) & 0x8000;
  let exp = ((x >> 23) & 0xff) - 127 + 15;
  let mant = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | ((mant + 0x1000) >> 13);
}

function createHalfFloatTerrainTex(gl, width, height, terrain) {
  const n = width * height;
  if (gl.RGBA16F && gl.HALF_FLOAT) {
    try {
      const halfData = new Uint16Array(n * 4);
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        halfData[o] = floatToHalf(clamp(terrain.elevation[i], 0, 1));
        halfData[o + 1] = floatToHalf(clamp(terrain.moisture[i], 0, 1));
        halfData[o + 2] = floatToHalf(clamp(terrain.temperature[i], 0, 1));
        halfData[o + 3] = floatToHalf(clamp(terrain.riverFlux[i], 0, 1));
      }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, halfData);
      if (gl.getError() === gl.NO_ERROR) return tex;
      gl.deleteTexture(tex);
    } catch {
      // Fallback cleanly to RGBA8 below
    }
  }
  const terrainBytes = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    terrainBytes[o] = clamp(Math.round(terrain.elevation[i] * 255), 0, 255);
    terrainBytes[o + 1] = clamp(Math.round(terrain.moisture[i] * 255), 0, 255);
    terrainBytes[o + 2] = clamp(Math.round(terrain.temperature[i] * 255), 0, 255);
    terrainBytes[o + 3] = clamp(Math.round(terrain.riverFlux[i] * 255), 0, 255);
  }
  return createTex2D(gl, width, height, terrainBytes, gl.LINEAR);
}

// Heights are in world units at a reference relief of 0.1. Store the two
// signed gradients and three horizon slopes (morning, noon, evening).
// Keeping slopes instead of lit colours lets the sun and relief change.
export function bakeRelief(terrain) {
  const { width: w, height: h, elevation, seaLevel, vegetation, moisture, temperature } = terrain;
  const n = w * h;
  const heights = new Float32Array(n);
  const surface = new Uint8ClampedArray(n * 4);
  const minerals = new Uint8ClampedArray(n * 4);
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  for (let i = 0; i < n; i++)
    heights[i] = 0.1 * Math.pow(Math.max(0, (elevation[i] - seaLevel) / (1 - seaLevel)), 1.22);

  // Exponentially spaced taps over the near lip, adjacent ridge and skyline.
  const rays = [-1, 0, 1].map((side) =>
    [1, 2, 3, 5, 8, 13, 21, 34].map((d) => {
      const dx = side * d,
        dy = -Math.round(((d * h) / w) * (side ? 0.47 : 1));
      return [dx, dy, 1 / Math.hypot((2 * dx) / w, (2 * dy) / h)];
    }),
  );
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        j = i * 4;
      const gx = (heights[x ? i - 1 : i] - heights[x < w - 1 ? i + 1 : i]) * w * 0.25;
      const gz = (heights[y ? i - w : i] - heights[y < h - 1 ? i + w : i]) * h * 0.25;
      surface[j] = 128 + gx * 31;
      surface[j + 1] = 128 + gz * 31;
      if (elevation[i] < seaLevel) {
        minerals.set([228, 216, 185, 0], j);
        continue;
      }
      for (let k = 0; k < 3; k++) {
        let horizon = 0;
        for (const [dx, dy, inv] of rays[k]) {
          if (x + dx < 0 || x + dx >= w || y + dy < 0) break;
          horizon = Math.max(horizon, (heights[i + dy * w + dx] - heights[i]) * inv);
        }
        if (k === 2) minerals[j + 3] = horizon * 80;
        else surface[j + 2 + k] = horizon * 80;
      }
      // Silk, ochre, malachite, azurite. Leave brush grain, exposed faces,
      // snow, wet margins and vegetation changes to the moving camera.
      const a = (elevation[i] - seaLevel) / (1 - seaLevel);
      const ochre = smooth(0, 0.14, a);
      const green = smooth(0.08, 0.34, a + 0.14 * vegetation[i]);
      const blue = smooth(0.36, 0.68, a);
      const sand = (1 - smooth(0.12, 0.36, moisture[i])) * smooth(0.2, 0.4, temperature[i]) * 0.9;
      const wash = (s, o, g, b, d) => lerp(lerp(lerp(lerp(s, o, ochre), g, green), b, blue), d, sand);
      minerals[j] = wash(230, 204, 54, 36, 209);
      minerals[j + 1] = wash(217, 167, 138, 92, 166);
      minerals[j + 2] = wash(186, 105, 111, 128, 107);
    }
  return { surface, minerals };
}

export function packWorldTextures(gl, world, selectedRealmId = null, { preferHalfFloat = true, baked = false, flowTexture = false } = {}) {
  const { terrain, geopolitics } = world;
  const w = terrain.width;
  const h = terrain.height;
  const n = w * h;

  const reliefBytes = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    reliefBytes[o] = clamp(Math.round(terrain.coastDist[i] * 255), 0, 255);
    reliefBytes[o + 1] = clamp(Math.round(terrain.ao[i] * 255), 0, 255);
    reliefBytes[o + 2] = clamp(Math.round(terrain.vegetation[i] * 255), 0, 255);
    reliefBytes[o + 3] = clamp(Math.round((geopolitics.settlementHeat?.[i] || 0) * 255), 0, 255);
  }

  const flow = flowTexture && terrain.flow;
  if (flow && flow.bytes?.length !== flow.width * flow.height * 4) throw Error('Invalid ATLAS flow raster');
  const urbanBytes = flow ? null : new Uint8Array(n * 4);
  if (!flow) for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (flowTexture) {
      urbanBytes[o] = urbanBytes[o + 1] = 128;
      urbanBytes[o + 2] = urbanBytes[o + 3] = clamp(Math.round(terrain.riverFlux[i] * 255), 0, 255);
      continue;
    }
    urbanBytes[o] = clamp(Math.round((geopolitics.urbanCore?.[i] || 0) * 255), 0, 255);
    urbanBytes[o + 1] = clamp(Math.round((geopolitics.farmField?.[i] || 0) * 255), 0, 255);
    urbanBytes[o + 2] = clamp(Math.round((geopolitics.roadMask?.[i] || 0) * 255), 0, 255);
    urbanBytes[o + 3] = clamp(Math.round((geopolitics.settlementHeat?.[i] || 0) * 255), 0, 255);
  }

  const borderBytes = buildBorderBytes(world);
  const idBytes = buildIdBytes(world);
  const lutBytes = buildRealmLutBytes(geopolitics, selectedRealmId);

  let terrainTex;
  if (preferHalfFloat) {
    terrainTex = createHalfFloatTerrainTex(gl, w, h, terrain);
  } else {
    const tBytes = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      tBytes[o] = clamp(Math.round(terrain.elevation[i] * 255), 0, 255);
      tBytes[o + 1] = clamp(Math.round(terrain.moisture[i] * 255), 0, 255);
      tBytes[o + 2] = clamp(Math.round(terrain.temperature[i] * 255), 0, 255);
      tBytes[o + 3] = clamp(Math.round(terrain.riverFlux[i] * 255), 0, 255);
    }
    terrainTex = createTex2D(gl, w, h, tBytes, gl.LINEAR);
  }

  const fields = baked && bakeRelief(terrain);
  return {
    surfaceTex: fields ? createTex2D(gl, w, h, fields.surface, gl.LINEAR) : null,
    mineralTex: fields ? createTex2D(gl, w, h, fields.minerals, gl.LINEAR) : null,
    width: w,
    height: h,
    terrainTex,
    reliefTex: createTex2D(gl, w, h, reliefBytes, gl.LINEAR),
    borderTex: createTex2D(gl, w, h, borderBytes, gl.LINEAR),
    idTex: createTex2D(gl, w, h, idBytes, gl.NEAREST),
    realmLutTex: createTex2D(gl, 256, 2, lutBytes, gl.NEAREST),
    urbanTex: flow ? createTex2D(gl, flow.width, flow.height, flow.bytes, gl.LINEAR)
      : createTex2D(gl, w, h, urbanBytes, gl.LINEAR),
    dispose() {
      gl.deleteTexture(this.surfaceTex);
      gl.deleteTexture(this.mineralTex);
      gl.deleteTexture(this.terrainTex);
      gl.deleteTexture(this.reliefTex);
      gl.deleteTexture(this.borderTex);
      gl.deleteTexture(this.idTex);
      gl.deleteTexture(this.realmLutTex);
      gl.deleteTexture(this.urbanTex);
    },
  };
}

export function buildBorderBytes(world) {
  const { terrain, geopolitics, fogField } = world;
  const n = terrain.width * terrain.height;
  const out = new Uint8Array(n * 4);
  const rb = geopolitics.realmBorderNorm;
  const pb = geopolitics.provBorderNorm;
  const wm = geopolitics.warMaskNorm;

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[o] = clamp(Math.round((rb ? rb[i] : 1) * 255), 0, 255);
    out[o + 1] = clamp(Math.round((pb ? pb[i] : 1) * 255), 0, 255);
    out[o + 2] = clamp(Math.round((wm ? wm[i] : 0) * 255), 0, 255);
    out[o + 3] = clamp(Math.round((fogField ? fogField[i] : 1.0) * 255), 0, 255);
  }
  return out;
}

export function buildIdBytes(world) {
  const { terrain, geopolitics } = world;
  const n = terrain.width * terrain.height;
  const out = new Uint8Array(n * 4);
  const rm = geopolitics.realmMap;
  const pm = geopolitics.provinceMap;
  const bm = terrain.biome;

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    out[o] = rm ? rm[i] : 0;
    out[o + 1] = pm ? pm[i] : 0;
    out[o + 2] = bm[i];
    out[o + 3] = 0;
  }
  return out;
}

export function buildRealmLutBytes(geopolitics, selectedRealmId = null) {
  const out = new Uint8Array(256 * 2 * 4);
  const realms = geopolitics.realms || [];
  const selected = realms.find((r) => r.id === selectedRealmId) || realms[0] || null;

  for (const r of realms) {
    const idx = clamp(r.index, 1, 255);
    const o0 = idx * 4;
    out[o0] = r.rgb[0];
    out[o0 + 1] = r.rgb[1];
    out[o0 + 2] = r.rgb[2];
    out[o0 + 3] = 255;

    const o1 = (256 + idx) * 4;
    let status = 'neutral';
    if (selected) {
      if (r.id === selected.id) status = 'self';
      else status = selected.relations?.[r.id] || 'neutral';
    }
    const dc = DIPLO_COLORS[status] || DIPLO_COLORS.neutral;
    out[o1] = dc[0];
    out[o1 + 1] = dc[1];
    out[o1 + 2] = dc[2];
    out[o1 + 3] = dc[3];
  }
  return out;
}

export function refreshPoliticalGPU(gl, texPack, world, selectedRealmId) {
  if (!texPack) return;
  updateTex2D(gl, texPack.borderTex, texPack.width, texPack.height, buildBorderBytes(world));
  updateTex2D(gl, texPack.idTex, texPack.width, texPack.height, buildIdBytes(world));
  updateTex2D(gl, texPack.realmLutTex, 256, 2, buildRealmLutBytes(world.geopolitics, selectedRealmId));
}

export function refreshDiplomacyLUT(gl, texPack, geopolitics, selectedRealmId) {
  if (!texPack) return;
  updateTex2D(gl, texPack.realmLutTex, 256, 2, buildRealmLutBytes(geopolitics, selectedRealmId));
}
