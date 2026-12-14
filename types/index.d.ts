// Complete TypeScript declarations for ATLAS Map-Generator SDK & <atlas-map> Web Component.

export type BuiltInStyleId = 'xianxia' | 'skyrim' | 'parchment' | 'warroom' | 'satellite';
export type MapStyleId = BuiltInStyleId | (string & {});
export type MapModeId = 'hybrid' | 'terrain' | 'political' | 'diplomacy' | 'fog';
export type LandformId =
  | 'continent'
  | 'archipelago'
  | 'inland_sea'
  | 'twin_continents'
  | 'fjordland'
  | 'river_delta'
  | 'karst_peaks'
  | 'plains_heartland';
export type ClimateId =
  | 'temperate'
  | 'frozen_nordic'
  | 'arid_desert'
  | 'tropical_lush'
  | 'mediterranean'
  | 'volcanic'
  | 'misty_highland';
export type MapScopeId = 'physical' | 'political';
export type UrbanDensityId = 'sparse' | 'moderate' | 'dense' | 'bustling';
export type ReliefProfileId = 'lowland' | 'balanced' | 'rugged' | 'alpine';
export type WeatherId = 'clear' | 'clouds' | 'snow' | 'embers' | 'sandstorm' | 'mist' | 'storm';
export type ZoomTier = 'ORBITAL' | 'REGIONAL' | 'LOCAL' | 'DISTRICT';

export interface MissingFieldSpec {
  field: string;
  label: string;
  reason: string;
  options?: Array<{ id: string; label: string; desc?: string }>;
}

export interface SpecValidationResult {
  valid: boolean;
  missing: MissingFieldSpec[];
}

export declare class MissingMapSpecError extends Error {
  missing: MissingFieldSpec[];
  constructor(missing: MissingFieldSpec[]);
}

export interface RealmSpec {
  id: string;
  name: string;
  government?: string;
  color: string;
  anchor?: { x: number; y: number };
  power?: number;
  lore?: string;
  relations?: Record<string, string>;
  coastalPreference?: boolean;
  mountainPreference?: boolean;
}

export type Architecture = 'medieval' | 'favela';
export interface DistrictSpec {
  id?: string;
  name: string;
  type?: string;
  lore?: string;
  description?: string;
}

export interface IslandSpec {
  name?: string;
  anchor?: { x: number; y: number };
  radius?: number;
}

export interface DistrictPlan {
  radius: number;
  buildings: Array<{ x: number; y: number; rotation: number; width: number; depth: number; floors: number; tone: number; detail: number }>;
  paths: Array<Array<{ x: number; y: number }>>;
  wall: Array<{ x: number; y: number }>;
}

export interface SettlementSpec {
  architecture?: Architecture;
  mountain?: boolean;
  direction?: string;
  lore?: string;
  districts?: DistrictSpec[];
  id: string;
  name: string;
  kind?: 'capital' | 'city' | 'port' | 'fortress' | 'citadel' | 'sanctuary' | 'abbey' | 'town' | 'village' | 'hamlet' | 'mill' | 'watchtower' | 'mine' | 'inn' | 'ruin';
  realmId?: string | null;
  anchor?: { x: number; y: number };
  coastal?: boolean;
  population?: number | null;
  allSimLocationId?: string;
  discovery?: 'visited' | 'known' | 'unknown';
  isPlayerHere?: boolean;
  tags?: string[];
  description?: string;
  children?: Array<Record<string, unknown>>;
  prosperity?: number;
  unrest?: number;
  safety?: number;
  food?: number;
}

export interface MapBlueprint {
  architecture?: Architecture | null;
  visitedOnly?: boolean;
  visitedIds?: string[];
  playerLocationId?: string | null;
  islandCount?: number | null;
  islands?: IslandSpec[];
  connectSettlements?: boolean;
  requestedCityCount?: number;
  title: string;
  prompt?: string;
  seed: number;
  style?: MapStyleId | null;
  suggestedStyle?: MapStyleId;
  scope: MapScopeId | null;
  landform: LandformId | null;
  climateId: ClimateId | null;
  urbanDensity?: UrbanDensityId;
  reliefProfile?: ReliefProfileId;
  climate?: {
    id: ClimateId;
    tempBias: number;
    moistureBias: number;
    weather: WeatherId;
    cloudDensity: number;
    timeOfDay: number;
  };
  realms: RealmSpec[];
  settlements: SettlementSpec[];
  explicitRoutes?: Array<{
    fromId: string;
    toId: string;
    kind?: 'road' | 'sea' | 'pass' | 'lane';
    travelMinutes?: number;
    discovered?: boolean;
  }>;
  isAllSim?: boolean;
  allSimMeta?: {
    runId: string | null;
    era?: string | null;
    actorId: string | null;
    actorName: string | null;
    playerLocationId: string | null;
    knownCount: number;
    visitedCount: number;
    topLocationIds: string[];
  };
  validation?: SpecValidationResult;
}

export interface TerrainData {
  islands: Array<{ name?: string; x: number; y: number; radius: number; phase: number }>;
  width: number;
  height: number;
  seaLevel: number;
  elevation: Float32Array;
  moisture: Float32Array;
  temperature: Float32Array;
  biome: Uint8Array;
  rivers: Float32Array;
  riverNetwork?: Array<Array<{ x: number; y: number; width: number }>>;
  coastDist: Float32Array;
  slope: Float32Array;
  peaks: Array<{ x: number; y: number; elevation: number; meters: number }>;
  forestGroves?: Array<{ x: number; y: number; species: 'oak' | 'pine' | 'palm' | 'bamboo'; scale: number }>;
  waterfalls?: Array<{ x: number; y: number; flux: number }>;
  wildLandmarks?: Array<{ x: number; y: number; kind: string }>;
  seaOrnaments?: Array<{ x: number; y: number; kind: string }>;
  sampleElevation(u: number, v: number): number;
  sampleSlope?(u: number, v: number): number;
}

export interface GeopoliticsData {
  width: number;
  height: number;
  realms: Array<RealmSpec & { index: number; provinceCount: number; label?: { x: number; y: number; points?: Array<{ x: number; y: number }> } }>;
  provinces: Array<{ index: number; name: string; realmId: string | null; realmIndex: number; area: number; cx: number; cy: number; capitalSettlementId: string | null }>;
  settlements: Array<SettlementSpec & { x: number; y: number; tier: number; provinceIndex: number; district?: DistrictPlan; cityRadiusUv?: number; roadAngles?: number[]; quarters?: Array<DistrictSpec & { x: number; y: number; kind?: string }> }>;
  routes: Array<{ id: string; fromId: string; toId: string; kind: 'road' | 'sea' | 'pass' | 'lane'; tier: number; travelMinutes: number; discovered?: boolean; points: Array<{ x: number; y: number }> }>;
  bridges?: Array<{ x: number; y: number; angle: number; routeKind: string }>;
  provinceMap: Uint16Array;
  realmMap: Uint8Array;
  realmBorderNorm: Float32Array;
  provBorderNorm: Float32Array;
  warMaskNorm: Float32Array;
  urbanCore: Float32Array;
  farmField: Float32Array;
  roadMask: Float32Array;
  findShortestSettlementPath(fromId: string, toId: string, discoveredOnly?: boolean): { path: string[]; routes: GeopoliticsData['routes']; totalMinutes: number } | null;
}

export interface WorldData {
  blueprint: MapBlueprint;
  terrain: TerrainData;
  geopolitics: GeopoliticsData;
  fogField: Float32Array;
  fogEnabled: boolean;
}

export interface CustomMarker {
  id: string;
  u?: number;
  v?: number;
  x?: number;
  y?: number;
  label?: string;
  glyph?: string;
  shape?: 'pin' | 'circle' | 'diamond' | 'banner' | 'star' | 'ring';
  color?: string;
  stroke?: string;
  size?: number;
  pulse?: boolean;
  minZoom?: number;
  maxZoom?: number;
  respectFog?: boolean;
  data?: unknown;
}

export interface CustomPath {
  id?: string;
  points: Array<{ u?: number; v?: number; x?: number; y?: number }>;
  color?: string;
  width?: number;
  dashed?: boolean;
  arrow?: boolean;
  opacity?: number;
}

export interface CustomZone {
  id?: string;
  u?: number;
  v?: number;
  x?: number;
  y?: number;
  radiusUv: number;
  fill?: string;
  stroke?: string;
  lineWidth?: number;
  dashed?: boolean;
  label?: string;
}

export interface OverlayLayerContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  zoom: number;
  elapsedSec: number;
  world: WorldData;
  state: Record<string, unknown>;
  projectUV(u: number, v: number, lift?: number): { x: number; y: number; visible: boolean } | null;
  fogAtUV(u: number, v: number): number;
  isOccluded(u: number, v: number, lift?: number): boolean;
}

export interface CameraState {
  u: number;
  v: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  distance: number;
  pitch: number;
  yaw: number;
  zoom: number;
}

export interface PickInfo {
  sx?: number;
  sy?: number;
  marker: CustomMarker | null;
  settlement: GeopoliticsData['settlements'][number] | null;
  hit: { u: number; v: number; elevation: number } | null;
  province: GeopoliticsData['provinces'][number] | null;
  realm: GeopoliticsData['realms'][number] | null;
  elevationMeters?: number;
  biomeName?: string;
  shrouded: boolean;
  lat?: number;
  lon?: number;
}

export interface TelemetryInfo {
  u: number;
  v: number;
  lat: number;
  lon: number;
  elevationMeters: number;
  biomeName: string;
  shrouded: boolean;
  province: GeopoliticsData['provinces'][number] | null;
  realm: GeopoliticsData['realms'][number] | null;
}

export interface MapStyleDefinition {
  id: string;
  name: string;
  subtitle?: string;
  badge?: string;
  reliefScale: number;
  saturation: number;
  paperGrain: number;
  inkEdges: number;
  watercolor: number;
  borderGlow: number;
  politicalAlpha: number;
  cloudOpacity: number;
  cloudTint: [number, number, number];
  cloudColor: [number, number, number];
  cloudShadowColor: [number, number, number];
  waterTint: [number, number, number];
  shallowTint: [number, number, number];
  fogColor: [number, number, number];
  skyTop: [number, number, number];
  skyHorizon: [number, number, number];
  overlay: Record<string, string>;
  uiTheme?: 'dark' | 'light';
}

export interface MapEngineOptions {
  /** Construction-time WebGL detail budget. Defaults to high. */
  quality?: "high" | "medium" | "low";
  style?: MapStyleId;
  styleId?: MapStyleId;
  mode?: MapModeId;
  mapMode?: MapModeId;
  timeOfDay?: number;
  cloudDensity?: number;
  windSpeed?: number;
  windAngle?: number;
  reliefMultiplier?: number;
  weather?: WeatherId | null;
  showClouds?: boolean;
  showWeather?: boolean;
  showBorders?: boolean;
  showLabels?: boolean;
  showRoutes?: boolean;
  fogOfWar?: boolean;
  markers?: CustomMarker[];
  customPaths?: CustomPath[];
  customZones?: CustomZone[];
  paused?: boolean;
  autoPauseOnHidden?: boolean;
}

export interface AllSimRunState {
  meta?: { id?: string; seed?: number; playerPrompt?: string };
  overview?: { title?: string; era?: string };
  clock?: { minute?: number; hour?: number; day?: number; calendar?: { hoursPerDay?: number } };
  player?: { characterId?: string };
  geography?: {
    climate?: string;
    regions?: Array<{ name: string; description?: string }>;
    locations?: Record<string, {
      name?: string;
      parentId?: string | null;
      tags?: string[];
      description?: string;
      connections?: Array<{ targetId?: string; to?: string; travelMinutes?: number; minutes?: number; mode?: string }>;
    }>;
  };
  settlements?: Record<string, {
    locationId?: string;
    population?: number;
    factionsPresent?: string[];
    ambient?: { prosperity?: number; unrest?: number; safety?: number; food?: number };
  }>;
  factions?: Record<string, {
    name?: string;
    type?: string;
    publicGoals?: string[];
    reputation?: string;
    relations?: Record<string, string>;
  }>;
  characters?: Record<string, {
    name?: string;
    locationId?: string;
    knowledge?: { knownLocations?: string[]; visitedLocations?: string[] };
  }>;
}

export interface SyncAllSimResult {
  rebuilt: boolean;
  world: WorldData;
  fogChanged: boolean;
  diplomacyChanged: boolean;
  timeOfDay: number;
}

export interface MapEngineEvents {
  worldLoaded: { world: WorldData; state: Record<string, unknown> };
  worldUpdated: { world: WorldData; state: Record<string, unknown>; incremental?: boolean; fogChanged?: boolean; diplomacyChanged?: boolean };
  validationError: { blueprint: MapBlueprint; missing: MissingFieldSpec[] };
  stateChange: Record<string, unknown>;
  select: { kind: 'settlement' | 'province' | 'realm' | 'none'; settlement: GeopoliticsData['settlements'][number] | null; province: GeopoliticsData['provinces'][number] | null; realm: GeopoliticsData['realms'][number] | null };
  hover: PickInfo | null;
  markerClick: { marker: CustomMarker; info: PickInfo };
  markerHover: { marker: CustomMarker | null; info: PickInfo | null };
  routePlanned: { path: string[]; routes: GeopoliticsData['routes']; totalMinutes: number } | null;
  frame: { yaw: number; pitch: number; distance: number; zoom: number; tier: ZoomTier };
  zoomTierChange: { tier: ZoomTier; zoom: number; distance: number };
  cameraIdle: CameraState;
  paused: { paused: boolean };
  contextLost: Record<string, never>;
  contextRestored: Record<string, never>;
}

export declare class MapEngine {
  container: HTMLElement;
  world: WorldData | null;
  state: Record<string, unknown>;
  readonly isPaused: boolean;

  constructor(container: HTMLElement, options?: MapEngineOptions);

  on<K extends keyof MapEngineEvents>(event: K, fn: (payload: MapEngineEvents[K]) => void): () => void;
  validateTextSpec(text: string, options?: Record<string, unknown>): { valid: boolean; missing: MissingFieldSpec[]; blueprint: MapBlueprint };
  loadWorld(world: WorldData, options?: { applySuggestedStyle?: boolean; resetCamera?: boolean; mode?: MapModeId | null }): WorldData;
  loadBlueprint(blueprint: MapBlueprint, options?: Record<string, unknown>): { ok: boolean; world?: WorldData; missing?: MissingFieldSpec[]; blueprint: MapBlueprint };
  loadFromText(text: string, options?: Record<string, unknown>): { ok: boolean; world?: WorldData; missing?: MissingFieldSpec[]; blueprint: MapBlueprint };
  loadAllSim(allSimRunState: AllSimRunState, options?: { actorId?: string | null; visitedOnly?: boolean; fogOfWar?: boolean; size?: number; style?: MapStyleId; autoStyle?: boolean; focusPlayer?: boolean }): WorldData;
  syncAllSim(allSimRunState: AllSimRunState, options?: { actorId?: string | null; visitedOnly?: boolean; fogOfWar?: boolean; size?: number; style?: MapStyleId; autoStyle?: boolean; resetCamera?: boolean; focusPlayer?: boolean; focusDistance?: number }): SyncAllSimResult;

  updateTerritories(mutatorFn: (geopolitics: GeopoliticsData, terrain: TerrainData) => void): void;
  updateRelations(realmId: string, relationsMap?: Record<string, string>): void;

  registerStyle(styleDef: MapStyleDefinition): MapStyleDefinition;
  setStyle(styleId: MapStyleId): void;
  setMode(modeId: MapModeId): void;
  visitLocation(id: string): boolean;
  setVisitedLocations(visitedIds: string[], playerLocationId?: string | null): void;
  setFogOfWar(knownIds: string[], visitedIds?: string[], playerLocationId?: string | null): void;
  setTimeOfDay(hours: number): void;
  setCloudDensity(val: number): void;
  setWindSpeed(val: number): void;
  setReliefMultiplier(val: number): void;
  setWeather(weatherKey: WeatherId | null): void;
  setLayerFlags(flags?: Partial<Pick<MapEngineOptions, 'showClouds' | 'showWeather' | 'showBorders' | 'showLabels' | 'showRoutes'>>): void;
  setOptions(patch?: MapEngineOptions): void;

  setMarkers(markers?: CustomMarker[]): CustomMarker[];
  addMarker(marker: CustomMarker): CustomMarker | null;
  removeMarker(id: string): void;
  clearMarkers(): void;
  setCustomPaths(paths?: CustomPath[]): CustomPath[];
  setCustomZones(zones?: CustomZone[]): CustomZone[];
  addOverlayLayer(id: string, renderFn: (ctx: OverlayLayerContext) => void, options?: { order?: number }): () => void;
  removeOverlayLayer(id: string): void;

  pause(): void;
  resume(): void;

  flyTo(u: number, v: number, options?: { distance?: number; pitch?: number; yaw?: number | null }): void;
  flyToSettlement(settlementId: string, distance?: number | null): void;
  flyToRealm(realmId: string, distance?: number): void;
  getCameraState(): CameraState;
  setCameraState(cam?: Partial<CameraState>, options?: { immediate?: boolean }): void;
  getCenterTelemetry(): TelemetryInfo | null;
  zoomIn(): void;
  zoomOut(): void;
  resetView(): void;
  resetNorth(): void;
  adjustPitch(deltaRad: number): void;

  selectSettlement(settlementId: string): void;
  selectProvince(provIndex: number): void;
  selectRealm(realmId: string): void;
  clearSelection(): void;
  planRoute(fromSettlementId: string, toSettlementId: string): { path: string[]; routes: GeopoliticsData['routes']; totalMinutes: number } | null;
  clearRoute(): void;

  exportPNG(): string;
  exportBlueprintJSON(): string;
  dispose(): void;
}

export declare class AtlasMapElement extends HTMLElement {
  readonly engine: MapEngine | null;
  readonly world: WorldData | null;
  allsim: AllSimRunState;
  markers: CustomMarker[];
  customPaths: CustomPath[];
  customZones: CustomZone[];

  visitLocation: MapEngine['visitLocation'];
  setVisitedLocations: MapEngine['setVisitedLocations'];
  loadFromText: MapEngine['loadFromText'];
  loadBlueprint: MapEngine['loadBlueprint'];
  loadAllSim: MapEngine['loadAllSim'];
  syncAllSim: MapEngine['syncAllSim'];
  setOptions: MapEngine['setOptions'];
  setMarkers: MapEngine['setMarkers'];
  addMarker: MapEngine['addMarker'];
  removeMarker: MapEngine['removeMarker'];
  clearMarkers: MapEngine['clearMarkers'];
  addOverlayLayer: MapEngine['addOverlayLayer'];
  removeOverlayLayer: MapEngine['removeOverlayLayer'];
  flyTo: MapEngine['flyTo'];
  flyToSettlement: MapEngine['flyToSettlement'];
  flyToRealm: MapEngine['flyToRealm'];
  getCameraState: MapEngine['getCameraState'];
  setCameraState: MapEngine['setCameraState'];
  getCenterTelemetry: MapEngine['getCenterTelemetry'];
  pause: MapEngine['pause'];
  resume: MapEngine['resume'];
  exportPNG: MapEngine['exportPNG'];
  exportBlueprintJSON: MapEngine['exportBlueprintJSON'];
}

export declare function createMapEngine(container: HTMLElement, options?: MapEngineOptions): MapEngine;
export declare function generateWorldFromText(text: string, options?: Record<string, unknown>): WorldData;
export declare function buildWorldFromBlueprint(blueprint: MapBlueprint, options?: { size?: number; fogOfWar?: boolean }): WorldData;
export declare function parseTextToBlueprint(text: string, options?: Record<string, unknown>): MapBlueprint;
export declare function validateMapSpec(blueprint: Partial<MapBlueprint>): SpecValidationResult;
export declare function generateTerrain(blueprint: MapBlueprint, options?: { size?: number }): TerrainData;
export declare function generateGeopolitics(blueprint: MapBlueprint, terrain: TerrainData): GeopoliticsData;
export declare function recomputeBorderFields(geopolitics: GeopoliticsData, terrain: TerrainData): void;
export declare function fromAllSimState(S: AllSimRunState, options?: { actorId?: string | null; visitedOnly?: boolean; fogOfWar?: boolean; size?: number; style?: MapStyleId }): WorldData;
export declare function syncAllSimWorld(world: WorldData, S: AllSimRunState, options?: { actorId?: string | null; visitedOnly?: boolean; fogOfWar?: boolean; size?: number; style?: MapStyleId }): SyncAllSimResult;
export declare function resolveTopLocationId(locId: string, allLocs: Record<string, { parentId?: string | null }>): string | null;
export declare function computeFogField(terrain: TerrainData, settlements: GeopoliticsData['settlements'], options?: { visitedOnly?: boolean; knownIds?: string[]; visitedIds?: string[]; playerLocationId?: string | null }): Float32Array;
export declare function registerStyle(styleDef: MapStyleDefinition): MapStyleDefinition;
export declare function registerAtlasElement(tagName?: string): boolean;
export declare function formatTravelTime(minutes: number | null | undefined): string;
export declare function createSampleAllSimRun(): AllSimRunState;

export declare const MAP_STYLES: Record<string, MapStyleDefinition>;
export declare const STYLE_LIST: MapStyleDefinition[];
export declare const MAP_MODES: Array<{ id: MapModeId; name: string; desc: string }>;
export declare const WORLD_PRESETS: Array<Record<string, unknown>>;
export declare const LANDFORMS: Array<{ id: LandformId; label: string; desc: string }>;
export declare const CLIMATES: Array<{ id: ClimateId; label: string; desc: string }>;
export declare const SCOPES: Array<{ id: MapScopeId; label: string; desc: string }>;
export declare const URBAN_DENSITIES: Array<{ id: UrbanDensityId; label: string; desc: string }>;
export declare const RELIEF_PROFILES: Array<{ id: ReliefProfileId; label: string; desc: string }>;
export declare const VALID_STYLE_IDS: BuiltInStyleId[];
export declare const HERALDIC_PALETTE: string[];
export declare const BIOMES: Record<string, number>;
export declare const BIOME_NAMES: string[];
export declare function climatePresetById(id: ClimateId): Record<string, unknown>;

declare global {
  interface HTMLElementTagNameMap {
    'atlas-map': AtlasMapElement;
  }
}

/** Local Y-up triangles in XYZ RGB order. The entrance faces +Z. */
export interface StructureSpec {
  seed?: number;
  width?: number;
  depth?: number;
  height?: number;
  bays?: number;
  storeys?: number;
  roof?: 'hip' | 'gable';
  cover?: 'tile' | 'board' | 'thatch';
  sweep?: number;
  pitch?: number;
  overhang?: number;
  foundation?: number;
  wear?: number;
  surface?: number;
  trim?: number;
  frame?: number;
  wall?: number;
  window?: number;
  detail?: 0 | 1;
  roofOnly?: boolean;
}
export function buildStructure(spec?: StructureSpec): Float32Array;
export interface HeightShadow {
  size: number;
  span: number;
  dx: number;
  dz: number;
  heights: Float32Array;
}
export function bakeHeightShadow(mesh: Float32Array, options?: Partial<Omit<HeightShadow, 'heights'>>): HeightShadow;

export interface StructureWindow {
  first: number;
  count: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  width: number;
  height: number;
}
export interface Lamp {
  x: number;
  z: number;
  radius: number;
  power?: number;
  nx?: number;
  nz?: number;
}
export function buildStructureWithWindows(spec?: StructureSpec): {mesh: Float32Array; windows: StructureWindow[]};
export function bakeLightField(lights: Iterable<Lamp>, options?: {size?: number; span?: number}):
  {size: number; span: number; intensity: Uint8Array};

/** Grid cell indices in travel order. On sea links departure/arrival index the two dry landing cells. */
export function traceCorridors(grid: {
  width: number; height: number; raster: ArrayLike<number>; centres: number[];
  links: {a:number;b:number;sea?:boolean}[]; cost?:ArrayLike<number>; altitude?:ArrayLike<number>;
}): ({cells:Uint32Array; departure:number; arrival:number} | null)[];
