// ATLAS Illustrated Cartographic Asset Gallery (26+ Hand-Crafted Architectural, Rural, Maritime & Natural Vector Assets).
// Replaces sterile geometric circles with authentic medieval, historical, Chinese shanshui, and tactical illustrations!

function assetPalette(realmColor, overlay, styleMode, isChinese) {
  if (isChinese) {
    return {
      wall: '#ede2cb',
      wallShade: '#c6b698',
      roof: '#2d4547',
      roofAccent: '#b63426',
      roofLight: '#4e6f6e',
      wood: '#5e3d28',
      ink: '#1a201f',
      gold: '#d4a243',
      banner: realmColor || '#b63426',
      shadow: 'rgba(20, 18, 14, 0.34)',
      water: '#2b5e63',
    };
  }
  if (styleMode === 1) {
    // Illuminated Parchment — warm sepia ink & hand-tinted watercolor roofs
    return {
      wall: '#efe3c6',
      wallShade: '#ccb993',
      roof: '#8f3f2c',
      roofAccent: '#b04832',
      roofLight: '#b96548',
      wood: '#5c3c22',
      ink: '#24180d',
      gold: '#b88228',
      banner: realmColor || '#9e3828',
      shadow: 'rgba(38, 26, 12, 0.28)',
      water: '#4f6d69',
    };
  }
  if (styleMode === 3 || styleMode === 5) {
    // Obsidian War Room / Orbital Recon — crisp etched brass, slate & luminous beacons
    return {
      wall: '#263447',
      wallShade: '#16202e',
      roof: '#425975',
      roofAccent: overlay?.accentGold || '#d7a64a',
      roofLight: '#6883a3',
      wood: '#3a4c63',
      ink: '#080e16',
      gold: '#e7bd68',
      banner: realmColor || '#d7a64a',
      shadow: 'rgba(0, 0, 0, 0.56)',
      water: '#244d6e',
    };
  }
  // Skyrim / Political — realistic medieval stone, terracotta tiles, timber & slate
  return {
    wall: '#dcd3be',
    wallShade: '#a69a82',
    roof: '#9e4730',
    roofAccent: '#c45a3b',
    roofLight: '#c87152',
    wood: '#6b472b',
    ink: '#15120f',
    gold: '#e5bc69',
    banner: realmColor || '#c9463c',
    shadow: 'rgba(0, 0, 0, 0.46)',
    water: '#2a5f75',
  };
}

export function drawVermilionSealChop(ctx, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  const hs = size * 0.5;
  ctx.fillStyle = '#b93225';
  ctx.strokeStyle = '#7c1d14';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.roundRect(-hs, -hs, size, size, 1.8);
  ctx.fill();
  ctx.stroke();

  const ins = hs * 0.76;
  ctx.strokeStyle = 'rgba(248, 240, 222, 0.88)';
  ctx.lineWidth = 0.85;
  ctx.strokeRect(-ins, -ins, ins * 2, ins * 2);

  const g = ins * 0.60;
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

// ======================== CHINESE SHANSHUI ARCHITECTURAL SILHOUETTES ========================
function drawChinesePalaceCapital(ctx, r, pal, elapsedSec) {
  // Imperial Forbidden Gatehouse (皇城) with sweeping double curved eaves & vermilion pillars!
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.86, r * 1.65, r * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();

  // Stone terraced plinth
  ctx.fillStyle = pal.wall;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 1.0;
  ctx.fillRect(-r * 1.42, r * 0.32, r * 2.84, r * 0.50);
  ctx.strokeRect(-r * 1.42, r * 0.32, r * 2.84, r * 0.50);
  // Central arched palace gate
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.arc(0, r * 0.82, r * 0.30, Math.PI, 0);
  ctx.fill();

  // Vermilion hall walls
  ctx.fillStyle = pal.roofAccent;
  ctx.fillRect(-r * 1.05, -r * 0.20, r * 2.10, r * 0.54);
  ctx.strokeRect(-r * 1.05, -r * 0.20, r * 2.10, r * 0.54);

  // Lower sweeping curved eaves
  ctx.fillStyle = pal.gold;
  ctx.beginPath();
  ctx.moveTo(-r * 1.56, -r * 0.14);
  ctx.quadraticCurveTo(-r * 0.95, -r * 0.34, -r * 0.80, -r * 0.56);
  ctx.lineTo(r * 0.80, -r * 0.56);
  ctx.quadraticCurveTo(r * 0.95, -r * 0.34, r * 1.56, -r * 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Upper hall & imperial double-eave roof
  ctx.fillStyle = pal.roofAccent;
  ctx.fillRect(-r * 0.68, -r * 0.88, r * 1.36, r * 0.34);
  ctx.fillStyle = pal.gold;
  ctx.beginPath();
  ctx.moveTo(-r * 1.18, -r * 0.80);
  ctx.quadraticCurveTo(-r * 0.58, -r * 1.06, 0, -r * 1.42);
  ctx.quadraticCurveTo(r * 0.58, -r * 1.06, r * 1.18, -r * 0.80);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Tiny waving imperial banner
  const wave = Math.sin(elapsedSec * 3.2) * r * 0.12;
  ctx.strokeStyle = pal.ink;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.42);
  ctx.lineTo(0, -r * 1.84);
  ctx.stroke();
  ctx.fillStyle = pal.banner;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.84);
  ctx.lineTo(r * 0.60, -r * 1.72 + wave);
  ctx.lineTo(0, -r * 1.54);
  ctx.closePath();
  ctx.fill();
}

function drawChinesePagoda(ctx, r, pal, isSanctuary) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.92, r * 1.15, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  const tiers = 3;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;
  for (let t = 0; t < tiers; t++) {
    const frac = t / tiers;
    const wHalf = r * (1.26 - frac * 0.34);
    const yBase = r * (0.76 - frac * 1.45);
    const hWall = r * 0.38;
    // Tier body
    ctx.fillStyle = t === 0 ? pal.wall : (isSanctuary ? pal.roofAccent : pal.wall);
    ctx.fillRect(-wHalf * 0.58, yBase - hWall, wHalf * 1.16, hWall);
    ctx.strokeRect(-wHalf * 0.58, yBase - hWall, wHalf * 1.16, hWall);
    // Upturned curved eave
    ctx.fillStyle = isSanctuary ? pal.roofAccent : pal.roof;
    ctx.beginPath();
    ctx.moveTo(-wHalf * 1.12, yBase - hWall + r * 0.04);
    ctx.quadraticCurveTo(-wHalf * 0.60, yBase - hWall - r * 0.14, -wHalf * 0.42, yBase - hWall - r * 0.32);
    ctx.lineTo(wHalf * 0.42, yBase - hWall - r * 0.32);
    ctx.quadraticCurveTo(wHalf * 0.60, yBase - hWall - r * 0.14, wHalf * 1.12, yBase - hWall + r * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // Spire finial
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.12);
  ctx.lineTo(0, -r * 1.62);
  ctx.stroke();
}

function drawChineseCityGate(ctx, r, pal) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.78, r * 1.38, r * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.wall;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.95;
  ctx.fillRect(-r * 1.18, r * 0.10, r * 2.36, r * 0.62);
  ctx.strokeRect(-r * 1.18, r * 0.10, r * 2.36, r * 0.62);
  // Gate arch
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.arc(0, r * 0.72, r * 0.28, Math.PI, 0);
  ctx.fill();
  // Gatehouse pavilion
  ctx.fillStyle = pal.wallShade;
  ctx.fillRect(-r * 0.74, -r * 0.44, r * 1.48, r * 0.56);
  ctx.strokeRect(-r * 0.74, -r * 0.44, r * 1.48, r * 0.56);
  // Sweeping tiled roof
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(-r * 1.24, -r * 0.36);
  ctx.quadraticCurveTo(-r * 0.58, -r * 0.66, 0, -r * 1.05);
  ctx.quadraticCurveTo(r * 0.58, -r * 0.66, r * 1.24, -r * 0.36);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawChinesePortWharf(ctx, r, pal) {
  // Wooden pier pavilion + moored junk sail
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.72, r * 1.25, r * 0.32, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;
  // Wharf deck
  ctx.fillStyle = pal.wood;
  ctx.fillRect(-r * 1.10, r * 0.32, r * 2.10, r * 0.24);
  // Small curved dock pavilion on left
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.92, -r * 0.24, r * 0.84, r * 0.56);
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(-r * 1.18, -r * 0.18);
  ctx.quadraticCurveTo(-r * 0.50, -r * 0.48, -r * 0.50, -r * 0.68);
  ctx.quadraticCurveTo(-r * 0.50, -r * 0.48, r * 0.16, -r * 0.18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Slatted junk sail on right
  ctx.fillStyle = '#f4ebd4';
  ctx.beginPath();
  ctx.moveTo(r * 0.40, -r * 0.92);
  ctx.lineTo(r * 1.04, -r * 0.66);
  ctx.lineTo(r * 0.94, r * 0.26);
  ctx.lineTo(r * 0.36, r * 0.26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawChineseCourtyard(ctx, r, pal, isTown) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.58, r * (isTown ? 1.15 : 0.88), r * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.85;
  if (isTown) {
    // Paifang archway + side roof
    ctx.fillStyle = pal.wall;
    ctx.fillRect(-r * 0.95, -r * 0.12, r * 0.92, r * 0.66);
    ctx.fillStyle = pal.roof;
    ctx.beginPath();
    ctx.moveTo(-r * 1.15, -r * 0.08);
    ctx.lineTo(-r * 0.48, -r * 0.58);
    ctx.lineTo(r * 0.18, -r * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Gate arch on right
    ctx.strokeStyle = pal.roofAccent;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(r * 0.28, r * 0.54);
    ctx.lineTo(r * 0.28, -r * 0.42);
    ctx.moveTo(r * 0.88, r * 0.54);
    ctx.lineTo(r * 0.88, -r * 0.42);
    ctx.moveTo(r * 0.10, -r * 0.34);
    ctx.lineTo(r * 1.06, -r * 0.34);
    ctx.stroke();
  } else {
    // Simple rural Chinese tiled house cluster
    ctx.fillStyle = pal.wall;
    ctx.fillRect(-r * 0.68, -r * 0.05, r * 1.36, r * 0.58);
    ctx.fillStyle = pal.roof;
    ctx.beginPath();
    ctx.moveTo(-r * 0.94, 0);
    ctx.quadraticCurveTo(0, -r * 0.42, 0, -r * 0.68);
    ctx.quadraticCurveTo(0, -r * 0.42, r * 0.94, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

// ======================== WESTERN / SKYRIM / PARCHMENT ARCHITECTURAL SILHOUETTES ========================
function drawWesternCapitalCitadel(ctx, r, pal, elapsedSec) {
  // Multi-spired Gothic Imperial Keep + Flanking Turrets + Curtain Wall + Fluttering Heraldic Pennant!
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.84, r * 1.68, r * 0.44, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.95;

  // Flanking left & right castle towers
  for (const side of [-1, 1]) {
    const tx = side * r * 0.98;
    ctx.fillStyle = side < 0 ? pal.wall : pal.wallShade;
    ctx.fillRect(tx - r * 0.34, -r * 0.48, r * 0.68, r * 1.24);
    ctx.strokeRect(tx - r * 0.34, -r * 0.48, r * 0.68, r * 1.24);
    // Pointed turret roof
    ctx.fillStyle = pal.roof;
    ctx.beginPath();
    ctx.moveTo(tx - r * 0.44, -r * 0.44);
    ctx.lineTo(tx, -r * 1.18);
    ctx.lineTo(tx + r * 0.44, -r * 0.44);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Central curtain wall & crenellations
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.86, r * 0.05, r * 1.72, r * 0.72);
  ctx.strokeRect(-r * 0.86, r * 0.05, r * 1.72, r * 0.72);

  // Tall Central Donjon / Cathedral Keep
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.48, -r * 0.95, r * 0.96, r * 1.72);
  ctx.strokeRect(-r * 0.48, -r * 0.95, r * 0.96, r * 1.72);

  // Steep Imperial Spire Roof
  ctx.fillStyle = pal.roofAccent;
  ctx.beginPath();
  ctx.moveTo(-r * 0.58, -r * 0.92);
  ctx.lineTo(0, -r * 1.76);
  ctx.lineTo(r * 0.58, -r * 0.92);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Arched Stone Gatehouse Doorway
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.arc(0, r * 0.76, r * 0.28, Math.PI, 0);
  ctx.fill();

  // Fluttering Heraldic Pennant atop Keep
  const wave = Math.sin(elapsedSec * 3.4) * r * 0.14;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.76);
  ctx.lineTo(0, -r * 2.26);
  ctx.stroke();
  ctx.fillStyle = pal.banner;
  ctx.beginPath();
  ctx.moveTo(0, -r * 2.24);
  ctx.lineTo(r * 0.72, -r * 2.10 + wave);
  ctx.lineTo(0, -r * 1.92);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawWesternWalledCity(ctx, r, pal, seedHash = 0) {
  // Asymmetric Medieval Walled City Skyline (cathedral spire + varied timber gables + stone wall!)
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.74, r * 1.44, r * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;
  const flip = (seedHash & 1) ? -1 : 1;

  // Back spire / belfry slightly off-center for organic silhouette!
  const sx = flip * r * 0.28;
  ctx.fillStyle = pal.wall;
  ctx.fillRect(sx - r * 0.26, -r * 0.84, r * 0.52, r * 1.44);
  ctx.strokeRect(sx - r * 0.26, -r * 0.84, r * 0.52, r * 1.44);
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(sx - r * 0.34, -r * 0.82);
  ctx.lineTo(sx, -r * 1.46);
  ctx.lineTo(sx + r * 0.34, -r * 0.82);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Left & Right varied merchant townhouses
  const houses = [
    { x: -flip * r * 0.66, w: r * 0.76, h: r * 0.78, roofH: r * 0.50, col: pal.roofAccent },
    { x: flip * r * 0.78, w: r * 0.62, h: r * 0.64, roofH: r * 0.42, col: pal.roofLight },
    { x: -flip * r * 0.08, w: r * 0.68, h: r * 0.56, roofH: r * 0.38, col: pal.roof },
  ];
  for (const h of houses) {
    ctx.fillStyle = pal.wall;
    ctx.fillRect(h.x - h.w * 0.5, r * 0.64 - h.h, h.w, h.h);
    ctx.strokeRect(h.x - h.w * 0.5, r * 0.64 - h.h, h.w, h.h);
    ctx.fillStyle = h.col;
    ctx.beginPath();
    ctx.moveTo(h.x - h.w * 0.62, r * 0.64 - h.h + r * 0.04);
    ctx.lineTo(h.x, r * 0.64 - h.h - h.roofH);
    ctx.lineTo(h.x + h.w * 0.62, r * 0.64 - h.h + r * 0.04);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Low fortified stone curtain wall base
  ctx.fillStyle = pal.wallShade;
  ctx.fillRect(-r * 1.15, r * 0.36, r * 2.30, r * 0.34);
  ctx.strokeRect(-r * 1.15, r * 0.36, r * 2.30, r * 0.34);
  // Banner accent dot
  ctx.fillStyle = pal.banner;
  ctx.fillRect(sx - r * 0.14, -r * 0.56, r * 0.28, r * 0.22);
}

function drawWesternPortHarbor(ctx, r, pal, elapsedSec) {
  // Coastal Stone Lighthouse + Timber Wharf + Moored Sailing Vessel!
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.74, r * 1.40, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;

  // Tapered Stone Lighthouse Tower (left)
  ctx.fillStyle = pal.wall;
  ctx.beginPath();
  ctx.moveTo(-r * 0.92, r * 0.66);
  ctx.lineTo(-r * 0.78, -r * 0.92);
  ctx.lineTo(-r * 0.34, -r * 0.92);
  ctx.lineTo(-r * 0.20, r * 0.66);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Lantern room glow
  const glow = 0.75 + 0.25 * Math.sin(elapsedSec * 4.2);
  ctx.fillStyle = `rgba(255, 224, 130, ${glow})`;
  ctx.fillRect(-r * 0.74, -r * 1.16, r * 0.36, r * 0.26);
  // Conical cap
  ctx.fillStyle = pal.roofAccent;
  ctx.beginPath();
  ctx.moveTo(-r * 0.84, -r * 1.14);
  ctx.lineTo(-r * 0.56, -r * 1.48);
  ctx.lineTo(-r * 0.28, -r * 1.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Harbor warehouse & timber quay
  ctx.fillStyle = pal.wallShade;
  ctx.fillRect(-r * 0.16, r * 0.04, r * 0.74, r * 0.58);
  ctx.strokeRect(-r * 0.16, r * 0.04, r * 0.74, r * 0.58);
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(-r * 0.24, r * 0.06);
  ctx.lineTo(r * 0.21, -r * 0.32);
  ctx.lineTo(r * 0.66, r * 0.06);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Moored Sailboat Hull & Billowing Sail (right)
  ctx.fillStyle = pal.wood;
  ctx.beginPath();
  ctx.moveTo(r * 0.44, r * 0.42);
  ctx.lineTo(r * 1.26, r * 0.42);
  ctx.lineTo(r * 1.08, r * 0.72);
  ctx.lineTo(r * 0.56, r * 0.72);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f8f2e2';
  ctx.beginPath();
  ctx.moveTo(r * 0.82, -r * 0.66);
  ctx.quadraticCurveTo(r * 1.24, -r * 0.16, r * 1.14, r * 0.34);
  ctx.lineTo(r * 0.82, r * 0.34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawWesternFortress(ctx, r, pal) {
  // Crenellated Stone Hill-Citadel & Corner Bastion Keep
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.76, r * 1.32, r * 0.35, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.95;

  // Main notched battlement wall
  ctx.fillStyle = pal.wallShade;
  ctx.beginPath();
  ctx.moveTo(-r * 1.06, r * 0.70);
  ctx.lineTo(-r * 1.06, -r * 0.42);
  ctx.lineTo(-r * 0.72, -r * 0.42);
  ctx.lineTo(-r * 0.72, -r * 0.16);
  ctx.lineTo(-r * 0.36, -r * 0.16);
  ctx.lineTo(-r * 0.36, -r * 0.96);
  ctx.lineTo(r * 0.36, -r * 0.96);
  ctx.lineTo(r * 0.36, -r * 0.16);
  ctx.lineTo(r * 0.72, -r * 0.16);
  ctx.lineTo(r * 0.72, -r * 0.42);
  ctx.lineTo(r * 1.06, -r * 0.42);
  ctx.lineTo(r * 1.06, r * 0.70);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Battlement notches on central keep
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.36, -r * 0.96, r * 0.22, -r * 0.22);
  ctx.fillRect(-r * 0.11, -r * 0.96, r * 0.22, -r * 0.22);
  ctx.fillRect(r * 0.14, -r * 0.96, r * 0.22, -r * 0.22);

  // Portcullis arch
  ctx.fillStyle = pal.ink;
  ctx.beginPath();
  ctx.arc(0, r * 0.70, r * 0.30, Math.PI, 0);
  ctx.fill();

  // Heraldic shield on tower
  ctx.fillStyle = pal.banner;
  ctx.fillRect(-r * 0.18, -r * 0.64, r * 0.36, r * 0.34);
}

function drawWesternMarketTown(ctx, r, pal) {
  // Timber-framed Guildhall + Side Gable + Market Roofs
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.62, r * 1.18, r * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.85;

  // Main guildhall
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.88, -r * 0.24, r * 1.08, r * 0.82);
  ctx.strokeRect(-r * 0.88, -r * 0.24, r * 1.08, r * 0.82);
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(-r * 1.02, -r * 0.20);
  ctx.lineTo(-r * 0.34, -r * 0.86);
  ctx.lineTo(r * 0.34, -r * 0.20);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Second angled townhouse
  ctx.fillStyle = pal.wallShade;
  ctx.fillRect(r * 0.16, -r * 0.02, r * 0.74, r * 0.60);
  ctx.strokeRect(r * 0.16, -r * 0.02, r * 0.74, r * 0.60);
  ctx.fillStyle = pal.roofLight;
  ctx.beginPath();
  ctx.moveTo(r * 0.06, 0);
  ctx.lineTo(r * 0.53, -r * 0.54);
  ctx.lineTo(r * 1.00, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawWesternVillageCottages(ctx, r, pal, isHamlet) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.52, r * (isHamlet ? 0.86 : 1.05), r * 0.25, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.8;

  const drawCottage = (cx, cy, s, roofCol) => {
    ctx.fillStyle = pal.wall;
    ctx.fillRect(cx - s * 0.52, cy - s * 0.45, s * 1.04, s * 0.72);
    ctx.strokeRect(cx - s * 0.52, cy - s * 0.45, s * 1.04, s * 0.72);
    ctx.fillStyle = roofCol;
    ctx.beginPath();
    ctx.moveTo(cx - s * 0.68, cy - s * 0.42);
    ctx.lineTo(cx, cy - s * 1.02);
    ctx.lineTo(cx + s * 0.68, cy - s * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  if (isHamlet) {
    drawCottage(-r * 0.12, r * 0.24, r * 0.92, pal.wood);
  } else {
    drawCottage(-r * 0.42, r * 0.22, r * 0.86, pal.roof);
    drawCottage(r * 0.44, r * 0.30, r * 0.72, pal.wood);
  }
}

function drawWindmillAsset(ctx, r, pal, elapsedSec) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.70, r * 0.88, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.85;

  // Tapered mill tower
  ctx.fillStyle = pal.wall;
  ctx.beginPath();
  ctx.moveTo(-r * 0.52, r * 0.68);
  ctx.lineTo(-r * 0.34, -r * 0.56);
  ctx.lineTo(r * 0.34, -r * 0.56);
  ctx.lineTo(r * 0.52, r * 0.68);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Cap
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.arc(0, -r * 0.54, r * 0.36, Math.PI, 0);
  ctx.fill();
  ctx.stroke();

  // Slowly rotating 4-blade timber lattice sails!
  ctx.save();
  ctx.translate(0, -r * 0.48);
  ctx.rotate(elapsedSec * 0.65);
  ctx.strokeStyle = pal.wood;
  ctx.lineWidth = 1.15;
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI * 0.5);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r * 1.12);
    ctx.stroke();
    ctx.fillStyle = 'rgba(246, 236, 212, 0.88)';
    ctx.fillRect(0, -r * 1.06, r * 0.28, r * 0.74);
    ctx.strokeRect(0, -r * 1.06, r * 0.28, r * 0.74);
  }
  ctx.restore();
}

function drawAbbeySanctuary(ctx, r, pal) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.74, r * 1.18, r * 0.30, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;

  // Nave & cloister wing
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.92, -r * 0.05, r * 1.84, r * 0.74);
  ctx.strokeRect(-r * 0.92, -r * 0.05, r * 1.84, r * 0.74);
  // Central Bell-Tower & Spire
  ctx.fillRect(-r * 0.34, -r * 0.88, r * 0.68, r * 1.56);
  ctx.strokeRect(-r * 0.34, -r * 0.88, r * 0.68, r * 1.56);
  ctx.fillStyle = pal.roof;
  ctx.beginPath();
  ctx.moveTo(-r * 0.42, -r * 0.86);
  ctx.lineTo(0, -r * 1.62);
  ctx.lineTo(r * 0.42, -r * 0.86);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Rose window / gold cross finial
  ctx.fillStyle = pal.gold;
  ctx.beginPath();
  ctx.arc(0, -r * 0.38, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

function drawWatchtowerAsset(ctx, r, pal, elapsedSec) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.72, r * 0.78, r * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;
  ctx.fillStyle = pal.wallShade;
  ctx.beginPath();
  ctx.moveTo(-r * 0.48, r * 0.70);
  ctx.lineTo(-r * 0.36, -r * 0.88);
  ctx.lineTo(r * 0.36, -r * 0.88);
  ctx.lineTo(r * 0.48, r * 0.70);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Crenelated crown
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.46, -r * 1.06, r * 0.92, r * 0.24);
  ctx.strokeRect(-r * 0.46, -r * 1.06, r * 0.92, r * 0.24);
  // Flickering amber signal brazier
  const fl = 0.8 + 0.2 * Math.sin(elapsedSec * 7.5);
  ctx.fillStyle = `rgba(255, 166, 48, ${fl})`;
  ctx.beginPath();
  ctx.moveTo(-r * 0.22, -r * 1.06);
  ctx.quadraticCurveTo(0, -r * (1.58 * fl), r * 0.22, -r * 1.06);
  ctx.closePath();
  ctx.fill();
}

function drawMineAsset(ctx, r, pal) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.64, r * 0.96, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.9;
  // Rock hillside mound + dark arched shaft
  ctx.fillStyle = '#5a554e';
  ctx.beginPath();
  ctx.arc(0, r * 0.56, r * 0.92, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#151210';
  ctx.beginPath();
  ctx.arc(0, r * 0.56, r * 0.48, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  // Timber pithead framing beams
  ctx.strokeStyle = pal.wood;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-r * 0.54, r * 0.56);
  ctx.lineTo(-r * 0.46, -r * 0.14);
  ctx.lineTo(r * 0.46, -r * 0.14);
  ctx.lineTo(r * 0.54, r * 0.56);
  ctx.stroke();
  // Gold ore glint
  ctx.fillStyle = pal.gold;
  ctx.beginPath();
  ctx.arc(r * 0.48, r * 0.34, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

function drawCrossroadsInn(ctx, r, pal) {
  // Coaching Inn / Waystation with steep roof, chimney & hanging sign
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.56, r * 0.95, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.85;
  ctx.fillStyle = pal.wall;
  ctx.fillRect(-r * 0.64, -r * 0.12, r * 1.18, r * 0.66);
  ctx.strokeRect(-r * 0.64, -r * 0.12, r * 1.18, r * 0.66);
  // Warm amber tavern window
  ctx.fillStyle = '#ffcf70';
  ctx.fillRect(-r * 0.36, r * 0.10, r * 0.32, r * 0.24);
  // Roof
  ctx.fillStyle = pal.roofAccent;
  ctx.beginPath();
  ctx.moveTo(-r * 0.80, -r * 0.08);
  ctx.lineTo(-r * 0.05, -r * 0.68);
  ctx.lineTo(r * 0.70, -r * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Hanging signpost on right
  ctx.strokeStyle = pal.wood;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(r * 0.54, -r * 0.04);
  ctx.lineTo(r * 0.96, -r * 0.04);
  ctx.stroke();
  ctx.fillStyle = pal.gold;
  ctx.fillRect(r * 0.68, -r * 0.02, r * 0.26, r * 0.24);
}

function drawRuinsAsset(ctx, r, pal) {
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.62, r * 0.95, r * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.wallShade;
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 0.85;
  // Two weathered broken columns + cracked architrave
  ctx.fillRect(-r * 0.72, -r * 0.68, r * 0.32, r * 1.24);
  ctx.strokeRect(-r * 0.72, -r * 0.68, r * 0.32, r * 1.24);
  ctx.fillRect(r * 0.28, -r * 0.34, r * 0.32, r * 0.90);
  ctx.strokeRect(r * 0.28, -r * 0.34, r * 0.32, r * 0.90);
  // Tilted broken lintel
  ctx.beginPath();
  ctx.moveTo(-r * 0.84, -r * 0.68);
  ctx.lineTo(r * 0.10, -r * 0.54);
  ctx.lineTo(r * 0.06, -r * 0.32);
  ctx.lineTo(-r * 0.84, -r * 0.44);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// ======================== PUBLIC SETTLEMENT ASSET DISPATCHER ========================
export function drawIllustratedSettlementAsset(ctx, sx, sy, s, realmColor, overlay, scale, isSelected, isHovered, elapsedSec, styleMode = 0, isChineseScroll = false, miniature = false) {
  ctx.save();
  ctx.translate(sx, sy);

  const pal = assetPalette(realmColor, overlay, styleMode, isChineseScroll);
  const kind = s.kind || 'city';
  const seedHash = ((s.px || 0) * 31 + (s.py || 0) * 17) | 0;

  // Compact base scale — miniature mode renders legible delicate small towns, mills & villages even from Orbital zoom!
  const baseR = miniature
    ? (kind === 'town' || kind === 'abbey' || kind === 'inn' ? 4.6 : 3.6)
    : (kind === 'capital' ? 7.8
      : kind === 'city' || kind === 'port' || kind === 'fortress' || kind === 'citadel' ? 6.6
        : kind === 'sanctuary' || kind === 'abbey' ? 6.2
          : kind === 'town' ? 5.2
            : 4.5);
  const r = baseR * scale;

  // Pulsing golden ring for AllSim Player Current Location ("YOU ARE HERE")
  if (s.isPlayerHere && !miniature) {
    const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 3.6);
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.85 + pulse * 1.05), 0, Math.PI * 2);
    ctx.strokeStyle = overlay.accentGold;
    ctx.globalAlpha = 0.78 * (1 - pulse * 0.52);
    ctx.lineWidth = 2.0;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Selection / hover luminous ring
  if ((isSelected || isHovered) && !miniature) {
    ctx.beginPath();
    ctx.ellipse(0, r * 0.35, r * 1.85, r * 1.15, 0, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? 'rgba(229, 188, 105, 0.22)' : 'rgba(255, 255, 255, 0.14)';
    ctx.fill();
    ctx.strokeStyle = isSelected ? overlay.accentGold : '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  if (s.discovery === 'known') {
    ctx.globalAlpha *= 0.78;
  }

  if (isChineseScroll) {
    if (kind === 'capital') {
      drawChinesePalaceCapital(ctx, r, pal, elapsedSec);
      if (!miniature) drawVermilionSealChop(ctx, r * 1.48, -r * 0.92, r * 0.95);
    } else if (kind === 'sanctuary' || kind === 'abbey') {
      drawChinesePagoda(ctx, r * 1.02, pal, true);
    } else if (kind === 'fortress' || kind === 'citadel') {
      drawChineseCityGate(ctx, r * 0.95, pal);
    } else if (kind === 'port') {
      drawChinesePortWharf(ctx, r, pal);
    } else if (kind === 'city') {
      drawChineseCityGate(ctx, r, pal);
    } else if (kind === 'watchtower') {
      drawWatchtowerAsset(ctx, r, pal, elapsedSec);
    } else if (kind === 'mine') {
      drawMineAsset(ctx, r, pal);
    } else if (kind === 'ruin') {
      drawRuinsAsset(ctx, r, pal);
    } else if (kind === 'mill') {
      drawWindmillAsset(ctx, r, pal, elapsedSec);
    } else {
      drawChineseCourtyard(ctx, r, pal, kind === 'town' || kind === 'inn');
    }
    ctx.restore();
    return;
  }

  // Western / Skyrim / Parchment / War Room Architectural Silhouettes
  if (kind === 'capital') {
    drawWesternCapitalCitadel(ctx, r, pal, elapsedSec);
  } else if (kind === 'city') {
    drawWesternWalledCity(ctx, r, pal, seedHash);
  } else if (kind === 'port') {
    drawWesternPortHarbor(ctx, r, pal, elapsedSec);
  } else if (kind === 'fortress' || kind === 'citadel') {
    drawWesternFortress(ctx, r, pal);
  } else if (kind === 'sanctuary' || kind === 'abbey') {
    drawAbbeySanctuary(ctx, r, pal);
  } else if (kind === 'town') {
    drawWesternMarketTown(ctx, r, pal);
  } else if (kind === 'mill') {
    drawWindmillAsset(ctx, r, pal, elapsedSec);
  } else if (kind === 'watchtower') {
    drawWatchtowerAsset(ctx, r, pal, elapsedSec);
  } else if (kind === 'mine') {
    drawMineAsset(ctx, r, pal);
  } else if (kind === 'inn') {
    drawCrossroadsInn(ctx, r, pal);
  } else if (kind === 'ruin') {
    drawRuinsAsset(ctx, r, pal);
  } else {
    drawWesternVillageCottages(ctx, r, pal, kind === 'hamlet');
  }

  ctx.restore();
}

// ======================== ILLUSTRATED LANDSCAPE & WORLD ASSETS GALLERY ========================

// Hand-drawn illustrated forest tree cluster (Pine, Oak, Palm, Ink-Brush Pine, Bamboo)!
export function drawIllustratedTreeCluster(ctx, sx, sy, species, scale, styleMode, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = alpha;

  const isPaper = styleMode === 1;
  const isChinese = styleMode === 4;
  const isDark = styleMode === 3 || styleMode === 5;

  const r = 4.9 * scale;
  if (isChinese) {
    // Classical Song-dynasty sumi-e ink pine / bamboo brush strokes (松竹)
    ctx.strokeStyle = '#182b26';
    ctx.fillStyle = species === 'bamboo' ? '#2b5944' : '#1b3b34';
    ctx.lineWidth = 0.85;
    if (species === 'bamboo') {
      for (const ox of [-r * 0.45, 0, r * 0.45]) {
        ctx.beginPath();
        ctx.moveTo(ox, r * 0.5);
        ctx.lineTo(ox + r * 0.1, -r * 1.0);
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(ox + r * 0.22, -r * 0.55, r * 0.34, r * 0.12, -0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Layered ink scholar pine crown
      ctx.beginPath();
      ctx.moveTo(0, r * 0.55);
      ctx.quadraticCurveTo(-r * 0.12, 0, 0, -r * 0.65);
      ctx.stroke();
      for (const [ox, oy, rx, ry] of [[0, -r * 0.68, r * 0.82, r * 0.28], [-r * 0.38, -r * 0.24, r * 0.58, r * 0.22], [r * 0.36, -r * 0.36, r * 0.56, r * 0.22]]) {
        ctx.beginPath();
        ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    return;
  }

  // Soft ground shadow so illustrated groves pop cleanly over green forest terrain!
  ctx.fillStyle = isPaper ? 'rgba(40, 28, 12, 0.20)' : 'rgba(6, 12, 6, 0.32)';
  ctx.beginPath();
  ctx.ellipse(r * 0.12, r * 0.38, r * 1.15, r * 0.34, 0, 0, Math.PI * 2);
  ctx.fill();

  if (species === 'pine') {
    // Layered Nordic / Alpine Pine Trio
    const pineCol = isPaper ? '#3a4a2c' : isDark ? '#1e3c3a' : '#183820';
    const pineHi = isPaper ? '#5c6f46' : isDark ? '#326460' : '#3d7444';
    const inkCol = isPaper ? 'rgba(38, 28, 16, 0.72)' : 'rgba(8, 14, 9, 0.78)';
    const trees = [[-r * 0.52, r * 0.14, 0.76], [r * 0.48, r * 0.18, 0.72], [0, 0, 1.0]];
    for (const [ox, oy, s] of trees) {
      const tr = r * s;
      ctx.fillStyle = pineCol;
      ctx.strokeStyle = inkCol;
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      ctx.moveTo(ox, oy - tr * 1.42);
      ctx.lineTo(ox + tr * 0.62, oy + tr * 0.35);
      ctx.lineTo(ox - tr * 0.62, oy + tr * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = pineHi;
      ctx.beginPath();
      ctx.moveTo(ox, oy - tr * 1.42);
      ctx.lineTo(ox - tr * 0.52, oy + tr * 0.30);
      ctx.lineTo(ox, oy + tr * 0.12);
      ctx.closePath();
      ctx.fill();
    }
  } else if (species === 'palm') {
    // Tropical Palm Frond Cluster
    ctx.strokeStyle = isPaper ? '#4d3922' : '#4a3520';
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(0, r * 0.52);
    ctx.quadraticCurveTo(r * 0.20, -r * 0.10, r * 0.08, -r * 0.72);
    ctx.stroke();
    ctx.strokeStyle = isPaper ? '#3f572a' : '#3d7d38';
    ctx.lineWidth = 1.15;
    for (const a of [-2.4, -1.6, -0.8, -0.1, 0.5]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.08, -r * 0.72);
      ctx.quadraticCurveTo(r * 0.08 + Math.cos(a) * r * 0.55, -r * 0.72 + Math.sin(a) * r * 0.45 - r * 0.15, r * 0.08 + Math.cos(a) * r * 0.92, -r * 0.72 + Math.sin(a) * r * 0.65);
      ctx.stroke();
    }
  } else {
    // Broadleaf Temperate Oak / Woodland Grove (rounded sunlit canopies + dark shaded under-boughs)
    const canopyDark = isPaper ? '#44522f' : isDark ? '#1c3932' : '#1b3a1c';
    const canopyLight = isPaper ? '#707d4c' : isDark ? '#346355' : '#4f823c';
    const inkCol = isPaper ? 'rgba(42, 30, 14, 0.70)' : 'rgba(9, 16, 8, 0.72)';
    const trunks = [[-r * 0.44, r * 0.18, 0.78], [r * 0.44, r * 0.22, 0.74], [0, 0, 0.96]];
    for (const [ox, oy, s] of trunks) {
      const tr = r * s;
      ctx.strokeStyle = '#3d2a19';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(ox, oy + tr * 0.48);
      ctx.lineTo(ox, oy - tr * 0.06);
      ctx.stroke();

      ctx.fillStyle = canopyDark;
      ctx.strokeStyle = inkCol;
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      ctx.arc(ox, oy - tr * 0.36, tr * 0.58, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = canopyLight;
      ctx.beginPath();
      ctx.arc(ox - tr * 0.18, oy - tr * 0.52, tr * 0.38, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// Detailed Illustrated Sailing Ship / Chinese Junk with Animated Trailing V-Wake!
export function drawIllustratedShip(ctx, sx, sy, angle, scale, isChineseScroll, styleMode, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = alpha;

  const isPaper = styleMode === 1;
  // Subtle V-shaped sea wake aligned behind vessel travel direction
  ctx.save();
  ctx.rotate(angle);
  ctx.strokeStyle = isPaper || isChineseScroll ? 'rgba(65, 95, 95, 0.45)' : 'rgba(215, 240, 255, 0.48)';
  ctx.lineWidth = 1.0;
  ctx.beginPath();
  ctx.moveTo(-4 * scale, 0);
  ctx.lineTo(-14 * scale, -4.4 * scale);
  ctx.moveTo(-4 * scale, 0);
  ctx.lineTo(-14 * scale, 4.4 * scale);
  ctx.stroke();
  ctx.restore();

  // Upright miniature vessel silhouette (facing right or left along travel direction!)
  const dir = Math.cos(angle) >= 0 ? 1 : -1;
  ctx.scale(dir * scale, scale);
  ctx.strokeStyle = isPaper || isChineseScroll ? '#231c15' : '#121820';
  ctx.lineWidth = 0.9;

  // Hull
  ctx.fillStyle = isChineseScroll ? '#5a3a22' : '#6c4428';
  ctx.beginPath();
  ctx.moveTo(-6.2, 1.0);
  ctx.lineTo(6.6, 0.5);
  ctx.lineTo(4.6, 3.6);
  ctx.lineTo(-4.8, 3.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (isChineseScroll) {
    // Traditional slatted Chinese Junk sail
    ctx.fillStyle = '#f6eed7';
    ctx.beginPath();
    ctx.moveTo(-1.0, -7.8);
    ctx.lineTo(4.2, -5.6);
    ctx.lineTo(3.4, 0.6);
    ctx.lineTo(-1.4, 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(40, 32, 24, 0.45)';
    ctx.lineWidth = 0.6;
    for (const ry of [-4.6, -2.8, -1.0]) {
      ctx.beginPath();
      ctx.moveTo(-1.2, ry);
      ctx.lineTo(3.8, ry);
      ctx.stroke();
    }
  } else {
    // Twin-mast medieval carrack / billowing square sails
    ctx.fillStyle = isPaper ? '#f7efda' : '#eef5fb';
    ctx.beginPath();
    ctx.moveTo(0.2, -8.2);
    ctx.quadraticCurveTo(4.4, -4.0, 3.2, 0.6);
    ctx.lineTo(-0.4, 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-3.2, -5.8);
    ctx.quadraticCurveTo(-0.4, -3.2, -1.2, 0.6);
    ctx.lineTo(-3.6, 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Red masthead pennant
    ctx.fillStyle = '#c83e32';
    ctx.beginPath();
    ctx.moveTo(0.2, -8.2);
    ctx.lineTo(3.6, -7.4);
    ctx.lineTo(0.2, -6.6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// Illustrated Ancient Standing Stones / Wild Highland Monoliths (zero lore, pure natural archaeology!)
export function drawStandingStones(ctx, sx, sy, scale, styleMode, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = alpha;
  const r = 4.2 * scale;
  ctx.fillStyle = styleMode === 1 ? '#7d725d' : styleMode === 4 ? '#4d5b58' : '#7b828a';
  ctx.strokeStyle = 'rgba(18, 18, 18, 0.72)';
  ctx.lineWidth = 0.85;
  const stones = [
    [-r * 0.68, r * 0.20, r * 0.34, r * 0.82, -0.14],
    [0, 0, r * 0.42, r * 1.18, 0.05],
    [r * 0.64, r * 0.24, r * 0.32, r * 0.74, 0.18],
  ];
  for (const [x, y, w, h, rot] of stones) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(-w * 0.5, h * 0.35);
    ctx.lineTo(-w * 0.36, -h * 0.65);
    ctx.lineTo(w * 0.15, -h * 0.72);
    ctx.lineTo(w * 0.5, h * 0.35);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

// Animated River Waterfall Mist Cascade (where rivers plunge down cliffs!)
export function drawWaterfallMist(ctx, sx, sy, scale, elapsedSec, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = alpha;
  const r = 4.0 * scale;
  ctx.strokeStyle = 'rgba(225, 246, 255, 0.82)';
  ctx.lineWidth = 1.2;
  const shimmer = (elapsedSec * 14) % 4;
  for (const ox of [-r * 0.38, 0, r * 0.38]) {
    ctx.beginPath();
    ctx.moveTo(ox, -r * 0.7);
    ctx.lineTo(ox, r * 0.4 + shimmer * 0.18);
    ctx.stroke();
  }
  const puff = 0.85 + 0.15 * Math.sin(elapsedSec * 4.5);
  ctx.fillStyle = 'rgba(240, 250, 255, 0.58)';
  ctx.beginPath();
  ctx.ellipse(0, r * 0.55, r * 0.95 * puff, r * 0.34 * puff, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// Antique Engraved Cartographic Sea Compass / Song-Dynasty Sea Wave Scroll (Parchment & Chinese Scroll ocean!)
export function drawCartographicSeaOrnament(ctx, sx, sy, scale, isChineseScroll, alpha) {
  if (alpha <= 0.02) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.globalAlpha = alpha;
  const r = 16 * scale;
  ctx.strokeStyle = isChineseScroll ? 'rgba(34, 68, 70, 0.46)' : 'rgba(62, 46, 28, 0.36)';
  ctx.lineWidth = 0.95;

  if (isChineseScroll) {
    // Classical Song-dynasty 3-row overlapping concentric fan-wave motif (传统海水纹)
    const rows = [
      { y: -r * 0.18, xs: [-r * 0.46, r * 0.46] },
      { y: r * 0.08, xs: [-r * 0.92, 0, r * 0.92] },
      { y: r * 0.34, xs: [-r * 0.46, r * 0.46] },
    ];
    for (const row of rows) {
      for (const cx of row.xs) {
        for (const frac of [0.46, 0.31, 0.16]) {
          ctx.beginPath();
          ctx.arc(cx, row.y, r * frac, Math.PI * 1.08, Math.PI * 1.92, false);
          ctx.stroke();
        }
      }
    }
  } else {
    // Delicate antique engraved 8-point mariner's rhumb compass rose
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const len = i % 2 === 0 ? r * 1.12 : r * 0.74;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * len, Math.sin(a) * len);
      ctx.stroke();
    }
  }
  ctx.restore();
}
