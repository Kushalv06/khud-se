const PROD_APP_URL = "https://khud-se.vercel.app";
const PROD_API_BASE = "https://khud-se.onrender.com";
const PROD_TOKEN_KEY = "authToken_prod";
const LEGACY_TOKEN_KEY = "authToken";
const POPUP_CACHE_KEY = "popupCache";
const LEGACY_STATS_KEYS = [
  POPUP_CACHE_KEY,
  "localSavedTotal",
  "localPauseCount",
];
const SWITCH_CLEAR_KEYS = [
  LEGACY_TOKEN_KEY,
  ...LEGACY_STATS_KEYS,
  "vaultedProducts",
  "unlockedProducts",
];
const POPUP_TIMEOUT_MS = 10000;
const CALL_AUTH_TIMEOUT_MS = 15000;

function isKhudSeProdUrl(urlStr) {
  try {
    const parsed = new URL(urlStr);
    return (
      parsed.protocol === "https:" && parsed.hostname === "khud-se.vercel.app"
    );
  } catch {
    return false;
  }
}

async function syncTokenFromOpenKhudSeTabs() {
  if (!chrome?.tabs?.query || !chrome?.scripting?.executeScript) {
    return null;
  }
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: ["https://khud-se.vercel.app/*"] });
  } catch {
    return null;
  }
  if (!Array.isArray(tabs) || tabs.length === 0) {
    return null;
  }

  const ordered = [...tabs]
    .filter(
      (tab) =>
        tab &&
        typeof tab.id === "number" &&
        !tab.discarded &&
        typeof tab.url === "string" &&
        isKhudSeProdUrl(tab.url)
    )
    .sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)));

  for (const tab of ordered) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          try {
            const val = window.localStorage.getItem("khudse_token");
            return typeof val === "string" && val.trim() ? val.trim() : null;
          } catch {
            return null;
          }
        },
      });
      const tabToken = results?.[0]?.result;
      if (typeof tabToken === "string" && tabToken.trim()) {
        const cleaned = tabToken.trim();
        const current = await getStoredProdToken();
        if (current !== cleaned) {
          await storageRemove("local", SWITCH_CLEAR_KEYS);
          await storageSet("local", { [PROD_TOKEN_KEY]: cleaned });
        }
        return cleaned;
      }
    } catch {
      // Ignore tabs where script injection is unavailable.
    }
  }
  return null;
}

function storageGet(area, defaults) {
  return new Promise((resolve) => {
    chrome.storage[area].get(defaults, (res) => {
      resolve(res || defaults);
    });
  });
}

function isKhudSeAppUrl(urlStr) {
  try {
    const parsed = new URL(urlStr);
    if (parsed.hostname === "khud-se.vercel.app") return true;
    if (
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") &&
      parsed.port === "5173"
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

async function injectIntoOpenTabs() {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  } catch {
    return;
  }

  for (const tab of tabs) {
    if (!tab || typeof tab.id !== "number" || tab.discarded || !tab.url) {
      continue;
    }
    if (!/^https?:\/\//i.test(tab.url)) {
      continue;
    }
    const files = isKhudSeAppUrl(tab.url)
      ? ["sync-token.js"]
      : ["extractor.js", "content.js"];
    chrome.scripting
      .executeScript({
        target: { tabId: tab.id },
        files,
      })
      .catch(() => {});
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void injectIntoOpenTabs();
});

async function getStoredProdToken() {
  const local = await storageGet("local", {
    [PROD_TOKEN_KEY]: null,
    [LEGACY_TOKEN_KEY]: null,
  });
  const primary =
    typeof local[PROD_TOKEN_KEY] === "string"
      ? local[PROD_TOKEN_KEY].trim()
      : "";
  if (primary) return primary;
  const legacy =
    typeof local[LEGACY_TOKEN_KEY] === "string"
      ? local[LEGACY_TOKEN_KEY].trim()
      : "";
  return legacy;
}

async function resolveScreenBounds(rawScreen) {
  if (
    rawScreen &&
    typeof rawScreen === "object" &&
    Number(rawScreen.availWidth) > 0 &&
    Number(rawScreen.availHeight) > 0
  ) {
    return {
      availWidth: Number(rawScreen.availWidth),
      availHeight: Number(rawScreen.availHeight),
      availLeft: Number(rawScreen.availLeft) || 0,
      availTop: Number(rawScreen.availTop) || 0,
    };
  }

  try {
    const win = await chrome.windows.getLastFocused();
    if (win && Number(win.width) > 0 && Number(win.height) > 0) {
      return {
        availWidth: Number(win.width),
        availHeight: Number(win.height),
        availLeft: Number(win.left) || 0,
        availTop: Number(win.top) || 0,
      };
    }
  } catch {
    // Fall back to default dimensions below.
  }

  return {
    availWidth: 1280,
    availHeight: 800,
    availLeft: 0,
    availTop: 0,
  };
}

function computeCenteredPopupBounds(screen) {
  const availW = Math.max(640, Number(screen.availWidth) || 1280);
  const availH = Math.max(540, Number(screen.availHeight) || 800);
  const availL = Number(screen.availLeft) || 0;
  const availT = Number(screen.availTop) || 0;

  const width = Math.min(availW - 48, Math.max(680, Math.round(availW * 0.76)));
  const height = Math.min(availH - 48, Math.max(560, Math.round(availH * 0.78)));
  const left = Math.round(availL + (availW - width) / 2);
  const top = Math.round(availT + (availH - height) / 2);

  return { width, height, left, top };
}

async function resolveAuthAndPrefs() {
  await syncTokenFromOpenKhudSeTabs();
  const existing = await getStoredProdToken();

  if (existing) {
    let meRes;
    try {
      meRes = await fetch(`${PROD_API_BASE}/api/auth/me`, {
        headers: { Authorization: `Bearer ${existing}` },
        cache: "no-store",
        signal: AbortSignal.timeout(CALL_AUTH_TIMEOUT_MS),
      });
    } catch (err) {
      const isTimeout =
        err &&
        (err.name === "TimeoutError" || err.name === "AbortError");
      throw new Error(
        isTimeout
          ? "Server is still waking up. Your session is safe, please retry in a moment."
          : "Could not reach KhudSe server. Your session is safe, please retry in a moment."
      );
    }

    if (meRes.ok) {
      const data = await meRes.json();
      return {
        token: existing,
        defaultLang: data?.user?.defaultLang || "en-IN",
        defaultSpeaker: data?.user?.defaultSpeaker || null,
        voiceMode: data?.user?.voiceId ? "clone" : "bulbul",
      };
    }

    if (meRes.status === 401) {
      await storageRemove("local", [
        PROD_TOKEN_KEY,
        LEGACY_TOKEN_KEY,
        ...LEGACY_STATS_KEYS,
      ]);
    } else if (meRes.status === 429) {
      throw new Error(
        "Server is busy right now (429). Your session is safe, please retry shortly."
      );
    } else {
      throw new Error(
        `KhudSe server is temporarily unavailable (${meRes.status}). Your session is safe, please retry in a moment.`
      );
    }
  }

  let guestRes;
  try {
    guestRes = await fetch(`${PROD_API_BASE}/api/auth/guest`, {
      method: "POST",
      signal: AbortSignal.timeout(CALL_AUTH_TIMEOUT_MS),
    });
  } catch (err) {
    const isTimeout =
      err && (err.name === "TimeoutError" || err.name === "AbortError");
    throw new Error(
      isTimeout
        ? "Server is still waking up. Please retry in a moment."
        : "Could not reach KhudSe server. Please retry in a moment."
    );
  }
  if (!guestRes.ok) {
    const errText = await guestRes.text().catch(() => "");
    throw new Error(
      `Could not start call session (${guestRes.status}). ${errText.slice(0, 120)}`
    );
  }
  const guestData = await guestRes.json();
  await storageRemove("local", LEGACY_STATS_KEYS);
  await storageSet("local", { [PROD_TOKEN_KEY]: guestData.token });
  return {
    token: guestData.token,
    defaultLang: guestData?.user?.defaultLang || "en-IN",
    defaultSpeaker: null,
    voiceMode: "bulbul",
  };
}

function emptyPopupStatus(extra = {}) {
  return {
    signedIn: false,
    userName: null,
    hasClonedVoice: false,
    savedTotal: 0,
    pauseCount: 0,
    appUrl: PROD_APP_URL,
    ...extra,
  };
}

function storageRemove(area, keys) {
  return new Promise((resolve) => {
    chrome.storage[area].remove(keys, () => {
      resolve();
    });
  });
}

function storageSet(area, items) {
  return new Promise((resolve) => {
    chrome.storage[area].set(items, () => {
      resolve();
    });
  });
}

async function getPopupStatus(retried = false, forceRefresh = false) {
  if (forceRefresh) {
    await syncTokenFromOpenKhudSeTabs();
  }
  let token = await getStoredProdToken();
  if (!token && !forceRefresh) {
    await syncTokenFromOpenKhudSeTabs();
    token = await getStoredProdToken();
  }
  if (!token) {
    await storageRemove("local", LEGACY_STATS_KEYS);
    return emptyPopupStatus();
  }

  const tokenPrefix = token.slice(-12);
  const local = await storageGet("local", { [POPUP_CACHE_KEY]: null });
  const cache = local[POPUP_CACHE_KEY];
  const validCache =
    cache &&
    typeof cache === "object" &&
    typeof cache.tokenPrefix === "string" &&
    cache.tokenPrefix === tokenPrefix
      ? cache
      : null;

  try {
    const headers = { Authorization: `Bearer ${token}` };
    const [meRes, goalsRes] = await Promise.all([
      fetch(`${PROD_API_BASE}/api/auth/me`, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(POPUP_TIMEOUT_MS),
      }),
      fetch(`${PROD_API_BASE}/api/goals`, {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(POPUP_TIMEOUT_MS),
      }).catch(() => null),
    ]);

    // In-flight race guard: discard stale response if account switched mid-fetch.
    const latestToken = await getStoredProdToken();
    if (latestToken !== token) {
      if (!retried) {
        return getPopupStatus(true, forceRefresh);
      }
      return emptyPopupStatus({ stale: true });
    }

    if (meRes.status === 401) {
      await storageRemove("local", [
        PROD_TOKEN_KEY,
        LEGACY_TOKEN_KEY,
        ...LEGACY_STATS_KEYS,
      ]);
      return emptyPopupStatus();
    }

    if (!meRes.ok) {
      if (validCache) {
        return {
          signedIn: Boolean(validCache.signedIn),
          userName: validCache.userName || null,
          hasClonedVoice: Boolean(validCache.hasClonedVoice),
          savedTotal: Math.max(0, Math.round(Number(validCache.savedTotal) || 0)),
          pauseCount: Math.max(0, Math.round(Number(validCache.pauseCount) || 0)),
          stale: true,
          appUrl: PROD_APP_URL,
        };
      }
      return emptyPopupStatus({ stale: true });
    }

    const meData = await meRes.json();
    const user = meData?.user;
    const signedIn = Boolean(user && !user.isGuest);
    const userName =
      signedIn && typeof user?.name === "string" && user.name.trim()
        ? user.name.trim()
        : null;
    const hasClonedVoice = Boolean(user?.voiceId);

    if (goalsRes && goalsRes.ok) {
      const goalsData = await goalsRes.json().catch(() => null);
      const apiSaved = Number(goalsData?.stats?.totalSaved);
      const apiPauses = Number(goalsData?.stats?.vaultedCount);
      const savedTotal =
        Number.isFinite(apiSaved) && apiSaved >= 0 ? Math.round(apiSaved) : 0;
      const pauseCount =
        Number.isFinite(apiPauses) && apiPauses >= 0 ? Math.round(apiPauses) : 0;

      const freshCache = {
        tokenPrefix,
        userId: user?.id || null,
        userName,
        signedIn,
        hasClonedVoice,
        savedTotal,
        pauseCount,
      };
      await storageSet("local", {
        [POPUP_CACHE_KEY]: freshCache,
        localSavedTotal: savedTotal,
        localPauseCount: pauseCount,
      });

      return {
        signedIn,
        userName,
        hasClonedVoice,
        savedTotal,
        pauseCount,
        appUrl: PROD_APP_URL,
      };
    }

    // goalsRes failed or timed out: persist fresh voice/auth fields while keeping matching-user counts.
    const preservedSaved = validCache
      ? Math.max(0, Math.round(Number(validCache.savedTotal) || 0))
      : 0;
    const preservedPauses = validCache
      ? Math.max(0, Math.round(Number(validCache.pauseCount) || 0))
      : 0;
    await storageSet("local", {
      [POPUP_CACHE_KEY]: {
        tokenPrefix,
        userId: user?.id || null,
        userName,
        signedIn,
        hasClonedVoice,
        savedTotal: preservedSaved,
        pauseCount: preservedPauses,
      },
    });

    return {
      signedIn,
      userName,
      hasClonedVoice,
      savedTotal: preservedSaved,
      pauseCount: preservedPauses,
      stale: true,
      appUrl: PROD_APP_URL,
    };
  } catch {
    if (validCache) {
      return {
        signedIn: Boolean(validCache.signedIn),
        userName: validCache.userName || null,
        hasClonedVoice: Boolean(validCache.hasClonedVoice),
        savedTotal: Math.max(0, Math.round(Number(validCache.savedTotal) || 0)),
        pauseCount: Math.max(0, Math.round(Number(validCache.pauseCount) || 0)),
        stale: true,
        appUrl: PROD_APP_URL,
      };
    }
    return emptyPopupStatus({ stale: true });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return false;

  if (msg.type === "GET_POPUP_STATUS") {
    void getPopupStatus(false, Boolean(msg.forceRefresh))
      .then((status) => sendResponse(status))
      .catch(() => sendResponse(emptyPopupStatus({ stale: true })));
    return true;
  }

  if (msg.type === "REFRESH_POPUP_STATUS") {
    void getPopupStatus(false, true)
      .then((status) => sendResponse(status))
      .catch(() => sendResponse(emptyPopupStatus({ stale: true })));
    return true;
  }

  if (msg.type === "GET_CALL_AUTH") {
    void (async () => {
      try {
        const auth = await resolveAuthAndPrefs();
        sendResponse({
          ok: true,
          apiBase: PROD_API_BASE,
          token: auth.token,
          defaultLang: auth.defaultLang,
          defaultSpeaker: auth.defaultSpeaker ?? null,
          voiceMode: auth.voiceMode,
        });
      } catch (err) {
        sendResponse({
          ok: false,
          error:
            err && err.message
              ? err.message
              : "Could not connect to KhudSe server.",
        });
      }
    })();
    return true;
  }

  if (msg.type === "OPEN_CALL_WINDOW") {
    void (async () => {
      const item = String(msg.item || "Order").slice(0, 120);
      const priceNum = Number(msg.price);
      const safePrice =
        Number.isFinite(priceNum) && priceNum >= 0 ? Math.round(priceNum) : 0;
      const originTabId =
        sender && sender.tab && Number.isInteger(sender.tab.id) && sender.tab.id > 0
          ? sender.tab.id
          : null;
      const baseUrl = chrome.runtime.getURL("call/ext-call.html");
      const query = `item=${encodeURIComponent(item)}&price=${safePrice}&standalone=1${
        originTabId ? `&originTabId=${originTabId}` : ""
      }`;
      const url = `${baseUrl}?${query}`;

      const screen = await resolveScreenBounds(msg.screen);
      const bounds = computeCenteredPopupBounds(screen);

      chrome.windows.create(
        {
          url,
          type: "popup",
          width: bounds.width,
          height: bounds.height,
          left: bounds.left,
          top: bounds.top,
          focused: true,
        },
        () => {
          if (chrome.runtime.lastError) {
            chrome.tabs.create({ url });
          }
          sendResponse({ ok: true });
        }
      );
    })();
    return true;
  }

  if (msg.type === "STANDALONE_UNLOCK_GRANTED") {
    const validTabId = Number.isInteger(msg.tabId) && msg.tabId > 0;
    if (validTabId) {
      chrome.tabs.sendMessage(
        msg.tabId,
        { type: "KHUDSE_UNLOCK_GRANTED" },
        () => {
          void chrome.runtime.lastError;
        }
      );
    }
    sendResponse({ ok: validTabId });
    return true;
  }

  if (msg.type === "STANDALONE_VERDICT") {
    const validTabId = Number.isInteger(msg.tabId) && msg.tabId > 0;
    const validOutcome =
      msg.outcome === "unlocked" || msg.outcome === "vaulted";
    if (validTabId && validOutcome) {
      chrome.tabs.sendMessage(
        msg.tabId,
        { type: "KHUDSE_VERDICT", outcome: msg.outcome },
        () => {
          void chrome.runtime.lastError;
        }
      );
    }
    sendResponse({ ok: validTabId && validOutcome });
    return true;
  }

  return false;
});
