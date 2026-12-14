# ATLAS — Living 3D Text-to-Map Cartography Engine

**ATLAS** is a real-time WebGL2 + 2D cartographic engine and studio that turns explicit geographic and geopolitical instructions (or structured simulation states such as [AllSim](https://github.com/alakrim/AllSim)) into ultra-crisp, zoomable 3D/2.5D worlds—combining **Skyrim's rugged 3D alpine relief and drifting clouds**, **Age of Civilizations' razor-sharp borders**, and classical **Chinese Cultivation Scrolls (青绿山水 · *Qinglü Shanshui*)**.

Zero build step. Zero external runtime dependencies. Offline-first for desktop browsers, mobile WebViews (Capacitor/Android), and Node.js.

---

## WebGL detail budgets

Choose a fixed budget at construction with `createMapEngine(element, { quality: 'medium' })`. The default is `high`. The host controls resolution separately.

| Quality | Hardware terrain grid | Cloud layers in the cultivation terrain view |
| --- | --- | --- |
| High | 280 × 280 | Two |
| Medium | 192 × 192 | One |
| Low | 128 × 128 | Drifting banks in the terrain shader |

Medium and Low divide the continuous camera-focused grid into 64 tiles. The renderer rejects offscreen terrain and groups road segments by their bounds. Two RGBA8 textures store gradients, three directional horizon slopes and mineral colour at eight bytes per terrain cell. A 512 × 512 world uses 2 MiB for these fields. They rebuild on world replacement and WebGL restoration. Time of day, flowing water, cloud motion and political layers remain live. Horizon slopes approximate shadows, so fine shadows on steep faces can differ from High.

## Game maps in Studio and the SDK

Choose **New Blank**, enter a prompt under **Map Spec**, then click **Forge Map**. Try “seven pirate islands”, “a medieval kingdom with 5 cities”, or “a hillside favela”. The Studio suggests missing terrain, climate, visual style and scope for these game prompts. Its selectors override suggestions. The SDK keeps strict validation by default. Pass `{ gameDefaults: true }` to opt in.

The four editable examples are **The Salt Chain**, **The Last Bell**, **Crown of Ash** and **Morro do Sol**. Use **Atlas Index** to fly to a city, inspect its story and zoom to street level. In The Last Bell, **Simulate next visit** advances through the declared places in order.

### Writing prompts

The parser uses keywords and named places. No external model or account is required. Add one line per story detail after the geography. Lore text does not influence the climate, geography or seed.

```text
A medieval kingdom with the city of Greyhaven.
Lore: Greyhaven | The old market floods with every spring tide.
District: Greyhaven | Ropewalk | The sailmakers keep a record of every ship.
```

Add `Visited: Greyhaven` to enable black fog. List multiple visited names separated by commas. With game defaults, a mystery prompt starts at its first named settlement when no history is specified. A JSON map with `visitedOnly: true` starts black until a visit or player location is provided.

### Structured input for game hosts and AI authors

Paste JSON in the same box or pass a JSON string to `loadFromText`. This example also works as the second argument of `generateWorldFromText('', spec)`.

```json
{
  "title": "The Grey Tide",
  "seed": 981,
  "landform": "archipelago",
  "climateId": "tropical_lush",
  "style": "parchment",
  "scope": "physical",
  "islands": [
    { "name": "Lantern Cay", "anchor": { "x": 0.28, "y": 0.4 }, "radius": 0.21 },
    { "name": "High Reef", "anchor": { "x": 0.74, "y": 0.65 }, "radius": 0.17 }
  ],
  "settlements": [
    { "id": "quay", "name": "Old Quay", "kind": "port", "direction": "west",
      "architecture": "medieval", "lore": "The stones came from a sunken fortress.",
      "districts": [{ "id": "arch", "name": "Salt Arch", "type": "gate", "lore": "A tide mark runs above the arch." }] },
    { "id": "hill", "name": "Alto", "kind": "city", "direction": "east", "architecture": "favela" }
  ],
  "explicitRoutes": [{ "fromId": "quay", "toId": "hill", "kind": "sea", "travelMinutes": 85 }],
  "visitedOnly": true,
  "playerLocationId": "quay",
  "visitedIds": ["quay", "arch"]
}
```

- Coordinates run from 0 to 1 from the upper left. Settlement anchors are preferences adjusted for terrain and spacing. Island anchors are fixed. Use `islandCount` from 1 to 32 instead of `islands` for seeded placement. Overlapping authored radii can merge landmasses.
- Set `architecture` globally or per settlement. Medieval districts have angled walls and road approaches. Favela districts have dense stepped blocks and winding lanes. Buildings are projected cartographic details, with lot data available on `settlement.district`. They represent building exteriors only.
- Use `engine.visitLocation('hill')` to accumulate a visit, or `engine.setVisitedLocations(['quay'], 'quay')` to restore a save. These methods enable visited-only mode. A district ID also reveals its parent. Use `engine.loadAllSim(run, { visitedOnly: true })` for discovery driven by actor data. Standard fog still supports rumors.
- Visited-only mode locks the view to fog, hides custom paths, zones and overlay plugins, and suppresses weather. It is a display filter. The authoring prompt, SDK world and JSON export still contain the full story. Keep secrets server-side if players must never receive them.

## Strict Zero-Invention Charter

ATLAS is strictly a **map renderer and spatial generator**—it **never** fabricates factions, alliances, wars, settlements, populations, or historical conquests on its own:

- If your instructions specify **0 factions** (`scope: 'physical'`), ATLAS renders pure physical terrain with zero borders.
- Only explicitly declared territories, settlements, relations, and routes appear on the map.
- Mandatory map parameters (`landform`, `climateId`, `style`, `scope`, and at least 1 explicit territory when `scope === 'political'`) are enforced via [`validateMapSpec`](src/core/spec.js). Missing mandatory information raises [`MissingMapSpecError`](src/core/spec.js) in the SDK and opens an interactive prompt in the Studio UI when no game shortcut applies.

---

## Highlights

- **Ultra-Crisp Multi-Scale 3D Terrain & Relief Profiles ([`src/core/terrain.js`](src/core/terrain.js), [`src/renderer/shaders.js`](src/renderer/shaders.js))**:
  - `512×512` geological heightfields across 11 landforms (`plains_heartland`, `continent`, `karst_peaks`, `fjordland`, `inland_sea`, `twin_continents`, `archipelago`, `mountain_basin`, `river_delta`, `peninsula`, `pangaea`).
  - Profile-faithful relief sculpting (`lowland` habitable river plains & rolling hills, `balanced` valleys & spines, `mountainous` dramatic alpine/karst ranges) so prompts like *"a busy empire with many cities"* generate verdant fertile basins instead of wall-to-wall mountains.
  - Mipmapped GPU detail atlas ([`createDetailAtlasTexture`](src/renderer/textures.js)), raymarched cast shadows, terrain-following 3D camera elevation (`targetY`), and real-time drifting volumetric clouds with **Skyrim dive-through parting**.
- **True 4-Tier Progressive Zoom LOD ([`src/core/geopolitics.js`](src/core/geopolitics.js), [`src/renderer/overlay-2d.js`](src/renderer/overlay-2d.js), [`src/renderer/shaders.js`](src/renderer/shaders.js))**:
  - **Orbital (`150–400 km`)**: Macro continents, smooth Chamfer-Gaussian borders, curved empire banners, major walled capitals/cities/ports, and gilded imperial highways.
  - **Regional (`60–150 km`)**: Secondary dashed country lanes, market towns, animated trade caravans & ships, and sharpening agricultural patchwork fields (or terraced emerald rice paddies `梯田` in Chinese scroll style).
  - **Local (`25–60 km`)**: Farming villages, hillside watchtowers & mines, stone arch river bridges, mountain summit spot elevations (`▲ 1,812m`), and close-up fine topographic contours.
  - **District (`5–40 km`)**: Dense 3D-shaded terracotta/slate/Chinese pitched rooftops, curved stone boulevards, perimeter curtain walls & bastion towers, coastal harbor piers, and radial **City Quarters** (`Citadel Keep`, `Grand Market`, `Artisan Ward`, `Sword Terrace`, `Mountain Gate`, or exact AllSim `settlement.children`).
- **Faithful Urbanization Without Rival Fabrication**:
  - Supports explicit `urbanDensity` (`explicit`, `sparse`, `moderate`, `busy`, `metropolis`) and exact city counts (`"16 cities"`) while strictly respecting the Zero-Invention Charter (never fabricating unrequested rival factions, alliances, or wars).
- **Six Museum-Grade Artistic Styles ([`src/styles/themes.js`](src/styles/themes.js))**:
  1. **Cultivation Scroll (`xianxia` · 青绿山水)** — Aged silk scroll, ochre foothills (`赭石`), malachite jade (`石绿`), mineral azurite karst peaks (`石青`), sumi-e *cunfa* cliff strokes (`皴法`), *taidian* ink pine dots (`苔点`), scalloped curling sea waves (`水纹`), valley cloud-sea (`云海`), vermilion cinnabar borders, carved square seal-chop stamps (`印章`), and upturned-eave pagodas.
  2. **Skyrim Atlas (`skyrim`)** — Rugged 3D relief, pine canopies, cast valley shadows, glistening water, pastoral plains, and drifting cloud layers.
  3. **Illuminated Parchment (`parchment`)** — Aged vellum, copperplate mountain cross-hatching, stippled woodland dots, and concentric coastal ink ripples.
  4. **Age of Empires (`political`)** — High-contrast sovereignty fills and crisp borders over textured hillshade.
  5. **Obsidian War Room (`warroom`)** — Etched brass elevation contours and bathymetry tuned to AllSim's Navy Codex palette.
  6. **Orbital Recon (`orbital`)** — High-altitude satellite shading, vector contours, and night city-light constellations.
- **Five Interactive Map Modes**: `Relief + Borders` · `Physical` · `Political` · `Relations` · `Fog of War`.
- **First-Class AllSim Adapter ([`src/core/allsim-adapter.js`](src/core/allsim-adapter.js))**: Directly ingests `world/geography.json`, `settlements.json`, `factions.json`, `time/clock.json`, and `actors/places_known.json` with live Fog of War, exact `travelMinutes`, close-zoom child districts, player beacon, and strictly explicit zero-invention counts.

---

## Quick Start

Serve locally (no build or install step required):

```bash
npm run serve
# Open http://localhost:8787
```

Or build both the **single-file Universal ESM SDK** (`dist/atlas-sdk.js`) and the **double-clickable offline Studio** (`dist/atlas-standalone.html`):

```bash
npm run build
```

Run the automated test suite (Node.js 20+):

```bash
npm test
```

---

## Universal Drop-In Embedding (Any Web App, React, Vue, Mobile WebView & AllSim)

### 1. Three-Line Native Shadow-DOM Web Component (`<atlas-map>`)
Drop the single zero-dependency file [`dist/atlas-sdk.js`](dist/atlas-sdk.js) into any project (complete CSS isolation via Shadow DOM — works in vanilla HTML, React, Vue, Svelte, Capacitor/Android WebView):

```html
<script type="module" src="./dist/atlas-sdk.js"></script>
<atlas-map
  id="world-map"
  style-id="xianxia"
  landform="karst_peaks"
  climate="misty_highland"
  scope="political"
  prompt="Title: Cloudrest Peaks. Faction: Azure Cloud Sect in the east."
  controls
></atlas-map>
```

### 2. AllSim & Live Simulation Sub-5ms Incremental Sync (`syncAllSim`)
```js
import { createMapEngine, registerStyle } from './dist/atlas-sdk.js'; // or './src/index.js'

const map = createMapEngine(document.getElementById('map-root'), {
  style: 'warroom', // xianxia | skyrim | parchment | political | warroom | orbital
  mode: 'fog',
});

// Initial load + fast <5ms incremental turn sync (patches clock, Fog of War,
// player beacon & diplomacy WITHOUT rebuilding the 512x512 terrain!)
map.syncAllSim(allSimRunState, {
  actorId: allSimRunState.player?.characterId,
  fogOfWar: true,
});

// Interactive host markers, custom vector zones/paths & custom 2D overlay layers
map.setMarkers([
  { id: 'army_1', u: 0.44, v: 0.52, label: 'Royal Fleet', glyph: '⚓', color: '#e6b85c', pulse: true },
]);
map.on('markerClick', ({ marker }) => console.log('Clicked:', marker.id));

// Pause / resume WebGL loop automatically on tab switch or modal close (0% mobile battery drain)
map.pause();
map.resume();
```

Full strict TypeScript declarations ship in [`types/index.d.ts`](types/index.d.ts).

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

### Generating 3D buildings

Use `buildStructure` from the SDK or package root to generate local triangles for a game renderer, an editor or an offline export. It works headlessly. Hosts control placement, batching and visibility. Studio's existing map markers are unchanged.

```js
import { buildStructure } from './dist/atlas-sdk.js';
const vertices = buildStructure({
  seed: 230, width: 14, depth: 8, height: 5, bays: 5, storeys: 2,
  roof: 'hip', cover: 'tile', pitch: 0.32, sweep: 0.21, overhang: 0.15,
  surface: 0x375661, frame: 0x753924, detail: 1
});
```

Each triangle occupies 18 floats. Each vertex contains local X, Y, Z followed by normalized RGB. Draw both sides. Y points up and the front faces +Z. The origin is at ground level beneath the centre. Use a stable unsigned 32-bit seed per plot. Dimensions refer to the first storey walls before eaves, base and roof. The upper floors step inward. Detailed meshes include lattice screens, braces, eave details and raised tile seams. Use `detail: 0` for distant buildings.

- Width, depth and storey height accept 0.01 to 100000 local units. Use 1–9 bays and 1–4 storeys.
- Choose hip or gable roofs with tile, board or thatch. Pitch is rise divided by full roof depth (0.06–0.85). Sweep lifts corners by a fraction of that rise (0–0.4). Overhang is a fraction of the smaller plan dimension (0–0.4). With `roofOnly: true`, width and depth give the full roof span at eave height zero.
- Foundation height is a multiple of wall height (0–1.5). Values above 0.25 select piles. Wear (0–1) varies finish. Override frame, wall, surface, trim and window colours with 24-bit RGB integers. Out-of-range numeric inputs throw a RangeError.

For static lighting, call `bakeHeightShadow(vertices, {span: 32, size: 512, dx: 0.74, dz: -0.48})` once after combining triangles into a shared coordinate frame. It returns the settings and a row-major `heights` Float32Array that can be used as a single-channel float texture. Texel centres cover a square of side `span` centred on the origin. A point projects to UV (0.5 + (x + y × dx) / span, 0.5 + (z + y × dz) / span). Compare the stored height with the point's Y plus a small bias. Empty texels and ground have height zero. Out-of-bounds samples receive light. Resolution is limited to 2048 per side.

### Window lighting and weathering

`buildStructureWithWindows(spec)` returns the identical mesh as `buildStructure` plus a `windows` array. Each opening has model-space coordinates, dimensions, an outward XZ normal and a contiguous range in **vertices** (`first`, `count`). This keeps a paper screen distinct from its frame even if they share a paint colour. Detailed buildings show door planks, worn lower walls, a fitted stone base and individual courses of tiles or thatch.

```js
const { mesh, windows } = buildStructureWithWindows({ seed: 230, wear: 0.7 });
const lamps = windows.map(pane => ({ ...pane, radius: 5, power: 0.75 }));
const { intensity } = bakeLightField(lamps, { span: 32, size: 512 });
```

Transform both centres and normals when placing a building. The field stores additive ground illumination in a row-major, saturated R8 texture. Sampling uses UV (0.5 + x / span, 0.5 + z / span). Omit the normal for free-standing lanterns. Use positive radii, nonnegative power and resolutions up to 2048. The mask is a local falloff approximation and does not trace through walls. It can be reused while changing the ambient light. The Cultivation Scroll WebGL terrain also uses the selected time of day to shift from gold to indigo before the city lights and fog passes.

### Roads over a fixed county graph

`traceCorridors({ width, height, raster, centres, links, cost, altitude })` finds a shared network without changing borders. Raster entries are zero-based county IDs or -1 for water. Centres are row-major cell indices in county order. Links use `{ a, b, sea? }`. Optional integer cell costs (1–65535) and elevations (metres) bias the network away from steep or expensive ground.

Each result contains a typed `cells` path and indices `departure` and `arrival` into that path. These bracket the county boundary or the dry landings of a ferry. Missing crossings return null. Paths remain in the two named counties except on the water portion of a ferry. Shared approaches follow a deterministic shortest-path tree. Hosts own travel times, access, knowledge and presentation.
