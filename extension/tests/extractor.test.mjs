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

function makeMockElement({
  tagName = "DIV",
  id = "",
  className = "",
  textContent = "",
  innerText,
  attrs = {},
  children = [],
  style = {},
  rect = { top: 120, left: 40, width: 180, height: 44 },
  queryMap = {},
  parentElement = null,
} = {}) {
  const classSet = new Set(className.split(/\s+/).filter(Boolean));
  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    id,
    className,
    classList: {
      contains: (cls) => classSet.has(cls),
    },
    textContent,
    innerText: innerText ?? textContent,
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
      const selectors = selector.split(",").map((s) => s.trim());
      let cur = el;
      while (cur) {
        for (const s of selectors) {
          if (s.startsWith("#") && cur.id === s.slice(1)) return cur;
          if (s.startsWith(".") && cur.classList?.contains(s.slice(1))) return cur;
          if (
            s === '[data-a-strike="true"]' &&
            cur.getAttribute?.("data-a-strike") === "true"
          ) {
            return cur;
          }
          if (s.toUpperCase() === cur.tagName) return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    },
    querySelector(selector) {
      const list = queryMap[selector];
      return list && list.length > 0 ? list[0] : null;
    },
    querySelectorAll(selector) {
      return queryMap[selector] ?? [];
    },
  };
  for (const child of children) {
    if (child && typeof child === "object" && !child.parentElement) {
      child.parentElement = el;
    }
  }
  return el;
}

function loadExtractor({ url, documentQueryMap = {}, bodyChildren = [] }) {
  const parsed = new URL(url);
  const body = makeMockElement({
    tagName: "BODY",
    children: bodyChildren,
    queryMap: documentQueryMap,
  });
  const doc = {
    body,
    documentElement: makeMockElement({ tagName: "HTML", children: [body] }),
    title: "",
    querySelector(sel) {
      const list = documentQueryMap[sel];
      return list && list.length > 0 ? list[0] : null;
    },
    querySelectorAll(sel) {
      return documentQueryMap[sel] ?? [];
    },
    createTreeWalker() {
      return { nextNode: () => null };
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

test("Amazon protection plan ₹98 is rejected while corePriceDisplay ₹959 is extracted", () => {
  const warrantyNode = makeMockElement({
    tagName: "DIV",
    id: "attach-warranty-display",
    textContent: "1 Year Damage Protection by Onsitego for ₹98.00",
    style: { fontSize: "14px" },
  });
  const corePriceNode = makeMockElement({
    tagName: "SPAN",
    className: "priceToPay",
    textContent: "₹959.00",
    queryMap: {
      ".a-offscreen": [makeMockElement({ tagName: "SPAN", className: "a-offscreen", textContent: "₹959.00" })],
    },
  });
  const productTitle = makeMockElement({
    tagName: "SPAN",
    id: "productTitle",
    textContent: "Stainless Steel Insulated Flask 1L",
  });
  const buyBtn = makeMockElement({
    tagName: "INPUT",
    attrs: { type: "submit", value: "Buy Now", "aria-label": "Buy Now" },
  });

  const extractor = loadExtractor({
    url: "https://www.amazon.in/dp/B0TEST1234",
    documentQueryMap: {
      "#corePriceDisplay_desktop_feature_div .priceToPay": [corePriceNode],
      "span, div, p, strong, b, td, li, h2, h3": [warrantyNode],
      '#productTitle, #titleSection h1#title, #ebooksProductTitle, [data-testid="product-title"]': [
        productTitle,
      ],
    },
  });

  const ctx = extractor.extractPurchaseContext(buyBtn);
  assert.equal(ctx.price, 959);
  assert.equal(ctx.item, "Stainless Steel Insulated Flask 1L");
});

test("Amazon accessibility h1#pqv-ingress boilerplate is rejected in favor of #productTitle", () => {
  const badH1 = makeMockElement({
    tagName: "H1",
    id: "pqv-ingress",
    textContent:
      "Product summary presents key product information Keyboard shortcut shift + alt + opt + D",
    style: { fontSize: "30px" },
    rect: { top: 80, left: 0, width: 300, height: 40 },
  });
  const goodTitle = makeMockElement({
    tagName: "SPAN",
    id: "productTitle",
    textContent: "Ceramic Pour-Over Coffee Dripper",
    rect: { top: 140, left: 420, width: 380, height: 40 },
  });
  const corePriceNode = makeMockElement({
    tagName: "SPAN",
    className: "priceToPay",
    textContent: "₹1,299",
    queryMap: {
      ".a-offscreen": [makeMockElement({ tagName: "SPAN", className: "a-offscreen", textContent: "₹1,299" })],
    },
  });
  const buyBtn = makeMockElement({
    tagName: "BUTTON",
    textContent: "Buy Now",
    attrs: { "aria-label": "Buy Now" },
  });

  const extractor = loadExtractor({
    url: "https://www.amazon.in/dp/B0COFF9999",
    documentQueryMap: {
      "#corePriceDisplay_desktop_feature_div .priceToPay": [corePriceNode],
      '#productTitle, #titleSection h1#title, #ebooksProductTitle, [data-testid="product-title"]': [
        goodTitle,
      ],
      h1: [badH1],
    },
  });

  const ctx = extractor.extractPurchaseContext(buyBtn);
  assert.equal(ctx.item, "Ceramic Pour-Over Coffee Dripper");
});

