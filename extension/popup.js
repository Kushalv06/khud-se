const PROD_URL = "https://khud-se.vercel.app";
const LOCAL_URL = "http://localhost:5173";

const DEFAULT_SETTINGS = {
  enabled: true,
  whitelist: [],
  appUrl: PROD_URL,
};

const globalToggle = document.getElementById("global-toggle");
const statusText = document.getElementById("status-text");
const siteHostEl = document.getElementById("site-host");
const siteNoteEl = document.getElementById("site-note");
const ignoreToggle = document.getElementById("ignore-toggle");
const prodBtn = document.getElementById("url-prod");
const localBtn = document.getElementById("url-local");
const openDashboard = document.getElementById("open-dashboard");

let currentHost = null;
let state = { ...DEFAULT_SETTINGS };

function render() {
  globalToggle.checked = Boolean(state.enabled);
  statusText.textContent = state.enabled
    ? "Active on checkouts"
    : "Paused globally";

  if (!currentHost) {
    siteHostEl.textContent = "Not available here";
    siteNoteEl.textContent = "Open any shopping page";
    ignoreToggle.checked = false;
    ignoreToggle.disabled = true;
  } else {
    siteHostEl.textContent = currentHost;
    const ignored = state.whitelist.includes(currentHost);
    ignoreToggle.checked = ignored;
    ignoreToggle.disabled = false;
    siteNoteEl.textContent = ignored
      ? "Ignored on this site"
      : "Ignore this site";
  }

  const isLocal = state.appUrl.startsWith(LOCAL_URL);
  localBtn.classList.toggle("active", isLocal);
  prodBtn.classList.toggle("active", !isLocal);
  openDashboard.href = isLocal ? LOCAL_URL : PROD_URL;
}

function save(patch) {
  state = { ...state, ...patch };
  chrome.storage.sync.set(patch, render);
}

chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
  state = {
    enabled: typeof items.enabled === "boolean" ? items.enabled : true,
    whitelist: Array.isArray(items.whitelist) ? items.whitelist : [],
    appUrl:
      typeof items.appUrl === "string" && items.appUrl.trim()
        ? items.appUrl.trim()
        : PROD_URL,
  };
  render();
});

chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const urlStr = tabs?.[0]?.url;
  if (urlStr) {
    try {
      const parsed = new URL(urlStr);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        currentHost = parsed.hostname.replace(/^www\./, "");
      }
    } catch {
      currentHost = null;
    }
  }
  render();
});

globalToggle.addEventListener("change", () => {
  save({ enabled: globalToggle.checked });
});

ignoreToggle.addEventListener("change", () => {
  if (!currentHost) return;
  const set = new Set(state.whitelist);
  if (ignoreToggle.checked) {
    set.add(currentHost);
  } else {
    set.delete(currentHost);
  }
  save({ whitelist: Array.from(set) });
});

prodBtn.addEventListener("click", () => save({ appUrl: PROD_URL }));
localBtn.addEventListener("click", () => save({ appUrl: LOCAL_URL }));

