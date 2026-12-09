// Bespoke GLSL ES 3.00 Shader Suite for ATLAS (High-Performance GPU-Texture-Accelerated!):
// 1. Atmospheric Sky & Starfield Backdrop
// 2. 3D Displaced Relief Terrain with 6 Artistic Styles, Real-Time Cloud Shadows,
//    Animated Water/Foam, Age-of-Civilizations Borders, War Frontlines & Fog of War
// 3. Real-Time Volumetric Moving Multi-Layer Cloud Deck (Skyrim Dive-Through Parting!)
// 4. 3D Atmospheric Weather Particles (Snow, Mist, Embers, Desert Dust, Rain)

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
  col += (1.0 - smoothstep(0.0, 0.55, vUv.y)) * (1.0 - uPaperGrain) * vec3(0.05, 0.04, 0.03) * (1.0 - uNightFactor * 0.7);

  if (uNightFactor > 0.2 && uPaperGrain < 0.3) {
    vec2 gUv = vUv * vec2(220.0, 130.0);
    vec2 cell = floor(gUv);
    vec2 f = fract(gUv) - 0.5;
    float h = hash21(cell);
    if (h > 0.992) {
      float dotStar = smoothstep(0.32, 0.04, length(f));
      float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + h * 90.0);
      col += vec3(0.78, 0.88, 1.0) * dotStar * twinkle * smoothstep(0.2, 0.85, uNightFactor) * smoothstep(0.30, 0.85, vUv.y);
    }
  }

  if (uPaperGrain > 0.3) {
    float g = (hash21(floor(vUv * 420.0)) - 0.5) * 0.032 * uPaperGrain;
    float vig = 1.0 - dot(vUv - 0.5, vUv - 0.5) * 0.38;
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
  float wy = alt > 0.0 ? pow(alt, 1.25) * uReliefScale : 0.0;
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
uniform sampler2D uNoiseTex; // Tileable seamless RGBA8 procedural cloud/detail/grain atlas!

uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform float uNightFactor;

uniform float uTime;
uniform float uSeaLevel;
uniform float uReliefScale;
uniform float uTexelSize;

// Style parameters
uniform int uStyleMode;       // 0=skyrim, 1=parchment, 2=political, 3=warroom, 4=celestial, 5=orbital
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

// Clouds & interaction
uniform float uCloudDensity;
uniform vec2 uWindOffset;
uniform float uFogEnabled;
uniform float uShowBorders;
uniform float uHoveredProv;
uniform float uSelectedProv;
uniform float uSelectedRealm;

out vec4 fragColor;

// Fast GPU-texture-backed cloud field (matches CLOUD_FS exactly for crisp projected ground shadows!)
float sampleCloudShadow(vec2 uv) {
  vec2 p = uv * 1.15 + uWindOffset;
  vec2 warp = texture(uNoiseTex, p * 0.55 + vec2(0.17, 0.31)).rg - 0.5;
  float c1 = texture(uNoiseTex, p + warp * 0.16).r;
  float c2 = texture(uNoiseTex, p * 1.85 - uWindOffset * 0.32 + warp * 0.10).g;
  float n = c1 * 0.68 + c2 * 0.32;
  float thresh = mix(0.70, 0.34, clamp(uCloudDensity, 0.0, 1.0));
  return smoothstep(thresh, thresh + 0.22, n);
}

float sampleHeight(vec2 uv) {
  float e = texture(uTerrainTex, clamp(uv, 0.002, 0.998)).r;
  float alt = max(0.0, (e - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  return alt > 0.0 ? pow(alt, 1.25) * uReliefScale : 0.0;
}

// 100% smooth LINEAR-filtered biome coloration (zero NEAREST pixel staircase artifacts!)
vec3 naturalBiomeColor(float alt, float moisture, float temp, float veg, float slope, float micro) {
  vec3 beach = vec3(0.74, 0.68, 0.54);
  vec3 grass = mix(vec3(0.42, 0.50, 0.29), vec3(0.24, 0.40, 0.23), moisture);
  vec3 forest = mix(vec3(0.15, 0.30, 0.18), vec3(0.10, 0.22, 0.14), micro);
  vec3 taiga = mix(vec3(0.14, 0.26, 0.21), vec3(0.20, 0.31, 0.25), micro);
  vec3 tundra = mix(vec3(0.48, 0.50, 0.45), vec3(0.58, 0.60, 0.57), micro);
  vec3 desert = mix(vec3(0.76, 0.62, 0.41), vec3(0.66, 0.49, 0.30), micro);
  vec3 rock = mix(vec3(0.27, 0.28, 0.31), vec3(0.41, 0.39, 0.37), micro);
  vec3 snow = vec3(0.92, 0.96, 1.00);

  vec3 lowCol = grass;
  lowCol = mix(lowCol, forest, smoothstep(0.38, 0.72, veg));
  lowCol = mix(lowCol, desert, smoothstep(0.56, 0.78, temp) * (1.0 - smoothstep(0.16, 0.44, moisture)));
  lowCol = mix(lowCol, taiga, (1.0 - smoothstep(0.24, 0.48, temp)) * smoothstep(0.30, 0.60, moisture));
  lowCol = mix(lowCol, tundra, 1.0 - smoothstep(0.14, 0.32, temp));
  lowCol = mix(beach, lowCol, smoothstep(0.0, 0.048, alt));

  // Exposed granite crags on steep mountain slopes and high altitudes
  float rockMask = clamp(smoothstep(0.28, 0.50, alt) + smoothstep(0.26, 0.52, slope) * 0.65, 0.0, 1.0);
  vec3 col = mix(lowCol, rock, rockMask);

  // Gleaming Skyrim glacial snow caps on peaks (stays off sheer vertical cliffs for realistic striated rock!)
  float snowLine = mix(0.34, 0.66, clamp(temp, 0.0, 1.0));
  float snowMask = smoothstep(snowLine, snowLine + 0.15, alt + (micro - 0.5) * 0.08) * (1.0 - smoothstep(0.45, 0.78, slope) * 0.45);
  col = mix(col, snow, clamp(snowMask, 0.0, 1.0));
  return col;
}

void main() {
  vec4 tData = texture(uTerrainTex, vUv);
  vec4 rData = texture(uReliefTex, vUv);
  vec4 bData = texture(uBorderTex, vUv);
  vec4 idData = texture(uIdTex, vUv);
  vec4 nSample = texture(uNoiseTex, vUv * 4.5);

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
  float contested = idData.a;

  bool isLand = elev > uSeaLevel;
  float alt = max(0.0, (elev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));

  // Smooth analytical terrain normal from central differences on LINEAR height texture
  float eps = uTexelSize * 1.15;
  float hL = sampleHeight(vUv - vec2(eps, 0.0));
  float hR = sampleHeight(vUv + vec2(eps, 0.0));
  float hD = sampleHeight(vUv - vec2(0.0, eps));
  float hU = sampleHeight(vUv + vec2(0.0, eps));
  float worldStep = eps * 4.0;
  vec3 N = normalize(vec3(hL - hR, worldStep, hD - hU));
  float slope = clamp(1.0 - N.y, 0.0, 1.0);

  float micro = nSample.b;
  float fineGrain = nSample.a;
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  if (isLand) {
    vec2 microBump = texture(uNoiseTex, vUv * 12.0).rg - 0.5;
    float bumpAmp = (uStyleMode == 1 || uStyleMode == 4) ? 0.05 : 0.16;
    N = normalize(N + vec3(microBump.x, 0.0, microBump.y) * bumpAmp * (0.35 + slope * 1.6));
  }

  float ndl = max(0.0, dot(N, L));
  float wrapLight = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);

  // Real-time moving cloud shadows cast from sun direction onto terrain
  vec2 shadowUv = vUv - L.xz * (0.048 / max(0.28, L.y));
  float cloudShadow = uCloudDensity > 0.01 ? sampleCloudShadow(shadowUv) * clamp(uCloudDensity * 1.2, 0.0, 0.95) : 0.0;
  float lightShadow = mix(1.0, 0.44, cloudShadow * (1.0 - uNightFactor * 0.65));

  vec3 baseCol = vec3(0.0);

  // ======================== OCEAN / WATER SHADING ========================
  if (!isLand) {
    float shoreProx = smoothstep(0.02, 0.50, coastDist);
    vec3 waterCol = mix(uWaterTint, uShallowTint, pow(shoreProx, 1.55));

    if (uStyleMode == 1) {
      float paper = (micro - 0.5) * 0.08 + (fineGrain - 0.5) * 0.038;
      waterCol += paper;
      float rippleBand = smoothstep(0.14, 0.50, coastDist);
      float ripples = smoothstep(0.76, 0.94, sin(coastDist * 195.0 - uTime * 0.45));
      waterCol = mix(waterCol, vec3(0.46, 0.37, 0.25), ripples * rippleBand * 0.36 * uCoastalRipples);
      vec2 grid = abs(fract(vUv * 10.0) - 0.5);
      float graticule = 1.0 - smoothstep(0.0, 0.008, min(grid.x, grid.y));
      waterCol = mix(waterCol, vec3(0.50, 0.40, 0.28), graticule * 0.12);
      baseCol = waterCol * mix(0.88, 1.06, wrapLight * lightShadow);
    } else if (uStyleMode == 4) {
      float silk = (micro - 0.5) * 0.055 + (fineGrain - 0.5) * 0.028;
      waterCol += silk;
      float rippleBand = smoothstep(0.18, 0.50, coastDist);
      float ripples = smoothstep(0.72, 0.92, sin(coastDist * 170.0 - uTime * 0.5));
      waterCol = mix(waterCol, vec3(0.25, 0.42, 0.40), ripples * rippleBand * 0.34);
      baseCol = waterCol * mix(0.90, 1.05, wrapLight * lightShadow);
    } else if (uStyleMode == 3) {
      float bathy = 1.0 - smoothstep(0.0, 0.06, abs(fract(coastDist * 18.0) - 0.5));
      waterCol += vec3(0.08, 0.16, 0.26) * bathy * shoreProx * 0.85;
      vec2 grid = abs(fract(vUv * 12.0) - 0.5);
      float graticule = 1.0 - smoothstep(0.0, 0.007, min(grid.x, grid.y));
      waterCol += vec3(0.18, 0.25, 0.34) * graticule * 0.16;
      baseCol = waterCol * mix(0.78, 1.12, lightShadow);
    } else {
      vec2 w1 = texture(uNoiseTex, vUv * 4.5 + vec2(uTime * 0.025, -uTime * 0.018)).ba - 0.5;
      vec2 w2 = texture(uNoiseTex, vUv * 7.2 + vec2(-uTime * 0.020, uTime * 0.024)).ba - 0.5;
      vec3 wN = normalize(vec3((w1.x + w2.x) * 0.14, 1.0, (w1.y - w2.y) * 0.14));
      vec3 H = normalize(L + V);
      float spec = pow(max(0.0, dot(wN, H)), 42.0) * (1.0 - cloudShadow * 0.75);
      float fresnel = pow(1.0 - max(0.0, dot(wN, V)), 3.0);

      // Smooth polar sea ice near very cold coastlines (no NEAREST cutout!)
      float polarIce = (1.0 - smoothstep(0.06, 0.17, temp)) * smoothstep(0.32, 0.49, coastDist) * smoothstep(0.38, 0.68, micro);
      waterCol = mix(waterCol, vec3(0.78, 0.88, 0.95), polarIce * 0.72);

      float surfWave = 0.5 + 0.5 * sin(coastDist * 150.0 - uTime * 2.2 + micro * 4.0);
      float foam = smoothstep(0.44, 0.50, coastDist) * (0.45 + 0.55 * surfWave);
      waterCol = mix(waterCol, vec3(0.86, 0.94, 0.98), foam * 0.45);

      if (uStyleMode == 2 || uStyleMode == 5) {
        vec2 grid = abs(fract(vUv * 12.0) - 0.5);
        float graticule = 1.0 - smoothstep(0.0, 0.007, min(grid.x, grid.y));
        waterCol += (uStyleMode == 5 ? vec3(0.10, 0.34, 0.42) : vec3(0.24, 0.35, 0.48)) * graticule * 0.20;
      }

      vec3 lit = waterCol * (uAmbientColor + uSunColor * (0.45 + 0.55 * max(0.0, dot(wN, L))) * lightShadow);
      lit += uSunColor * spec * 0.55;
      lit = mix(lit, uFogColor * 1.15, fresnel * 0.22);
      baseCol = lit;
    }
  }
  // ======================== LAND / RELIEF SHADING ========================
  else {
    vec3 surf = naturalBiomeColor(alt, moisture, temp, veg, slope, micro);
    float riverMask = smoothstep(0.08, 0.44, river);
    vec3 riverCol = uStyleMode == 1 ? vec3(0.38, 0.49, 0.48)
      : uStyleMode == 4 ? vec3(0.22, 0.54, 0.56)
      : uStyleMode == 3 ? vec3(0.18, 0.42, 0.62)
      : mix(uShallowTint * 1.25, vec3(0.38, 0.68, 0.84), 0.58);

    if (uStyleMode == 1) {
      vec3 vellum = vec3(0.87, 0.80, 0.65) + (micro - 0.5) * 0.08 + (fineGrain - 0.5) * 0.04;
      vec3 wash = mix(vellum, surf * vec3(1.08, 1.02, 0.88), 0.40);
      float ridgeInk = smoothstep(0.20, 0.52, slope) * smoothstep(0.22, 0.72, 1.0 - ndl + (micro - 0.5) * 0.35);
      wash = mix(wash, vec3(0.26, 0.18, 0.11), ridgeInk * 0.60);
      float shoreInk = 1.0 - smoothstep(0.50, 0.535, coastDist);
      wash = mix(wash, vec3(0.22, 0.15, 0.09), shoreInk * 0.78);
      wash = mix(wash, riverCol, riverMask * 0.82);
      baseCol = wash * mix(0.76, 1.08, wrapLight * ao * lightShadow);
    } else if (uStyleMode == 3) {
      vec3 slate = mix(vec3(0.09, 0.14, 0.21), vec3(0.20, 0.28, 0.38), alt * 0.85 + micro * 0.15);
      slate = mix(slate, vec3(0.34, 0.41, 0.50), smoothstep(0.55, 0.86, alt));
      float contourFreq = 22.0;
      float cLine = 1.0 - smoothstep(0.0, 0.075, abs(fract(alt * contourFreq) - 0.5));
      float majorContour = 1.0 - smoothstep(0.0, 0.055, abs(fract(alt * contourFreq * 0.25) - 0.5));
      slate += vec3(0.84, 0.65, 0.29) * (cLine * 0.13 + majorContour * 0.26) * uContourStrength;
      float coastGlow = 1.0 - smoothstep(0.50, 0.54, coastDist);
      slate += vec3(0.35, 0.58, 0.78) * coastGlow * 0.36;
      slate = mix(slate, riverCol, riverMask * 0.86);
      baseCol = slate * (0.58 + 0.62 * wrapLight * ao * lightShadow);
    } else if (uStyleMode == 4) {
      vec3 silk = vec3(0.91, 0.89, 0.82) + (fineGrain - 0.5) * 0.035;
      vec3 jadeLow = vec3(0.66, 0.77, 0.67);
      vec3 jadeMid = vec3(0.24, 0.48, 0.42);
      vec3 inkPeak = vec3(0.10, 0.17, 0.18);
      vec3 wash = mix(silk, jadeLow, smoothstep(0.0, 0.18, alt + veg * 0.12));
      wash = mix(wash, jadeMid, smoothstep(0.16, 0.44, alt));
      wash = mix(wash, inkPeak, smoothstep(0.44, 0.76, alt));
      float inkStroke = smoothstep(0.22, 0.52, slope) * smoothstep(0.2, 0.85, 1.0 - ndl + micro * 0.25);
      float shoreInk = 1.0 - smoothstep(0.50, 0.535, coastDist);
      wash = mix(wash, vec3(0.08, 0.11, 0.12), clamp(inkStroke * 0.75 + shoreInk * 0.68, 0.0, 0.9));
      float mistN = texture(uNoiseTex, vUv * 2.2 + uWindOffset * 0.6).r;
      float valleyMist = (1.0 - smoothstep(0.05, 0.44, alt)) * smoothstep(0.38, 0.76, mistN);
      wash = mix(wash, vec3(0.96, 0.95, 0.91), valleyMist * 0.44);
      wash = mix(wash, riverCol, riverMask * 0.88);
      baseCol = wash * mix(0.80, 1.08, wrapLight * ao * lightShadow);
    } else {
      if (uStyleMode == 5) {
        surf = mix(surf, surf * vec3(0.84, 0.96, 1.04), 0.45);
        float cLine = 1.0 - smoothstep(0.0, 0.05, abs(fract(alt * 18.0) - 0.5));
        surf += vec3(0.18, 0.54, 0.66) * cLine * 0.14 * uContourStrength;
      }
      surf = mix(surf, riverCol, riverMask * 0.92);
      vec3 diffuse = uSunColor * ndl * lightShadow;
      vec3 skyFill = uAmbientColor * mix(0.65, 1.08, ao);
      vec3 H = normalize(L + V);
      float riverSpec = pow(max(0.0, dot(N, H)), 32.0) * riverMask * 0.45 * lightShadow;
      baseCol = surf * (skyFill + diffuse) + uSunColor * riverSpec;
    }

    // ======================== AGE OF CIVILIZATIONS POLITICAL & BORDER LAYER ========================
    if (uShowBorders > 0.5 && uMapMode != 1) {
      // 4-tap manual bilinear filtering of realm LUT eliminates 100% of NEAREST staircase jaggies even at 10x zoom!
      float lutRow = uMapMode == 3 ? 0.75 : 0.25;
      vec2 tc = vUv / uTexelSize - 0.5;
      vec2 tf = fract(tc);
      vec2 bUv = (floor(tc) + 0.5) * uTexelSize;
      float r00 = texture(uIdTex, bUv).r;
      float r10 = texture(uIdTex, bUv + vec2(uTexelSize, 0.0)).r;
      float r01 = texture(uIdTex, bUv + vec2(0.0, uTexelSize)).r;
      float r11 = texture(uIdTex, bUv + vec2(uTexelSize, uTexelSize)).r;
      vec4 l00 = texture(uRealmLutTex, vec2((r00 * 255.0 + 0.5) / 256.0, lutRow));
      vec4 l10 = texture(uRealmLutTex, vec2((r10 * 255.0 + 0.5) / 256.0, lutRow));
      vec4 l01 = texture(uRealmLutTex, vec2((r01 * 255.0 + 0.5) / 256.0, lutRow));
      vec4 l11 = texture(uRealmLutTex, vec2((r11 * 255.0 + 0.5) / 256.0, lutRow));
      vec4 smoothLut = mix(mix(l00, l10, tf.x), mix(l01, l11, tf.x), tf.y);
      float realmCov = mix(
        mix(step(0.001, r00), step(0.001, r10), tf.x),
        mix(step(0.001, r01), step(0.001, r11), tf.x),
        tf.y
      );

      vec3 fillCol = smoothLut.rgb;
      float fillAlpha = uFillOpacityHybrid;

      if (uMapMode == 2) {
        fillAlpha = uFillOpacityPolitical;
      } else if (uMapMode == 3) {
        fillAlpha = smoothLut.a * 0.68;
      } else if (uMapMode == 4) {
        fillCol = mix(vec3(0.14, 0.24, 0.34), vec3(0.95, 0.72, 0.22), clamp(cityHeat * 1.45 + river * 0.3, 0.0, 1.0));
        fillAlpha = 0.52;
      }

      if (realmCov > 0.05) {
        float innerBevel = 1.0 - smoothstep(0.04, 0.46, realmBorderDist);
        float interiorFill = fillAlpha * (uMapMode == 0 ? 0.42 : 0.82);
        float bevelBoost = uMapMode == 0 ? 0.54 : 0.34;
        float combinedFill = clamp((interiorFill + innerBevel * bevelBoost) * realmCov, 0.0, 0.86);

        vec3 shadedFill = fillCol * mix(0.56, 1.20, clamp(wrapLight * ao * lightShadow, 0.0, 1.0));
        baseCol = mix(baseCol, shadedFill, combinedFill * uBorderOpacity);

        // Refined translucent diagonal hatching on contested borderlands (gated softly inside province border)
        if (contested > 0.5 && (uMapMode == 0 || uMapMode == 2 || uMapMode == 3)) {
          float insideProv = smoothstep(0.06, 0.22, provBorderDist);
          float stripe = smoothstep(0.42, 0.58, fract((vUv.x + vUv.y) * 62.0));
          baseCol = mix(baseCol, vec3(0.72, 0.18, 0.15), stripe * insideProv * 0.22);
        }

        // Crisp subtle dashed province subdivisions
        float provLine = 1.0 - smoothstep(0.02, 0.14, provBorderDist);
        float provDash = smoothstep(0.28, 0.55, fract((vUv.x - vUv.y) * 100.0));
        vec3 provStrokeCol = (uStyleMode == 1 || uStyleMode == 4) ? vec3(0.24, 0.18, 0.12) : vec3(0.06, 0.09, 0.14);
        baseCol = mix(baseCol, provStrokeCol, provLine * (0.16 + 0.14 * provDash) * uBorderOpacity);

        // Bold anti-aliased National / Empire border stroke (smoothly covers NEAREST seam!)
        float outerLine = 1.0 - smoothstep(0.02, 0.16, realmBorderDist);
        vec3 borderInk = uStyleMode == 3 ? mix(fillCol * 1.35, vec3(0.92, 0.76, 0.40), 0.45)
          : uStyleMode == 4 ? vec3(0.72, 0.22, 0.16)
          : uStyleMode == 5 ? mix(fillCol * 1.4, vec3(0.35, 0.88, 0.98), 0.35)
          : mix(fillCol * 0.30, vec3(0.08, 0.07, 0.06), 0.64);
        baseCol = mix(baseCol, borderInk, outerLine * 0.90 * uBorderOpacity);

        // Animated regal crimson War Frontline along borders between nations at war
        if (warMask > 0.10) {
          float pulse = 0.65 + 0.35 * sin(uTime * 3.4 + (vUv.x + vUv.y) * 26.0);
          baseCol = mix(baseCol, vec3(0.84, 0.22, 0.18), warMask * outerLine * 0.82 * pulse);
        }

        if (uSelectedRealm > 0.001 && abs(realmId - uSelectedRealm) < 0.002) {
          baseCol += fillCol * innerBevel * 0.20 + vec3(0.18, 0.15, 0.08) * outerLine * 0.45;
        }
        if (uSelectedProv > 0.001 && abs(provId - uSelectedProv) < 0.002) {
          baseCol = mix(baseCol, vec3(1.0, 0.92, 0.68), 0.20 + (1.0 - smoothstep(0.0, 0.18, provBorderDist)) * 0.40);
        }
        if (uHoveredProv > 0.001 && abs(provId - uHoveredProv) < 0.002) {
          baseCol = mix(baseCol, vec3(1.0, 0.96, 0.84), 0.14 + (1.0 - smoothstep(0.0, 0.16, provBorderDist)) * 0.26);
        }
      }
    }

    // ======================== GLOWING SETTLEMENT LIGHTS ========================
    if (cityHeat > 0.04 && uCityLightBoost > 0.05) {
      float nightGlow = mix(0.22, 1.25, uNightFactor);
      float citySpark = smoothstep(0.32, 0.82, fineGrain) * 0.6 + 0.4;
      vec3 lightTint = vec3(1.0, 0.74, 0.33);
      baseCol += lightTint * pow(cityHeat, 1.35) * citySpark * nightGlow * uCityLightBoost * 0.72;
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
      : uStyleMode == 4 ? vec3(0.84, 0.82, 0.76)
      : vec3(0.05, 0.08, 0.12);
    float fogNoise = texture(uNoiseTex, vUv * 2.5 + uWindOffset * 0.45).r;
    baseCol = mix(baseCol, terraIncognita + (fogNoise - 0.5) * 0.08, shroud * 0.90);
  }

  float camDist = length(uCameraPos - vWorldPos);
  float haze = smoothstep(1.55, 3.8, camDist) * 0.48;
  baseCol = mix(baseCol, uFogColor, haze);

  // Seamless outer horizon fade into matching sky/vellum so the map never shows hard rectangular quad borders!
  float edgeFade = smoothstep(0.78, 0.99, max(abs(vWorldPos.x), abs(vWorldPos.z)));
  baseCol = mix(baseCol, uFogColor, edgeFade);

  fragColor = vec4(baseCol, 1.0);
}
`;

// ======================== REAL-TIME VOLUMETRIC MOVING 3D CLOUD DECK ========================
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

out vec4 fragColor;

float cloudDensityAt(vec2 uv) {
  vec2 p = uv * (1.15 * uLayerScale) + uWindOffset;
  vec2 warp = texture(uNoiseTex, p * 0.55 + vec2(0.17, 0.31)).rg - 0.5;
  float c1 = texture(uNoiseTex, p + warp * 0.16).r;
  float c2 = texture(uNoiseTex, p * 1.85 - uWindOffset * 0.32 + warp * 0.10).g;
  return c1 * 0.68 + c2 * 0.32;
}

void main() {
  float baseN = cloudDensityAt(vUv);
  vec2 sunStep = normalize(uSunDir.xz + vec2(0.0001)) * 0.024;
  float sunN = cloudDensityAt(vUv + sunStep);

  float fogVis = uFogEnabled > 0.5 ? texture(uBorderTex, vUv).a : 1.0;
  float fogBoost = uFogEnabled > 0.5 ? (1.0 - smoothstep(0.10, 0.68, fogVis)) * 0.34 : 0.0;

  float effectiveDensity = clamp(uCloudDensity + fogBoost, 0.0, 1.0);
  float thresh = mix(0.72, 0.34, effectiveDensity);
  float alpha = smoothstep(thresh, thresh + 0.24, baseN);

  float elev = texture(uTerrainTex, vUv).r;
  float alt = max(0.0, (elev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  float peakH = alt > 0.0 ? pow(alt, 1.25) * uReliefScale : 0.0;
  float peakClear = smoothstep(uCloudAltitude + 0.05, uCloudAltitude - 0.04, peakH);
  alpha *= mix(0.32, 1.0, peakClear);

  // Skyrim Signature Effect: clouds gracefully part around focal point when zooming into valleys!
  float distToFocus = length(vWorldPos.xz - uCameraTargetXZ);
  float partAperture = mix(1.0, smoothstep(0.14, 0.56, distToFocus), uZoomParting * 0.88 * (1.0 - fogBoost * 2.0));
  alpha *= partAperture;

  float edge = 1.0 - smoothstep(0.80, 0.99, max(abs(vWorldPos.x), abs(vWorldPos.z)));
  alpha *= edge * uCloudOpacity;

  if (alpha < 0.01) discard;

  float lightTerm = clamp((baseN - sunN) * 4.2 + 0.58, 0.0, 1.0);
  vec3 col = mix(uCloudShadowColor, uCloudColor, lightTerm);
  float silver = (1.0 - smoothstep(0.1, 0.65, alpha)) * lightTerm * 0.25;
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
