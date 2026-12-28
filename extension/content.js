(() => {
  if (window.__khudseContentLoaded) return;
  window.__khudseContentLoaded = true;
  document.getElementById("khudse-ext-host")?.remove();

  const DEFAULT_SETTINGS = {
    enabled: true,
    whitelist: [],
    appUrl: "https://khud-se.vercel.app",
  };

  let settings = { ...DEFAULT_SETTINGS };
  let bypassUntil = 0;
  let lastTargetEl = null;
  let lastInterceptAt = 0;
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

  function loadSettings() {
    if (!isContextAlive()) return;
    try {
      chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
        if (chrome.runtime.lastError || !items) return;
        settings = {
          enabled: typeof items.enabled === "boolean" ? items.enabled : true,
          whitelist: Array.isArray(items.whitelist) ? items.whitelist : [],
          appUrl:
            typeof items.appUrl === "string" && items.appUrl.trim()
              ? items.appUrl.trim()
              : DEFAULT_SETTINGS.appUrl,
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
        if (areaName !== "sync") return;
        if (changes.enabled) {
          settings.enabled = Boolean(changes.enabled.newValue);
        }
        if (changes.whitelist) {
          settings.whitelist = Array.isArray(changes.whitelist.newValue)
            ? changes.whitelist.newValue
            : [];
        }
        if (changes.appUrl && typeof changes.appUrl.newValue === "string") {
          settings.appUrl = changes.appUrl.newValue.trim() || DEFAULT_SETTINGS.appUrl;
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
      removePauseSheet();
    }
  }

  function onRuntimeMessage(msg) {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "KHUDSE_VERDICT") {
      if (msg.outcome === "unlocked") {
        proceedOriginalAction();
      } else {
        removePauseSheet();
      }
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

  function proceedOriginalAction() {
    const target = lastTargetEl;
    removePauseSheet();
    bypassUntil = Date.now() + 8000;
    if (target && target.isConnected) {
      window.setTimeout(() => {
        try {
          const eventOpts = { bubbles: true, cancelable: true, button: 0 };
          if (typeof PointerEvent === "function") {
            target.dispatchEvent(new PointerEvent("pointerdown", eventOpts));
            target.dispatchEvent(new PointerEvent("pointerup", eventOpts));
          } else {
            target.dispatchEvent(new MouseEvent("pointerdown", eventOpts));
            target.dispatchEvent(new MouseEvent("pointerup", eventOpts));
          }
          if (typeof target.click === "function") {
            target.click();
          }
        } catch {
          // Ignore host-page re-render click errors.
        }
      }, 40);
    }
  }

  function showKhudSePauseSheet(targetEl, frameTarget, ctx) {
    removePauseSheet();
    lastTargetEl = targetEl;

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

      if (data.type === "KHUDSE_VERDICT") {
        if (data.outcome === "unlocked") {
          proceedOriginalAction();
        } else {
          removePauseSheet();
        }
        return;
      }

      if (data.type === "KHUDSE_EMBED_CLOSE") {
        removePauseSheet();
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
    }, 2500);
  }

  function maybeInterceptEvent(event, candidateEl) {
    if (!isContextAlive()) {
      teardownExtensionListeners();
      return;
    }
    if (!settings.enabled || Date.now() < bypassUntil) return;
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

    if (hostEl) return;

    const extractor = window.__khudseExtractor;
    if (!extractor) return;
    const btn = extractor.isCheckoutButton(candidateEl);
    if (!btn) return;
    const ctx = extractor.extractPurchaseContext(btn);
    if (ctx.price <= 0 && ctx.confidence === "low") return;

    // Resolve and validate iframe URL BEFORE preventing the click or appending a backdrop.
    const frameTarget = resolveCallIframeUrl(ctx);
    if (!frameTarget) {
      teardownExtensionListeners();
      return;
    }

    lastInterceptAt = Date.now();
    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
    showKhudSePauseSheet(btn, frameTarget, ctx);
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
