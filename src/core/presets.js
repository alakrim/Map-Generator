// Curated showcase worlds demonstrating all archetypes, styles, and AllSim integration.

export const WORLD_PRESETS = [
  {
    id: 'northern_reaches',
    name: 'Frozen Fjords of Vaelor',
    badge: 'Skyrim × Strategy',
    style: 'skyrim',
    mode: 'hybrid',
    seed: 84219,
    prompt: `A shattered northern empire of frozen fjords, snow-capped mountains, and deep pine valleys.
In the west lies the Iron Crown of Vaelor with its fortress capital Coldspire, locked in war against the Sunlit Republic of Aurelia in the south across the Ashen Sea.
A vast volcanic ridge called the Dragonspine Peaks splits the east where the Ashborn Clans hold the mountain citadel of Highwatch.
In the far north sits the Frostmarch Compact guarding the port of Saltmere, allied with Vaelor.
Trade roads connect Saltmere through Whisperwood Pass to Highwatch and south toward the port of Aurelia.`,
  },
  {
    id: 'mare_solis',
    name: 'Empires of the Inner Sea',
    badge: 'Parchment Atlas',
    style: 'parchment',
    mode: 'hybrid',
    seed: 314159,
    prompt: `Title: Mare Solis
An ancient Mediterranean world surrounding the great inland sea of Mare Solis.
In the north rules the Valerian Empire from its marble capital Valerion, rivals of the Qadiri Sultanate across the southern deserts and sandstone canyons.
In the west the Maritime Republic of Cyrene commands rich port cities and sea lanes from Cyrene Harbor.
In the east the Highland Kingdom of Thracia guards the Redstone Sierra and Silverwood Pass, allied with Valerian Empire against Qadiri raiders.`,
  },
  {
    id: 'jade_heavens',
    name: 'Peaks of the Celestial Mist',
    badge: 'Sumi-e Scroll',
    style: 'celestial',
    mode: 'hybrid',
    seed: 77721,
    prompt: `Title: Nine-Heavens Scroll
A misty mountain basin of towering jade peaks, bamboo valleys, and great rivers feeding the Celadon Sea.
In the north the Azure Crane Sect meditates atop Cloudrest Sanctuary, allied with the Jade Peak Pavilion in the central highlands.
In the east the Crimson Lotus Dynasty rules from Vermilion Gate, locked in war against the Obsidian River Syndicate along the southern estuary port of Jade Harbor.
Mountain roads weave from Cloudrest through Nine-Bridges to Vermilion Gate.`,
  },
  {
    id: 'shattered_archipelago',
    name: 'Corsair Archipelago',
    badge: 'Age of Civilizations',
    style: 'political',
    mode: 'political',
    seed: 50291,
    prompt: `Title: The Shattered Isles
A sprawling renaissance archipelago of volcanic islands, narrow straits, and stormy seas.
The Crown Admiralty in the northwest commands the fortress port of Ironhaven, locked in war against the Corsair Compact of the central islands.
In the southeast the Merchant League of Solis holds rich spice harbors at Port Aurelia, rivals of the Obsidian Concord in the volcanic northeast.
Sea lanes connect Ironhaven, Port Aurelia, and the ruin island of Dreadwatch.`,
  },
  {
    id: 'iron_syndicates',
    name: '1920s Harbor Syndicates',
    badge: 'Orbital Recon',
    style: 'orbital',
    mode: 'hybrid',
    seed: 19284,
    prompt: `Title: Meridian Strait, 1928
A fog-shrouded industrial coastal basin at dusk, split by rail bridges, shipping straits, and rival 1920s port syndicates.
In the west the Meridian Syndicate controls the sprawling industrial city of Port Brass and the North Yard docks.
Across the Fog Channel in the east, the Ironrail Directorate operates out of Coalwick and Foundry Point, locked in war against Meridian Syndicate.
In the north the Harbor Freeholds maintain neutrality around Gaslight Bay, connected by rail and coastal ferry to Coalwick and Port Brass.`,
  },
  {
    id: 'allsim_demo',
    name: 'AllSim Live World (Fog of War)',
    badge: 'AllSim Adapter',
    style: 'warroom',
    mode: 'fog',
    seed: 40412,
    isAllSimDemo: true,
    prompt: 'Demonstrates direct ingestion of an AllSim Run state (world/geography.json, settlements, factions, and actor places_known.json Fog of War).',
  },
];

// Realistic AllSim Run fixture matching AllSim/www/js/run/template.js schema
export function createSampleAllSimRun() {
  return {
    meta: {
      id: 'run_alfama_1894',
      name: 'Lisbon & The Tagus, 1894',
      seed: 40412,
      playerPrompt: 'A dockside clerk in a foggy 1894 Atlantic river estuary kingdom torn between royalist merchants, republican printers, and smugglers across the bay.',
      ui: { userActorId: 'actor_player' },
    },
    overview: {
      title: 'The Tagus Reach',
      era: 'Late 19th Century Maritime Kingdom',
      technologyLevel: 'Steamships, telegraph, cobblestone railways',
      tone: 'Gritty maritime realism',
    },
    clock: {
      minute: 1020, // 17:00 golden hour
      calendar: { era: 'AD', startYear: 1894, startMinuteOfDay: 480, hoursPerDay: 24, season: 'Autumn' },
    },
    geography: {
      climate: 'Temperate Atlantic estuary with coastal fog and pine hills',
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
        // Player has visited Alfama, Baixa, and Almada; has heard of Belem and Sintra; Cascais, Setubal, Mafra are UNDISCOVERED (shrouded in Fog of War!)
        visited: ['loc_alfama', 'loc_baixa', 'loc_almada'],
        known: ['loc_alfama', 'loc_baixa', 'loc_almada', 'loc_belem', 'loc_sintra'],
      },
    },
  };
}
