(() => {
  const CHECKOUT_INTENT_RE =
    /\b(buy now|place order|place your order|proceed to pay|proceed to checkout|pay now|complete order|complete purchase|checkout|order now|pay\s*(?:₹|rs\.?|inr))\b/i;

  const NEGATIVE_INTENT_RE =
    /\b(cancel|track|help|support|login|log in|sign in|sign up|register|remove|delete|apply coupon|logout|log out|wishlist|save for later|share|edit address)\b/i;

  const INR_AMOUNT_RE = /(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi;

  const SKIP_PRICE_TEXT_RE =
    /\b(mrp|you save|saved|save\s*(?:₹|rs\.?|inr)|discount|off\b|cashback|emi|coupon|original price|was\s*(?:₹|rs\.?|inr)|free delivery above|orders above)\b/i;

  const HIGH_PRIORITY_LABEL_RE =
    /\b(grand total|to pay|amount payable|total payable|net payable|order total|final total|bill total|payable amount|total amount|pay now)\b/i;

  const MED_PRIORITY_LABEL_RE = /\b(total|payable|amount due|you pay)\b/i;

  const LOW_PRIORITY_LABEL_RE = /\b(subtotal|sub total|price|amount|cart total|item total)\b/i;

  const SHOPPING_URL_RE =
    /\/(cart|checkout|bag|pay|payment|order|orders|buy|product|dp|item|items|basket|gp\/product)\b/i;

  const CART_URL_RE = /\/(cart|checkout|bag|basket|order)\b/i;

  const MIN_VALID_INR = 10;
  const MAX_VALID_INR = 5000000;

  function cleanText(raw) {
    return String(raw || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseInrValue(numStr) {
    const cleaned = String(numStr || "").replace(/,/g, "");
    const value = Number(cleaned);
    if (!Number.isFinite(value) || value < MIN_VALID_INR || value > MAX_VALID_INR) {
      return null;
    }
    return Math.round(value);
  }

  function isElementHiddenOrStruck(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === "DEL" || tag === "S" || tag === "STRIKE") return true;
    try {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return true;
      if (
        (style.textDecorationLine || style.textDecoration || "").includes("line-through")
      ) {
        return true;
      }
      if (el.closest("del, s, strike")) return true;
    } catch {
      return false;
    }
    return false;
  }

  function isVisibleElement(el) {
    if (!el || el.nodeType !== 1) return false;
    try {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch {
      return false;
    }
  }

  function extractFirstPriceFromText(text) {
    INR_AMOUNT_RE.lastIndex = 0;
    let match;
    while ((match = INR_AMOUNT_RE.exec(text)) !== null) {
      const val = parseInrValue(match[1]);
      if (val !== null) return val;
    }
    return null;
  }

  function scoreLabelContext(text) {
    if (HIGH_PRIORITY_LABEL_RE.test(text)) return 100;
    if (MED_PRIORITY_LABEL_RE.test(text)) return 70;
    if (LOW_PRIORITY_LABEL_RE.test(text)) return 40;
    return 10;
  }

  function getContextTextForNode(el) {
    const selfText = cleanText(el.textContent);
    const parent = el.parentElement;
    const parentText = parent ? cleanText(parent.textContent) : "";
    const meta = `${el.className || ""} ${el.id || ""} ${parent?.className || ""} ${parent?.id || ""}`;
    if (parentText.length > 0 && parentText.length <= 160) {
      return `${parentText} ${meta}`;
    }
    return `${selfText} ${meta}`;
  }

  function extractPriceFromContainer(container) {
    if (!container) return null;
    const candidates = [];
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    let node;
    let index = 0;

    while ((node = walker.nextNode())) {
      const raw = node.nodeValue || "";
      if (!/(?:₹|rs\.?|inr)/i.test(raw)) continue;
      const el = node.parentElement;
      if (!el || el.closest("#khudse-ext-host")) continue;
      if (isElementHiddenOrStruck(el)) continue;

      const rowContext = getContextTextForNode(el);
      if (SKIP_PRICE_TEXT_RE.test(rowContext) && !HIGH_PRIORITY_LABEL_RE.test(rowContext)) {
        continue;
      }

      INR_AMOUNT_RE.lastIndex = 0;
      let m;
      while ((m = INR_AMOUNT_RE.exec(raw)) !== null) {
        const val = parseInrValue(m[1]);
        if (val === null) continue;
        // Skip negative/discount text immediately before the match
        const before = raw.slice(Math.max(0, m.index - 12), m.index);
        if (/[-\u2212]\s*$/.test(before)) continue;

        const score = scoreLabelContext(rowContext);
        candidates.push({ value: val, score, index: index++ });
      }
    }

    if (candidates.length === 0) return null;
    // Highest semantic label priority wins; tie-break by later row (Grand Total sits at bottom)
    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.index - a.index;
    });
    return {
      price: candidates[0].value,
      highConfidence: candidates[0].score >= 70,
    };
  }

  function collectJsonLdProducts() {
    const products = [];
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (const script of scripts) {
      let data;
      try {
        data = JSON.parse(script.textContent || "");
      } catch {
        continue;
      }
      const stack = Array.isArray(data) ? [...data] : [data];
      while (stack.length > 0) {
        const item = stack.shift();
        if (!item || typeof item !== "object") continue;
        const typeVal = item["@type"];
        const isProduct =
          typeVal === "Product" ||
          (Array.isArray(typeVal) && typeVal.includes("Product"));
        if (isProduct) {
          products.push(item);
        }
        if (Array.isArray(item["@graph"])) {
          stack.push(...item["@graph"]);
        }
      }
    }
    return products;
  }

  function extractPriceFromJsonLd(products) {
    for (const product of products) {
      const offers = product.offers;
      const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
      for (const offer of list) {
        if (!offer || typeof offer !== "object") continue;
        const rawPrice = offer.price ?? offer.lowPrice ?? offer.highPrice;
        const val = parseInrValue(rawPrice);
        if (val !== null) return val;
      }
    }
    return null;
  }

  function extractPriceFromMeta() {
    const selectors = [
      'meta[property="product:price:amount"]',
      'meta[property="og:price:amount"]',
      'meta[name="twitter:data1"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const content = cleanText(el?.getAttribute("content"));
      if (!content) continue;
      const withCurrency = extractFirstPriceFromText(content);
      if (withCurrency !== null) return withCurrency;
      if (sel.includes("price:amount")) {
        const num = parseInrValue(content);
        if (num !== null) return num;
      }
    }
    return null;
  }

  function extractVisibleViewportPrice() {
    const maxY = Math.max(window.innerHeight * 0.65, 420);
    const elements = document.querySelectorAll("span, div, p, strong, b, h2, h3");
    let best = null;
    for (const el of elements) {
      if (el.children.length > 2) continue;
      if (el.closest("#khudse-ext-host")) continue;
      const text = cleanText(el.textContent);
      if (text.length === 0 || text.length > 48) continue;
      if (!/(?:₹|rs\.?|inr)/i.test(text)) continue;
      if (SKIP_PRICE_TEXT_RE.test(text)) continue;
      if (isElementHiddenOrStruck(el) || !isVisibleElement(el)) continue;

      const rect = el.getBoundingClientRect();
      if (rect.top < 0 || rect.top > maxY) continue;
      const val = extractFirstPriceFromText(text);
      if (val !== null) {
        const score = scoreLabelContext(getContextTextForNode(el));
        if (!best || score > best.score) {
          best = { price: val, score };
        }
      }
    }
    return best ? best.price : null;
  }

  function stripSiteSuffix(title, hostname) {
    let cleaned = cleanText(title);
    const hostRoot = hostname.replace(/^www\./, "").split(".")[0];
    const parts = cleaned.split(/\s*(?:\||-|\u2022|:)\s*/);
    if (parts.length > 1) {
      const last = parts[parts.length - 1].toLowerCase();
      if (
        last.includes(hostRoot) ||
        /\b(amazon|flipkart|swiggy|zomato|myntra|meesho|nykaa|ajio|blinkit|zepto|instamart|buy online|india)\b/i.test(
          last
        )
      ) {
        parts.pop();
        cleaned = parts.join(" - ").trim();
      }
    }
    return cleaned;
  }

  function truncateItemName(name, hostname) {
    const cleaned = cleanText(name);
    if (!cleaned) {
      return `Order on ${hostname}`;
    }
    return cleaned.length > 90 ? `${cleaned.slice(0, 87).trim()}...` : cleaned;
  }

  function extractItemFromCartContainer(buttonEl, hostname) {
    const scopes = [];
    let cur = buttonEl;
    for (let i = 0; i < 6 && cur; i += 1) {
      scopes.push(cur);
      cur = cur.parentElement;
    }

    for (const scope of scopes) {
      const headingEls = scope.querySelectorAll(
        '[class*="item-name" i], [class*="product-name" i], [class*="product-title" i], [class*="cart-item" i] a, [class*="line-item" i] a, h2, h3, h4'
      );
      const titles = [];
      for (const el of headingEls) {
        if (!isVisibleElement(el)) continue;
        const text = cleanText(el.textContent);
        if (text.length < 3 || text.length > 90) continue;
        if (/(total|subtotal|summary|delivery|address|payment|checkout|coupon|offers)/i.test(text)) {
          continue;
        }
        if (/^(?:₹|rs\.?|inr)\s*[0-9]/i.test(text)) continue;
        if (!titles.includes(text)) titles.push(text);
        if (titles.length >= 4) break;
      }
      if (titles.length === 1) return titles[0];
      if (titles.length > 1) return `Cart order on ${hostname}`;
    }
    return null;
  }

  function getButtonLabel(el) {
    return cleanText(
      el.innerText ||
        el.value ||
        el.getAttribute("aria-label") ||
        el.getAttribute("title") ||
        ""
    );
  }

  function isCheckoutButton(el) {
    if (!el || typeof el.closest !== "function") return null;
    if (el.closest("#khudse-ext-host")) return null;

    const btn = el.closest("button, a, input[type='submit'], [role='button']");
    if (!btn) return null;
    if (btn.closest("#khudse-ext-host")) return null;
    if (btn.disabled || btn.getAttribute("aria-disabled") === "true") return null;

    const text = getButtonLabel(btn);
    if (text.length === 0 || text.length > 60) return null;
    if (NEGATIVE_INTENT_RE.test(text)) return null;
    if (!CHECKOUT_INTENT_RE.test(text)) return null;

    return btn;
  }

  function extractPurchaseContext(buttonEl) {
    const hostname = window.location.hostname.replace(/^www\./, "");
    const urlStr = window.location.href;
    const jsonLdProducts = collectJsonLdProducts();

    let price = 0;
    let priceConfidence = "low";

    // Signal A: Price right inside the clicked button (e.g. "Pay ₹480")
    const btnPrice = extractFirstPriceFromText(getButtonLabel(buttonEl));
    if (btnPrice !== null) {
      price = btnPrice;
      priceConfidence = "high";
    }

    // Signal B: Walk up up to 6 parent containers with semantic total ranking
    if (price === 0) {
      let cur = buttonEl.parentElement;
      for (let depth = 0; depth < 6 && cur; depth += 1) {
        const res = extractPriceFromContainer(cur);
        if (res && res.price > 0) {
          price = res.price;
          priceConfidence = res.highConfidence ? "high" : "medium";
          break;
        }
        cur = cur.parentElement;
      }
    }

    // Signal C: Structured Data (JSON-LD Product)
    if (price === 0) {
      const ldPrice = extractPriceFromJsonLd(jsonLdProducts);
      if (ldPrice !== null) {
        price = ldPrice;
        priceConfidence = "high";
      }
    }

    // Signal D: Meta tags
    if (price === 0) {
      const metaPrice = extractPriceFromMeta();
      if (metaPrice !== null) {
        price = metaPrice;
        priceConfidence = "medium";
      }
    }

    // Signal E: Visible top-viewport price fallback
    if (price === 0) {
      const visPrice = extractVisibleViewportPrice();
      if (visPrice !== null) {
        price = visPrice;
        priceConfidence = "medium";
      }
    }

    // Page-level confidence boost for clear shopping/checkout URLs
    let confidence = priceConfidence;
    if (confidence === "low" && SHOPPING_URL_RE.test(urlStr)) {
      confidence = "medium";
    }

    // Auto-extract item name
    let itemName = null;

    // Signal A: JSON-LD Product name
    if (jsonLdProducts.length > 0) {
      const candidate = cleanText(jsonLdProducts[0].name);
      if (candidate.length >= 2) itemName = candidate;
    }

    // Signal B: Cart item list
    if (!itemName && CART_URL_RE.test(urlStr)) {
      itemName = extractItemFromCartContainer(buttonEl, hostname);
    }

    // Signal C: Visible H1
    if (!itemName) {
      const h1s = document.querySelectorAll("h1");
      const hostRoot = hostname.split(".")[0].toLowerCase();
      for (const h1 of h1s) {
        if (!isVisibleElement(h1)) continue;
        const text = cleanText(h1.textContent);
        if (text.length < 3 || text.length > 90) continue;
        if (text.toLowerCase() === hostRoot) continue;
        itemName = text;
        break;
      }
    }

    // Signal D: og:title or document.title
    if (!itemName) {
      const ogTitle = document
        .querySelector('meta[property="og:title"]')
        ?.getAttribute("content");
      const rawTitle = ogTitle || document.title || "";
      const stripped = stripSiteSuffix(rawTitle, hostname);
      if (stripped.length >= 3) itemName = stripped;
    }

    return {
      item: truncateItemName(itemName, hostname),
      price,
      confidence,
      hostname,
    };
  }

  window.__khudseExtractor = {
    isCheckoutButton,
    extractPurchaseContext,
  };
})();

