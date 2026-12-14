// Bundles the module's own code, styles and data into one self-contained HTML
// page, so the map can be previewed in any browser without Foundry.
// Usage: node tools/build-preview.mjs [out.html]
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] ?? join(root, "dist", "preview.html"));
const read = (p) => readFileSync(join(root, p), "utf8");

// Order matters: dependencies first. Imports/exports are stripped; names are unique.
const modules = [
  "scripts/core/galaxy-model.js",
  "scripts/core/calendar.js",
  "scripts/core/hook-generator.js",
  "scripts/core/lore-generator.js",
  "scripts/core/data-store.js",
  "scripts/core/overlays.js",
  "scripts/core/galaxy-renderer.js",
  "scripts/core/planet-art.js",
  "scripts/core/system-renderer.js",
  "scripts/ui/map-window.js",
  "dev/preview.js"
];
const strip = (src) =>
  src
    .replace(/^import[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "")
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, "")
    .replace(/^export\s+(?=(async\s+)?(function|class|const|let))/gm, "");
const code = modules.map((m) => `// ---- ${m}\n${strip(read(m))}`).join("\n");

const data = {
  "data/factions.json": JSON.parse(read("data/factions.json")),
  "data/systems.json": JSON.parse(read("data/systems.json")),
  "data/catalog.json": JSON.parse(read("data/catalog.json")),
  "data/lore.json": JSON.parse(read("data/lore.json")),
  "data/presets.json": JSON.parse(read("data/presets.json"))
};
for (const f of readdirSync(join(root, "data/presets"))) data[`data/presets/${f}`] = JSON.parse(read(`data/presets/${f}`));

const version = JSON.parse(read("module.json")).version;
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Galaxy Map preview</title>
<meta name="claude:search" content="A browser preview of a fan-made galaxy map module for Foundry VTT. Pan and zoom a spiral galaxy with faction territory, era presets and hyperlanes, then click a system to open an animated orbital view and read planet status and plot hooks. Works like a sci-fi holotable or star map.">
<style>
${read("styles/galaxy-map.css")}
${read("dev/preview.css")}
</style>
</head>
<body>
<div class="preview-bar">
  <strong>Galaxy Map preview</strong>
  <span class="preview-muted">v${version} · the module's own code running outside Foundry. Changes stay in this browser.</span>
  <span class="preview-spacer"></span>
  <span class="preview-muted">View as</span>
  <button type="button" data-role="gm">GM</button>
  <button type="button" data-role="player">Player</button>
  <button type="button" id="swgm-reset" title="Clear saved GM changes">Reset</button>
</div>
<div id="swgm-host"></div>
<script type="module">
{
const PREVIEW_DATA = ${JSON.stringify(data).replace(/</g, "\\u003c")};
${code}
startPreview({ loader: async (p) => structuredClone(PREVIEW_DATA[p]) });
}
</script>
</body>
</html>
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(`Wrote ${out} (${(html.length / 1024).toFixed(0)} KB)`);
