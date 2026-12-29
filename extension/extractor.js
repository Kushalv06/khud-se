(() => {
  if (window.__khudseExtractor) return;

  const INR_SYMBOL_RE = /(?:₹|\b(?:rs\.?|inr)(?![a-z]))/i;

  const INR_TOKEN_SRC = "(?:₹|\\b(?:rs\\.?|inr)(?![a-z]))";

  const PRICE_TOKEN_SRC = `${INR_TOKEN_SRC}\\s*[0-9][0-9,]*(?:\\.[0-9]{1,2})?`;

  const CHECKOUT_INTENT_RE =
    /\b(buy now|buy at\s*(?:₹|rs\.?|inr)|buy with|place order|place your order|place cash on delivery order|proceed to buy|proceed to pay|proceed to checkout|continue to buy|continue to pay|continue to payment|continue to checkout|use this payment method|click to pay|tap to pay|slide to pay|swipe to pay|slide to order|pay now|pay using|pay with|pay on delivery|make payment|make a payment|complete order|complete purchase|confirm order|confirm cod order|checkout|order now|pay\s*(?:₹|rs\.?|inr))\b/i;

  const ANCHORED_CHECKOUT_RE =
    /^\s*(buy now|buy at\s*(?:₹|rs\.?|inr)|buy with|place order|place your order|place cash on delivery order|proceed to buy|proceed to pay|proceed to checkout|continue to buy|continue to pay|continue to payment|continue to checkout|use this payment method|click to pay|tap to pay|slide to pay|swipe to pay|slide to order|pay now|pay using|pay with|pay on delivery|make payment|make a payment|complete order|complete purchase|confirm order|confirm cod order|checkout|order now|pay\s*(?:₹|rs\.?|inr))\b/i;

  const TRAILING_CHECKOUT_RE = new RegExp(
    `\\b(?:buy now|place order|place your order|place cash on delivery order|proceed to buy|proceed to pay|proceed to checkout|continue to buy|continue to pay|continue to payment|continue to checkout|click to pay|tap to pay|slide to pay|swipe to pay|slide to order|pay now|make payment|make a payment|complete order|complete purchase|confirm order|confirm cod order|order now|pay\\s*${INR_TOKEN_SRC})(?:\\s*${PRICE_TOKEN_SRC}|\\s*\\(\\d+\\)|\\s*[→»›>]+)*\\s*$`,
    "i"
  );

  const STANDALONE_CART_CTA_RE = /^\s*(continue|proceed)\s*$/i;

  const EMI_BUTTON_RE =
    /\b(buy with\s+(?:no[\s-]*cost\s+)?emi|emi\s+(?:plans?|options?|from))\b/i;

  const COD_INFO_RE =
    /\b(available|unavailable|not available|eligible|eligibility|accepted|supported|know more|learn more|details|policy|options?|info|about)\b/i;

  const ANCHORED_COD_CTA_RE = /^\s*(?:confirm\s+|choose\s+|proceed\s+with\s+)?pay on delivery\b/i;

  const OTHER_STRONG_ACTION_RE =
    /\b(place order|place your order|place cash on delivery order|confirm order|confirm cod order|proceed to buy|proceed to pay|proceed to checkout|continue to buy|continue to pay|continue to payment|continue to checkout|pay now|make payment|make a payment|complete order|complete purchase|buy now|order now)\b/i;

  const PAYMENT_SETTINGS_URL_RE =
    /\/(yourpayments|manage-?payments?|payment-?methods?|saved-?cards?|settings?|profile|account\/pay)/i;

  const CHECKOUT_STEP_URL_RE =
    /\/(cart|viewcart|checkout|bag|basket|buy|spc|payselect|pay|payment|payments)\b/i;

  const STRONG_CHECKOUT_PHRASE_RE =
    /\b(buy now|buy at\s*(?:₹|rs\.?|inr)|buy with|place order|place your order|place cash on delivery order|proceed to buy|proceed to pay|proceed to checkout|continue to buy|continue to pay|continue to payment|continue to checkout|use this payment method|click to pay|tap to pay|slide to pay|swipe to pay|slide to order|pay now|pay using|pay with|pay on delivery|make payment|make a payment|complete order|complete purchase|confirm order|confirm cod order|order now|pay\s*(?:₹|rs\.?|inr))\b/i;

  const ACTIONABLE_CHECKOUT_LABEL_RE = new RegExp(
    `^\\s*(?:(?:go to|view|express|secure|quick|fast|1-click|proceed to|continue to)\\s+|(?:(?:\\(\\d+\\)|\\d+\\s*items?|${PRICE_TOKEN_SRC})[\\s·•|:\\-]+){1,2})?checkout(?:[\\s·•|:\\-]+(?:now|\\(\\d+\\)|\\d+\\s*items?|${PRICE_TOKEN_SRC}))*(?:\\s*[→»›>]+)?\\s*$`,
    "i"
  );

  const WIDE_ROW_LISTING_RE = /\b(stars?|ratings?|reviews?|bought in past|in stock)\b/i;

  const DIGIT_REEL_RE = /^(?:0\s*1\s*2\s*3\s*4\s*5\s*6\s*7\s*8\s*9[\s,]*)+$/;

  const GENERIC_ITEM_TITLE_RE =
    /^(shopping cart|my cart|cart|my bag|bag|checkout|view cart|order summary|basket|place order)$/i;

  const ACCESSIBILITY_BOILERPLATE_RE =
    /\b(keyboard shortcut|product summary presents|skip to main|skip to content|shift\s*\+\s*(?:alt|opt)|add to your order)\b/i;

  const OFFSCREEN_CLASS_NAMES = [
    "a-offscreen",
    "aok-offscreen",
    "sr-only",
    "visually-hidden",
    "screen-reader-text",
  ];

  const SHARED_ROW_CART_RE = /\b(add to cart|add to bag)\b/i;
  const SHARED_ROW_BUY_RE = /\bbuy now\b/i;

  const NEGATIVE_INTENT_RE =
    /\b(cancel|track|help|support|login|log in|sign in|sign up|register|remove|delete|apply coupon|logout|log out|wishlist|save for later|share|edit address)\b/i;

  const INR_AMOUNT_RE =
    /(?:₹|\b(?:rs\.?|inr))(?![a-z])\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)(?![0-9%])/gi;

  const RECURRING_SUFFIX_RE = /^\s*\/\s*(?:m|mo|mon|month|yr|year)\b/i;

  const EMI_OR_ADDON_ROW_RE =
    /\b(buy with emi|emi from|no cost emi|extended warranty|damage protection|protection plan|oneassist|onsitego)\b/i;

  const PRODUCT_URL_RE = /\/(?:dp|gp\/product|p\/itm|product|item)\b/i;

  const PAY_CHECKOUT_BTN_RE =
    /\b(place order|place your order|place cash on delivery order|proceed to pay|proceed to checkout|continue to pay|continue to payment|continue to checkout|use this payment method|click to pay|tap to pay|slide to pay|swipe to pay|slide to order|pay now|pay using|pay on delivery|make payment|make a payment|complete order|complete purchase|confirm order|confirm cod order|checkout|order now|pay\s*(?:₹|rs\.?|inr))\b/i;

  const SKIP_SELF_PRICE_RE =
    /\b(mrp|you save|saved|save\s*(?:₹|rs\.?|inr)|cashback|emi|\/mo|per month|free delivery|orders above|bank offer|on exchange|exchange bonus|up to\s*(?:₹|rs\.?|inr)|instant discount|voucher|coupon|extended warranty|damage protection|protection plan|oneassist|onsitego|apply offers)\b|\/\s*(?:m|mo|mon|month|yr|year)\b/i;

  const INCL_TAX_NOTE_RE =
    /\bincl(?:usive)?\.?\s*(?:of\s*)?(?:all\s*)?(?:(?:gst|taxes?|(?:delivery|handling|platform|packing|convenience)\s*(?:fees?|charges?)|fees?|charges?)(?:\s*(?:,|&|and)\s*)?)+|\bafter\s+(?:wallet|discount|supercoins?|coupon|offers?)\b/gi;

  function sanitizeRowContext(text) {
    return String(text || "").replace(INCL_TAX_NOTE_RE, " ");
  }

  const ROW_NON_PAYABLE_RE =
    /\b(total\s*mrp|\bmrp\b|total\s*discount|\bdiscount\b|total\s*savings?|\bsavings?\b|you\s*sav(?:e|ed|ings?)|wallet|supercoin|delivery\s*(?:fees?|charges?)|handling\s*(?:fees?|charges?)|platform\s*(?:fees?|charges?)|convenience\s*(?:fees?|charges?)|packing\s*(?:fees?|charges?)|surge\s*(?:fees?|charges?)|rain\s*(?:fees?|charges?)|\bgst\b|\btaxes?\b|delivery\s*partner\s*tip|\btip\b)\b/i;

  const PROMO_ROW_PENALTY_RE =
    /\b(bank offer|on exchange|exchange up to|cashback|emi|\/mo|per month|coupon|voucher|instant discount|up to\s*(?:₹|rs\.?|inr)|extended warranty|damage protection|protection plan|oneassist|onsitego|apply offers|mrp|discount|savings?|you\s*sav(?:e|ed|ings?)|wallet|supercoin|delivery\s*(?:fees?|charges?)|handling\s*(?:fees?|charges?)|platform\s*(?:fees?|charges?)|convenience\s*(?:fees?|charges?)|packing\s*(?:fees?|charges?)|surge\s*(?:fees?|charges?)|rain\s*(?:fees?|charges?)|\bgst\b|\btaxes?\b|\btip\b)\b|\/\s*(?:m|mo|mon|month|yr|year)\b/i;

  const SKIP_PRICE_TEXT_RE =
    /\b(mrp|you save|saved|save\s*(?:₹|rs\.?|inr)|discount|off\b|cashback|emi|coupon|original price|was\s*(?:₹|rs\.?|inr)|free delivery above|orders above)\b/i;

  const HIGH_PRIORITY_LABEL_RE =
    /\b(grand total|to pay|amount payable|total payable|net payable|order total|final total|bill total|payable amount|total amount(?!\s*(?:saved|you\s*save|savings?|discount|off))|pay now)\b/i;

  const MED_PRIORITY_LABEL_RE = /\b(total|payable|amount due|you pay)\b/i;

  const LOW_PRIORITY_LABEL_RE = /\b(subtotal|sub total|price|amount|cart total|item total)\b/i;

  const SHOPPING_URL_RE =
    /\/(cart|viewcart|checkout|bag|pay|payment|order|orders|buy|product|dp|p|itm|item|items|basket|gp\/product)\b/i;

  const CART_URL_RE = /\/(?:cart|viewcart|checkout|bag|basket)(?:\/|$)/i;

  const NON_CART_URL_RE =
    /\/(?:order[-_](?:history|tracking|track|details?|status|confirmation|feedback|review|summary)|orders|my-orders|track[-_]order|return|refund)(?:\/|$)/i;

  function getUrlPathname(urlStr) {
    try {
      return new URL(urlStr).pathname || "/";
    } catch {
      return String(urlStr || "").split(/[?#]/)[0];
    }
  }

  function isCartOrCheckoutUrl(urlStr) {
    const pathname = getUrlPathname(urlStr);
    if (NON_CART_URL_RE.test(pathname)) return false;
    if (PRODUCT_URL_RE.test(pathname) || /\/[0-9]{5,}\/buy\/?$/i.test(pathname)) {
      return false;
    }
    return CART_URL_RE.test(pathname);
  }

  const MIN_VALID_INR = 10;
  const MAX_VALID_INR = 5000000;

  function cleanText(raw) {
    return String(raw || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function isDigitReelText(text) {
    const cleaned = cleanText(text);
    if (!cleaned || cleaned.length < 10) return false;
    return DIGIT_REEL_RE.test(cleaned);
  }

  function isInsideDigitReel(node, stopEl) {
    let cur = node && node.nodeType === 1 ? node : node?.parentElement;
    for (let depth = 0; depth < 5 && cur && cur !== stopEl; depth += 1) {
      if (isDigitReelText(cur.textContent)) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  function isGenericItemTitle(text) {
    const cleaned = cleanText(text);
    return (
      !cleaned ||
      GENERIC_ITEM_TITLE_RE.test(cleaned) ||
      ACCESSIBILITY_BOILERPLATE_RE.test(cleaned)
    );
  }

  function hasButtonMetaAttrs(el) {
    if (!el || el.nodeType !== 1) return false;
    return (
      el.hasAttribute("price") ||
      el.hasAttribute("data-price") ||
      el.hasAttribute("text") ||
      el.hasAttribute("productactionbuttontype") ||
      el.hasAttribute("actiontype")
    );
  }

  function isSharedCartBuyRow(el) {
    if (!el || el.nodeType !== 1) return false;
    const raw = cleanText(el.innerText || el.textContent || "");
    if (!raw || raw.length > 500) return false;
    return SHARED_ROW_CART_RE.test(raw) && SHARED_ROW_BUY_RE.test(raw);
  }

  function parseInrValue(numStr) {
    const cleaned = String(numStr || "").replace(/,/g, "");
    const value = Number(cleaned);
    if (!Number.isFinite(value) || value < MIN_VALID_INR || value > MAX_VALID_INR) {
      return null;
    }
    return Math.round(value);
  }

  const AMAZON_MAIN_PRICE_SELECTORS = [
    "#corePriceDisplay_desktop_feature_div .priceToPay",
    "#corePrice_feature_div .apexPriceToPay",
    "#corePrice_feature_div .priceToPay",
    '#corePriceDisplay_desktop_feature_div .a-price:not(.a-text-price):not([data-a-strike="true"])',
    '#corePrice_feature_div .a-price:not(.a-text-price):not([data-a-strike="true"])',
    '#tp_price_block_total_price_ww .a-price:not(.a-text-price):not([data-a-strike="true"])',
  ];

  function isAddonOrWarrantyNode(el) {
    if (!el || el.nodeType !== 1 || typeof el.closest !== "function") return false;
    return Boolean(
      el.closest(
        '.abbListItem, [id^="abb" i], [id*="abbList" i], [id^="mbb" i], [class*="mbb__"], #attach-accessory-pane, #attach-warranty-display, [id*="warranty" i], [id*="protection" i]'
      )
    );
  }

  function isElementHiddenOrStruck(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === "DEL" || tag === "S" || tag === "STRIKE") return true;
    if (
      el.classList?.contains("a-text-price") ||
      el.getAttribute("data-a-strike") === "true" ||
      Boolean(el.closest('.a-text-price, [data-a-strike="true"]'))
    ) {
      return true;
    }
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

  function isVisibleElement(el, opts) {
    if (!el || el.nodeType !== 1) return false;
    const checkAriaHidden = Boolean(opts && opts.checkAriaHidden);
    try {
      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.opacity === "0" ||
        style.clip === "rect(0px, 0px, 0px, 0px)"
      ) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) return false;

      let node = el;
      for (let depth = 0; depth < 5 && node && node !== document.body; depth += 1) {
        if (checkAriaHidden && node.getAttribute("aria-hidden") === "true") {
          return false;
        }
        if (node.id === "pqv-hidden-ingress" || node.id === "pqv-ingress") {
          return false;
        }
        if (node.classList) {
          for (const cls of OFFSCREEN_CLASS_NAMES) {
            if (node.classList.contains(cls)) return false;
          }
        }
        const aStyle = node === el ? style : window.getComputedStyle(node);
        if (
          aStyle.display === "none" ||
          aStyle.visibility === "hidden" ||
          aStyle.opacity === "0" ||
          aStyle.clip === "rect(0px, 0px, 0px, 0px)"
        ) {
          return false;
        }
        if (
          aStyle.display !== "contents" &&
          (aStyle.overflow === "hidden" || aStyle.overflow === "clip")
        ) {
          const aRect = node === el ? rect : node.getBoundingClientRect();
          if (aRect.width <= 2 || aRect.height <= 2) return false;
        }
        node = node.parentElement;
      }
      return true;
    } catch {
      return false;
    }
  }

  function extractFirstPriceFromText(text) {
    INR_AMOUNT_RE.lastIndex = 0;
    let match;
    while ((match = INR_AMOUNT_RE.exec(text)) !== null) {
      const after = text.slice(
        match.index + match[0].length,
        match.index + match[0].length + 12
      );
      if (RECURRING_SUFFIX_RE.test(after)) continue;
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
    const parentHasControl =
      parent &&
      typeof parent.querySelector === "function" &&
      Boolean(parent.querySelector("button, input[type='submit'], [role='button']")) &&
      !(el.closest && el.closest("button, input[type='submit'], [role='button']"));
    const parentText = parent && !parentHasControl ? cleanText(parent.textContent) : "";
    const meta = `${el.className || ""} ${el.id || ""} ${parent?.className || ""} ${parent?.id || ""}`;
    if (parentText.length > 0 && parentText.length <= 160) {
      return `${parentText} | ${meta}`;
    }
    return `${selfText} | ${meta}`;
  }

  function extractPriceFromContainer(container) {
    if (!container) return null;
    const candidates = [];
    const elements = container.querySelectorAll("span, div, p, strong, b, td, li, h2, h3");
    let index = 0;

    for (const el of elements) {
      if (el.closest("#khudse-ext-host")) continue;
      if (isAddonOrWarrantyNode(el)) continue;
      if (el.children.length > 4) continue;
      // Element-level text handles split DOM like <span>₹</span><span>1,499</span>
      const raw = cleanText(el.innerText || el.textContent || "");
      if (raw.length === 0 || raw.length > 36) continue;
      if (isDigitReelText(raw) || isInsideDigitReel(el, container)) continue;
      if (!INR_SYMBOL_RE.test(raw)) continue;
      if (isElementHiddenOrStruck(el)) continue;
      if (
        el.children.length > 0 &&
        typeof el.querySelector === "function" &&
        el.querySelector('del, s, strike, .a-text-price, [data-a-strike="true"]')
      ) {
        continue;
      }
      // Only skip based on this element's OWN short text, never a sibling "62% off" badge
      if (SKIP_SELF_PRICE_RE.test(raw) && !HIGH_PRIORITY_LABEL_RE.test(raw)) {
        continue;
      }

      const rowContext = getContextTextForNode(el);
      const payableRowContext = sanitizeRowContext(rowContext);
      if (
        (EMI_OR_ADDON_ROW_RE.test(rowContext) ||
          ROW_NON_PAYABLE_RE.test(payableRowContext)) &&
        !HIGH_PRIORITY_LABEL_RE.test(rowContext)
      ) {
        continue;
      }
      INR_AMOUNT_RE.lastIndex = 0;
      let m;
      while ((m = INR_AMOUNT_RE.exec(raw)) !== null) {
        const after = raw.slice(m.index + m[0].length, m.index + m[0].length + 12);
        if (RECURRING_SUFFIX_RE.test(after)) continue;
        const val = parseInrValue(m[1]);
        if (val === null) continue;
        const before = raw.slice(0, m.index);
        if (/(?:\u2212\s*|(?:^|[:(,|])\s*-\s*|-)$/.test(before)) continue;
        const escapedDigits = m[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const negRowRe = new RegExp(
          `(?:\\u2212\\s*|(?:^|[:(,|])\\s*-\\s*|-)${INR_TOKEN_SRC}\\s*${escapedDigits}(?![0-9,.])`,
          "i"
        );
        if (negRowRe.test(rowContext)) continue;
        // Guard non-payable sibling amounts inside a high-priority row (e.g. "To Pay ₹450 (You save ₹120)").
        const nonPayableAmtRe = new RegExp(
          `\\b(?:you\\s+sav(?:e|ed|ings?)|sav(?:e|ed|ings?)|total\\s*mrp|mrp|discount|cashback|wallet|supercoin|delivery(?:\\s*(?:fees?|charges?))?|handling\\s*(?:fees?|charges?)|platform\\s*(?:fees?|charges?)|tip)\\s*[:\\-]?\\s*${INR_TOKEN_SRC}\\s*${escapedDigits}(?![0-9,.])`,
          "i"
        );
        if (nonPayableAmtRe.test(payableRowContext)) continue;

        let score = scoreLabelContext(rowContext);
        if (
          PROMO_ROW_PENALTY_RE.test(payableRowContext) &&
          !HIGH_PRIORITY_LABEL_RE.test(rowContext)
        ) {
          score -= 45;
        }
        let fontSizeBoost = 0;
        try {
          const fs = parseFloat(window.getComputedStyle(el).fontSize || "0");
          if (fs >= 18) fontSizeBoost = 15;
        } catch {
          // Ignore computed style failures.
        }
        candidates.push({ value: val, score: score + fontSizeBoost, index: index++ });
      }
    }

    if (candidates.length === 0) return null;
    // Highest semantic label priority (+ large selling price boost) wins; tie-break by later row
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
        const currency = cleanText(
          offer.priceCurrency ?? product.priceCurrency ?? ""
        ).toUpperCase();
        if (
          currency &&
          currency !== "INR" &&
          currency !== "₹" &&
          currency !== "RS"
        ) {
          continue;
        }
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

  function extractProductPageSellingPrice() {
    for (const selector of AMAZON_MAIN_PRICE_SELECTORS) {
      const matches = document.querySelectorAll(selector);
      for (const el of matches) {
        if (el.closest("#khudse-ext-host")) continue;
        if (isAddonOrWarrantyNode(el) || isElementHiddenOrStruck(el)) continue;
        const offscreen = cleanText(el.querySelector(".a-offscreen")?.textContent || "");
        const offscreenVal = extractFirstPriceFromText(offscreen);
        if (offscreenVal !== null) return offscreenVal;
        const fallbackVal = extractFirstPriceFromText(
          cleanText(el.innerText || el.textContent || "")
        );
        if (fallbackVal !== null) return fallbackVal;
      }
    }
    return null;
  }

  function extractProductPageHeroPrice() {
    const elements = document.querySelectorAll("span, div, p, strong, b, h1, h2, h3");
    let best = null;
    for (const el of elements) {
      if (el.children.length > 4) continue;
      if (el.closest("#khudse-ext-host")) continue;
      if (isAddonOrWarrantyNode(el)) continue;
      if (isElementHiddenOrStruck(el) || !isVisibleElement(el)) continue;

      const docTop = el.getBoundingClientRect().top + window.scrollY;
      if (docTop < 0 || docTop > 1600) continue;

      const raw = cleanText(el.innerText || el.textContent || "");
      if (!raw || raw.length > 36) continue;
      if (isDigitReelText(raw) || isInsideDigitReel(el, document.body)) continue;
      if (!INR_SYMBOL_RE.test(raw)) continue;
      if (SKIP_SELF_PRICE_RE.test(raw)) continue;

      const rowContext = getContextTextForNode(el);
      if (EMI_OR_ADDON_ROW_RE.test(rowContext)) continue;

      const val = extractFirstPriceFromText(raw);
      if (val === null) continue;

      let score = 0;
      try {
        const fs = parseFloat(window.getComputedStyle(el).fontSize || "0");
        if (fs >= 28) score += 55;
        else if (fs >= 22) score += 45;
        else if (fs >= 18) score += 25;
        else if (fs >= 16) score += 10;
      } catch {
        // Ignore computed style failures.
      }
      if (/^(?:₹|rs\.?|inr)\s*[0-9,]+(?:\.[0-9]{1,2})?$/i.test(raw)) {
        score += 20;
      }
      if (docTop <= 850) {
        score += 15;
      }
      score += Math.round(scoreLabelContext(rowContext) / 4);
      if (PROMO_ROW_PENALTY_RE.test(sanitizeRowContext(rowContext))) {
        score -= 50;
      }
      if (
        /\b(?:64|128|256|512)\s*gb\b|\b[12]\s*tb\b/i.test(rowContext) &&
        (rowContext.match(new RegExp(INR_TOKEN_SRC, "gi")) || []).length >= 2
      ) {
        score -= 45;
      }

      if (
        !best ||
        score > best.score ||
        (score === best.score && docTop < best.docTop)
      ) {
        best = { price: val, score, docTop };
      }
    }
    return best && best.score >= 55 ? best.price : null;
  }

  function extractVisibleViewportPrice() {
    const maxY = Math.max(window.innerHeight * 0.72, 480);
    const elements = document.querySelectorAll("span, div, p, strong, b, h2, h3");
    let best = null;
    for (const el of elements) {
      if (el.children.length > 4) continue;
      if (el.closest("#khudse-ext-host")) continue;
      if (isAddonOrWarrantyNode(el)) continue;
      const text = cleanText(el.innerText || el.textContent || "");
      if (text.length === 0 || text.length > 36) continue;
      if (isDigitReelText(text) || isInsideDigitReel(el, document.body)) continue;
      if (!INR_SYMBOL_RE.test(text)) continue;
      if (SKIP_SELF_PRICE_RE.test(text) || SKIP_PRICE_TEXT_RE.test(text)) continue;
      if (isElementHiddenOrStruck(el) || !isVisibleElement(el)) continue;

      const rowContext = getContextTextForNode(el);
      if (
        EMI_OR_ADDON_ROW_RE.test(rowContext) &&
        !HIGH_PRIORITY_LABEL_RE.test(rowContext)
      ) {
        continue;
      }

      const rect = el.getBoundingClientRect();
      if (rect.top < 0 || rect.top > maxY) continue;
      const val = extractFirstPriceFromText(text);
      if (val !== null) {
        let score = scoreLabelContext(rowContext);
        try {
          const fs = parseFloat(window.getComputedStyle(el).fontSize || "0");
          if (fs >= 18) score += 25;
          if (fs >= 24) score += 15;
        } catch {
          // Ignore style lookup failure.
        }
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
    if (cleaned.length > 90) {
      if (cleaned.includes(" | ")) {
        const firstSeg = cleaned.split(" | ")[0].trim();
        if (firstSeg.length >= 12 && firstSeg.length <= 90) {
          return firstSeg;
        }
      }
      return `${cleaned.slice(0, 87).trim()}...`;
    }
    return cleaned;
  }

  function extractItemFromCartContainer(buttonEl, hostname) {
    const scopes = [];
    let cur = buttonEl;
    for (let i = 0; i < 6 && cur; i += 1) {
      scopes.push(cur);
      cur = cur.parentElement;
    }

    const collectTitles = (root, selector) => {
      const els = root.querySelectorAll(selector);
      const titles = [];
      for (const el of els) {
        if (el.closest("#khudse-ext-host")) continue;
        if (!isVisibleElement(el)) continue;
        const text = cleanText(el.textContent);
        if (text.length < 3 || text.length > 90) continue;
        if (isGenericItemTitle(text)) continue;
        if (/(total|subtotal|summary|delivery|address|payment|checkout|coupon|offers)/i.test(text)) {
          continue;
        }
        if (/^(?:₹|rs\.?|inr)\s*[0-9]/i.test(text)) continue;
        if (!titles.includes(text)) titles.push(text);
        if (titles.length >= 4) break;
      }
      return titles;
    };

    const headingSelector =
      '[class*="item-name" i], [class*="product-name" i], [class*="product-title" i], [class*="cart-item" i] a, [class*="line-item" i] a, h2, h3, h4';
    const productLinkSelector = 'a[href*="/p/"], a[href*="/dp/"], a[href*="/product"]';

    for (const scope of scopes) {
      const headingTitles = collectTitles(scope, headingSelector);
      if (headingTitles.length === 1) return headingTitles[0];
      if (headingTitles.length > 1) return `Cart order on ${hostname}`;

      const linkTitles = collectTitles(scope, productLinkSelector);
      if (linkTitles.length === 1) return linkTitles[0];
      if (linkTitles.length > 1) return `Cart order on ${hostname}`;
    }

    // Whole-page fallback for SPA cart pages (Flipkart /viewcart, Amazon /cart)
    const pageLinkTitles = collectTitles(document, productLinkSelector);
    if (pageLinkTitles.length === 1) return pageLinkTitles[0];
    if (pageLinkTitles.length > 1) return `Cart order on ${hostname}`;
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

  function getCleanButtonLabel(el) {
    if (!el || el.nodeType !== 1) return "";
    const explicit =
      el.getAttribute("text") ||
      el.getAttribute("aria-label") ||
      el.getAttribute("title") ||
      (typeof el.value === "string" ? el.value : "");
    const cleanedExplicit = cleanText(explicit);
    if (cleanedExplicit) {
      const subtext = cleanText(el.getAttribute("subtext") || "");
      if (subtext && !cleanedExplicit.toLowerCase().includes(subtext.toLowerCase())) {
        return cleanText(`${cleanedExplicit} ${subtext}`);
      }
      return cleanedExplicit;
    }

    const parts = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const val = node.nodeValue || "";
      if (!val || !val.trim()) continue;
      if (isInsideDigitReel(node, el)) continue;
      const parent = node.parentElement;
      if (parent && parent.closest("#khudse-ext-host")) continue;
      if (parent && isElementHiddenOrStruck(parent)) continue;
      parts.push(val);
    }
    const joined = cleanText(parts.join(" "));
    if (joined) return joined;
    return getButtonLabel(el);
  }

  function promoteToAttributedButton(node) {
    if (!node || hasButtonMetaAttrs(node)) return node;
    let baseRect;
    try {
      baseRect = node.getBoundingClientRect();
    } catch {
      return node;
    }
    let parent = node.parentElement;
    for (let up = 0; up < 3 && parent; up += 1) {
      if (parent === document.body || parent === document.documentElement) break;
      if (parent.id === "khudse-ext-host" || isSharedCartBuyRow(parent)) break;
      let pRect;
      try {
        pRect = parent.getBoundingClientRect();
      } catch {
        break;
      }
      const sameBox =
        Math.abs(pRect.width - baseRect.width) <= 8 &&
        Math.abs(pRect.height - baseRect.height) <= 8;
      if (sameBox && hasButtonMetaAttrs(parent)) {
        return parent;
      }
      parent = parent.parentElement;
    }
    return node;
  }

  function matchesCheckoutLabel(text, tagName) {
    if (!text || text.length > 120) return false;
    if (NEGATIVE_INTENT_RE.test(text) || EMI_BUTTON_RE.test(text)) return false;

    const urlStr = window.location.href;
    const pathname = getUrlPathname(urlStr);
    const onCartUrl = isCartOrCheckoutUrl(urlStr);
    if (onCartUrl && STANDALONE_CART_CTA_RE.test(text)) {
      return true;
    }

    if (!CHECKOUT_INTENT_RE.test(text)) return false;

    // Narrow "pay on delivery" so static COD eligibility pills/info badges do not trigger pauses.
    if (/\bpay on delivery\b/i.test(text) && !OTHER_STRONG_ACTION_RE.test(text)) {
      if (COD_INFO_RE.test(text) || !ANCHORED_COD_CTA_RE.test(text)) return false;
    }

    // Narrow "use this payment method" so account/wallet settings pages do not trigger pauses.
    if (
      /\buse this payment method\b/i.test(text) &&
      !OTHER_STRONG_ACTION_RE.test(text) &&
      (PAYMENT_SETTINGS_URL_RE.test(pathname) ||
        (!onCartUrl && !CHECKOUT_STEP_URL_RE.test(pathname)))
    ) {
      return false;
    }

    // Guard bare "checkout" inside marketing/navigation links so promo banners do not hijack clicks.
    if (!STRONG_CHECKOUT_PHRASE_RE.test(text)) {
      if (onCartUrl) return true;
      if (ACTIONABLE_CHECKOUT_LABEL_RE.test(text)) return true;
      return false;
    }
    return true;
  }

  function isWideStickyCheckoutLabel(label, onCartUrl) {
    if (!label || label.length > 85) return false;
    if (WIDE_ROW_LISTING_RE.test(label)) return false;
    return (
      ANCHORED_CHECKOUT_RE.test(label) ||
      TRAILING_CHECKOUT_RE.test(label) ||
      ACTIONABLE_CHECKOUT_LABEL_RE.test(label) ||
      (onCartUrl && STANDALONE_CART_CTA_RE.test(label))
    );
  }

  function isCheckoutButton(el) {
    if (!el || typeof el.closest !== "function") return null;
    if (el.closest("#khudse-ext-host")) return null;

    // 1. Standard semantic button / link / role="button"
    const semantic = el.closest(
      "button, a, input[type='submit'], input[type='button'], [role='button']"
    );
    if (semantic && !semantic.closest("#khudse-ext-host")) {
      if (!semantic.disabled && semantic.getAttribute("aria-disabled") !== "true") {
        const text = getCleanButtonLabel(semantic);
        if (matchesCheckoutLabel(text, String(semantic.tagName || "").toUpperCase())) {
          return promoteToAttributedButton(semantic);
        }
      }
    }

    // 2. Fallback for styled <div> / <span> React & React Native Web buttons
    // (Flipkart, Meesho, Swiggy, Zomato, Blinkit)
    const maxBtnWidth = Math.max(440, (Number(window.innerWidth) || 0) * 0.96);
    let node = el.nodeType === 1 ? el : el.parentElement;
    for (let depth = 0; depth < 12 && node; depth += 1) {
      if (node === document.body || node === document.documentElement) break;
      if (node.id === "khudse-ext-host" || node.closest("#khudse-ext-host")) break;
      if (node.disabled || node.getAttribute("aria-disabled") === "true") break;

      let rect;
      try {
        rect = node.getBoundingClientRect();
      } catch {
        node = node.parentElement;
        continue;
      }

      if (
        rect.width < 48 ||
        rect.width > maxBtnWidth ||
        rect.height < 22 ||
        rect.height > 100
      ) {
        node = node.parentElement;
        continue;
      }

      // Shared-row safety guard: never match a container holding both "Add to cart" and "Buy now"
      if (isSharedCartBuyRow(node)) break;

      const label = getCleanButtonLabel(node);
      if (label && label.length <= 120) {
        let cursor = "";
        try {
          cursor = window.getComputedStyle(node).cursor || "";
        } catch {
          cursor = "";
        }
        const role = node.getAttribute("role");
        const isInteractive =
          cursor === "pointer" ||
          node.tabIndex >= 0 ||
          typeof node.onclick === "function" ||
          node.hasAttribute("aria-label") ||
          node.hasAttribute("productactionbuttontype") ||
          node.hasAttribute("actiontype");

        if (
          isInteractive &&
          matchesCheckoutLabel(label, String(node.tagName || "").toUpperCase()) &&
          (rect.width <= 440 ||
            isWideStickyCheckoutLabel(label, isCartOrCheckoutUrl(window.location.href)))
        ) {
          return promoteToAttributedButton(node);
        }

        // Plain React Native Web <div> (cursor: "auto", no role)
        if (!role && cursor === "auto" && !EMI_BUTTON_RE.test(label) && !NEGATIVE_INTENT_RE.test(label)) {
          const baseLabel = label
            .replace(/\s*(?:at\s*|a\s*t\s*)?(?:₹|\b(?:rs\.?|inr)(?![a-z]))\s*[0-9,.\s]*$/i, "")
            .trim();
          if (
            baseLabel.length > 0 &&
            baseLabel.length <= 28 &&
            (ANCHORED_CHECKOUT_RE.test(baseLabel) ||
              (isCartOrCheckoutUrl(window.location.href) &&
                STANDALONE_CART_CTA_RE.test(baseLabel)))
          ) {
            return promoteToAttributedButton(node);
          }
        }
      }

      node = node.parentElement;
    }

    return null;
  }

  function extractPriceFromButtonAttrs(buttonEl) {
    let cur = buttonEl;
    let baseRect = null;
    try {
      baseRect = buttonEl.getBoundingClientRect();
    } catch {
      baseRect = null;
    }
    const rawBtnLabel = getCleanButtonLabel(buttonEl);
    const labelIsPromo =
      (SKIP_SELF_PRICE_RE.test(rawBtnLabel) || SKIP_PRICE_TEXT_RE.test(rawBtnLabel)) &&
      !HIGH_PRIORITY_LABEL_RE.test(rawBtnLabel);
    const ownLabelPrice = labelIsPromo ? null : extractFirstPriceFromText(rawBtnLabel);
    for (let depth = 0; depth < 3 && cur; depth += 1) {
      if (cur === document.body || cur === document.documentElement) break;
      if (depth > 0 && baseRect) {
        try {
          const pRect = cur.getBoundingClientRect();
          const sameBox =
            Math.abs(pRect.width - baseRect.width) <= 8 &&
            Math.abs(pRect.height - baseRect.height) <= 8;
          if (!sameBox) break;
        } catch {
          break;
        }
      }
      const subtext = cur.getAttribute("subtext") || "";
      const subIsPromo =
        (SKIP_SELF_PRICE_RE.test(subtext) || SKIP_PRICE_TEXT_RE.test(subtext)) &&
        !HIGH_PRIORITY_LABEL_RE.test(subtext);
      const subVal = subtext && !subIsPromo ? extractFirstPriceFromText(subtext) : null;
      const siblingRupeePrice = subVal ?? ownLabelPrice;
      const rawPriceAttr =
        cur.getAttribute("price") || cur.getAttribute("data-price") || "";
      if (rawPriceAttr) {
        const attrVal = parseInrValue(rawPriceAttr);
        if (attrVal !== null) {
          // Guard against paise-scale inflation (e.g. data-price="99900" next to "₹999").
          if (
            siblingRupeePrice !== null &&
            attrVal >= siblingRupeePrice * 50 &&
            attrVal <= siblingRupeePrice * 120
          ) {
            return siblingRupeePrice;
          }
          return attrVal;
        }
      }
      if (subVal !== null) return subVal;
      cur = cur.parentElement;
    }
    return null;
  }

  function extractPurchaseContext(buttonEl) {
    const hostname = window.location.hostname.replace(/^www\./, "");
    const urlStr = window.location.href;
    const jsonLdProducts = collectJsonLdProducts();

    const btnLabel = getCleanButtonLabel(buttonEl);
    const isCartOrPayFlow =
      isCartOrCheckoutUrl(urlStr) || PAY_CHECKOUT_BTN_RE.test(btnLabel);
    const isProductPage =
      !isCartOrPayFlow &&
      (PRODUCT_URL_RE.test(urlStr) ||
        Boolean(
          document.querySelector(
            "#productTitle, #corePriceDisplay_desktop_feature_div"
          )
        ));

    let price = 0;
    let priceConfidence = "low";
    let domRes = null;

    if (isProductPage) {
      // 1. Explicit Amazon product-page selling price
      const productSellingPrice = extractProductPageSellingPrice();
      if (productSellingPrice !== null) {
        price = productSellingPrice;
        priceConfidence = "high";
      }

      // 2. Structured Data (JSON-LD Product)
      if (price === 0) {
        const ldPrice = extractPriceFromJsonLd(jsonLdProducts);
        if (ldPrice !== null) {
          price = ldPrice;
          priceConfidence = "high";
        }
      }

      // 3. Meta tags
      if (price === 0) {
        const metaPrice = extractPriceFromMeta();
        if (metaPrice !== null) {
          price = metaPrice;
          priceConfidence = "medium";
        }
      }

      // 4. Flipkart & non-JSON-LD hero selling price
      if (price === 0) {
        const heroPrice = extractProductPageHeroPrice();
        if (heroPrice !== null) {
          price = heroPrice;
          priceConfidence = "high";
        }
      }

      // 5. Fallback chain if still 0
      if (price === 0) {
        const attrPrice = extractPriceFromButtonAttrs(buttonEl);
        if (attrPrice !== null) {
          price = attrPrice;
          priceConfidence = "high";
        }
      }
      if (price === 0) {
        const btnPrice = extractFirstPriceFromText(btnLabel);
        if (btnPrice !== null) {
          price = btnPrice;
          priceConfidence = "high";
        }
      }
      if (price === 0) {
        let cur = buttonEl.parentElement;
        for (let depth = 0; depth < 8 && cur; depth += 1) {
          const res = extractPriceFromContainer(cur);
          if (res && res.price > 0) {
            domRes = res;
            if (res.highConfidence) {
              price = res.price;
              priceConfidence = "high";
            }
            break;
          }
          cur = cur.parentElement;
        }
      }
      if (price === 0 && domRes && domRes.price > 0) {
        price = domRes.price;
        priceConfidence = "medium";
      }
      if (price === 0) {
        const visPrice = extractVisibleViewportPrice();
        if (visPrice !== null) {
          price = visPrice;
          priceConfidence = "medium";
        }
      }
    } else {
      // Cart / Checkout flows keep the existing cart-first order untouched.
      // Signal 0: Explicit price / data-price / subtext attributes on button (or same-size parent)
      const attrPrice = extractPriceFromButtonAttrs(buttonEl);
      if (attrPrice !== null) {
        price = attrPrice;
        priceConfidence = "high";
      }

      // Signal A: Price right inside the clicked button (e.g. "Pay ₹480")
      if (price === 0) {
        const btnPrice = extractFirstPriceFromText(btnLabel);
        if (btnPrice !== null) {
          price = btnPrice;
          priceConfidence = "high";
        }
      }

      // Signal B: Walk up up to 8 parent containers with semantic total ranking.
      if (price === 0) {
        let cur = buttonEl.parentElement;
        for (let depth = 0; depth < 8 && cur; depth += 1) {
          const res = extractPriceFromContainer(cur);
          if (res && res.price > 0) {
            domRes = res;
            if (res.highConfidence) {
              price = res.price;
              priceConfidence = "high";
            }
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

      // Fallback to medium-confidence Signal B DOM container result
      if (price === 0 && domRes && domRes.price > 0) {
        price = domRes.price;
        priceConfidence = "medium";
      }

      // Signal E: Visible top-viewport price fallback
      if (price === 0) {
        const visPrice = extractVisibleViewportPrice();
        if (visPrice !== null) {
          price = visPrice;
          priceConfidence = "medium";
        }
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
      if (candidate.length >= 2 && !isGenericItemTitle(candidate)) itemName = candidate;
    }

    // Signal B: Cart item list
    if (!itemName && isCartOrCheckoutUrl(urlStr)) {
      const cartItem = extractItemFromCartContainer(buttonEl, hostname);
      if (cartItem && !isGenericItemTitle(cartItem)) itemName = cartItem;
    }

    // Signal B2: Explicit product title selectors on product pages (before generic H1 scan)
    if (!itemName && !isCartOrCheckoutUrl(urlStr)) {
      const explicitTitleEls = document.querySelectorAll(
        '#productTitle, #titleSection h1#title, #ebooksProductTitle, [data-testid="product-title"]'
      );
      for (const el of explicitTitleEls) {
        if (!isVisibleElement(el, { checkAriaHidden: true })) continue;
        const text = cleanText(el.innerText || el.textContent);
        if (text.length >= 3 && text.length <= 350 && !isGenericItemTitle(text)) {
          itemName = text;
          break;
        }
      }
    }

    // Signal C: Best-candidate visible H1 scorer
    if (!itemName) {
      const h1s = document.querySelectorAll("h1");
      const hostRoot = hostname.split(".")[0].toLowerCase();
      let bestHeading = null;
      for (const h1 of h1s) {
        if (!isVisibleElement(h1, { checkAriaHidden: true })) continue;
        if (h1.closest("#khudse-ext-host, #pqv-hidden-ingress")) continue;
        const text = cleanText(h1.innerText || h1.textContent);
        if (text.length < 3 || text.length > 350) continue;
        if (text.toLowerCase() === hostRoot) continue;
        if (isGenericItemTitle(text)) continue;

        let score = 14;
        try {
          const fs = parseFloat(window.getComputedStyle(h1).fontSize || "14");
          if (Number.isFinite(fs)) score = fs;
        } catch {
          score = 14;
        }
        if (h1.id === "title" || h1.closest("#titleSection")) {
          score += 20;
        }
        try {
          const rect = h1.getBoundingClientRect();
          if (rect.top >= 0 && rect.top <= 650) {
            score += 10;
          }
        } catch {
          // Ignore rect lookup failure.
        }
        if (!bestHeading || score > bestHeading.score) {
          bestHeading = { text, score };
        }
      }
      if (bestHeading) {
        itemName = bestHeading.text;
      }
    }

    // Signal D: og:title or document.title
    if (!itemName) {
      const ogTitle = document
        .querySelector('meta[property="og:title"]')
        ?.getAttribute("content");
      const rawTitle = ogTitle || document.title || "";
      const stripped = stripSiteSuffix(rawTitle, hostname);
      if (stripped.length >= 3 && !isGenericItemTitle(stripped)) itemName = stripped;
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

