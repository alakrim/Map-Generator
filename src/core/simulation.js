// Age-of-Civilizations Era Chronicle Simulator.
// Deterministic step-by-step geopolitical history: border conquests along war frontlines,
// alliance shifts, peace treaties, rebellions, and full timeline scrubbing.

import { createRng, clamp } from './rng.js';
import { recomputeBorderFields } from './geopolitics.js';

function snapshotState(geopolitics, year, eventText = '') {
  const owners = geopolitics.provinces.map((p) => p.realmId);
  const contested = geopolitics.provinces.map((p) => !!p.contested);
  const relations = {};
  for (const r of geopolitics.realms) {
    relations[r.id] = { ...(r.relations || {}) };
  }
  return { year, owners, contested, relations, eventText };
}

export function createHistorySimulator(world) {
  const { terrain, geopolitics, blueprint } = world;
  const rng = createRng((blueprint.seed ^ 0x4a2f19) >>> 0);
  const baseYear = blueprint.era === 'scifi' ? 2240
    : blueprint.era === 'industrial' ? 1924
      : blueprint.era === 'ancient' ? 312
        : blueprint.era === 'renaissance' ? 1580
          : 1142;

  const history = [snapshotState(geopolitics, baseYear, `Atlas charted — ${blueprint.title}`)];
  let cursor = 0;

  function applySnapshot(idx) {
    const snap = history[clamp(idx, 0, history.length - 1)];
    cursor = clamp(idx, 0, history.length - 1);
    for (let i = 0; i < geopolitics.provinces.length; i++) {
      geopolitics.provinces[i].realmId = snap.owners[i];
      geopolitics.provinces[i].contested = snap.contested[i];
    }
    for (const s of geopolitics.settlements) {
      if (s.provinceIndex > 0) {
        s.realmId = geopolitics.provinces[s.provinceIndex - 1].realmId;
      }
    }
    for (const r of geopolitics.realms) {
      if (snap.relations[r.id]) r.relations[r.id] = undefined;
      r.relations = { ...(snap.relations[r.id] || {}) };
    }
    recomputeBorderFields(geopolitics, terrain);
    return snap;
  }

  function stepForward() {
    // If scrubbed backward, move along already simulated timeline first
    if (cursor < history.length - 1) {
      return applySnapshot(cursor + 1);
    }

    const prev = history[history.length - 1];
    const year = prev.year + 1;
    const realms = geopolitics.realms;
    const provinces = geopolitics.provinces;
    const realmById = new Map(realms.map((r) => [r.id, r]));

    // Clear old contested flags slowly
    for (const p of provinces) {
      if (p.contested && rng.chance(0.45)) p.contested = false;
    }

    // Gather all active border war opportunities
    const warFronts = [];
    const peacefulBorders = [];
    for (const p of provinces) {
      const owner = realmById.get(p.realmId);
      if (!owner) continue;
      for (const nid of p.neighborIds) {
        const np = provinces[nid - 1];
        if (!np.realmId || np.realmId === p.realmId) continue;
        const rel = owner.relations[np.realmId] || 'neutral';
        if (rel === 'war') {
          warFronts.push({ attacker: owner, defender: realmById.get(np.realmId), targetProv: np, fromProv: p });
        } else if (rel === 'rival' || rel === 'neutral') {
          peacefulBorders.push({ a: owner, b: realmById.get(np.realmId), prov: np });
        }
      }
    }

    let eventText = `Year ${year}: Quiet borders and flourishing trade across the realms.`;

    // 1. Border Conquests along active wars
    if (warFronts.length > 0 && rng.chance(0.82)) {
      const conquests = rng.int(1, Math.min(2, warFronts.length));
      const notes = [];
      for (let c = 0; c < conquests; c++) {
        const front = rng.weightedPick(warFronts, (f) => {
          const atkPower = (f.attacker.power || 5) + (f.attacker.provinceCount || 1) * 0.25;
          const defPower = (f.defender?.power || 5) + (f.targetProv.isRealmCapital ? 5 : 0);
          return Math.max(0.2, atkPower / Math.max(1, defPower));
        });
        if (!front || !front.defender) continue;
        // Avoid completely wiping a realm's last province too fast unless overwhelmingly outnumbered
        if (front.defender.provinceCount <= 1 && rng.chance(0.7)) continue;

        const oldOwnerName = front.defender.name;
        front.targetProv.realmId = front.attacker.id;
        front.targetProv.contested = true;
        notes.push(`${front.attacker.name} seized ${front.targetProv.name} from ${oldOwnerName}`);
      }
      if (notes.length) {
        eventText = `Year ${year}: ${notes.join('; ')}.`;
      }
    }

    // 2. Diplomatic Shifts (treaties, wars declared, alliances formed)
    if (rng.chance(0.32) && realms.length >= 2) {
      const warPairs = [];
      for (let i = 0; i < realms.length; i++) {
        for (let j = i + 1; j < realms.length; j++) {
          if (realms[i].relations[realms[j].id] === 'war') warPairs.push([realms[i], realms[j]]);
        }
      }
      if (warPairs.length >= 2 && rng.chance(0.55)) {
        const [a, b] = rng.pick(warPairs);
        a.relations[b.id] = 'rival';
        b.relations[a.id] = 'rival';
        eventText = `Year ${year}: Armistice signed between ${a.name} and ${b.name}.`;
      } else if (peacefulBorders.length > 0) {
        const pair = rng.pick(peacefulBorders);
        if (pair.a && pair.b) {
          const becomeWar = rng.chance(0.6);
          const nextRel = becomeWar ? 'war' : 'ally';
          pair.a.relations[pair.b.id] = nextRel;
          pair.b.relations[pair.a.id] = nextRel;
          eventText = becomeWar
            ? `Year ${year}: War erupted between ${pair.a.name} and ${pair.b.name}!`
            : `Year ${year}: ${pair.a.name} and ${pair.b.name} forged a formal alliance.`;
        }
      }
    }

    // Sync settlement owners to their updated province owners
    for (const s of geopolitics.settlements) {
      if (s.provinceIndex > 0) {
        s.realmId = provinces[s.provinceIndex - 1].realmId;
      }
    }

    recomputeBorderFields(geopolitics, terrain);
    const snap = snapshotState(geopolitics, year, eventText);
    history.push(snap);
    cursor = history.length - 1;
    return snap;
  }

  return {
    get year() { return history[cursor].year; },
    get baseYear() { return baseYear; },
    get cursor() { return cursor; },
    get length() { return history.length; },
    get current() { return history[cursor]; },
    get chronicle() { return history; },
    stepForward,
    scrubTo: applySnapshot,
    reset: () => applySnapshot(0),
  };
}
