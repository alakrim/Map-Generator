// AAA Multi-Scale GLSL ES 3.00 Cartographic Shader Suite (Hydrogen Polish):
// - Camera-focused non-uniform vertex grid warp (3.1x local resolution around zoomed peaks & cities!)
// - Seamless infinite horizon ocean/vellum/silk skirt (zero floating trapezoid map edges!)
// - Depth-tested 3D terrain-hugging Catmull-Rom spline roads, passes & sea lanes (100% mountain-occluded!)
// - Analytical Voronoi multi-orientation parish strip farmlands + slope/forest attenuation
// - Organic multi-lobe cities with quantized suburban cottages, varied-angle streets & world-space shaded curtain walls
// - Natural deep-teal flowing rivers with fertile banks + fwidth() anti-aliased shorelines
// - Separated land-frontier borders, noise-feathered organic Fog of War, aerial perspective & Mie sun-rim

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
    float g = (hash21(floor(vUv * 420.0)) - 0.5) * 0.024 * uPaperGrain;
    float vig = 1.0 - dot(vUv - 0.5, vUv - 0.5) * 0.24;
    col = col * vig + g;
  }

  fragColor = vec4(col, 1.0);
}
`;

// ======================== INFINITE HORIZON OCEAN / PARCHMENT / SILK SKIRT ========================
export const SKIRT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
uniform mat4 uViewProj;
out vec3 vWorldPos;
void main() {
  vec3 wp = vec3(aPos.x, 0.0, aPos.y);
  vWorldPos = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

export const SKIRT_FS = `#version 300 es
precision highp float;
in vec3 vWorldPos;

uniform sampler2D uNoiseTex;
uniform sampler2D uDetailTex;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform vec3 uWaterTint;
uniform vec3 uFogColor;
uniform vec3 uSkyHorizon;
uniform float uTime;
uniform float uNightFactor;
uniform float uPaperGrain;
uniform int uStyleMode;

out vec4 fragColor;

void main() {
  vec2 uv = vWorldPos.xz * 0.5 + 0.5;
  vec4 nSample = texture(uNoiseTex, uv * 4.5);
  vec4 det = texture(uDetailTex, uv * 9.5);
  vec3 col = uWaterTint;

  float wrapFlat = clamp((normalize(uSunDir).y + 0.30) / 1.30, 0.0, 1.0);
  if (uStyleMode == 1) {
    // Antique verdigris-vellum open sea + delicate compass rhumb grid
    col += (nSample.b - 0.5) * 0.055 + (det.a - 0.5) * 0.025;
    vec2 grid = abs(fract(uv * 10.0) - 0.5);
    float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
    col = mix(col, vec3(0.40, 0.36, 0.28), graticule * 0.13);
    col *= mix(0.90, 1.05, wrapFlat);
  } else if (uStyleMode == 4) {
    // Aged Imperial Silk Scroll open sea
    col += (det.a - 0.5) * 0.035 + (nSample.b - 0.5) * 0.05;
    col *= mix(0.92, 1.05, wrapFlat);
  } else if (uStyleMode == 3) {
    // War Room dark obsidian tactical grid
    vec2 grid = abs(fract(uv * 12.0) - 0.5);
    float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
    col += vec3(0.18, 0.26, 0.36) * graticule * 0.16;
  } else {
    // Living open ocean swells matching TERRAIN_FS seamlessly!
    vec2 w1 = texture(uNoiseTex, uv * 7.5 + vec2(uTime * 0.022, -uTime * 0.016)).ba - 0.5;
    vec2 w2 = texture(uNoiseTex, uv * 13.0 + vec2(-uTime * 0.018, uTime * 0.024)).ba - 0.5;
    vec3 wN = normalize(vec3((w1.x + w2.x) * 0.18, 1.0, (w1.y - w2.y) * 0.18));
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(uCameraPos - vWorldPos);
    vec3 H = normalize(L + V);
    float spec = pow(max(0.0, dot(wN, H)), 56.0);
    float fresnel = pow(1.0 - max(0.0, dot(wN, V)), 3.2);
    if (uStyleMode == 2 || uStyleMode == 5) {
      vec2 grid = abs(fract(uv * 12.0) - 0.5);
      float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
      col += (uStyleMode == 5 ? vec3(0.10, 0.34, 0.42) : vec3(0.24, 0.35, 0.48)) * graticule * 0.16;
    }
    col = col * (uAmbientColor + uSunColor * (0.45 + 0.55 * max(0.0, dot(wN, L)))) + uSunColor * spec * 0.58;
    col = mix(col, uFogColor * 1.10, fresnel * 0.22);
  }

  if (uStyleMode == 4) col = mix(col, col * vec3(0.18, 0.30, 0.46) + vec3(0.012, 0.042, 0.073), uNightFactor);
  float camDist = length(uCameraPos - vWorldPos);
  float haze = smoothstep(1.85, 4.4, camDist) * 0.44;
  vec3 hazeCol = mix(uFogColor, uSkyHorizon, 0.45);
  col = mix(col, hazeCol, haze);
  float farFade = smoothstep(1.45, 5.6, max(abs(vWorldPos.x), abs(vWorldPos.z)));
  col = mix(col, mix(uFogColor, uSkyHorizon, 0.78), farFade * 0.95);
  fragColor = vec4(col, 1.0);
}
`;

// ======================== CAMERA-FOCUSED NON-UNIFORM TERRAIN VERTEX SHADER ========================
export const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aUv;

uniform mat4 uViewProj;
uniform sampler2D uTerrainTex;
uniform float uSeaLevel;
uniform float uReliefScale;
uniform vec2 uFocusUv;
uniform float uZoom;

out vec2 vUv;
out vec3 vWorldPos;
out float vElevation;

// Smooth strictly-monotonic 1D warp: pins [0, 1] edges while concentrating vertex density up to 4.5x around zoomed peaks/cities!
float warpAxis(float t, float focus, float strength) {
  float f = clamp(focus, 0.08, 0.92);
  float p = 1.0 + strength * 1.45;
  float warped = (t <= f)
    ? f * (1.0 - pow(max(0.0, 1.0 - t / f), p))
    : f + (1.0 - f) * pow(max(0.0, (t - f) / (1.0 - f)), p);
  return mix(t, warped, strength * 0.78);
}

void main() {
  float wStr = smoothstep(0.16, 0.76, uZoom);
  vec2 uv = wStr > 0.001
    ? vec2(warpAxis(aUv.x, uFocusUv.x, wStr), warpAxis(aUv.y, uFocusUv.y, wStr))
    : aUv;
  vUv = uv;
  float elev = texture(uTerrainTex, uv).r;
  vElevation = elev;
  float alt = max(0.0, (elev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  float wy = alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;
  vec3 worldPos = vec3(uv.x * 2.0 - 1.0, wy, uv.y * 2.0 - 1.0);
  vWorldPos = worldPos;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

export const TERRAIN_FS = `#version 300 es
precision highp float;
uniform vec4 uSeason;
uniform vec3 uSite;
uniform sampler2D uGroundWash;
uniform sampler2D uBrushTex;

in vec2 vUv;
in vec3 vWorldPos;
in float vElevation;

uniform sampler2D uTerrainTex;
#ifdef ATLAS_BAKED
uniform sampler2D uSurfaceTex;
uniform sampler2D uMineralTex;
#endif
uniform sampler2D uReliefTex;
uniform sampler2D uBorderTex;
uniform sampler2D uIdTex;
uniform sampler2D uRealmLutTex;
uniform sampler2D uNoiseTex;  // Cloud & silk/water atlas
uniform sampler2D uDetailTex; // Mipmapped high-frequency rock crag / tree canopy / eroded grit / ink hatch atlas!
uniform sampler2D uUrbanTex;  // R=urbanCore, G=farmField, B=roadMask, A=settlementHeat

uniform vec2 uFocusUv;
uniform vec3 uCameraPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbientColor;
uniform float uNightFactor;
uniform float uGoldenFactor;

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
uniform vec3 uSkyHorizon;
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

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Fast analytical 2x2 centered Voronoi cell ID for organic multi-orientation parish farmlands (2.25x faster on mobile/SW)!
vec2 voronoiParish(vec2 p) {
  vec2 q = p - 0.5;
  vec2 n = floor(q);
  vec2 f = fract(q);
  float md = 8.0;
  vec2 bestId = n;
  for (int j = 0; j <= 1; j++) {
    for (int i = 0; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 o = hash22(n + g) * 0.56 + 0.22;
      vec2 r = g + o - (f + 0.5);
      float d = dot(r, r);
      if (d < md) {
        md = d;
        bestId = n + g;
      }
    }
  }
  return bestId;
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
  vec3 beach = mix(vec3(0.66, 0.60, 0.46), vec3(0.76, 0.70, 0.56), grit);
  vec3 grass = mix(vec3(0.38, 0.46, 0.24), vec3(0.20, 0.35, 0.18), moisture);
  grass *= mix(0.85, 1.14, grit);

  vec3 forestBase = mix(vec3(0.07, 0.15, 0.09), vec3(0.18, 0.33, 0.19), canopy);
  vec3 taigaBase  = mix(vec3(0.07, 0.13, 0.12), vec3(0.17, 0.29, 0.23), canopy);
  vec3 tundra = mix(vec3(0.38, 0.40, 0.35), vec3(0.56, 0.57, 0.52), grit * 0.6 + crag * 0.4);
  vec3 desert = mix(vec3(0.64, 0.48, 0.30), vec3(0.80, 0.66, 0.44), grit * 0.7 + crag * 0.3);

  vec3 rock = mix(vec3(0.16, 0.17, 0.20), vec3(0.42, 0.40, 0.38), crag);
  vec3 snow = mix(vec3(0.82, 0.88, 0.94), vec3(0.97, 0.99, 1.00), crag * 0.5 + 0.5);

  vec3 lowCol = grass;
  float forestMask = smoothstep(0.32, 0.68, veg);
  lowCol = mix(lowCol, forestBase, forestMask);
  lowCol = mix(lowCol, desert, smoothstep(0.55, 0.76, temp) * (1.0 - smoothstep(0.16, 0.42, moisture)));
  lowCol = mix(lowCol, taigaBase, (1.0 - smoothstep(0.22, 0.44, temp)) * smoothstep(0.28, 0.58, moisture));
  lowCol = mix(lowCol, tundra, 1.0 - smoothstep(0.14, 0.30, temp));
  lowCol = mix(beach, lowCol, smoothstep(0.0, 0.015, alt));

  float rockMask = clamp(smoothstep(0.26, 0.48, alt) + smoothstep(0.20, 0.46, slope) * 0.82, 0.0, 1.0);
  vec3 col = mix(lowCol, rock, rockMask);

  float snowLine = mix(0.30, 0.64, clamp(temp, 0.0, 1.0));
  float snowMask = smoothstep(snowLine, snowLine + 0.14, alt + (crag - 0.45) * 0.12) * (1.0 - smoothstep(0.36, 0.68, slope) * 0.62);
  col = mix(col, snow, clamp(snowMask, 0.0, 1.0));
  return col;
}

vec3 shadeOcean(float ripplePixel, float coastDist, float temp, float crag, float grit, float hatch, vec4 nSample, vec3 L, vec3 V, float wrapLight, float totalShadow, float cloudShadow) {
  float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float edgeFade = smoothstep(0.0, 0.085, edgeDist);
  float shoreProx = smoothstep(0.02, 0.50, coastDist) * edgeFade;
  vec3 waterCol = mix(uWaterTint, uShallowTint, pow(shoreProx, 2.05));

  float effPaperShadow = mix(1.0, totalShadow, edgeFade);
  if (uStyleMode == 1) {
    // PARCHMENT: Antique verdigris-vellum sea + tight coastal copperplate ink rings + rhumb grid!
    waterCol += (nSample.b - 0.5) * 0.055 + (hatch - 0.5) * 0.025;
    float rippleBand = smoothstep(0.34, 0.50, coastDist) * edgeFade;
    float ripples = smoothstep(0.84, 0.97, sin(coastDist * 260.0 - uTime * 0.35));
    waterCol = mix(waterCol, vec3(0.34, 0.28, 0.20), ripples * rippleBand * 0.38);
    vec2 grid = abs(fract(vUv * 10.0) - 0.5);
    float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
    waterCol = mix(waterCol, vec3(0.40, 0.36, 0.28), graticule * 0.13);
    return waterCol * mix(0.90, 1.05, wrapLight * effPaperShadow);
  }
  if (uStyleMode == 4) {
    // CHINESE CULTIVATION SCROLL (青绿山水): Aged Imperial Silk Sea + Curling Wave Scroll (水纹)!
    // From a distant ink chart to translucent green shallows. All of
    // the moving marks follow world coordinates, even during an orbit.
    waterCol += (hatch - 0.5) * 0.035 + (nSample.b - 0.5) * 0.05;
    float inlet = smoothstep(0.14, 0.50, coastDist) * edgeFade;
    float curl = nSample.r * 3.2 + nSample.g * 1.5;
    float waveLines = smoothstep(0.82, 0.96, sin(coastDist * 218.0 + curl - uTime * 0.45));
    waterCol = mix(waterCol, vec3(0.22, 0.42, 0.44), waveLines * inlet * 0.28);
    float close = smoothstep(0.21, 0.65, uZoom) * edgeFade;
    if (close > 0.001) {
      // Two offset washes. Short broken strokes catch the light between
      // them. Fade the ink at low resolution to suppress flicker.
      vec2 uv = vUv * vec2(5.5, 28.0);
      vec2 ripples = texture(uNoiseTex, uv + vec2(0.004,-0.014)*uTime).rg;
      float swell = ripples.r * 0.58 + ripples.g * 0.42;
      float depth = smoothstep(0.24, 0.51, coastDist + (nSample.r-0.5)*0.024);
      vec3 jade = mix(vec3(0.095,0.255,0.30),vec3(0.19,0.47,0.49),inlet);
      jade = mix(jade,vec3(0.54,0.77,0.67),depth*depth);
      jade += vec3(0.17,0.16,0.13)*(swell-0.5) + (grit-0.5)*0.046;
      float line = vUv.y*365.0 + vUv.x*47.0 + 1.8*swell + 0.48*nSample.g - uTime*0.19;
      float streak = 1.0-smoothstep(0.02,0.145,abs(fract(line)-0.5));
      float ink = smoothstep(0.53,0.78,ripples.g+0.36*(nSample.r-0.5));
      float visible = 1.0-smoothstep(0.18,0.55,ripplePixel);
      jade += vec3(0.43,0.39,0.25)*ink*streak*visible;
      // Broken cream lines approach the strand. Skip the fine line when
      // its spacing falls below the pixel footprint.
      float run = coastDist*37. + swell*.77 + curl*.11 - uTime*.33;
      float comb = 1.-smoothstep(.015,.14,abs(fract(run)-.5));
      float wash = comb*smoothstep(.372,.48,coastDist)*smoothstep(.38,.60,ripples.g);
      jade = mix(jade,vec3(.88,.96,.84),wash*visible*.54);
      // A sliver of reflected sky, broken by the moving brush marks. V is
      // the eye direction. Turning the camera moves the trail across the sea.
      float spec = smoothstep(.49,.98,dot(V,vec3(-L.x,L.y,-L.z)));
      float fleck = smoothstep(.53,.69,swell+.14*(grit-.5));
      float glint = spec*(.09+visible*fleck*(.27+.62*streak));
      vec3 reflection = mix(vec3(.82,.93,.87),vec3(1.,.63,.32),uGoldenFactor);
      reflection = mix(reflection,vec3(.41,.70,.97),uNightFactor);
      jade *= mix(vec3(1.),vec3(.94,.77,.8),uGoldenFactor);
      jade += glint*reflection*(.69+.87*uGoldenFactor+1.6*uNightFactor);
      float lace = coastDist + (grit-0.5)*0.009 + 0.0025*sin(uTime*1.6+curl*4.0);
      float breaking = smoothstep(0.476,0.501,lace);
      jade = mix(jade,vec3(0.92,0.91,0.72),breaking*0.72);
      waterCol = mix(waterCol, jade, close);
    }
    return waterCol * mix(0.92, 1.05, wrapLight * effPaperShadow);
  }
  if (uStyleMode == 3) {
    // WAR ROOM: Crisp bathymetric contour rings + dark obsidian grid
    float bathy = 1.0 - smoothstep(0.0, 0.055, abs(fract(coastDist * 20.0) - 0.5));
    waterCol += vec3(0.08, 0.16, 0.26) * bathy * shoreProx * 0.86;
    vec2 grid = abs(fract(vUv * 12.0) - 0.5);
    float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
    waterCol += vec3(0.18, 0.26, 0.36) * graticule * 0.16;
    return waterCol * mix(1.0, mix(0.80, 1.10, totalShadow), edgeFade);
  }

  // SKYRIM / POLITICAL / ORBITAL: Living animated ocean waves, shoal bathymetry & crisp coastal surf
  vec2 w1 = texture(uNoiseTex, vUv * 7.5 + vec2(uTime * 0.022, -uTime * 0.016)).ba - 0.5;
  vec2 w2 = texture(uNoiseTex, vUv * 13.0 + vec2(-uTime * 0.018, uTime * 0.024)).ba - 0.5;
  vec3 wN = normalize(vec3((w1.x + w2.x) * 0.18, 1.0, (w1.y - w2.y) * 0.18));
  vec3 H = normalize(L + V);
  float spec = pow(max(0.0, dot(wN, H)), 56.0) * (1.0 - cloudShadow * 0.8);
  float fresnel = pow(1.0 - max(0.0, dot(wN, V)), 3.2);

  waterCol = mix(waterCol, waterCol * 1.15, smoothstep(0.40, 0.50, coastDist) * grit * 0.26 * edgeFade);

  float polarIce = (1.0 - smoothstep(0.06, 0.16, temp)) * smoothstep(0.36, 0.49, coastDist) * smoothstep(0.35, 0.68, crag) * edgeFade;
  waterCol = mix(waterCol, vec3(0.80, 0.90, 0.96), polarIce * 0.72);

  float surfWave = 0.5 + 0.5 * sin(coastDist * 220.0 - uTime * 2.2 + grit * 4.5);
  float foam = smoothstep(0.478, 0.50, coastDist) * (0.35 + 0.65 * surfWave) * edgeFade;
  waterCol = mix(waterCol, vec3(0.84, 0.92, 0.96), foam * 0.34);

  if (uStyleMode == 2 || uStyleMode == 5) {
    vec2 grid = abs(fract(vUv * 12.0) - 0.5);
    float graticule = 1.0 - smoothstep(0.0, 0.006, min(grid.x, grid.y));
    waterCol += (uStyleMode == 5 ? vec3(0.10, 0.34, 0.42) : vec3(0.24, 0.35, 0.48)) * graticule * 0.16;
  }

  float effOceanShadow = mix(1.0, totalShadow, edgeFade);
  vec3 lit = waterCol * (uAmbientColor + uSunColor * (0.45 + 0.55 * max(0.0, dot(wN, L))) * effOceanShadow);
  lit += uSunColor * spec * 0.58;
  lit = mix(lit, uFogColor * 1.10, fresnel * 0.22);
  return lit;
}

void main() {
  vec4 tData = texture(uTerrainTex, vUv);
  vec4 rData = texture(uReliefTex, vUv);
  vec4 bData = texture(uBorderTex, vUv);
  vec4 idData = texture(uIdTex, vUv);

#ifdef ATLAS_LOW
  vec4 detCoarse = texture(uDetailTex, vUv * 18.);
  vec4 detFine = detCoarse;
#else
  vec4 detCoarse = texture(uDetailTex, vUv * 9.5);
  vec4 detFine   = texture(uDetailTex, vUv * 24.0);
#endif
  vec4 nSample   = texture(uNoiseTex, vUv * 4.5);

  float crag   = clamp(detCoarse.r * 0.58 + detFine.r * 0.42, 0.0, 1.0);
  float canopy = clamp(detCoarse.g * 0.45 + detFine.g * 0.55, 0.0, 1.0);
  float grit   = clamp(detCoarse.b * 0.55 + detFine.b * 0.45, 0.0, 1.0);
  float hatch  = clamp(detCoarse.a * 0.50 + detFine.a * 0.50, 0.0, 1.0);

  float elev = tData.r;
  float moisture = tData.g;
  float temp = tData.b;
  // Hosts drawing their own towns may bind a flow map in the urban
  // slot. RG encode a unit phase vector, B channel depth, A coverage.
#ifdef ATLAS_FLOW_TEXTURE
  vec4 stream = texture(uUrbanTex, vUv);
  float river = clamp(stream.a*(1.+(grit-.5)*.24),0.,1.);
#else
  float river = tData.a;
#endif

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

#ifdef ATLAS_FLOW_TEXTURE
  vec4 uData = vec4(0.0);
#else
  vec4 uData = texture(uUrbanTex, vUv);
#endif
  float urbanCore = uData.r;

  // Sub-texel organic coastline curve strictly along shore edge + fwidth() anti-aliased shoreline blend!
  float shoreBand = exp(-pow((coastDist - 0.50) * 30.0, 2.0)) * (1.0 - smoothstep(0.08, 0.24, urbanCore));
  float shorePerturb = ((detCoarse.r - 0.5) * 0.0034 + (detFine.b - 0.5) * 0.0014) * shoreBand;
  float effElev = elev + shorePerturb;
  float shoreDelta = effElev - uSeaLevel;
  float shoreAA = max(0.0014, fwidth(shoreDelta) * 1.15);
  float ripplePixel = fwidth(vUv.y*365.0 + vUv.x*47.0);
  float landMix = smoothstep(-shoreAA, shoreAA, shoreDelta);

  float alt = max(0.0, shoreDelta / max(0.001, 1.0 - uSeaLevel));
#ifdef ATLAS_BAKED
  vec4 surface = texture(uSurfaceTex,vUv);
  vec4 mineral = texture(uMineralTex,vUv);
  vec2 slopeXZ = (surface.rg*255.-128.)*(uReliefScale/3.1);
  vec3 N = normalize(vec3(slopeXZ.x,1.,slopeXZ.y));
  float macroSlope = 1.-N.y;
#else
  float hCenter = alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;

  // High-resolution terrain normal + micro-relief normal perturbation!
  float eps = uTexelSize * 1.1;
  float hL = sampleHeight(vUv - vec2(eps, 0.0));
  float hR = sampleHeight(vUv + vec2(eps, 0.0));
  float hD = sampleHeight(vUv - vec2(0.0, eps));
  float hU = sampleHeight(vUv + vec2(0.0, eps));
  float worldStep = eps * 4.0;
  vec3 N = normalize(vec3(hL - hR, worldStep, hD - hU));
  float macroSlope = clamp(1.0 - N.y, 0.0, 1.0);

  if (landMix > 0.01) {
    float dStep = 0.036;
    vec4 dRx = texture(uDetailTex, vUv * 24.0 + vec2(dStep, 0.0));
    vec4 dRy = texture(uDetailTex, vUv * 24.0 + vec2(0.0, dStep));

    float forestW = smoothstep(0.32, 0.68, veg) * (1.0 - smoothstep(0.28, 0.50, alt));
    float rockW   = clamp(smoothstep(0.20, 0.46, alt) + macroSlope * 1.4, 0.0, 1.0);

    float m0 = detFine.r * rockW * 1.35 + detFine.g * forestW * 0.95 + detFine.b * 0.45;
    float mx = dRx.r * rockW * 1.35 + dRx.g * forestW * 0.95 + dRx.b * 0.45;
    float my = dRy.r * rockW * 1.35 + dRy.g * forestW * 0.95 + dRy.b * 0.45;

    float bumpStrength = (uStyleMode == 1) ? 0.32 : (uStyleMode == 4 ? 0.40 : 0.60);
    N = normalize(N + vec3((m0 - mx) * bumpStrength, 0.0, (m0 - my) * bumpStrength));
  }

#endif
  float slope = clamp(1.0 - N.y, 0.0, 1.0);
  vec3 V = normalize(uCameraPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  float ndl = max(0.0, dot(N, L));
  float wrapLight = clamp((dot(N, L) + 0.30) / 1.30, 0.0, 1.0);

#ifdef ATLAS_BAKED
  float side = L.x>0. ? mineral.a : surface.b;
  float horizon = mix(surface.a,side,smoothstep(.03,.85,abs(L.x))) * (31.875*uReliefScale);
  float occlusion = horizon*length(L.xz)-L.y;
  float terrainShadow = 1.-.66*smoothstep(-.12,.22,occlusion);
  vec2 cloudUV = vUv*2.2+uWindOffset*.55;
  vec2 vapour = texture(uNoiseTex,cloudUV).rg;
  float cloudShadow = smoothstep(.49,.75,vapour.x)*uCloudDensity;
#else
  float terrainShadow = landMix > 0.01 ? computeTerrainShadow(vUv, hCenter, L) : 1.0;
  vec2 shadowUv = vUv - L.xz * (0.045 / max(0.28, L.y));
  float cloudShadow = uCloudDensity > 0.01 ? sampleCloudShadow(shadowUv) * clamp(uCloudDensity * 1.15, 0.0, 0.92) : 0.0;
#endif
  float totalShadow = terrainShadow * mix(1.0, 0.42, cloudShadow * (1.0 - uNightFactor * 0.65));

  vec3 oceanCol = (landMix < 0.99)
    ? shadeOcean(ripplePixel, coastDist, temp, crag, grit, hatch, nSample, L, V, wrapLight, totalShadow, cloudShadow)
    : vec3(0.0);

  if (uStyleMode == 4)
    oceanCol = mix(oceanCol, oceanCol * vec3(0.18, 0.30, 0.46) + vec3(0.012, 0.042, 0.073), uNightFactor);
  vec3 landCol = vec3(0.0);

  // ======================== LAND / HIGH-DETAIL RELIEF SHADING ========================
  if (landMix > 0.01) {
    vec3 surf = naturalBiomeColor(alt, moisture, temp, veg, slope, crag, canopy, grit);

    // Natural deep-teal continuous rivers with darkened fertile riverbanks & subtle downstream shimmer (no neon cyan!)
#ifdef ATLAS_FLOW_TEXTURE
    float riverMask = smoothstep(0.22, 0.52, river);
    float riverFlow = 0.5 + 0.5 * dot(stream.rg*2.0-1.0,vec2(cos(uTime*1.6),sin(uTime*1.6)));
    // Even narrow reaches keep a dark thread through the middle.
    float shallows = 1.-smoothstep(.26,.86,stream.b*.43+river*.57);
#else
    float riverMask = smoothstep(0.10, 0.48, river);
    float shallows = 1.0-smoothstep(0.30,0.90,river);
    float riverFlow = 0.5 + 0.5 * sin(vUv.x * 180.0 + vUv.y * 160.0 - uTime * 2.6 + grit * 4.0 + nSample.g*7.);
#endif
    float riverBank = smoothstep(0.035, 0.22, river) * (1.0 - riverMask);
    vec3 riverCol = uStyleMode == 1 ? vec3(0.42, 0.52, 0.49)
      : uStyleMode == 4 ? vec3(0.19, 0.50, 0.53)
      : uStyleMode == 3 ? vec3(0.12, 0.34, 0.52)
      : mix(uWaterTint * 1.15, uShallowTint * 1.30, 0.62 + 0.14 * riverFlow);

    // Subtle darkened moist riverbank soil & riparian grass
    surf *= mix(1.0, 0.78, riverBank * 0.72);

    if (uStyleMode == 1) {
      // PARCHMENT: Aged vellum + delicate watercolor wash + engraved copperplate hatching + stippled trees!
      vec3 vellum = vec3(0.89, 0.82, 0.67) + (nSample.b - 0.5) * 0.07 + (grit - 0.5) * 0.035;
      vec3 wash = mix(vellum, surf * vec3(1.06, 1.00, 0.86), 0.42);
      float treeStipple = smoothstep(0.35, 0.72, veg) * smoothstep(0.45, 0.85, canopy) * (1.0 - smoothstep(0.28, 0.50, alt));
      wash = mix(wash, vec3(0.24, 0.30, 0.18), treeStipple * 0.42);
      float shadowSide = clamp(1.0 - ndl * 1.15, 0.0, 1.0);
      float ridgeHatch = smoothstep(0.16, 0.48, slope) * smoothstep(0.25, 0.80, shadowSide) * smoothstep(0.30, 0.72, hatch);
      float ridgeLine  = smoothstep(0.34, 0.65, slope) * smoothstep(0.45, 0.85, crag);
      wash = mix(wash, vec3(0.22, 0.15, 0.09), clamp(ridgeHatch * 0.62 + ridgeLine * 0.34, 0.0, 0.80));
      float shoreInk = 1.0 - smoothstep(0.50, 0.516, coastDist);
      wash = mix(wash, vec3(0.20, 0.14, 0.08), shoreInk * 0.72);
      wash = mix(wash, riverCol, riverMask * 0.86);
      landCol = wash * mix(0.75, 1.08, wrapLight * ao * totalShadow);
    } else if (uStyleMode == 4) {
      // CHINESE CULTIVATION SCROLL (青绿山水 — Qinglü Shanshui Mineral Landscape!)
      vec3 silk      = vec3(0.90, 0.85, 0.73) + (hatch - 0.5) * 0.03;
      vec3 ochre     = mix(vec3(0.76, 0.60, 0.36), vec3(0.84, 0.71, 0.46), grit);
      vec3 malachite = mix(vec3(0.14, 0.46, 0.38), vec3(0.28, 0.62, 0.49), crag * 0.6 + canopy * 0.4);
      vec3 azurite   = mix(vec3(0.10, 0.28, 0.42), vec3(0.18, 0.44, 0.58), crag);
      vec3 goldCrest = vec3(0.88, 0.74, 0.42);

#ifdef ATLAS_BAKED
      vec3 pigment = mineral.rgb + (grit-.5)*.10 + (crag-.5)*.08;
#else
      vec3 pigment = mix(silk, ochre, smoothstep(0.0, 0.14, alt + (grit - 0.5) * 0.05));
      pigment = mix(pigment, malachite, smoothstep(0.08, 0.34, alt + veg * 0.14));
      pigment = mix(pigment, azurite, smoothstep(0.36, 0.68, alt + (crag - 0.4) * 0.12));
#endif
      pigment = mix(pigment, goldCrest, smoothstep(0.72, 0.94, alt) * ndl * 0.42);

      float taidian = smoothstep(0.32, 0.68, veg) * smoothstep(0.54, 0.90, canopy) * (1.0 - smoothstep(0.42, 0.68, alt));
      pigment = mix(pigment, vec3(0.07, 0.17, 0.14), taidian * 0.60);

      float cunfa = smoothstep(0.20, 0.52, slope) * smoothstep(0.32, 0.78, crag) * smoothstep(0.15, 0.85, 1.0 - ndl + hatch * 0.38);
      // Mineral washes follow the slope. Project the brush across the
      // vertical face as well as the ground to avoid stretching a single
      // texel from a summit to the valley floor.
      float nearInk = smoothstep(0.19,0.67,uZoom);
      float cliff = smoothstep(0.065,0.41,macroSlope);
      float high = smoothstep(0.32,0.61,alt);
      float dryness = (1.0-smoothstep(0.12,0.36,moisture+0.07*(grit-0.5)))*smoothstep(0.2,0.4,temp);
      float exposure = clamp(dot(N,L)*0.54+0.46,0.,1.);
      vec2 faceUV = vec2((vUv.x*0.81 + vUv.y*0.59)*20.0,
                          (vUv.y*0.81 - vUv.x*0.59)*5.0 + alt*0.79);
#ifdef ATLAS_LOW
      vec4 brush = detFine;
#else
      vec4 brush = texture(uDetailTex,faceUV);
#endif
      float fissure = smoothstep(0.13,0.40,brush.r*0.67+crag*0.33);
      float ledge = smoothstep(0.55,0.77,brush.r*0.7+crag*0.3);
      float vein = (brush.a-0.5)*0.15 + (grit-0.5)*0.26;
      vec3 limestone = mix(vec3(0.17,0.26,0.29),vec3(0.80,0.75,0.58),exposure);
      vec3 shale = mix(vec3(0.11,0.19,0.25),vec3(0.52,0.62,0.62),exposure);
      vec3 sandstone = mix(vec3(0.35,0.21,0.18),vec3(0.86,0.57,0.34),exposure);
      vec3 stone = mix(mix(limestone,shale,high),sandstone,dryness);
      stone *= 0.63+0.28*fissure+0.26*ledge+vein;
      float moss = smoothstep(0.30,0.67,canopy+0.23*veg)*(1.0-high)*(1.0-dryness);
      stone = mix(stone,malachite*0.57,moss*0.84);
      // Wind-eroded ochre basins, forest duff, and cool reflected sky
      // on broken snow. Keep the steepest exposed ribs bare.
      vec3 sand = mix(vec3(0.70,0.49,0.30),vec3(0.94,0.81,0.54),grit+0.14*(brush.a-0.5));
      pigment = mix(pigment,sand,dryness*0.9);
      float grove = smoothstep(0.4,0.88,veg+0.4*(canopy-0.3))*(1.0-high);
      pigment = mix(pigment,vec3(0.11,0.26,0.21)+vec3(0.21,0.30,0.1)*canopy,grove*0.73);
      pigment = mix(pigment,stone,max(cliff,high*0.76)*(0.58+nearInk*0.38));
      float snowLine = alt + (0.32-temp)*0.28 + (brush.r-0.48)*0.19
                       + (crag-0.5)*0.14 - macroSlope*0.32;
      vec3 snow = mix(vec3(0.44,0.63,0.73),vec3(1.0,0.98,0.87),exposure);
      pigment = mix(pigment,snow+vein*0.46,smoothstep(0.58,0.73,snowLine));
      float shoreInk = 1.0 - smoothstep(0.50, 0.518, coastDist);
      pigment = mix(pigment,vec3(0.09,0.16,0.17),clamp(cunfa*0.65 + shoreInk*0.48,0.0,0.82));
      float strand = (1.0-smoothstep(0.001,0.035,alt+0.012*(grit-0.5)))*nearInk;
      pigment = mix(pigment, mix(vec3(0.86,0.75,0.53),vec3(0.50,0.50,0.38),cliff),strand*0.86);

#ifdef ATLAS_BAKED
      float mistN = vapour.r;
#else
      float mistN = texture(uNoiseTex, vUv * 2.2 + uWindOffset * 0.55).r;
#endif
      float valleyCloud = (1.0 - smoothstep(0.04, 0.34, alt)) * smoothstep(0.46, 0.80, mistN) * clamp(uCloudDensity * 1.15, 0.0, 1.0);
      // Mist pools below the cloud deck. Leave the bright crests bare,
      // with broken horizontal ribbons where the veil touches the rocks.
      float belt = 1.-smoothstep(.012,.091,abs(alt-.26-.21*(mistN-.5)-.055*(nSample.g-.5)));
      float wisp = belt*smoothstep(.41,.73,mistN+.14*(hatch-.5))*uCloudDensity;
      vec3 silkMist = mix(vec3(.89,.94,.87),vec3(1.,.78,.61),uGoldenFactor);
      pigment = mix(pigment,silkMist,.46*valleyCloud+.38*wisp);
      // Pigment gathers in the clefts. A pale edge on the sunward side
      // follows the grain of the cliff rather than a screen-space outline.
      float rib = smoothstep(.43,.64,brush.r+.28*(hatch-.5));
      float stroke = cliff*nearInk*(1.-smoothstep(.58,.76,snowLine))*(1.-wisp);
      pigment += stroke*vec3(.18,.155,.13)*(rib*(.64+.69*exposure)-.59);

      // Gravel at the margins, teal pools and short white strokes where
      // the river crosses a ledge. Reuse the terrain and brush samples.
      // Broken rims of silt with a mossy landward edge. The broad bed
      // is still in the coarse terrain channel when a flow map is bound.
#ifdef ATLAS_FLOW_TEXTURE
      float bed = max(tData.a*.39,river);
#else
      float bed = river;
#endif
      if (bed>.015) {
        float shoal = smoothstep(.02,.49,bed*(1.+.62*(grit-.5)))*(1.-riverMask);
        float reeds = smoothstep(.45,.69,canopy+.18*(hatch-.5));
        vec3 mud = mix(vec3(.33,.31,.22),vec3(.85,.76,.53),smoothstep(.23,.66,grit));
        vec3 bank = mix(mud,vec3(.32,.43,.20)*(.72+grit*.62),reeds*(1.-riverBank));
        pigment = mix(pigment,bank,.72*shoal);
        float riffle = smoothstep(0.68,0.94,riverFlow*0.49+grit*0.33+brush.r*0.27);
        float torrent = smoothstep(0.032,0.29,macroSlope);
        vec3 current = mix(vec3(.065,.31,.35),vec3(.33,.66,.56),shallows);
        vec4 ripple=textureLod(uBrushTex,vec2(vUv.x*31.,vUv.y*94.+riverFlow*.023),max(0.,3.8-4.2*uZoom));
        float sparkle=smoothstep(.32,.85,ripple.r*riverFlow+ripple.b*.55);
        current+=nearInk*(sparkle*vec3(.38,.41,.38)-.08*ripple.g);
        current += (grit-0.49)*0.18 + 0.045*riverFlow;
        current = mix(current,vec3(0.87,0.94,0.82),riffle*(0.27+0.59*torrent)+0.26*torrent);
        float foam = smoothstep(.46,.79,crag*.37+grit*.34+riverFlow*.29);
        current = mix(current,vec3(.88,.92,.79),foam*shallows*.71);
        pigment = mix(pigment,mud*1.12,riverBank*.91);
        // Traces of sky follow the flow vector through bends. Short pale
        // strokes collect on downhill steps and narrow to pinpoints in pools.
        vec3 gleam = mix(vec3(.74,.97,.91),vec3(1.,.62,.24),uGoldenFactor);
        gleam = mix(gleam,vec3(.48,.78,1.),uNightFactor);
        float flash = smoothstep(.73,.97,.62*riverFlow+.38*grit);
        current += gleam*(flash*(.24+.42*torrent)+riverFlow*riverFlow*.065);
        pigment = mix(pigment,current,riverMask);
      }

      landCol = pigment * mix(0.78, 1.08, wrapLight * ao * mix(0.58, 1.0, totalShadow));
    } else if (uStyleMode == 3) {
      // WAR ROOM: Dark carved slate crags + etched brass topographic contours!
      vec3 slate = mix(vec3(0.08, 0.13, 0.19), vec3(0.24, 0.32, 0.42), alt * 0.75 + crag * 0.25);
      slate = mix(slate, vec3(0.36, 0.43, 0.52), smoothstep(0.55, 0.86, alt));
      float forestTint = smoothstep(0.35, 0.72, veg) * canopy;
      slate = mix(slate, vec3(0.09, 0.19, 0.18), forestTint * 0.35);
      float contourFreq = 26.0;
      float cLine = 1.0 - smoothstep(0.0, 0.06, abs(fract(alt * contourFreq) - 0.5));
      float majorContour = 1.0 - smoothstep(0.0, 0.05, abs(fract(alt * contourFreq * 0.25) - 0.5));
      slate += vec3(0.86, 0.67, 0.30) * (cLine * 0.13 + majorContour * 0.28) * uContourStrength;
      float coastGlow = 1.0 - smoothstep(0.50, 0.524, coastDist);
      slate += vec3(0.32, 0.56, 0.78) * coastGlow * 0.38;
      slate = mix(slate, riverCol, riverMask * 0.90);
      landCol = slate * (0.50 + 0.72 * wrapLight * ao * totalShadow);
    } else {
      // SKYRIM (0) / POLITICAL (2) / ORBITAL (5): Ultra-crisp sculpted 3D terrain + wet shoreline + natural rivers!
      if (uStyleMode == 5) {
        surf = mix(surf, surf * vec3(0.84, 0.97, 1.05), 0.42);
        float cLine = 1.0 - smoothstep(0.0, 0.045, abs(fract(alt * 20.0) - 0.5));
        surf += vec3(0.18, 0.56, 0.68) * cLine * 0.14 * uContourStrength;
      }
      // Wet sand / coastal rock edge darkening right at the water's edge
      float wetShore = 1.0 - smoothstep(0.50, 0.514, coastDist);
      surf = mix(surf, surf * 0.74, wetShore * 0.48);
      surf = mix(surf, riverCol, riverMask * 0.92);

      vec3 diffuse = uSunColor * ndl * totalShadow * 1.15;
      vec3 skyFill = uAmbientColor * mix(0.52, 1.05, ao) * mix(0.82, 1.0, crag);
      vec3 H = normalize(L + V);
      float riverSpec = pow(max(0.0, dot(N, H)), 44.0) * riverMask * 0.48 * totalShadow;
      float snowSpec  = pow(max(0.0, dot(N, H)), 24.0) * smoothstep(0.55, 0.85, alt) * 0.16 * totalShadow;
      landCol = surf * (skyFill + diffuse) + uSunColor * (riverSpec + snowSpec);
    }

    // ======================== ORGANIC MULTI-ORIENTATION FARMLANDS, ROADS & WALLED CITIES ========================
    float farmMask  = uData.g * (1.0 - riverMask * 0.88) * (1.0 - smoothstep(0.10, 0.24, macroSlope));
    float roadSurf  = uData.b * (1.0 - riverMask * 0.75);
    float zoomMid   = smoothstep(0.18, 0.56, uZoom);
    float zoomClose = smoothstep(0.36, 0.80, uZoom);

    // 1. Multi-Angle Voronoi Parish Elongated Strip Farmlands (NO global 45-deg chessboard!)
    if (farmMask > 0.08 && uStyleMode != 3 && uStyleMode != 5) {
      float fm = smoothstep(0.08, 0.52, farmMask);
      if (uStyleMode == 4) {
        // Traditional Chinese terraced hillside rice paddies (梯田)
        float terrace = abs(fract(alt * 68.0 + grit * 0.35) - 0.5);
        float ridgeLine = 1.0 - smoothstep(0.0, 0.10, terrace);
        vec3 paddyCol = mix(vec3(0.45, 0.57, 0.33), vec3(0.68, 0.66, 0.38), smoothstep(0.3, 0.8, grit));
        paddyCol = mix(paddyCol, vec3(0.22, 0.34, 0.22), ridgeLine * (0.30 + 0.42 * zoomClose));
        landCol = mix(landCol, paddyCol * mix(0.84, 1.06, wrapLight * totalShadow), fm * (0.24 + 0.26 * zoomMid));
      } else {
        // Analytical Voronoi parish cell -> unique per-parish angle, irregular strip proportion & natural woodland copse breaks!
        vec2 pWarp = (nSample.rg - 0.5) * 0.012;
        vec2 parishId = voronoiParish((vUv + pWarp) * 14.0);
        float pAngle = hash21(parishId) * 3.14159;
        float pAspect = mix(2.2, 4.0, hash21(parishId + vec2(19.3, 7.1)));
        float ca = cos(pAngle);
        float sa = sin(pAngle);
        vec2 localUv = (mat2(ca, -sa, sa, ca) * (vUv + pWarp * 0.45)) * vec2(46.0, 46.0 * pAspect);
        vec2 cell = floor(localUv);
        vec2 cf = fract(localUv);
        float h = hash21(cell + parishId * 13.7);

        // Leave ~16% of parcels as untouched natural meadow/woodland copses so countryside breathes organically!
        if (h < 0.84) {
          vec3 cropCol = h < 0.28 ? vec3(0.55, 0.49, 0.24) // Golden wheat
            : h < 0.58 ? vec3(0.28, 0.42, 0.19)            // Verdant grazing pasture
            : h < 0.74 ? vec3(0.36, 0.45, 0.22)            // Spring barley / clover
            : vec3(0.41, 0.35, 0.23);                      // Tilled loam
          float hedgeX = 1.0 - smoothstep(0.02, 0.075, min(cf.x, 1.0 - cf.x));
          float hedgeY = 1.0 - smoothstep(0.04, 0.13, min(cf.y, 1.0 - cf.y));
          float hedge = clamp(max(hedgeX, hedgeY) * (0.7 + 0.4 * canopy), 0.0, 1.0);
          float furrow = sin(cf.y * 28.0) * 0.028 * zoomClose;
          cropCol = mix(cropCol + furrow, vec3(0.11, 0.20, 0.09), hedge * (0.30 + 0.50 * zoomMid));
          vec3 litCrop = uStyleMode == 1
            ? mix(vec3(0.84, 0.77, 0.58), cropCol * 1.15, 0.42)
            : cropCol * (uAmbientColor * ao + uSunColor * ndl * totalShadow * 1.06);
          landCol = mix(landCol, litCrop, fm * (0.28 + 0.36 * zoomMid));
        }
      }
    }

    // 2. Subtle Ground-Carved Earth Roadbed beneath the 3D WebGL Spline Roads!
    if (roadSurf > 0.16) {
      float rm = smoothstep(0.16, 0.62, roadSurf) * (0.18 + 0.36 * zoomMid);
      vec3 roadCol = uStyleMode == 4 ? vec3(0.68, 0.55, 0.38)
        : uStyleMode == 1 ? vec3(0.58, 0.47, 0.34)
        : uStyleMode == 3 ? vec3(0.32, 0.28, 0.20)
        : vec3(0.50, 0.44, 0.34) * (uAmbientColor + uSunColor * ndl * totalShadow);
      landCol = mix(landCol, roadCol, rm * 0.45);
    }

    // 3. Organic Multi-Lobe Walled Cities: Quantized Suburban Cottages, Per-Quarter Varied Streets & Shaded Curtain Wall!
    if (urbanCore > 0.10) {
      // Per-quarter subtle orientation variation so adjacent districts feel historically grown, not uniform tiles!
      vec2 qCell = floor(vUv * 42.0);
      float qAng = hash21(qCell) * 1.5708;
      float cq = cos(qAng);
      float sq = sin(qAng);
      vec2 warpOff = (nSample.rg - 0.5) * 0.0028;
      vec2 rotUv = mat2(cq, -sq, sq, cq) * (vUv + warpOff);

      vec2 avUv = fract(rotUv * 240.0);
      float mainAvenue = 1.0 - smoothstep(0.035, 0.085, min(min(avUv.x, 1.0 - avUv.x), min(avUv.y, 1.0 - avUv.y)));

      vec2 hUv = rotUv * vec2(680.0, 580.0);
      vec2 bCell = floor(hUv);
      vec2 bf = fract(hUv);
      float bh = hash21(bCell);
      float bh2 = hash21(bCell + vec2(37.2, 91.7));

      // Quantized detached cottages & green gardens in suburban outskirts (zero blurry or circular cookie-cutter blobs!)
      float isInnerWalled = smoothstep(0.46, 0.54, urbanCore);
      float padSuburb = mix(0.20, 0.06, isInnerWalled);
      float houseLot = step(padSuburb, bf.x) * step(padSuburb, 1.0 - bf.x) * step(padSuburb, bf.y) * step(padSuburb, 1.0 - bf.y);
      float suburbHouse = smoothstep(0.14, 0.21, urbanCore + (bh - 0.50) * 0.34) * houseLot * (1.0 - mainAvenue * 0.65);
      float uMask = mix(suburbHouse, 1.0, isInnerWalled);

      float alley = 1.0 - smoothstep(0.08, 0.18, min(min(bf.x, 1.0 - bf.x), min(bf.y, 1.0 - bf.y)));
      float isPlaza = smoothstep(0.76, 0.90, urbanCore) * (1.0 - smoothstep(0.16, 0.40, length(avUv - 0.5)));
      float street = clamp(mainAvenue * 0.95 + alley * 0.72 + isPlaza * 0.85, 0.0, 1.0);

      // 3D sunlit vs shadowed pitched roof ridge shading + varied building tones
      float pitchCoord = bh2 > 0.5 ? bf.x : bf.y;
      float roofShade = mix(0.70, 1.22, smoothstep(0.38, 0.62, pitchCoord));

      // World-space shaded defensive stone curtain wall & outer ditch strictly around the asymmetric inner core (urbanCore ~ 0.48..0.54)!
      float wallBand = exp(-pow((urbanCore - 0.51) * 34.0, 2.0));
      float wallShadow = exp(-pow((urbanCore - 0.465) * 42.0, 2.0));

      vec3 roofCol;
      vec3 streetCol;
      vec3 wallCol;
      if (uStyleMode == 4) {
        roofCol = (bh > 0.78 && urbanCore > 0.56) ? vec3(0.74, 0.24, 0.18) : mix(vec3(0.24, 0.28, 0.30), vec3(0.40, 0.43, 0.41), bh);
        streetCol = vec3(0.76, 0.70, 0.56);
        wallCol = vec3(0.28, 0.25, 0.22);
      } else if (uStyleMode == 1) {
        roofCol = mix(vec3(0.60, 0.34, 0.22), vec3(0.46, 0.33, 0.24), bh);
        streetCol = vec3(0.84, 0.76, 0.60);
        wallCol = vec3(0.32, 0.24, 0.16);
      } else if (uStyleMode == 3 || uStyleMode == 5) {
        roofCol = mix(vec3(0.24, 0.32, 0.42), vec3(0.56, 0.48, 0.30), bh);
        streetCol = vec3(0.10, 0.14, 0.20);
        wallCol = vec3(0.78, 0.64, 0.36);
      } else {
        roofCol = bh < 0.44 ? vec3(0.62, 0.33, 0.21)
          : bh < 0.76 ? vec3(0.51, 0.44, 0.34)
          : vec3(0.34, 0.39, 0.45);
        streetCol = vec3(0.65, 0.59, 0.48);
        wallCol = vec3(0.78, 0.74, 0.65);
      }
      roofCol *= mix(1.0, roofShade, zoomClose);

      // Reveal major cities & market towns gently from orbit, sharpening into individual cottages & streets on zoom!
      float tierVis = urbanCore > 0.46 ? mix(0.50, 0.98, zoomMid) : mix(0.22, 0.94, smoothstep(0.14, 0.52, uZoom));
      vec3 cityFar = mix(roofCol, streetCol, 0.34);
      vec3 cityNear = mix(roofCol, streetCol, street * mix(0.30, 0.86, isInnerWalled));
      vec3 cityCol = mix(cityFar, cityNear, smoothstep(0.16, 0.54, uZoom));

      // Apply shaded outer curtain-wall rampart & moat shadow
      cityCol = mix(cityCol, cityCol * 0.52, wallShadow * (0.35 + 0.45 * zoomClose));
      cityCol = mix(cityCol, wallCol * 1.06, wallBand * (0.48 + 0.48 * zoomClose));

      vec3 litCity = (uStyleMode == 1 || uStyleMode == 4)
        ? cityCol * mix(0.82, 1.08, wrapLight * totalShadow)
        : cityCol * (uAmbientColor * 1.12 + uSunColor * ndl * totalShadow * 1.16);
      landCol = mix(landCol, litCity, uMask * tierVis);
    }

    // 4. Zoom-Revealed Fine Topographic Elevation Contours (invisible from orbit, crisp relief reading up close!)
    if (uZoom > 0.46 && uStyleMode != 3) {
      float cVis = smoothstep(0.46, 0.86, uZoom) * smoothstep(0.08, 0.45, slope);
      float fineC = 1.0 - smoothstep(0.0, 0.06, abs(fract(alt * 34.0) - 0.5));
      vec3 cTint = (uStyleMode == 1 || uStyleMode == 4) ? vec3(0.24, 0.18, 0.12) : vec3(0.06, 0.08, 0.10);
      landCol = mix(landCol, cTint, fineC * cVis * 0.22);
    }

    // ======================== SEPARATED FRONTIER vs COASTAL BORDERS (ZERO SALMON COAST HALO!) ========================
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

        // Land-vs-land inter-realm frontier SDF (1.0 everywhere on a single-empire coast -> ZERO salmon shoreline glow!)
        float rDist = max(0.0, realmBorderDist + (detFine.b - 0.5) * 0.015);
        float pDist = max(0.0, provBorderDist + (detFine.b - 0.5) * 0.014);
        float fwR = max(fwidth(rDist), 0.007);
        float fwP = max(fwidth(pDist), 0.010);

        float frontierBevel = (1.0 - smoothstep(0.025, 0.28, rDist));
        // Subtle sovereign coastal ribbon ONLY in bold Political/Diplomacy modes (never garish on Relief + Borders!)
        float coastBevel = (1.0 - smoothstep(0.50, 0.545, coastDist)) * (uMapMode == 0 ? 0.14 : 0.34);

        float interiorFill = fillAlpha * (uMapMode == 0 ? 0.22 : 0.72);
        float bevelBoost = uMapMode == 0 ? 0.42 : 0.24;
        float combinedFill = clamp(interiorFill + frontierBevel * bevelBoost + coastBevel * 0.32, 0.0, 0.76);
        // Let zoomed-in cities & farmlands shine naturally without heavy political color wash
        combinedFill *= mix(1.0, 0.38, smoothstep(0.16, 0.52, urbanCore) * zoomMid);

        vec3 shadedFill = fillCol * mix(0.50, 1.22, clamp(wrapLight * ao * totalShadow, 0.0, 1.0));
        landCol = mix(landCol, shadedFill, combinedFill * uBorderOpacity);

        // Delicate dashed internal subdivision lines
        float provLine = 1.0 - smoothstep(0.02, 0.02 + fwP * 1.35, pDist);
        float provDash = smoothstep(0.32, 0.55, fract((vUv.x - vUv.y) * 140.0));
        vec3 provCol = (uStyleMode == 1 || uStyleMode == 4) ? vec3(0.24, 0.18, 0.12) : vec3(0.05, 0.08, 0.12);
        landCol = mix(landCol, provCol, provLine * (0.12 + 0.14 * provDash) * uBorderOpacity);

        // Razor-sharp land-vs-land territorial frontier stroke (slimmer hand-inked nib on Parchment!)
        float lineEdge = uStyleMode == 1 ? 0.018 : 0.024;
        float outerLine = 1.0 - smoothstep(lineEdge, lineEdge + fwR * (uStyleMode == 1 ? 1.6 : 2.0), rDist);
        vec3 borderInk = uStyleMode == 3 ? mix(fillCol * 1.4, vec3(0.94, 0.78, 0.42), 0.48)
          : uStyleMode == 4 ? vec3(0.73, 0.19, 0.14)
          : uStyleMode == 5 ? mix(fillCol * 1.4, vec3(0.38, 0.90, 1.00), 0.38)
          : uStyleMode == 1 ? mix(fillCol * 0.42, vec3(0.22, 0.15, 0.09), 0.55)
          : mix(fillCol * 0.28, vec3(0.06, 0.05, 0.04), 0.66);
        landCol = mix(landCol, borderInk, outerLine * (uStyleMode == 1 ? 0.80 : 0.94) * uBorderOpacity);

        // Explicit war frontline highlight ONLY where two realms were explicitly declared at war
        if (warMask > 0.12) {
          float pulse = 0.68 + 0.32 * sin(uTime * 3.4 + (vUv.x + vUv.y) * 32.0);
          landCol = mix(landCol, vec3(0.90, 0.20, 0.16), warMask * outerLine * 0.88 * pulse);
        }

        if (uSelectedRealm > 0.001 && abs(realmId - uSelectedRealm) < 0.002) {
          landCol += fillCol * (frontierBevel * 0.16 + coastBevel * 0.12) + vec3(0.22, 0.18, 0.09) * outerLine * 0.45;
        }
        if (uSelectedProv > 0.001 && abs(provId - uSelectedProv) < 0.002) {
          landCol = mix(landCol, vec3(1.0, 0.93, 0.72), 0.16 + provLine * 0.42);
        }
        if (uHoveredProv > 0.001 && abs(provId - uHoveredProv) < 0.002) {
          landCol = mix(landCol, vec3(1.0, 0.96, 0.84), 0.11 + provLine * 0.26);
        }
      }
    }

    // Wash the pigment before city lights, shroud and selection overlays.
    if (uStyleMode == 4 && uMapMode == 1) {
      vec3 gold = mix(vec3(.67,.61,.77),vec3(1.42,.96,.58),wrapLight*totalShadow);
      landCol += vec3(.14,.059,.013)*uGoldenFactor*smoothstep(.47,.86,wrapLight)*totalShadow;
      landCol *= mix(vec3(1.),gold,uGoldenFactor);
      vec3 ink = landCol * vec3(0.24,0.36,0.56) + vec3(0.012,0.042,0.08);
      landCol = mix(landCol, ink, uNightFactor);
    }

    // ======================== TWINKLING LANTERN-LIT NIGHT CITY CONSTELLATIONS ========================
    if (cityHeat > 0.05 && uCityLightBoost > 0.04) {
      float nightGlow = mix(0.10, 1.48, uNightFactor);
      float lanternCluster = smoothstep(0.32, 0.82, detFine.g) * 0.72 + 0.28;
      float flicker = 0.92 + 0.08 * sin(uTime * 3.5 + vUv.x * 190.0 + vUv.y * 230.0);
      landCol += vec3(1.0, 0.74, 0.32) * pow(cityHeat, 1.35) * lanternCluster * flicker * nightGlow * uCityLightBoost * 0.82;
    }
  }

  // Smooth anti-aliased ocean-to-land transition (eliminates jagged pixel coastal edges at any zoom!)
  vec3 baseCol = mix(oceanCol, landCol, landMix);

  // Four Seasons pigment wash, before the observer's veil.
  if(uStyleMode==4 && uMapMode==1 && dot(uSeason,vec4(1.))>0.){
      // A sunlit meadow between rocky, blue-green ridges.
      float field=landMix*(uStyleMode==4?1.:0.)*smoothstep(.026,.085,alt)*(1.-smoothstep(.17,.35,alt))*(1.-smoothstep(.15,.43,macroSlope))*(1.-smoothstep(.05,.45,river));
      vec3 grass=mix(vec3(.19,.35,.21),vec3(.73,.73,.38),smoothstep(.27,.75,grit*.56+canopy*.44));
      vec3 tint=mix(vec3(1.),vec3(1.,.74,.61),uGoldenFactor);
      tint=mix(tint,vec3(.25,.39,.61),uNightFactor);
      field*=smoothstep(.15,.43,moisture)*(1.-smoothstep(.55,.95,veg)*.75);
      baseCol=mix(baseCol,tint*grass*(.58+.46*wrapLight)*(.75+.25*totalShadow),field*(.18+.59*smoothstep(.38,.81,uZoom)));
      {
        // Pigment breaks over the timberline. Only low, moist ground
        // flowers. Frost first settles on high ledges, leaving channels open.
        float dry=1.-smoothstep(.15,.43,moisture);
        float verdure=smoothstep(.28,.78,veg+.2*(canopy-.5))*(1.-smoothstep(.31,.61,alt))*(1.-dry);
        float bloom=uSeason.x*verdure*smoothstep(.48,.77,canopy+.16*(grit-.5));
        float autumn=uSeason.z*smoothstep(.12,.79,veg+.22*(grit-.5));
        float winter=smoothstep(.25,.97,uSeason.w+alt*.43-.94*temp+.27*(crag-.5));
        float dryLand=landMix*(1.-smoothstep(.05,.46,river));
        vec3 bankInk=mix(vec3(.74,.26,.115),vec3(.99,.74,.24),canopy);
        vec3 foliage=mix(baseCol,tint*vec3(.14,.46,.29),uSeason.y*verdure*.37);
        foliage=mix(foliage,tint*vec3(1.,.69,.62),bloom*.51);
        foliage=mix(foliage,tint*bankInk*(.63+.39*wrapLight),autumn*.55);
        foliage=mix(foliage,tint*vec3(.87,.94,.97)*(.57+.43*wrapLight),winter*(.78-.57*macroSlope)*(.79+.32*grit));
        baseCol=mix(baseCol,foliage,dryLand);
        // Broken ribbons of dry grass on the valley floor give way to
        // vertical ink strokes on steep faces. Mips dissolve both into
        // the wider wash independently as the footprint grows.
        float rock=smoothstep(.07,.38,macroSlope);
        vec2 page=vUv+vec2(.0011,-.0017)*(detCoarse.br-.5);
        vec2 wall=vec2(vUv.x*.56+vUv.y*.74,alt*.061+vUv.y*.36-vUv.x*.40);
        vec4 strokes=texture(uBrushTex,page*17.2);
#ifdef ATLAS_LOW
        vec4 reeds=texture(uBrushTex,vUv*129.);
#else
        vec4 ledges=texture(uBrushTex,wall.yx*31.);
        strokes=mix(strokes,ledges,rock);
        vec4 reeds=texture(uBrushTex,vUv*129.);
#endif
        float loam=smoothstep(.29,.72,grit*.54+crag*.25+strokes.r*.41);
        float clearing=(1.-rock)*(1.-smoothstep(.26,.55,alt))*(1.-winter);
        vec3 meadow=mix(vec3(.20,.29,.19),vec3(.69,.66,.35),loam);
        meadow=mix(meadow,vec3(.21,.41,.32),verdure*(1.-loam));
        vec3 wash=mix(baseCol,tint*meadow,clearing*(.24+.21*loam)*(.92-.38*autumn));
        vec4 fibre=strokes*.69+reeds*.62;
        float bristle=fibre.b*.79-fibre.g*.68;
        wash*=1.+(.21-fibre.r)*.36+bristle*.47;
        wash+=tint*(vec3(.29,.24,.13)*max(bristle,0.)+vec3((reeds.a-.5)*.084));
        baseCol=mix(baseCol,wash,dryLand*smoothstep(.04,.41,uZoom));
        vec2 siteUV=(vUv*2.-1.-uSite.xy)*uSite.z+.5;
        if(uSite.z>0. && all(lessThan(abs(siteUV-.5),vec2(.5)))) {
          // A single cached local wash. Red is occlusion, green ochre
          // pigment, blue lamplight. Capture texture grain in world space.
          vec3 paper=texture(uDetailTex,vUv*163.).rgb;
          vec3 marks=texture(uGroundWash,siteUV+(paper.rg-.5)*.002).rgb;
          float falloff=1.-smoothstep(.39,.485,length(siteUV-.5));
          float dry=falloff*(1.-smoothstep(.09,.40,river));
          vec3 soil=mix(vec3(.48,.38,.26),vec3(.89,.76,.53),paper.b);
          soil*=.96+.16*(reeds.a-.5)+.28*(.18-reeds.r);
          soil=mix(soil,vec3(.42,.37,.31),.48*smoothstep(.39,.8,reeds.g));
          float setts=smoothstep(.88,.985,marks.g);
          soil=mix(soil,vec3(.63,.59,.51)*(.78+.46*paper.b),setts*.84);
          baseCol=mix(baseCol,soil*tint,dry*smoothstep(.055,.91,marks.g));
          baseCol*=1.+dry*((paper.r-.5)*.22-.63*marks.r);
          baseCol+=dry*tint*(reeds.b-reeds.g)*vec3(.18,.21,.115)*(1.-marks.g);
          baseCol+=vec3(.98,.52,.12)*marks.b*dry*uNightFactor;
        }
      }
  }

  // ======================== NOISE-FEATHERED ORGANIC FOG OF WAR (ALLSIM DISCOVERY SHROUD) ========================
  if (uFogEnabled > 0.5 && uFogEnabled < 1.5) {
    float fogNoise = texture(uNoiseTex, vUv * 2.4 + uWindOffset * 0.45).r;
    float fogFine  = texture(uNoiseTex, vUv * 6.2 - uWindOffset * 0.25).g;
    float warpedFog = clamp(fogVis + (fogNoise - 0.5) * 0.22 + (fogFine - 0.5) * 0.10, 0.0, 1.0);
    float shroud = 1.0 - smoothstep(0.14, 0.66, warpedFog);
    float rumored = smoothstep(0.14, 0.52, warpedFog) * (1.0 - smoothstep(0.52, 0.86, warpedFog));
    float luma = dot(baseCol, vec3(0.299, 0.587, 0.114));
    vec3 sepiaMuted = vec3(luma) * (uStyleMode == 1 || uStyleMode == 4 ? vec3(0.95, 0.88, 0.74) : vec3(0.55, 0.62, 0.72));
    baseCol = mix(baseCol, sepiaMuted, rumored * 0.58);
    vec3 terraIncognita = uStyleMode == 1 ? vec3(0.75, 0.70, 0.58)
      : uStyleMode == 4 ? vec3(0.86, 0.82, 0.72)
      : vec3(0.04, 0.07, 0.11);
    baseCol = mix(baseCol, terraIncognita + (fogNoise - 0.5) * 0.07 + (fogFine - 0.5) * 0.03, shroud * 0.94);
  }

  // ======================== AERIAL PERSPECTIVE & DAWN/GOLDEN HOUR MIE SUN-RIM ========================
  float camDist = length(uCameraPos - vWorldPos);
  float heightFactor = 1.0 - clamp(vWorldPos.y * 2.4, 0.0, 0.65);
  float haze = smoothstep(1.85, 4.4, camDist) * 0.44 * heightFactor;
  vec3 hazeCol = mix(uFogColor, uSkyHorizon, 0.45);
  // Subtle forward-scattered atmospheric sun glow during Dawn & Golden Hour!
  float mie = pow(max(0.0, dot(-V, L)), 4.0) * (1.0 - uPaperGrain * 0.75) * (1.0 - uNightFactor * 0.8);
  hazeCol += uSunColor * mie * 0.18;
  baseCol = mix(baseCol, hazeCol, clamp(haze, 0.0, 0.72));

  // Use depth relative to the focus plane. Nest cool, translucent washes
  // between ridges without whitening the near slope or the chart view.
  if (uStyleMode == 4 && uMapMode == 1) {
    float focus = 2.55*exp2(-4.294*uZoom);
    float depth = smoothstep(.95,1.81,camDist/focus)*smoothstep(.06,.32,uZoom);
    float crest = smoothstep(.26,.64,alt)*smoothstep(.38,.87,wrapLight)*totalShadow;
    baseCol += vec3(.115,.069,.021)*crest*(.32+.68*uGoldenFactor)*(1.-uNightFactor);
    vec3 pearl = mix(vec3(.71,.81,.81),uFogColor,.35);
    pearl = mix(pearl,vec3(1.,.68,.54),uGoldenFactor*.77);
    pearl = mix(pearl,vec3(.13,.21,.33),uNightFactor);
    baseCol = mix(baseCol,pearl,depth*(.33-.18*smoothstep(.18,.67,alt)));
#ifdef ATLAS_LOW
    // Low folds drifting cloud banks into the land pass. Peaks clear the
    // cloud deck and a small aperture stays open over the camera target.
    float bank = smoothstep(.5,.71,vapour.r*.71+vapour.g*.29);
    float part = mix(1.,smoothstep(.07,.24,length(vUv-uFocusUv)),uZoom);
    baseCol = mix(baseCol,pearl+.12*(1.-uNightFactor),bank*uCloudDensity*part*.50*(1.-smoothstep(.09,.5,alt)));
#endif
  }
  if (uFogEnabled > 1.5) baseCol *= smoothstep(0.25, 0.45, fogVis);
  fragColor = vec4(baseCol, 1.0);
}
`;

// ======================== DEPTH-TESTED 3D TERRAIN-HUGGING SPLINE ROADS & SEA LANES ========================
// Physically occluded by foreground mountain peaks via WebGL2 Z-buffer + polygonOffset!
export const ROAD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aUv;
layout(location = 1) in vec2 aNormal; // Perpendicular offset direction in UV space
layout(location = 2) in vec4 aMeta;   // x=across(-1..1), y=alongUvDist, z=kind(0=road,1=pass,2=lane,3=sea,4=highlight), w=discovered(0/1)

uniform mat4 uViewProj;
uniform sampler2D uTerrainTex;
uniform float uSeaLevel;
uniform bool uGroundRoads;
uniform float uReliefScale;
uniform float uRoadScale; // Scales gracefully with camera distance

out vec2 vUv;
out vec4 vMeta;
out vec3 vWorldPos;

void main() {
  float kind = aMeta.z;
  float widthMult = kind > 3.5 ? 2.15 : kind > 2.5 ? 0.92 : kind > 1.5 ? 0.68 : kind > 0.5 ? 0.92 : 1.15;
  vec2 uv = clamp(aUv + aNormal * (uRoadScale * widthMult), 0.002, 0.998);
  vUv = uv;
  vMeta = aMeta;

  float elev = texture(uTerrainTex, uv).r;
  float alt = max(0.0, (elev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  // Sea lanes float gently over water; land roads hug displaced mountain height with minimal lift
  float wy = (kind > 2.5 && kind < 3.5)
    ? (alt > 0.0 ? pow(alt, 1.22) * uReliefScale + 0.0012 : 0.0014)
    : (alt > 0.0 ? pow(alt, 1.22) * uReliefScale + 0.0014 : 0.0012);

  // The atlas lift can visibly detach a near lane from its verge.
  // Lower the ribbon at street scale, keeping its depth bias on ridges.
  if (uGroundRoads && kind < 2.5) {
    wy -= .001235 * (1.-smoothstep(.00052,.0011,uRoadScale));
  }
  vec3 wp = vec3(uv.x * 2.0 - 1.0, wy, uv.y * 2.0 - 1.0);
  vWorldPos = wp;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

export const ROAD_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vMeta;
in vec3 vWorldPos;

uniform sampler2D uBorderTex;
uniform float uFogEnabled;
uniform bool uGroundRoads;
uniform vec3 uSite;
uniform bool uFlow;
uniform sampler2D uChannel;
uniform sampler2D uDetailTex;
uniform float uZoom;
uniform float uTime;
uniform vec4 uRoadColor;
uniform vec4 uRoadCasing;
uniform vec4 uSeaLaneColor;
uniform vec4 uHighlightColor;
uniform vec3 uFogColor;
uniform vec3 uCameraPos;

out vec4 fragColor;

void main() {
  float across = abs(vMeta.x);
  float along = vMeta.y;
  float kind = vMeta.z;
  float discovered = vMeta.w;

  // The local grade is the change in height along the centreline.
  // Cancel the cross slope using the two columns of the screen Jacobian.
  // Compute derivatives before discard and fade grain below pixel scale.
  vec2 side = vec2(dFdx(vMeta.x),dFdy(vMeta.x));
  vec2 lengthwise = vec2(dFdx(along),dFdy(along));
  vec2 rise = vec2(dFdx(vWorldPos.y),dFdy(vWorldPos.y));
  float forward = lengthwise.x*side.y-lengthwise.y*side.x;
  float up = rise.x*side.y-rise.y*side.x;
  float grade = abs(up)/max(.00000001,2.*abs(forward));
  float pixel = length(lengthwise);
  float span = length(side);
  vec3 tooth = vec3(.5);
  if (uGroundRoads) tooth = texture(uDetailTex,vUv*116.).rgb;

  float fogFade = 1.0;
  if (uFogEnabled > 0.5) {
    if (discovered < 0.5) discard;
    float fVis = texture(uBorderTex, vUv).a;
    fogFade = smoothstep(0.28, 0.66, fVis);
    if (fogFade < 0.02) discard;
  }

  // Tier-2 local country lanes appear gently as delicate tracks even from orbit so miniature towns & villages connect organically, then sharpen as you zoom closer!
  float alpha = fogFade;
  if (kind > 1.5 && kind < 2.5) {
    alpha *= mix(0.32, 0.86, smoothstep(0.08, 0.40, uZoom));
    if (alpha < 0.02) discard;
  }

  // Organic hand-worn width modulation so roads look hand-drawn/medieval rather than machine-uniform bands
  float wear = (kind > 2.5) ? 1.0 : (0.86 + 0.16 * sin(along * 210.0) * cos(along * 87.0));
  if (uGroundRoads && kind<2.5) wear += .16*(tooth.g-.5);
  float acrossWorn = across / wear;

  // Smooth anti-aliased edge + cartographic dark casing stroke
  float aa = uGroundRoads && kind<2.5 ? clamp(span*.75,.11,.84) : max(0.08, fwidth(acrossWorn) * 1.4);
  float edgeMask = 1.0 - smoothstep(1.0 - aa, 1.0, acrossWorn);
  if (edgeMask < 0.02) discard;

  vec3 col;
  if (kind > 3.5) {
    // Highlighted planned itinerary route (animated marching gold dashes!)
    float dash = smoothstep(0.28, 0.38, fract(along * 85.0 - uTime * 0.95));
    float casing = smoothstep(0.44, 0.62, acrossWorn);
    col = mix(uHighlightColor.rgb, vec3(0.05, 0.06, 0.08), casing * 0.92);
    alpha *= mix(0.35, 1.0, dash) * edgeMask;
  } else if (kind > 2.5) {
    // Maritime sea lane (crisp dotted nautical track)
    float dash = smoothstep(0.42, 0.52, fract(along * 78.0));
    col = uSeaLaneColor.rgb;
    alpha *= uSeaLaneColor.a * dash * edgeMask * clamp(0.65 + uZoom * 0.35, 0.65, 1.0);
  } else if (uGroundRoads) {
    // The local street plan takes over at the outermost fields.
    float bridge=uFlow ? smoothstep(.21,.41,textureLod(uChannel,vUv,0.).a) : 0.;
    if(uSite.z>0.) alpha *= max(bridge,smoothstep(.355,.476,length((vWorldPos.xz-uSite.xy)*uSite.z)));
    float near = 1.-smoothstep(.28,1.15,span);
    float lane = step(1.5,kind);
    float stony = smoothstep(.16,.68,grade);
    float climb = max(stony,kind>.5 && kind<1.5 ? .68 : 0.);
    float grit = tooth.b-.5;
    float verge = smoothstep(.48,.96,acrossWorn+grit*.51);
    float gravel = smoothstep(.54,.86,tooth.r*.64+tooth.g*.36);
    vec3 dust = uRoadColor.rgb * vec3(.87,.86,.82);
    vec3 edge = dust * vec3(.40,.49,.46);
    vec3 cart = mix(dust,edge,verge*(.42+.45*near));
    cart *= 1.+near*(.73*grit-.08+gravel*.28);
    // Treads have a shadow on the riser and a thin bright upper lip.
    // Frequencies are fixed in map distance through orbit and zoom.
    const float frequency = 910.;
    float t = fract(along*frequency+.16*(tooth.r-.5));
    float face = smoothstep(.08,.38,t)*(1.-smoothstep(.77,1.,t));
    float lip = 1.-smoothstep(.04,.18,abs(t-.37));
    float resolved = 1.-smoothstep(.19,.62,pixel*frequency);
    vec3 stone = dust*vec3(.82,.96,1.25);
    stone *= .96+.32*grit+resolved*(.40*face+.22*lip-.24);
    stone *= 1.-verge*.52;
    col = mix(cart,stone,climb);
    if(bridge>0.) {
      float joints=1.-smoothstep(.08,.27,abs(fract(along*4600.)-.5));
      float timber=1.-smoothstep(.10,.36,pixel*4600.);
      vec3 deck=dust*vec3(.69,.61,.58)*(1.-.41*joints*timber);
      deck=mix(deck,dust*vec3(1.,.89,.81),smoothstep(.55,.72,acrossWorn));
      col=mix(col,deck,bridge);
    }
    alpha *= edgeMask * (.96-.10*lane) * (1.-.29*verge);
  } else if (kind > 1.5) {
    // Tier-2 secondary country lane (subtle weathered dashed cart track)
    float dash = smoothstep(0.26, 0.40, fract(along * 155.0));
    float casing = smoothstep(0.44, 0.68, acrossWorn);
    col = mix(uRoadColor.rgb, uRoadCasing.rgb, casing * 0.82);
    alpha *= mix(0.20, 1.0, dash) * edgeMask * 0.86;
  } else if (kind > 0.5) {
    // Mountain pass trail (dashed imperial highway)
    float dash = smoothstep(0.24, 0.36, fract(along * 115.0));
    float casing = smoothstep(0.46, 0.68, acrossWorn);
    col = mix(uRoadColor.rgb, uRoadCasing.rgb, casing * 0.86);
    alpha *= mix(0.25, 1.0, dash) * edgeMask * clamp(0.76 + uZoom * 0.22, 0.76, 0.98);
  } else {
    // Tier-1 Imperial Highway (gilded core + dark cartographic casing!)
    float casing = smoothstep(0.48, 0.70, acrossWorn);
    col = mix(uRoadColor.rgb, uRoadCasing.rgb, casing * 0.88);
    alpha *= edgeMask * clamp(0.78 + uZoom * 0.20, 0.78, 0.98);
  }

  float camDist = length(uCameraPos - vWorldPos);
  float haze = smoothstep(1.9, 4.4, camDist) * 0.42;
  col = mix(col, uFogColor, haze);

  if (alpha < 0.015) discard;
  fragColor = vec4(col, alpha);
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
  float thresh = mix(0.76, 0.42, effectiveDensity);
  float alpha = smoothstep(thresh, thresh + 0.18, baseN);

  float elev = texture(uTerrainTex, vUv).r;
  float alt = max(0.0, (elev - uSeaLevel) / max(0.001, 1.0 - uSeaLevel));
  float peakH = alt > 0.0 ? pow(alt, 1.22) * uReliefScale : 0.0;

  float peakClear = uStyleMode == 4
    ? smoothstep(uCloudAltitude + 0.01, uCloudAltitude - 0.06, peakH)
    : smoothstep(uCloudAltitude + 0.05, uCloudAltitude - 0.03, peakH);
  alpha *= mix(uStyleMode == 4 ? 0.06 : 0.25, 1.0, peakClear);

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
  float soft = smoothstep(0.5, 0.08, d);
  float a = soft * vAlpha * uParticleOpacity;
  if (a < 0.01) discard;
  fragColor = vec4(uParticleColor, a);
}
`;

// Instanced washes. Model space is Y-up, as in buildStructure(). A negative
// red component marks a window allowed to glow by the caller.
export const INK_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 local;
layout(location=1) in vec3 paint;
layout(location=2) in vec4 root;
layout(location=3) in vec4 traits;
uniform mat4 vp;
uniform sampler2D uTerrainTex;
uniform float uSeaLevel;
uniform float uReliefScale;
uniform vec4 season;
uniform vec2 wind;
uniform float time;
uniform float night;
uniform highp int kind;
out vec3 ink;
out vec3 position;
out float lamp;
void main(){
  vec2 xz=mat2(traits.xy,-traits.y,traits.x)*local.xz;
  vec3 p=root.xyz+root.w*vec3(xz.x,local.y,xz.y);
  float variant=traits.w;
  ink=abs(paint)*traits.z;
  lamp=0.;
  if(kind==5){
    // Project the corners onto the same relief as the roots. A
    // small bias holds the shadow on the ground through shallow slopes.
    float h=texture(uTerrainTex,p.xz*.5+.5).r;
    float alt=max(0.,(h-uSeaLevel)/(1.-uSeaLevel));
    p.y=pow(alt,1.22)*uReliefScale+.000066;
  } else if(kind==1 || kind==2) {
    // Wind runs against the UV sample offset of the moving clouds.
    float phase=time*1.94-dot(root.xz,wind)*76.;
    // A slower pulse passes through a grove. Individual crowns recover
    // at slightly different rates, with the original roots pinned.
    float pulse=sin(time*1.08-dot(root.xz,wind)*128.);
    float bend=(.047+.066*sin(phase)+.018*sin(phase*2.2+variant*6.))*(1.+.14*pulse);
    p.xz+=wind*bend*root.w*smoothstep(.15,1.,local.y);
    float up=clamp(local.y,0.,1.);
    float tip=smoothstep(.2,.82,up);
    if(kind==2 && up>.12 && paint.g>=0.){
      float flower=season.x*(1.-smoothstep(.16,.39,variant));
      ink=mix(ink,vec3(1.,.64,.58)*(.51+.45*up)*(.48+.92*ink.g),flower*.88);
      ink*=1.+season.y*vec3(-.12,.025,.02);
      vec3 copper=mix(vec3(.81,.17,.07),vec3(1.,.74,.17),variant);
      ink=mix(ink,copper*(.54+.49*up)*(.41+.85*ink.g),smoothstep(.06,.98,season.z+.26*(variant-.5)));
    }
    if(paint.g>=0.) ink=mix(ink,vec3(.86,.91,.92)*(.48+ink.g*.69),season.w*tip);
  } else if(kind==3) {
    ink=mix(ink,vec3(.32,.68,.26),season.y*.55);
    ink=mix(ink,vec3(.99,.71,.21),season.z*.79);
    ink=mix(ink,vec3(.78,.83,.76),season.w*.89);
    float wave=sin(time*2.45-dot(p.xz,wind)*1850.);
    ink*=1.+length(wind)*(.038*wave+.066*max(0.,wave))*(1.-season.w);
  } else if(kind==4 && paint.g<0.){
    float breeze=sin(time*2.43-dot(p.xz,wind)*612.);
    p.xz+=wind*root.w*(.14+.24*breeze)*max(0.,local.y);
  } else if(kind==0) {
    // Hosts can flag fabric hems (negative blue) or suspended lanterns
    // (negative green). Only the free ends of the cloth catch the wind.
    if(paint.b<0.) {
      float flap=sin(time*3.86+local.x*.89-dot(root.xz,wind)*392.);
      p.xz+=wind*root.w*(.19+.23*flap);
      p.y+=length(wind)*root.w*(.04+.07*flap);
    } else if(paint.g<0.) {
      float swing=sin(time*2.57+local.x*.13-dot(root.xz,wind)*441.);
      p.xz+=wind*root.w*(.08+.15*swing);
    }
    if(paint.r<0. && variant>.35) lamp=night;
    // Raised slate and teal ridges catch the first frost. Timber and
    // low paving retain their colour through the winter.
    float slate=smoothstep(.00,.09,abs(paint.b)-abs(paint.r))*smoothstep(2.,5.,local.y);
    ink=mix(ink,vec3(.67,.78,.81)*(.69+ink.g),season.w*slate*.85);
  }
  position=vec3(xz.x,local.y,xz.y);
  gl_Position=vp*vec4(p,1.);
  ink=mix(ink,vec3(.68,.76,.72),smoothstep(.13,.88,gl_Position.w)*.55);
  ink*=mix(vec3(1.),vec3(.24,.39,.61),night);
}`;

export const INK_FS = `#version 300 es
precision highp float;
in vec3 ink;
in vec3 position;
in float lamp;
uniform highp int kind;
out vec4 color;
void main(){
  vec3 pigment=ink;
  if(kind==5){
    vec2 pad=position.xz-vec2(.26,-.17);
    float cover=1.-smoothstep(.012,.47,dot(pad,pad));
    float foot=1.-smoothstep(0.,.11,dot(position.xz,position.xz));
    color=vec4(ink,cover*.39+foot*.25);
    return;
  }
  if(kind==0){
    vec3 n=normalize(cross(dFdx(position),dFdy(position)));
    float facing=abs(dot(n,normalize(vec3(-.62,1.,.37))));
    vec3 sky=vec3(.51,.61,.68)+.13*abs(n.y);
    vec3 sun=vec3(.62,.47,.29)*(.38+.62*facing);
    float grain=fract(52.982*fract(dot(floor((position.xz+position.y*vec2(.47,.98))*2.3),vec2(.06711,.00583))));
    pigment=ink*(sky+sun)+vec3((grain-.5)*.047);
    pigment-=max(pigment-.84,0.)*.42;
    pigment=mix(pigment,vec3(1.,.78,.32),lamp);
  }
  if(kind==1 || kind==2) {
    float leaf=fract(52.982*fract(dot(floor(position.xz*93.+position.y*53.),vec2(.06711,.00583))));
    float cluster=fract(52.982*fract(dot(floor(position.xz*32.+position.y*14.),vec2(.06711,.00583))));
    pigment*=.78+.22*leaf+.22*cluster;
    pigment+=vec3(.08,.063,.029)*smoothstep(.77,1.,leaf)*cluster;
  }
  color=vec4(pigment,1.);
}`;
