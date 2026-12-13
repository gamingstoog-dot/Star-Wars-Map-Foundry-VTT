/**
 * Browser preview harness: runs the real map code outside Foundry with a
 * localStorage-backed adapter so you can try the GM and player views.
 */
import { DataStore } from "../scripts/core/data-store.js";
import { GalaxyMapWindow } from "../scripts/ui/map-window.js";

const KEY = "swgm-preview-state";
const ROLE_KEY = "swgm-preview-role";

export async function startPreview({ basePath = "../", loader = null } = {}) {
  let memory = {};
  const adapter = {
    isGM: safeGet(ROLE_KEY) !== "player",
    showHooksToPlayers: false,
    loadState() {
      try {
        return JSON.parse(localStorage.getItem(KEY) ?? "{}");
      } catch {
        return memory;
      }
    },
    async saveState(state) {
      memory = state;
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
      } catch {
        /* storage unavailable: keep changes for this visit only */
      }
    }
  };
  const store = await new DataStore({ basePath, adapter, loader }).init();
  const host = document.getElementById("swgm-host");
  let win = null;
  const mount = () => {
    win?.close();
    win = new GalaxyMapWindow(store, {
      embedded: true,
      title: "Galaxy Map · Browser preview",
      onShare: () => alertish("In Foundry this opens the current view on every player's screen."),
      notify: (m) => alertish(m),
      confirm: () => true,
      exportText: async (name, text) => {
        try {
          await navigator.clipboard.writeText(text);
          alertish("Map state copied to the clipboard (in Foundry this downloads a .json file).");
        } catch {
          alertish("Export downloads a .json file in Foundry; the preview frame blocks downloads.");
        }
      }
    });
    win.open(host);
    window.galaxyMap = win;
  };
  mount();

  const roleButtons = document.querySelectorAll("[data-role]");
  const syncRole = () => roleButtons.forEach((b) => b.classList.toggle("active", (b.dataset.role === "gm") === adapter.isGM));
  syncRole();
  roleButtons.forEach((b) =>
    b.addEventListener("click", () => {
      adapter.isGM = b.dataset.role === "gm";
      try {
        localStorage.setItem(ROLE_KEY, b.dataset.role);
      } catch {}
      syncRole();
      mount();
    })
  );
  document.getElementById("swgm-reset")?.addEventListener("click", () => {
    memory = {};
    try {
      localStorage.removeItem(KEY);
    } catch {}
    store.reloadState();
    mount();
  });
}

function safeGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function alertish(msg) {
  const el = document.createElement("div");
  el.className = "preview-toast";
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}
