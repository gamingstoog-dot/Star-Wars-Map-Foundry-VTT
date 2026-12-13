import { REGIONS } from "./galaxy-model.js";

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.replace(/./g, "$&$&") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Paints an index raster (one palette entry per cell, -1 = empty) into a
 * canvas: soft fill, stronger borders, then a small blur so edges stay smooth
 * when the canvas is scaled up on screen.
 */
function paintRaster({ w, h, data }, palette, fillAlpha, edgeAlpha) {
  const colors = palette.map(hexToRgb);
  const raw = new Uint8ClampedArray(w * h * 4);
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = py * w + px;
      const o = data[i];
      if (o < 0 || !colors[o]) continue;
      let edge = false;
      for (let dy = -1; dy <= 1 && !edge; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || data[ny * w + nx] !== o) {
            edge = true;
            break;
          }
        }
      }
      const [r, g, b] = colors[o];
      raw[i * 4] = r;
      raw[i * 4 + 1] = g;
      raw[i * 4 + 2] = b;
      raw[i * 4 + 3] = edge ? edgeAlpha : fillAlpha;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(w, h);
  const out = img.data;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = py + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = px + dx;
          if (nx < 0 || nx >= w) continue;
          const j = (ny * w + nx) * 4;
          const al = raw[j + 3];
          r += raw[j] * al;
          g += raw[j + 1] * al;
          b += raw[j + 2] * al;
          a += al;
          n++;
        }
      }
      if (a > 0) {
        const i = (py * w + px) * 4;
        out[i] = r / a;
        out[i + 1] = g / a;
        out[i + 2] = b / a;
        out[i + 3] = a / n;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Faction territory for the active preset. */
export function buildTerritory(store) {
  let map = store.ownerMap();
  const vis = store.cellVisibility();
  if (vis) {
    const data = map.data.slice();
    for (let i = 0; i < data.length; i++) if (!vis[i]) data[i] = -1;
    map = { ...map, data };
  }
  const palette = map.factions.map((id) => store.faction(id)?.color ?? "#888888");
  return { canvas: paintRaster(map, palette, 46, 190), res: map.res };
}

/** Galactic regions (Deep Core to Outer Rim, Wild Space, Unknown Regions, Hutt Space). */
export function buildRegions(store, { borderOnly = false } = {}) {
  const palette = REGIONS.map((r) => r.color);
  return { canvas: paintRaster(store.regionMap, palette, borderOnly ? 0 : 52, borderOnly ? 70 : 170), res: store.regionMap.res };
}

/**
 * Where to write each region's name: on the galaxy's vertical axis just inside
 * the top of each ring region, and at the densest point for the others.
 */
export function regionLabelPoints(store, center) {
  const { w, h, res, data, peak } = store.regionMap;
  const cx = Math.floor(center.x / res);
  const cyCell = Math.floor(center.y / res);
  const points = [];
  REGIONS.forEach((reg, idx) => {
    if (idx >= 1 && idx <= 6) {
      // walk down the centre column from the top; the first run of this region above the core
      for (let py = 0; py < cyCell; py++) {
        if (data[py * w + cx] !== idx) continue;
        let end = py;
        while (end < cyCell && data[(end + 1) * w + cx] === idx) end++;
        if ((end - py) * res >= 0.25) {
          points.push({ idx, name: reg.name, x: center.x, y: ((py + end) / 2 + 0.5) * res, ring: true });
          return;
        }
        py = end;
      }
    }
    if (idx === 0) return points.push({ idx, name: reg.name, x: center.x, y: center.y, ring: true });
    const p = peak?.[idx];
    if (p && p.v > 0) points.push({ idx, name: reg.name, x: p.x, y: p.y, ring: false });
  });
  return points;
}
