// High-DPI 2D Cartographic Vector & Typography Overlay synchronized frame-by-frame with 3D Camera!
// Renders curved Empire names, LOD-culled settlement emblems, 3D terrain-hugging roads & sea lanes,
// moving trade caravans, diplomatic relation arcs, route planner highlights, and AllSim player beacon.

import { MAP_STYLES } from '../styles/themes.js';
import { clamp } from '../core/rng.js';

export function formatTravelTime(minutes) {
  if (minutes === null || minutes === undefined) return '—';
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = minutes / 60;
  if (h < 24) return `${h >= 10 ? Math.round(h) : h.toFixed(1)} h`;
  const d = h / 24;
  return `${d >= 10 ? Math.round(d) : d.toFixed(1)} d`;
}

function drawVermilionSealChop(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  const hs = size * 0.5;
  // Carved cinnabar red square chop (朱砂印章)
  ctx.fillStyle = '#b93225';
  ctx.strokeStyle = '#7c1d14';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.roundRect(-hs, -hs, size, size, 1.8);
  ctx.fill();
  ctx.stroke();

  // Inner carved ivory border
  const ins = hs * 0.76;
  ctx.strokeStyle = 'rgba(248, 240, 222, 0.88)';
  ctx.lineWidth = 0.9;
  ctx.strokeRect(-ins, -ins, ins * 2, ins * 2);

  // Stylized geometric seal-script (篆书) stroke motif — crisp vector, zero font dependency
  const g = ins * 0.62;
  ctx.beginPath();
  ctx.moveTo(0, -g);
  ctx.lineTo(0, g);
  ctx.moveTo(-g, -g * 0.36);
  ctx.lineTo(g, -g * 0.36);
  ctx.moveTo(-g * 0.72, g * 0.34);
  ctx.lineTo(g * 0.72, g * 0.34);
  ctx.moveTo(-g * 0.65, -g * 0.36);
  ctx.lineTo(-g * 0.65, g * 0.78);
  ctx.moveTo(g * 0.65, -g * 0.36);
  ctx.lineTo(g * 0.65, g * 0.78);
  ctx.stroke();
  ctx.restore();
}

function drawChinesePagodaEmblem(ctx, r, isCapital) {
  // Traditional upturned-eave cultivation pavilion / mountain gate silhouette
  ctx.fillStyle = isCapital ? '#b93225' : '#1b2726';
  ctx.strokeStyle = '#f6efe0';
  ctx.lineWidth = 1.1;

  // Spire finial
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.48);
  ctx.lineTo(0, -r * 1.05);
  ctx.stroke();

  // Upper upturned eave tier
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.15);
  ctx.quadraticCurveTo(r * 0.45, -r * 0.65, r * 0.95, -r * 0.62);
  ctx.lineTo(r * 0.58, -r * 0.32);
  ctx.lineTo(-r * 0.58, -r * 0.32);
  ctx.lineTo(-r * 0.95, -r * 0.62);
  ctx.quadraticCurveTo(-r * 0.45, -r * 0.65, 0, -r * 1.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Lower upturned eave tier
  ctx.beginPath();
  ctx.moveTo(-r * 0.68, -r * 0.28);
  ctx.lineTo(r * 0.68, -r * 0.28);
  ctx.quadraticCurveTo(r * 0.96, -r * 0.02, r * 1.24, 0.02);
  ctx.lineTo(r * 0.80, r * 0.30);
  ctx.lineTo(r * 0.80, r * 0.78);
  ctx.lineTo(-r * 0.80, r * 0.78);
  ctx.lineTo(-r * 0.80, r * 0.30);
  ctx.lineTo(-r * 1.24, 0.02);
  ctx.quadraticCurveTo(-r * 0.96, -r * 0.02, -r * 0.68, -r * 0.28);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Base stone platform
  ctx.fillStyle = '#e7d7b0';
  ctx.fillRect(-r * 0.92, r * 0.78, r * 1.84, r * 0.26);
}

function drawCurvedEmpireLabel(ctx, text, pts, styleOverlay, fontSize, alpha, isSelected, isChineseScroll = false) {
  if (!text || pts.length < 2 || alpha <= 0.03) return;
  const upper = text.toUpperCase();

  // Compute total screen arc length along projected points
  const segLen = [0];
  let totalLen = 0;
  for (let i = 1; i < pts.length; i++) {
    totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    segLen.push(totalLen);
  }
  if (totalLen < 28) return;

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.font = `700 ${Math.round(fontSize)}px ${styleOverlay.empireFont.includes('Barlow') ? '"Barlow Condensed", sans-serif' : '"Cinzel", Georgia, serif'}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Measure tracked text width
  const chars = [...upper];
  const tracking = clamp(fontSize * 0.16, 1.5, 5.5);
  const widths = chars.map((ch) => ctx.measureText(ch).width + tracking);
  const textSpan = widths.reduce((a, b) => a + b, 0);

  // Shrink slightly if wider than empire axis
  const fitScale = textSpan > totalLen * 1.12 ? (totalLen * 1.12) / textSpan : 1.0;
  const effSize = Math.max(9, fontSize * fitScale);
  ctx.font = `700 ${Math.round(effSize)}px ${styleOverlay.empireFont.includes('Barlow') ? '"Barlow Condensed", sans-serif' : '"Cinzel", Georgia, serif'}`;

  const scaledWidths = chars.map((ch) => ctx.measureText(ch).width + tracking * fitScale);
  const scaledTotal = scaledWidths.reduce((a, b) => a + b, 0);
  let cursor = (totalLen - scaledTotal) * 0.5;

  const sampleAt = (dist) => {
    const d = clamp(dist, 0, totalLen);
    let idx = 0;
    while (idx < segLen.length - 2 && segLen[idx + 1] < d) idx++;
    const span = Math.max(1e-4, segLen[idx + 1] - segLen[idx]);
    const t = clamp((d - segLen[idx]) / span, 0, 1);
    const a = pts[idx];
    const b = pts[idx + 1];
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      angle: Math.atan2(b.y - a.y, b.x - a.x),
    };
  };

  // In Chinese Cultivation Scroll style, stamp a carved vermilion seal chop before the sect/dynasty name!
  if (isChineseScroll) {
    const sealPos = sampleAt(Math.max(0, cursor - effSize * 0.92));
    drawVermilionSealChop(ctx, sealPos.x, sealPos.y, clamp(effSize * 0.95, 11, 17));
  }

  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(2.6, effSize * 0.24);
  ctx.strokeStyle = styleOverlay.labelStroke;
  ctx.fillStyle = isSelected ? styleOverlay.accentGold : styleOverlay.labelColor;

  for (let i = 0; i < chars.length; i++) {
    const half = scaledWidths[i] * 0.5;
    const pos = sampleAt(cursor + half);
    cursor += scaledWidths[i];
    ctx.save();
    ctx.translate(pos.x, pos.y);
    ctx.rotate(pos.angle);
    ctx.strokeText(chars[i], 0, 0);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function drawSettlementEmblem(ctx, sx, sy, s, realmColor, overlay, scale, isSelected, isHovered, elapsedSec, isChineseScroll = false) {
  ctx.save();
  ctx.translate(sx, sy);

  const isRumored = s.discovery === 'known';
  const r = (s.kind === 'capital' ? 7.2 : s.kind === 'city' ? 5.6 : s.kind === 'fortress' || s.kind === 'port' || s.kind === 'sanctuary' ? 5.5 : 4.4) * scale;

  // Pulsing beacon for AllSim Player Current Location ("YOU ARE HERE")
  if (s.isPlayerHere) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 3.6);
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.8 + pulse * 1.15), 0, Math.PI * 2);
    ctx.strokeStyle = overlay.accentGold;
    ctx.globalAlpha = 0.72 * (1 - pulse * 0.55);
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Selection / hover halo
  if (isSelected || isHovered) {
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.75, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? 'rgba(229, 188, 105, 0.24)' : 'rgba(255, 255, 255, 0.16)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? overlay.accentGold : '#ffffff';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Chinese Cultivation Scroll: Authentic Vermilion Seal-Chops & Pagoda/Mountain-Gate Icons!
  if (isChineseScroll) {
    if (s.kind === 'capital') {
      drawVermilionSealChop(ctx, 0, 0, r * 2.15);
      ctx.restore();
      return;
    }
    if (s.kind === 'sanctuary' || s.kind === 'fortress' || s.kind === 'citadel') {
      drawChinesePagodaEmblem(ctx, r * 1.05, s.kind === 'sanctuary');
      ctx.restore();
      return;
    }
    if (s.kind === 'port') {
      ctx.fillStyle = '#1b4a58';
      ctx.strokeStyle = '#f6efe0';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#f6efe0';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(0, r * 0.08, r * 0.44, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
      ctx.restore();
      return;
    }
    if (s.kind === 'pass') {
      // Mountain Gate archway
      ctx.strokeStyle = '#1f2321';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-r * 0.95, r * 0.65);
      ctx.lineTo(-r * 0.55, -r * 0.55);
      ctx.lineTo(r * 0.55, -r * 0.55);
      ctx.lineTo(r * 0.95, r * 0.65);
      ctx.stroke();
      ctx.restore();
      return;
    }
    // City / Town: refined ink circle with cinnabar core
    ctx.fillStyle = '#f6efe0';
    ctx.strokeStyle = '#1f2422';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#b93225';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Drop shadow for crisp separation from 3D mountains
  ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
  ctx.beginPath();
  ctx.arc(0, 1.8, r * 1.05, 0, Math.PI * 2);
  ctx.fill();

  if (s.kind === 'capital') {
    // Crowned Shield / Star Medallion
    ctx.fillStyle = realmColor || overlay.accentGold;
    ctx.strokeStyle = '#fef6e0';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner 5-point star
    ctx.fillStyle = '#fff8e6';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r * 0.58 : r * 0.25;
      if (i === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
    }
    ctx.closePath();
    ctx.fill();
  } else if (s.kind === 'fortress' || s.kind === 'citadel') {
    // Bastion Diamond
    ctx.fillStyle = realmColor || '#7d8ea6';
    ctx.strokeStyle = '#f3ebd8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.15);
    ctx.lineTo(r * 1.15, 0);
    ctx.lineTo(0, r * 1.15);
    ctx.lineTo(-r * 1.15, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (s.kind === 'port') {
    // Maritime Anchor / Ring
    ctx.fillStyle = overlay.badgeBg;
    ctx.strokeStyle = '#7bd0ec';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#e7f8ff';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.52);
    ctx.lineTo(0, r * 0.52);
    ctx.moveTo(-r * 0.35, -r * 0.12);
    ctx.lineTo(r * 0.35, -r * 0.12);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, r * 0.08, r * 0.45, 0.22 * Math.PI, 0.78 * Math.PI);
    ctx.stroke();
  } else if (s.kind === 'sanctuary') {
    // Temple / Sect Spire
    ctx.fillStyle = overlay.accentGold;
    ctx.strokeStyle = '#141820';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.2);
    ctx.lineTo(r * 1.05, r * 0.85);
    ctx.lineTo(-r * 1.05, r * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (s.kind === 'ruin' || s.kind === 'pass') {
    ctx.strokeStyle = overlay.labelColor;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([2.5, 2]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // City / Town / Village double-ring marker
    ctx.fillStyle = realmColor || overlay.accentGold;
    ctx.strokeStyle = '#f8f2e4';
    ctx.lineWidth = 1.3;
    if (isRumored) ctx.setLineDash([2.5, 2]);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#fff9ec';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export class CartographicOverlay2D {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.width = 1;
    this.height = 1;
    this.projectedSettlements = [];
  }

  resize(cssWidth, cssHeight, dpr = Math.min(2, window.devicePixelRatio || 1)) {
    this.dpr = dpr;
    this.width = Math.max(1, cssWidth);
    this.height = Math.max(1, cssHeight);
    const pw = Math.round(this.width * dpr);
    const ph = Math.round(this.height * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
  }

  hitTestSettlement(sx, sy, radiusPx = 18) {
    let best = null;
    let bestD = radiusPx;
    for (const item of this.projectedSettlements) {
      const d = Math.hypot(item.sx - sx, item.sy - sy);
      if (d < bestD) {
        bestD = d;
        best = item.settlement;
      }
    }
    return best;
  }

  render(camera, world, state) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this.projectedSettlements = [];

    if (!world) return;
    const style = MAP_STYLES[state.styleId] || MAP_STYLES.skyrim;
    const ov = style.overlay;
    const isChineseScroll = !!style.isChineseScroll;
    const { terrain, geopolitics, fogField } = world;
    const reliefScale = style.reliefScale * (state.reliefMultiplier ?? 1.0);
    const zoom = camera.zoomNormalized; // 0 orbital -> 1 tactical
    const fogActive = state.mapMode === 'fog' || !!state.fogOfWar;
    const realmById = new Map(geopolitics.realms.map((r) => [r.id, r]));
    const resScaleSq = (terrain.width / 256) * (terrain.height / 256);

    const fogAtUV = (u, v) => {
      if (!fogActive || !fogField) return 1.0;
      const x = clamp(Math.round(u * (terrain.width - 1)), 0, terrain.width - 1);
      const y = clamp(Math.round(v * (terrain.height - 1)), 0, terrain.height - 1);
      return fogField[y * terrain.width + x];
    };

    const projectUV = (u, v, lift = 0.004) => {
      const e = terrain.sampleElevation(u, v);
      const alt = Math.max(0, (e - terrain.seaLevel) / (1 - terrain.seaLevel));
      const wy = (alt > 0 ? Math.pow(alt, 1.22) * reliefScale : 0) + lift;
      return camera.projectWorldToScreen(u * 2 - 1, wy, v * 2 - 1);
    };

    // 1. ROADS, MOUNTAIN PASSES & MARITIME SEA LANES (Terrain-hugging 3D projection!)
    if (state.showRoutes !== false && geopolitics.routes.length > 0) {
      const activeRoutes = new Set((state.plannedRoute?.routes || []).map((r) => r));
      const routeBaseAlpha = clamp(0.45 + zoom * 0.45, 0.45, 0.92);

      for (let ri = 0; ri < geopolitics.routes.length; ri++) {
        const route = geopolitics.routes[ri];
        if (fogActive && route.discovered === false) continue;

        const isHighlighted = activeRoutes.has(route);
        const screenPts = [];
        for (const pt of route.points) {
          if (fogActive && fogAtUV(pt.x, pt.y) < 0.25) continue;
          const sp = projectUV(pt.x, pt.y, pt.isWater ? 0.002 : 0.003);
          if (sp) screenPts.push(sp);
        }
        if (screenPts.length < 2) continue;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(screenPts[0].x, screenPts[0].y);
        for (let i = 1; i < screenPts.length; i++) ctx.lineTo(screenPts[i].x, screenPts[i].y);

        if (isHighlighted) {
          ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
          ctx.lineWidth = 5.4;
          ctx.stroke();
          ctx.strokeStyle = '#ffdf7e';
          ctx.lineWidth = 2.8;
          ctx.setLineDash([8, 5]);
          ctx.lineDashOffset = -state.elapsedSec * 28;
          ctx.stroke();
        } else if (route.kind === 'sea') {
          ctx.globalAlpha = routeBaseAlpha * 0.78;
          ctx.strokeStyle = ov.seaLaneColor;
          ctx.lineWidth = 1.35 + zoom * 0.5;
          ctx.setLineDash([5, 6]);
          ctx.stroke();
        } else {
          ctx.globalAlpha = routeBaseAlpha * 0.78;
          ctx.strokeStyle = ov.roadColor;
          ctx.lineWidth = (route.kind === 'pass' ? 1.25 : 1.55) + zoom * 0.75;
          if (route.kind === 'pass') ctx.setLineDash([4, 3]);
          ctx.stroke();
        }
        ctx.restore();

        // Living world detail: subtle moving traveler / ship fleck gliding along explicit routes!
        if (screenPts.length >= 3 && (zoom > 0.15 || isHighlighted)) {
          const speed = route.kind === 'sea' ? 0.075 : 0.055;
          const phase = (state.elapsedSec * speed + ri * 0.37) % 1.0;
          const fIdx = phase * (screenPts.length - 1);
          const idx0 = Math.floor(fIdx);
          const idx1 = Math.min(screenPts.length - 1, idx0 + 1);
          const frac = fIdx - idx0;
          const mx = screenPts[idx0].x + (screenPts[idx1].x - screenPts[idx0].x) * frac;
          const my = screenPts[idx0].y + (screenPts[idx1].y - screenPts[idx0].y) * frac;

          ctx.save();
          ctx.fillStyle = isHighlighted ? '#fff6cc' : route.kind === 'sea' ? '#bce9fa' : ov.accentGold;
          ctx.globalAlpha = isHighlighted ? 0.95 : 0.72;
          ctx.beginPath();
          ctx.arc(mx, my, isHighlighted ? 3.2 : 2.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // Travel-time badge midway along Planned Route
      if (state.plannedRoute && state.plannedRoute.routes.length > 0) {
        const midRoute = state.plannedRoute.routes[Math.floor(state.plannedRoute.routes.length / 2)];
        const midPt = midRoute.points[Math.floor(midRoute.points.length / 2)];
        const sp = projectUV(midPt.x, midPt.y, 0.015);
        if (sp && sp.visible) {
          const txt = `${formatTravelTime(state.plannedRoute.totalMinutes)} · ${state.plannedRoute.totalKm} km`;
          ctx.save();
          ctx.font = '600 11px "JetBrains Mono", monospace';
          const tw = ctx.measureText(txt).width + 16;
          ctx.fillStyle = ov.badgeBg;
          ctx.strokeStyle = ov.accentGold;
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(sp.x - tw * 0.5, sp.y - 12, tw, 24, 12);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = ov.accentGold;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, sp.x, sp.y);
          ctx.restore();
        }
      }
    }

    // 2. DIPLOMATIC RELATION ARCS (visible in Relations Mode for explicitly declared relations!)
    if (state.mapMode === 'diplomacy' && geopolitics.realms.length > 1) {
      const activeRealm = geopolitics.realms.find((r) => r.id === state.selectedRealmId) || geopolitics.realms[0];
      const capOf = (rid) => geopolitics.settlements.find((s) => s.realmId === rid && s.kind === 'capital')
        || geopolitics.settlements.find((s) => s.realmId === rid);
      const srcCap = activeRealm ? capOf(activeRealm.id) : null;
      const srcPos = srcCap ? { x: srcCap.x, y: srcCap.y } : activeRealm?.label || activeRealm?.anchor;
      const srcSp = srcPos ? projectUV(srcPos.x, srcPos.y, 0.014) : null;

      if (srcSp) {
        for (const other of geopolitics.realms) {
          if (other.id === activeRealm.id) continue;
          const rel = activeRealm.relations?.[other.id] || 'neutral';
          if (rel === 'neutral') continue;
          const dstCap = capOf(other.id);
          const dstPos = dstCap ? { x: dstCap.x, y: dstCap.y } : other.label || other.anchor;
          if (!dstPos) continue;
          const dstSp = projectUV(dstPos.x, dstPos.y, 0.014);
          if (!dstSp) continue;

          const midX = (srcSp.x + dstSp.x) * 0.5;
          const midY = (srcSp.y + dstSp.y) * 0.5 - Math.min(85, Math.hypot(dstSp.x - srcSp.x, dstSp.y - srcSp.y) * 0.24);
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(srcSp.x, srcSp.y);
          ctx.quadraticCurveTo(midX, midY, dstSp.x, dstSp.y);
          ctx.strokeStyle = rel === 'war' ? '#ef5252' : rel === 'ally' ? '#49c39a' : rel === 'rival' ? '#e5923c' : '#5aa2f0';
          ctx.lineWidth = rel === 'war' ? 2.6 : 1.8;
          ctx.setLineDash(rel === 'war' ? [7, 5] : [4, 5]);
          ctx.lineDashOffset = -state.elapsedSec * (rel === 'war' ? 24 : 10);
          ctx.globalAlpha = 0.85;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    if (state.showLabels === false) return;

    const topSafe = 66;
    const bottomSafe = this.height - 76;
    const placedBoxes = [];
    const collides = (box) => placedBoxes.some(
      (b) => !(box.x + box.w < b.x || box.x > b.x + b.w || box.y + box.h < b.y || box.y > b.y + b.h)
    );
    const inSafeFrame = (x, y) => x > 24 && x < this.width - 24 && y >= topSafe && y <= bottomSafe;

    // 3. WATER / SEA LABELS (Italic serif cartographic ocean names)
    if (zoom < 0.78) {
      const waterAlpha = clamp(1 - (zoom - 0.45) / 0.35, 0, 1);
      ctx.save();
      ctx.font = ov.waterFont;
      ctx.fillStyle = ov.waterLabelColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const wl of terrain.waterLabels || []) {
        if (fogActive && fogAtUV(wl.x, wl.y) < 0.3) continue;
        const sp = projectUV(wl.x, wl.y, 0.002);
        if (!sp || !sp.visible || !inSafeFrame(sp.x, sp.y)) continue;
        ctx.globalAlpha = waterAlpha * 0.88;
        ctx.fillText(wl.name.toUpperCase().split('').join(' '), sp.x, sp.y);
      }
      ctx.restore();
    }

    // 4. CURVED EMPIRE / SECT / TERRITORY NAMES (ONLY for explicitly declared territories!)
    if (state.mapMode !== 'terrain' && state.showBorders !== false && geopolitics.realms.length > 0) {
      const empireAlpha = clamp(1.0 - (zoom - 0.58) / 0.36, 0.18, 0.96);
      for (const r of geopolitics.realms) {
        if (!r.label || r.provinceCount === 0) continue;
        if (fogActive && fogAtUV(r.label.x, r.label.y) < 0.35) continue;
        const { x: cx, y: cy, angle, span, area } = r.label;
        const dx = Math.cos(angle) * span * 0.85;
        const dy = Math.sin(angle) * span * 0.85;
        const curvePts = [];
        for (let k = -3; k <= 3; k++) {
          const t = k / 3;
          const arch = (1 - t * t) * -0.022;
          const u = clamp(cx + dx * t - Math.sin(angle) * arch, 0.02, 0.98);
          const v = clamp(cy + dy * t + Math.cos(angle) * arch, 0.02, 0.98);
          const sp = projectUV(u, v, 0.016);
          if (sp) curvePts.push(sp);
        }
        if (curvePts.length >= 2) {
          const midPt = curvePts[Math.floor(curvePts.length / 2)];
          if (!inSafeFrame(midPt.x, midPt.y)) continue;
          const normArea = area / Math.max(1, resScaleSq);
          const sizeFactor = clamp(Math.sqrt(normArea) * 0.44, 11, 21) * (0.85 + (1 - zoom) * 0.24);
          const midBox = { x: midPt.x - sizeFactor * 2.2, y: midPt.y - sizeFactor * 0.65, w: sizeFactor * 4.4, h: sizeFactor * 1.3 };
          if (collides(midBox)) continue;
          const isSel = r.id === state.selectedRealmId;
          drawCurvedEmpireLabel(ctx, r.name, curvePts, ov, sizeFactor, isSel ? 1.0 : empireAlpha, isSel, isChineseScroll);
          for (const pt of curvePts) {
            placedBoxes.push({ x: pt.x - sizeFactor * 0.9, y: pt.y - sizeFactor * 0.65, w: sizeFactor * 1.8, h: sizeFactor * 1.3 });
          }
        }
      }
    }

    // 5. GEOGRAPHIC FEATURE LABELS (Always visible on pure Physical maps; fade in on Political maps)
    const isPurePhysical = geopolitics.realms.length === 0 || state.mapMode === 'terrain';
    if (isPurePhysical || zoom > 0.16) {
      const featAlpha = isPurePhysical ? 0.92 : clamp((zoom - 0.16) / 0.25, 0, 0.84);
      ctx.save();
      ctx.font = isPurePhysical ? 'italic 600 13px "Spectral", Georgia, serif' : ov.featureFont;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = ov.labelStroke;
      ctx.lineWidth = 3.0;
      ctx.fillStyle = ov.labelColor;
      for (const gl of terrain.geographicLabels || []) {
        if (fogActive && fogAtUV(gl.x, gl.y) < 0.35) continue;
        const sp = projectUV(gl.x, gl.y, 0.012);
        if (!sp || !sp.visible || !inSafeFrame(sp.x, sp.y)) continue;
        const tw = ctx.measureText(gl.name).width;
        const box = { x: sp.x - tw * 0.5 - 4, y: sp.y - 8, w: tw + 8, h: 16 };
        if (collides(box)) continue;
        placedBoxes.push(box);
        ctx.globalAlpha = featAlpha;
        ctx.strokeText(gl.name, sp.x, sp.y);
        ctx.fillText(gl.name, sp.x, sp.y);
      }
      ctx.restore();
    }

    // 6. LOD-AWARE SETTLEMENT EMBLEMS & COLLISION-FREE LABELS
    const priority = (s) => (s.isPlayerHere ? 100 : 0)
      + (s.id === state.selectedSettlementId ? 90 : 0)
      + (s.kind === 'capital' ? 60 : s.kind === 'sanctuary' || s.kind === 'city' ? 42 : s.kind === 'port' || s.kind === 'fortress' ? 32 : 18);

    const sortedSettlements = geopolitics.settlements.slice().sort((a, b) => priority(b) - priority(a));
    const emblemScale = clamp(0.84 + zoom * 0.42, 0.84, 1.26);
    const sparseSettlements = sortedSettlements.length <= 10;

    for (const s of sortedSettlements) {
      if (fogActive) {
        if (s.discovery === 'unknown') continue;
        if (!s.discovery && fogAtUV(s.x, s.y) < 0.28) continue;
      }

      const minZoomForKind = sparseSettlements || s.isPlayerHere || s.kind === 'capital' ? 0
        : s.kind === 'city' || s.kind === 'port' || s.kind === 'sanctuary' ? 0.04
          : s.kind === 'fortress' ? 0.12
            : 0.22;
      if (zoom < minZoomForKind && s.id !== state.selectedSettlementId) continue;

      const sp = projectUV(s.x, s.y, 0.009);
      if (!sp || !sp.visible) continue;

      const realm = realmById.get(s.realmId);
      const isSelected = s.id === state.selectedSettlementId;
      const isHovered = s.id === state.hoveredSettlementId;

      this.projectedSettlements.push({ settlement: s, sx: sp.x, sy: sp.y });
      drawSettlementEmblem(ctx, sp.x, sp.y, s, realm?.color, ov, emblemScale, isSelected, isHovered, state.elapsedSec, isChineseScroll);

      if (!inSafeFrame(sp.x, sp.y) && !isSelected && !s.isPlayerHere) continue;

      const isMajor = s.kind === 'capital' || s.isPlayerHere || isSelected;
      ctx.save();
      ctx.font = isMajor
        ? `700 ${Math.round(12 + zoom * 2)}px "Cinzel", Georgia, serif`
        : s.discovery === 'known'
          ? `italic 400 ${Math.round(11 + zoom * 1.5)}px "Spectral", Georgia, serif`
          : ov.cityFont;
      const label = s.isPlayerHere ? `★ ${s.name}` : s.name;
      const tw = ctx.measureText(label).width;
      const th = 14;
      const offset = (s.kind === 'capital' || s.kind === 'sanctuary' ? 15 : 11.5) * emblemScale;

      const boxAbove = { x: sp.x - tw * 0.5 - 4, y: sp.y - offset - th * 0.5 - 2, w: tw + 8, h: th + 4 };
      const boxBelow = { x: sp.x - tw * 0.5 - 4, y: sp.y + offset - th * 0.5 - 2, w: tw + 8, h: th + 4 };
      let chosenBox = null;
      let ly = sp.y - offset;

      if (!collides(boxAbove) && boxAbove.y >= topSafe) {
        chosenBox = boxAbove;
        ly = sp.y - offset;
      } else if (!collides(boxBelow) && boxBelow.y + boxBelow.h <= bottomSafe) {
        chosenBox = boxBelow;
        ly = sp.y + offset;
      } else if (isSelected || isHovered || s.isPlayerHere) {
        chosenBox = boxAbove;
        ly = sp.y - offset;
      }

      if (chosenBox) {
        placedBoxes.push(chosenBox);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = ov.labelStroke;
        ctx.fillStyle = isSelected || s.isPlayerHere ? ov.accentGold : ov.labelColor;
        ctx.globalAlpha = s.discovery === 'known' ? 0.78 : 0.96;
        ctx.strokeText(label, sp.x, ly);
        ctx.fillText(label, sp.x, ly);
      }
      ctx.restore();
    }

    // 7. PROVINCE SUB-LABELS (fade in gently when zoomed deeply into a political map!)
    if (zoom > 0.52 && state.mapMode !== 'terrain' && geopolitics.provinces.length > 0) {
      const provAlpha = clamp((zoom - 0.52) / 0.28, 0, 0.58);
      const minProvArea = 45 * resScaleSq;
      ctx.save();
      ctx.font = '600 9.5px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = ov.labelStroke;
      ctx.fillStyle = ov.labelColor;

      for (const p of geopolitics.provinces) {
        if (p.area < minProvArea) continue;
        // Skip generic auto-numbered districts and provinces whose capital settlement already shows the exact same name!
        if (!p.name || /^District\s+\d+$/i.test(p.name) || p.capitalSettlementId) continue;
        if (fogActive && fogAtUV(p.cx, p.cy) < 0.45) continue;
        const sp = projectUV(p.cx, p.cy, 0.008);
        if (!sp || !sp.visible || !inSafeFrame(sp.x, sp.y)) continue;
        const tw = ctx.measureText(p.name.toUpperCase()).width;
        const box = { x: sp.x - tw * 0.5 - 3, y: sp.y - 7, w: tw + 6, h: 14 };
        if (collides(box)) continue;
        placedBoxes.push(box);
        ctx.globalAlpha = p.index === state.hoveredProvinceIndex ? 0.95 : provAlpha;
        ctx.strokeText(p.name.toUpperCase(), sp.x, sp.y);
        ctx.fillText(p.name.toUpperCase(), sp.x, sp.y);
      }
      ctx.restore();
    }
  }
}
