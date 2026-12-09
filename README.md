# ATLAS — Living 3D Text-to-Map Cartography Engine

**ATLAS** is a real-time WebGL2 + 2D cartographic engine and studio that turns explicit geographic and geopolitical instructions (or structured simulation states such as [AllSim](https://github.com/alakrim/AllSim)) into ultra-crisp, zoomable 3D/2.5D worlds—combining **Skyrim's rugged 3D alpine relief and drifting clouds**, **Age of Civilizations' razor-sharp borders**, and classical **Chinese Cultivation Scrolls (青绿山水 · *Qinglü Shanshui*)**.

Zero build step. Zero external runtime dependencies. Offline-first for desktop browsers, mobile WebViews (Capacitor/Android), and Node.js.

---

## Strict Zero-Invention Charter

ATLAS is strictly a **map renderer and spatial generator**—it **never** fabricates factions, alliances, wars, settlements, populations, or historical conquests on its own:

- If your instructions specify **0 factions** (`scope: 'physical'`), ATLAS renders pure physical terrain with zero borders.
- Only explicitly declared territories, settlements, relations, and routes appear on the map.
- Mandatory map parameters (`landform`, `climateId`, `style`, `scope`, and at least 1 explicit territory when `scope === 'political'`) are enforced via [`validateMapSpec`](src/core/spec.js). Missing mandatory information raises [`MissingMapSpecError`](src/core/spec.js) in the SDK and opens an interactive prompt in the Studio UI instead of guessing.

---

## Highlights

- **Ultra-Crisp Multi-Scale 3D Terrain ([`src/core/terrain.js`](src/core/terrain.js), [`src/renderer/shaders.js`](src/renderer/shaders.js))**:
  - `512×512` geological heightfields across 10 landforms (`karst_peaks`, `fjordland`, `continent`, `inland_sea`, `twin_continents`, `archipelago`, `mountain_basin`, `river_delta`, `peninsula`, `pangaea`).
  - Mipmapped GPU detail atlas ([`createDetailAtlasTexture`](src/renderer/textures.js)) delivering faceted rock crags, Worley individual tree-crown forest canopies, eroded earth grit, and copperplate/sumi-e ink hatching visible from orbital view down to low-angle close-ups.
  - Raymarched cast mountain valley shadows, multi-radius horizon ambient occlusion, organic sub-texel coastal detail, and real-time drifting volumetric clouds with **Skyrim dive-through parting**.
- **Razor-Sharp Smooth Borders ([`src/core/geopolitics.js`](src/core/geopolitics.js))**:
  - High-speed TypedArray geodesic watershed flood-fill, 2-pass Euclidean Chamfer border SDFs with Gaussian smoothing, ocean-aware normalized LUT blending, and screen-space `fwidth()` anti-aliased borders (zero staircase artifacts at any zoom).
  - Host-authoritative mutation hooks (`updateTerritories`, `updateRelations`) so host simulations like AllSim own geopolitical truth.
- **Six Museum-Grade Artistic Styles ([`src/styles/themes.js`](src/styles/themes.js))**:
  1. **Cultivation Scroll (`xianxia` · 青绿山水)** — Aged silk scroll, ochre foothills (`赭石`), malachite jade (`石绿`), mineral azurite karst peaks (`石青`), sumi-e *cunfa* cliff strokes (`皴法`), *taidian* ink pine dots (`苔点`), scalloped curling sea waves (`水纹`), valley cloud-sea (`云海`), vermilion cinnabar borders, carved square seal-chop stamps (`印章`), and upturned-eave pagodas.
  2. **Skyrim Atlas (`skyrim`)** — Rugged alpine crags, pine canopies, cast valley shadows, glistening water, and drifting cloud layers.
  3. **Illuminated Parchment (`parchment`)** — Aged vellum, copperplate mountain cross-hatching, stippled woodland dots, and concentric coastal ink ripples.
  4. **Age of Empires (`political`)** — High-contrast sovereignty fills and crisp borders over textured hillshade.
  5. **Obsidian War Room (`warroom`)** — Etched brass elevation contours and bathymetry tuned to AllSim's Navy Codex palette.
  6. **Orbital Recon (`orbital`)** — High-altitude satellite shading, vector contours, and night city-light constellations.
- **Five Interactive Map Modes**: `Relief + Borders` · `Physical` · `Political` · `Relations` · `Fog of War`.
- **First-Class AllSim Adapter ([`src/core/allsim-adapter.js`](src/core/allsim-adapter.js))**: Directly ingests `world/geography.json`, `settlements.json`, `factions.json`, `time/clock.json`, and `actors/places_known.json` with live Fog of War, exact `travelMinutes`, player beacon, and zero fabricated metrics.

---

## Quick Start

Serve locally (no build or install step required):

```bash
npm run serve
# Open http://localhost:8787
```

Or build a single double-clickable offline HTML bundle (`dist/atlas-standalone.html`):

```bash
npm run build:standalone
```

Run the automated test suite (Node.js 20+):

```bash
npm test
```

---

## Embedding in AllSim (or Any Web App)

```js
import { createMapEngine } from './Map-Generator/src/index.js';

const map = createMapEngine(document.getElementById('map-container'), {
  style: 'xianxia', // skyrim | xianxia | parchment | political | warroom | orbital
  mode: 'hybrid',   // hybrid | terrain | political | diplomacy | fog
});

// 1. Direct AllSim Run integration (zero invented entities + live Fog of War!)
map.loadAllSim(allSimRunState, {
  actorId: allSimRunState.meta.ui.userActorId,
  fogOfWar: true,
});

// 2. Strict Text-to-Map generation (returns { ok: false, missing } if mandatory fields are absent)
const res = map.loadFromText('Title: Nine-Heavens Spirit Mountains...', {
  landform: 'karst_peaks',
  climateId: 'misty_highland',
  style: 'xianxia',
  scope: 'physical', // or 'political' with explicit realms
});
if (!res.ok) {
  console.log('Ask user for mandatory parameters:', res.missing);
}

// 3. Push authoritative territory/relation updates from your simulation
map.updateRelations('fac_crown', { fac_ferrymen: 'war' });
map.setFogOfWar(knownLocationIds, visitedLocationIds, currentPlayerLocationId);
```

---

## Controls

| Action | Desktop | Touch / Mobile |
|---|---|---|
| Pan | Left-drag or `WASD` / Arrows | 1-finger drag |
| Zoom (dives through clouds) | Mouse wheel or `+` / `−` | 2-finger pinch |
| Orbit & Tilt (3D Horizon) | Right-drag, Shift-drag, or `Q`/`E` | 2-finger twist / vertical drag |
| Inspect Territory / Place | Click | Tap |
| Fly to Location | Double-click | Double-tap or Atlas Index |
| Reset View / True North | `R` or Click Compass Rose | Reset / Compass button |
