(() => {
  if (window.__khudseContentLoaded) return;
  window.__khudseContentLoaded = true;
  document.getElementById("khudse-ext-host")?.remove();

  const VAULT_STORAGE_KEY = "vaultedProducts";
  const VAULT_DURATION_MS = 24 * 60 * 60 * 1000;
  const UNLOCKED_STORAGE_KEY = "unlockedProducts";
  const UNLOCK_DURATION_MS = 10 * 60 * 1000;
  const HOST_UNLOCK_BYPASS_MS = 10 * 60 * 1000;
  const IN_PAGE_BYPASS_MS = 45 * 1000;
  const CHECKOUT_FLOW_PATH_RE =
    /(?:^|\/)(?:(?:my|shopping)-)?(?:cart|viewcart|bag|basket)(?:\.html?)?(?:\/|$)|(?:^|\/)(?:checkouts?(?:-[a-z0-9]+)?|onepagecheckout|place-order|order-(?:summary|review|checkout|confirm|details)|orders?|payments?(?:-[a-z0-9]+)?|pay(?:-now)?|spc|buy-?now|gp\/buy)(?:\.html?)?(?:\/|$)/i;

  const DEFAULT_SETTINGS = {
    enabled: true,
    whitelist: [],
    minPrice: 0,
    snoozeUntil: 0,
  };

  let settings = { ...DEFAULT_SETTINGS };
  let unlockedMap = {};
  let bypassUntil = 0;
  let lastTargetEl = null;
  let lastRawTargetEl = null;
  let lastCallCtx = null;
  let lastInterceptAt = 0;
  let interceptPending = false;
  let currentCallUnlocked = false;
  let hostEl = null;
  let activeMessageHandler = null;
  let frameReadyTimer = null;
  let listenersTornDown = false;

  function isContextAlive() {
    try {
      return Boolean(chrome && chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  }

  function getScreenMetrics() {
    return {
      availWidth: window.screen.availWidth,
      availHeight: window.screen.availHeight,
      availLeft: window.screen.availLeft || 0,
      availTop: window.screen.availTop || 0,
    };
  }

  function getProductLockKey(ctx) {
    const host = window.location.hostname.replace(/^www\./, "").toLowerCase();
    const path = window.location.pathname || "/";
    if (host.includes("amazon.")) {
      const m = path.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
      if (m) return `amazon:${m[1].toUpperCase()}`;
    }
    if (host.includes("flipkart.")) {
      const m = path.match(/\/p\/(itm[a-z0-9]+)/i);
      if (m) return `flipkart:${m[1].toLowerCase()}`;
    }
    if (/(cart|viewcart|checkout|bag|basket|order)/i.test(path)) {
      const slug = String(ctx?.item || "order")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "order";
      const safePrice =
        Number.isFinite(Number(ctx?.price)) && Number(ctx?.price) >= 0
          ? Math.round(Number(ctx.price))
          : 0;
      return `${host}${path}:${slug}:${safePrice}`;
    }
    return `${host}${path}`;
  }

  function pruneExpiryMap(rawMap) {
    const now = Date.now();
    const cleaned = {};
    let changed = false;
    if (rawMap && typeof rawMap === "object") {
      for (const [key, value] of Object.entries(rawMap)) {
        const expiry =
          typeof value === "number"
            ? value
            : value && typeof value === "object"
              ? Number(value.vaultUntil)
              : 0;
        if (Number.isFinite(expiry) && expiry > now) {
          cleaned[key] = value;
        } else {
          changed = true;
        }
      }
    }
    return { cleaned, changed };
  }

  function pruneVaultMap(rawMap) {
    return pruneExpiryMap(rawMap);
  }

  function hydrateUnlockedMap() {
    if (!isContextAlive()) return;
    try {
      chrome.storage.local.get({ [UNLOCKED_STORAGE_KEY]: {} }, (res) => {
        if (chrome.runtime.lastError) return;
        const { cleaned, changed } = pruneExpiryMap(res?.[UNLOCKED_STORAGE_KEY]);
        unlockedMap = cleaned;
        if (changed) {
          chrome.storage.local.set({ [UNLOCKED_STORAGE_KEY]: cleaned });
        }
      });
    } catch {
      // Keep empty map if extension context is invalidated.
    }
  }

  function isProductPageKey(key, path) {
    if (key.startsWith("amazon:") || key.startsWith("flipkart:")) {
      return true;
    }
    if (/\/[0-9]{5,}\/buy\/?$/i.test(path)) {
      return true;
    }
    if (CHECKOUT_FLOW_PATH_RE.test(path)) {
      return false;
    }
    return (
      /\/(?:products?|item|pd|p|t)\//i.test(path) ||
      /\.html?$/i.test(path)
    );
  }

  function clearHostUnlock(host) {
    const hostKey = `host:${host}`;
    const hostProdKey = `hostProduct:${host}`;
    delete unlockedMap[hostKey];
    delete unlockedMap[hostProdKey];
    if (!isContextAlive()) return;
    try {
      chrome.storage.local.get({ [UNLOCKED_STORAGE_KEY]: {} }, (res) => {
        if (chrome.runtime.lastError) return;
        const { cleaned } = pruneExpiryMap(res?.[UNLOCKED_STORAGE_KEY]);
        if (hostKey in cleaned || hostProdKey in cleaned) {
          delete cleaned[hostKey];
          delete cleaned[hostProdKey];
          unlockedMap = cleaned;
          chrome.storage.local.set({ [UNLOCKED_STORAGE_KEY]: cleaned });
        }
      });
    } catch {
      // Ignore invalidated context errors.
    }
  }

  function isProductUnlocked(ctx) {
    const now = Date.now();
    const host = window.location.hostname.replace(/^www\./, "").toLowerCase();
    const path = window.location.pathname || "/";
    const key = getProductLockKey(ctx);
    const keyExpiry = Number(unlockedMap[key] || 0);
    if (Number.isFinite(keyExpiry) && keyExpiry > now) {
      return true;
    }
    const hostExpiry = Number(unlockedMap[`host:${host}`] || 0);
    if (!Number.isFinite(hostExpiry) || hostExpiry <= now) {
      return false;
    }
    if (isProductPageKey(key, path)) {
      const hostProd = unlockedMap[`hostProduct:${host}`];
      const unlockedProdKey =
        hostProd && typeof hostProd === "object" ? String(hostProd.key || "") : "";
      const unlockedProdExpiry =
        hostProd && typeof hostProd === "object" ? Number(hostProd.vaultUntil || 0) : 0;
      if (
        unlockedProdKey === key &&
        Number.isFinite(unlockedProdExpiry) &&
        unlockedProdExpiry > now
      ) {
        return true;
      }
      // Different product page on the same host: clear host bypass so we intercept it.
      clearHostUnlock(host);
      return false;
    }
    return true;
  }

  function saveUnlockPass(ctx) {
    const now = Date.now();
    const host = window.location.hostname.replace(/^www\./, "").toLowerCase();
    const path = window.location.pathname || "/";
    const key = getProductLockKey(ctx);
    const isProd = isProductPageKey(key, path);
    const hostKey = `host:${host}`;
    const hostProdKey = `hostProduct:${host}`;
    const keyUntil = now + UNLOCK_DURATION_MS;
    const hostUntil = now + HOST_UNLOCK_BYPASS_MS;

    const { cleaned: memCleaned } = pruneExpiryMap(unlockedMap);
    memCleaned[key] = keyUntil;
    memCleaned[hostKey] = hostUntil;
    if (isProd) {
      memCleaned[hostProdKey] = { key, vaultUntil: hostUntil };
    } else {
      delete memCleaned[hostProdKey];
    }
    unlockedMap = memCleaned;

    if (isContextAlive()) {
      try {
        chrome.storage.local.get({ [UNLOCKED_STORAGE_KEY]: {} }, (res) => {
          if (chrome.runtime.lastError) return;
          const { cleaned } = pruneExpiryMap(res?.[UNLOCKED_STORAGE_KEY]);
          cleaned[key] = keyUntil;
          cleaned[hostKey] = hostUntil;
          if (isProd) {
            cleaned[hostProdKey] = { key, vaultUntil: hostUntil };
          } else {
            delete cleaned[hostProdKey];
          }
          unlockedMap = cleaned;
          chrome.storage.local.set({ [UNLOCKED_STORAGE_KEY]: cleaned });
        });
      } catch {
        // Ignore invalidated context errors.
      }
    }
    clearVaultLock(ctx);
  }

  hydrateUnlockedMap();

  function readActiveVaultLock(ctx, callback) {
    if (!isContextAlive()) {
      callback(null);
      return;
    }
    try {
      chrome.storage.local.get({ [VAULT_STORAGE_KEY]: {} }, (res) => {
        if (chrome.runtime.lastError) {
          callback(null);
          return;
        }
        const { cleaned, changed } = pruneVaultMap(res?.[VAULT_STORAGE_KEY]);
        if (changed) {
          chrome.storage.local.set({ [VAULT_STORAGE_KEY]: cleaned });
        }
        const key = getProductLockKey(ctx);
        const entry = cleaned[key];
        callback(entry && Number(entry.vaultUntil) > Date.now() ? entry : null);
      });
    } catch {
      callback(null);
    }
  }

  function saveVaultLock(ctx) {
    if (!isContextAlive()) return;
    const key = getProductLockKey(ctx);
    const safeItem = String(ctx?.item || "Order").slice(0, 120);
    const safePrice =
      Number.isFinite(Number(ctx?.price)) && Number(ctx?.price) >= 0
        ? Math.round(Number(ctx.price))
        : 0;
    try {
      chrome.storage.local.get(
        {
          [VAULT_STORAGE_KEY]: {},
        },
        (res) => {
          if (chrome.runtime.lastError) return;
          const { cleaned } = pruneVaultMap(res?.[VAULT_STORAGE_KEY]);
          cleaned[key] = {
            item: safeItem,
            price: safePrice,
            vaultUntil: Date.now() + VAULT_DURATION_MS,
          };
          chrome.storage.local.set({ [VAULT_STORAGE_KEY]: cleaned });
        }
      );
    } catch {
      // Ignore invalidated context errors.
    }
  }

  function clearVaultLock(ctx, callback) {
    if (!isContextAlive()) {
      callback?.();
      return;
    }
    const key = getProductLockKey(ctx);
    try {
      chrome.storage.local.get({ [VAULT_STORAGE_KEY]: {} }, (res) => {
        if (chrome.runtime.lastError) {
          callback?.();
          return;
        }
        const { cleaned } = pruneVaultMap(res?.[VAULT_STORAGE_KEY]);
        if (key in cleaned) {
          delete cleaned[key];
          chrome.storage.local.set({ [VAULT_STORAGE_KEY]: cleaned }, () => {
            callback?.();
          });
        } else {
          callback?.();
        }
      });
    } catch {
      callback?.();
    }
  }

  function formatCountdown(vaultUntil) {
    const remainingMs = Math.max(0, Number(vaultUntil) - Date.now());
    const totalMinutes = Math.max(1, Math.ceil(remainingMs / 60000));
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    return `${hours}h ${mins}m remaining`;
  }

  function loadSettings() {
    if (!isContextAlive()) return;
    try {
      chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
        if (chrome.runtime.lastError || !items) return;
        settings = {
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
      });
    } catch {
      // Keep defaults if extension context is invalidated.
    }
  }

  loadSettings();

  if (isContextAlive()) {
    try {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (!isContextAlive()) {
          teardownExtensionListeners();
          return;
        }
        if (areaName === "local" && changes[UNLOCKED_STORAGE_KEY]) {
          const { cleaned } = pruneExpiryMap(changes[UNLOCKED_STORAGE_KEY].newValue);
          unlockedMap = cleaned;
          return;
        }
        if (areaName !== "sync") return;
        if (changes.enabled) {
          settings.enabled = Boolean(changes.enabled.newValue);
        }
        if (changes.whitelist) {
          settings.whitelist = Array.isArray(changes.whitelist.newValue)
            ? changes.whitelist.newValue
            : [];
        }
        if (changes.minPrice) {
          const val = Number(changes.minPrice.newValue);
          settings.minPrice = Number.isFinite(val) && val >= 0 ? Math.round(val) : 0;
        }
        if (changes.snoozeUntil) {
          const val = Number(changes.snoozeUntil.newValue);
          settings.snoozeUntil = Number.isFinite(val) ? val : 0;
        }
      });
    } catch {
      // Ignore invalidated context errors on stale tabs.
    }
  }

  function clearFrameReadyTimer() {
    if (frameReadyTimer !== null) {
      window.clearTimeout(frameReadyTimer);
      frameReadyTimer = null;
    }
  }

  function removePauseSheet() {
    clearFrameReadyTimer();
    interceptPending = false;
    if (activeMessageHandler) {
      window.removeEventListener("message", activeMessageHandler);
      activeMessageHandler = null;
    }
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
    }
    window.removeEventListener("keydown", handleEscape, true);
  }

  function handleEscape(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      if (currentCallUnlocked) {
        proceedOriginalAction();
        return;
      }
      removePauseSheet();
    }
  }

  function handleVerdictOutcome(outcome, ctx) {
    const resolvedCtx = ctx || lastCallCtx;
    if (outcome === "unlocked") {
      currentCallUnlocked = true;
      saveUnlockPass(resolvedCtx);
      proceedOriginalAction();
      return;
    }
    if (outcome === "vaulted") {
      currentCallUnlocked = false;
      saveVaultLock(resolvedCtx);
      removePauseSheet();
      return;
    }
    removePauseSheet();
  }

  function onRuntimeMessage(msg) {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "KHUDSE_UNLOCK_GRANTED") {
      currentCallUnlocked = true;
      saveUnlockPass(lastCallCtx);
      return;
    }
    if (msg.type === "KHUDSE_VERDICT") {
      handleVerdictOutcome(msg.outcome, lastCallCtx);
    }
  }

  if (isContextAlive()) {
    try {
      chrome.runtime.onMessage.addListener(onRuntimeMessage);
    } catch {
      // Ignore invalidated context errors on stale tabs.
    }
  }

  function teardownExtensionListeners() {
    if (listenersTornDown) return;
    listenersTornDown = true;
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("mousedown", onMouseDown, true);
    window.removeEventListener("mouseup", onMouseUp, true);
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("submit", onSubmit, true);
    window.removeEventListener("pageshow", onPageShow);
    try {
      chrome?.runtime?.onMessage?.removeListener?.(onRuntimeMessage);
    } catch {
      // Ignore invalidated runtime errors.
    }
    removePauseSheet();
  }

  function resolveCallIframeUrl(ctx) {
    if (!isContextAlive()) return null;
    try {
      const base = chrome.runtime.getURL("call/ext-call.html");
      if (!base || base.startsWith("chrome-extension://invalid/")) {
        return null;
      }
      const safePrice =
        Number.isFinite(Number(ctx.price)) && Number(ctx.price) >= 0
          ? Math.round(Number(ctx.price))
          : 0;
      return {
        src: `${base}?item=${encodeURIComponent(ctx.item)}&price=${safePrice}`,
        origin: new URL(base).origin,
      };
    } catch {
      return null;
    }
  }

  function showUnlockedToast(message) {
    document.getElementById("khudse-toast-host")?.remove();
    const toastHost = document.createElement("div");
    toastHost.id = "khudse-toast-host";
    toastHost.style.cssText =
      "position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;";
    const shadow = toastHost.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = `
      .toast {
        font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 13px;
        font-weight: 600;
        color: #ecfdf5;
        background: #141517;
        border: 1px solid rgba(52, 211, 153, 0.35);
        padding: 11px 18px;
        border-radius: 999px;
        box-shadow: 0 14px 36px -10px rgba(0, 0, 0, 0.55);
        white-space: nowrap;
      }
    `;
    const pill = document.createElement("div");
    pill.className = "toast";
    pill.textContent = message;
    shadow.appendChild(style);
    shadow.appendChild(pill);
    document.documentElement.appendChild(toastHost);
    window.setTimeout(() => {
      toastHost.remove();
    }, 4000);
  }

  const NON_CHECKOUT_SUBMIT_RE =
    /\b(?:remove|delete|cancel|coupon|promo|apply|edit|back|close|minus|plus|quantity|qty)\b/i;
  const CHECKOUT_SUBMIT_RE =
    /\b(?:buy|checkout|check out|place\s+(?:your\s+)?order|proceed|pay|payment|complete|confirm|continue|submit|order now)\b/i;

  function resolveFormSubmitTarget(formEl) {
    const candidates = Array.from(
      formEl.querySelectorAll(
        "input[type='submit'], button[type='submit'], button:not([type])"
      )
    ).filter((el) => el && el.isConnected && !el.disabled);
    const matching = candidates.filter((el) => {
      const isInput = String(el.tagName || "").toUpperCase() === "INPUT";
      const label = [
        el.getAttribute?.("aria-label") || "",
        isInput ? String(el.value || "") : "",
        isInput ? "" : String(el.innerText || el.textContent || ""),
      ]
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (!label || NON_CHECKOUT_SUBMIT_RE.test(label)) return false;
      return CHECKOUT_SUBMIT_RE.test(label);
    });
    if (matching.length > 0) {
      return matching[0];
    }
    return null;
  }

  function resolveClickableTarget(btn, rawEl) {
    if (btn && btn.isConnected) {
      const tag = String(btn.tagName || "").toUpperCase();
      if (tag === "BUTTON" || tag === "A" || tag === "INPUT") {
        return btn;
      }
      if (tag === "FORM") {
        return resolveFormSubmitTarget(btn);
      }
      const innerControl = btn.querySelector(
        "input[type='submit'], input[type='button'], button, a[href]"
      );
      if (innerControl && innerControl.isConnected) {
        return innerControl;
      }
    }
    if (rawEl && rawEl.isConnected) {
      if (String(rawEl.tagName || "").toUpperCase() === "FORM") {
        return resolveFormSubmitTarget(rawEl);
      }
      if (btn && btn.contains(rawEl)) {
        return rawEl;
      }
    }
    if (btn && btn.isConnected && String(btn.tagName || "").toUpperCase() !== "FORM") {
      return btn;
    }
    if (rawEl && rawEl.isConnected && String(rawEl.tagName || "").toUpperCase() !== "FORM") {
      return rawEl;
    }
    return null;
  }

  function getUnlockActionLabel(el) {
    if (!el || el.nodeType !== 1) return "Continue";
    const raw =
      el.getAttribute?.("aria-label") ||
      el.getAttribute?.("text") ||
      (typeof el.value === "string" ? el.value : "") ||
      el.innerText ||
      el.textContent ||
      "";
    const cleaned = String(raw).replace(/\s+/g, " ").trim();
    if (!cleaned) return "Continue";
    return cleaned.length <= 36 ? cleaned : `${cleaned.slice(0, 33).trim()}...`;
  }

  function proceedOriginalAction() {
    const unlockCtx = lastCallCtx;
    const btn = lastTargetEl;
    const rawEl = lastRawTargetEl;
    const startUrl = window.location.href;
    currentCallUnlocked = false;
    saveUnlockPass(unlockCtx);
    bypassUntil = Date.now() + IN_PAGE_BYPASS_MS;
    removePauseSheet();

    const clickTarget = resolveClickableTarget(btn, rawEl);
    const labelFallback =
      btn && String(btn.tagName || "").toUpperCase() !== "FORM" ? btn : null;
    const actionLabel = getUnlockActionLabel(clickTarget || labelFallback);
    window.setTimeout(() => {
      if (!clickTarget || !clickTarget.isConnected) {
        showUnlockedToast(`Unlocked. Click ${actionLabel} to continue.`);
        return;
      }
      try {
        clickTarget.focus?.({ preventScroll: true });
        const rect = clickTarget.getBoundingClientRect();
        const clientX = Math.round(rect.left + rect.width / 2);
        const clientY = Math.round(rect.top + rect.height / 2);
        const mouseOpts = {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX,
          clientY,
          button: 0,
        };
        if (typeof PointerEvent === "function") {
          const pointerOpts = {
            ...mouseOpts,
            pointerId: 1,
            isPrimary: true,
            pointerType: "mouse",
          };
          clickTarget.dispatchEvent(new PointerEvent("pointerdown", pointerOpts));
          clickTarget.dispatchEvent(new MouseEvent("mousedown", mouseOpts));
          clickTarget.dispatchEvent(new PointerEvent("pointerup", pointerOpts));
          clickTarget.dispatchEvent(new MouseEvent("mouseup", mouseOpts));
        } else {
          clickTarget.dispatchEvent(new MouseEvent("mousedown", mouseOpts));
          clickTarget.dispatchEvent(new MouseEvent("mouseup", mouseOpts));
        }
        if (clickTarget.isConnected && typeof clickTarget.click === "function") {
          clickTarget.click();
        }
        window.setTimeout(() => {
          if (
            window.location.href === startUrl &&
            !document.getElementById("khudse-ext-host") &&
            clickTarget.isConnected
          ) {
            showUnlockedToast(
              `Unlocked. Click ${actionLabel} if the page didn't advance.`
            );
          }
        }, 900);
      } catch {
        showUnlockedToast(`Unlocked. Click ${actionLabel} to continue.`);
      }
    }, 60);
  }

  function showVaultLockCard(targetEl, lockEntry, frameTarget, ctx) {
    removePauseSheet();
    lastTargetEl = targetEl;
    lastCallCtx = ctx;

    const safePrice =
      Number.isFinite(Number(lockEntry.price)) && Number(lockEntry.price) >= 0
        ? Math.round(Number(lockEntry.price))
        : Math.max(0, Math.round(Number(ctx.price) || 0));
    const displayItem = String(lockEntry.item || ctx.item || "This item");
    const priceLabel =
      safePrice > 0 ? `₹${safePrice.toLocaleString("en-IN")}` : "";

    const host = document.createElement("div");
    host.id = "khudse-ext-host";
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;display:block;pointer-events:auto;";

    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; }
      * { box-sizing: border-box; font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
      .backdrop {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        background: rgba(11, 13, 16, 0.86);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        animation: ksFadeIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      .card {
        width: 100%;
        max-width: 380px;
        border-radius: 26px;
        border: 1px solid rgba(255, 255, 255, 0.12);
        background: #141517;
        color: #fcfbf9;
        padding: 28px 26px 24px;
        text-align: center;
        box-shadow: 0 28px 70px -20px rgba(0, 0, 0, 0.65);
      }
      .badge {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        border-radius: 999px;
        border: 1px solid rgba(52, 211, 153, 0.28);
        background: rgba(27, 77, 62, 0.38);
        color: #a7f3d0;
        font-size: 12px;
        font-weight: 600;
        padding: 5px 12px;
        margin-bottom: 16px;
      }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: #34d399;
      }
      .title {
        margin: 0;
        font-family: "Newsreader", Georgia, serif;
        font-size: 25px;
        font-weight: 500;
        line-height: 1.2;
        letter-spacing: -0.015em;
        color: #fcfbf9;
      }
      .item {
        margin: 10px 0 0;
        font-size: 13px;
        line-height: 1.45;
        color: rgba(246, 245, 241, 0.72);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .sub {
        margin: 6px 0 22px;
        font-size: 13px;
        color: rgba(246, 245, 241, 0.62);
      }
      .primary {
        width: 100%;
        border: none;
        border-radius: 999px;
        background: #1b4d3e;
        color: #fcfbf9;
        font-size: 14px;
        font-weight: 600;
        padding: 13px 18px;
        cursor: pointer;
        transition: background-color 150ms ease, transform 120ms ease;
      }
      .primary:hover {
        background: #143b2f;
        transform: translateY(-1px);
      }
      .secondary {
        display: inline-block;
        margin-top: 14px;
        border: none;
        background: transparent;
        color: rgba(246, 245, 241, 0.58);
        font-size: 12px;
        font-weight: 500;
        text-decoration: underline;
        text-underline-offset: 4px;
        cursor: pointer;
        padding: 4px 8px;
      }
      .secondary:hover {
        color: #fcfbf9;
      }
      @keyframes ksFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
    `;

    const backdrop = document.createElement("div");
    backdrop.className = "backdrop";

    const card = document.createElement("div");
    card.className = "card";

    const badge = document.createElement("div");
    badge.className = "badge";
    const dot = document.createElement("span");
    dot.className = "dot";
    const badgeText = document.createElement("span");
    badgeText.textContent = formatCountdown(lockEntry.vaultUntil);
    badge.appendChild(dot);
    badge.appendChild(badgeText);

    const title = document.createElement("h2");
    title.className = "title";
    title.textContent = "Held in your Cool-Off Vault";

    const itemEl = document.createElement("p");
    itemEl.className = "item";
    itemEl.textContent = priceLabel ? `${displayItem} · ${priceLabel}` : displayItem;

    const sub = document.createElement("p");
    sub.className = "sub";
    sub.textContent = priceLabel
      ? `You chose to save ${priceLabel} toward your goal.`
      : "You chose to pause on this purchase.";

    const keepBtn = document.createElement("button");
    keepBtn.type = "button";
    keepBtn.className = "primary";
    keepBtn.textContent = priceLabel ? `Keep ${priceLabel} Saved` : "Keep It Saved";
    keepBtn.addEventListener("click", () => removePauseSheet());

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "secondary";
    retryBtn.textContent = "Talk to Inner Voice again";
    retryBtn.addEventListener("click", () => {
      showKhudSePauseSheet(targetEl, frameTarget, ctx);
    });

    card.appendChild(badge);
    card.appendChild(title);
    card.appendChild(itemEl);
    card.appendChild(sub);
    card.appendChild(keepBtn);
    card.appendChild(retryBtn);
    backdrop.appendChild(card);
    shadow.appendChild(style);
    shadow.appendChild(backdrop);

    document.documentElement.appendChild(host);
    hostEl = host;
    window.addEventListener("keydown", handleEscape, true);
  }

  function showKhudSePauseSheet(targetEl, frameTarget, ctx) {
    removePauseSheet();
    currentCallUnlocked = false;
    lastTargetEl = targetEl;
    lastCallCtx = ctx;

    const host = document.createElement("div");
    host.id = "khudse-ext-host";
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;display:block;pointer-events:auto;";

    const shadow = host.attachShadow({ mode: "open" });

    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; }
      * { box-sizing: border-box; font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
      .backdrop {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        background: rgba(11, 13, 16, 0.88);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        animation: ksFadeIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      .fallback-shell {
        position: absolute;
        inset: 0;
        z-index: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
        color: rgba(246, 245, 241, 0.82);
        font-size: 14px;
      }
      .fallback-spinner {
        width: 28px;
        height: 28px;
        border-radius: 999px;
        border: 2px solid rgba(255, 255, 255, 0.16);
        border-top-color: #34d399;
        animation: ksSpin 750ms linear infinite;
      }
      .fallback-close {
        position: absolute;
        top: 18px;
        right: 18px;
        width: 36px;
        height: 36px;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.16);
        background: rgba(20, 21, 23, 0.72);
        color: rgba(246, 245, 241, 0.9);
        font-size: 20px;
        line-height: 1;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .fallback-close:hover {
        background: rgba(255, 255, 255, 0.14);
      }
      @keyframes ksFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes ksSpin {
        to { transform: rotate(360deg); }
      }
    `;

    const backdrop = document.createElement("div");
    backdrop.className = "backdrop";

    const fallbackShell = document.createElement("div");
    fallbackShell.className = "fallback-shell";

    const spinner = document.createElement("div");
    spinner.className = "fallback-spinner";

    const loaderText = document.createElement("div");
    loaderText.textContent = "Connecting to your inner voice...";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "fallback-close";
    closeBtn.setAttribute("aria-label", "Close KhudSe overlay");
    closeBtn.textContent = "\u00d7";
    closeBtn.addEventListener("click", () => removePauseSheet());

    fallbackShell.appendChild(spinner);
    fallbackShell.appendChild(loaderText);
    fallbackShell.appendChild(closeBtn);

    const iframe = document.createElement("iframe");
    iframe.src = frameTarget.src;
    iframe.allow = "microphone; autoplay";
    iframe.style.cssText =
      "position:relative;z-index:2;width:100%;height:100%;border:0;background:transparent;display:block;";
    iframe.setAttribute("title", "KhudSe Live Inner Voice Call");

    backdrop.appendChild(fallbackShell);
    backdrop.appendChild(iframe);
    shadow.appendChild(style);
    shadow.appendChild(backdrop);

    activeMessageHandler = (event) => {
      if (event.origin !== frameTarget.origin) return;
      if (event.source !== iframe.contentWindow) return;
      const data = event.data;
      if (!data || typeof data !== "object") return;

      if (data.type === "KHUDSE_FRAME_READY") {
        clearFrameReadyTimer();
        fallbackShell.remove();
        return;
      }

      if (data.type === "KHUDSE_UNLOCK_GRANTED") {
        currentCallUnlocked = true;
        saveUnlockPass(ctx);
        return;
      }

      if (data.type === "KHUDSE_VAULT_SAVED") {
        currentCallUnlocked = false;
        saveVaultLock(ctx);
        return;
      }

      if (data.type === "KHUDSE_VERDICT") {
        handleVerdictOutcome(data.outcome, ctx);
        return;
      }

      if (data.type === "KHUDSE_EMBED_CLOSE") {
        if (currentCallUnlocked) {
          proceedOriginalAction();
        } else {
          removePauseSheet();
        }
      }
    };

    // Append host only after iframe and listeners are fully constructed.
    document.documentElement.appendChild(host);
    hostEl = host;
    window.addEventListener("message", activeMessageHandler);
    window.addEventListener("keydown", handleEscape, true);

    frameReadyTimer = window.setTimeout(() => {
      frameReadyTimer = null;
      if (isContextAlive()) {
        try {
          chrome.runtime.sendMessage({
            type: "OPEN_CALL_WINDOW",
            item: ctx.item,
            price: ctx.price,
            screen: getScreenMetrics(),
          });
        } catch {
          // Ignore sendMessage failures on stale tabs.
        }
      }
      removePauseSheet();
    }, 4000);
  }

  function maybeInterceptEvent(event, candidateEl) {
    if (!isContextAlive()) {
      teardownExtensionListeners();
      return;
    }
    if (!settings.enabled || Date.now() < bypassUntil) return;
    if (settings.snoozeUntil > Date.now()) return;
    if (
      (event.type === "pointerdown" || event.type === "mousedown") &&
      typeof event.button === "number" &&
      event.button !== 0
    ) {
      return;
    }

    const hostname = window.location.hostname.replace(/^www\./, "");
    if (
      settings.whitelist.includes(window.location.hostname) ||
      settings.whitelist.includes(hostname)
    ) {
      return;
    }

    // Swallow the trailing click/mousedown from a pointerdown we already intercepted
    if (
      Date.now() - lastInterceptAt < 600 &&
      lastTargetEl &&
      candidateEl &&
      typeof candidateEl.closest === "function" &&
      (candidateEl === lastTargetEl || lastTargetEl.contains(candidateEl))
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (typeof event.stopImmediatePropagation === "function") {
        event.stopImmediatePropagation();
      }
      return;
    }

    if (interceptPending || hostEl) return;

    const extractor = window.__khudseExtractor;
    if (!extractor) return;
    const btn = extractor.isCheckoutButton(candidateEl);
    if (!btn) return;
    const ctx = extractor.extractPurchaseContext(btn);
    if (ctx.price <= 0 && ctx.confidence === "low") return;
    if (settings.minPrice > 0 && ctx.price > 0 && ctx.price < settings.minPrice) {
      return;
    }
    if (isProductUnlocked(ctx)) return;

    // Resolve and validate iframe URL BEFORE preventing the click or appending a backdrop.
    const frameTarget = resolveCallIframeUrl(ctx);
    if (!frameTarget) {
      teardownExtensionListeners();
      return;
    }

    lastTargetEl = btn;
    lastRawTargetEl = candidateEl;
    lastCallCtx = ctx;
    interceptPending = true;
    lastInterceptAt = Date.now();
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }

    readActiveVaultLock(ctx, (lockEntry) => {
      interceptPending = false;
      if (lockEntry) {
        showVaultLockCard(btn, lockEntry, frameTarget, ctx);
      } else {
        showKhudSePauseSheet(btn, frameTarget, ctx);
      }
    });
  }

  function maybeSwallowReleaseEvent(event) {
    if (!isContextAlive()) {
      teardownExtensionListeners();
      return;
    }
    if (Date.now() - lastInterceptAt >= 600) return;
    const target = event.target;
    if (
      target &&
      typeof target.closest === "function" &&
      target.closest("#khudse-ext-host")
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
  }

  function onPointerDown(event) {
    maybeInterceptEvent(event, event.target);
  }

  function onPointerUp(event) {
    maybeSwallowReleaseEvent(event);
  }

  function onMouseDown(event) {
    maybeInterceptEvent(event, event.target);
  }

  function onMouseUp(event) {
    maybeSwallowReleaseEvent(event);
  }

  function onClick(event) {
    maybeInterceptEvent(event, event.target);
  }

  function onSubmit(event) {
    const submitter = event.submitter || event.target;
    maybeInterceptEvent(event, submitter);
  }

  function onPageShow(event) {
    if (event.persisted) {
      removePauseSheet();
    }
  }

  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointerup", onPointerUp, true);
  window.addEventListener("mousedown", onMouseDown, true);
  window.addEventListener("mouseup", onMouseUp, true);
  window.addEventListener("click", onClick, true);
  window.addEventListener("submit", onSubmit, true);
  window.addEventListener("pageshow", onPageShow);
})();
