// GPU Data Texture Packer & Fast Incremental Updater for WebGL2.
// Packs terrain, relief, borders, IDs, fog of war, and diplomatic color LUTs into 5 compact RGBA8 textures.

import { clamp, createRng } from '../core/rng.js';

// Fast seamless periodic 2D gradient noise for generating a tileable 256x256 GPU noise/cloud texture once at startup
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

  return function periodic(u, v, period) {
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
  };
}

// Precomputes a seamless tileable 256x256 RGBA8 noise atlas:
// R = billowy 5-octave cloud FBM, G = wispy domain-warp cloud FBM,
// B = geological micro-detail & paper grain, A = fine high-frequency texture.
export function createTileableNoiseTexture(gl, size = 256) {
  const nA = createPeriodicNoise(104729);
  const nB = createPeriodicNoise(224737);
  const nC = createPeriodicNoise(350377);
  const bytes = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // R: Smooth 4-octave billowy cloud bank
      const r = 0.5
        + 0.44 * nA(u, v, 4)
        + 0.24 * nA(u, v, 8)
        + 0.13 * nA(u, v, 16)
        + 0.07 * nA(u, v, 32);
      // G: Wispy secondary cloud & domain warp field
      const g = 0.5
        + 0.42 * nB(u, v, 6)
        + 0.24 * nB(u, v, 12)
        + 0.14 * nB(u, v, 24)
        + 0.08 * nB(u, v, 48);
      // B: Geological micro-relief & parchment vellum texture
      const b = 0.5
        + 0.36 * nC(u, v, 8)
        + 0.26 * nC(u, v, 16)
        + 0.18 * nC(u, v, 32)
        + 0.10 * nC(u, v, 64);
      // A: Fine crisp grain (water shimmer, paper fibers, city light variation)
      const a = 0.5
        + 0.38 * nA(u + 0.37, v + 0.61, 24)
        + 0.28 * nB(u + 0.13, v + 0.83, 48)
        + 0.18 * nC(u, v, 96);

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
  self: [232, 186, 84, 240],    // Sovereign Gold
  ally: [64, 192, 140, 225],    // Emerald Pact
  war: [224, 62, 62, 245],      // Crimson Frontline
  rival: [226, 134, 52, 200],   // Amber Tension
  vassal: [68, 178, 194, 210],  // Teal Subject
  overlord: [86, 148, 224, 210],
  neutral: [96, 108, 126, 95],  // Muted Slate
};

export function packWorldTextures(gl, world, selectedRealmId = null) {
  const { terrain, geopolitics, fogField } = world;
  const w = terrain.width;
  const h = terrain.height;
  const n = w * h;

  // 1. TerrainTex (LINEAR): R=elevation, G=moisture, B=temperature, A=riverFlux
  const terrainBytes = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    terrainBytes[o] = clamp(Math.round(terrain.elevation[i] * 255), 0, 255);
    terrainBytes[o + 1] = clamp(Math.round(terrain.moisture[i] * 255), 0, 255);
    terrainBytes[o + 2] = clamp(Math.round(terrain.temperature[i] * 255), 0, 255);
    terrainBytes[o + 3] = clamp(Math.round(terrain.riverFlux[i] * 255), 0, 255);
  }

  // 2. ReliefTex (LINEAR): R=coastDist, G=ao, B=vegetation, A=settlementHeat
  const reliefBytes = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    reliefBytes[o] = clamp(Math.round(terrain.coastDist[i] * 255), 0, 255);
    reliefBytes[o + 1] = clamp(Math.round(terrain.ao[i] * 255), 0, 255);
    reliefBytes[o + 2] = clamp(Math.round(terrain.vegetation[i] * 255), 0, 255);
    reliefBytes[o + 3] = clamp(Math.round((geopolitics.settlementHeat?.[i] || 0) * 255), 0, 255);
  }

  // 3. BorderTex (LINEAR): R=realmBorderDist, G=provBorderDist, B=warBorderMask, A=fogVisibility
  const borderBytes = buildBorderBytes(world);

  // 4. IdTex (NEAREST): R=realmId, G=provinceId, B=biomeId, A=contestedFlag
  const idBytes = buildIdBytes(world);

  // 5. RealmLutTex (256x2, NEAREST): Row 0 = Realm RGB + prosperity, Row 1 = Diplomatic color
  const lutBytes = buildRealmLutBytes(geopolitics, selectedRealmId);

  return {
    width: w,
    height: h,
    terrainTex: createTex2D(gl, w, h, terrainBytes, gl.LINEAR),
    reliefTex: createTex2D(gl, w, h, reliefBytes, gl.LINEAR),
    borderTex: createTex2D(gl, w, h, borderBytes, gl.LINEAR),
    idTex: createTex2D(gl, w, h, idBytes, gl.NEAREST),
    realmLutTex: createTex2D(gl, 256, 2, lutBytes, gl.NEAREST),
    dispose() {
      gl.deleteTexture(this.terrainTex);
      gl.deleteTexture(this.reliefTex);
      gl.deleteTexture(this.borderTex);
      gl.deleteTexture(this.idTex);
      gl.deleteTexture(this.realmLutTex);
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
    out[o] = clamp(Math.round(rb[i] * 255), 0, 255);
    out[o + 1] = clamp(Math.round(pb[i] * 255), 0, 255);
    out[o + 2] = clamp(Math.round(wm[i] * 255), 0, 255);
    out[o + 3] = clamp(Math.round((fogField ? fogField[i] : 1.0) * 255), 0, 255);
  }
  return out;
}

export function buildIdBytes(world) {
  const { terrain, geopolitics } = world;
  const n = terrain.width * terrain.height;
  const out = new Uint8Array(n * 4);
  const contestedByProv = new Uint8Array(geopolitics.provinces.length + 1);
  const prosperityByProv = new Uint8Array(geopolitics.provinces.length + 1);
  for (const p of geopolitics.provinces) {
    contestedByProv[p.index] = p.contested ? 255 : 0;
    prosperityByProv[p.index] = clamp(Math.round((p.prosperity / 100) * 255), 0, 255);
  }
  const rm = geopolitics.realmMap;
  const pm = geopolitics.provinceMap;
  const bm = terrain.biome;

  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const pid = pm[i];
    out[o] = rm[i];
    out[o + 1] = pid;
    out[o + 2] = bm[i];
    // Pack contested in high bit, prosperity in lower bits? Even simpler: keep contested crisp (255/0) in A,
    // and store prosperity in realmLut row 0 alpha or compute via settlementHeat + province prosperity.
    out[o + 3] = contestedByProv[pid];
  }
  return out;
}

export function buildRealmLutBytes(geopolitics, selectedRealmId = null) {
  const out = new Uint8Array(256 * 2 * 4);
  const realms = geopolitics.realms || [];
  const selected = realms.find((r) => r.id === selectedRealmId) || realms[0] || null;

  for (const r of realms) {
    const idx = clamp(r.index, 1, 255);
    // Row 0: primary heraldic RGB + power/prosperity alpha
    const o0 = idx * 4;
    out[o0] = r.rgb[0];
    out[o0 + 1] = r.rgb[1];
    out[o0 + 2] = r.rgb[2];
    out[o0 + 3] = 255;

    // Row 1: diplomatic status color relative to selectedRealm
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
