// Fetches avatar images for the PNG export. Content scripts in Chrome are bound by the page's CORS,
// so the image is fetched here (host_permissions) and handed back as a data URL.
const api = typeof browser !== "undefined" ? browser : chrome;
const ALLOWED = /^https:\/\/ella\.janitorai\.com\//;

api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "aicc-fetch-image") return;
  if (!ALLOWED.test(String(msg.url || ""))) {
    sendResponse({ error: "host-not-allowed" });
    return;
  }
  fetch(msg.url)
    .then((res) => {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return Promise.all([res.headers.get("content-type") || "image/png", res.arrayBuffer()]);
    })
    .then(([type, buf]) => {
      const bytes = new Uint8Array(buf);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      }
      sendResponse({ dataUrl: "data:" + type + ";base64," + btoa(bin) });
    })
    .catch((e) => sendResponse({ error: String(e && e.message) }));
  return true;
});

// Checks GitHub for the latest published release. Done here (not in the content
// script) because janitorai.com's CSP would block a cross-origin fetch from the
// page; the service worker fetches under host_permissions instead.
const UPDATE_REPO = "AIRoleplaySoftware/CharacterCardExtractionExtension";

api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "aicc-check-update") return;
  fetch("https://api.github.com/repos/" + UPDATE_REPO + "/releases/latest", {
    headers: { Accept: "application/vnd.github+json" },
  })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error("HTTP " + res.status))))
    .then((j) => sendResponse({ tag: j.tag_name, url: j.html_url }))
    .catch((e) => sendResponse({ error: String(e && e.message) }));
  return true;
});

// Hand a generated card to the Rin Chat desktop app via its native-messaging host.
// The content-script panel can't call native messaging itself, so it asks here.
const RIN_HOST = "chat.rin.import";

api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.type !== "aicc-rin-import") return;
  const payload = { v: 1, action: "import", card: msg.card };
  try {
    api.runtime.sendNativeMessage(RIN_HOST, payload, (reply) => {
      const err = api.runtime.lastError;
      if (err) {
        sendResponse({ ok: false, error: err.message || String(err) });
      } else {
        sendResponse(reply || { ok: true });
      }
    });
  } catch (e) {
    sendResponse({ ok: false, error: String(e && e.message) });
  }
  return true;
});
