/**
 * Pure data helpers (no DOM): the galactic grid, region rasters, faction
 * territory rasters and procedurally generated systems for catalogue entries.
 */

export const GALAXY = {
  // World coordinates are in grid squares. Column A is x 0-1, row 1 is y 0-1.
  width: 24,
  height: 22,
  center: { x: 11.5, y: 10.3 },
  radius: 10.8
};

/** Regions in order from the centre outward, plus the special areas. */
export const REGIONS = [
  { name: "Deep Core", color: "#f4efe2" },
  { name: "Core Worlds", color: "#f2c94c" },
  { name: "Colonies", color: "#ef8f3d" },
  { name: "Inner Rim", color: "#d9668f" },
  { name: "Expansion Region", color: "#3db8a6" },
  { name: "Mid Rim", color: "#9a72e6" },
  { name: "Outer Rim", color: "#4d96e8" },
  { name: "Wild Space", color: "#7d8aa8" },
  { name: "Unknown Regions", color: "#4a5a86" },
  { name: "Hutt Space", color: "#8db53c" }
];
export const REGION_INDEX = new Map(REGIONS.map((r, i) => [r.name, i]));
REGION_INDEX.set("Outer Rim Territories", REGION_INDEX.get("Outer Rim"));
export const UNKNOWN_REGIONS = REGION_INDEX.get("Unknown Regions");

const COLUMNS = "ABCDEFGHIJKLMNOPQRSTUVWX";
export const COLUMN_LETTERS = COLUMNS;

/** "R-16" -> { col: 17, row: 15 } (zero-based). */
export function parseGrid(grid) {
  const m = /^\s*([A-Xa-x])\s*-?\s*(\d{1,2})\s*$/.exec(grid ?? "");
  if (!m) return null;
  return { col: COLUMNS.indexOf(m[1].toUpperCase()), row: Number(m[2]) - 1 };
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Small deterministic PRNG so the galaxy looks the same for everyone. */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* Spatial index                                                       */
/* ------------------------------------------------------------------ */

function bucketIndex(systems) {
  const buckets = new Map();
  for (const s of systems) {
    const k = `${Math.floor(s.x)},${Math.floor(s.y)}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(s);
  }
  return buckets;
}

function nearest(buckets, x, y, reach) {
  let best = null;
  let bestD = reach * reach;
  const r = Math.ceil(reach);
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  for (let gy = cy - r; gy <= cy + r; gy++) {
    for (let gx = cx - r; gx <= cx + r; gx++) {
      const list = buckets.get(`${gx},${gy}`);
      if (!list) continue;
      for (const s of list) {
        const d = (s.x - x) ** 2 + (s.y - y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = s;
        }
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* Regions: every point takes the region of its nearest listed system  */
/* ------------------------------------------------------------------ */

export const RASTER_RES = 0.08;

/**
 * Each cell takes the region with the most nearby systems (Gaussian-weighted),
 * which turns per-grid-square catalogue data into smooth region shapes.
 * Cells with too little nearby data are left empty (outside the charted galaxy).
 * Also returns, per region, the cell where it is most concentrated (for labels).
 */
export function buildRegionMap(systems) {
  const res = RASTER_RES;
  const w = Math.ceil(GALAXY.width / res);
  const h = Math.ceil(GALAXY.height / res);
  const data = new Int8Array(w * h).fill(-1);
  const nearestSys = new Int32Array(w * h).fill(-1);
  systems.forEach((s, i) => (s._i = i));
  const buckets = bucketIndex(systems.filter((s) => s.regionIndex >= 0));
  const sigma = 0.6;
  const k = 1 / (2 * sigma * sigma);
  const reach = 1.6;
  const votes = new Float32Array(REGIONS.length);
  const peak = REGIONS.map(() => ({ v: 0, x: 0, y: 0 }));
  for (let py = 0; py < h; py++) {
    const y = (py + 0.5) * res;
    for (let px = 0; px < w; px++) {
      const x = (px + 0.5) * res;
      votes.fill(0);
      let total = 0;
      let nearD = 0.81;
      let nearI = -1;
      const cx = Math.floor(x);
      const cy = Math.floor(y);
      for (let gy = cy - 2; gy <= cy + 2; gy++) {
        for (let gx = cx - 2; gx <= cx + 2; gx++) {
          const list = buckets.get(`${gx},${gy}`);
          if (!list) continue;
          for (const s of list) {
            const d2 = (s.x - x) ** 2 + (s.y - y) ** 2;
            if (d2 > reach * reach) continue;
            if (d2 < nearD) {
              nearD = d2;
              nearI = s._i;
            }
            const wgt = Math.exp(-d2 * k);
            votes[s.regionIndex] += wgt;
            total += wgt;
          }
        }
      }
      nearestSys[py * w + px] = nearI;
      if (total < 0.35) continue;
      let best = 0;
      for (let r = 1; r < votes.length; r++) if (votes[r] > votes[best]) best = r;
      data[py * w + px] = best;
      if (votes[best] > peak[best].v) peak[best] = { v: votes[best], x, y };
    }
  }
  return { w, h, res, data, peak, nearestSys };
}

export function rasterAt(map, x, y) {
  const px = Math.floor(x / map.res);
  const py = Math.floor(y / map.res);
  if (px < 0 || py < 0 || px >= map.w || py >= map.h) return -1;
  return map.data[py * map.w + px];
}

/* ------------------------------------------------------------------ */
/* Faction territory                                                   */
/* ------------------------------------------------------------------ */

const SYSTEM_REACH = 0.7; // how far a system with an explicit owner projects control
const HOLE_REACH = 0.45; // an explicitly unclaimed system carves a pocket out of zones

function inZone(zone, x, y, region, near) {
  if (zone.shape === "circle") return (x - zone.x) ** 2 + (y - zone.y) ** 2 <= zone.r ** 2;
  if (zone.shape === "regions") return region >= 0 && zone._regions.has(region);
  if (zone.shape === "sectors") return near >= 0 && zone._sectors.has(near);
  if (zone.shape === "polygon") {
    const pts = zone.points;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  return false;
}

/**
 * Faction owner per raster cell. Zones give broad coverage inside the mapped
 * galaxy; systems with an explicit owner then claim the space around them.
 * Returns { w, h, res, data: Int16Array of faction indices, factions: [ids] }.
 */
export function buildOwnerMap(regionMap, factions, zones, explicit, systems) {
  const { w, h, res } = regionMap;
  const factionIds = factions.map((f) => f.id);
  const index = new Map(factionIds.map((id, i) => [id, i]));
  const zs = zones
    .filter((z) => index.has(z.faction))
    .map((z) => {
      const sectors = new Set(z.sectors ?? []);
      const sectorSystems = new Set();
      if (sectors.size) systems.forEach((s, i) => sectors.has(s.sector) && sectorSystems.add(i));
      return { ...z, _idx: index.get(z.faction), _regions: new Set((z.regions ?? []).map((n) => REGION_INDEX.get(n))), _sectors: sectorSystems };
    });
  const pts = explicit.map(({ x, y, faction }) => ({ x, y, idx: faction && index.has(faction) ? index.get(faction) : -1 }));
  const buckets = bucketIndex(pts);
  const data = new Int16Array(w * h).fill(-1);
  for (let py = 0; py < h; py++) {
    const y = (py + 0.5) * res;
    for (let px = 0; px < w; px++) {
      const i = py * w + px;
      const region = regionMap.data[i];
      if (region < 0) continue;
      const x = (px + 0.5) * res;
      let idx = -1;
      const near = regionMap.nearestSys[i];
      for (const z of zs) {
        // region-wide zones stop at the Unknown Regions; circles, polygons and sectors reach anywhere
        if (region === UNKNOWN_REGIONS && z.shape === "regions") continue;
        if (inZone(z, x, y, region, near)) idx = z._idx;
      }
      const s = nearest(buckets, x, y, SYSTEM_REACH);
      if (s) {
        const d = Math.hypot(s.x - x, s.y - y);
        if (s.idx >= 0) idx = s.idx;
        else if (d < HOLE_REACH) idx = -1;
      }
      data[i] = idx;
    }
  }
  return { w, h, res, data, factions: factionIds };
}

/* ------------------------------------------------------------------ */
/* Procedural systems for catalogue entries                            */
/* ------------------------------------------------------------------ */

const STAR_CLASSES = [
  { cls: "M", color: "#ffb07a", size: 0.8, w: 30 },
  { cls: "K", color: "#ffcf8f", size: 0.9, w: 25 },
  { cls: "G", color: "#fff1c4", size: 1.0, w: 25 },
  { cls: "F", color: "#f8f6ff", size: 1.1, w: 12 },
  { cls: "A", color: "#dfe8ff", size: 1.2, w: 5 },
  { cls: "B", color: "#bcd0ff", size: 1.3, w: 3 }
];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];

function pick(rand, weighted) {
  const total = weighted.reduce((a, b) => a + b.w, 0);
  let r = rand() * total;
  for (const item of weighted) if ((r -= item.w) <= 0) return item;
  return weighted[weighted.length - 1];
}

/** Turns a catalogue entry into a full (generated) system the system view can draw. */
export function generateSystemDetail(sys) {
  const rand = rng(hashString(sys.id));
  const star = pick(rand, STAR_CLASSES);
  const stars = [{ name: sys.name, class: star.cls, color: star.color, size: star.size }];
  if (rand() < 0.12) {
    const b = pick(rand, STAR_CLASSES);
    stars[0].binary = { a: 0.2, period: 5 + rand() * 6, phase: 0 };
    stars.push({ name: `${sys.name} B`, class: b.cls, color: b.color, size: b.size * 0.8, binary: { a: 0.2, period: stars[0].binary.period, phase: 0.5 } });
  }
  const count = 1 + Math.floor(rand() * 5);
  const main = Math.min(count - 1, Math.floor(rand() * Math.min(3, count)));
  const bodies = [];
  let a = 0.35 + rand() * 0.3;
  for (let i = 0; i < count; i++) {
    let type;
    const t = rand();
    if (a < 0.6) type = t < 0.5 ? "barren" : t < 0.8 ? "lava" : "desert";
    else if (a < 1.8) type = ["grassland", "desert", "ocean", "forest", "rocky", "jungle", "swamp", "ice", "toxic"][Math.floor(t * 9)];
    else type = t < 0.6 ? "gas" : t < 0.85 ? "ice" : "barren";
    if (i === main && type === "gas" && rand() < 0.7) type = "rocky";
    const isMain = i === main;
    const name = isMain ? sys.name : `${sys.name} ${ROMAN[i]}`;
    const body = {
      id: `${sys.id}--${i + 1}`,
      name,
      type,
      size: type === "gas" ? 1 + rand() * 0.6 : 0.3 + rand() * 0.35,
      orbit: { a: +a.toFixed(2), period: Math.round(365 * Math.pow(a, 1.5)), phase: rand() },
      rings: type === "gas" && rand() < 0.35,
      generated: true,
      main: isMain
    };
    if (type === "gas" || (isMain && rand() < 0.4)) {
      const moons = type === "gas" ? 1 + Math.floor(rand() * 3) : 1;
      body.moons = Array.from({ length: moons }, (_, m) => ({
        id: `${body.id}-m${m + 1}`,
        name: `${name} ${String.fromCharCode(97 + m)}`,
        type: rand() < 0.5 ? "barren" : "ice",
        size: 0.15 + rand() * 0.08,
        orbit: { a: 3 + m * 1.1, period: 8 + m * 7 + rand() * 6 },
        generated: true
      }));
    }
    bodies.push(body);
    a *= 1.5 + rand() * 0.6;
  }
  return { ...sys, stars, bodies, belts: rand() < 0.25 ? [{ name: "Asteroid belt", inner: a * 0.55, outer: a * 0.66 }] : [], generated: true };
}
