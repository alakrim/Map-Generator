// Curated complete world specification examples (every mandatory field explicitly declared — zero invention!).
// Includes a dedicated Chinese Cultivation World (Qinglü Shanshui), Nordic Fjordland,
// Pure Physical Wilderness (zero factions), Mediterranean Inner Sea, and AllSim Live World.

export const WORLD_PRESETS = [
  {
    id: 'aurelian_heartland',
    name: 'Busy Imperial Heartland (Many Cities)',
    badge: 'Dense Cities × Zoom LOD',
    landform: 'plains_heartland',
    climateId: 'temperate',
    style: 'skyrim',
    scope: 'political',
    urbanDensity: 'busy',
    reliefProfile: 'lowland',
    mode: 'hybrid',
    seed: 20481,
    connectSettlements: true,
    prompt: `Title: Aurelian Imperial Heartland
A busy temperate empire of fertile river plains, rolling farmlands, and coastal bays with many cities, walled ports, farming villages, stone bridges, and bustling trade highways.
The Sunward Bay opens along the southern coast beneath distant northern hills.`,
  },
  {
    id: 'xianxia_nine_heavens',
    name: 'Nine-Heavens Cultivation Scroll (青绿山水)',
    badge: 'Chinese Cultivation',
    landform: 'karst_peaks',
    climateId: 'misty_highland',
    style: 'xianxia',
    scope: 'political',
    urbanDensity: 'moderate',
    reliefProfile: 'mountainous',
    mode: 'hybrid',
    seed: 77889,
    connectSettlements: true,
    prompt: `Title: Nine-Heavens Spirit Mountains
A vast Chinese cultivation continent of towering karst peaks, bamboo gorges, and jade rivers feeding the Celadon Sea.
In the north sits the Azure Crane Sect atop Cloudrest Sanctuary, allied with the Jade Peak Pavilion in the central highlands.
In the east rules the Crimson Lotus Dynasty from its capital Vermilion Gate, locked in war against the Obsidian River Clan along the southern port of Jade Harbor.
Mountain roads connect Cloudrest Sanctuary through Nine-Bridges Pass to Vermilion Gate and south to Jade Harbor.`,
  },
  {
    id: 'nordic_vaelor',
    name: 'Frozen Fjords of Vaelor',
    badge: 'Skyrim × Borders',
    landform: 'fjordland',
    climateId: 'frozen_nordic',
    style: 'skyrim',
    scope: 'political',
    mode: 'hybrid',
    seed: 84219,
    connectSettlements: true,
    prompt: `Title: Northern Marches of Vaelor
A frozen Nordic fjordland of snow-capped mountains and deep pine valleys.
In the west lies the Iron Crown of Vaelor with its fortress capital Coldspire, locked in war against the Sunlit Republic of Aurelia in the south across the Ashen Sea.
In the east the Ashborn Clans hold the mountain citadel of Highwatch along the Dragonspine Peaks.
In the far north the Frostmarch Compact guards the port of Saltmere, allied with Iron Crown of Vaelor.
Trade roads connect Saltmere through Whisperwood Pass to Highwatch and Coldspire.`,
  },
  {
    id: 'uncharted_wilds',
    name: 'Uncharted Alpine Frontier (Zero Factions)',
    badge: 'Physical Terrain Only',
    landform: 'continent',
    climateId: 'temperate',
    style: 'skyrim',
    scope: 'physical',
    mode: 'terrain',
    seed: 51204,
    connectSettlements: false,
    prompt: `Title: The Uncharted Frontier
Pure physical terrain only, no factions and no borders.
A rugged temperate continent with the Ironback Mountains running through the north, the Whispering Woods in the central basin, and the Sapphire Bay cutting into the southern coast.`,
  },
  {
    id: 'mare_solis',
    name: 'Mare Solis (Illuminated Parchment)',
    badge: 'Parchment Atlas',
    landform: 'inland_sea',
    climateId: 'mediterranean',
    style: 'parchment',
    scope: 'political',
    mode: 'hybrid',
    seed: 314159,
    connectSettlements: true,
    prompt: `Title: Mare Solis
A Mediterranean world ringing the central inland sea of Mare Solis.
In the north rules the Valerian Empire from its capital Valerion, rivals of the Qadiri Sultanate across the southern desert.
In the west the Maritime Republic of Cyrene holds Cyrene Harbor.
In the east the Highland Kingdom of Thracia guards the Redstone Sierra, allied with Valerian Empire.
Sea lanes connect Cyrene Harbor to Valerion.`,
  },
  {
    id: 'shattered_archipelago',
    name: 'Corsair Archipelago (Grand Strategy)',
    badge: 'Age of Civilizations',
    landform: 'archipelago',
    climateId: 'tropical_lush',
    style: 'political',
    scope: 'political',
    mode: 'political',
    seed: 50291,
    connectSettlements: true,
    prompt: `Title: The Shattered Isles
A lush archipelago of volcanic islands and narrow straits.
In the northwest the Crown Admiralty commands the fortress port of Ironhaven, locked in war against the Corsair Compact of the central islands.
In the southeast the Merchant League of Solis holds Port Aurelia.
Sea lanes connect Ironhaven and Port Aurelia.`,
  },
  {
    id: 'allsim_demo',
    name: 'AllSim Live World (The Tagus Reach)',
    badge: 'AllSim Adapter',
    landform: 'river_delta',
    climateId: 'temperate',
    style: 'warroom',
    scope: 'political',
    mode: 'fog',
    seed: 40412,
    isAllSimDemo: true,
    prompt: 'Direct ingestion of an AllSim Run state (geography.json, settlements.json, factions.json, clock.json, and places_known.json Fog of War). Zero invented entities.',
  },
  {
    id: 'salt_chain', name: 'The Salt Chain', badge: 'Pirate islands',
    seed: 3871, landform: 'archipelago', climateId: 'tropical_lush', scope: 'physical', style: 'parchment',
    prompt: JSON.stringify({
      title: 'The Salt Chain',
      islands: [
        { name: 'Sable Cay', anchor: { x: 0.23, y: 0.33 }, radius: 0.18 },
        { name: 'The Lantern', anchor: { x: 0.51, y: 0.44 }, radius: 0.09 },
        { name: 'Red Mangrove', anchor: { x: 0.75, y: 0.67 }, radius: 0.21 },
        { anchor: { x: 0.67, y: 0.22 }, radius: 0.13 },
        { anchor: { x: 0.38, y: 0.70 }, radius: 0.11 },
        { anchor: { x: 0.84, y: 0.38 }, radius: 0.065 },
        { anchor: { x: 0.23, y: 0.62 }, radius: 0.045 },
      ],
      settlements: [
        { id: 'hook', name: 'Hook Quay', kind: 'port', anchor: { x: 0.32, y: 0.39 }, lore: 'The tide exposes a wreck below the customs house.' },
        { id: 'red', name: 'Redwater', kind: 'port', anchor: { x: 0.65, y: 0.58 } },
      ],
      explicitRoutes: [{ fromId: 'hook', toId: 'red', kind: 'sea' }],
    }, null, 2),
  },
  {
    id: 'last_bell', name: 'The Last Bell', badge: 'Mystery · Black fog',
    seed: 1918, landform: 'plains_heartland', climateId: 'misty_highland', scope: 'physical', style: 'warroom',
    prompt: JSON.stringify({
      title: 'The Last Bell', visitedOnly: true, playerLocationId: 'inn',
      settlements: [
        { id: 'inn', name: 'The Lamplighter', kind: 'inn', direction: 'central', lore: 'A guest signed the ledger three days after her funeral.' },
        { id: 'mill', name: 'Hollow Mill', kind: 'mill', direction: 'east', lore: 'A bell rope trails into the water.' },
        { id: 'abbey', name: 'Silent Abbey', kind: 'abbey', direction: 'northwest', lore: 'The bell tower has been empty since midsummer.' },
      ],
    }, null, 2),
  },
  {
    id: 'ash_crown', name: 'Crown of Ash', badge: 'Medieval · Lore',
    seed: 933, landform: 'plains_heartland', climateId: 'temperate', scope: 'political', style: 'parchment',
    prompt: JSON.stringify({
      title: 'Crown of Ash', architecture: 'medieval', connectSettlements: true,
      realms: [{ id: 'vale', name: 'The Ember Vale', lore: 'The crown passes to the keeper of the last hearth.' }],
      settlements: [
        { id: 'hearth', name: 'Hearthwick', realmId: 'vale', kind: 'capital', direction: 'central',
          lore: 'After the river changed course, the old quays became a market.',
          districts: [
            { name: 'Dry Docks', type: 'market', lore: 'Guilds trade beneath the ribs of stranded ships.' },
            { name: 'Kiln Hill', type: 'ward', lore: 'Blue tiles mark the houses of the oathkeepers.' },
            { name: 'Warden’s Seat', type: 'keep', lore: 'Its gate opens only at noon.' },
          ] },
        { id: 'port', name: 'Brinewatch', realmId: 'vale', kind: 'port', direction: 'west' },
        { id: 'ridge', name: 'Stonefold', realmId: 'vale', kind: 'fortress', direction: 'northeast' },
      ],
    }, null, 2),
  },
  {
    id: 'morro', name: 'Morro do Sol', badge: 'Favela · Hillside',
    seed: 218, reliefProfile: 'lowland', landform: 'continent', climateId: 'tropical_lush', scope: 'physical', style: 'skyrim',
    prompt: JSON.stringify({
      title: 'Morro do Sol', architecture: 'favela',
      settlements: [{ id: 'morro', name: 'Morro do Sol', kind: 'city', mountain: true,
        lore: 'Stairways painted by local artists connect the terraces.',
        districts: [{ name: 'Praça da Feira', type: 'square' }, { name: 'Mirante', type: 'lookout' }, { name: 'Rua das Cores', type: 'street' }] }],
    }, null, 2),
  },
];

// Realistic AllSim Run fixture matching AllSim/www/js/run/template.js schema
export function createSampleAllSimRun() {
  return {
    meta: {
      id: 'run_alfama_1894',
      name: 'Lisbon & The Tagus, 1894',
      seed: 40412,
      playerPrompt: 'A dockside clerk in a temperate 1894 Atlantic river delta kingdom around Alfama Harbor.',
      ui: { userActorId: 'actor_player' },
    },
    overview: {
      title: 'The Tagus Reach',
      era: 'Late 19th Century Maritime Kingdom',
      technologyLevel: 'Steamships, telegraph, cobblestone railways',
      tone: 'Gritty maritime realism',
    },
    clock: {
      minute: 1020,
      calendar: { era: 'AD', startYear: 1894, startMinuteOfDay: 480, hoursPerDay: 24, season: 'Autumn' },
    },
    geography: {
      climate: 'Temperate Atlantic river delta with coastal mist and pine hills',
      regions: [
        { id: 'reg_north', name: 'North Bank Hills', description: 'Terraced stone hills overlooking the river mouth.' },
        { id: 'reg_south', name: 'South Shore Marshes', description: 'Salt pans, shipyards, and cork forests.' },
        { id: 'reg_highland', name: 'Sintra Ridge', description: 'Misty forested mountain spine guarding the western approaches.' },
      ],
      locations: {
        loc_alfama: {
          name: 'Alfama Harbor',
          type: 'settlement',
          parentId: null,
          detail: 'full',
          description: 'Steep terraced port district smelling of brine, coal smoke, and roasted chestnuts.',
          tags: ['outdoors', 'coastal'],
          connections: [
            { to: 'loc_baixa', travelMinutes: 25, mode: 'walk' },
            { to: 'loc_almada', travelMinutes: 45, mode: 'ferry' },
            { to: 'loc_belem', travelMinutes: 75, mode: 'road' },
            { to: 'loc_sintra', travelMinutes: 210, mode: 'road' },
          ],
        },
        loc_baixa: {
          name: 'Baixa Exchange',
          type: 'district',
          parentId: 'loc_alfama',
          detail: 'full',
          description: 'Grand mercantile square where shipping contracts and rumors trade hands.',
          connections: [
            { to: 'loc_alfama', travelMinutes: 25, mode: 'walk' },
            { to: 'loc_belem', travelMinutes: 55, mode: 'road' },
          ],
        },
        loc_belem: {
          name: 'Fort Belem',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Limestone coastal fortress guarding the river mouth against contraband.',
          tags: ['outdoors', 'fortress'],
          connections: [
            { to: 'loc_alfama', travelMinutes: 75, mode: 'road' },
            { to: 'loc_baixa', travelMinutes: 55, mode: 'road' },
            { to: 'loc_cascais', travelMinutes: 130, mode: 'road' },
          ],
        },
        loc_almada: {
          name: 'Almada Shipyards',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Smoky southern docks of riveters, ferrymen, and discreet warehouses.',
          tags: ['outdoors', 'coastal'],
          connections: [
            { to: 'loc_alfama', travelMinutes: 45, mode: 'ferry' },
            { to: 'loc_setubal', travelMinutes: 260, mode: 'road' },
          ],
        },
        loc_sintra: {
          name: 'Sintra Citadel',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Cloud-wrapped granite palace and mountain estates above dense pine ridges.',
          tags: ['outdoors', 'mountain'],
          connections: [
            { to: 'loc_alfama', travelMinutes: 210, mode: 'road' },
            { to: 'loc_cascais', travelMinutes: 140, mode: 'road' },
            { to: 'loc_mafra', travelMinutes: 240, mode: 'road' },
          ],
        },
        loc_cascais: {
          name: 'Cascais Cove',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Wind-beaten fishing town and western cliffside anchorage.',
          connections: [
            { to: 'loc_belem', travelMinutes: 130, mode: 'road' },
            { to: 'loc_sintra', travelMinutes: 140, mode: 'road' },
          ],
        },
        loc_setubal: {
          name: 'Setubal Saltworks',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Sun-bleached southern harbor exporting salt, wine, and canned sardines.',
          connections: [
            { to: 'loc_almada', travelMinutes: 260, mode: 'road' },
          ],
        },
        loc_mafra: {
          name: 'Mafra Abbey',
          type: 'settlement',
          parentId: null,
          detail: 'outline',
          description: 'Northern monastic fortress controlling inland grain roads.',
          connections: [
            { to: 'loc_sintra', travelMinutes: 240, mode: 'road' },
          ],
        },
      },
    },
    factions: {
      fac_crown: {
        name: 'Crown Customs Directorate',
        type: 'government',
        publicGoals: ['Enforce maritime tariffs', 'Secure Fort Belem and royal palaces'],
        relations: { fac_printers: 'rival', fac_ferrymen: 'war', fac_abbey: 'ally' },
      },
      fac_printers: {
        name: 'Republican Press Guild',
        type: 'guild',
        publicGoals: ['Publish uncensored broadsheets', 'Win urban dockside councils'],
        relations: { fac_crown: 'rival', fac_ferrymen: 'ally', fac_abbey: 'neutral' },
      },
      fac_ferrymen: {
        name: 'South Bank Ferrymen Syndicate',
        type: 'syndicate',
        publicGoals: ['Control night river crossings', 'Break Crown customs monopoly'],
        relations: { fac_crown: 'war', fac_printers: 'ally', fac_abbey: 'rival' },
      },
      fac_abbey: {
        name: 'Order of Mafra',
        type: 'religious',
        publicGoals: ['Preserve inland estates', 'Stabilize northern grain supply'],
        relations: { fac_crown: 'ally', fac_printers: 'neutral', fac_ferrymen: 'rival' },
      },
    },
    settlements: {
      set_alfama: { name: 'Alfama Harbor', locationId: 'loc_alfama', population: 68000, factionsPresent: ['fac_printers', 'fac_crown'], ambient: { prosperity: 62, unrest: 48, food: 70, safety: 52 } },
      set_belem: { name: 'Fort Belem', locationId: 'loc_belem', population: 19000, factionsPresent: ['fac_crown'], ambient: { prosperity: 74, unrest: 18, food: 80, safety: 84 } },
      set_almada: { name: 'Almada Shipyards', locationId: 'loc_almada', population: 31000, factionsPresent: ['fac_ferrymen'], ambient: { prosperity: 54, unrest: 56, food: 60, safety: 42 } },
      set_sintra: { name: 'Sintra Citadel', locationId: 'loc_sintra', population: 14000, factionsPresent: ['fac_crown'], ambient: { prosperity: 82, unrest: 14, food: 78, safety: 86 } },
      set_cascais: { name: 'Cascais Cove', locationId: 'loc_cascais', population: 8500, factionsPresent: ['fac_printers'], ambient: { prosperity: 48, unrest: 25, food: 66, safety: 68 } },
      set_setubal: { name: 'Setubal Saltworks', locationId: 'loc_setubal', population: 24000, factionsPresent: ['fac_ferrymen'], ambient: { prosperity: 58, unrest: 34, food: 64, safety: 55 } },
      set_mafra: { name: 'Mafra Abbey', locationId: 'loc_mafra', population: 11000, factionsPresent: ['fac_abbey'], ambient: { prosperity: 66, unrest: 12, food: 84, safety: 82 } },
    },
    characters: {
      actor_player: { name: 'Tomás Vieira', locationId: 'loc_alfama', alive: true, conscious: true },
    },
    places: {
      actor_player: {
        visited: ['loc_alfama', 'loc_baixa', 'loc_almada'],
        known: ['loc_alfama', 'loc_baixa', 'loc_almada', 'loc_belem', 'loc_sintra'],
      },
    },
  };
}
