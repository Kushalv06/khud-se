const PROD_URL = "https://khud-se.vercel.app";
const SNOOZE_DURATION_MS = 60 * 60 * 1000;

const DEFAULT_SETTINGS = {
  enabled: true,
  whitelist: [],
  minPrice: 0,
  snoozeUntil: 0,
};

const globalToggle = document.getElementById("global-toggle");
const statusText = document.getElementById("status-text");
const voiceDot = document.getElementById("voice-dot");
const voiceLabel = document.getElementById("voice-label");
const cloneLink = document.getElementById("clone-link");
const impactText = document.getElementById("impact-text");
const refreshStatusBtn = document.getElementById("refresh-status");
const thresholdLabel = document.getElementById("threshold-label");
const thresholdButtons = Array.from(
  document.querySelectorAll("#threshold-group button")
);
const customMinInput = document.getElementById("custom-min-input");
const customMinApply = document.getElementById("custom-min-apply");
const PRESET_MIN_VALUES = new Set([0, 500, 1000, 2500]);
const siteHostEl = document.getElementById("site-host");
const siteNoteEl = document.getElementById("site-note");
const ignoreToggle = document.getElementById("ignore-toggle");
const snoozeBtn = document.getElementById("snooze-btn");

let currentHost = null;
let state = { ...DEFAULT_SETTINGS };
let statusReqSeq = 0;

function getSnoozeMinutesLeft() {
  const remaining = Number(state.snoozeUntil) - Date.now();
  if (!Number.isFinite(remaining) || remaining <= 0) return 0;
  return Math.max(1, Math.ceil(remaining / 60000));
}

function render() {
  const snoozeMins = getSnoozeMinutesLeft();
  globalToggle.checked = Boolean(state.enabled);

  if (!state.enabled) {
    statusText.textContent = "Paused globally";
  } else if (snoozeMins > 0) {
    statusText.textContent = `Snoozed · ${snoozeMins}m left`;
  } else {
    statusText.textContent = "Active on checkouts";
  }

  if (thresholdLabel) {
    thresholdLabel.textContent =
      state.minPrice > 0
        ? `Only pause above ₹${state.minPrice.toLocaleString("en-IN")}`
        : "Only pause above";
  }

  const isPreset = PRESET_MIN_VALUES.has(state.minPrice);
  for (const btn of thresholdButtons) {
    const val = Number(btn.getAttribute("data-min") || 0);
    btn.classList.toggle("active", isPreset && val === state.minPrice);
  }
  if (customMinInput && document.activeElement !== customMinInput) {
    customMinInput.value = isPreset ? "" : String(state.minPrice);
  }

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

  if (snoozeMins > 0) {
    snoozeBtn.textContent = `Resume now (${snoozeMins}m left)`;
    snoozeBtn.classList.add("active");
  } else {
    snoozeBtn.textContent = "Snooze for 1 hour";
    snoozeBtn.classList.remove("active");
  }
}

function renderStatus(status) {
  const hasClonedVoice = Boolean(status?.hasClonedVoice);
  const signedIn = Boolean(status?.signedIn);
  const rawName = typeof status?.userName === "string" ? status.userName.trim() : "";
  const firstName =
    rawName && rawName.toLowerCase() !== "guest explorer"
      ? rawName.split(/\s+/)[0]
      : "";
  const savedTotal = Math.max(0, Math.round(Number(status?.savedTotal) || 0));
  const pauseCount = Math.max(0, Math.round(Number(status?.pauseCount) || 0));
  const stale = Boolean(status?.stale);

  voiceDot.classList.toggle("active", hasClonedVoice || signedIn);
  if (signedIn) {
    const voiceKind = hasClonedVoice ? "Cloned Voice" : "Default Voice";
    voiceLabel.textContent = firstName ? `${firstName} · ${voiceKind}` : `Your ${voiceKind}`;
    cloneLink.style.display = hasClonedVoice ? "none" : "inline";
  } else if (hasClonedVoice) {
    voiceLabel.textContent = "Your Cloned Voice";
    cloneLink.style.display = "none";
  } else {
    voiceLabel.textContent = "Default Voice (Guest)";
    cloneLink.style.display = "inline";
  }

  if (savedTotal > 0 || pauseCount > 0) {
    const pauseLabel = pauseCount === 1 ? "pause" : "pauses";
    impactText.textContent = "";
    const strong = document.createElement("strong");
    strong.textContent = `₹${savedTotal.toLocaleString("en-IN")}`;
    impactText.appendChild(strong);
    impactText.appendChild(
      document.createTextNode(
        ` saved · ${pauseCount} ${pauseLabel}${stale ? " (offline)" : ""}`
      )
    );
  } else if (stale) {
    impactText.textContent = "Could not sync. Tap refresh.";
  } else {
    impactText.textContent = "Ready for your first pause";
  }
}

function setRefreshing(active) {
  if (!refreshStatusBtn) return;
  refreshStatusBtn.classList.toggle("spinning", active);
  refreshStatusBtn.disabled = active;
}

function fetchAndRenderStatus(forceRefresh = false) {
  const reqId = ++statusReqSeq;
  setRefreshing(true);
  try {
    chrome.runtime.sendMessage(
      { type: "GET_POPUP_STATUS", forceRefresh: Boolean(forceRefresh) },
      (status) => {
        if (reqId !== statusReqSeq) return;
        setRefreshing(false);
        if (chrome.runtime.lastError || !status) {
          impactText.textContent = "Could not sync. Tap refresh.";
          return;
        }
        renderStatus(status);
      }
    );
  } catch {
    if (reqId === statusReqSeq) {
      setRefreshing(false);
      impactText.textContent = "Could not sync. Tap refresh.";
    }
  }
}

function save(patch) {
  state = { ...state, ...patch };
  chrome.storage.sync.set(patch, render);
}

chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
  state = {
    enabled: typeof items.enabled === "boolean" ? items.enabled : true,
    whitelist: Array.isArray(items.whitelist) ? items.whitelist : [],
    minPrice:
      Number.isFinite(Number(items.minPrice)) && Number(items.minPrice) >= 0
        ? Math.round(Number(items.minPrice))
        : 0,
    snoozeUntil: Number.isFinite(Number(items.snoozeUntil))
      ? Number(items.snoozeUntil)
      : 0,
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

chrome.storage.local.get(
  { authToken_prod: null, popupCache: null },
  (local) => {
    const token =
      typeof local?.authToken_prod === "string"
        ? local.authToken_prod.trim()
        : "";
    const cache = local?.popupCache;
    if (
      token &&
      cache &&
      typeof cache === "object" &&
      typeof cache.tokenPrefix === "string" &&
      cache.tokenPrefix === token.slice(-12)
    ) {
      renderStatus(cache);
    }
  }
);

fetchAndRenderStatus(true);
refreshStatusBtn?.addEventListener("click", () => fetchAndRenderStatus(true));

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

for (const btn of thresholdButtons) {
  btn.addEventListener("click", () => {
    const val = Number(btn.getAttribute("data-min") || 0);
    if (customMinInput) customMinInput.value = "";
    save({ minPrice: Number.isFinite(val) && val >= 0 ? val : 0 });
  });
}

function applyCustomMinPrice() {
  if (!customMinInput) return;
  const raw = customMinInput.value.trim();
  if (raw === "") {
    save({ minPrice: 0 });
    return;
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) return;
  const clamped = Math.max(0, Math.min(500000, Math.round(num)));
  customMinInput.value = PRESET_MIN_VALUES.has(clamped) ? "" : String(clamped);
  save({ minPrice: clamped });
}

customMinApply?.addEventListener("click", applyCustomMinPrice);
customMinInput?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    applyCustomMinPrice();
  }
});

snoozeBtn.addEventListener("click", () => {
  if (getSnoozeMinutesLeft() > 0) {
    save({ snoozeUntil: 0 });
  } else {
    save({ snoozeUntil: Date.now() + SNOOZE_DURATION_MS });
  }
});

cloneLink.href = PROD_URL;
