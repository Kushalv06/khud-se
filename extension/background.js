const DEFAULT_APP_URL = "https://khud-se.vercel.app";

function normalizeBaseUrl(raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return DEFAULT_APP_URL;
  return value.replace(/\/+$/, "");
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "OPEN_KHUDSE_CALL") {
    return false;
  }

  chrome.storage.sync.get({ appUrl: DEFAULT_APP_URL }, (items) => {
    const baseUrl = normalizeBaseUrl(items?.appUrl);
    const item = String(msg.item || "Order").slice(0, 120);
    const priceNum = Number(msg.price);
    const safePrice =
      Number.isFinite(priceNum) && priceNum >= 0 ? Math.round(priceNum) : 0;

    const url = `${baseUrl}/?item=${encodeURIComponent(item)}&price=${safePrice}&source=extension`;

    chrome.windows.create(
      {
        url,
        type: "popup",
        width: 480,
        height: 760,
        focused: true,
      },
      () => {
        if (chrome.runtime.lastError) {
          chrome.tabs.create({ url });
        }
        sendResponse({ ok: true });
      }
    );
  });

  return true;
});

