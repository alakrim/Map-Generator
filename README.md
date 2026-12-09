# ATLAS — Living 3D Text-to-Map Cartography Engine

**ATLAS** is a real-time WebGL2 + 2D cartographic engine and studio that turns natural text descriptions (or structured world states such as [AllSim](https://github.com/alakrim/AllSim)) into living, zoomable 3D/2.5D worlds—blending **Skyrim's sculpted topographic relief and drifting clouds** with **Age of Civilizations' borders, provinces, diplomacy, and shifting history**.

Zero build step. Zero external runtime dependencies. Runs offline in desktop browsers, mobile WebViews (Capacitor/Android), and Node.js test environments.

---

## Highlights

- **Text-to-Map Semantic Engine ([`src/core/parser.js`](src/core/parser.js))**: Extracts realms, governments, diplomatic stances (wars, alliances, rivalries, vassals), capitals, fortresses, ports, seas, mountain ridges, compass placements, explicit trade routes, era, climate, and world archetype deterministically from plain prose—with an optional BYOK OpenRouter AI Architect enhancer.
- **Geological, Hydrological & Climatic Terrain ([`src/core/terrain.js`](src/core/terrain.js))**: Domain-warped continents across 10 archetypes (`fjordland`, `inland_sea`, `archipelago`, `twin_continents`, `volcanic_rim`, `mountain_basin`, `river_delta`, `peninsula`, `pangaea`, `continental`), ridged multifractal mountain spines, thermal erosion, steepest-descent river carving, signed shoreline distance fields, ambient occlusion, and continuous biome simulation.
- **Organic Geodesic Borders & Grand Strategy ([`src/core/geopolitics.js`](src/core/geopolitics.js))**: Cost-weighted multi-source Dijkstra watershed provinces with cellular smoothing so borders naturally follow mountain ridges, rivers, and coastlines; curved empire typography along principal axes; terrain-aware A* roads, mountain passes, and maritime sea lanes; shortest-path Route Planner.
- **Real-Time WebGL2 3D Engine ([`src/renderer/`](src/renderer/))**:
  - Displaced 3D relief mesh with smooth per-pixel height normals & 4-tap bilinear political borders.
  - Real-time drifting volumetric clouds with sun-projected moving ground shadows and **Skyrim dive-through parting** as you zoom down into valleys.
  - Dynamic Time-of-Day sun arc (Dawn → Noon → Golden Hour → Dusk → Moonlit Night with glowing city lights & starfield) + 3D atmospheric weather particles (snow, mist, embers, storm, sandstorm).
  - Smooth damped orbital/tactical 3D camera supporting mouse pan/zoom-to-cursor/right-drag orbit, keyboard flight (`WASD`/`Q`/`E`/`R`), and mobile touch pinch-zoom + tilt.
- **Six Distinct Artistic Styles ([`src/styles/themes.js`](src/styles/themes.js))**:
  1. **Skyrim Atlas** — Dramatic Nordic 3D peaks, glistening animated water, sweeping cloud shadows.
  2. **Illuminated Parchment** — Aged vellum texture, concentric hand-inked coastal wave ripples, watercolor washes & sepia ridge ink.
  3. **Age of Empires** — High-contrast jewel-tone sovereignty fills, crisp inner-bevel borders, province lines.
  4. **Obsidian War Room** — Carved slate & burnished brass topographic contours harmonized with AllSim's Navy Codex palette.
  5. **Celestial Ink Scroll** — East Asian sumi-e jade mountains, calligraphic ink ridge edges, valley mist & vermilion borders.
  6. **Orbital Recon** — High-altitude satellite shading, vector contours & glowing city constellations.
- **Six Interactive Map Modes**: `Imperial (Hybrid)` · `Physical (Terrain)` · `Political` · `Diplomacy` · `Trade & Prosperity` · `Fog of War`.
- **Era Chronicle History Simulator ([`src/core/simulation.js`](src/core/simulation.js))**: Press Play (or `Space`) to watch borders expand, wars reshape frontlines, and treaties sign across decades—with lossless timeline scrubbing back to Year 0.
- **First-Class AllSim Adapter ([`src/core/allsim-adapter.js`](src/core/allsim-adapter.js))**: Directly ingests an AllSim Run state (`world/geography.json`, `settlements.json`, `factions.json`, `time/clock.json`, and `actors/places_known.json` for live Fog of War, exact `travelMinutes`, player location beacon, and local districts).

---

## Quick Start

Serve locally (no build or install step required):

```bash
npm run serve
# Open http://localhost:8787
```

Run the automated test suite (Node.js 20+):

```bash
npm test
```

---

## Embedding in AllSim (or Any Web App)

Import directly as a native ES module:

```js
import { createMapEngine } from './Map-Generator/src/index.js';

const map = createMapEngine(document.getElementById('map-container'), {
  style: 'warroom', // skyrim | parchment | political | warroom | celestial | orbital
  mode: 'fog',      // hybrid | terrain | political | diplomacy | prosperity | fog
});

// 1. Direct AllSim Run integration (auto Fog of War from places_known.json!)
map.loadAllSim(allSimRunState, {
  actorId: allSimRunState.meta.ui.userActorId,
  fogOfWar: true,
});

// 2. Or generate any world directly from plain text
map.loadFromText(
  'A shattered northern empire of frozen fjords. In the west lies the Iron Crown of Vaelor...'
);

// React to user clicks on settlements, provinces, or realms
map.on('select', ({ kind, settlement, province, realm }) => {
  console.log(kind, settlement?.name, province?.name, realm?.name);
});

// Update discovery dynamically as the player explores in AllSim
map.setFogOfWar(knownLocationIds, visitedLocationIds, currentPlayerLocationId);
```

---

## Controls

| Action | Desktop | Touch / Mobile |
|---|---|---|
| Pan | Left-drag or `WASD` / Arrows | 1-finger drag |
| Zoom (dives through clouds) | Mouse wheel or `+` / `−` | 2-finger pinch |
| Orbit & Tilt (3D Horizon) | Right-drag, Shift-drag, or `Q`/`E` | 2-finger twist / vertical drag |
| Inspect Settlement / Realm | Click | Tap |
| Fly to Location | Double-click | Double-tap or Atlas Index |
| Play / Pause Era Chronicle | `Space` | Timeline play button |
| Reset View / True North | `R` or Click Compass Rose | Reset / Compass button |
