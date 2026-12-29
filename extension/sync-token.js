(() => {
  if (window.__khudseSyncTokenLoaded) return;
  window.__khudseSyncTokenLoaded = true;

  // Only sync from top-level KhudSe tabs (never from embedded iframes).
  if (window.top !== window.self) {
    return;
  }

  const isLocalHost =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  // Keep localhost dev sessions isolated so they never overwrite production extension auth.
  if (isLocalHost) {
    return;
  }

  const TOKEN_KEY = "khudse_token";
  const PROD_TOKEN_KEY = "authToken_prod";
  const CLEAR_ON_LOGOUT_KEYS = [
    PROD_TOKEN_KEY,
    "authToken",
    "popupCache",
    "localSavedTotal",
    "localPauseCount",
    "vaultedProducts",
    "unlockedProducts",
  ];
  const CLEAR_ON_SWITCH_KEYS = [
    "authToken",
    "popupCache",
    "localSavedTotal",
    "localPauseCount",
    "vaultedProducts",
    "unlockedProducts",
  ];

  let hadWebToken = false;

  function notifyPopupRefresh() {
    try {
      chrome.runtime.sendMessage({ type: "REFRESH_POPUP_STATUS" }, () => {
        void chrome.runtime.lastError;
      });
    } catch {
      // Ignore invalidated extension context errors.
    }
  }

  function syncTokenValue(token, isExplicitLogout, forceRefresh = false) {
    const cleaned = typeof token === "string" ? token.trim() : "";
    try {
      if (!cleaned) {
        if (isExplicitLogout) {
          chrome.storage.local.remove(CLEAR_ON_LOGOUT_KEYS);
        }
        return;
      }

      chrome.storage.local.get({ [PROD_TOKEN_KEY]: null }, (res) => {
        if (chrome.runtime.lastError) return;
        const current =
          typeof res?.[PROD_TOKEN_KEY] === "string"
            ? res[PROD_TOKEN_KEY].trim()
            : "";
        if (current !== cleaned) {
          chrome.storage.local.remove(CLEAR_ON_SWITCH_KEYS, () => {
            chrome.storage.local.set({ [PROD_TOKEN_KEY]: cleaned }, () => {
              if (forceRefresh) {
                notifyPopupRefresh();
              }
            });
          });
        } else if (forceRefresh) {
          chrome.storage.local.remove(["popupCache"], () => {
            notifyPopupRefresh();
          });
        }
      });
    } catch {
      // Ignore invalidated extension context errors.
    }
  }

  try {
    const initialToken = window.localStorage.getItem(TOKEN_KEY);
    if (typeof initialToken === "string" && initialToken.trim().length > 0) {
      hadWebToken = true;
      syncTokenValue(initialToken, false);
    }
  } catch {
    // Ignore storage access errors.
  }

  window.addEventListener("storage", (event) => {
    if (event.key !== TOKEN_KEY) return;
    const nextVal = typeof event.newValue === "string" ? event.newValue.trim() : "";
    const oldVal = typeof event.oldValue === "string" ? event.oldValue.trim() : "";
    if (nextVal) {
      hadWebToken = true;
      syncTokenValue(nextVal, false);
    } else if (oldVal) {
      hadWebToken = false;
      syncTokenValue(null, true);
    }
  });

  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || typeof data !== "object" || data.type !== "KHUDSE_SYNC_TOKEN") {
      return;
    }
    const nextVal = typeof data.token === "string" ? data.token.trim() : "";
    const forceRefresh = data.refresh === true;
    if (nextVal) {
      hadWebToken = true;
      syncTokenValue(nextVal, false, forceRefresh);
      return;
    }
    if (hadWebToken) {
      hadWebToken = false;
      syncTokenValue(null, true);
    }
  });
})();
