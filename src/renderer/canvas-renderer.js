import { MAP_STYLES } from '../styles/themes.js';
import { clamp } from '../core/rng.js';

// Indexed by BIOMES. Cache the shaded terrain so camera motion only transforms a bitmap.
const canvasBiomes = [
  [15, 54, 80], [41, 111, 130], [178, 212, 219], [207, 183, 130],
  [101, 138, 108], [150, 162, 95], [80, 120, 78], [64, 101, 91],
  [150, 159, 138], [195, 154, 96], [49, 111, 76], [134, 128, 94],
  [136, 129, 121], [227, 233, 234], [92, 83, 80],
];

export class CanvasMapRenderer {
  constructor(canvas) {
    this.ctx = canvas.getContext('2d');
    this.raster = document.createElement('canvas');
    this.isSoftware = true;
    this.dpr = 1;
  }

  resize(w, h, dpr) {
    this.dpr = dpr;
    this.ctx.canvas.width = Math.round(w * dpr);
    this.ctx.canvas.height = Math.round(h * dpr);
  }

  setWorld(world) {
    this.world = world;
    this.highlighted = new Set();
    this.cacheKey = null;
  }

  refreshPolitical() { this.cacheKey = null; }
  refreshDiplomacy() { this.cacheKey = null; }
  refreshRoutes(routes) { this.highlighted = new Set(routes); }
  dispose() { this.world = null; }

  paintTerrain(state, style, fog) {
    const { terrain: t, geopolitics: g, fogField, blueprint } = this.world;
    const { width: w, height: h, elevation: z } = t;
    this.raster.width = w;
    this.raster.height = h;
    const ctx = this.raster.getContext('2d');
    const pixels = ctx.createImageData(w, h);
    const paper = style.uiTheme === 'parchment';
    const borders = state.showBorders && state.mapMode !== 'terrain';
    const strength = state.mapMode === 'political' ? 0.62 : 0.23;
    const water = style.waterTint.map(c => c * 255);
    for (let i = 0; i < w * h; i++) {
      const land = t.landMask[i];
      const color = canvasBiomes[t.biome[i]];
      const realm = borders && g.realmMap[i];
      const tint = realm && g.realms[realm - 1]?.rgb;
      const edge = realm && (g.realmMap[i - 1] !== realm || g.realmMap[i - w] !== realm);
      const slope = (z[i - 1] ?? z[i]) + (z[i - w] ?? z[i]) - 2 * z[i];
      const shade = land ? clamp(1 + slope * 8 * state.reliefMultiplier, 0.55, 1.38)
        : 0.88 + 0.35 * Math.exp(-t.distToLand[i] / 8);
      const visibility = !fog ? 1 : blueprint.visitedOnly
        ? clamp((fogField[i] - 0.25) * 5, 0, 1) : 0.09 + 0.91 * fogField[i];
      for (let c = 0; c < 3; c++) {
        let v = land ? color[c] : water[c] * 0.78 + color[c] * 0.22;
        if (land && paper) v = v * 0.45 + (c === 2 ? 80 : 119);
        if (tint) v = edge ? 45 : v * (1 - strength) + tint[c] * strength;
        if (land && t.riverFlux[i] > 0.12) v = canvasBiomes[1][c];
        if (g.urbanCore[i] > 0.24) v = c === 0 ? 168 : 93;
        pixels.data[4*i + c] = v * shade * visibility;
      }
      pixels.data[4*i + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
  }

  render(camera, state) {
    if (!this.world) return;
    const { ctx, dpr } = this;
    const style = MAP_STYLES[state.styleId] || MAP_STYLES.skyrim;
    const fog = state.mapMode === 'fog' || state.fogOfWar;
    const key = [style.id, state.mapMode, state.showBorders, state.reliefMultiplier, fog].join('/');
    if (this.cacheKey !== key) {
      this.paintTerrain(state, style, fog);
      this.cacheKey = key;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = fog ? '#000' : style.uiTheme === 'parchment' ? '#bcbba6' : '#102535';
    ctx.fillRect(0, 0, camera.width, camera.height);
    const origin = camera.projectWorldToScreen(-1, 0, -1);
    const east = camera.projectWorldToScreen(1, 0, -1);
    const south = camera.projectWorldToScreen(-1, 0, 1);
    const size = Math.hypot(east.x - origin.x, east.y - origin.y);
    ctx.transform(east.x-origin.x, east.y-origin.y, south.x-origin.x, south.y-origin.y, origin.x, origin.y);
    ctx.drawImage(this.raster, 0, 0, 1, 1);
    if (!state.showRoutes) return;
    const { terrain, fogField, geopolitics } = this.world;
    for (const route of geopolitics.routes) {
      if (fog && route.discovered === false) continue;
      ctx.beginPath();
      let moving = false;
      for (const { x, y } of route.points) {
        const i = Math.round(y * (terrain.height - 1)) * terrain.width + Math.round(x * (terrain.width - 1));
        if (fog && fogField[i] < 0.45) { moving = false; continue; }
        if (moving) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
        moving = true;
      }
      ctx.strokeStyle = this.highlighted.has(route) ? '#ffd865'
        : route.kind === 'sea' ? style.overlay.seaLaneColor : style.overlay.roadColor;
      ctx.lineWidth = (route.tier === 2 ? 1 : 1.8) / size;
      ctx.setLineDash(route.kind === 'sea' ? [5 / size, 4 / size] : []);
      ctx.stroke();
    }
  }
}
