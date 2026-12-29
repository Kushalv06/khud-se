import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const extDir = path.resolve(__dirname, "..");
const extractorSrc = fs.readFileSync(path.join(extDir, "extractor.js"), "utf8");

function selectorMatches(el, selector) {
  if (!el || el.nodeType !== 1) return false;
  return selector
    .split(",")
    .map((s) => s.trim())
    .some((s) => {
      if (!s) return false;
      if (s === '[id^="abb" i]') return /^abb/i.test(el.id);
      if (s === '[id*="abbList" i]') return /abbList/i.test(el.id);
      if (s === '[id^="mbb" i]') return /^mbb/i.test(el.id);
      if (s === '[class*="mbb__"]') return String(el.className || "").includes("mbb__");
      if (s === '[id*="warranty" i]') return /warranty/i.test(el.id);
      if (s === '[id*="protection" i]') return /protection/i.test(el.id);
      if (s.includes(" ")) {
        const parts = s.split(/\s+/);
        const tail = parts.pop();
        if (!selectorMatches(el, tail)) return false;
        let p = el.parentElement;
        while (p) {
          if (selectorMatches(p, parts.join(" "))) return true;
          p = p.parentElement;
        }
        return false;
      }
      if (s === "input[type='submit']") return el.tagName === "INPUT" && el.getAttribute("type") === "submit";
      if (s === "input[type='button']") return el.tagName === "INPUT" && el.getAttribute("type") === "button";
      if (s === "[role='button']") return el.getAttribute("role") === "button";
      if (s === '[data-a-strike="true"]') return el.getAttribute("data-a-strike") === "true";
      if (s === '[data-testid="product-title"]') return el.getAttribute("data-testid") === "product-title";
      if (s.startsWith("#")) return el.id === s.slice(1);
      if (s.startsWith(".")) return Boolean(el.classList?.contains(s.slice(1)));
      if (s.includes("#")) {
        const [tag, id] = s.split("#");
        return el.tagName === tag.toUpperCase() && el.id === id;
      }
      if (s.includes(".")) {
        const [tag, cls] = s.split(".");
        return el.tagName === tag.toUpperCase() && Boolean(el.classList?.contains(cls));
      }
      return s.toUpperCase() === el.tagName;
    });
}

function makeMockElement({
  tagName = "DIV",
  id = "",
  className = "",
  textContent,
  innerText,
  attrs = {},
  children = [],
  style = {},
  rect = { top: 120, left: 40, width: 180, height: 44 },
  queryMap = {},
  parentElement = null,
} = {}) {
  const classSet = new Set(className.split(/\s+/).filter(Boolean));
  const hasExplicitText = textContent !== undefined;
  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    id,
    className,
    classList: {
      contains: (cls) => classSet.has(cls),
    },
    children,
    parentElement,
    disabled: false,
    tabIndex: 0,
    onclick: null,
    _style: {
      display: "block",
      visibility: "visible",
      opacity: "1",
      clip: "auto",
      overflow: "visible",
      textDecorationLine: "none",
      textDecoration: "none",
      fontSize: "16px",
      cursor: "pointer",
      ...style,
    },
    get textContent() {
      if (hasExplicitText) return textContent;
      return this.children
        .map((c) => (typeof c === "string" ? c : c.textContent))
        .join(" ");
    },
    get innerText() {
      if (innerText !== undefined) return innerText;
      return this.textContent;
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
    hasAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name);
    },
    getBoundingClientRect() {
      return { ...rect };
    },
    closest(selector) {
      let cur = el;
      while (cur) {
        if (selectorMatches(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(selector) {
      const list = el.querySelectorAll(selector);
      return list.length > 0 ? list[0] : null;
    },
    querySelectorAll(selector) {
      if (Object.prototype.hasOwnProperty.call(queryMap, selector)) {
        return queryMap[selector];
      }
      const out = [];
      const walk = (node) => {
        for (const child of node.children || []) {
          if (child && child.nodeType === 1) {
            if (selectorMatches(child, selector)) out.push(child);
            walk(child);
          }
        }
      };
      walk(el);
      return out;
    },
  };
  for (const child of children) {
    if (child && typeof child === "object" && !child.parentElement) {
      child.parentElement = el;
    }
  }
  return el;
}

function loadExtractor({
  url,
  documentQueryMap = {},
  bodyChildren = [],
  innerWidth = 1440,
  title = "",
}) {
  const parsed = new URL(url);
  const body = makeMockElement({
    tagName: "BODY",
    children: bodyChildren,
    queryMap: documentQueryMap,
  });
  const doc = {
    body,
    documentElement: makeMockElement({ tagName: "HTML", children: [body] }),
    title,
    querySelector(sel) {
      const list = doc.querySelectorAll(sel);
      return list.length > 0 ? list[0] : null;
    },
    querySelectorAll(sel) {
      if (Object.prototype.hasOwnProperty.call(documentQueryMap, sel)) {
        return documentQueryMap[sel];
      }
      return body.querySelectorAll(sel);
    },
    createTreeWalker(root) {
      const nodes = [];
      const collect = (node) => {
        if (!node || node.nodeType !== 1) return;
        if ((node.children || []).length === 0) {
          const val = node.textContent;
          if (val) nodes.push({ nodeValue: val, parentElement: node });
          return;
        }
        for (const child of node.children) {
          if (typeof child === "string") {
            nodes.push({ nodeValue: child, parentElement: node });
          } else {
            collect(child);
          }
        }
      };
      collect(root);
      let idx = 0;
      return {
        nextNode() {
          return idx < nodes.length ? nodes[idx++] : null;
        },
      };
    },
  };
  const win = {
    location: {
      href: parsed.href,
      hostname: parsed.hostname,
      pathname: parsed.pathname,
    },
    scrollY: 0,
    innerHeight: 900,
    innerWidth,
    getComputedStyle(el) {
      return (
        el?._style ?? {
          display: "block",
          visibility: "visible",
          opacity: "1",
          clip: "auto",
          overflow: "visible",
          textDecorationLine: "none",
          textDecoration: "none",
          fontSize: "16px",
          cursor: "pointer",
        }
      );
    },
  };
  const context = vm.createContext({
    window: win,
    document: doc,
    NodeFilter: { SHOW_TEXT: 4 },
    URL,
    console,
  });
  win.window = win;
  vm.runInContext(extractorSrc, context, { filename: "extractor.js" });
  return win.__khudseExtractor;
}

test("all extension/*.js files pass node --check syntax validation", () => {
  const scripts = [
    "background.js",
    "content.js",
    "extractor.js",
    "popup.js",
    "sync-token.js",
    "pcm-processor.js",
  ];
  for (const file of scripts) {
    execFileSync(process.execPath, ["--check", path.join(extDir, file)], {
      stdio: "pipe",
    });
  }
});

test("manifest.json is valid MV3 and every referenced file exists", () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(extDir, "manifest.json"), "utf8")
  );
  assert.equal(manifest.manifest_version, 3);
  assert.ok(Array.isArray(manifest.permissions));
  assert.ok(manifest.permissions.includes("storage"));
  assert.ok(manifest.permissions.includes("tabs"));
  assert.ok(fs.existsSync(path.join(extDir, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(extDir, manifest.action.default_popup)));
  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(
      fs.existsSync(path.join(extDir, String(iconPath))),
      `Missing icon: ${iconPath}`
    );
  }
  for (const cs of manifest.content_scripts) {
    for (const jsFile of cs.js) {
      assert.ok(
        fs.existsSync(path.join(extDir, jsFile)),
        `Missing content script: ${jsFile}`
      );
    }
  }
});

test("Flipkart EMI '/m' string is rejected while hero price ₹1,64,900 is extracted", () => {
  const emiNode = makeMockElement({
    tagName: "DIV",
    textContent: "Buy with EMI From ₹27,483/m",
    style: { fontSize: "24px" },
    rect: { top: 260, left: 400, width: 280, height: 32 },
  });
  const heroPriceNode = makeMockElement({
    tagName: "DIV",
    textContent: "₹1,64,900",
    style: { fontSize: "28px" },
    rect: { top: 180, left: 400, width: 180, height: 38 },
  });
  const buyBtn = makeMockElement({
    tagName: "BUTTON",
    textContent: "Buy Now",
    attrs: { "aria-label": "Buy Now" },
  });
  const titleEl = makeMockElement({
    tagName: "H1",
    textContent: "Apple iPhone 16 Pro Max 256 GB",
    style: { fontSize: "20px" },
    rect: { top: 120, left: 400, width: 420, height: 36 },
  });

  const extractor = loadExtractor({
    url: "https://www.flipkart.com/apple-iphone/p/itm123456",
    documentQueryMap: {
      "span, div, p, strong, b, h1, h2, h3": [emiNode, heroPriceNode],
      "span, div, p, strong, b, h2, h3": [emiNode, heroPriceNode],
      h1: [titleEl],
    },
  });

  const ctx = extractor.extractPurchaseContext(buyBtn);
  assert.equal(ctx.price, 164900);
});

test("Amazon protection plan ₹98 is rejected by warranty filter while selling price ₹959 is extracted", () => {
  const realPriceRow = makeMockElement({
    tagName: "DIV",
    children: [
      makeMockElement({ tagName: "SPAN", textContent: "Subtotal" }),
      makeMockElement({ tagName: "SPAN", textContent: "₹959.00" }),
    ],
  });
  const warrantyNode = makeMockElement({
    tagName: "DIV",
    id: "custom-warranty-plan",
    children: [
      makeMockElement({ tagName: "SPAN", textContent: "Grand Total" }),
      makeMockElement({ tagName: "SPAN", textContent: "₹98.00" }),
    ],
  });
  const buyBtn = makeMockElement({
    tagName: "INPUT",
    attrs: { type: "submit", value: "Place Order", "aria-label": "Place Order" },
  });
  const card = makeMockElement({
    tagName: "DIV",
    children: [realPriceRow, warrantyNode, buyBtn],
  });

  const extractor = loadExtractor({
    url: "https://www.amazon.in/cart",
    bodyChildren: [card],
  });

  const ctx = extractor.extractPurchaseContext(buyBtn);
  assert.equal(ctx.price, 959);
});

test("Amazon accessibility h1#pqv-ingress boilerplate is rejected by h1 scorer", () => {
  const badH1 = makeMockElement({
    tagName: "H1",
    id: "pqv-ingress",
    textContent:
      "Product summary presents key product information Keyboard shortcut shift + alt + opt + D",
    style: { fontSize: "30px" },
    rect: { top: 80, left: 0, width: 300, height: 40 },
  });
  const realH1 = makeMockElement({
    tagName: "H1",
    id: "title",
    textContent: "Ceramic Pour-Over Coffee Dripper",
    style: { fontSize: "20px" },
    rect: { top: 140, left: 420, width: 380, height: 40 },
  });
  const buyBtn = makeMockElement({
    tagName: "BUTTON",
    textContent: "Buy Now",
    attrs: { "aria-label": "Buy Now" },
  });

  const extractor = loadExtractor({
    url: "https://www.amazon.in/dp/B0COFF9999",
    bodyChildren: [badH1, realH1, buyBtn],
  });

  const ctx = extractor.extractPurchaseContext(buyBtn);
  assert.equal(ctx.item, "Ceramic Pour-Over Coffee Dripper");
});

test("English plurals ending in rs followed by numbers never parse as rupees", () => {
  const badTexts = [
    "Total Offers 25",
    "Total Orders 15",
    "Trousers 32",
    "Hours 24",
    "Customers 5000",
  ];
  for (const text of badTexts) {
    const btn = makeMockElement({ tagName: "BUTTON", textContent: "Checkout" });
    const row = makeMockElement({
      tagName: "DIV",
      children: [makeMockElement({ tagName: "SPAN", textContent: text })],
    });
    const wrap = makeMockElement({ tagName: "DIV", children: [row, btn] });
    const extractor = loadExtractor({
      url: "https://www.myntra.com/checkout/cart",
      bodyChildren: [wrap],
    });
    const ctx = extractor.extractPurchaseContext(btn);
    assert.equal(ctx.price, 0, `Expected 0 for "${text}", got ${ctx.price}`);
  }

  for (const [label, expected] of [
    ["Pay Rs. 499", 499],
    ["Pay INR 1,249", 1249],
    ["Pay ₹1,24,999.50", 125000],
  ]) {
    const btn = makeMockElement({ tagName: "BUTTON", textContent: label });
    const extractor = loadExtractor({
      url: "https://www.flipkart.com/checkout/init",
      bodyChildren: [btn],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, expected);
  }
});

test("To Pay - ₹450 is kept and -₹1000 discount does not wipe out real ₹100 payable", () => {
  {
    const btn = makeMockElement({ tagName: "BUTTON", textContent: "Place Order" });
    const bill = makeMockElement({
      tagName: "DIV",
      children: [
        makeMockElement({
          tagName: "DIV",
          children: [
            makeMockElement({ tagName: "SPAN", textContent: "Item Total" }),
            makeMockElement({ tagName: "SPAN", textContent: "₹380" }),
          ],
        }),
        makeMockElement({
          tagName: "DIV",
          children: [makeMockElement({ tagName: "SPAN", textContent: "To Pay - ₹450" })],
        }),
        btn,
      ],
    });
    const extractor = loadExtractor({
      url: "https://www.zeptonow.com/checkout",
      bodyChildren: [bill],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, 450);
  }

  {
    const btn = makeMockElement({ tagName: "BUTTON", textContent: "Place Order" });
    const bill = makeMockElement({
      tagName: "DIV",
      children: [
        makeMockElement({
          tagName: "DIV",
          children: [
            makeMockElement({ tagName: "SPAN", textContent: "Item Total" }),
            makeMockElement({ tagName: "SPAN", textContent: "₹1,100" }),
          ],
        }),
        makeMockElement({
          tagName: "DIV",
          children: [
            makeMockElement({ tagName: "SPAN", textContent: "To Pay" }),
            makeMockElement({ tagName: "SPAN", textContent: "₹100" }),
            makeMockElement({ tagName: "SPAN", textContent: "Discount -₹1000" }),
          ],
        }),
        btn,
      ],
    });
    const extractor = loadExtractor({
      url: "https://www.ajio.com/cart",
      bodyChildren: [bill],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, 100);
  }
});

test("Compact two-column bill guards against savings, charges, button leak, and struck MRP", () => {
  // Total (incl. delivery fee) beats Item Total
  {
    const btn = makeMockElement({ tagName: "BUTTON", textContent: "Place Order" });
    const bill = makeMockElement({
      tagName: "DIV",
      children: [
        makeMockElement({
          tagName: "DIV",
          textContent:
            "Free delivery unlocked on this order because you have a membership plan and valid coupon applied for your address today. Enjoy savings!",
        }),
        makeMockElement({
          tagName: "DIV",
          children: [
            makeMockElement({ tagName: "SPAN", textContent: "Item Total" }),
            makeMockElement({ tagName: "SPAN", textContent: "₹380" }),
          ],
        }),
        makeMockElement({
          tagName: "DIV",
          children: [
            makeMockElement({ tagName: "SPAN", textContent: "Total (incl. delivery fee)" }),
            makeMockElement({ tagName: "SPAN", textContent: "₹420" }),
          ],
        }),
        btn,
      ],
    });
    const extractor = loadExtractor({
      url: "https://www.swiggy.com/checkout",
      bodyChildren: [bill],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, 420);
  }

  // Delivery Charges (plural) does not beat nested To Pay
  {
    const btn = makeMockElement({ tagName: "BUTTON", textContent: "Place Order" });
    const bill = makeMockElement({
      tagName: "DIV",
      children: [
        makeMockElement({
          tagName: "DIV",
          children: [
            makeMockElement({
              tagName: "DIV",
              children: [
                makeMockElement({
                  tagName: "SPAN",
                  textContent: "To Pay (Incl. of all taxes and charges)",
                }),
              ],
            }),
            makeMockElement({
              tagName: "DIV",
              children: [makeMockElement({ tagName: "SPAN", textContent: "₹450" })],
            }),
          ],
        }),
        makeMockElement({
          tagName: "DIV",
          children: [
            makeMockElement({ tagName: "SPAN", textContent: "Delivery Charges" }),
            makeMockElement({ tagName: "SPAN", textContent: "₹40" }),
          ],
        }),
        btn,
      ],
    });
    const extractor = loadExtractor({
      url: "https://www.nykaa.com/checkout",
      bodyChildren: [bill],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, 450);
  }

  // Total Amount Saved ₹500 does not beat You Pay ₹1,200
  {
    const btn = makeMockElement({ tagName: "BUTTON", textContent: "Proceed to Pay" });
    const bill = makeMockElement({
      tagName: "DIV",
      children: [
        makeMockElement({
          tagName: "DIV",
          children: [
            makeMockElement({ tagName: "SPAN", textContent: "You Pay" }),
            makeMockElement({ tagName: "SPAN", textContent: "₹1,200" }),
          ],
        }),
        makeMockElement({
          tagName: "DIV",
          children: [
            makeMockElement({ tagName: "SPAN", textContent: "Total Amount Saved" }),
            makeMockElement({ tagName: "SPAN", textContent: "₹500" }),
          ],
        }),
        btn,
      ],
    });
    const extractor = loadExtractor({
      url: "https://www.myntra.com/checkout/cart",
      bodyChildren: [bill],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, 1200);
  }

  // To Pay ₹450 (You save ₹120) picks ₹450
  {
    const btn = makeMockElement({ tagName: "BUTTON", textContent: "Place Order" });
    const row = makeMockElement({
      tagName: "DIV",
      children: [
        makeMockElement({ tagName: "SPAN", textContent: "To Pay" }),
        makeMockElement({ tagName: "SPAN", textContent: "₹450" }),
        makeMockElement({ tagName: "SPAN", textContent: "(You save ₹120)" }),
      ],
    });
    const wrap = makeMockElement({ tagName: "DIV", children: [row, btn] });
    const extractor = loadExtractor({
      url: "https://blinkit.com/checkout",
      bodyChildren: [wrap],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, 450);
  }

  // Compact box with MRP, discount, To Pay, and delivery extracts ₹749
  {
    const btn = makeMockElement({ tagName: "BUTTON", textContent: "Place Order" });
    const box = makeMockElement({
      tagName: "DIV",
      children: [
        makeMockElement({ tagName: "SPAN", textContent: "Total MRP" }),
        makeMockElement({ tagName: "SPAN", textContent: "₹999" }),
        makeMockElement({ tagName: "SPAN", textContent: "Discount -₹300" }),
        makeMockElement({ tagName: "SPAN", textContent: "To Pay" }),
        makeMockElement({ tagName: "SPAN", textContent: "₹749" }),
        makeMockElement({ tagName: "SPAN", textContent: "Delivery" }),
        makeMockElement({ tagName: "SPAN", textContent: "₹50" }),
      ],
    });
    const wrap = makeMockElement({ tagName: "DIV", children: [box, btn] });
    const extractor = loadExtractor({
      url: "https://www.zeptonow.com/checkout",
      bodyChildren: [wrap],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, 749);
  }

  // Wrapper holding ₹450 then struck <del>₹599</del> extracts ₹450
  {
    const btn = makeMockElement({ tagName: "BUTTON", textContent: "Place Order" });
    const bill = makeMockElement({
      tagName: "DIV",
      children: [
        makeMockElement({
          tagName: "DIV",
          children: [
            makeMockElement({ tagName: "SPAN", textContent: "To Pay" }),
            makeMockElement({
              tagName: "DIV",
              children: [
                makeMockElement({ tagName: "SPAN", textContent: "₹450" }),
                makeMockElement({ tagName: "DEL", textContent: "₹599" }),
              ],
            }),
          ],
        }),
        btn,
      ],
    });
    const extractor = loadExtractor({
      url: "https://www.swiggy.com/checkout",
      bodyChildren: [bill],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, 450);
  }
});

test("Blinkit/Zepto drawer buttons match while bare promo links do not", () => {
  const drawerCases = [
    ["https://blinkit.com/", { tagName: "BUTTON", textContent: "Checkout ₹450.50" }],
    ["https://www.zeptonow.com/", { tagName: "BUTTON", textContent: "Checkout · ₹499" }],
    ["https://www.zeptonow.com/", { tagName: "BUTTON", textContent: "Checkout (2) ₹499" }],
    [
      "https://blinkit.com/",
      {
        tagName: "DIV",
        attrs: { role: "button" },
        rect: { top: 800, left: 20, width: 600, height: 60 },
        textContent: "3 items ₹540 Checkout ›",
      },
    ],
  ];
  for (const [url, spec] of drawerCases) {
    const el = makeMockElement(spec);
    const extractor = loadExtractor({ url, bodyChildren: [el] });
    assert.ok(extractor.isCheckoutButton(el), `Expected match for "${spec.textContent}"`);
  }

  for (const [url, text] of [
    ["https://www.myntra.com/", "Checkout our summer collection!"],
    ["https://www.zomato.com/bangalore/truffles/order", "Checkout Gold offers today!"],
    ["https://www.myntra.com/order-details/123", "Checkout our new arrivals"],
  ]) {
    const link = makeMockElement({ tagName: "A", textContent: text });
    const extractor = loadExtractor({ url, bodyChildren: [link] });
    assert.equal(extractor.isCheckoutButton(link), null, `Unexpected match for "${text}"`);
  }
});

test("Save ₹200 subtext does not overwrite data-price ₹19999 while paise guard still protects Pay Now ₹999", () => {
  {
    const btn = makeMockElement({
      tagName: "BUTTON",
      attrs: { "data-price": "19999", subtext: "Save ₹200" },
      textContent: "Place Order",
    });
    const extractor = loadExtractor({
      url: "https://www.nykaa.com/checkout",
      bodyChildren: [btn],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, 19999);
  }
  {
    const btn = makeMockElement({
      tagName: "BUTTON",
      attrs: { "data-price": "99900" },
      textContent: "Pay Now ₹999",
    });
    const extractor = loadExtractor({
      url: "https://www.flipkart.com/checkout/init",
      bodyChildren: [btn],
    });
    assert.equal(extractor.extractPurchaseContext(btn).price, 999);
  }
});

test("False triggers rejected while real Amazon, Flipkart, and Zomato checkout buttons match", () => {
  const rejectedCases = [
    [
      "https://www.flipkart.com/iphone/p/itm123",
      { tagName: "DIV", attrs: { role: "button" }, textContent: "Pay on delivery available" },
    ],
    [
      "https://www.amazon.in/cpe/yourpayments/wallet",
      { tagName: "BUTTON", textContent: "Use this payment method" },
    ],
    [
      "https://www.zomato.com/bangalore/truffles/order",
      { tagName: "BUTTON", textContent: "Continue" },
    ],
    [
      "https://www.amazon.in/order-history",
      { tagName: "BUTTON", textContent: "Continue" },
    ],
    [
      "https://www.myntra.com/backpacks/wildcraft/bag/12345/buy",
      { tagName: "BUTTON", textContent: "Continue" },
    ],
    [
      "https://www.amazon.in/s?k=shoes",
      {
        tagName: "DIV",
        rect: { top: 200, left: 0, width: 1200, height: 80 },
        style: { cursor: "pointer" },
        textContent: "Nike Air Max 90 Running Shoes • 4.5 stars • Buy now • Free delivery",
      },
    ],
  ];
  for (const [url, spec] of rejectedCases) {
    const el = makeMockElement(spec);
    const extractor = loadExtractor({ url, bodyChildren: [el] });
    assert.equal(
      extractor.isCheckoutButton(el),
      null,
      `Expected no match for "${spec.textContent}" on ${url}`
    );
  }

  const acceptedCases = [
    [
      "https://www.amazon.in/gp/buy/payselect/handlers/display.html",
      { tagName: "BUTTON", textContent: "Use this payment method" },
    ],
    [
      "https://www.amazon.in/gp/buy/spc/handlers/display.html",
      { tagName: "BUTTON", textContent: "Place your order" },
    ],
    [
      "https://www.flipkart.com/checkout/init",
      { tagName: "BUTTON", textContent: "Pay on Delivery" },
    ],
    [
      "https://www.zomato.com/bangalore/truffles/order",
      { tagName: "BUTTON", textContent: "Place Order" },
    ],
    [
      "https://www.zomato.com/bangalore/truffles/order",
      {
        tagName: "DIV",
        attrs: { role: "button" },
        rect: { top: 800, left: 20, width: 700, height: 56 },
        textContent: "Slide to order",
      },
    ],
    [
      "https://www.swiggy.com/checkout",
      {
        tagName: "DIV",
        attrs: { role: "button" },
        rect: { top: 800, left: 20, width: 900, height: 56 },
        textContent: "2 items • ₹699 | Proceed to Pay →",
      },
    ],
  ];
  for (const [url, spec] of acceptedCases) {
    const el = makeMockElement(spec);
    const extractor = loadExtractor({ url, bodyChildren: [el] });
    assert.ok(
      extractor.isCheckoutButton(el),
      `Expected match for "${spec.textContent}" on ${url}`
    );
  }
});

