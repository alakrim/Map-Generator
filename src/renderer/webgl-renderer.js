// WebGL2 Real-Time 3D Cartographic Renderer (Hydrogen AAA Polish):
// Infinite Horizon Skirt + Camera-Focused Displaced Relief Mesh + Depth-Tested 3D Spline Roads
// + Dual-Layer Volumetric Moving Clouds + 3D Weather Particles + Context-Loss Auto-Recovery.

import {
  SKY_VS, SKY_FS,
  SKIRT_VS, SKIRT_FS,
  TERRAIN_VS, TERRAIN_FS,
  ROAD_VS, ROAD_FS,
  INK_VS, INK_FS,
  CLOUD_VS, CLOUD_FS,
  PARTICLE_VS, PARTICLE_FS,
} from './shaders.js';
import {
  packWorldTextures,
  refreshPoliticalGPU,
  refreshDiplomacyLUT,
  createTileableNoiseTexture,
  createDetailAtlasTexture,
  createBrushTexture,
} from './textures.js';
import { AIR_VS, AIR_FS, airKinds } from './air.js';
import { MAP_STYLES } from '../styles/themes.js';
import { createRng, clamp, lerp } from '../core/rng.js';

const MODE_INDEX = {
  hybrid: 0,
  terrain: 1,
  political: 2,
  diplomacy: 3,
  fog: 5,
};

const WEATHER_CONFIG = {
  clear: { type: 0, color: [1, 1, 1], opacity: 0 },
  clouds: { type: 4, color: [0.88, 0.92, 0.96], opacity: 0.14 },
  snow: { type: 1, color: [0.95, 0.98, 1.0], opacity: 0.72 },
  embers: { type: 2, color: [1.0, 0.52, 0.16], opacity: 0.85 },
  sandstorm: { type: 3, color: [0.92, 0.76, 0.48], opacity: 0.52 },
  mist: { type: 4, color: [0.94, 0.96, 0.94], opacity: 0.34 },
  storm: { type: 5, color: [0.74, 0.84, 0.94], opacity: 0.62 },
};

function parseCssColorRgba(str, fallback = [0.92, 0.80, 0.56, 0.88]) {
  if (!str) return fallback;
  const rgba = str.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (rgba) {
    return [
      Number(rgba[1]) / 255,
      Number(rgba[2]) / 255,
      Number(rgba[3]) / 255,
      rgba[4] !== undefined ? Number(rgba[4]) : 1.0,
    ];
  }
  const hex = str.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    const n = parseInt(h, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1.0];
  }
  return fallback;
}

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`Shader compile error: ${log}`);
  }
  return s;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${log}`);
  }
  const uniforms = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(prog, i);
    if (info) uniforms[info.name] = gl.getUniformLocation(prog, info.name);
  }
  return { prog, uniforms };
}

// Positive vertex test against each clip plane. Tiles span the full height
// envelope so a summit can never disappear behind its own footprint.
export function intersectsRelief(m, x0, z0, x1, z1, height) {
  for (let k = 0; k < 3; k++)
    for (let s = -1; s <= 1; s += 2) {
      const a = m[3] + s * m[k],
        b = m[7] + s * m[k + 4],
        c = m[11] + s * m[k + 8];
      if (
        m[15] + s * m[k + 12] + a * (a > 0 ? x1 : x0) + Math.max(0, b * height) + c * (c > 0 ? z1 : z0) <
        -0.0001
      )
        return false;
    }
  return true;
}

// Same monotone warp as TERRAIN_VS. A shared vertex lattice on all tile
// edges avoids T-junctions and changes density continuously with zoom.
export function gridBounds(target, zoom, tiles) {
  const f = clamp((target + 1) * 0.5, 0.08, 0.92);
  const t = clamp((zoom - 0.16) / 0.6, 0, 1);
  const strength = t * t * (3 - 2 * t);
  const power = 1 + strength * 1.45;
  return Array.from({ length: tiles + 1 }, (_, i) => {
    const u = i / tiles;
    const warped = u <= f ? f * (1 - (1 - u / f) ** power) : f + (1 - f) * ((u - f) / (1 - f)) ** power;
    return 2 * lerp(u, warped, strength > 0.001 ? strength * 0.78 : 0) - 1;
  });
}

function drawRelief(gl, mesh, camera, zoom, height) {
  const { tiles, indexCount } = mesh;
  gl.bindVertexArray(mesh.vao);
  if (tiles === 1 || zoom === 0) {
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_INT, 0);
    return;
  }
  const xs = gridBounds(camera.targetX, zoom, tiles),
    zs = gridBounds(camera.targetZ, zoom, tiles);
  const count = indexCount / (tiles * tiles);
  let first = -1;
  // Combine consecutive visible chunks into a single draw.
  for (let i = 0; i <= tiles * tiles; i++) {
    const x = i % tiles,
      z = Math.floor(i / tiles);
    if (i < tiles * tiles && intersectsRelief(camera.viewProj, xs[x], zs[z], xs[x + 1], zs[z + 1], height)) {
      if (first < 0) first = i;
    } else if (first >= 0) {
      gl.drawElements(gl.TRIANGLES, (i - first) * count, gl.UNSIGNED_INT, first * count * 4);
      first = -1;
    }
  }
}

function createGridMesh(gl, segments, tiles = 1) {
  const verts = new Float32Array((segments + 1) * (segments + 1) * 2);
  let vi = 0;
  for (let y = 0; y <= segments; y++) {
    const v = y / segments;
    for (let x = 0; x <= segments; x++) {
      verts[vi++] = x / segments;
      verts[vi++] = v;
    }
  }
  const indices = new Uint32Array(segments * segments * 6);
  let ii = 0;
  const stride = segments + 1;
  const side = segments / tiles;
  for (let tile=0; tile<tiles*tiles; tile++) {
    const x0=tile%tiles*side, y0=Math.floor(tile/tiles)*side;
    for (let y = y0; y < y0+side; y++) for (let x = x0; x < x0+side; x++) {
      const a = y * stride + x;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices[ii++] = a; indices[ii++] = c; indices[ii++] = b;
      indices[ii++] = b; indices[ii++] = c; indices[ii++] = d;
    }
  }

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

  gl.bindVertexArray(null);
  return {
    vao, vbo, ibo, tiles, indexCount: indices.length,
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ibo);
    },
  };
}

// Lightweight 8-triangle outer horizon ring extending [-1, 1] seamlessly out to [-7, +7] at y=0!
function createHorizonSkirtMesh(gl) {
  const O = 7.2;
  const I = 0.996;
  const verts = new Float32Array([
    // Outer ring (0..3)
    -O, -O,   O, -O,   O, O,   -O, O,
    // Inner hole matching terrain perimeter (4..7)
    -I, -I,   I, -I,   I, I,   -I, I,
  ]);
  const indices = new Uint16Array([
    0, 4, 1,  1, 4, 5,
    1, 5, 2,  2, 5, 6,
    2, 6, 3,  3, 6, 7,
    3, 7, 0,  0, 7, 4,
  ]);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  return {
    vao, vbo, ibo, indexCount: indices.length,
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ibo);
    },
  };
}

// Extrude smooth Catmull-Rom routes into a single batched depth-tested 3D WebGL ribbon mesh!
// Group quads once at upload. Both ends contribute to the bounds so long
// bridges and lanes that cross grid boundaries stay intact. Highlights
// use the second bank of bins, preserving their final draw order.
export function roadChunks(vertices, indices) {
  const bins = new Array(128);
  for (let i = 0; i < indices.length; i += 6) {
    const a = indices[i] * 8,
      b = indices[i + 1] * 8;
    const x0 = 2 * vertices[a] - 1,
      x1 = 2 * vertices[b] - 1;
    const z0 = 2 * vertices[a + 1] - 1,
      z1 = 2 * vertices[b + 1] - 1;
    const x = clamp(Math.floor((x0 + x1 + 2) * 2), 0, 7);
    const z = clamp(Math.floor((z0 + z1 + 2) * 2), 0, 7);
    const cell = x + 8 * z + (vertices[a + 6] === 4 ? 64 : 0);
    const bin = (bins[cell] ??= {
      left: Infinity,
      right: -Infinity,
      near: Infinity,
      far: -Infinity,
      quads: [],
    });
    bin.left = Math.min(bin.left, x0, x1);
    bin.right = Math.max(bin.right, x0, x1);
    bin.near = Math.min(bin.near, z0, z1);
    bin.far = Math.max(bin.far, z0, z1);
    bin.quads.push(i);
  }
  const sorted = new Uint32Array(indices.length);
  const chunks = [];
  let end = 0;
  for (const bin of bins)
    if (bin) {
      const start = end;
      for (const i of bin.quads) for (let j = 0; j < 6; j++) sorted[end++] = indices[i + j];
      // Maximum ribbon half-width is .00265 * 2.15 * 2 in world units.
      chunks.push({
        start,
        end,
        x0: bin.left - 0.012,
        x1: bin.right + 0.012,
        z0: bin.near - 0.012,
        z1: bin.far + 0.012,
      });
    }
  return { sorted, chunks };
}

function drawRoutes(gl, mesh, camera, height) {
  gl.bindVertexArray(mesh.vao);
  if (!mesh.chunks || camera.distance > 1.3) {
    gl.drawElements(gl.TRIANGLES, mesh.indexCount, gl.UNSIGNED_INT, 0);
    return;
  }
  let first = -1,
    end = 0;
  for (const b of mesh.chunks) {
    if (!intersectsRelief(camera.viewProj, b.x0, b.z0, b.x1, b.z1, height + 0.002)) continue;
    if (first >= 0 && b.start - end > mesh.indexCount / 24) {
      gl.drawElements(gl.TRIANGLES, end - first, gl.UNSIGNED_INT, first * 4);
      first = -1;
    }
    if (first < 0) first = b.start;
    end = b.end;
  }
  if (first >= 0) gl.drawElements(gl.TRIANGLES, end - first, gl.UNSIGNED_INT, first * 4);
}

function createRoadRibbonMesh(gl, routes, highlightedRoutes = null, partition = false) {
  if (!routes || routes.length === 0) return null;
  const hlSet = highlightedRoutes ? new Set(highlightedRoutes) : null;

  // Estimate vertex count: each segment -> 2 triangles (6 verts) or strip via indexed quads (4 verts, 6 indices)
  let totalPts = 0;
  for (const r of routes) {
    if (r.points && r.points.length >= 2) totalPts += r.points.length;
  }
  if (totalPts < 2) return null;

  // Interleaved per-vertex float layout: uv(2) + normal(2) + meta(4) = 8 floats
  const floats = [];
  const indices = [];
  let vBase = 0;

  const pushRoute = (r, isHighlight) => {
    if (!r.points || r.points.length < 2) return;
    // The vertex shader samples height at each section. Sparse control
    // points otherwise cut straight through ridges. Cap subdivision per
    // segment so malformed imports cannot allocate unbounded buffers.
    const pts = [r.points[0]];
    for (let i = 1; i < r.points.length; i++) {
      const a = r.points[i - 1], b = r.points[i];
      const dx = b.x - a.x, dy = b.y - a.y;
      const n = Math.min(64, Math.ceil(Math.hypot(dx, dy) * 512));
      for (let j = 1; j < n; j++) pts.push({ x: a.x + dx * j / n, y: a.y + dy * j / n });
      if (n > 0) pts.push(b);
    }
    if (pts.length < 2) return;
    const kindCode = isHighlight ? 4.0
      : r.kind === 'sea' ? 3.0
        : (r.tier === 2 || r.kind === 'lane') ? 2.0
          : r.kind === 'pass' ? 1.0
            : 0.0;
    const disc = r.discovered === false ? 0.0 : 1.0;

    let dist = 0;
    const startV = vBase;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i > 0) dist += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);

      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      tx /= len;
      ty /= len;
      const nx = -ty;
      const ny = tx;

      // Left edge (-1) and right edge (+1)
      floats.push(p.x, p.y, -nx, -ny, -1.0, dist, kindCode, disc);
      floats.push(p.x, p.y, nx, ny, 1.0, dist, kindCode, disc);

      if (i > 0) {
        const i0 = startV + (i - 1) * 2;
        const i1 = i0 + 1;
        const i2 = i0 + 2;
        const i3 = i0 + 3;
        indices.push(i0, i2, i1, i1, i2, i3);
      }
      vBase += 2;
    }
  };

  // Draw base routes first, then highlighted planned itinerary on top!
  for (const r of routes) {
    if (hlSet && hlSet.has(r)) continue;
    pushRoute(r, false);
  }
  if (hlSet && hlSet.size > 0) {
    for (const r of hlSet) pushRoute(r, true);
  }

  if (indices.length === 0) return null;

  const vertArr = new Float32Array(floats);
  const grouping = partition ? roadChunks(floats,indices) : null;
  const idxArr = grouping?.sorted ?? new Uint32Array(indices);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, vertArr, gl.STATIC_DRAW);

  const stride = 8 * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 8);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);

  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idxArr, gl.STATIC_DRAW);

  gl.bindVertexArray(null);
  return {
    vao, vbo, ibo, chunks: grouping?.chunks, indexCount: idxArr.length,
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
      gl.deleteBuffer(ibo);
    },
  };
}

function createParticleMesh(gl, count = 900) {
  const rng = createRng(918273);
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    data[i * 4] = rng.next();
    data[i * 4 + 1] = rng.next();
    data[i * 4 + 2] = rng.next();
    data[i * 4 + 3] = rng.next();
  }
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return {
    vao, vbo, count,
    dispose() {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
    },
  };
}

// Compute physically grounded lighting vectors & sky palette from Time of Day (0..24) + Style
function computeLighting(timeOfDay, style) {
  const h = ((timeOfDay % 24) + 24) % 24;
  const sunArc = ((h - 6) / 12) * Math.PI;
  const sunElevSin = Math.sin(sunArc);
  const isPaper = style.paperGrain > 0.5;

  const nightFactor = isPaper && style.shaderMode !== 4 ? clamp((-sunElevSin + 0.1) * 0.25, 0, 0.25) : clamp((-sunElevSin + 0.12) * 1.35, 0, 1);
  const goldenFactor = Math.exp(-Math.pow((h - 6.8) / 1.4, 2)) + Math.exp(-Math.pow((h - 17.6) / 1.5, 2));

  const az = sunElevSin >= -0.08 ? sunArc : sunArc + Math.PI;
  const elevAngle = isPaper ? 0.68 : clamp(0.26 + Math.abs(sunElevSin) * 0.85, 0.24, 1.15);
  const sunDir = [
    Math.cos(az) * Math.cos(elevAngle),
    Math.sin(elevAngle),
    -Math.sin(az) * Math.cos(elevAngle) * 0.55 - 0.35,
  ];
  const sLen = Math.hypot(sunDir[0], sunDir[1], sunDir[2]) || 1;
  sunDir[0] /= sLen; sunDir[1] /= sLen; sunDir[2] /= sLen;

  let sunColor;
  let ambientColor;
  if (isPaper) {
    sunColor = [1.02, 0.96, 0.86];
    ambientColor = [0.46, 0.44, 0.40];
  } else {
    const daySun = [1.06, 1.00, 0.92];
    const goldSun = [1.22, 0.74, 0.40];
    const moonSun = [0.34, 0.46, 0.66];
    const g = clamp(goldenFactor, 0, 1);
    sunColor = [
      lerp(lerp(daySun[0], goldSun[0], g), moonSun[0], nightFactor),
      lerp(lerp(daySun[1], goldSun[1], g), moonSun[1], nightFactor),
      lerp(lerp(daySun[2], goldSun[2], g), moonSun[2], nightFactor),
    ];
    ambientColor = [
      lerp(lerp(0.42, 0.44, g), 0.14, nightFactor),
      lerp(lerp(0.46, 0.36, g), 0.19, nightFactor),
      lerp(lerp(0.54, 0.38, g), 0.28, nightFactor),
    ];
  }

  const duskShift = clamp(goldenFactor, 0, 1) * (1 - (isPaper ? 0.8 : 0));
  const skyTop = [
    lerp(style.skyTop[0], 0.02, nightFactor * 0.65) + duskShift * 0.10,
    lerp(style.skyTop[1], 0.04, nightFactor * 0.65) + duskShift * 0.04,
    lerp(style.skyTop[2], 0.09, nightFactor * 0.55),
  ];
  const skyHorizon = [
    lerp(style.skyHorizon[0], 0.05, nightFactor * 0.72) + duskShift * 0.32,
    lerp(style.skyHorizon[1], 0.08, nightFactor * 0.72) + duskShift * 0.14,
    lerp(style.skyHorizon[2], 0.15, nightFactor * 0.65) - duskShift * 0.04,
  ];
  const fogColor = [
    lerp(style.fogColor[0], 0.04, nightFactor * 0.72) + duskShift * 0.18,
    lerp(style.fogColor[1], 0.06, nightFactor * 0.72) + duskShift * 0.08,
    lerp(style.fogColor[2], 0.11, nightFactor * 0.65),
  ];
  const cloudColor = [
    lerp(style.cloudColor[0], 0.32, nightFactor * 0.72) + duskShift * 0.14,
    lerp(style.cloudColor[1], 0.39, nightFactor * 0.72) - duskShift * 0.02,
    lerp(style.cloudColor[2], 0.52, nightFactor * 0.68) - duskShift * 0.14,
  ];
  const cloudShadowColor = [
    lerp(style.cloudShadowColor[0], 0.08, nightFactor * 0.72) + duskShift * 0.08,
    lerp(style.cloudShadowColor[1], 0.11, nightFactor * 0.72),
    lerp(style.cloudShadowColor[2], 0.18, nightFactor * 0.65),
  ];

  return { sunDir, sunColor, ambientColor, nightFactor, goldenFactor, skyTop, skyHorizon, fogColor, cloudColor, cloudShadowColor };
}

// Cyclic smoothstep, using the four pigment peaks in Four Seasons.
// A missing calendar leaves the original terrain unchanged.
const pigmentCycle = Array.from({ length: 24 }, (_, term) => {
  function weight(peak, width) {
    const d = Math.abs(term - peak);
    const x = Math.max(0, 1 - Math.min(d, 24 - d) / width);
    return x * x * (3 - 2 * x);
  }
  return Object.freeze([weight(3, 4.5), weight(8, 6), weight(15.5, 4.8), weight(21.5, 5)]);
});
const noSeason = Object.freeze([0, 0, 0, 0]);
export function seasonalPigments(term) {
  return Number.isInteger(term) ? pigmentCycle[((term % 24) + 24) % 24] : noSeason;
}

export class WebGLMapRenderer {
  constructor(canvas, { quality = 'high', flowTexture = false, onContextLost = null, onContextRestored = null } = {}) {
    this.canvas = canvas;
    this.mobile = quality === 'medium' || quality === 'low';
    this.low = quality === 'low';
    this.terrainSource = this.mobile ? TERRAIN_FS.replace('#version 300 es',
      '#version 300 es\n#define ATLAS_BAKED' + (this.low ? '\n#define ATLAS_LOW' : '')) : TERRAIN_FS;
    // Hosts that draw their own towns can dedicate the urban sampler
    // to river phase, depth and coverage without another texture unit.
    this.flowTexture = flowTexture;
    if (flowTexture) this.terrainSource = this.terrainSource.replace('#version 300 es', '#version 300 es\n#define ATLAS_FLOW_TEXTURE');
    this._onContextLostCb = onContextLost;
    this._onContextRestoredCb = onContextRestored;
    this.contextLost = false;
    this.texPack = null;
    this.roadMesh = null;
    this.world = null;
    this._lastSelectedRealmId = null;
    this._lastHighlightedRoutes = null;
    this.dpr = 1;

    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is unavailable in this browser context.');
    }
    this.gl = gl;

    let rendererStr = '';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      rendererStr = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
    } catch { /* ignore */ }
    this.isSoftware = /swiftshader|llvmpipe|software|mesa offscreen|basic render/i.test(rendererStr);

    this._initGpuResources();

    // Production Mobile WebView / Capacitor GPU Context-Loss Auto-Recovery!
    this._handleContextLost = (e) => {
      e.preventDefault();
      this.contextLost = true;
      this._onContextLostCb?.();
    };
    this._handleContextRestored = () => {
      this.contextLost = false;
      this._initGpuResources();
      if (this.world) {
        this.texPack = packWorldTextures(this.gl, this.world, this._lastSelectedRealmId, { preferHalfFloat: !this.isSoftware, baked: this.mobile, flowTexture: this.flowTexture });
        this.roadMesh = createRoadRibbonMesh(this.gl, this.world.geopolitics.routes, this._lastHighlightedRoutes, this.mobile);
      }
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      this._onContextRestoredCb?.();
    };
    canvas.addEventListener('webglcontextlost', this._handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', this._handleContextRestored, false);
  }

  _initGpuResources() {
    const gl = this.gl;
    this.wash = null;
    this.washTexture = null;
    this.ink = null;
    this.air = null;
    this.skyProg = createProgram(gl, SKY_VS, SKY_FS);
    this.skirtProg = createProgram(gl, SKIRT_VS, SKIRT_FS);
    this.terrainProg = createProgram(gl, TERRAIN_VS, this.terrainSource);
    this.roadProg = createProgram(gl, ROAD_VS, ROAD_FS);
    this.cloudProg = createProgram(gl, CLOUD_VS, CLOUD_FS);
    this.particleProg = createProgram(gl, PARTICLE_VS, PARTICLE_FS);

    this.noiseTex = createTileableNoiseTexture(gl, 256);
    this.detailTex = createDetailAtlasTexture(gl, 256);
    this.brushTex = createBrushTexture(gl);

    // Higher-density mesh amplified ~3.1x around camera focus by TERRAIN_VS non-uniform warp!
    this.terrainMesh = this.mobile ? createGridMesh(gl, this.low ? 128 : 192, 8) : createGridMesh(gl, this.isSoftware ? 148 : 280);
    this.skirtMesh = createHorizonSkirtMesh(gl);
    this.cloudMesh = createGridMesh(gl, this.isSoftware ? 28 : 44);
    this.particleMesh = createParticleMesh(gl, this.isSoftware ? 320 : 800);
    this.emptyVao = gl.createVertexArray();
  }

  resize(cssWidth, cssHeight, dpr = Math.min(2, window.devicePixelRatio || 1), still = false) {
    // When the host renders on demand, use the idle CPU budget for
    // sharper strokes, capped at 800k pixels on software rasterizers.
    const softCap = still ? Math.max(.65, Math.sqrt(800000 / Math.max(1, cssWidth * cssHeight))) : .65;
    const effectiveDpr = this.isSoftware ? Math.min(softCap, 2, dpr) : Math.min(2, dpr);
    this.dpr = effectiveDpr;
    const pw = Math.max(1, Math.round(cssWidth * effectiveDpr));
    const ph = Math.max(1, Math.round(cssHeight * effectiveDpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    if (!this.contextLost) this.gl.viewport(0, 0, pw, ph);
  }

  setWorld(world, selectedRealmId = null) {
    if (this.texPack) this.texPack.dispose();
    if (this.roadMesh) { this.roadMesh.dispose(); this.roadMesh = null; }
    this.world = world;
    this._lastSelectedRealmId = selectedRealmId;
    this._lastHighlightedRoutes = null;
    if (this.contextLost) return;
    this.texPack = packWorldTextures(this.gl, world, selectedRealmId, { preferHalfFloat: !this.isSoftware, baked: this.mobile, flowTexture: this.flowTexture });
    this.roadMesh = createRoadRibbonMesh(this.gl, world.geopolitics.routes, null, this.mobile);
  }

  refreshRoutes(highlightedRoutes = null) {
    this._lastHighlightedRoutes = highlightedRoutes;
    if (this.contextLost || !this.world) return;
    if (this.roadMesh) { this.roadMesh.dispose(); this.roadMesh = null; }
    this.roadMesh = createRoadRibbonMesh(this.gl, this.world.geopolitics.routes, highlightedRoutes, this.mobile);
  }

  refreshPolitical(selectedRealmId = null) {
    this._lastSelectedRealmId = selectedRealmId;
    if (!this.contextLost && this.world && this.texPack) {
      refreshPoliticalGPU(this.gl, this.texPack, this.world, selectedRealmId);
      // Rebuild road mesh discovery metadata when Fog of War updates
      this.refreshRoutes(this._lastHighlightedRoutes);
    }
  }

  refreshDiplomacy(selectedRealmId = null) {
    this._lastSelectedRealmId = selectedRealmId;
    if (!this.contextLost && this.world && this.texPack) {
      refreshDiplomacyLUT(this.gl, this.texPack, this.world.geopolitics, selectedRealmId);
    }
  }

  render(camera, state) {
    const gl = this.gl;
    if (this.contextLost || !this.world || !this.texPack) return;

    const style = MAP_STYLES[state.styleId] || MAP_STYLES.skyrim;
    const light = computeLighting(state.timeOfDay, style);
    const reliefScale = style.reliefScale * (state.reliefMultiplier ?? 1.0);
    const mapModeIdx = MODE_INDEX[state.mapMode] ?? 0;
    const blackout = this.world.blueprint.visitedOnly;
    const fogActive = blackout ? 2.0 : state.mapMode === 'fog' || !!state.fogOfWar ? 1.0 : 0.0;

    const windAngle = state.windAngle ?? 0.42;
    const windSpeed = (state.windSpeed ?? 1.0) * 0.016;
    const windDx = Math.cos(windAngle);
    const windDy = Math.sin(windAngle);
    const windX = windDx * state.elapsedSec * windSpeed;
    const windY = windDy * state.elapsedSec * windSpeed;

    if (blackout) gl.clearColor(0, 0, 0, 1);
    else gl.clearColor(light.fogColor[0], light.fogColor[1], light.fogColor[2], 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. PASS 1: Atmospheric Sky & Starfield Backdrop
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(this.skyProg.prog);
    const su = this.skyProg.uniforms;
    gl.uniform3fv(su.uSkyTop, light.skyTop);
    gl.uniform3fv(su.uSkyHorizon, light.skyHorizon);
    gl.uniform1f(su.uNightFactor, light.nightFactor);
    gl.uniform1f(su.uPaperGrain, style.paperGrain);
    gl.uniform1f(su.uTime, state.elapsedSec);
    gl.bindVertexArray(this.emptyVao);
    if (!blackout) gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Bind World Data Textures + Precomputed Tileable Noise & Mipmapped Detail Atlases
    const tp = this.texPack;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tp.terrainTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tp.reliefTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tp.borderTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tp.idTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, tp.realmLutTex);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.noiseTex);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.detailTex);
    gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, this.brushTex);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, tp.urbanTex);

    // 1b. PASS 1b: Seamless Infinite Horizon Ocean / Vellum / Silk Skirt (zero floating trapezoid!)
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(this.skirtProg.prog);
    const sku = this.skirtProg.uniforms;
    gl.uniformMatrix4fv(sku.uViewProj, false, camera.viewProj);
    gl.uniform1i(sku.uNoiseTex, 5);
    gl.uniform1i(sku.uDetailTex, 6);
    gl.uniform3fv(sku.uCameraPos, camera.eye);
    gl.uniform3fv(sku.uSunDir, light.sunDir);
    gl.uniform3fv(sku.uSunColor, light.sunColor);
    gl.uniform3fv(sku.uAmbientColor, light.ambientColor);
    gl.uniform3fv(sku.uWaterTint, style.waterTint);
    gl.uniform3fv(sku.uFogColor, light.fogColor);
    gl.uniform3fv(sku.uSkyHorizon, light.skyHorizon);
    gl.uniform1f(sku.uTime, state.elapsedSec);
    gl.uniform1f(sku.uNightFactor, light.nightFactor);
    gl.uniform1f(sku.uPaperGrain, style.paperGrain);
    gl.uniform1i(sku.uStyleMode, style.shaderMode);
    gl.bindVertexArray(this.skirtMesh.vao);
    if (!blackout) gl.drawElements(gl.TRIANGLES, this.skirtMesh.indexCount, gl.UNSIGNED_SHORT, 0);

    // 2. PASS 2: Camera-Focused 3D Displaced Relief Terrain + Organic Cities + Voronoi Farmlands + fwidth() Borders
    gl.useProgram(this.terrainProg.prog);
    const tu = this.terrainProg.uniforms;

    gl.uniformMatrix4fv(tu.uViewProj, false, camera.viewProj);
    const season = seasonalPigments(state.solarTerm);
    gl.uniform4fv(tu.uSeason, season);
    const wash = state.groundWash;
    if (wash) {
      gl.activeTexture(gl.TEXTURE8);
      this.washTexture ??= gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.washTexture);
      if (wash !== this.wash) {
        this.wash = wash;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, wash.canvas);
      }
      gl.uniform3f(tu.uSite, wash.x, wash.z, 1 / wash.span);
      gl.uniform1i(tu.uGroundWash, 8);
      gl.activeTexture(gl.TEXTURE0);
    } else {
      gl.uniform3f(tu.uSite, 0, 0, 0);
      gl.uniform1i(tu.uGroundWash, 0);
    }
    gl.uniform1i(tu.uTerrainTex, 0);
    gl.uniform1i(tu.uReliefTex, 1);
    gl.uniform1i(tu.uBorderTex, 2);
    gl.uniform1i(tu.uIdTex, 3);
    gl.uniform1i(tu.uRealmLutTex, 4);
    gl.uniform1i(tu.uNoiseTex, 5);
    gl.uniform1i(tu.uDetailTex, 6);
    gl.uniform1i(tu.uBrushTex, 9);
    gl.uniform1i(tu.uUrbanTex, 7);

    gl.uniform3fv(tu.uCameraPos, camera.eye);
    gl.uniform3fv(tu.uSunDir, light.sunDir);
    gl.uniform3fv(tu.uSunColor, light.sunColor);
    gl.uniform3fv(tu.uAmbientColor, light.ambientColor);
    gl.uniform1f(tu.uNightFactor, light.nightFactor);
    gl.uniform1f(tu.uGoldenFactor, light.goldenFactor);

    gl.uniform1f(tu.uTime, state.elapsedSec);
    gl.uniform1f(tu.uSeaLevel, this.world.terrain.seaLevel);
    gl.uniform1f(tu.uReliefScale, reliefScale);
    gl.uniform1f(tu.uTexelSize, 1.0 / tp.width);
    // Ground scale belongs to the terrain. A host may extend the camera
    // down to street level without delaying the regional detail pass.
    const surfaceZoom = clamp(Math.log(2.55 / camera.distance) / Math.log(2.55 / 0.13), 0, 1);
    gl.uniform1f(tu.uZoom, surfaceZoom);
    gl.uniform2f(tu.uFocusUv, clamp((camera.targetX + 1) * 0.5, 0.08, 0.92), clamp((camera.targetZ + 1) * 0.5, 0.08, 0.92));

    gl.uniform1i(tu.uStyleMode, style.shaderMode);
    gl.uniform1i(tu.uMapMode, mapModeIdx);
    gl.uniform3fv(tu.uWaterTint, style.waterTint);
    gl.uniform3fv(tu.uShallowTint, style.shallowTint);
    gl.uniform3fv(tu.uFogColor, light.fogColor);
    gl.uniform3fv(tu.uSkyHorizon, light.skyHorizon);
    gl.uniform1f(tu.uBorderOpacity, style.borderOpacity);
    gl.uniform1f(tu.uFillOpacityHybrid, style.fillOpacityHybrid);
    gl.uniform1f(tu.uFillOpacityPolitical, style.fillOpacityPolitical);
    gl.uniform1f(tu.uContourStrength, style.contourStrength);
    gl.uniform1f(tu.uPaperGrain, style.paperGrain);
    gl.uniform1f(tu.uCoastalRipples, style.coastalRipples);
    gl.uniform1f(tu.uInkEdges, style.inkEdges);
    gl.uniform1f(tu.uCityLightBoost, style.cityLightBoost);

    const effCloudDensity = clamp(state.cloudDensity ?? 0.50, 0, 1);
    gl.uniform1f(tu.uCloudDensity, state.showClouds === false ? 0.0 : effCloudDensity);
    gl.uniform2f(tu.uWindOffset, windX, windY);
    gl.uniform1f(tu.uFogEnabled, fogActive);
    gl.uniform1f(tu.uShowBorders, state.showBorders === false ? 0.0 : 1.0);
    gl.uniform1f(tu.uHoveredProv, (state.hoveredProvinceIndex || 0) / 255.0);
    gl.uniform1f(tu.uSelectedProv, (state.selectedProvinceIndex || 0) / 255.0);
    gl.uniform1f(tu.uSelectedRealm, (state.selectedRealmIndex || 0) / 255.0);
    gl.uniform1i(tu.uShadowSteps, this.isSoftware ? 2 : 5);

    if (this.mobile) {
      gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, tp.surfaceTex);
      gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, tp.mineralTex);
      gl.uniform1i(tu.uSurfaceTex, 13);
      gl.uniform1i(tu.uMineralTex, 14);
      gl.activeTexture(gl.TEXTURE0);
    }
    drawRelief(gl, this.terrainMesh, camera, surfaceZoom, reliefScale);

    // 2b. PASS 2b: Depth-Tested 3D Terrain-Hugging Spline Roads, Passes & Sea Lanes (100% Mountain-Occluded!)
    if (state.showRoutes !== false && this.roadMesh) {
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(-2.0, -3.0);

      gl.useProgram(this.roadProg.prog);
      const ru = this.roadProg.uniforms;
      const ov = style.overlay;
      const roadCol = parseCssColorRgba(ov.roadColor, [0.92, 0.80, 0.56, 0.90]);
      const casingCol = parseCssColorRgba(ov.roadCasing ?? ov.labelStroke, [0.05, 0.07, 0.10, 0.92]);
      const seaCol = parseCssColorRgba(ov.seaLaneColor, [0.58, 0.80, 0.90, 0.65]);

      // In relief view the road pigment shares the sky colour. Keep
      // itineraries, maritime dashes and the political chart legible.
      if (style.shaderMode === 4 && mapModeIdx === 1) {
        roadCol[1] *= 1 - .19 * light.goldenFactor;
        roadCol[2] *= 1 - .33 * light.goldenFactor;
        for (let i = 0; i < 3; i++) {
          roadCol[i] = lerp(roadCol[i], [.32, .39, .46][i], light.nightFactor);
          casingCol[i] *= 1 - .46 * light.nightFactor;
        }
      }
      gl.uniformMatrix4fv(ru.uViewProj, false, camera.viewProj);
      gl.uniform1i(ru.uTerrainTex, 0);
      gl.uniform1i(ru.uGroundRoads, style.shaderMode === 4 && mapModeIdx === 1 ? 1 : 0);
      gl.uniform1i(ru.uDetailTex, 6);
      gl.uniform1i(ru.uFlow, this.flowTexture ? 1 : 0);
      gl.uniform1i(ru.uChannel, 7);
      if (wash?.streets) gl.uniform3f(ru.uSite, wash.x, wash.z, 1 / wash.span);
      else gl.uniform3f(ru.uSite, 0, 0, 0);
      gl.uniform1i(ru.uBorderTex, 2);
      gl.uniform1f(ru.uSeaLevel, this.world.terrain.seaLevel);
      gl.uniform1f(ru.uReliefScale, reliefScale);
      gl.uniform1f(ru.uRoadScale, clamp(camera.distance * 0.00142, state.roadMinWidth ?? 0.00050, 0.00265));
      gl.uniform1f(ru.uFogEnabled, fogActive);
      gl.uniform1f(ru.uZoom, surfaceZoom);
      gl.uniform1f(ru.uTime, state.elapsedSec);
      gl.uniform4fv(ru.uRoadColor, roadCol);
      gl.uniform4fv(ru.uRoadCasing, casingCol);
      gl.uniform4fv(ru.uSeaLaneColor, seaCol);
      gl.uniform4f(ru.uHighlightColor, 1.0, 0.88, 0.48, 1.0);
      gl.uniform3fv(ru.uFogColor, light.fogColor);
      gl.uniform3fv(ru.uCameraPos, camera.eye);

      drawRoutes(gl,this.roadMesh,camera,reliefScale);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    // Depth-tested host geometry shares the terrain and cloud camera.
    if (!blackout && state.instances?.length) {
      this.ink ??= new InkInstances(gl);
      this.ink.draw(camera, state, season, light, windDx, windDy, reliefScale, this.world.terrain.seaLevel);
    }

    // Translucent atmospheric washes sit behind the cloud deck. Opaque
    // roofs, tree crowns and relief have already populated the depth buffer.
    if (!blackout && state.air?.length) {
      this.air ??= new InkInstances(gl, true);
      this.air.draw(camera, state, season, light, windDx, windDy);
    }

    // 3. PASS 3: Real-Time Volumetric Moving Clouds (Skyrim Dive-Through & Chinese Valley Cloud-Sea!)
    if ((!this.low || style.shaderMode !== 4 || mapModeIdx !== 1) && !blackout && state.showClouds !== false && (effCloudDensity > 0.02 || fogActive > 0.5)) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(this.cloudProg.prog);
      const cu = this.cloudProg.uniforms;

      gl.uniformMatrix4fv(cu.uViewProj, false, camera.viewProj);
      gl.uniform1i(cu.uTerrainTex, 0);
      gl.uniform1i(cu.uBorderTex, 2);
      gl.uniform1i(cu.uNoiseTex, 5);
      gl.uniform3fv(cu.uSunDir, light.sunDir);
      gl.uniform3fv(cu.uCloudColor, light.cloudColor);
      gl.uniform3fv(cu.uCloudShadowColor, light.cloudShadowColor);
      gl.uniform2f(cu.uCameraTargetXZ, camera.targetX, camera.targetZ);
      gl.uniform1f(cu.uZoomParting, clamp((camera.zoomNormalized - 0.25) / 0.65, 0, 1));
      gl.uniform1f(cu.uCloudDensity, effCloudDensity);
      gl.uniform1f(cu.uFogEnabled, fogActive);
      gl.uniform1f(cu.uSeaLevel, this.world.terrain.seaLevel);
      gl.uniform1f(cu.uReliefScale, reliefScale);
      gl.uniform1f(cu.uTime, state.elapsedSec);
      gl.uniform1i(cu.uStyleMode, style.shaderMode);

      gl.bindVertexArray(this.cloudMesh.vao);

      const isXianxia = style.shaderMode === 4;
      const lowerAlt = isXianxia ? (reliefScale * 0.34 + 0.025) : (reliefScale * 0.62 + 0.055);
      const upperAlt = isXianxia ? (reliefScale * 0.54 + 0.060) : (reliefScale * 0.90 + 0.12);

      gl.uniform1f(cu.uCloudAltitude, lowerAlt);
      gl.uniform1f(cu.uCloudOpacity, style.cloudOpacity * (this.isSoftware ? 0.85 : 0.65));
      gl.uniform1f(cu.uLayerScale, isXianxia ? 1.15 : 1.0);
      gl.uniform2f(cu.uWindOffset, windX, windY);
      gl.drawElements(gl.TRIANGLES, this.cloudMesh.indexCount, gl.UNSIGNED_INT, 0);

      if (!this.isSoftware && !this.mobile) {
        gl.uniform1f(cu.uCloudAltitude, upperAlt);
        gl.uniform1f(cu.uCloudOpacity, style.cloudOpacity * (isXianxia ? 0.42 : 0.55));
        gl.uniform1f(cu.uLayerScale, 0.78);
        gl.uniform2f(cu.uWindOffset, windX * 1.42 + 0.37, windY * 1.42 - 0.23);
        gl.drawElements(gl.TRIANGLES, this.cloudMesh.indexCount, gl.UNSIGNED_INT, 0);
      }
    }

    // 4. PASS 4: 3D Atmospheric Weather Particles (Snow, Embers, Storm, Mist, Sand)
    const weatherKey = state.weather ?? this.world.blueprint?.climate?.weather ?? 'clouds';
    const wCfg = WEATHER_CONFIG[weatherKey] || WEATHER_CONFIG.clouds;
    if (!blackout && state.showWeather !== false && wCfg.type > 0 && wCfg.opacity > 0.01) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.useProgram(this.particleProg.prog);
      const pu = this.particleProg.uniforms;
      gl.uniformMatrix4fv(pu.uViewProj, false, camera.viewProj);
      gl.uniform1f(pu.uTime, state.elapsedSec * (0.6 + (state.windSpeed ?? 1.0) * 0.5));
      gl.uniform2f(pu.uWindDir, windDx, windDy);
      gl.uniform1f(pu.uParticleType, wCfg.type);
      gl.uniform1f(pu.uPointScale, 5.2 * this.dpr);
      gl.uniform3fv(pu.uParticleColor, wCfg.color);
      gl.uniform1f(pu.uParticleOpacity, wCfg.opacity * (style.paperGrain > 0.5 ? 0.55 : 1.0));
      gl.bindVertexArray(this.particleMesh.vao);
      gl.drawArrays(gl.POINTS, 0, this.particleMesh.count);
    }

    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    this.canvas.removeEventListener('webglcontextlost', this._handleContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this._handleContextRestored, false);
    if (this.texPack) this.texPack.dispose();
    if (this.roadMesh) this.roadMesh.dispose();
    if (this.noiseTex) gl.deleteTexture(this.noiseTex);
    if (this.brushTex) gl.deleteTexture(this.brushTex);
    if (this.detailTex) gl.deleteTexture(this.detailTex);
    if (this.washTexture) gl.deleteTexture(this.washTexture);
    this.ink?.dispose();
    this.air?.dispose();
    this.terrainMesh.dispose();
    this.skirtMesh.dispose();
    this.cloudMesh.dispose();
    this.particleMesh.dispose();
    gl.deleteVertexArray(this.emptyVao);
    gl.deleteProgram(this.skyProg.prog);
    gl.deleteProgram(this.skirtProg.prog);
    gl.deleteProgram(this.terrainProg.prog);
    gl.deleteProgram(this.roadProg.prog);
    gl.deleteProgram(this.cloudProg.prog);
    gl.deleteProgram(this.particleProg.prog);
  }
}

// One immutable triangle mesh per batch, packed XYZ RGB. Instance rows
// contain world XYZ, scale, cos/sin yaw, brightness and a stable variation.
// Kinds are architecture (0), evergreen (1), deciduous (2), crop (3), soil (4).
// The host replaces rows only when visible placements change.
class InkInstances {
  constructor(gl, airborne = false) {
    this.gl = gl;
    this.airborne = airborne;
    this.program = airborne ? createProgram(gl, AIR_VS, AIR_FS) : createProgram(gl, INK_VS, INK_FS);
    this.models = new Map();
  }

  upload(mesh) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    function pair(index, size, divisor) {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      for (let i = 0; i < 2; i++) {
        gl.enableVertexAttribArray(index + i);
        gl.vertexAttribPointer(index + i, size, gl.FLOAT, false, 8 * size, i * 4 * size);
        gl.vertexAttribDivisor(index + i, divisor);
      }
      return buffer;
    }
    const model = pair(0, 3, 0);
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
    const instances = pair(2, 4, 1);
    const record = { vao, model, instances, rows: null };
    this.models.set(mesh, record);
    return record;
  }

  draw(camera, state, season, light, dx, dy, reliefScale, seaLevel) {
    const gl = this.gl;
    const { prog, uniforms: u } = this.program;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(u.vp, false, camera.viewProj);
    if (!this.airborne) {
      gl.uniform1i(u.uTerrainTex, 0);
      gl.uniform1f(u.uSeaLevel, seaLevel);
      gl.uniform1f(u.uReliefScale, reliefScale);
    } else {
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.uniform4fv(u.season, season);
    gl.uniform1f(u.night, light.nightFactor);
    gl.uniform1f(u.time, state.elapsedSec);
    const strength = state.windSpeed ?? 1;
    gl.uniform2f(u.wind, -dx * strength, -dy * strength);
    const batches = this.airborne ? state.air : state.instances;
    for (const { mesh, rows, kind } of batches) {
      if (!rows.length) continue;
      if (this.airborne) {
        if (kind === airKinds.glow ? !light.nightFactor : !strength) continue;
        if (kind === airKinds.leaf && !season[0] && !season[2]) continue;
      }
      const batch = this.models.get(mesh) ?? this.upload(mesh);
      if (rows !== batch.rows) {
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.instances);
        gl.bufferData(gl.ARRAY_BUFFER, rows, gl.DYNAMIC_DRAW);
        batch.rows = rows;
      }
      gl.bindVertexArray(batch.vao);
      gl.uniform1i(u.kind, kind);
      if (kind === 5) {
        gl.depthMask(false);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      }
      gl.drawArraysInstanced(gl.TRIANGLES, 0, mesh.length / 6, rows.length / 8);
      if (kind === 5) {
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    }
    gl.bindVertexArray(null);
    if (this.airborne) {
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
  }

  dispose() {
    const gl = this.gl;
    for (const { vao, model, instances } of this.models.values()) {
      gl.deleteBuffer(model);
      gl.deleteBuffer(instances);
      gl.deleteVertexArray(vao);
    }
    gl.deleteProgram(this.program.prog);
  }
}
