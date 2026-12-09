// WebGL2 Real-Time 3D Cartographic Renderer:
// Displaced Relief Mesh + Dual-Layer Volumetric Moving Clouds + 3D Weather Particles + Atmospheric Sky.

import { SKY_VS, SKY_FS, TERRAIN_VS, TERRAIN_FS, CLOUD_VS, CLOUD_FS, PARTICLE_VS, PARTICLE_FS } from './shaders.js';
import { packWorldTextures, refreshPoliticalGPU, refreshDiplomacyLUT, createTileableNoiseTexture, createDetailAtlasTexture } from './textures.js';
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
  // Cache all active uniform locations once
  const uniforms = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(prog, i);
    if (info) uniforms[info.name] = gl.getUniformLocation(prog, info.name);
  }
  return { prog, uniforms };
}

function createGridMesh(gl, segments) {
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
  for (let y = 0; y < segments; y++) {
    for (let x = 0; x < segments; x++) {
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
    vao, vbo, ibo, indexCount: indices.length,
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
  // Daylight curve: sunrise around 6h, noon at 12h, sunset around 18.5h
  const sunArc = ((h - 6) / 12) * Math.PI;
  const sunElevSin = Math.sin(sunArc);
  const isPaper = style.paperGrain > 0.5;

  // Keep slight directional relief light even at night (moonlight) and warm clarity on parchment
  const nightFactor = isPaper ? clamp((-sunElevSin + 0.1) * 0.25, 0, 0.25) : clamp((-sunElevSin + 0.12) * 1.35, 0, 1);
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

  return { sunDir, sunColor, ambientColor, nightFactor, skyTop, skyHorizon, fogColor, cloudColor, cloudShadowColor };
}

export class WebGLMapRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: false,
      depth: true,
      preserveDrawingBuffer: true, // Enables crisp one-click PNG map exports
      powerPreference: 'high-performance',
    });
    if (!gl) {
      throw new Error('WebGL2 is unavailable in this browser context.');
    }
    this.gl = gl;

    // Detect software WebGL (e.g. SwiftShader / llvmpipe) to maintain silky UI responsiveness
    let rendererStr = '';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      rendererStr = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) || '');
    } catch { /* ignore */ }
    this.isSoftware = /swiftshader|llvmpipe|software|mesa offscreen|basic render/i.test(rendererStr);

    // Compile shader suite
    this.skyProg = createProgram(gl, SKY_VS, SKY_FS);
    this.terrainProg = createProgram(gl, TERRAIN_VS, TERRAIN_FS);
    this.cloudProg = createProgram(gl, CLOUD_VS, CLOUD_FS);
    this.particleProg = createProgram(gl, PARTICLE_VS, PARTICLE_FS);

    // Precompute seamless tileable 256x256 procedural cloud/silk atlas & mipmapped rock/canopy/grit detail atlas
    this.noiseTex = createTileableNoiseTexture(gl, 256);
    this.detailTex = createDetailAtlasTexture(gl, 256);

    // Higher-resolution displaced terrain mesh to preserve crisp 512x512 mountain ridges & karst spires
    this.terrainMesh = createGridMesh(gl, this.isSoftware ? 128 : 200);
    this.cloudMesh = createGridMesh(gl, this.isSoftware ? 28 : 44);
    this.particleMesh = createParticleMesh(gl, this.isSoftware ? 320 : 800);
    this.emptyVao = gl.createVertexArray();

    this.texPack = null;
    this.world = null;
    this.dpr = 1;
  }

  resize(cssWidth, cssHeight, dpr = Math.min(2, window.devicePixelRatio || 1)) {
    const effectiveDpr = this.isSoftware ? Math.min(0.65, dpr) : Math.min(2, dpr);
    this.dpr = effectiveDpr;
    const pw = Math.max(1, Math.round(cssWidth * effectiveDpr));
    const ph = Math.max(1, Math.round(cssHeight * effectiveDpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.gl.viewport(0, 0, pw, ph);
  }

  setWorld(world, selectedRealmId = null) {
    if (this.texPack) this.texPack.dispose();
    this.world = world;
    this.texPack = packWorldTextures(this.gl, world, selectedRealmId);
  }

  refreshPolitical(selectedRealmId = null) {
    if (this.world && this.texPack) {
      refreshPoliticalGPU(this.gl, this.texPack, this.world, selectedRealmId);
    }
  }

  refreshDiplomacy(selectedRealmId = null) {
    if (this.world && this.texPack) {
      refreshDiplomacyLUT(this.gl, this.texPack, this.world.geopolitics, selectedRealmId);
    }
  }

  render(camera, state) {
    const gl = this.gl;
    if (!this.world || !this.texPack) return;

    const style = MAP_STYLES[state.styleId] || MAP_STYLES.skyrim;
    const light = computeLighting(state.timeOfDay, style);
    const reliefScale = style.reliefScale * (state.reliefMultiplier ?? 1.0);
    const mapModeIdx = MODE_INDEX[state.mapMode] ?? 0;
    const fogActive = state.mapMode === 'fog' || !!state.fogOfWar ? 1.0 : 0.0;

    // Wind offset drifts continuously in real time!
    const windAngle = state.windAngle ?? 0.42;
    const windSpeed = (state.windSpeed ?? 1.0) * 0.016;
    const windDx = Math.cos(windAngle);
    const windDy = Math.sin(windAngle);
    const windX = windDx * state.elapsedSec * windSpeed;
    const windY = windDy * state.elapsedSec * windSpeed;

    gl.clearColor(light.fogColor[0], light.fogColor[1], light.fogColor[2], 1.0);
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
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Bind World Data Textures + Precomputed Tileable Noise & Mipmapped Detail Atlases
    const tp = this.texPack;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tp.terrainTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tp.reliefTex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tp.borderTex);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tp.idTex);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, tp.realmLutTex);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.noiseTex);
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, this.detailTex);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, tp.urbanTex);

    // 2. PASS 2: 3D Displaced Relief Terrain + Micro-Detail Normals + Cast Shadows + Urban Grids + fwidth() Borders
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(this.terrainProg.prog);
    const tu = this.terrainProg.uniforms;

    gl.uniformMatrix4fv(tu.uViewProj, false, camera.viewProj);
    gl.uniform1i(tu.uTerrainTex, 0);
    gl.uniform1i(tu.uReliefTex, 1);
    gl.uniform1i(tu.uBorderTex, 2);
    gl.uniform1i(tu.uIdTex, 3);
    gl.uniform1i(tu.uRealmLutTex, 4);
    gl.uniform1i(tu.uNoiseTex, 5);
    gl.uniform1i(tu.uDetailTex, 6);
    gl.uniform1i(tu.uUrbanTex, 7);

    gl.uniform3fv(tu.uCameraPos, camera.eye);
    gl.uniform3fv(tu.uSunDir, light.sunDir);
    gl.uniform3fv(tu.uSunColor, light.sunColor);
    gl.uniform3fv(tu.uAmbientColor, light.ambientColor);
    gl.uniform1f(tu.uNightFactor, light.nightFactor);

    gl.uniform1f(tu.uTime, state.elapsedSec);
    gl.uniform1f(tu.uSeaLevel, this.world.terrain.seaLevel);
    gl.uniform1f(tu.uReliefScale, reliefScale);
    gl.uniform1f(tu.uTexelSize, 1.0 / tp.width);
    gl.uniform1f(tu.uZoom, camera.zoomNormalized);

    gl.uniform1i(tu.uStyleMode, style.shaderMode);
    gl.uniform1i(tu.uMapMode, mapModeIdx);
    gl.uniform3fv(tu.uWaterTint, style.waterTint);
    gl.uniform3fv(tu.uShallowTint, style.shallowTint);
    gl.uniform3fv(tu.uFogColor, light.fogColor);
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

    gl.bindVertexArray(this.terrainMesh.vao);
    gl.drawElements(gl.TRIANGLES, this.terrainMesh.indexCount, gl.UNSIGNED_INT, 0);

    // 3. PASS 3: Real-Time Volumetric Moving Clouds (Skyrim Dive-Through & Chinese Valley Cloud-Sea!)
    if (state.showClouds !== false && (effCloudDensity > 0.02 || fogActive > 0.5)) {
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

      // In Chinese Cultivation Scroll (shaderMode === 4), seat the swirling cloud-sea lower around karst bases
      // so azurite/gold summits pierce starkly above the clouds!
      const isXianxia = style.shaderMode === 4;
      const lowerAlt = isXianxia ? (reliefScale * 0.34 + 0.025) : (reliefScale * 0.62 + 0.055);
      const upperAlt = isXianxia ? (reliefScale * 0.54 + 0.060) : (reliefScale * 0.90 + 0.12);

      // Lower misty valley/mountain-flank cloud deck
      gl.uniform1f(cu.uCloudAltitude, lowerAlt);
      gl.uniform1f(cu.uCloudOpacity, style.cloudOpacity * (this.isSoftware ? 0.85 : 0.65));
      gl.uniform1f(cu.uLayerScale, isXianxia ? 1.15 : 1.0);
      gl.uniform2f(cu.uWindOffset, windX, windY);
      gl.drawElements(gl.TRIANGLES, this.cloudMesh.indexCount, gl.UNSIGNED_INT, 0);

      // Upper sweeping high-altitude cloud layer (parallax offset on hardware GPUs)
      if (!this.isSoftware) {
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
    if (state.showWeather !== false && wCfg.type > 0 && wCfg.opacity > 0.01) {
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
    if (this.texPack) this.texPack.dispose();
    if (this.noiseTex) gl.deleteTexture(this.noiseTex);
    if (this.detailTex) gl.deleteTexture(this.detailTex);
    this.terrainMesh.dispose();
    this.cloudMesh.dispose();
    this.particleMesh.dispose();
    gl.deleteVertexArray(this.emptyVao);
    gl.deleteProgram(this.skyProg.prog);
    gl.deleteProgram(this.terrainProg.prog);
    gl.deleteProgram(this.cloudProg.prog);
    gl.deleteProgram(this.particleProg.prog);
  }
}
