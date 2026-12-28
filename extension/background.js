const PROD_APP_URL = "https://khud-se.vercel.app";
const PROD_API_BASE = "https://khud-se.onrender.com";
const PROD_TOKEN_KEY = "authToken_prod";
const LEGACY_TOKEN_KEY = "authToken";
const POPUP_TIMEOUT_MS = 4000;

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
  const existing = await getStoredProdToken();

  if (existing) {
    try {
      const meRes = await fetch(`${PROD_API_BASE}/api/auth/me`, {
        headers: { Authorization: `Bearer ${existing}` },
      });
      if (meRes.ok) {
        const data = await meRes.json();
        return {
          token: existing,
          defaultLang: data?.user?.defaultLang || "en-IN",
          voiceMode: data?.user?.voiceId ? "clone" : "bulbul",
        };
      }
      if (meRes.status === 401) {
        chrome.storage.local.remove([PROD_TOKEN_KEY, LEGACY_TOKEN_KEY]);
      }
    } catch {
      // Fall through to guest login if /me request fails.
    }
  }

  const guestRes = await fetch(`${PROD_API_BASE}/api/auth/guest`, {
    method: "POST",
  });
  if (!guestRes.ok) {
    const errText = await guestRes.text().catch(() => "");
    throw new Error(
      `Could not start call session (${guestRes.status}). ${errText.slice(0, 120)}`
    );
  }
  const guestData = await guestRes.json();
  chrome.storage.local.set({ [PROD_TOKEN_KEY]: guestData.token });
  return {
    token: guestData.token,
    defaultLang: guestData?.user?.defaultLang || "en-IN",
    voiceMode: "bulbul",
  };
}

async function getPopupStatus() {
  const local = await storageGet("local", {
    localSavedTotal: 0,
    localPauseCount: 0,
  });
  const localSaved = Math.max(0, Math.round(Number(local.localSavedTotal) || 0));
  const localPauses = Math.max(0, Math.round(Number(local.localPauseCount) || 0));

  const fallback = {
    signedIn: false,
    hasClonedVoice: false,
    savedTotal: localSaved,
    pauseCount: localPauses,
    appUrl: PROD_APP_URL,
  };

  const token = await getStoredProdToken();
  if (!token) {
    return fallback;
  }

  try {
    const headers = { Authorization: `Bearer ${token}` };
    const [meRes, goalsRes] = await Promise.all([
      fetch(`${PROD_API_BASE}/api/auth/me`, {
        headers,
        signal: AbortSignal.timeout(POPUP_TIMEOUT_MS),
      }),
      fetch(`${PROD_API_BASE}/api/goals`, {
        headers,
        signal: AbortSignal.timeout(POPUP_TIMEOUT_MS),
      }).catch(() => null),
    ]);

    if (!meRes.ok) {
      return fallback;
    }
    const meData = await meRes.json();
    const user = meData?.user;
    let savedTotal = localSaved;
    let pauseCount = localPauses;

    if (goalsRes && goalsRes.ok) {
      const goalsData = await goalsRes.json().catch(() => null);
      const apiSaved = Number(goalsData?.stats?.totalSaved);
      const apiPauses = Number(goalsData?.stats?.vaultedCount);
      if (Number.isFinite(apiSaved) && apiSaved >= 0) {
        savedTotal = Math.max(savedTotal, Math.round(apiSaved));
      }
      if (Number.isFinite(apiPauses) && apiPauses >= 0) {
        pauseCount = Math.max(pauseCount, Math.round(apiPauses));
      }
    }

    return {
      signedIn: Boolean(user && !user.isGuest),
      hasClonedVoice: Boolean(user?.voiceId),
      savedTotal,
      pauseCount,
      appUrl: PROD_APP_URL,
    };
  } catch {
    return fallback;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return false;

  if (msg.type === "GET_POPUP_STATUS") {
    void getPopupStatus()
      .then((status) => sendResponse(status))
      .catch(() =>
        sendResponse({
          signedIn: false,
          hasClonedVoice: false,
          savedTotal: 0,
          pauseCount: 0,
          appUrl: PROD_APP_URL,
        })
      );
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
