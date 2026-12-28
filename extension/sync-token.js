(() => {
  if (window.__khudseSyncTokenLoaded) return;
  window.__khudseSyncTokenLoaded = true;

  const TOKEN_KEY = "future_me_token";
  const isLocalHost =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  const STORAGE_KEY = isLocalHost ? "authToken_local" : "authToken_prod";

  function syncTokenValue(token) {
    try {
      if (typeof token === "string" && token.trim().length > 0) {
        chrome.storage.local.set({ [STORAGE_KEY]: token.trim() });
      } else {
        chrome.storage.local.remove(STORAGE_KEY);
      }
    } catch {
      // Ignore invalidated extension context errors.
    }
  }

  // Only sync from top-level KhudSe tabs (never from embedded iframes).
  if (window.top !== window.self) {
    return;
  }

  try {
    syncTokenValue(window.localStorage.getItem(TOKEN_KEY));
  } catch {
    // Ignore storage access errors.
  }

  window.addEventListener("storage", (event) => {
    if (event.key === TOKEN_KEY) {
      syncTokenValue(event.newValue);
    }
  });

  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || typeof data !== "object" || data.type !== "KHUDSE_SYNC_TOKEN") {
      return;
    }
    syncTokenValue(data.token);
  });
})();

