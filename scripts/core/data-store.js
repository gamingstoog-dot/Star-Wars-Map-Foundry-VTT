/**
 * DataStore: loads the bundled galaxy data and merges the active preset with
 * the GM's saved changes. It knows nothing about Foundry; persistence goes
 * through an "adapter" so the same code runs in Foundry and in the preview page.
 *
 * Adapter interface:
 *   isGM: boolean
 *   showHooksToPlayers: boolean
 *   loadState(): object            saved GM state (may be empty)
 *   saveState(state): Promise
 */

export const GALAXY = {
  // World coordinates are in grid squares. Column A is x 0-1, row 1 is y 0-1.
  width: 24,
  height: 22,
  center: { x: 12.5, y: 10.5 },
  radius: 11.2,
  regions: [
    { name: "Deep Core", r: 0.9 },
    { name: "Core Worlds", r: 2.3 },
    { name: "Colonies", r: 3.1 },
    { name: "Inner Rim", r: 3.9 },
    { name: "Expansion Region", r: 4.8 },
    { name: "Mid Rim", r: 6.6 },
    { name: "Outer Rim", r: 9.8 },
    { name: "Wild Space", r: 11.2 }
  ]
};

/** True when a galactic coordinate lies in the stylised Unknown Regions (the western fringe). */
export function inUnknownRegions(x, y) {
  return x < 4.6 + 0.9 * Math.sin(y * 0.45 + 0.6);
}

const COLUMNS = "ABCDEFGHIJKLMNOPQRSTUVWX";

/** "R-16" -> { col: 17, row: 15 } (zero-based). */
export function parseGrid(grid) {
  const m = /^\s*([A-Xa-x])\s*-?\s*(\d{1,2})\s*$/.exec(grid ?? "");
  if (!m) return null;
  return { col: COLUMNS.indexOf(m[1].toUpperCase()), row: Number(m[2]) - 1 };
}

export function gridLabel(x, y) {
  const c = COLUMNS[Math.floor(x)] ?? "?";
  return `${c}-${Math.floor(y) + 1}`;
}

export const COLUMN_LETTERS = COLUMNS;

const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

export class DataStore {
  constructor({ basePath = "", adapter, loader = null }) {
    this.basePath = basePath && !basePath.endsWith("/") ? basePath + "/" : basePath;
    this.loader = loader; // optional (path) => json, used by the bundled preview
    this.adapter = adapter;
    this.factions = [];
    this.systems = [];
    this.hyperlanes = [];
    this.presets = {};
    this.presetOrder = [];
    this.defaultPreset = null;
    this.state = {};
    this.version = 0;
    this._listeners = new Set();
    this._bodies = new Map();
  }

  async init() {
    const get = async (p) => {
      if (this.loader) return this.loader(p);
      const res = await fetch(this.basePath + p);
      if (!res.ok) throw new Error(`Galaxy map: could not load ${p} (${res.status})`);
      return res.json();
    };
    const [factions, systems, presetIndex] = await Promise.all([
      get("data/factions.json"),
      get("data/systems.json"),
      get("data/presets.json")
    ]);
    this.baseFactions = factions.factions;
    this.hyperlanes = systems.hyperlanes ?? [];
    this.systems = systems.systems.map((s) => this._prepareSystem(s));
    this.systemById = new Map(this.systems.map((s) => [s.id, s]));
    const presets = await Promise.all(presetIndex.presets.map((id) => get(`data/presets/${id}.json`)));
    for (const p of presets) this.presets[p.id] = p;
    this.presetOrder = presetIndex.presets;
    this.defaultPreset = presetIndex.default ?? this.presetOrder[0];
    this.reloadState();
    return this;
  }

  _prepareSystem(s) {
    const g = parseGrid(s.grid) ?? { col: 0, row: 0 };
    const [ox, oy] = s.offset ?? [0.5, 0.5];
    const sys = { ...s, x: g.col + ox, y: g.row + oy, stars: s.stars ?? [], bodies: s.bodies ?? [], belts: s.belts ?? [] };
    for (const b of sys.bodies) {
      this._bodies.set(b.id, { body: b, system: sys, parent: null });
      for (const m of b.moons ?? []) this._bodies.set(m.id, { body: m, system: sys, parent: b });
    }
    return sys;
  }

  /* ---------------- state ---------------- */

  reloadState() {
    this.state = clone(this.adapter.loadState() ?? {}) ?? {};
    this.state.presets ??= {};
    this.state.customFactions ??= [];
    this.state.hiddenSystems ??= [];
    if (!this.presets[this.state.activePreset]) this.state.activePreset = this.defaultPreset;
    this.factions = [...this.baseFactions, ...this.state.customFactions];
    this.factionById = new Map(this.factions.map((f) => [f.id, f]));
    this._changed();
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _changed() {
    this.version++;
    for (const fn of this._listeners) fn(this);
  }

  async _commit() {
    this.factions = [...this.baseFactions, ...this.state.customFactions];
    this.factionById = new Map(this.factions.map((f) => [f.id, f]));
    this._changed();
    await this.adapter.saveState(clone(this.state));
  }

  get isGM() {
    return !!this.adapter.isGM;
  }

  get canSeeHooks() {
    return this.isGM || !!this.adapter.showHooksToPlayers;
  }

  get activePresetId() {
    return this.state.activePreset;
  }

  get activePreset() {
    return this.presets[this.state.activePreset];
  }

  _presetState(id = this.state.activePreset) {
    return (this.state.presets[id] ??= { control: {}, planets: {} });
  }

  /* ---------------- queries ---------------- */

  faction(id) {
    return id ? this.factionById.get(id) ?? null : null;
  }

  system(id) {
    return this.systemById.get(id) ?? null;
  }

  bodyEntry(id) {
    return this._bodies.get(id) ?? null;
  }

  /** Faction id controlling a system under the active preset (GM edits win). */
  controlOf(systemId) {
    const ps = this.state.presets[this.state.activePreset];
    if (ps && Object.prototype.hasOwnProperty.call(ps.control, systemId)) return ps.control[systemId];
    return this.activePreset?.control?.[systemId] ?? null;
  }

  isControlEdited(systemId) {
    const ps = this.state.presets[this.state.activePreset];
    return !!ps && Object.prototype.hasOwnProperty.call(ps.control, systemId);
  }

  zones() {
    return this.activePreset?.zones ?? [];
  }

  /** Merged info for a planet or moon: description, status, hooks, notes. */
  planetInfo(bodyId) {
    const entry = this.bodyEntry(bodyId);
    if (!entry) return null;
    const { body, system, parent } = entry;
    const preset = this.activePreset?.planets?.[bodyId] ?? {};
    const edits = this.state.presets[this.state.activePreset]?.planets?.[bodyId] ?? {};
    const factionId = this.controlOf(system.id);
    const faction = this.faction(factionId);
    const status = edits.status ?? preset.status ?? (faction ? `${faction.status}.` : "No faction holds this world.");
    const baseHooks = body.hooks ?? [];
    const presetHooks = preset.hooks ?? [];
    const hooks = edits.hooks ?? [...presetHooks, ...baseHooks];
    return {
      id: body.id,
      name: body.name,
      type: body.type,
      body,
      system,
      parent,
      faction,
      description: body.description ?? `A ${body.type ?? "minor"} world in the ${system.name} system.`,
      features: body.features ?? [],
      status,
      hooks,
      gmNotes: edits.gmNotes ?? "",
      destroyed: edits.destroyed ?? preset.destroyed ?? false,
      edited: Object.keys(edits).length > 0
    };
  }

  countByFaction() {
    const counts = {};
    for (const s of this.systems) {
      const f = this.controlOf(s.id);
      if (f) counts[f] = (counts[f] ?? 0) + 1;
    }
    return counts;
  }

  search(text) {
    const q = text.trim().toLowerCase();
    if (!q) return [];
    const out = [];
    for (const s of this.systems) {
      if (s.name.toLowerCase().includes(q)) out.push({ kind: "system", system: s, label: s.name });
      for (const b of s.bodies) {
        if (b.name.toLowerCase().includes(q) && b.name !== s.name) out.push({ kind: "body", system: s, body: b, label: `${b.name} (${s.name})` });
        for (const m of b.moons ?? []) {
          if (m.name.toLowerCase().includes(q)) out.push({ kind: "body", system: s, body: m, label: `${m.name} (${s.name})` });
        }
      }
    }
    return out.slice(0, 12);
  }

  /* ---------------- GM edits ---------------- */

  _requireGM() {
    if (!this.isGM) throw new Error("Galaxy map: only the GM can change the map.");
  }

  async setActivePreset(id) {
    this._requireGM();
    if (!this.presets[id]) return;
    this.state.activePreset = id;
    await this._commit();
  }

  async setControl(systemId, factionId) {
    this._requireGM();
    this._presetState().control[systemId] = factionId ?? null;
    await this._commit();
  }

  async clearControlEdit(systemId) {
    this._requireGM();
    delete this._presetState().control[systemId];
    await this._commit();
  }

  async updatePlanet(bodyId, patch) {
    this._requireGM();
    const planets = this._presetState().planets;
    const next = { ...(planets[bodyId] ?? {}), ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    if (Object.keys(next).length) planets[bodyId] = next;
    else delete planets[bodyId];
    await this._commit();
  }

  async resetPlanet(bodyId) {
    this._requireGM();
    delete this._presetState().planets[bodyId];
    await this._commit();
  }

  async resetActivePreset() {
    this._requireGM();
    delete this.state.presets[this.state.activePreset];
    await this._commit();
  }

  async addFaction({ name, color, status }) {
    this._requireGM();
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "faction";
    let id = `custom-${base}`;
    let n = 2;
    while (this.factionById.has(id)) id = `custom-${base}-${n++}`;
    this.state.customFactions.push({ id, name, color, status: status || `Held by ${name}`, custom: true });
    await this._commit();
    return id;
  }

  async removeFaction(id) {
    this._requireGM();
    this.state.customFactions = this.state.customFactions.filter((f) => f.id !== id);
    for (const ps of Object.values(this.state.presets)) {
      for (const [sys, f] of Object.entries(ps.control)) if (f === id) ps.control[sys] = null;
    }
    await this._commit();
  }

  exportState() {
    return JSON.stringify({ format: "sw-galaxy-map-state", version: 1, state: this.state }, null, 2);
  }

  async importState(json) {
    this._requireGM();
    const data = typeof json === "string" ? JSON.parse(json) : json;
    if (data?.format !== "sw-galaxy-map-state" || typeof data.state !== "object") {
      throw new Error("That file is not a galaxy map export.");
    }
    this.state = clone(data.state);
    this.state.presets ??= {};
    this.state.customFactions ??= [];
    if (!this.presets[this.state.activePreset]) this.state.activePreset = this.defaultPreset;
    await this._commit();
  }
}
