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
  } else if (s.kind === 'watchtower') {
    // Crenellated stone signal watchtower (Tier-2 zoom-revealed!)
    ctx.fillStyle = '#3a424d';
    ctx.strokeStyle = '#efe6d2';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.rect(-r * 0.62, -r * 0.95, r * 1.24, r * 1.85);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = overlay.accentGold;
    ctx.fillRect(-r * 0.2, -r * 0.55, r * 0.4, r * 0.42);
  } else if (s.kind === 'mine') {
    // Hillside arched mine entrance & ore glint (Tier-2 zoom-revealed!)
    ctx.fillStyle = '#2d2926';
    ctx.strokeStyle = '#e5bc69';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(0, r * 0.15, r * 0.85, Math.PI, 0);
    ctx.lineTo(r * 0.85, r * 0.72);
    ctx.lineTo(-r * 0.85, r * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (s.kind === 'village') {
    // Pitched-roof cottage silhouette (Tier-2 zoom-revealed!)
    ctx.fillStyle = realmColor || '#b9834b';
    ctx.strokeStyle = '#f6eedc';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.05);
    ctx.lineTo(r * 0.95, -r * 0.12);
    ctx.lineTo(r * 0.72, -r * 0.12);
    ctx.lineTo(r * 0.72, r * 0.82);
    ctx.lineTo(-r * 0.72, r * 0.82);
    ctx.lineTo(-r * 0.72, -r * 0.12);
    ctx.lineTo(-r * 0.95, -r * 0.12);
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
    // City / Town double-ring marker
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

// Zoom-revealed architectural bastion gatehouses & coastal harbor piers scaled to world-projected city walls (Tier 2–3!)
function drawArchitecturalCityPlan(ctx, sx, sy, s, overlay, zoom, isChineseScroll, projectedWallPx = 18) {
  const reveal = clamp((zoom - 0.44) / 0.30, 0, 1);
  if (reveal <= 0.02) return;
  const baseRad = clamp(projectedWallPx, 11, 46);

  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = reveal * 0.78;

  if (isChineseScroll) {
    // Traditional Chinese cardinal gatehouse accents matching world city perimeter
    const hs = baseRad * 0.78;
    ctx.strokeStyle = 'rgba(45, 36, 29, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(-hs, -hs, hs * 2, hs * 2);
    ctx.fillStyle = '#b93225';
    const gw = 3.4;
    ctx.fillRect(-gw * 0.5, -hs - 1.7, gw, 3.4);
    ctx.fillRect(-gw * 0.5, hs - 1.7, gw, 3.4);
    ctx.fillRect(-hs - 1.7, -gw * 0.5, 3.4, gw);
    ctx.fillRect(hs - 1.7, -gw * 0.5, 3.4, gw);
  } else {
    // Subtle corner bastion towers perched on the GPU shaded stone curtain wall!
    const sides = s.kind === 'capital' ? 8 : 6;
    ctx.fillStyle = overlay.badgeBg;
    ctx.strokeStyle = 'rgba(245, 236, 214, 0.85)';
    ctx.lineWidth = 1.0;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * baseRad * 0.92, Math.sin(a) * baseRad * 0.78, 2.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // Coastal harbor piers / wooden jetties when zoomed close to a port!
  if (s.kind === 'port' || s.isCoastal) {
    ctx.strokeStyle = isChineseScroll ? '#4b3b2c' : '#dcc79e';
    ctx.lineWidth = 1.4;
    for (let j = -1; j <= 1; j++) {
      const yOff = baseRad * 0.85 + j * 3.4;
      ctx.beginPath();
      ctx.moveTo(baseRad * 0.30, yOff);
      ctx.lineTo(baseRad * 1.10, yOff + 2.4);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawStoneBridge(ctx, sx, sy, angle, overlay, alpha) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = overlay.labelStroke;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(-6, -2.5); ctx.lineTo(6, -2.5);
  ctx.moveTo(-6, 2.5);  ctx.lineTo(6, 2.5);
  ctx.stroke();

  ctx.strokeStyle = '#f2dfba';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-6.5, -2.6); ctx.lineTo(6.5, -2.6);
  ctx.moveTo(-6.5, 2.6);  ctx.lineTo(6.5, 2.6);
  ctx.moveTo(-8, -4.4); ctx.lineTo(-6.5, -2.6);
  ctx.moveTo(-8, 4.4);  ctx.lineTo(-6.5, 2.6);
  ctx.moveTo(8, -4.4);  ctx.lineTo(6.5, -2.6);
  ctx.moveTo(8, 4.4);   ctx.lineTo(6.5, 2.6);
  ctx.stroke();
  ctx.restore();
}

// Living world miniature sailing vessel with faint trailing V-wake!
function drawSailingShip(ctx, sx, sy, angle, alpha) {
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(angle);
  ctx.globalAlpha = alpha;
  // Subtle V-wake trailing astern
  ctx.strokeStyle = 'rgba(218, 242, 252, 0.55)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-3.5, 0); ctx.lineTo(-11, -3.2);
  ctx.moveTo(-3.5, 0); ctx.lineTo(-11, 3.2);
  ctx.stroke();
  // Tiny wooden hull
  ctx.fillStyle = '#5c4028';
  ctx.beginPath();
  ctx.moveTo(4.2, 0);
  ctx.lineTo(-2.8, -2.0);
  ctx.lineTo(-3.6, 0);
  ctx.lineTo(-2.8, 2.0);
  ctx.closePath();
  ctx.fill();
  // Sunlit cream lateen sail
  ctx.fillStyle = '#fff6e4';
  ctx.beginPath();
  ctx.moveTo(1.2, -3.2);
  ctx.quadraticCurveTo(3.2, 0, 1.2, 3.2);
  ctx.lineTo(-0.5, 0);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// Host SDK custom marker icons (pin | star | shield | flag | camp | skull | dot)
function drawHostMarker(ctx, sx, sy, m, ov, elapsedSec) {
  const r = (m.size || 7.5);
  const col = m.color || ov.accentGold;
  ctx.save();
  ctx.translate(sx, sy);

  if (m.pulse) {
    const p = (elapsedSec * 1.4) % 1;
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.1 + p * 1.7), 0, Math.PI * 2);
    ctx.strokeStyle = col;
    ctx.globalAlpha = (1 - p) * 0.72;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  ctx.fillStyle = col;
  ctx.strokeStyle = ov.labelStroke;
  ctx.lineWidth = 2.0;
  ctx.lineJoin = 'round';

  const icon = m.icon || 'pin';
  if (icon === 'star') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rad = i % 2 === 0 ? r * 1.15 : r * 0.48;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.stroke(); ctx.fill();
  } else if (icon === 'shield') {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.85, -r * 0.55);
    ctx.lineTo(r * 0.72, r * 0.35);
    ctx.lineTo(0, r * 1.1);
    ctx.lineTo(-r * 0.72, r * 0.35);
    ctx.lineTo(-r * 0.85, -r * 0.55);
    ctx.closePath();
    ctx.stroke(); ctx.fill();
  } else if (icon === 'flag') {
    ctx.strokeStyle = '#f4ead2';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, r); ctx.lineTo(-r * 0.4, -r * 1.15);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, -r * 1.1);
    ctx.lineTo(r * 1.05, -r * 0.65);
    ctx.lineTo(-r * 0.4, -r * 0.15);
    ctx.closePath();
    ctx.fill();
  } else if (icon === 'camp') {
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.95, r * 0.75);
    ctx.lineTo(-r * 0.95, r * 0.75);
    ctx.closePath();
    ctx.stroke(); ctx.fill();
  } else if (icon === 'dot') {
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
    ctx.stroke(); ctx.fill();
  } else {
    // Classic map pin teardrop
    ctx.beginPath();
    ctx.arc(0, -r * 0.55, r * 0.68, Math.PI * 0.85, Math.PI * 2.15);
    ctx.lineTo(0, r * 0.85);
    ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.fillStyle = '#fff9ec';
    ctx.beginPath();
    ctx.arc(0, -r * 0.55, r * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  if (m.label) {
    ctx.font = '600 11px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.0;
    ctx.strokeStyle = ov.labelStroke;
    ctx.fillStyle = '#fff8ea';
    ctx.strokeText(m.label, 0, -r - 8);
    ctx.fillText(m.label, 0, -r - 8);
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
    this.projectedMarkers = [];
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

  hitTestMarker(sx, sy, radiusPx = 20) {
    let best = null;
    let bestD = radiusPx;
    for (const item of this.projectedMarkers) {
      const d = Math.hypot(item.sx - sx, item.sy - sy);
      if (d < bestD) {
        bestD = d;
        best = item.marker;
      }
    }
    return best;
  }

  render(camera, world, state) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this.projectedSettlements = [];
    this.projectedMarkers = [];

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

    const surfaceY = (u, v) => {
      const e = terrain.sampleElevation(u, v);
      const alt = Math.max(0, (e - terrain.seaLevel) / Math.max(0.001, 1 - terrain.seaLevel));
      return alt > 0 ? Math.pow(alt, 1.22) * reliefScale : 0;
    };

    const projectUV = (u, v, lift = 0.004) => {
      const wy = surfaceY(u, v) + lift;
      return camera.projectWorldToScreen(u * 2 - 1, wy, v * 2 - 1);
    };

    // Fast 8-step heightfield ray occlusion test: hides labels/markers/ships tucked behind foreground mountain peaks!
    const isOccluded = (u, v, lift = 0.006) => {
      // Only needed when camera is pitched down toward horizon or zoomed near tall ridges
      if (camera.pitch > 1.15 && zoom < 0.35) return false;
      const sx = u * 2 - 1;
      const sz = v * 2 - 1;
      const sy = surfaceY(u, v) + lift;
      const ex = camera.eye[0];
      const ey = camera.eye[1];
      const ez = camera.eye[2];
      const steps = 8;
      for (let k = 1; k < steps; k++) {
        const t = (k / steps) * 0.72;
        const px = sx + (ex - sx) * t;
        const py = sy + (ey - sy) * t;
        const pz = sz + (ez - sz) * t;
        if (px < -1 || px > 1 || pz < -1 || pz > 1) break;
        const pu = (px + 1) * 0.5;
        const pv = (pz + 1) * 0.5;
        if (surfaceY(pu, pv) > py + 0.012) return true;
      }
      return false;
    };

    // 1. LIVING WORLD ROUTE TRAFFIC (Sailing Vessels w/ Wakes + Warm Caravan Lanterns), STONE BRIDGES & TRAVEL BADGE
    // Note: The road/pass/sea-lane ribbons themselves are now rendered in WebGL2 Pass 2b with full Z-buffer terrain occlusion!
    if (state.showRoutes !== false && geopolitics.routes.length > 0) {
      const activeRoutes = new Set((state.plannedRoute?.routes || []).map((r) => r));
      const tier2RouteAlpha = clamp((zoom - 0.24) / 0.22, 0, 1);

      for (let ri = 0; ri < geopolitics.routes.length; ri++) {
        const route = geopolitics.routes[ri];
        if (fogActive && route.discovered === false) continue;

        const isHighlighted = activeRoutes.has(route);
        const isTier2 = route.tier === 2 || route.kind === 'lane';
        if (isTier2 && !isHighlighted && tier2RouteAlpha <= 0.02) continue;

        const pts = route.points;
        if (pts.length >= 3 && ((!isTier2 && zoom > 0.14) || (isTier2 && zoom > 0.50) || isHighlighted)) {
          const speed = route.kind === 'sea' ? 0.068 : isTier2 ? 0.042 : 0.052;
          const phase = (state.elapsedSec * speed + ri * 0.37) % 1.0;
          const fIdx = phase * (pts.length - 1);
          const idx0 = Math.floor(fIdx);
          const idx1 = Math.min(pts.length - 1, idx0 + 1);
          const frac = fIdx - idx0;
          const mu = pts[idx0].x + (pts[idx1].x - pts[idx0].x) * frac;
          const mv = pts[idx0].y + (pts[idx1].y - pts[idx0].y) * frac;

          if ((!fogActive || fogAtUV(mu, mv) >= 0.28) && !isOccluded(mu, mv, 0.008)) {
            const sp = projectUV(mu, mv, route.kind === 'sea' ? 0.003 : 0.004);
            const spNext = projectUV(pts[idx1].x, pts[idx1].y, route.kind === 'sea' ? 0.003 : 0.004);
            if (sp && sp.visible) {
              if (route.kind === 'sea') {
                const ang = spNext ? Math.atan2(spNext.y - sp.y, spNext.x - sp.x) : 0;
                drawSailingShip(ctx, sp.x, sp.y, ang, isHighlighted ? 0.96 : 0.84);
              } else {
                // Warm trade caravan lantern pip with subtle dark halo
                ctx.save();
                ctx.globalAlpha = isHighlighted ? 0.96 : isTier2 ? tier2RouteAlpha * 0.72 : 0.84;
                ctx.fillStyle = ov.labelStroke;
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, isHighlighted ? 4.2 : isTier2 ? 2.5 : 3.1, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = isHighlighted ? '#fff6cc' : ov.accentGold;
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, isHighlighted ? 2.7 : isTier2 ? 1.5 : 2.0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
              }
            }
          }
        }
      }

      // Zoom-revealed Stone Arch River Bridges wherever highways & lanes cross rivers (mountain-occluded!)
      if (zoom > 0.34 && geopolitics.bridges?.length) {
        const bridgeAlpha = clamp((zoom - 0.34) / 0.22, 0, 0.92);
        for (const br of geopolitics.bridges) {
          if (fogActive && fogAtUV(br.x, br.y) < 0.32) continue;
          if (isOccluded(br.x, br.y, 0.006)) continue;
          const sp = projectUV(br.x, br.y, 0.004);
          if (!sp || !sp.visible) continue;
          drawStoneBridge(ctx, sp.x, sp.y, br.angle, ov, bridgeAlpha);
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

    // 1b. LIVING AMBIENCE: Circling Mountain Hawks / Immortal Cranes gliding gently over peaks (Regional/Local zoom!)
    if (zoom > 0.22 && zoom < 0.88 && (style.shaderMode === 0 || style.shaderMode === 4) && terrain.peaks?.length) {
      const birdAlpha = clamp((zoom - 0.22) / 0.18, 0, 1) * clamp((0.88 - zoom) / 0.20, 0, 1) * 0.55;
      if (birdAlpha > 0.05) {
        ctx.save();
        ctx.strokeStyle = isChineseScroll ? '#1e2726' : '#f2ece0';
        ctx.lineWidth = 1.1;
        ctx.lineCap = 'round';
        ctx.globalAlpha = birdAlpha;
        const maxFlocks = Math.min(3, terrain.peaks.length);
        for (let f = 0; f < maxFlocks; f++) {
          const pk = terrain.peaks[f];
          if (fogActive && fogAtUV(pk.x, pk.y) < 0.40) continue;
          const orbitAng = state.elapsedSec * (0.28 + f * 0.07) + f * 2.1;
          for (let b = 0; b < 3; b++) {
            const ba = orbitAng + b * 0.22;
            const br = 0.020 + b * 0.005;
            const bu = clamp(pk.x + Math.cos(ba) * br, 0.02, 0.98);
            const bv = clamp(pk.y + Math.sin(ba) * br, 0.02, 0.98);
            const sp = projectUV(bu, bv, 0.028 + b * 0.004);
            if (!sp || !sp.visible) continue;
            const flap = Math.sin(state.elapsedSec * 7.5 + b * 1.9 + f) * 1.5;
            ctx.beginPath();
            ctx.moveTo(sp.x - 3.6, sp.y + flap);
            ctx.quadraticCurveTo(sp.x - 1.5, sp.y - 1.4, sp.x, sp.y);
            ctx.quadraticCurveTo(sp.x + 1.5, sp.y - 1.4, sp.x + 3.6, sp.y + flap);
            ctx.stroke();
          }
        }
        ctx.restore();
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

    // 2b. HOST SDK CUSTOM ZONES & CUSTOM PATHS (Universal Drop-In Project Layer!)
    if (state.customZones?.length) {
      for (const z of state.customZones) {
        if (z.minZoom !== undefined && zoom < z.minZoom) continue;
        if (z.maxZoom !== undefined && zoom > z.maxZoom) continue;
        if (fogActive && z.respectFog !== false && z.u !== undefined && fogAtUV(z.u, z.v) < 0.25) continue;
        ctx.save();
        ctx.beginPath();
        if (Array.isArray(z.points) && z.points.length >= 3) {
          let started = false;
          for (const pt of z.points) {
            const sp = projectUV(pt.u ?? pt.x, pt.v ?? pt.y, 0.005);
            if (!sp) continue;
            if (!started) { ctx.moveTo(sp.x, sp.y); started = true; }
            else ctx.lineTo(sp.x, sp.y);
          }
          ctx.closePath();
        } else if (z.u !== undefined && z.v !== undefined && z.radiusUv) {
          const segs = 28;
          for (let k = 0; k <= segs; k++) {
            const a = (k / segs) * Math.PI * 2;
            const sp = projectUV(clamp(z.u + Math.cos(a) * z.radiusUv, 0.01, 0.99), clamp(z.v + Math.sin(a) * z.radiusUv, 0.01, 0.99), 0.005);
            if (!sp) continue;
            if (k === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          }
          ctx.closePath();
        }
        ctx.fillStyle = z.fill || 'rgba(215, 166, 74, 0.18)';
        ctx.fill();
        if (z.stroke !== false) {
          ctx.strokeStyle = z.stroke || ov.accentGold;
          ctx.lineWidth = z.lineWidth || 1.6;
          if (z.dash) ctx.setLineDash(z.dash);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    if (state.customPaths?.length) {
      for (const cp of state.customPaths) {
        if (!cp.points || cp.points.length < 2) continue;
        if (cp.minZoom !== undefined && zoom < cp.minZoom) continue;
        if (cp.maxZoom !== undefined && zoom > cp.maxZoom) continue;
        ctx.save();
        ctx.beginPath();
        let started = false;
        for (const pt of cp.points) {
          const u = pt.u ?? pt.x;
          const v = pt.v ?? pt.y;
          if (fogActive && cp.respectFog !== false && fogAtUV(u, v) < 0.25) continue;
          const sp = projectUV(u, v, 0.006);
          if (!sp) continue;
          if (!started) { ctx.moveTo(sp.x, sp.y); started = true; }
          else ctx.lineTo(sp.x, sp.y);
        }
        if (started) {
          ctx.strokeStyle = cp.color || ov.accentGold;
          ctx.lineWidth = cp.width || 2.2;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          if (cp.dash) {
            ctx.setLineDash(cp.dash);
            if (cp.animated) ctx.lineDashOffset = -state.elapsedSec * 22;
          }
          ctx.globalAlpha = cp.opacity ?? 0.9;
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Run pre-label custom overlay layer plugins (order < 0)
    const overlayLayers = state.overlayLayers || [];
    const layerCtx = { ctx, camera, world, state, projectUV, isOccluded, fogAtUV, width: this.width, height: this.height, dpr: this.dpr };
    for (const l of overlayLayers) {
      if ((l.order || 0) < 0) {
        ctx.save();
        l.render(layerCtx);
        ctx.restore();
      }
    }

    if (state.showLabels !== false) {
      const topSafe = 66;
      const bottomSafe = this.height - 76;
      const placedBoxes = [];
      const collides = (box) => placedBoxes.some(
        (b) => !(box.x + box.w < b.x || box.x > b.x + b.w || box.y + box.h < b.y || box.y > b.y + b.h)
      );
      const inSafeFrame = (x, y) => x > 24 && x < this.width - 24 && y >= topSafe && y <= bottomSafe;

      // Separate owner-tagged emblem footprints so empire banners avoid capital icons WITHOUT blocking a settlement's own label!
      const emblemBoxes = [];
      for (const s of geopolitics.settlements) {
        if (s.tier === 2) continue;
        if (fogActive && (s.discovery === 'unknown' || (!s.discovery && fogAtUV(s.x, s.y) < 0.28))) continue;
        if (isOccluded(s.x, s.y, 0.010)) continue;
        const sp = projectUV(s.x, s.y, 0.008);
        if (sp && sp.visible && inSafeFrame(sp.x, sp.y)) {
          const pad = s.kind === 'capital' || s.isPlayerHere ? 14 : 10;
          emblemBoxes.push({ x: sp.x - pad, y: sp.y - pad, w: pad * 2, h: pad * 2, ownerId: s.id });
        }
      }
      const hitsEmblem = (box, ignoreId = null) => emblemBoxes.some(
        (b) => b.ownerId !== ignoreId && box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y
      );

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
          const rawCurve = [];
          for (let k = -3; k <= 3; k++) {
            const t = k / 3;
            const arch = (1 - t * t) * -0.022;
            const u = clamp(cx + dx * t - Math.sin(angle) * arch, 0.02, 0.98);
            const v = clamp(cy + dy * t + Math.cos(angle) * arch, 0.02, 0.98);
            const sp = projectUV(u, v, 0.014);
            if (sp) rawCurve.push(sp);
          }
          if (rawCurve.length >= 2) {
            const normArea = area / Math.max(1, resScaleSq);
            const sizeFactor = clamp(Math.sqrt(normArea) * 0.44, 11, 21) * (0.85 + (1 - zoom) * 0.24);
            // Try clean vertical offsets if banner crosses a capital emblem!
            let bestCurve = null;
            for (const yShift of [0, 28, -28, 46, -46]) {
              const cand = rawCurve.map((pt) => ({ x: pt.x, y: pt.y + yShift }));
              const midPt = cand[Math.floor(cand.length / 2)];
              if (!inSafeFrame(midPt.x, midPt.y)) continue;
              const clear = cand.every((pt) => {
                const bx = { x: pt.x - sizeFactor * 0.8, y: pt.y - sizeFactor * 0.65, w: sizeFactor * 1.6, h: sizeFactor * 1.3 };
                return !collides(bx) && !hitsEmblem(bx);
              });
              if (clear) { bestCurve = cand; break; }
            }
            if (!bestCurve) {
              const midPt = rawCurve[Math.floor(rawCurve.length / 2)];
              if (inSafeFrame(midPt.x, midPt.y)) bestCurve = rawCurve;
            }
            if (bestCurve) {
              const isSel = r.id === state.selectedRealmId;
              drawCurvedEmpireLabel(ctx, r.name, bestCurve, ov, sizeFactor, isSel ? 1.0 : empireAlpha, isSel, isChineseScroll);
              for (const pt of bestCurve) {
                placedBoxes.push({ x: pt.x - sizeFactor * 0.75, y: pt.y - sizeFactor * 0.55, w: sizeFactor * 1.5, h: sizeFactor * 1.1 });
              }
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
          if (isOccluded(gl.x, gl.y, 0.012)) continue;
          const sp = projectUV(gl.x, gl.y, 0.010);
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

      // 6. PROGRESSIVE 4-TIER LOD SETTLEMENTS, WORLD-SCALED CITY PLANS & COLLISION-FREE LABELS
      const priority = (s) => (s.isPlayerHere ? 120 : 0)
        + (s.id === state.selectedSettlementId ? 100 : 0)
        + (s.tier === 2 ? -35 : 0)
        + (s.kind === 'capital' ? 64 : s.kind === 'sanctuary' || s.kind === 'city' ? 46 : s.kind === 'port' || s.kind === 'fortress' ? 36 : s.kind === 'town' ? 22 : 12);

      const sortedSettlements = geopolitics.settlements.slice().sort((a, b) => priority(b) - priority(a));
      const emblemScale = clamp(0.84 + zoom * 0.44, 0.84, 1.30);
      const visibleTier1WithQuarters = [];

      for (const s of sortedSettlements) {
        if (fogActive) {
          if (s.discovery === 'unknown') continue;
          if (!s.discovery && fogAtUV(s.x, s.y) < 0.28) continue;
        }

        const isSelected = s.id === state.selectedSettlementId;
        const isHovered = s.id === state.hoveredSettlementId;
        const isTier2 = s.tier === 2;

        let revealAlpha = 1.0;
        if (isTier2 && !isSelected && !isHovered) {
          revealAlpha = s.kind === 'town'
            ? clamp((zoom - 0.24) / 0.16, 0, 1)
            : clamp((zoom - 0.38) / 0.18, 0, 1);
          if (revealAlpha <= 0.02) continue;
        } else if (!isTier2 && s.kind === 'fortress' && !isSelected && !s.isPlayerHere) {
          revealAlpha = clamp((zoom - 0.04) / 0.12, 0.55, 1);
        }

        const occluded = !isSelected && !s.isPlayerHere && isOccluded(s.x, s.y, 0.010);
        if (occluded) continue;

        const sp = projectUV(s.x, s.y, 0.008);
        if (!sp || !sp.visible) continue;

        const realm = realmById.get(s.realmId);
        this.projectedSettlements.push({ settlement: s, sx: sp.x, sy: sp.y });

        // Tier 2–3 Close-Up Reveal: Bastion towers & harbor piers scaled to world-projected city wall radius!
        if (!isTier2 && zoom > 0.44 && (s.kind === 'capital' || s.kind === 'city' || s.kind === 'port' || s.kind === 'fortress' || s.kind === 'sanctuary')) {
          const edgeSp = projectUV(clamp(s.x + (s.cityRadiusUv || 0.012), 0.01, 0.99), s.y, 0.006);
          const wallPx = edgeSp ? Math.hypot(edgeSp.x - sp.x, edgeSp.y - sp.y) : 18;
          drawArchitecturalCityPlan(ctx, sp.x, sp.y, s, ov, zoom, isChineseScroll, wallPx);
        }

        const itemScale = isTier2 ? emblemScale * 0.78 : emblemScale;
        if (revealAlpha < 0.99) {
          ctx.save();
          ctx.globalAlpha = revealAlpha;
          drawSettlementEmblem(ctx, sp.x, sp.y, s, realm?.color, ov, itemScale, isSelected, isHovered, state.elapsedSec, isChineseScroll);
          ctx.restore();
        } else {
          drawSettlementEmblem(ctx, sp.x, sp.y, s, realm?.color, ov, itemScale, isSelected, isHovered, state.elapsedSec, isChineseScroll);
        }

        if (!isTier2 && s.quarters?.length && zoom > 0.56) {
          visibleTier1WithQuarters.push({ s, sp });
        }

        if (!inSafeFrame(sp.x, sp.y) && !isSelected && !s.isPlayerHere) continue;

        const isMajor = !isTier2 && (s.kind === 'capital' || s.isPlayerHere || isSelected);
        ctx.save();
        ctx.font = isMajor
          ? `700 ${Math.round(12 + zoom * 2.2)}px "Cinzel", Georgia, serif`
          : isTier2
            ? `500 ${Math.round(10 + zoom * 1.4)}px "Spectral", Georgia, serif`
            : s.discovery === 'known'
              ? `italic 400 ${Math.round(11 + zoom * 1.5)}px "Spectral", Georgia, serif`
              : ov.cityFont;
        const label = s.isPlayerHere ? `★ ${s.name}` : s.name;
        const tw = ctx.measureText(label).width;
        const th = isTier2 ? 12 : 14;
        const playerLift = s.isPlayerHere ? 5 : 0;
        const offset = (s.kind === 'capital' || s.kind === 'sanctuary' ? 15.5 : isTier2 ? 10.5 : 12) * itemScale + playerLift;

        const boxAbove = { x: sp.x - tw * 0.5 - 4, y: sp.y - offset - th * 0.5 - 2, w: tw + 8, h: th + 4 };
        const boxBelow = { x: sp.x - tw * 0.5 - 4, y: sp.y + offset - th * 0.5 - 2, w: tw + 8, h: th + 4 };
        let chosenBox = null;
        let ly = sp.y - offset;

        if (!collides(boxAbove) && !hitsEmblem(boxAbove, s.id) && boxAbove.y >= topSafe) {
          chosenBox = boxAbove;
          ly = sp.y - offset;
        } else if (!collides(boxBelow) && !hitsEmblem(boxBelow, s.id) && boxBelow.y + boxBelow.h <= bottomSafe) {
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
          ctx.lineWidth = isTier2 ? 2.6 : 3.2;
          ctx.strokeStyle = ov.labelStroke;
          ctx.fillStyle = isSelected || s.isPlayerHere ? ov.accentGold : ov.labelColor;
          ctx.globalAlpha = (s.discovery === 'known' ? 0.78 : isTier2 ? 0.90 : 0.96) * revealAlpha;
          ctx.strokeText(label, sp.x, ly);
          ctx.fillText(label, sp.x, ly);
        }
        ctx.restore();
      }

      // 7. TIER-3 CITY QUARTERS / DISTRICTS (Revealed ONLY when zoomed deeply into a walled city!)
      if (zoom > 0.56 && visibleTier1WithQuarters.length > 0) {
        const quarterAlpha = clamp((zoom - 0.56) / 0.20, 0, 0.92);
        ctx.save();
        ctx.font = 'italic 600 10.5px "Spectral", Georgia, serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';

        for (const { s, sp: citySp } of visibleTier1WithQuarters) {
          if (citySp.x < -80 || citySp.x > this.width + 80 || citySp.y < -80 || citySp.y > this.height + 80) continue;
          for (const q of s.quarters) {
            if (fogActive && fogAtUV(q.x, q.y) < 0.35) continue;
            if (isOccluded(q.x, q.y, 0.008)) continue;
            const qsp = projectUV(q.x, q.y, 0.006);
            if (!qsp || !qsp.visible || !inSafeFrame(qsp.x, qsp.y)) continue;

            const tw = ctx.measureText(q.name).width;
            const box = { x: qsp.x - tw * 0.5 - 4, y: qsp.y - 12, w: tw + 8, h: 15 };
            if (collides(box)) continue;
            placedBoxes.push(box);

            const dx = qsp.x - citySp.x;
            const dy = qsp.y - citySp.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 22) {
              const startFrac = Math.min(0.45, 16 / dist);
              ctx.save();
              ctx.globalAlpha = quarterAlpha * 0.55;
              ctx.strokeStyle = isChineseScroll ? '#8c3123' : ov.accentGold;
              ctx.lineWidth = 0.95;
              ctx.setLineDash([2.5, 2.5]);
              ctx.beginPath();
              ctx.moveTo(citySp.x + dx * startFrac, citySp.y + dy * startFrac);
              ctx.lineTo(qsp.x, qsp.y);
              ctx.stroke();
              ctx.restore();
            }

            ctx.globalAlpha = quarterAlpha;
            ctx.fillStyle = isChineseScroll ? '#b93225' : ov.accentGold;
            ctx.strokeStyle = ov.labelStroke;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(qsp.x, qsp.y - 3);
            ctx.lineTo(qsp.x + 3, qsp.y);
            ctx.lineTo(qsp.x, qsp.y + 3);
            ctx.lineTo(qsp.x - 3, qsp.y);
            ctx.closePath();
            ctx.stroke();
            ctx.fill();

            ctx.lineWidth = 2.8;
            ctx.strokeStyle = ov.labelStroke;
            ctx.fillStyle = isChineseScroll ? '#3b2419' : '#f4e8cc';
            ctx.strokeText(q.name, qsp.x, qsp.y - 8.5);
            ctx.fillText(q.name, qsp.x, qsp.y - 8.5);
          }
        }
        ctx.restore();
      }

      // 8. ZOOM-REVEALED MOUNTAIN PEAK SPOT ELEVATIONS (▲ 3,420m — hugged tightly to true summit + occluded!)
      if (zoom > 0.34 && (terrain.peaks?.length || 0) > 0) {
        const peakAlpha = clamp((zoom - 0.34) / 0.20, 0, 0.86);
        ctx.save();
        ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = ov.labelStroke;

        for (const pk of terrain.peaks) {
          if (fogActive && fogAtUV(pk.x, pk.y) < 0.35) continue;
          if (isOccluded(pk.x, pk.y, 0.005)) continue;
          const sp = projectUV(pk.x, pk.y, 0.003);
          if (!sp || !sp.visible || !inSafeFrame(sp.x, sp.y)) continue;
          const label = `▲ ${pk.meters.toLocaleString()}m`;
          const tw = ctx.measureText(label).width;
          const box = { x: sp.x - tw * 0.5 - 3, y: sp.y - 7, w: tw + 6, h: 14 };
          if (collides(box)) continue;
          placedBoxes.push(box);
          ctx.globalAlpha = peakAlpha;
          ctx.fillStyle = isChineseScroll ? '#2b3e3b' : '#dfe7f2';
          ctx.strokeText(label, sp.x, sp.y);
          ctx.fillText(label, sp.x, sp.y);
        }
        ctx.restore();
      }

      // 9. PROVINCE SUB-LABELS (fade in gently when zoomed deeply into a political map!)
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
          if (!p.name || /^District\s+\d+$/i.test(p.name) || p.capitalSettlementId) continue;
          if (fogActive && fogAtUV(p.cx, p.cy) < 0.45) continue;
          if (isOccluded(p.cx, p.cy, 0.008)) continue;
          const sp = projectUV(p.cx, p.cy, 0.006);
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

    // 10. HOST SDK INTERACTIVE CUSTOM MARKERS (always drawn cleanly above terrain/labels!)
    if (state.customMarkers?.length) {
      for (const m of state.customMarkers) {
        if (m.minZoom !== undefined && zoom < m.minZoom) continue;
        if (m.maxZoom !== undefined && zoom > m.maxZoom) continue;
        const u = m.u ?? m.x;
        const v = m.v ?? m.y;
        if (u === undefined || v === undefined) continue;
        if (fogActive && m.respectFog !== false && fogAtUV(u, v) < 0.25) continue;
        if (isOccluded(u, v, 0.010)) continue;
        const sp = projectUV(u, v, 0.009);
        if (!sp || !sp.visible) continue;
        this.projectedMarkers.push({ marker: m, sx: sp.x, sy: sp.y });
        drawHostMarker(ctx, sp.x, sp.y, m, ov, state.elapsedSec);
      }
    }

    // Run post-label custom overlay layer plugins (order >= 0)
    for (const l of overlayLayers) {
      if ((l.order || 0) >= 0) {
        ctx.save();
        l.render(layerCtx);
        ctx.restore();
      }
    }
  }
}
