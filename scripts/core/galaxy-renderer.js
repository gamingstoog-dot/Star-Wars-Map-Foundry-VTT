import { GALAXY, COLUMN_LETTERS, inUnknownRegions } from "./data-store.js";
import { buildTerritory } from "./territory.js";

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

const TEX_SCALE = 64; // texture pixels per world unit

export class GalaxyRenderer {
  constructor(store) {
    this.store = store;
    this.cam = { x: GALAXY.center.x, y: GALAXY.center.y, scale: 30 };
    this.minScale = 20;
    this.maxScale = 520;
    this.layers = { territory: true, hyperlanes: true, grid: true, regions: true, labels: true };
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

    // Unknown Regions haze
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;
    for (let py = 0; py < H; py += 1) {
      const y = py / TEX_SCALE;
      const edge = 4.6 + 0.9 * Math.sin(y * 0.45 + 0.6);
      for (let px = 0; px < Math.min(W, (edge + 1.2) * TEX_SCALE); px++) {
        const x = px / TEX_SCALE;
        const k = Math.min(1, Math.max(0, (edge + 1.2 - x) / 1.6));
        const i = (py * W + px) * 4;
        d[i] *= 1 - 0.55 * k;
        d[i + 1] *= 1 - 0.5 * k;
        d[i + 2] *= 1 - 0.3 * k;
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

    if (this.layers.regions) this._drawRegions(ctx, w, h);
    if (this.layers.territory) this._drawTerritory(ctx, w, h);
    if (this.layers.grid) this._drawGrid(ctx, w, h);
    if (this.layers.hyperlanes) this._drawHyperlanes(ctx, w, h);
    this._drawSystems(ctx, w, h, time);
    ctx.restore();
  }

  _drawRegions(ctx, w, h) {
    const { center } = GALAXY;
    const [cx, cy] = this.toScreen(center.x, center.y, w, h);
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(150,190,255,0.18)";
    ctx.font = `600 ${Math.max(9, Math.min(13, this.cam.scale * 0.22))}px var(--swgm-font, sans-serif)`;
    ctx.fillStyle = "rgba(170,200,255,0.42)";
    ctx.textAlign = "center";
    let prev = 0;
    for (const reg of GALAXY.regions) {
      const r = reg.r * this.cam.scale;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r, r / 1.04, 0, 0, Math.PI * 2);
      ctx.stroke();
      const mid = ((reg.r + prev) / 2) * this.cam.scale;
      if (this.cam.scale * (reg.r - prev) > 26 && reg.r > 1) {
        ctx.fillText(reg.name.toUpperCase(), cx, cy - mid / 1.04 + 4);
      }
      prev = reg.r;
    }
    ctx.setLineDash([]);
    const [ux, uy] = this.toScreen(2.6, 10.5, w, h);
    ctx.fillStyle = "rgba(170,200,255,0.35)";
    ctx.save();
    ctx.translate(ux, uy);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText("UNKNOWN REGIONS", 0, 0);
    ctx.restore();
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
    ctx.save();
    ctx.lineWidth = Math.max(1, Math.min(2.5, this.cam.scale / 40));
    ctx.strokeStyle = "rgba(120,210,255,0.45)";
    ctx.shadowColor = "rgba(90,180,255,0.8)";
    ctx.shadowBlur = 6;
    for (const lane of this.store.hyperlanes) {
      const pts = lane.points
        .map((p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : this.store.system(p)))
        .filter(Boolean)
        .map((p) => this.toScreen(p.x, p.y, w, h));
      if (pts.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) / 2;
        const my = (pts[i][1] + pts[i + 1][1]) / 2;
        ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
      ctx.stroke();
      lane._screen = pts;
    }
    ctx.shadowBlur = 0;
    if (this.cam.scale > 70 && this.layers.labels) {
      ctx.fillStyle = "rgba(140,215,255,0.6)";
      ctx.font = "italic 10px var(--swgm-font, sans-serif)";
      ctx.textAlign = "center";
      for (const lane of this.store.hyperlanes) {
        const pts = lane._screen;
        if (!pts) continue;
        const i = Math.floor((pts.length - 1) / 2);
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
    const showAllLabels = this.layers.labels && s > 26;
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const placed = [];
    const labels = [];
    for (const sys of this.store.systems) {
      const [sx, sy] = this.toScreen(sys.x, sys.y, w, h);
      if (sx < -40 || sy < -40 || sx > w + 40 || sy > h + 40) continue;
      const faction = this.store.faction(this.store.controlOf(sys.id));
      const isHover = this.hover === sys.id;
      const isSel = this.selected === sys.id;
      const r = Math.max(2.5, Math.min(6, s / 22)) * (isHover ? 1.35 : 1);

      // faction ring
      if (faction && this.layers.territory) {
        ctx.beginPath();
        ctx.arc(sx, sy, r + 3, 0, Math.PI * 2);
        ctx.strokeStyle = faction.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      // star
      const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 3);
      const col = sys.stars[0]?.color ?? "#ffffff";
      glow.addColorStop(0, "#ffffff");
      glow.addColorStop(0.3, col);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 3, 0, Math.PI * 2);
      ctx.fill();

      const flashT = this.flash.get(sys.id);
      if (flashT !== undefined) {
        const k = (time - flashT) / 900;
        if (k >= 1) this.flash.delete(sys.id);
        else {
          ctx.beginPath();
          ctx.arc(sx, sy, r + 4 + k * 26, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255,255,255,${1 - k})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
      if (isSel) {
        const pulse = (Math.sin(time / 300) + 1) / 2;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 7 + pulse * 3, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255,230,140,0.9)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      if (showAllLabels || isHover || isSel) labels.push({ sys, sx, sy, r, priority: isHover || isSel });
    }
    // labels last, skipping any that would collide with one already drawn
    labels.sort((a, b) => b.priority - a.priority);
    for (const { sys, sx, sy, r, priority } of labels) {
      const isHover = this.hover === sys.id;
      const size = Math.max(10, Math.min(14, s / 9));
      ctx.font = `${isHover ? 700 : 600} ${size}px var(--swgm-font, sans-serif)`;
      const tw = ctx.measureText(sys.name).width;
      const box = { x: sx - tw / 2 - 2, y: sy + r + 4, w: tw + 4, h: size + 2 };
      if (!priority && placed.some((b) => b.x < box.x + box.w && box.x < b.x + b.w && b.y < box.y + box.h && box.y < b.y + b.h)) continue;
      placed.push(box);
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.strokeText(sys.name, sx, sy + r + 5);
      ctx.fillStyle = isHover ? "#ffe9a8" : "#e6ecff";
      ctx.fillText(sys.name, sx, sy + r + 5);
    }
    ctx.restore();
  }

  hitTest(sx, sy, w, h, radius = 14) {
    let best = null;
    let bestD = radius;
    for (const sys of this.store.systems) {
      const [x, y] = this.toScreen(sys.x, sys.y, w, h);
      const d = Math.hypot(x - sx, y - sy);
      if (d < bestD) {
        bestD = d;
        best = sys;
      }
    }
    return best;
  }
}
