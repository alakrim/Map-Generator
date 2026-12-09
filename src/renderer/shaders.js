// Ultra-Sharp Multi-Scale GLSL ES 3.00 Cartographic Shader Suite:
// - Raymarched cast mountain relief shadows (crisp dark valley shadows from orbital & close-up!)
// - Mipmapped uDetailTex rock crags, cliff strata, individual tree-crown forest canopies & eroded grit
// - Screen-space derivative fwidth() razor-sharp Age-of-Civilizations borders (zero blurry glow!)
// - Authentic Chinese Cultivation Scroll (Qinglü Shanshui 青绿山水: malachite jade, azurite peaks,
//   ochre bases, sumi-e cunfa cliff strokes, taidian ink dots, curling sea waves & auspicious cloud-sea!)
// - Sculpted high-contrast drifting Skyrim clouds with crystal-clear air between cloud banks!

export const SKY_VS = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.9999, 1.0);
}
`;

export const SKY_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform float uNightFactor;
uniform float uPaperGrain;
uniform float uTime;
out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 col = mix(uSkyHorizon, uSkyTop, clamp(vUv.y * 1.15, 0.0, 1.0));
  col += (1.0 - smoothstep(0.0, 0.55, vUv.y)) * (1.0 - uPaperGrain) * vec3(0.04, 0.03, 0.025) * (1.0 - uNightFactor * 0.7);

  if (uNightFactor > 0.2 && uPaperGrain < 0.3) {
    vec2 gUv = vUv * vec2(220.0, 130.0);
    vec2 cell = floor(gUv);
    vec2 f = fract(gUv) - 0.5;
    float h = hash21(cell);
    if (h > 0.992) {
      float dotStar = smoothstep(0.30, 0.04, length(f));
      float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + h * 90.0);
      col += vec3(0.78, 0.88, 1.0) * dotStar * twinkle * smoothstep(0.2, 0.85, uNightFactor) * smoothstep(0.30, 0.85, vUv.y);
    }
  }

  if (uPaperGrain > 0.3) {
    float g = (hash21(floor(vUv * 420.0)) - 0.5) * 0.028 * uPaperGrain;
    float vig = 1.0 - dot(vUv - 0.5, vUv - 0.5) * 0.34;
    col = col * vig + g;
  }

  fragColor = vec4(col, 1.0);
}
`;

export const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aUv;

uniform mat4 uViewProj;
uniform sampler2D uTerrainTex;
uniform float uSeaLevel;
uniform float uReliefScale;

out vec2 vUv;
out vec3 vWorldPos;
out float vElevation;

void main() {
  vUv = aUv;
  float elev = texture(uTerrainTex, aUv).r;
  vElevation = elev;
  float alt = max(0.0, (elev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  float wy = alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;
  vec3 worldPos = vec3(aUv.x * 2.0 - 1.0, wy, aUv.y * 2.0 - 1.0);
  vWorldPos = worldPos;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

export const TERRAIN_FS = `#version 300 es
precision highp float;

in vec2 vUv;
in vec3 vWorldPos;
in float vElevation;

uniform sampler2D uTerrainTex;
uniform sampler2D uReliefTex;
uniform sampler2D uBorderTex;
uniform sampler2D uIdTex;
uniform sampler2D uRealmLutTex;
uniform sampler2D uNoiseTex;  // Cloud & silk/water atlas
uniform sampler2D uDetailTex; // Mipmapped high-frequency rock crag / tree canopy / eroded grit / ink hatch atlas!
uniform sampler2D uUrbanTex;  // R=urbanCore, G=farmField, B=roadMask, A=settlementHeat

uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform float uNightFactor;

uniform float uTime;
uniform float uSeaLevel;
uniform float uReliefScale;
uniform float uTexelSize;
uniform float uZoom;          // 0.0 orbital -> 1.0 deep tactical close-up!

uniform int uStyleMode;       // 0=skyrim, 1=parchment, 2=political, 3=warroom, 4=xianxia (Chinese Scroll), 5=orbital
uniform int uMapMode;         // 0=hybrid, 1=terrain, 2=political, 3=diplomacy, 4=prosperity, 5=fog
uniform vec3 uWaterTint;
uniform vec3 uShallowTint;
uniform vec3 uFogColor;
uniform float uBorderOpacity;
uniform float uFillOpacityHybrid;
uniform float uFillOpacityPolitical;
uniform float uContourStrength;
uniform float uPaperGrain;
uniform float uCoastalRipples;
uniform float uInkEdges;
uniform float uCityLightBoost;

uniform float uCloudDensity;
uniform vec2 uWindOffset;
uniform float uFogEnabled;
uniform float uShowBorders;
uniform float uHoveredProv;
uniform float uSelectedProv;
uniform float uSelectedRealm;
uniform int uShadowSteps;

out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float sampleCloudShadow(vec2 uv) {
  vec2 p = uv * 1.25 + uWindOffset;
  vec2 warp = texture(uNoiseTex, p * 0.55 + vec2(0.17, 0.31)).rg - 0.5;
  float c1 = texture(uNoiseTex, p + warp * 0.16).r;
  float c2 = texture(uNoiseTex, p * 1.95 - uWindOffset * 0.35 + warp * 0.10).g;
  float n = c1 * 0.66 + c2 * 0.34;
  float thresh = mix(0.76, 0.42, clamp(uCloudDensity, 0.0, 1.0));
  return smoothstep(thresh, thresh + 0.17, n);
}

float sampleHeight(vec2 uv) {
  float e = texture(uTerrainTex, clamp(uv, 0.002, 0.998)).r;
  float alt = max(0.0, (e - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  return alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;
}

// Adaptive Raymarched Cast Terrain Shadow (crisp mountain valley shadows; scales cleanly on software & hardware GPUs!)
float computeTerrainShadow(vec2 uv, float h0, vec3 sunDir) {
  vec2 rayDir = normalize(sunDir.xz + vec2(0.0001));
  float slopePerUv = (sunDir.y / max(0.25, length(sunDir.xz))) * 2.0;
  float shade = 1.0;
  for (int i = 1; i <= 5; i++) {
    if (i > uShadowSteps) break;
    float fi = float(i);
    float dist = 0.0056 * fi * (1.0 + 0.24 * fi);
    float hSample = sampleHeight(uv + rayDir * dist);
    float rayH = h0 + dist * slopePerUv * 0.95;
    if (hSample > rayH) {
      float penumbra = clamp((hSample - rayH) * 28.0, 0.0, 1.0);
      shade = min(shade, 1.0 - penumbra * 0.68);
    }
  }
  return shade;
}

// High-Detail Natural Biome Coloration with Faceted Rock Crags & Individual Tree Canopy Stippling!
vec3 naturalBiomeColor(float alt, float moisture, float temp, float veg, float slope, float crag, float canopy, float grit) {
  vec3 beach = mix(vec3(0.68, 0.61, 0.46), vec3(0.78, 0.72, 0.56), grit);
  vec3 grass = mix(vec3(0.40, 0.47, 0.25), vec3(0.21, 0.36, 0.19), moisture);
  grass *= mix(0.84, 1.14, grit); // Visible rough steppe/meadow texture!

  // Individual textured pine/woodland tree canopies (dark crown crevices vs sunlit green canopy tops!)
  vec3 forestBase = mix(vec3(0.07, 0.15, 0.09), vec3(0.19, 0.34, 0.20), canopy);
  vec3 taigaBase  = mix(vec3(0.07, 0.13, 0.12), vec3(0.18, 0.30, 0.24), canopy);
  vec3 tundra = mix(vec3(0.38, 0.40, 0.35), vec3(0.56, 0.57, 0.52), grit * 0.6 + crag * 0.4);
  vec3 desert = mix(vec3(0.64, 0.48, 0.30), vec3(0.80, 0.66, 0.44), grit * 0.7 + crag * 0.3);

  // Sharp faceted granite & alpine scree with dark fracture crevices!
  vec3 rock = mix(vec3(0.16, 0.17, 0.20), vec3(0.42, 0.40, 0.38), crag);
  vec3 snow = mix(vec3(0.82, 0.88, 0.94), vec3(0.97, 0.99, 1.00), crag * 0.5 + 0.5);

  vec3 lowCol = grass;
  float forestMask = smoothstep(0.32, 0.68, veg);
  lowCol = mix(lowCol, forestBase, forestMask);
  lowCol = mix(lowCol, desert, smoothstep(0.55, 0.76, temp) * (1.0 - smoothstep(0.16, 0.42, moisture)));
  lowCol = mix(lowCol, taigaBase, (1.0 - smoothstep(0.24, 0.48, temp)) * smoothstep(0.28, 0.58, moisture));
  lowCol = mix(lowCol, tundra, 1.0 - smoothstep(0.14, 0.32, temp));
  lowCol = mix(beach, lowCol, smoothstep(0.0, 0.015, alt));

  // Exposed craggy cliffs on steep slopes & high altitudes (reveals rugged mountain ribs!)
  float rockMask = clamp(smoothstep(0.26, 0.48, alt) + smoothstep(0.20, 0.46, slope) * 0.82, 0.0, 1.0);
  vec3 col = mix(lowCol, rock, rockMask);

  // Wind-scoured snow ridges: clings to ledges & peaks while exposing dark vertical granite cliffs!
  float snowLine = mix(0.30, 0.64, clamp(temp, 0.0, 1.0));
  float snowMask = smoothstep(snowLine, snowLine + 0.14, alt + (crag - 0.45) * 0.12) * (1.0 - smoothstep(0.36, 0.68, slope) * 0.62);
  col = mix(col, snow, clamp(snowMask, 0.0, 1.0));
  return col;
}

void main() {
  vec4 tData = texture(uTerrainTex, vUv);
  vec4 rData = texture(uReliefTex, vUv);
  vec4 bData = texture(uBorderTex, vUv);
  vec4 idData = texture(uIdTex, vUv);

  // Multi-scale crisp detail atlas samples (mipmapped -> razor sharp from orbital AND close-up!)
  vec4 detCoarse = texture(uDetailTex, vUv * 9.5);
  vec4 detFine   = texture(uDetailTex, vUv * 24.0);
  vec4 nSample   = texture(uNoiseTex, vUv * 4.5);

  float crag   = clamp(detCoarse.r * 0.58 + detFine.r * 0.42, 0.0, 1.0);
  float canopy = clamp(detCoarse.g * 0.45 + detFine.g * 0.55, 0.0, 1.0);
  float grit   = clamp(detCoarse.b * 0.55 + detFine.b * 0.45, 0.0, 1.0);
  float hatch  = clamp(detCoarse.a * 0.50 + detFine.a * 0.50, 0.0, 1.0);

  float elev = tData.r;
  float moisture = tData.g;
  float temp = tData.b;
  float river = tData.a;

  float coastDist = rData.r;
  float ao = rData.g;
  float veg = rData.b;
  float cityHeat = rData.a;

  float realmBorderDist = bData.r;
  float provBorderDist = bData.g;
  float warMask = bData.b;
  float fogVis = uFogEnabled > 0.5 ? bData.a : 1.0;

  float realmId = idData.r;
  float provId = idData.g;

  vec4 uData = texture(uUrbanTex, vUv);
  float urbanCore = uData.r;

  // Sub-texel organic coastline curve strictly along the shore edge (never punching water holes into flat inland plains or coastal cities!)
  float shoreBand = exp(-pow((coastDist - 0.50) * 32.0, 2.0)) * (1.0 - smoothstep(0.08, 0.25, urbanCore));
  float shorePerturb = ((detCoarse.r - 0.5) * 0.0038 + (detFine.b - 0.5) * 0.0018) * shoreBand;
  float effElev = elev + shorePerturb;
  bool isLand = effElev > uSeaLevel;
  float alt = max(0.0, (effElev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  float hCenter = alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;

  // High-resolution 512x512 terrain normal + sharp micro-relief normal perturbation!
  float eps = uTexelSize * 1.1;
  float hL = sampleHeight(vUv - vec2(eps, 0.0));
  float hR = sampleHeight(vUv + vec2(eps, 0.0));
  float hD = sampleHeight(vUv - vec2(0.0, eps));
  float hU = sampleHeight(vUv + vec2(0.0, eps));
  float worldStep = eps * 4.0;
  vec3 N = normalize(vec3(hL - hR, worldStep, hD - hU));
  float macroSlope = clamp(1.0 - N.y, 0.0, 1.0);

  if (isLand) {
    // Reuse detFine + 2 offset taps for razor-crisp rock crag & tree canopy micro-normals!
    float dStep = 0.036;
    vec4 dRx = texture(uDetailTex, vUv * 24.0 + vec2(dStep, 0.0));
    vec4 dRy = texture(uDetailTex, vUv * 24.0 + vec2(0.0, dStep));

    float forestW = smoothstep(0.32, 0.68, veg) * (1.0 - smoothstep(0.28, 0.50, alt));
    float rockW   = clamp(smoothstep(0.20, 0.46, alt) + macroSlope * 1.4, 0.0, 1.0);

    float m0 = detFine.r * rockW * 1.35 + detFine.g * forestW * 0.95 + detFine.b * 0.45;
    float mx = dRx.r * rockW * 1.35 + dRx.g * forestW * 0.95 + dRx.b * 0.45;
    float my = dRy.r * rockW * 1.35 + dRy.g * forestW * 0.95 + dRy.b * 0.45;

    float bumpStrength = (uStyleMode == 1) ? 0.34 : (uStyleMode == 4 ? 0.42 : 0.62);
    N = normalize(N + vec3((m0 - mx) * bumpStrength, 0.0, (m0 - my) * bumpStrength));
  }

  float slope = clamp(1.0 - N.y, 0.0, 1.0);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float ndl = max(0.0, dot(N, L));
  float wrapLight = clamp((dot(N, L) + 0.30) / 1.30, 0.0, 1.0);

  // Cast terrain self-shadows + moving cloud shadows!
  float terrainShadow = isLand ? computeTerrainShadow(vUv, hCenter, L) : 1.0;
  vec2 shadowUv = vUv - L.xz * (0.045 / max(0.28, L.y));
  float cloudShadow = uCloudDensity > 0.01 ? sampleCloudShadow(shadowUv) * clamp(uCloudDensity * 1.15, 0.0, 0.92) : 0.0;
  float totalShadow = terrainShadow * mix(1.0, 0.42, cloudShadow * (1.0 - uNightFactor * 0.65));

  vec3 baseCol = vec3(0.0);

  // ======================== OCEAN / WATER SHADING ========================
  if (!isLand) {
    float shoreProx = smoothstep(0.02, 0.50, coastDist);
    vec3 waterCol = mix(uWaterTint, uShallowTint, pow(shoreProx, 1.65));

    if (uStyleMode == 1) {
      // PARCHMENT: Aged vellum + sharp copperplate coastal wave rings + compass rhumb grid
      waterCol += (nSample.b - 0.5) * 0.07 + (hatch - 0.5) * 0.03;
      float rippleBand = smoothstep(0.14, 0.50, coastDist);
      float ripples = smoothstep(0.80, 0.96, sin(coastDist * 220.0 - uTime * 0.4));
      waterCol = mix(waterCol, vec3(0.42, 0.33, 0.21), ripples * rippleBand * 0.42);
      vec2 grid = abs(fract(vUv * 10.0) - 0.5);
      float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
      waterCol = mix(waterCol, vec3(0.48, 0.38, 0.26), graticule * 0.14);
      baseCol = waterCol * mix(0.88, 1.06, wrapLight * totalShadow);
    } else if (uStyleMode == 4) {
      // CHINESE CULTIVATION SCROLL (青绿山水): Aged Imperial Silk Sea + Traditional Concentric Curling Wave Scroll (水纹)!
      float silkWeave = (hatch - 0.5) * 0.04 + (nSample.b - 0.5) * 0.06;
      waterCol += silkWeave;
      float waveBand = smoothstep(0.12, 0.50, coastDist);
      // Curling scalloped Chinese water wave scroll lines!
      float curl = sin(vUv.x * 160.0 + sin(vUv.y * 120.0) * 1.4) * 0.25;
      float waveLines = smoothstep(0.80, 0.96, sin(coastDist * 230.0 + curl - uTime * 0.45));
      float innerWash = smoothstep(0.36, 0.50, coastDist);
      waterCol = mix(waterCol, vec3(0.60, 0.72, 0.68), innerWash * 0.45);
      waterCol = mix(waterCol, vec3(0.22, 0.42, 0.44), waveLines * waveBand * 0.38);
      baseCol = waterCol * mix(0.90, 1.05, wrapLight * totalShadow);
    } else if (uStyleMode == 3) {
      // WAR ROOM: Crisp bathymetric contour rings + dark obsidian grid
      float bathy = 1.0 - smoothstep(0.0, 0.055, abs(fract(coastDist * 20.0) - 0.5));
      waterCol += vec3(0.08, 0.16, 0.26) * bathy * shoreProx * 0.90;
      vec2 grid = abs(fract(vUv * 12.0) - 0.5);
      float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
      waterCol += vec3(0.18, 0.26, 0.36) * graticule * 0.18;
      baseCol = waterCol * mix(0.78, 1.12, totalShadow);
    } else {
      // SKYRIM / POLITICAL / ORBITAL: Crisp animated ocean waves, shoal bathymetry & whitewater coastal surf!
      vec2 w1 = texture(uNoiseTex, vUv * 7.5 + vec2(uTime * 0.022, -uTime * 0.016)).ba - 0.5;
      vec2 w2 = texture(uNoiseTex, vUv * 13.0 + vec2(-uTime * 0.018, uTime * 0.024)).ba - 0.5;
      vec3 wN = normalize(vec3((w1.x + w2.x) * 0.20, 1.0, (w1.y - w2.y) * 0.20));
      vec3 H = normalize(L + V);
      float spec = pow(max(0.0, dot(wN, H)), 56.0) * (1.0 - cloudShadow * 0.8);
      float fresnel = pow(1.0 - max(0.0, dot(wN, V)), 3.2);

      // Subtle underwater rocky shelf detail near shores
      waterCol = mix(waterCol, waterCol * 1.25, smoothstep(0.34, 0.50, coastDist) * grit * 0.4);

      float polarIce = (1.0 - smoothstep(0.06, 0.17, temp)) * smoothstep(0.36, 0.49, coastDist) * smoothstep(0.35, 0.68, crag);
      waterCol = mix(waterCol, vec3(0.80, 0.90, 0.96), polarIce * 0.72);

      float surfWave = 0.5 + 0.5 * sin(coastDist * 190.0 - uTime * 2.4 + grit * 5.0);
      float foam = smoothstep(0.455, 0.50, coastDist) * (0.45 + 0.55 * surfWave);
      waterCol = mix(waterCol, vec3(0.90, 0.96, 1.00), foam * 0.55);

      if (uStyleMode == 2 || uStyleMode == 5) {
        vec2 grid = abs(fract(vUv * 12.0) - 0.5);
        float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
        waterCol += (uStyleMode == 5 ? vec3(0.10, 0.34, 0.42) : vec3(0.24, 0.35, 0.48)) * graticule * 0.20;
      }

      vec3 lit = waterCol * (uAmbientColor + uSunColor * (0.45 + 0.55 * max(0.0, dot(wN, L))) * totalShadow);
      lit += uSunColor * spec * 0.62;
      lit = mix(lit, uFogColor * 1.12, fresnel * 0.20);
      baseCol = lit;
    }
  }
  // ======================== LAND / HIGH-DETAIL RELIEF SHADING ========================
  else {
    vec3 surf = naturalBiomeColor(alt, moisture, temp, veg, slope, crag, canopy, grit);
    float riverMask = smoothstep(0.06, 0.38, river);
    vec3 riverCol = uStyleMode == 1 ? vec3(0.34, 0.46, 0.46)
      : uStyleMode == 4 ? vec3(0.18, 0.54, 0.58)
      : uStyleMode == 3 ? vec3(0.16, 0.42, 0.64)
      : mix(uShallowTint * 1.25, vec3(0.34, 0.68, 0.86), 0.62);

    if (uStyleMode == 1) {
      // PARCHMENT: Aged vellum + crisp watercolor biomes + engraved copperplate mountain hatching + stippled trees!
      vec3 vellum = vec3(0.88, 0.81, 0.66) + (nSample.b - 0.5) * 0.08 + (grit - 0.5) * 0.04;
      vec3 wash = mix(vellum, surf * vec3(1.06, 1.00, 0.86), 0.44);
      // Hand-drawn stippled woodland ink dots
      float treeStipple = smoothstep(0.35, 0.72, veg) * smoothstep(0.45, 0.85, canopy) * (1.0 - smoothstep(0.28, 0.50, alt));
      wash = mix(wash, vec3(0.24, 0.30, 0.18), treeStipple * 0.45);
      // Crisp engraved copperplate cross-hatching on shadowed mountain ridges!
      float shadowSide = clamp(1.0 - ndl * 1.15, 0.0, 1.0);
      float ridgeHatch = smoothstep(0.16, 0.48, slope) * smoothstep(0.25, 0.80, shadowSide) * smoothstep(0.30, 0.72, hatch);
      float ridgeLine  = smoothstep(0.34, 0.65, slope) * smoothstep(0.45, 0.85, crag);
      wash = mix(wash, vec3(0.20, 0.13, 0.07), clamp(ridgeHatch * 0.68 + ridgeLine * 0.38, 0.0, 0.85));
      float shoreInk = 1.0 - smoothstep(0.50, 0.525, coastDist);
      wash = mix(wash, vec3(0.18, 0.12, 0.07), shoreInk * 0.85);
      wash = mix(wash, riverCol, riverMask * 0.86);
      baseCol = wash * mix(0.72, 1.08, wrapLight * ao * totalShadow);
    } else if (uStyleMode == 4) {
      // CHINESE CULTIVATION SCROLL (青绿山水 — Qinglü Shanshui Mineral Landscape!)
      // Authentic Wang Ximeng "A Thousand Li of Rivers and Mountains" pigment layering:
      // Warm golden silk -> Ochre foothills (赭石) -> Malachite Jade (石绿) -> Mineral Azurite Peaks (石青) -> Sumi-e Cunfa Ink (皴法)!
      vec3 silk     = vec3(0.90, 0.85, 0.73) + (hatch - 0.5) * 0.03;
      vec3 ochre    = mix(vec3(0.76, 0.60, 0.36), vec3(0.84, 0.71, 0.46), grit);
      vec3 malachite = mix(vec3(0.14, 0.46, 0.38), vec3(0.28, 0.62, 0.49), crag * 0.6 + canopy * 0.4);
      vec3 azurite   = mix(vec3(0.10, 0.28, 0.42), vec3(0.18, 0.44, 0.58), crag);
      vec3 goldCrest = vec3(0.88, 0.74, 0.42);

      // Layer mineral pigments cleanly by elevation & aspect
      vec3 pigment = mix(silk, ochre, smoothstep(0.0, 0.14, alt + (grit - 0.5) * 0.05));
      pigment = mix(pigment, malachite, smoothstep(0.08, 0.34, alt + veg * 0.14));
      pigment = mix(pigment, azurite, smoothstep(0.36, 0.68, alt + (crag - 0.4) * 0.12));
      // Subtle sunlit gold leaf highlight on immortal summit crests!
      pigment = mix(pigment, goldCrest, smoothstep(0.72, 0.94, alt) * ndl * 0.42);

      // Classic Taidian (苔点) ink-brush pine & bamboo canopy dots across foothills and ridges!
      float taidian = smoothstep(0.32, 0.68, veg) * smoothstep(0.54, 0.90, canopy) * (1.0 - smoothstep(0.42, 0.68, alt));
      pigment = mix(pigment, vec3(0.07, 0.17, 0.14), taidian * 0.62);

      // Authentic Sumi-e Cunfa (皴法) axe-cut cliff brushstrokes & calligraphic ridge contours!
      float cunfa = smoothstep(0.20, 0.52, slope) * smoothstep(0.32, 0.78, crag) * smoothstep(0.15, 0.85, 1.0 - ndl + hatch * 0.38);
      float shoreInk = 1.0 - smoothstep(0.50, 0.524, coastDist);
      pigment = mix(pigment, vec3(0.08, 0.10, 0.11), clamp(cunfa * 0.82 + shoreInk * 0.78, 0.0, 0.92));

      // Swirling Auspicious Sea-of-Clouds (云海) nestled ONLY in low gorges & valleys — summits pierce razor-sharp above!
      float mistN = texture(uNoiseTex, vUv * 2.2 + uWindOffset * 0.55).r;
      float valleyCloud = (1.0 - smoothstep(0.04, 0.34, alt)) * smoothstep(0.46, 0.80, mistN) * clamp(uCloudDensity * 1.15, 0.0, 1.0);
      pigment = mix(pigment, vec3(0.97, 0.95, 0.89), valleyCloud * 0.58);

      // Jade-turquoise spiritual rivers outlined faintly in ink
      pigment = mix(pigment, riverCol, riverMask * 0.90);
      baseCol = pigment * mix(0.78, 1.08, wrapLight * ao * mix(0.58, 1.0, totalShadow));
    } else if (uStyleMode == 3) {
      // WAR ROOM: Dark carved slate crags + razor-sharp etched brass topographic contour lines!
      vec3 slate = mix(vec3(0.08, 0.13, 0.19), vec3(0.24, 0.32, 0.42), alt * 0.75 + crag * 0.25);
      slate = mix(slate, vec3(0.36, 0.43, 0.52), smoothstep(0.55, 0.86, alt));
      float forestTint = smoothstep(0.35, 0.72, veg) * canopy;
      slate = mix(slate, vec3(0.09, 0.19, 0.18), forestTint * 0.35);
      float contourFreq = 26.0;
      float cLine = 1.0 - smoothstep(0.0, 0.06, abs(fract(alt * contourFreq) - 0.5));
      float majorContour = 1.0 - smoothstep(0.0, 0.05, abs(fract(alt * contourFreq * 0.25) - 0.5));
      slate += vec3(0.86, 0.67, 0.30) * (cLine * 0.13 + majorContour * 0.28) * uContourStrength;
      float coastGlow = 1.0 - smoothstep(0.50, 0.53, coastDist);
      slate += vec3(0.35, 0.62, 0.84) * coastGlow * 0.42;
      slate = mix(slate, riverCol, riverMask * 0.90);
      baseCol = slate * (0.50 + 0.72 * wrapLight * ao * totalShadow);
    } else {
      // SKYRIM (0) / POLITICAL (2) / ORBITAL (5): Ultra-crisp sculpted 3D terrain with cast shadows & canopy detail!
      if (uStyleMode == 5) {
        surf = mix(surf, surf * vec3(0.84, 0.97, 1.05), 0.42);
        float cLine = 1.0 - smoothstep(0.0, 0.045, abs(fract(alt * 20.0) - 0.5));
        surf += vec3(0.18, 0.56, 0.68) * cLine * 0.14 * uContourStrength;
      }
      // Subtle sharp rock shoreline edge
      float rockyShore = 1.0 - smoothstep(0.50, 0.522, coastDist);
      surf = mix(surf, surf * 0.72, rockyShore * 0.45);
      surf = mix(surf, riverCol, riverMask * 0.92);

      // Dramatic Skyrim sunlit peaks + deep valley shadows + crevice AO!
      vec3 diffuse = uSunColor * ndl * totalShadow * 1.15;
      vec3 skyFill = uAmbientColor * mix(0.52, 1.05, ao) * mix(0.82, 1.0, crag);
      vec3 H = normalize(L + V);
      float riverSpec = pow(max(0.0, dot(N, H)), 40.0) * riverMask * 0.55 * totalShadow;
      float snowSpec  = pow(max(0.0, dot(N, H)), 24.0) * smoothstep(0.55, 0.85, alt) * 0.16 * totalShadow;
      baseCol = surf * (skyFill + diffuse) + uSunColor * (riverSpec + snowSpec);
    }

    // ======================== CULTIVATED FARMLANDS, IMPERIAL ROADS & ARCHITECTURAL CITY GRIDS ========================
    // Progressive Zoom LOD: subtle warm cultivated basins & towns from orbit,
    // resolving into crisp pastoral strip fields, hedgerows, stone boulevards, curtain walls & tiny pitched rooftops up close!
    float farmMask  = uData.g * (1.0 - riverMask * 0.85);
    float roadSurf  = uData.b * (1.0 - riverMask * 0.75);
    float zoomMid   = smoothstep(0.18, 0.56, uZoom);
    float zoomClose = smoothstep(0.36, 0.80, uZoom);

    // 1. Cultivated Agricultural Patchwork Fields (or contour-hugging emerald terraced paddies in Chinese Scroll!)
    if (farmMask > 0.08 && uStyleMode != 3 && uStyleMode != 5) {
      float fm = smoothstep(0.08, 0.52, farmMask);
      if (uStyleMode == 4) {
        // Traditional Chinese terraced hillside rice paddies (梯田)
        float terrace = abs(fract(alt * 64.0 + grit * 0.35) - 0.5);
        float ridgeLine = 1.0 - smoothstep(0.0, 0.10, terrace);
        vec3 paddyCol = mix(vec3(0.46, 0.58, 0.34), vec3(0.70, 0.68, 0.38), smoothstep(0.3, 0.8, grit));
        paddyCol = mix(paddyCol, vec3(0.22, 0.34, 0.22), ridgeLine * (0.30 + 0.42 * zoomClose));
        baseCol = mix(baseCol, paddyCol * mix(0.84, 1.06, wrapLight * totalShadow), fm * (0.24 + 0.26 * zoomMid));
      } else {
        // Rotated pastoral strip-field patchwork (golden wheat, emerald pasture, tilled loam & dark tree hedgerows!)
        vec2 fUv = (mat2(0.84, -0.54, 0.54, 0.84) * vUv) * vec2(56.0, 88.0);
        vec2 cell = floor(fUv);
        vec2 cf = fract(fUv);
        float h = hash21(cell);
        vec3 cropCol = h < 0.34 ? vec3(0.56, 0.50, 0.24) // Sunlit golden wheat
          : h < 0.70 ? vec3(0.28, 0.44, 0.19)            // Lush grazing pasture
          : vec3(0.42, 0.36, 0.23);                      // Plowed fertile loam
        float hedge = 1.0 - smoothstep(0.025, 0.085, min(min(cf.x, 1.0 - cf.x), min(cf.y, 1.0 - cf.y)));
        float furrow = sin((h > 0.5 ? cf.x : cf.y) * 44.0) * 0.035 * zoomClose;
        cropCol = mix(cropCol + furrow, vec3(0.11, 0.21, 0.09), hedge * (0.28 + 0.52 * zoomMid));
        vec3 litCrop = uStyleMode == 1
          ? mix(vec3(0.84, 0.77, 0.58), cropCol * 1.15, 0.45)
          : cropCol * (uAmbientColor * ao + uSunColor * ndl * totalShadow * 1.08);
        baseCol = mix(baseCol, litCrop, fm * (0.28 + 0.34 * zoomMid));
      }
    }

    // 2. Ground-Carved Packed-Earth / Cobble Highway Ribbons (sharpen as you descend!)
    if (roadSurf > 0.14) {
      float rm = smoothstep(0.14, 0.58, roadSurf) * (0.24 + 0.56 * zoomMid);
      vec3 roadCol = uStyleMode == 4 ? vec3(0.68, 0.55, 0.38)
        : uStyleMode == 1 ? vec3(0.56, 0.44, 0.30)
        : uStyleMode == 3 ? vec3(0.42, 0.36, 0.22)
        : vec3(0.54, 0.47, 0.36) * (uAmbientColor + uSunColor * ndl * totalShadow);
      baseCol = mix(baseCol, roadCol, rm * 0.65);
    }

    // 3. Ultra-Fine Organic Architectural Walled Cities (tiny pitched rooftops, boulevards, plazas & stone walls!)
    if (urbanCore > 0.14) {
      float uMask = smoothstep(0.14, 0.46, urbanCore);
      // Organic angled street coordinate warp so medieval quarters feel curved and lived-in, NOT a rigid chessboard!
      vec2 warpOff = (nSample.rg - 0.5) * 0.0024;
      vec2 rotUv = mat2(0.92, -0.39, 0.39, 0.92) * (vUv + warpOff);

      // Major stone avenues (coarse) vs dense individual pitched houses (fine 680x)
      vec2 avUv = fract(rotUv * 220.0);
      float mainAvenue = 1.0 - smoothstep(0.035, 0.085, min(min(avUv.x, 1.0 - avUv.x), min(avUv.y, 1.0 - avUv.y)));

      vec2 hUv = rotUv * vec2(660.0, 560.0);
      vec2 bCell = floor(hUv);
      vec2 bf = fract(hUv);
      float bh = hash21(bCell);
      float bh2 = hash21(bCell + vec2(37.2, 91.7));

      // Narrow cobblestone alleys + tiny sunlit courtyard gardens between pitched houses
      float alley = 1.0 - smoothstep(0.08, 0.17, min(min(bf.x, 1.0 - bf.x), min(bf.y, 1.0 - bf.y)));
      float isPlaza = smoothstep(0.76, 0.90, urbanCore) * (1.0 - smoothstep(0.18, 0.42, length(avUv - 0.5)));
      float street = clamp(mainAvenue * 0.95 + alley * 0.72 + isPlaza * 0.85, 0.0, 1.0);

      // Crisp 3D pitched roof shading (sunlit roof slope vs shaded roof slope!)
      float pitchCoord = bh2 > 0.5 ? bf.x : bf.y;
      float roofShade = mix(0.76, 1.18, smoothstep(0.42, 0.58, pitchCoord));
      float wallRing = smoothstep(0.16, 0.25, urbanCore) * (1.0 - smoothstep(0.28, 0.39, urbanCore));

      vec3 roofCol;
      vec3 streetCol;
      vec3 wallCol;
      if (uStyleMode == 4) {
        // Chinese Imperial Courtyard Cities: slate-grey curved tile roofs, vermilion central palace halls & grey brick walls!
        roofCol = (bh > 0.78 && urbanCore > 0.52) ? vec3(0.74, 0.24, 0.18) : mix(vec3(0.24, 0.28, 0.30), vec3(0.40, 0.43, 0.41), bh);
        streetCol = vec3(0.76, 0.70, 0.56);
        wallCol = vec3(0.28, 0.24, 0.20);
      } else if (uStyleMode == 1) {
        roofCol = mix(vec3(0.60, 0.34, 0.22), vec3(0.46, 0.33, 0.24), bh);
        streetCol = vec3(0.84, 0.76, 0.60);
        wallCol = vec3(0.30, 0.22, 0.14);
      } else if (uStyleMode == 3 || uStyleMode == 5) {
        roofCol = mix(vec3(0.24, 0.32, 0.42), vec3(0.56, 0.48, 0.30), bh);
        streetCol = vec3(0.10, 0.14, 0.20);
        wallCol = vec3(0.76, 0.62, 0.34);
      } else {
        // Skyrim / Political: warm terracotta tiles, weathered cedar shingle, limestone & slate roofs!
        roofCol = bh < 0.48 ? vec3(0.60, 0.33, 0.22)
          : bh < 0.78 ? vec3(0.50, 0.44, 0.35)
          : vec3(0.34, 0.38, 0.43);
        streetCol = vec3(0.66, 0.60, 0.49);
        wallCol = vec3(0.76, 0.72, 0.63);
      }
      roofCol *= mix(1.0, roofShade, zoomClose);

      // Hide tiny village blobs at orbital distance; unveil rich dense city roofs & stone streets smoothly on zoom!
      float tierVis = urbanCore > 0.45 ? mix(0.42, 0.96, zoomMid) : mix(0.0, 0.88, smoothstep(0.26, 0.62, uZoom));
      vec3 cityFar = mix(roofCol, streetCol, 0.36);
      vec3 cityNear = mix(roofCol, streetCol, street * 0.86);
      vec3 cityCol = mix(cityFar, cityNear, smoothstep(0.16, 0.56, uZoom));
      cityCol = mix(cityCol, wallCol, wallRing * (0.42 + 0.50 * zoomClose));

      vec3 litCity = (uStyleMode == 1 || uStyleMode == 4)
        ? cityCol * mix(0.82, 1.08, wrapLight * totalShadow)
        : cityCol * (uAmbientColor * 1.12 + uSunColor * ndl * totalShadow * 1.15);
      baseCol = mix(baseCol, litCity, uMask * tierVis);
    }

    // 4. Zoom-Revealed Fine Topographic Elevation Contours (invisible from orbit, crisp relief reading up close!)
    if (uZoom > 0.46 && uStyleMode != 3) {
      float cVis = smoothstep(0.46, 0.86, uZoom) * smoothstep(0.08, 0.45, slope);
      float fineC = 1.0 - smoothstep(0.0, 0.06, abs(fract(alt * 34.0) - 0.5));
      vec3 cTint = (uStyleMode == 1 || uStyleMode == 4) ? vec3(0.24, 0.18, 0.12) : vec3(0.06, 0.08, 0.10);
      baseCol = mix(baseCol, cTint, fineC * cVis * 0.22);
    }

    // ======================== RAZOR-SHARP SCREEN-SPACE DERIVATIVE BORDERS ========================
    if (uShowBorders > 0.5 && uMapMode != 1) {
      float lutRow = uMapMode == 3 ? 0.75 : 0.25;
      vec2 tc = vUv / uTexelSize - 0.5;
      vec2 tf = fract(tc);
      vec2 bUv = (floor(tc) + 0.5) * uTexelSize;
      float r00 = texture(uIdTex, bUv).r;
      float r10 = texture(uIdTex, bUv + vec2(uTexelSize, 0.0)).r;
      float r01 = texture(uIdTex, bUv + vec2(0.0, uTexelSize)).r;
      float r11 = texture(uIdTex, bUv + vec2(uTexelSize, uTexelSize)).r;

      float w00 = step(0.001, r00) * (1.0 - tf.x) * (1.0 - tf.y);
      float w10 = step(0.001, r10) * tf.x * (1.0 - tf.y);
      float w01 = step(0.001, r01) * (1.0 - tf.x) * tf.y;
      float w11 = step(0.001, r11) * tf.x * tf.y;
      float wSum = w00 + w10 + w01 + w11;

      if (wSum > 0.001) {
        vec4 l00 = w00 > 0.0 ? texture(uRealmLutTex, vec2((r00 * 255.0 + 0.5) / 256.0, lutRow)) : vec4(0.0);
        vec4 l10 = w10 > 0.0 ? texture(uRealmLutTex, vec2((r10 * 255.0 + 0.5) / 256.0, lutRow)) : vec4(0.0);
        vec4 l01 = w01 > 0.0 ? texture(uRealmLutTex, vec2((r01 * 255.0 + 0.5) / 256.0, lutRow)) : vec4(0.0);
        vec4 l11 = w11 > 0.0 ? texture(uRealmLutTex, vec2((r11 * 255.0 + 0.5) / 256.0, lutRow)) : vec4(0.0);
        vec4 smoothLut = (l00 * w00 + l10 * w10 + l01 * w01 + l11 * w11) / wSum;

        vec3 fillCol = smoothLut.rgb;
        float fillAlpha = uFillOpacityHybrid;
        if (uMapMode == 2) fillAlpha = uFillOpacityPolitical;
        else if (uMapMode == 3) fillAlpha = smoothLut.a * 0.62;

        // Smooth Euclidean SDF with subtle organic micro-contour warp (silky spline curves even at 4x close-up!)
        float rDist = max(0.0, realmBorderDist + (detFine.b - 0.5) * 0.016);
        float pDist = max(0.0, provBorderDist + (detFine.b - 0.5) * 0.014);
        float fwR = max(fwidth(rDist), 0.007);
        float fwP = max(fwidth(pDist), 0.010);

        // Tight refined inner border ribbon (keeps craggy terrain, farmlands & cities 100% crisp underneath!)
        float innerBevel = (1.0 - smoothstep(0.03, 0.30, rDist));
        float interiorFill = fillAlpha * (uMapMode == 0 ? 0.30 : 0.74);
        float bevelBoost = uMapMode == 0 ? 0.40 : 0.22;
        float combinedFill = clamp(interiorFill + innerBevel * bevelBoost, 0.0, 0.78);
        // Slightly attenuate interior political tint over dense cities/farms when zoomed in close so architecture shines!
        combinedFill *= mix(1.0, 0.45, smoothstep(0.18, 0.55, urbanCore) * zoomMid);

        vec3 shadedFill = fillCol * mix(0.48, 1.24, clamp(wrapLight * ao * totalShadow, 0.0, 1.0));
        baseCol = mix(baseCol, shadedFill, combinedFill * uBorderOpacity);

        // Subtle crisp dashed subdivision lines
        float provLine = 1.0 - smoothstep(0.02, 0.02 + fwP * 1.4, pDist);
        float provDash = smoothstep(0.32, 0.55, fract((vUv.x - vUv.y) * 140.0));
        vec3 provCol = (uStyleMode == 1 || uStyleMode == 4) ? vec3(0.24, 0.18, 0.12) : vec3(0.05, 0.08, 0.12);
        baseCol = mix(baseCol, provCol, provLine * (0.14 + 0.16 * provDash) * uBorderOpacity);

        // Razor-sharp outer territorial border stroke!
        float outerLine = 1.0 - smoothstep(0.025, 0.025 + fwR * 2.1, rDist);
        vec3 borderInk = uStyleMode == 3 ? mix(fillCol * 1.4, vec3(0.94, 0.78, 0.42), 0.48)
          : uStyleMode == 4 ? vec3(0.73, 0.19, 0.14) // Traditional Vermilion Cinnabar (朱砂) Scroll Border!
          : uStyleMode == 5 ? mix(fillCol * 1.4, vec3(0.38, 0.90, 1.00), 0.38)
          : mix(fillCol * 0.28, vec3(0.06, 0.05, 0.04), 0.66);
        baseCol = mix(baseCol, borderInk, outerLine * 0.94 * uBorderOpacity);

        // Explicit war frontline highlight ONLY where two realms were explicitly declared at war
        if (warMask > 0.12) {
          float pulse = 0.68 + 0.32 * sin(uTime * 3.4 + (vUv.x + vUv.y) * 32.0);
          baseCol = mix(baseCol, vec3(0.90, 0.20, 0.16), warMask * outerLine * 0.88 * pulse);
        }

        if (uSelectedRealm > 0.001 && abs(realmId - uSelectedRealm) < 0.002) {
          baseCol += fillCol * innerBevel * 0.18 + vec3(0.22, 0.18, 0.09) * outerLine * 0.5;
        }
        if (uSelectedProv > 0.001 && abs(provId - uSelectedProv) < 0.002) {
          baseCol = mix(baseCol, vec3(1.0, 0.93, 0.72), 0.16 + provLine * 0.45);
        }
        if (uHoveredProv > 0.001 && abs(provId - uHoveredProv) < 0.002) {
          baseCol = mix(baseCol, vec3(1.0, 0.96, 0.84), 0.11 + provLine * 0.28);
        }
      }
    }

    // ======================== LANTERN-LIT NIGHT CITY CONSTELLATIONS ========================
    if (cityHeat > 0.05 && uCityLightBoost > 0.04) {
      float nightGlow = mix(0.14, 1.45, uNightFactor);
      float urbanGrid = smoothstep(0.36, 0.84, detFine.g) * 0.65 + 0.35;
      baseCol += vec3(1.0, 0.74, 0.32) * pow(cityHeat, 1.35) * urbanGrid * nightGlow * uCityLightBoost * 0.78;
    }
  }

  // ======================== FOG OF WAR (ALLSIM DISCOVERY SHROUD) ========================
  if (uFogEnabled > 0.5) {
    float shroud = 1.0 - smoothstep(0.12, 0.72, fogVis);
    float rumored = smoothstep(0.12, 0.55, fogVis) * (1.0 - smoothstep(0.55, 0.88, fogVis));
    float luma = dot(baseCol, vec3(0.299, 0.587, 0.114));
    vec3 sepiaMuted = vec3(luma) * (uStyleMode == 1 || uStyleMode == 4 ? vec3(0.95, 0.88, 0.74) : vec3(0.55, 0.62, 0.72));
    baseCol = mix(baseCol, sepiaMuted, rumored * 0.58);
    vec3 terraIncognita = uStyleMode == 1 ? vec3(0.76, 0.69, 0.55)
      : uStyleMode == 4 ? vec3(0.86, 0.82, 0.72)
      : vec3(0.04, 0.07, 0.11);
    float fogNoise = texture(uNoiseTex, vUv * 2.5 + uWindOffset * 0.45).r;
    baseCol = mix(baseCol, terraIncognita + (fogNoise - 0.5) * 0.08, shroud * 0.92);
  }

  float camDist = length(uCameraPos - vWorldPos);
  float haze = smoothstep(1.85, 4.2, camDist) * 0.38;
  baseCol = mix(baseCol, uFogColor, haze);

  float edgeFade = smoothstep(0.78, 0.99, max(abs(vWorldPos.x), abs(vWorldPos.z)));
  baseCol = mix(baseCol, uFogColor, edgeFade);

  fragColor = vec4(baseCol, 1.0);
}
`;

// ======================== SCULPTED, CRISP VOLUMETRIC MOVING CLOUD DECK ========================
export const CLOUD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aUv;

uniform mat4 uViewProj;
uniform float uCloudAltitude;
uniform float uTime;

out vec2 vUv;
out vec3 vWorldPos;

void main() {
  vUv = aUv;
  float swell = sin(aUv.x * 9.0 + uTime * 0.25) * cos(aUv.y * 8.0 - uTime * 0.2) * 0.014;
  vec3 wp = vec3(aUv.x * 2.0 - 1.0, uCloudAltitude + swell, aUv.y * 2.0 - 1.0);
  vWorldPos = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

export const CLOUD_FS = `#version 300 es
precision highp float;

in vec2 vUv;
in vec3 vWorldPos;

uniform sampler2D uTerrainTex;
uniform sampler2D uBorderTex;
uniform sampler2D uNoiseTex;

uniform vec3 uSunDir;
uniform vec3 uCloudColor;
uniform vec3 uCloudShadowColor;
uniform vec2 uCameraTargetXZ;
uniform float uZoomParting;
uniform float uCloudDensity;
uniform float uCloudOpacity;
uniform float uLayerScale;
uniform vec2 uWindOffset;
uniform float uFogEnabled;
uniform float uSeaLevel;
uniform float uReliefScale;
uniform float uCloudAltitude;
uniform int uStyleMode;

out vec4 fragColor;

float cloudDensityAt(vec2 uv) {
  vec2 p = uv * (1.25 * uLayerScale) + uWindOffset;
  vec2 warp = texture(uNoiseTex, p * 0.55 + vec2(0.17, 0.31)).rg - 0.5;
  float c1 = texture(uNoiseTex, p + warp * 0.16).r;
  float c2 = texture(uNoiseTex, p * 1.95 - uWindOffset * 0.35 + warp * 0.10).g;
  return c1 * 0.66 + c2 * 0.34;
}

void main() {
  float baseN = cloudDensityAt(vUv);
  vec2 sunStep = normalize(uSunDir.xz + vec2(0.0001)) * 0.022;
  float sunN = cloudDensityAt(vUv + sunStep);

  float fogVis = uFogEnabled > 0.5 ? texture(uBorderTex, vUv).a : 1.0;
  float fogBoost = uFogEnabled > 0.5 ? (1.0 - smoothstep(0.10, 0.68, fogVis)) * 0.36 : 0.0;

  float effectiveDensity = clamp(uCloudDensity + fogBoost, 0.0, 1.0);
  // Crisp sculpted cloud banks with clear air between them (never milky blur over the whole terrain!)
  float thresh = mix(0.76, 0.42, effectiveDensity);
  float alpha = smoothstep(thresh, thresh + 0.18, baseN);

  float elev = texture(uTerrainTex, vUv).r;
  float alt = max(0.0, (elev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  float peakH = alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;

  // In Chinese Cultivation Scroll (uStyleMode == 4), cloud-sea gracefully parts around mountain summits so peaks pierce clear!
  float peakClear = uStyleMode == 4
    ? smoothstep(uCloudAltitude + 0.01, uCloudAltitude - 0.06, peakH)
    : smoothstep(uCloudAltitude + 0.05, uCloudAltitude - 0.03, peakH);
  alpha *= mix(uStyleMode == 4 ? 0.06 : 0.25, 1.0, peakClear);

  // Skyrim Dive-Through Parting around camera focal point when zooming down into valleys
  float distToFocus = length(vWorldPos.xz - uCameraTargetXZ);
  float partAperture = mix(1.0, smoothstep(0.14, 0.56, distToFocus), uZoomParting * 0.90 * (1.0 - fogBoost * 2.0));
  alpha *= partAperture;

  float edge = 1.0 - smoothstep(0.80, 0.99, max(abs(vWorldPos.x), abs(vWorldPos.z)));
  alpha *= edge * uCloudOpacity;

  if (alpha < 0.012) discard;

  float lightTerm = clamp((baseN - sunN) * 4.8 + 0.58, 0.0, 1.0);
  vec3 col = mix(uCloudShadowColor, uCloudColor, lightTerm);
  float silver = (1.0 - smoothstep(0.1, 0.65, alpha)) * lightTerm * 0.28;
  col += uCloudColor * silver;

  fragColor = vec4(col, alpha);
}
`;

// ======================== 3D ATMOSPHERIC WEATHER PARTICLES ========================
export const PARTICLE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aSeed;

uniform mat4 uViewProj;
uniform float uTime;
uniform vec2 uWindDir;
uniform float uParticleType;
uniform float uPointScale;

out float vAlpha;

void main() {
  float t = uTime * (0.12 + aSeed.w * 0.25);
  vec3 p;
  if (uParticleType > 1.5 && uParticleType < 2.5) {
    p.x = fract(aSeed.x + uWindDir.x * t * 0.35 + sin(t * 2.5 + aSeed.z * 9.0) * 0.03) * 2.0 - 1.0;
    p.z = fract(aSeed.y + uWindDir.y * t * 0.35) * 2.0 - 1.0;
    p.y = fract(aSeed.z + t * 0.22) * 0.38;
  } else {
    p.x = fract(aSeed.x + uWindDir.x * t * 0.65) * 2.0 - 1.0;
    p.z = fract(aSeed.y + uWindDir.y * t * 0.65) * 2.0 - 1.0;
    p.y = fract(aSeed.z - t * (uParticleType > 4.5 ? 0.55 : 0.14)) * 0.44 + 0.04;
  }
  float edge = 1.0 - smoothstep(0.75, 0.98, max(abs(p.x), abs(p.z)));
  vAlpha = edge * smoothstep(0.02, 0.10, p.y) * smoothstep(0.46, 0.30, p.y);
  gl_Position = uViewProj * vec4(p, 1.0);
  gl_PointSize = clamp((uPointScale * (0.7 + aSeed.w * 0.9)) / max(0.35, gl_Position.w), 1.5, 9.0);
}
`;

export const PARTICLE_FS = `#version 300 es
precision highp float;
in float vAlpha;
uniform vec3 uParticleColor;
uniform float uParticleOpacity;
out vec4 fragColor;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float soft = 1.0 - smoothstep(0.12, 0.50, d);
  float a = soft * vAlpha * uParticleOpacity;
  if (a < 0.01) discard;
  fragColor = vec4(uParticleColor, a);
}
`;
