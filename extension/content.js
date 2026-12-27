(() => {
  const DEFAULT_SETTINGS = {
    enabled: true,
    whitelist: [],
    appUrl: "https://khud-se.vercel.app",
  };

  let settings = { ...DEFAULT_SETTINGS };
  let bypassUntil = 0;
  let lastTargetEl = null;
  let hostEl = null;

  function loadSettings() {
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

  try {
    chrome.storage.onChanged.addListener((changes, areaName) => {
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

  function formatInr(amount) {
    try {
      return `₹${Math.round(amount).toLocaleString("en-IN")}`;
    } catch {
      return `₹${Math.round(amount)}`;
    }
  }

  function removePauseSheet() {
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

  function proceedOriginalAction() {
    const target = lastTargetEl;
    removePauseSheet();
    bypassUntil = Date.now() + 8000;
    if (target && target.isConnected) {
      window.setTimeout(() => {
        try {
          if (typeof target.click === "function") {
            target.click();
          }
        } catch {
          // Ignore host-page re-render click errors.
        }
      }, 30);
    }
  }

  function showKhudSePauseSheet(targetEl, ctx) {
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
        padding: 20px;
        background: rgba(11, 13, 16, 0.82);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        animation: ksFadeIn 220ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      .card {
        width: 100%;
        max-width: 400px;
        border-radius: 24px;
        background: #141517;
        border: 1px solid rgba(255, 255, 255, 0.12);
        box-shadow: 0 28px 64px -18px rgba(0, 0, 0, 0.6);
        padding: 26px 24px 20px;
        color: #FCFBF9;
        text-align: center;
        animation: ksRise 280ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      .brand {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 5px 12px 5px 6px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid rgba(255, 255, 255, 0.1);
        font-size: 12px;
        font-weight: 500;
        color: rgba(252, 251, 249, 0.86);
      }
      .badge {
        width: 22px;
        height: 22px;
        border-radius: 999px;
        background: #1B4D3E;
        display: flex;
        align-items: center;
        justify-content: center;
        color: #FCFBF9;
      }
      .item {
        margin: 18px 0 6px;
        font-family: Georgia, "Times New Roman", serif;
        font-size: 22px;
        line-height: 1.25;
        font-weight: 400;
        color: #FCFBF9;
        word-break: break-word;
      }
      .price {
        margin: 0;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 18px;
        font-weight: 600;
        color: #34D399;
        font-variant-numeric: tabular-nums;
      }
      .host-note {
        margin: 4px 0 22px;
        font-size: 12px;
        color: rgba(252, 251, 249, 0.52);
      }
      .btn-primary {
        width: 100%;
        border: none;
        border-radius: 999px;
        background: #1B4D3E;
        color: #FCFBF9;
        padding: 13px 20px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
        transition: background-color 160ms ease, transform 140ms ease;
        box-shadow: 0 10px 24px -10px rgba(27, 77, 62, 0.65);
      }
      .btn-primary:hover { background: #143B2F; transform: translateY(-1px); }
      .btn-secondary {
        width: 100%;
        margin-top: 10px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.08);
        border: 1px solid rgba(255, 255, 255, 0.14);
        color: #FCFBF9;
        padding: 11px 18px;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        transition: background-color 160ms ease;
      }
      .btn-secondary:hover { background: rgba(255, 255, 255, 0.14); }
      .btn-link {
        margin-top: 14px;
        background: none;
        border: none;
        color: rgba(252, 251, 249, 0.48);
        font-size: 12px;
        cursor: pointer;
        text-decoration: underline;
        text-underline-offset: 3px;
        padding: 4px 8px;
        transition: color 140ms ease;
      }
      .btn-link:hover { color: rgba(252, 251, 249, 0.85); }
      @keyframes ksFadeIn {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes ksRise {
        from { opacity: 0; transform: translateY(10px) scale(0.97); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
    `;

    const backdrop = document.createElement("div");
    backdrop.className = "backdrop";

    const card = document.createElement("div");
    card.className = "card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-label", "KhudSe checkout pause");

    const skipLabel =
      ctx.price > 0 ? `Skip & Save ${formatInr(ctx.price)}` : "Pause & Skip";

    card.innerHTML = `
      <div class="brand">
        <span class="badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none">
            <rect x="4.5" y="5" width="3.5" height="14" rx="1.75" fill="currentColor"></rect>
            <path d="M11.5 6.2C14.2 7.6 15.5 9.6 15.5 12C15.5 14.4 14.2 16.4 11.5 17.8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"></path>
            <path d="M16.2 4.5C19.4 6.5 21 9.1 21 12C21 14.9 19.4 17.5 16.2 19.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-opacity="0.6"></path>
          </svg>
        </span>
        <span>KhudSe · Pause for 30 seconds</span>
      </div>
      <h2 class="item"></h2>
      ${ctx.price > 0 ? `<p class="price">${formatInr(ctx.price)}</p>` : ""}
      <p class="host-note"></p>
      <button type="button" class="btn-primary" data-action="call">Answer Inner Voice Call</button>
      <button type="button" class="btn-secondary" data-action="skip"></button>
      <button type="button" class="btn-link" data-action="continue">Continue to Checkout</button>
    `;

    card.querySelector(".item").textContent = ctx.item;
    card.querySelector(".host-note").textContent = `Detected on ${ctx.hostname}`;
    card.querySelector('[data-action="skip"]').textContent = skipLabel;

    card.querySelector('[data-action="call"]').addEventListener("click", () => {
      try {
        chrome.runtime.sendMessage({
          type: "OPEN_KHUDSE_CALL",
          item: ctx.item,
          price: ctx.price,
          sourceUrl: window.location.href,
        });
      } catch {
        // Ignore if background worker is unavailable.
      }
      removePauseSheet();
    });

    card.querySelector('[data-action="skip"]').addEventListener("click", () => {
      removePauseSheet();
    });

    card.querySelector('[data-action="continue"]').addEventListener("click", () => {
      proceedOriginalAction();
    });

    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        removePauseSheet();
      }
    });

    shadow.appendChild(style);
    shadow.appendChild(backdrop);
    backdrop.appendChild(card);
    document.documentElement.appendChild(host);
    hostEl = host;
    window.addEventListener("keydown", handleEscape, true);
  }

  function maybeInterceptEvent(event, candidateEl) {
    if (!settings.enabled || Date.now() < bypassUntil) return;
    if (hostEl) return;
    const hostname = window.location.hostname.replace(/^www\./, "");
    if (
      settings.whitelist.includes(window.location.hostname) ||
      settings.whitelist.includes(hostname)
    ) {
      return;
    }

    const extractor = window.__khudseExtractor;
    if (!extractor) return;
    const btn = extractor.isCheckoutButton(candidateEl);
    if (!btn) return;
    const ctx = extractor.extractPurchaseContext(btn);
    if (ctx.price <= 0 && ctx.confidence === "low") return;

    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
    showKhudSePauseSheet(btn, ctx);
  }

  document.addEventListener(
    "click",
    (event) => {
      maybeInterceptEvent(event, event.target);
    },
    true
  );

  document.addEventListener(
    "submit",
    (event) => {
      const submitter = event.submitter || event.target;
      maybeInterceptEvent(event, submitter);
    },
    true
  );
})();

