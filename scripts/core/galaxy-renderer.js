import { GALAXY, COLUMN_LETTERS, REGIONS, UNKNOWN_REGIONS, rng, traceSpline } from "./galaxy-model.js";
import { buildTerritory, buildRegions, regionLabelPoints } from "./overlays.js";
import { drawPartyMarker } from "./planet-art.js";

const TEX_SCALE = 64; // texture pixels per world unit

export class GalaxyRenderer {
  constructor(store) {
    this.store = store;
    this.cam = { x: GALAXY.center.x, y: GALAXY.center.y, scale: 30 };
    this.minScale = 20;
    this.maxScale = 520;
    this.layers = { overlay: "factions", regionBorders: true, hyperlanes: true, minorLanes: true, localLanes: true, grid: true, labels: true };
    this._regionCache = {};
    this.regionLabels = regionLabelPoints(store, GALAXY.center);
    this.hover = null;
    this.selected = null;
    this.flash = new Map();
    this._territoryVersion = -1;
    this._buildBackground();
    this._buildDetailStars();
  }

  /* ---------------- camera ---------------- */

  fit(w, h, resetCamera = true) {
    const s = Math.min(w / (GALAXY.radius * 2.15), h / (GALAXY.radius * 2.15));
    this.minScale = s * 0.8;
    this.homeScale = s;
    if (resetCamera) this.cam = { x: GALAXY.center.x, y: GALAXY.center.y, scale: s };
    else this.cam.scale = Math.max(this.minScale, this.cam.scale);
  }

  toScreen(x, y, w, h) {
    return [(x - this.cam.x) * this.cam.scale + w / 2, (y - this.cam.y) * this.cam.scale + h / 2];
  }

  toWorld(sx, sy, w, h) {
    return [(sx - w / 2) / this.cam.scale + this.cam.x, (sy - h / 2) / this.cam.scale + this.cam.y];
  }

  zoomAt(factor, sx, sy, w, h) {
    const [wx, wy] = this.toWorld(sx, sy, w, h);
    const scale = Math.min(this.maxScale, Math.max(this.minScale, this.cam.scale * factor));
    this.cam.scale = scale;
    this.cam.x = wx - (sx - w / 2) / scale;
    this.cam.y = wy - (sy - h / 2) / scale;
    this._clamp();
  }

  pan(dx, dy) {
    this.cam.x -= dx / this.cam.scale;
    this.cam.y -= dy / this.cam.scale;
    this._clamp();
  }

  _clamp() {
    this.cam.x = Math.min(GALAXY.width, Math.max(0, this.cam.x));
    this.cam.y = Math.min(GALAXY.height, Math.max(0, this.cam.y));
  }

  /* ---------------- precomputed art ---------------- */

  _buildBackground() {
    const W = GALAXY.width * TEX_SCALE;
    const H = GALAXY.height * TEX_SCALE;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    const cx = GALAXY.center.x * TEX_SCALE;
    const cy = GALAXY.center.y * TEX_SCALE;
    const R = GALAXY.radius * TEX_SCALE;

    // diffuse disc glow
    let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.05);
    g.addColorStop(0, "rgba(255,236,200,0.95)");
    g.addColorStop(0.08, "rgba(255,210,150,0.55)");
    g.addColorStop(0.25, "rgba(150,140,210,0.22)");
    g.addColorStop(0.6, "rgba(70,90,170,0.12)");
    g.addColorStop(1, "rgba(20,30,70,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // central bar / bulge
    const rand = rng(1977);
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < 9000; i++) {
      const r = Math.pow(rand(), 2.2) * R * 0.22;
      const a = rand() * Math.PI * 2;
      ctx.fillStyle = `rgba(255,${200 + Math.floor(rand() * 40)},${150 + Math.floor(rand() * 60)},${0.25 + rand() * 0.35})`;
      ctx.fillRect(cx + Math.cos(a) * r * 1.25, cy + Math.sin(a) * r * 0.8, 1.4, 1.4);
    }
    // spiral arms of dust and stars
    const arms = 4;
    for (let i = 0; i < 90000; i++) {
      const arm = i % arms;
      const t = 0.08 + 0.92 * Math.pow(rand(), 0.9);
      const r = t * R;
      const twist = 4.2 * Math.log(1 + 2.4 * t);
      const gauss = (rand() + rand() + rand() - 1.5) / 1.5;
      const spread = gauss * (0.22 + 0.25 * t);
      const a = (arm / arms) * Math.PI * 2 + twist + spread;
      const x = cx + Math.cos(a) * r + (rand() - 0.5) * R * 0.03;
      const y = cy + Math.sin(a) * r * 0.96 + (rand() - 0.5) * R * 0.03;
      const hot = rand();
      const core = Math.abs(gauss) < 0.35;
      const alpha = (core ? 0.32 : 0.16) + 0.35 * rand() * (1 - t * 0.5);
      ctx.fillStyle =
        hot > 0.9 ? `rgba(150,185,255,${alpha})` : hot > 0.7 ? `rgba(255,214,165,${alpha})` : `rgba(205,212,255,${alpha * 0.75})`;
      const s = rand() < 0.02 ? 2.4 : 1.2;
      ctx.fillRect(x, y, s, s);
    }
    // scattered disc stars between arms
    for (let i = 0; i < 20000; i++) {
      const r = Math.sqrt(rand()) * R;
      const a = rand() * Math.PI * 2;
      ctx.fillStyle = `rgba(200,210,255,${0.08 + rand() * 0.18})`;
      ctx.fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.96, 1, 1);
    }
    // nebula puffs
    for (let i = 0; i < 70; i++) {
      const t = 0.15 + rand() * 0.8;
      const a = rand() * Math.PI * 2;
      const x = cx + Math.cos(a) * t * R;
      const y = cy + Math.sin(a) * t * R;
      const rr = (0.3 + rand() * 0.9) * TEX_SCALE;
      const hue = rand() < 0.5 ? "120,80,200" : rand() < 0.5 ? "60,120,210" : "200,90,120";
      const ng = ctx.createRadialGradient(x, y, 0, x, y, rr);
      ng.addColorStop(0, `rgba(${hue},0.10)`);
      ng.addColorStop(1, `rgba(${hue},0)`);
      ctx.fillStyle = ng;
      ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
    ctx.globalCompositeOperation = "source-over";

    // Unknown Regions haze, plus fade outside the charted galaxy
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;
    for (let py = 0; py < H; py += 2) {
      const y = py / TEX_SCALE;
      for (let px = 0; px < W; px += 2) {
        const reg = this.store.regionAt(px / TEX_SCALE, y);
        const k = !reg ? 0.35 : reg === REGIONS[UNKNOWN_REGIONS] ? 0.55 : 0;
        if (!k) continue;
        for (let oy = 0; oy < 2; oy++) {
          for (let ox = 0; ox < 2; ox++) {
            const i = ((py + oy) * W + px + ox) * 4;
            d[i] *= 1 - k;
            d[i + 1] *= 1 - k * 0.9;
            d[i + 2] *= 1 - k * 0.6;
          }
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    this.background = c;
  }

  _buildDetailStars() {
    const rand = rng(4);
    const stars = [];
    const { center, radius } = GALAXY;
    for (let i = 0; i < 14000; i++) {
      const r = Math.sqrt(rand()) * radius;
      const a = rand() * Math.PI * 2;
      stars.push({
        x: center.x + Math.cos(a) * r,
        y: center.y + Math.sin(a) * r,
        b: 0.3 + rand() * 0.7,
        c: rand() < 0.2 ? "#a9c4ff" : rand() < 0.4 ? "#ffd9a8" : "#ffffff"
      });
    }
    this.detailStars = stars;
  }

  /* ---------------- drawing ---------------- */

  draw(ctx, w, h, time) {
    const { cam } = this;
    ctx.save();
    ctx.fillStyle = "#03040a";
    ctx.fillRect(0, 0, w, h);

    // galaxy texture
    const [ox, oy] = this.toScreen(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = cam.scale > 110 ? Math.max(0.25, 1 - (cam.scale - 110) / 260) : 1;
    ctx.drawImage(this.background, ox, oy, GALAXY.width * cam.scale, GALAXY.height * cam.scale);
    ctx.globalAlpha = 1;

    // individual stars once zoomed in
    if (cam.scale > 70) {
      const fade = Math.min(1, (cam.scale - 70) / 100);
      for (const s of this.detailStars) {
        const [sx, sy] = this.toScreen(s.x, s.y, w, h);
        if (sx < -2 || sy < -2 || sx > w + 2 || sy > h + 2) continue;
        ctx.globalAlpha = s.b * fade * 0.8;
        ctx.fillStyle = s.c;
        const sz = s.b > 0.9 ? 2 : 1.3;
        ctx.fillRect(sx, sy, sz, sz);
      }
      ctx.globalAlpha = 1;
    }

    if (this.layers.overlay === "regions") this._drawRegionOverlay(ctx, w, h, false);
    else if (this.layers.regionBorders) this._drawRegionOverlay(ctx, w, h, true);
    if (this.layers.overlay === "factions") this._drawTerritory(ctx, w, h);
    if (this.layers.grid) this._drawGrid(ctx, w, h);
    if (this.layers.hyperlanes || this.layers.minorLanes) this._drawHyperlanes(ctx, w, h);
    this._drawSystems(ctx, w, h, time);
    ctx.restore();
  }

  _drawRegionOverlay(ctx, w, h, borderOnly) {
    const key = borderOnly ? "border" : "fill";
    this._regionCache[key] ??= buildRegions(this.store, { borderOnly });
    const [ox, oy] = this.toScreen(0, 0, w, h);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._regionCache[key].canvas, ox, oy, GALAXY.width * this.cam.scale, GALAXY.height * this.cam.scale);
    // region names
    const size = Math.max(9, Math.min(14, this.cam.scale * 0.24));
    ctx.font = `700 ${size}px var(--swgm-font, sans-serif)`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const placed = [];
    for (const p of this.regionLabels) {
      if (borderOnly && p.idx !== UNKNOWN_REGIONS && p.idx !== 6 && p.idx !== 5) continue;
      const [sx, sy] = this.toScreen(p.x, p.y, w, h);
      if (sx < -100 || sy < -20 || sx > w + 100 || sy > h + 20) continue;
      const text = p.name.toUpperCase();
      const tw = ctx.measureText(text).width;
      const box = { x: sx - tw / 2, y: sy - size / 2, w: tw, h: size };
      if (placed.some((b) => b.x < box.x + box.w && box.x < b.x + b.w && b.y < box.y + box.h && box.y < b.y + b.h)) continue;
      placed.push(box);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,0.75)";
      ctx.fillStyle = borderOnly ? "rgba(185,210,255,0.55)" : REGIONS[p.idx].color;
      ctx.strokeText(text, sx, sy);
      ctx.fillText(text, sx, sy);
    }
    ctx.restore();
  }

  _drawTerritory(ctx, w, h) {
    if (this._territoryVersion !== this.store.version) {
      this.territory = buildTerritory(this.store);
      this._territoryVersion = this.store.version;
    }
    const { canvas } = this.territory;
    const [ox, oy] = this.toScreen(0, 0, w, h);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = this.cam.scale > 80 ? Math.max(0.45, 1 - (this.cam.scale - 80) / 300) : 1;
    ctx.drawImage(canvas, ox, oy, GALAXY.width * this.cam.scale, GALAXY.height * this.cam.scale);
    ctx.restore();
  }

  _drawGrid(ctx, w, h) {
    const s = this.cam.scale;
    ctx.save();
    ctx.strokeStyle = s > 60 ? "rgba(120,170,255,0.12)" : "rgba(120,170,255,0.07)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let gx = 0; gx <= GALAXY.width; gx++) {
      const [sx] = this.toScreen(gx, 0, w, h);
      ctx.moveTo(Math.round(sx) + 0.5, 0);
      ctx.lineTo(Math.round(sx) + 0.5, h);
    }
    for (let gy = 0; gy <= GALAXY.height; gy++) {
      const [, sy] = this.toScreen(0, gy, w, h);
      ctx.moveTo(0, Math.round(sy) + 0.5);
      ctx.lineTo(w, Math.round(sy) + 0.5);
    }
    ctx.stroke();
    // edge labels
    ctx.fillStyle = "rgba(160,200,255,0.55)";
    ctx.font = "600 10px var(--swgm-font, sans-serif)";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let gx = 0; gx < GALAXY.width; gx++) {
      const [sx] = this.toScreen(gx + 0.5, 0, w, h);
      if (sx > 10 && sx < w - 10) ctx.fillText(COLUMN_LETTERS[gx], sx, 4);
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (let gy = 0; gy < GALAXY.height; gy++) {
      const [, sy] = this.toScreen(0, gy + 0.5, w, h);
      if (sy > 18 && sy < h - 10) ctx.fillText(String(gy + 1), 5, sy);
    }
    ctx.restore();
  }

  _drawHyperlanes(ctx, w, h) {
    const store = this.store;
    const gm = store.isGM;
    const scale = this.cam.scale;
    ctx.save();
    // unnamed local routes fade in as you zoom towards individual systems
    if (this.layers.localLanes && scale >= 70) {
      ctx.globalAlpha = Math.min(1, (scale - 70) / 60);
      ctx.strokeStyle = "rgba(160,200,255,0.42)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      const pad = 20;
      for (const [a, b] of store.localRoutes) {
        if (!gm && (store.isHidden(a.id) || store.isHidden(b.id))) continue;
        const [ax, ay] = this.toScreen(a.x, a.y, w, h);
        const [bx, by] = this.toScreen(b.x, b.y, w, h);
        if ((ax < -pad && bx < -pad) || (ax > w + pad && bx > w + pad) || (ay < -pad && by < -pad) || (ay > h + pad && by > h + pad)) continue;
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    const tiers = [
      ["minor", this.layers.minorLanes, "rgba(120,200,255,0.32)", Math.max(0.8, Math.min(1.6, scale / 70)), 0],
      ["major", this.layers.hyperlanes, "rgba(120,210,255,0.55)", Math.max(1.2, Math.min(2.8, scale / 36)), 6]
    ];
    for (const [tier, on, color, width, blur] of tiers) {
      if (!on) continue;
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.shadowColor = "rgba(90,180,255,0.8)";
      ctx.shadowBlur = blur;
      for (const lane of store.hyperlanes) {
        if ((lane.tier ?? "major") !== tier) continue;
        const pts = (lane.route ?? [])
          .filter((p) => !p.id || store.canSee(p.id))
          .map((p) => this.toScreen(p.x, p.y, w, h));
        lane._screen = pts;
        if (pts.length < 2) continue;
        ctx.beginPath();
        traceSpline(ctx, pts);
        ctx.stroke();
      }
    }
    ctx.shadowBlur = 0;
    if (this.layers.labels) {
      ctx.textAlign = "center";
      for (const lane of store.hyperlanes) {
        const major = (lane.tier ?? "major") === "major";
        if (!(major ? this.layers.hyperlanes : this.layers.minorLanes)) continue;
        if (this.cam.scale < (major ? 60 : 110)) continue;
        const pts = lane._screen;
        if (!pts || pts.length < 2) continue;
        ctx.fillStyle = major ? "rgba(140,215,255,0.75)" : "rgba(140,200,240,0.55)";
        ctx.font = `italic ${major ? 11 : 10}px var(--swgm-font, sans-serif)`;
        // label the longest leg that is on screen, so it sits along the line
        let i = -1;
        let best = 0;
        for (let k = 0; k < pts.length - 1; k++) {
          const mx = (pts[k][0] + pts[k + 1][0]) / 2;
          const my = (pts[k][1] + pts[k + 1][1]) / 2;
          if (mx < 40 || my < 20 || mx > w - 40 || my > h - 20) continue;
          const len = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
          if (len > best) {
            best = len;
            i = k;
          }
        }
        if (i < 0) continue;
        ctx.font = `italic ${major ? 11 : 10}px var(--swgm-font, sans-serif)`;
        if (best < ctx.measureText(lane.name).width + 16) continue;
        const [x1, y1] = pts[i];
        const [x2, y2] = pts[i + 1];
        ctx.save();
        ctx.translate((x1 + x2) / 2, (y1 + y2) / 2);
        let ang = Math.atan2(y2 - y1, x2 - x1);
        if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI;
        ctx.rotate(ang);
        ctx.fillText(lane.name, 0, -5);
        ctx.restore();
      }
    }
    ctx.restore();
  }

  _drawSystems(ctx, w, h, time) {
    const s = this.cam.scale;
    const store = this.store;
    const gm = store.isGM;
    const showFactions = this.layers.overlay === "factions";
    // minor systems shrink and fade as you zoom out, by importance tier:
    // 0 off the lanes, 1 on a minor hyperlane, 2 on a major hyperlane
    const k = Math.max(0, Math.min(1, (s - 18) / 150));
    const tierDot = [0.45, 0.85, 1.4].map((r0) => r0 + (2.6 - r0) * k);
    const tierAlpha = [0.14, 0.4, 0.8].map((a0) => a0 + (1 - a0) * k);
    const tierLabelAt = [150, 105, 65];
    const majorLabels = this.layers.labels && s > 26;
    const labels = [];
    ctx.save();

    // catalogue systems: small dots, more visible as you zoom in
    const dot = tierDot[0];
    for (const sys of store.systems) {
      if (!sys.minor) continue;
      const tier = Math.min(2, sys.tier ?? 0);
      const [sx, sy] = this.toScreen(sys.x, sys.y, w, h);
      if (sx < -10 || sy < -10 || sx > w + 10 || sy > h + 10) continue;
      const hidden = store.isHidden(sys.id);
      if (hidden && !gm) continue;
      const isHover = this.hover === sys.id;
      const isSel = this.selected === sys.id;
      const r = tierDot[tier];
      ctx.globalAlpha = hidden ? Math.min(0.45, tierAlpha[tier]) : tierAlpha[tier];
      ctx.fillStyle = isHover ? "#ffe9a8" : hidden ? "#8a93b0" : tier === 2 ? "#eef3ff" : "#d8e2ff";
      ctx.beginPath();
      ctx.arc(sx, sy, isHover ? Math.max(r, 1.5) + 1.5 : r, 0, Math.PI * 2);
      ctx.fill();
      if (hidden && s > 60) {
        ctx.globalAlpha = 0.7;
        ctx.setLineDash([2, 2]);
        ctx.strokeStyle = "#ff9d7a";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (isSel) this._selectionRing(ctx, sx, sy, r + 4, time);
      const labelled = this.layers.labels && s > tierLabelAt[tier];
      if (labelled || isHover || isSel) labels.push({ sys, sx, sy, r, priority: isHover || isSel ? 2 : tier > 0 ? 0.5 : 0, hidden });
    }
    ctx.globalAlpha = 1;

    // detailed systems: glowing stars with a faction ring
    for (const sys of store.detailedSystems) {
      const [sx, sy] = this.toScreen(sys.x, sys.y, w, h);
      if (sx < -40 || sy < -40 || sx > w + 40 || sy > h + 40) continue;
      const hidden = store.isHidden(sys.id);
      if (hidden && !gm) continue;
      const isHover = this.hover === sys.id;
      const isSel = this.selected === sys.id;
      const r = Math.max(2.5, Math.min(6, s / 22)) * (isHover ? 1.35 : 1);
      const faction = showFactions ? store.faction(store.controlOf(sys.id)) : null;
      ctx.globalAlpha = hidden ? 0.5 : 1;
      if (faction) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + 3, 0, Math.PI * 2);
        ctx.strokeStyle = faction.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 3);
      glow.addColorStop(0, "#ffffff");
      glow.addColorStop(0.3, sys.stars[0]?.color ?? "#ffffff");
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (isSel) this._selectionRing(ctx, sx, sy, r + 7, time);
      if (majorLabels || isHover || isSel) labels.push({ sys, sx, sy, r, priority: isHover || isSel ? 2 : 1, hidden });
    }

    // worlds whose condition the GM has set: a small coloured diamond beside the system
    const COND_COLORS = { occupied: "#c58cff", blockaded: "#ff9f43", siege: "#ff4d4d", quarantined: "#e8d84a", abandoned: "#8a8a8a", destroyed: "#d0d0d0" };
    if (s > 14) {
      for (const [sid, cond] of Object.entries(store.systemConditions())) {
        const sys = store.system(sid);
        if (!sys) continue;
        const [qx, qy] = this.toScreen(sys.x, sys.y, w, h);
        if (qx < -20 || qy < -20 || qx > w + 20 || qy > h + 20) continue;
        const off = sys.minor ? 7 : 11;
        const size = cond === "siege" ? 5.5 + ((Math.sin(time / 220) + 1) / 2) * 2 : 5.5;
        ctx.save();
        ctx.translate(qx + off, qy - off);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = COND_COLORS[cond] ?? "#fff";
        ctx.strokeStyle = "rgba(0,0,0,0.8)";
        ctx.lineWidth = 1;
        ctx.fillRect(-size / 2, -size / 2, size, size);
        ctx.strokeRect(-size / 2, -size / 2, size, size);
        ctx.restore();
      }
    }

    // where the party is
    const party = store.party;
    const psys = party && store.system(party.systemId);
    if (psys) {
      const [px, py] = this.toScreen(psys.x, psys.y, w, h);
      if (px > -30 && py > -30 && px < w + 30 && py < h + 30) drawPartyMarker(ctx, px, py, psys.minor ? dot + 1 : 5, time);
    }

    // flashes after painting
    for (const [id, t0] of this.flash) {
      const sys = store.system(id);
      const k = (time - t0) / 900;
      if (!sys || k >= 1) {
        this.flash.delete(id);
        continue;
      }
      const [sx, sy] = this.toScreen(sys.x, sys.y, w, h);
      ctx.beginPath();
      ctx.arc(sx, sy, 6 + k * 26, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,255,255,${1 - k})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // labels last, highest priority first, skipping any that would collide
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    labels.sort((a, b) => b.priority - a.priority);
    const placed = [];
    for (const { sys, sx, sy, r, priority, hidden } of labels) {
      const isHover = this.hover === sys.id;
      const size = sys.minor ? Math.max(9, Math.min(12, s / 22)) : Math.max(10, Math.min(14, s / 9));
      ctx.font = `${isHover || !sys.minor ? 700 : 500} ${size}px var(--swgm-font, sans-serif)`;
      const text = hidden ? `${sys.name} (hidden)` : sys.name;
      const tw = ctx.measureText(text).width;
      const box = { x: sx - tw / 2 - 2, y: sy + r + 4, w: tw + 4, h: size + 2 };
      if (priority < 2 && placed.some((b) => b.x < box.x + box.w && box.x < b.x + b.w && b.y < box.y + box.h && box.y < b.y + b.h)) continue;
      placed.push(box);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.strokeText(text, sx, sy + r + 5);
      ctx.fillStyle = isHover ? "#ffe9a8" : hidden ? "#ffb39a" : sys.minor ? "#b9c6e6" : "#eef2ff";
      ctx.fillText(text, sx, sy + r + 5);
    }
    ctx.restore();
  }

  _selectionRing(ctx, sx, sy, r, time) {
    const pulse = (Math.sin(time / 300) + 1) / 2;
    ctx.beginPath();
    ctx.arc(sx, sy, r + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,230,140,0.9)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  /** Detailed systems win within 14px; catalogue systems need a closer hit and some zoom. */
  hitTest(sx, sy, w, h, radius = 14) {
    const store = this.store;
    let best = null;
    let bestD = radius;
    for (const sys of store.detailedSystems) {
      if (!store.canSee(sys.id)) continue;
      const [x, y] = this.toScreen(sys.x, sys.y, w, h);
      const d = Math.hypot(x - sx, y - sy);
      if (d < bestD) {
        bestD = d;
        best = sys;
      }
    }
    if (best || this.cam.scale < 45) return best;
    bestD = Math.min(radius, 9);
    for (const sys of store.systems) {
      if (!sys.minor) continue;
      const [x, y] = this.toScreen(sys.x, sys.y, w, h);
      const d = Math.hypot(x - sx, y - sy);
      if (d < bestD && store.canSee(sys.id)) {
        bestD = d;
        best = sys;
      }
    }
    return best;
  }
}
