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
 *   listScenes?(): [{id, name, active}]   optional: scenes the GM can attach
 *   viewScene?(id), activateScene?(id)    optional: open / activate a scene
 */
import {
  REGIONS,
  REGION_INDEX,
  UNKNOWN_REGIONS,
  parseGrid,
  hashString,
  buildRegionMap,
  buildOwnerMap,
  rasterAt,
  generateSystemDetail,
  GENERATOR_DEFAULTS,
  routeLane,
  buildLocalRoutes
} from "./galaxy-model.js";
import { generateHooks } from "./hook-generator.js";
import { generateLore } from "./lore-generator.js";

const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
const slug = (s) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "system";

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
    this._details = new Map();
  }

  async init() {
    const get = async (p) => {
      if (this.loader) return this.loader(p);
      const res = await fetch(this.basePath + p);
      if (!res.ok) throw new Error(`Galaxy map: could not load ${p} (${res.status})`);
      return res.json();
    };
    const [factions, systems, catalog, presetIndex] = await Promise.all([
      get("data/factions.json"),
      get("data/systems.json"),
      get("data/catalog.json").catch(() => ({ regions: [], systems: [] })),
      get("data/presets.json")
    ]);
    const lore = await get("data/lore.json").catch(() => ({ systems: {} }));
    this.lore = lore.systems ?? {};
    this.baseFactions = factions.factions;
    this.hyperlanes = systems.hyperlanes ?? [];

    const detailed = systems.systems.map((s) => this._prepareDetailed(s));
    const ids = new Set(detailed.map((s) => s.id));
    // catalogue entries that are another name for a featured system (e.g. Rakata Prime = Lehon)
    const aliasGrid = new Set(detailed.flatMap((s) => [s.name, ...(s.aliases ?? [])].map((n) => `${n.toLowerCase()}|${s.grid}`)));
    const minor = [];
    for (const [name, sector, regionIdx, grid] of catalog.systems ?? []) {
      const g = parseGrid(grid);
      if (!g || aliasGrid.has(`${name.toLowerCase()}|${grid}`)) continue;
      let id = slug(name);
      if (ids.has(id)) id = `${id}-${grid.toLowerCase()}`;
      if (ids.has(id)) continue;
      ids.add(id);
      const h = hashString(id);
      const region = catalog.regions[regionIdx] ?? "Unknown";
      minor.push({
        id,
        name,
        sector,
        region,
        regionIndex: REGION_INDEX.get(region) ?? -1,
        grid,
        x: g.col + 0.04 + ((h & 0xffff) / 0xffff) * 0.92,
        y: g.row + 0.04 + ((h >>> 16) / 0xffff) * 0.92,
        minor: true,
        ...(this.lore[`${name}|${grid}`] ? { hasLore: true, aliases: this.lore[`${name}|${grid}`].aliases } : {})
      });
    }
    this.systems = [...detailed, ...minor];
    this.detailedSystems = detailed;
    this.systemById = new Map(this.systems.map((s) => [s.id, s]));
    this.regionMap = buildRegionMap(this.systems);
    for (const lane of this.hyperlanes) lane.route = routeLane(lane.points, this.systemById, this.systems);
    // importance decides how prominent a system is when zoomed out:
    // 3 featured, 2 on a major hyperlane, 1 on a minor one, 0 everything else
    for (const s of this.systems) s.tier = s.detailed ? 3 : s.hasLore ? 1 : 0;
    for (const lane of this.hyperlanes) {
      const t = (lane.tier ?? "major") === "major" ? 2 : 1;
      for (const p of lane.route) if (p.id && p.tier < t) p.tier = t;
    }

    const presets = await Promise.all(presetIndex.presets.map((id) => get(`data/presets/${id}.json`)));
    for (const p of presets) this.presets[p.id] = p;
    this.presetOrder = presetIndex.presets;
    this.defaultPreset = presetIndex.default ?? this.presetOrder[0];
    this.reloadState();
    return this;
  }

  _prepareDetailed(s) {
    const g = parseGrid(s.grid) ?? { col: 0, row: 0 };
    const [ox, oy] = s.offset ?? [0.5, 0.5];
    const sys = {
      ...s,
      x: g.col + ox,
      y: g.row + oy,
      regionIndex: REGION_INDEX.get(s.region) ?? -1,
      stars: s.stars ?? [],
      bodies: s.bodies ?? [],
      belts: s.belts ?? [],
      detailed: true
    };
    this._registerBodies(sys);
    this._details.set(sys.id, sys);
    return sys;
  }

  _registerBodies(sys) {
    for (const b of sys.bodies) {
      this._bodies.set(b.id, { body: b, system: sys, parent: null });
      for (const m of b.moons ?? []) this._bodies.set(m.id, { body: m, system: sys, parent: b });
    }
  }

  /** Full system (stars, planets) for the system view; generated for catalogue entries. */
  systemDetail(id) {
    this._checkGenerator();
    if (this._details.has(id)) return this._details.get(id);
    const sys = this.system(id);
    if (!sys) return null;
    const detail = generateSystemDetail(sys, this.generatorSettings, sys.hasLore ? this.lore[`${sys.name}|${sys.grid}`] : null);
    generateLore(detail, { lanes: this.lanesThrough(sys.id).map((l) => l.name), seed: this.generatorSettings.seed, minorOnly: !!sys.hasLore });
    this._registerBodies(detail);
    this._details.set(id, detail);
    return detail;
  }

  /* ---------------- generator settings ---------------- */

  /** The GM's base settings for generated systems, merged over the defaults. */
  get generatorSettings() {
    return { ...GENERATOR_DEFAULTS, ...(this.state.generator ?? {}) };
  }

  /** Drop cached generated systems when the settings they were built from change. */
  _checkGenerator() {
    const key = JSON.stringify(this.generatorSettings);
    if (key === this._genKey) return;
    this._genKey = key;
    for (const [id, d] of this._details) {
      if (!d.generated) continue;
      for (const b of d.bodies) {
        this._bodies.delete(b.id);
        for (const m of b.moons ?? []) this._bodies.delete(m.id);
      }
      this._details.delete(id);
    }
  }

  async setGenerator(patch) {
    this._requireGM();
    const next = { ...this.generatorSettings, ...patch };
    const diff = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== GENERATOR_DEFAULTS[k]));
    if (Object.keys(diff).length) this.state.generator = diff;
    else delete this.state.generator;
    await this._commit();
  }

  /* ---------------- state ---------------- */

  reloadState() {
    this.state = clone(this.adapter.loadState() ?? {}) ?? {};
    this._normaliseState();
    this._changed();
  }

  _normaliseState() {
    this.state.presets ??= {};
    this.state.customFactions ??= [];
    this.state.visibility ??= {};
    this.state.factionEdits ??= {};
    this.state.removedFactions ??= [];
    this.state.scenes ??= {};
    this.state.dates ??= {};
    if (!this.presets[this.state.activePreset]) this.state.activePreset = this.defaultPreset;
    const removed = new Set(this.state.removedFactions);
    this.factions = [
      ...this.baseFactions.filter((f) => !removed.has(f.id)).map((f) => ({ ...f, ...(this.state.factionEdits[f.id] ?? {}), builtIn: true })),
      ...this.state.customFactions.map((f) => ({ ...f, custom: true }))
    ];
    this.factionById = new Map(this.factions.map((f) => [f.id, f]));
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _changed() {
    this.version++;
    this._owner = null;
    for (const fn of this._listeners) fn(this);
  }

  async _commit() {
    this._normaliseState();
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
    this._checkGenerator();
    if (!this._bodies.has(id)) {
      // generated bodies are created on demand: "<system>--<n>[-m<k>]"
      const sysId = id.split("--")[0];
      if (this.system(sysId)) this.systemDetail(sysId);
    }
    return this._bodies.get(id) ?? null;
  }

  regionAt(x, y) {
    const i = rasterAt(this.regionMap, x, y);
    return i >= 0 ? REGIONS[i] : null;
  }

  zones() {
    return this.activePreset?.zones ?? [];
  }

  /** Systems with an owner set directly by the preset or the GM (null = explicitly unclaimed). */
  _explicitControl() {
    const out = new Map(Object.entries(this.activePreset?.control ?? {}));
    for (const [k, v] of Object.entries(this.state.presets[this.state.activePreset]?.control ?? {})) out.set(k, v);
    return out;
  }

  /** Faction territory raster for the active preset, rebuilt when anything changes. */
  ownerMap() {
    if (!this._owner) {
      const explicit = [];
      for (const [id, faction] of this._explicitControl()) {
        const s = this.system(id);
        if (s) explicit.push({ x: s.x, y: s.y, faction });
      }
      this._owner = buildOwnerMap(this.regionMap, this.factions, this.zones(), explicit, this.systems);
    }
    return this._owner;
  }

  /** Faction id controlling a system: explicit control wins, otherwise the territory it sits in. */
  controlOf(systemId) {
    const ps = this.state.presets[this.state.activePreset];
    if (ps && has(ps.control, systemId)) return ps.control[systemId];
    if (has(this.activePreset?.control, systemId)) return this.activePreset.control[systemId];
    const s = this.system(systemId);
    if (!s) return null;
    const map = this.ownerMap();
    const i = rasterAt(map, s.x, s.y);
    return i >= 0 ? map.factions[i] : null;
  }

  isControlEdited(systemId) {
    return has(this.state.presets[this.state.activePreset]?.control, systemId);
  }

  /** Hidden from players? Unknown Regions systems start hidden; the GM can reveal or hide any system. */
  isHidden(systemId) {
    const v = this.state.visibility[systemId];
    if (v !== undefined) return !v;
    return this.system(systemId)?.regionIndex === UNKNOWN_REGIONS;
  }

  /**
   * Can the current user see this raster cell? Players don't see territory
   * around hidden systems, or uncharted Unknown Regions space with no revealed
   * system nearby.
   */
  cellVisibility() {
    if (this.isGM) return null;
    if (this._cellVis?.version === this.version) return this._cellVis.mask;
    const hidden = this.systems.map((sys) => this.isHidden(sys.id));
    const { data, nearestSys } = this.regionMap;
    const mask = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i++) {
      const n = nearestSys[i];
      mask[i] = n >= 0 ? (hidden[n] ? 0 : 1) : data[i] === UNKNOWN_REGIONS ? 0 : 1;
    }
    this._cellVis = { version: this.version, mask };
    return mask;
  }

  /** Systems the current user may see. */
  visibleSystems() {
    return this.isGM ? this.systems : this.systems.filter((s) => !this.isHidden(s.id));
  }

  canSee(systemId) {
    return this.isGM || !this.isHidden(systemId);
  }

  /** Merged info for a planet or moon: description, status, hooks, notes. */
  planetInfo(bodyId) {
    const entry = this.bodyEntry(bodyId);
    if (!entry) return null;
    const { body, system, parent } = entry;
    // presets may key a generated system's main world by the system id, since its body id depends on the generator
    const presetPlanets = this.activePreset?.planets ?? {};
    const preset = presetPlanets[bodyId] ?? (body.main && system.generated ? presetPlanets[system.id] : undefined) ?? {};
    const edits = this.state.presets[this.state.activePreset]?.planets?.[bodyId] ?? {};
    const faction = this.faction(this.controlOf(system.id));
    const status = edits.status ?? preset.status ?? (faction ? `${faction.status}.` : "No faction holds this world.");
    const hooks = edits.hooks ?? [...(preset.hooks ?? []), ...(body.hooks ?? [])];
    let description = edits.description ?? preset.description ?? body.description;
    if (!description) {
      description = body.main
        ? `The principal world of the ${system.name} system${system.sector ? `, in the ${system.sector} sector` : ""} of the ${system.region}. No detailed survey is on file yet.`
        : `A ${body.type ?? "minor"} ${parent ? "moon" : "world"} in the ${system.name} system.`;
    }
    return {
      id: body.id,
      name: body.name,
      type: body.type,
      body,
      system,
      parent,
      faction,
      description,
      features: preset.features ?? body.features ?? [],
      history: body.history ?? "",
      status,
      hooks,
      gmNotes: edits.gmNotes ?? "",
      destroyed: edits.destroyed ?? preset.destroyed ?? body.destroyed ?? false,
      condition: (edits.destroyed ?? preset.destroyed ?? body.destroyed) ? null : ((c) => (c && c !== "normal" ? c : null))(edits.condition ?? preset.condition ?? body.condition),
      edited: Object.keys(edits).length > 0
    };
  }

  /** Factions holding territory near a system, other than its own. */
  rivalsNear(systemId) {
    const sys = this.system(systemId);
    if (!sys) return [];
    const own = this.controlOf(systemId);
    const map = this.ownerMap();
    const vis = this.cellVisibility();
    const found = new Set();
    for (const r of [0.8, 1.5]) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = sys.x + Math.cos(a) * r;
        const y = sys.y + Math.sin(a) * r;
        if (vis) {
          const cell = Math.floor(y / map.res) * map.w + Math.floor(x / map.res);
          if (!vis[cell]) continue;
        }
        const i = rasterAt(map, x, y);
        const f = i >= 0 ? map.factions[i] : null;
        if (f && f !== own && f !== "independent") found.add(f);
      }
    }
    return [...found].map((id) => this.faction(id)).filter(Boolean);
  }

  /** Generated plot hooks for a planet or moon, built from what the map knows about it. */
  suggestedHooks(bodyId, seed = 0, count = 3) {
    const info = this.planetInfo(bodyId);
    if (!info) return [];
    const sys = info.system;
    return generateHooks(
      {
        id: bodyId,
        preset: this.activePresetId,
        planet: info.name,
        system: sys.name,
        type: info.type,
        region: sys.region,
        faction: info.faction,
        rivals: this.rivalsNear(sys.id),
        lanes: this.lanesThrough(sys.id).map((l) => l.name),
        features: info.features.filter((f) => !/^(Starport|Local trade): /.test(f)).map((f) => f.split(": ")[0]),
        destroyed: info.destroyed,
        isMoon: !!info.parent,
        parent: info.parent?.name
      },
      seed,
      count
    );
  }

  countByFaction() {
    const counts = {};
    for (const s of this.visibleSystems()) {
      const f = this.controlOf(s.id);
      if (f) counts[f] = (counts[f] ?? 0) + 1;
    }
    return counts;
  }

  countByRegion() {
    const counts = {};
    for (const s of this.visibleSystems()) counts[s.regionIndex] = (counts[s.regionIndex] ?? 0) + 1;
    return counts;
  }

  hiddenCount(regionIndex = null) {
    return this.systems.filter((s) => (regionIndex === null || s.regionIndex === regionIndex) && this.isHidden(s.id)).length;
  }

  search(text) {
    const q = text.trim().toLowerCase();
    if (!q) return [];
    const starts = [];
    const contains = [];
    for (const s of this.visibleSystems()) {
      const n = [s.name, ...(s.aliases ?? [])].find((x) => x.toLowerCase().includes(q))?.toLowerCase() ?? s.name.toLowerCase();
      const entry = { kind: "system", system: s, label: `${s.name} · ${s.grid}` };
      if (n.startsWith(q)) starts.push(entry);
      else if (n.includes(q)) contains.push(entry);
      if (!s.detailed) continue;
      for (const b of s.bodies) {
        for (const it of [b, ...(b.moons ?? [])]) {
          if (it.name !== s.name && it.name.toLowerCase().includes(q)) {
            contains.push({ kind: "body", system: s, body: it, label: `${it.name} (${s.name})` });
          }
        }
      }
    }
    const rank = (r) => (r.system.detailed ? 0 : 1);
    starts.sort((a, b) => rank(a) - rank(b) || a.system.name.length - b.system.name.length);
    return [...starts, ...contains].slice(0, 14);
  }

  /* ---------------- GM edits ---------------- */

  /* ---------- hyperlanes ---------- */

  /** Named lanes whose route runs through a system. */
  lanesThrough(systemId) {
    return this.hyperlanes.filter((l) => (l.route ?? []).some((p) => p.id === systemId));
  }

  /** Unnamed local routes between neighbouring systems, built on first use. */
  get localRoutes() {
    this._localRoutes ??= buildLocalRoutes(this.systems);
    return this._localRoutes;
  }

  /* ---------- campaign calendar ---------- */

  /** The campaign's current day for the active era (days since 0 ABY; negative is BBY). */
  get campaignDay() {
    return this.state.dates?.[this.activePresetId] ?? this.activePreset?.startDay ?? 0;
  }

  async setCampaignDay(day) {
    this._requireGM();
    this.state.dates[this.activePresetId] = Math.round(day);
    await this._commit();
  }

  /* ---------- planet conditions ---------- */

  /**
   * Systems with a world whose condition the GM or preset has set, with the
   * most serious one: { systemId: condition }. Cached per version.
   */
  systemConditions() {
    if (this._condCache?.version === this.version) return this._condCache.map;
    const rank = { destroyed: 6, siege: 5, blockaded: 4, quarantined: 3, occupied: 2, abandoned: 1 };
    const map = {};
    const ids = new Set([...Object.keys(this.activePreset?.planets ?? {}), ...Object.keys(this.state.presets?.[this.state.activePreset]?.planets ?? {})]);
    for (const id of ids) {
      let bodyId = id;
      if (!this.bodyEntry(id) && this.system(id)) bodyId = this.systemDetail(id)?.bodies.find((b) => b.main)?.id;
      const entry = bodyId ? this.bodyEntry(bodyId) : null;
      if (!entry) continue;
      const info = this.planetInfo(bodyId);
      const cond = info ? (info.destroyed ? "destroyed" : info.condition) : null;
      if (!cond || !this.canSee(entry.system.id)) continue;
      const sid = entry.system.id;
      if (!map[sid] || rank[cond] > rank[map[sid]]) map[sid] = cond;
    }
    this._condCache = { version: this.version, map };
    return map;
  }

  /* ---------- scenes and the party ---------- */

  get hasScenes() {
    return typeof this.adapter.listScenes === "function";
  }

  listScenes() {
    return this.hasScenes ? this.adapter.listScenes() ?? [] : [];
  }

  /** Scenes attached to a system or planet id, with names resolved where possible. */
  scenesFor(targetId) {
    const known = new Map(this.listScenes().map((sc) => [sc.id, sc]));
    return (this.state.scenes?.[targetId] ?? []).map((sc) => ({ ...sc, ...(known.get(sc.id) ?? {}), missing: this.hasScenes && !known.has(sc.id) }));
  }

  async attachScene(targetId, scene) {
    this._requireGM();
    const list = (this.state.scenes[targetId] ??= []);
    if (list.some((x) => x.id === scene.id)) return;
    list.push({ id: scene.id, name: scene.name });
    await this._commit();
  }

  async detachScene(targetId, sceneId) {
    this._requireGM();
    const list = (this.state.scenes[targetId] ?? []).filter((x) => x.id !== sceneId);
    if (list.length) this.state.scenes[targetId] = list;
    else delete this.state.scenes[targetId];
    await this._commit();
  }

  /** Where the party is: { systemId, bodyId|null } or null. Players only see it if they can see the system. */
  get party() {
    const p = this.state.party;
    if (!p?.systemId || !this.system(p.systemId)) return null;
    if (!this.canSee(p.systemId)) return null;
    return p;
  }

  async setParty(systemId, bodyId = null) {
    this._requireGM();
    if (systemId) this.state.party = { systemId, bodyId: bodyId ?? null };
    else delete this.state.party;
    await this._commit();
  }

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

  _setVisibility(sys, hidden) {
    const defaultHidden = sys.regionIndex === UNKNOWN_REGIONS;
    if (hidden === defaultHidden) delete this.state.visibility[sys.id];
    else this.state.visibility[sys.id] = !hidden;
  }

  async setHidden(systemId, hidden) {
    this._requireGM();
    const sys = this.system(systemId);
    if (!sys) return;
    this._setVisibility(sys, hidden);
    await this._commit();
  }

  /** Reveal or hide every system in a region at once. */
  async setRegionHidden(regionIndex, hidden) {
    this._requireGM();
    for (const s of this.systems) if (s.regionIndex === regionIndex) this._setVisibility(s, hidden);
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

  async addFaction({ name, color, status, description = "", type = "independent", eras = [] }) {
    this._requireGM();
    const base = slug(name) || "faction";
    let id = `custom-${base}`;
    let n = 2;
    while (this.factionById.has(id)) id = `custom-${base}-${n++}`;
    this.state.customFactions.push({ id, name, color, status: status || `Held by ${name}`, description, type, eras });
    await this._commit();
    return id;
  }

  /** Edit any faction. Built-in factions keep their defaults and store only the changes. */
  async updateFaction(id, patch) {
    this._requireGM();
    const custom = this.state.customFactions.find((f) => f.id === id);
    if (custom) Object.assign(custom, patch);
    else this.state.factionEdits[id] = { ...(this.state.factionEdits[id] ?? {}), ...patch };
    await this._commit();
  }

  isFactionEdited(id) {
    return !!this.state.factionEdits?.[id];
  }

  async resetFaction(id) {
    this._requireGM();
    delete this.state.factionEdits[id];
    await this._commit();
  }

  /** Delete a faction. Systems it held directly become unclaimed; built-in factions can be restored. */
  async removeFaction(id) {
    this._requireGM();
    if (this.state.customFactions.some((f) => f.id === id)) {
      this.state.customFactions = this.state.customFactions.filter((f) => f.id !== id);
    } else if (!this.state.removedFactions.includes(id)) {
      this.state.removedFactions.push(id);
    }
    for (const ps of Object.values(this.state.presets)) {
      for (const [sys, f] of Object.entries(ps.control)) if (f === id) ps.control[sys] = null;
    }
    await this._commit();
  }

  async restoreBuiltInFactions() {
    this._requireGM();
    this.state.removedFactions = [];
    await this._commit();
  }

  /** Systems held by a faction under the active preset, featured systems first. */
  systemsOf(factionId) {
    return this.visibleSystems().filter((s) => this.controlOf(s.id) === factionId);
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
    await this._commit();
  }
}
