(function () {
  "use strict";

  const NS = (window.JAIX = window.JAIX || {});
  const { scraper, exporters } = NS;

  let root = null;
  let launcher = null;
  let ui = null;
  const state = { card: null, cardPng: null, blocks: [], included: new Set(), busy: false, note: "" };

  // Lazily load the Llama 3 tokenizer (JanitorAI's JLLM is Llama-3 based, so this
  // is the closest match). It's ~3 MB, so only load it when a token check runs.
  // Falls back to the char/4 estimate if it can't load.
  let tokenizerPromise = null;
  function tokenCounter() {
    if (!tokenizerPromise) {
      const rt = (typeof browser !== "undefined" ? browser : chrome).runtime;
      tokenizerPromise = import(rt.getURL("src/vendor/llama3-tokenizer.js"))
        .then((m) => {
          const t = (m && (m.default || m.llama3Tokenizer)) || m;
          if (!t || typeof t.encode !== "function") return exporters.estimateTokens;
          return (text) => {
            const s = String(text || "").trim();
            return s ? t.encode(s, { bos: false, eos: false }).length : 0;
          };
        })
        .catch(() => exporters.estimateTokens);
    }
    return tokenizerPromise;
  }

  function el(tag, attrs, children) {
    const e = document.createElement(tag);
    if (attrs) {
      for (const k of Object.keys(attrs)) {
        if (k === "class") e.className = attrs[k];
        else if (k === "text") e.textContent = attrs[k];
        else if (k.startsWith("on") && typeof attrs[k] === "function") {
          e.addEventListener(k.slice(2).toLowerCase(), attrs[k]);
        } else e.setAttribute(k, attrs[k]);
      }
    }
    (children || []).forEach((c) => e.appendChild(typeof c === "string" ? document.createTextNode(c) : c));
    return e;
  }

  const ICONS = {
    close: ["M6 6l12 12", "M18 6 6 18"],
    scan: [
      "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h8",
      "M14 2v6h6",
      "M14.5 15.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7",
      "m17 21 3 3",
    ],
    deep: [
      "m12 3 1.1 3.1L16 7.2l-2.9 1.1L12 11.5l-1.1-3.2L8 7.2l2.9-1.1L12 3Z",
      "m18 13 .8 2.2L21 16l-2.2.8L18 19l-.8-2.2L15 16l2.2-.8L18 13Z",
      "m6 13 1 2.7 2.5 1-2.5 1L6 20.5l-1-2.8-2.5-1 2.5-1L6 13Z",
    ],
    download: ["M12 3v12", "m8 11 4 4 4-4", "M5 21h14"],
    book: [
      "M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5v-16Z",
      "M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5a2.5 2.5 0 0 1 2.5 2.5v-16Z",
    ],
    file: ["M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z", "M14 2v6h6"],
    text: ["M5 6h14", "M5 10h14", "M5 14h9", "M5 18h7"],
    copy: [
      "M9 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z",
      "M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2",
    ],
    layers: ["m12 2 9 5-9 5-9-5 9-5Z", "m3 12 9 5 9-5", "m3 17 9 5 9-5"],
    // Picture frame with a sun and a mountain — a card stored inside an image.
    image: [
      "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z",
      "M11 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
      "m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21",
    ],
    expand: [
      "M8 3H5a2 2 0 0 0-2 2v3",
      "M16 3h3a2 2 0 0 1 2 2v3",
      "M8 21H5a2 2 0 0 1-2-2v-3",
      "M16 21h3a2 2 0 0 0 2-2v-3",
    ],
    // Arrow leaving a box — open the card in the Card Forge website.
    external: [
      "M15 3h6v6",
      "M10 14 21 3",
      "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
    ],
    // A desktop app window — hand the card to the Rin Chat app.
    rin: [
      "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5Z",
      "M9 21h6",
      "M12 17v4",
    ],
    // A file with { } braces — card data as JSON text.
    json: [
      "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z",
      "M14 2v6h6",
      "M10 12a1 1 0 0 0-1 1v1a1 1 0 0 1-1 1 1 1 0 0 1 1 1v1a1 1 0 0 0 1 1",
      "M14 12a1 1 0 0 1 1 1v1a1 1 0 0 0 1 1 1 1 0 0 0-1 1v1a1 1 0 0 1-1 1",
    ],
  };

  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("class", "jaix-icon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    for (const d of ICONS[name] || []) {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    }
    return svg;
  }

  function assetUrl(path) {
    return typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL
      ? chrome.runtime.getURL(path)
      : path;
  }

  function download(filename, data, mime) {
    const blob = new Blob([data], { type: mime || "application/json" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: filename });
    root.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function json(obj) {
    return JSON.stringify(obj, null, 2);
  }

  // Minimal store-mode (no compression) ZIP writer. Images are already
  // compressed, so storing them is both simplest and smallest. CRC32 is reused
  // from the PNG module. files: [{ name, bytes: Uint8Array }].
  function zipStore(files) {
    const enc = new TextEncoder();
    const u16 = (n) => [n & 255, (n >> 8) & 255];
    const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255];
    const locals = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const nameBytes = enc.encode(f.name);
      const crc = NS.png.crc32(f.bytes);
      const size = f.bytes.length;
      const header = [
        ...[0x50, 0x4b, 0x03, 0x04], ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
        ...u32(crc), ...u32(size), ...u32(size), ...u16(nameBytes.length), ...u16(0),
      ];
      locals.push(new Uint8Array(header), nameBytes, f.bytes);
      central.push(
        new Uint8Array([
          ...[0x50, 0x4b, 0x01, 0x02], ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0),
          ...u32(crc), ...u32(size), ...u32(size), ...u16(nameBytes.length),
          ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset),
        ]),
        nameBytes,
      );
      offset += header.length + nameBytes.length + size;
    }
    let centralSize = 0;
    for (const c of central) centralSize += c.length;
    const end = new Uint8Array([
      ...[0x50, 0x4b, 0x05, 0x06], ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length),
      ...u32(centralSize), ...u32(offset), ...u16(0),
    ]);
    const parts = [...locals, ...central, end];
    let total = 0;
    for (const p of parts) total += p.length;
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }

  function uniqueName(name, taken) {
    let clean = (name.split("?")[0].split("/").pop() || "image").replace(/[^\w.-]/g, "_");
    if (!/\.(?:webp|png|jpe?g|gif)$/i.test(clean)) clean += ".webp";
    let candidate = clean;
    let i = 1;
    while (taken.has(candidate)) candidate = clean.replace(/(\.\w+)$/, "-" + i++ + "$1");
    taken.add(candidate);
    return candidate;
  }

  // Download every image referenced in the card (creator note + fields), plus the
  // raw creator-note HTML, as one ZIP.
  async function downloadImages(card, base) {
    const urls = exporters.imageUrls(card);
    const files = [];
    // The original, unsanitized note so nothing is lost if a cleaning rule alters it.
    const noteHtml = card.notesRaw || card.notes;
    if (noteHtml) files.push({ name: "creator-note.html", bytes: new TextEncoder().encode(noteHtml) });
    if (!urls.length && !files.length) return setStatus("No images or creator note found in this card.", "err");
    setStatus("Fetching " + urls.length + " image(s)...", "busy");
    const taken = new Set();
    let ok = 0;
    let fail = 0;
    for (const url of urls) {
      const r = await fetchImage(url);
      if (r && r.dataUrl) {
        const bytes = Uint8Array.from(atob(r.dataUrl.split(",")[1]), (c) => c.charCodeAt(0));
        files.push({ name: "images/" + uniqueName(url, taken), bytes });
        ok++;
      } else {
        fail++;
      }
    }
    if (!files.length) return setStatus("Couldn't fetch any images.", "err");
    download(base + ".images.zip", zipStore(files), "application/zip");
    setStatus(
      "Saved " + ok + " image(s)" + (fail ? " (" + fail + " couldn't be fetched)" : "") + ".",
      fail ? "err" : "ok",
    );
  }

  function sendBg(msg) {
    if (typeof browser !== "undefined") {
      return browser.runtime.sendMessage(msg).then((r) => r || {}, () => ({}));
    }
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (r) => resolve(r || {}));
      } catch {
        resolve({});
      }
    });
  }

  const fetchImage = (url) => sendBg({ type: "aicc-fetch-image", url });

  function bytesToB64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }

  // The card art as a 2:3 PNG (the character-card portrait ratio). The avatar is
  // cropped to 2:3 via a modal when it isn't already, so every export has portrait
  // art. Result is cached per scan so the crop is only asked for once.
  const CARD_W = 512;
  const CARD_H = 768; // 2:3

  async function cardImagePng(card) {
    if (state.cardPng) return state.cardPng;
    const built = await buildCardImagePng(card);
    if (built) state.cardPng = built; // don't cache a canceled crop
    return built;
  }

  // The widest centered 2:3 source rect that fits the image (the crop zoomed all
  // the way out). Used as the crop modal's starting frame, as what "Skip" accepts,
  // and as the whole crop when the skip-cropping setting is on.
  function autoRect(bmp) {
    const iw = bmp.naturalWidth;
    const ih = bmp.naturalHeight;
    const sw = iw / ih > 2 / 3 ? ih * (2 / 3) : iw;
    const sh = sw * 1.5;
    return { sx: (iw - sw) / 2, sy: (ih - sh) / 2, sw, sh };
  }

  // Load an image as a page-realm <img>, not createImageBitmap. Firefox content
  // scripts get Xray-wrapped page objects; a sandbox-realm ImageBitmap passed to a
  // page-realm canvas's drawImage throws "Permission denied to access property
  // constructor". An <img> and the <canvas> share the page realm, so they mix.
  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = document.createElement("img");
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("image-load-failed"));
      img.src = src;
    });
  }

  async function buildCardImagePng(card) {
    let bmp = null;
    if (card.avatarUrl) {
      const r = await fetchImage(card.avatarUrl);
      if (r.dataUrl) {
        try {
          bmp = await loadImage(r.dataUrl);
        } catch {}
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const ctx = canvas.getContext("2d");
    if (!bmp) {
      ctx.fillStyle = "#1d1830";
      ctx.fillRect(0, 0, CARD_W, CARD_H);
      ctx.fillStyle = "#f2eefc";
      ctx.font = "bold 34px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(card.name || "Character").slice(0, 24), CARD_W / 2, CARD_H / 2);
    } else if (Math.abs(bmp.naturalWidth / bmp.naturalHeight - CARD_W / CARD_H) <= 0.02) {
      ctx.drawImage(bmp, 0, 0, CARD_W, CARD_H); // already 2:3
    } else {
      // Skip setting on: auto 2:3 crop, no modal. Off: user adjusts (null = canceled).
      const rect = skipCrop ? autoRect(bmp) : await cropTo23(bmp);
      if (!rect) return null;
      ctx.drawImage(bmp, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, CARD_W, CARD_H);
    }
    // toDataURL returns a string (data: images don't taint the canvas); decode it
    // in the sandbox to avoid a cross-realm ArrayBuffer from toBlob/arrayBuffer.
    const b64 = canvas.toDataURL("image/png").split(",")[1];
    return { bytes: Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), usedAvatar: !!bmp };
  }

  // Modal: pan/zoom the avatar inside a fixed 2:3 frame. Resolves to a 2:3 source
  // rect {sx,sy,sw,sh} in image pixels, or null if the user cancels.
  function cropTo23(bmp) {
    return new Promise((resolve) => {
      const host = root.querySelector(".jaix-wrap");
      if (!host) return resolve(null);
      const VIEW_W = 280;
      const VIEW_H = 420; // 2:3
      const iw = bmp.naturalWidth;
      const ih = bmp.naturalHeight;
      // Centered 2:3 rect (zoomed all the way out); also what "Skip" accepts.
      const auto = autoRect(bmp);
      const maxSw = auto.sw;
      const minSw = maxSw * 0.4;
      let { sx, sy, sw, sh } = auto;

      const canvas = el("canvas", { class: "jaix-crop-canvas", width: VIEW_W, height: VIEW_H });
      const cctx = canvas.getContext("2d");
      const clamp = () => {
        sh = sw * 1.5;
        sx = Math.max(0, Math.min(iw - sw, sx));
        sy = Math.max(0, Math.min(ih - sh, sy));
      };
      const draw = () => {
        cctx.clearRect(0, 0, VIEW_W, VIEW_H);
        cctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, VIEW_W, VIEW_H);
      };
      clamp();
      draw();

      const zoom = el("input", { type: "range", min: "0", max: "100", value: "0", class: "jaix-crop-zoom", "aria-label": "Zoom" });
      zoom.addEventListener("input", () => {
        const cx = sx + sw / 2;
        const cy = sy + sh / 2;
        sw = maxSw - (maxSw - minSw) * (Number(zoom.value) / 100);
        sx = cx - sw / 2;
        sy = cy - (sw * 1.5) / 2;
        clamp();
        draw();
      });

      let drag = null;
      canvas.addEventListener("pointerdown", (e) => {
        drag = { x: e.clientX, y: e.clientY };
        canvas.setPointerCapture(e.pointerId);
      });
      canvas.addEventListener("pointermove", (e) => {
        if (!drag) return;
        const k = sw / canvas.getBoundingClientRect().width; // display px -> source px
        sx -= (e.clientX - drag.x) * k;
        sy -= (e.clientY - drag.y) * k;
        drag = { x: e.clientX, y: e.clientY };
        clamp();
        draw();
      });
      const endDrag = () => (drag = null);
      canvas.addEventListener("pointerup", endDrag);
      canvas.addEventListener("pointercancel", endDrag);

      const finish = (val) => {
        overlay.remove();
        if (ui && ui.panel) ui.panel.focus({ preventScroll: true });
        resolve(val);
      };
      const overlay = el(
        "div",
        {
          class: "jaix-modal",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "Crop to 2:3",
          onKeydown: (e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              finish(null);
            }
          },
        },
        [
          el("div", { class: "jaix-modal-card jaix-crop-card" }, [
            el("div", { class: "jaix-modal-head" }, [
              el("div", { class: "jaix-modal-title", text: "Crop to 2:3" }),
              el("button", { class: "jaix-modal-x", type: "button", "aria-label": "Close", onClick: () => finish(null) }, [icon("close")]),
            ]),
            el("p", { class: "jaix-crop-hint", text: "Drag to reposition, slide to zoom. Or Skip for an automatic 2:3 crop." }),
            el("div", { class: "jaix-crop-stage" }, [canvas]),
            zoom,
            el("div", { class: "jaix-crop-actions" }, [
              el("button", { class: "jaix-btn jaix-btn--export", type: "button", onClick: () => finish(null) }, [el("span", { text: "Cancel" })]),
              el("button", { class: "jaix-btn jaix-btn--export", type: "button", onClick: () => finish({ ...auto }) }, [el("span", { text: "Skip" })]),
              el("button", { class: "jaix-btn jaix-btn--primary", type: "button", onClick: () => finish({ sx, sy, sw, sh }) }, [el("span", { text: "Use crop" })]),
            ]),
          ]),
        ],
      );
      host.appendChild(overlay);
      canvas.focus();
    });
  }

  async function downloadPng(filename, card, cardJson, keywords) {
    setStatus("Building PNG...", "busy");
    try {
      const img = await cardImagePng(card);
      if (!img) return setStatus("", null); // crop canceled
      const png = NS.png.embedCard(img.bytes, JSON.stringify(cardJson), keywords);
      download(filename, png, "image/png");
      setStatus(
        img.usedAvatar ? "" : "Saved, but the avatar couldn't be loaded, so a plain image was used.",
        img.usedAvatar ? null : "err",
      );
    } catch (e) {
      setStatus("Couldn't build the PNG: " + (e && e.message), "err");
    }
  }

  // Send the AICC PNG (cropped art + embedded card data) to the Rin Chat app via its
  // native host. The host reads the card from the PNG's chara/ccv3 chunk, same as a drop.
  async function sendToRin(card, inc, base) {
    const img = await cardImagePng(card);
    if (!img) return setStatus("", null); // crop canceled
    const png = NS.png.embedCard(img.bytes, JSON.stringify(exporters.aiccCard(card, state.blocks, inc)), ["ccv3", "chara"]);
    setStatus("Sending to Rin Chat...", "busy");
    sendBg({
      type: "aicc-rin-import",
      card: { filename: base + ".aicc.png", contentType: "image/png", dataBase64: bytesToB64(png) },
    }).then((r) => {
      if (r && r.ok) setStatus("Sent to Rin Chat. It imports when the app is unlocked.", "ok");
      else setStatus("Rin Chat import failed: " + ((r && r.error) || "no response. Is the app running?"), "err");
    });
  }

  // Hand the card to the AI Character Cards "Card Forge" by opening it with the AICC
  // PNG in the URL fragment. No window.opener is needed (janitorai.com sends COOP
  // same-origin, which would null the opener). The Forge reads the fragment on load.
  const FORGE_URL = "https://aicharactercards.com/rin";
  const FORGE_URL_CAP = 2000000; // Chrome's ~2 MB URL limit

  const b64url = (bytes) => bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  function openInForge(card, inc) {
    const launch = (img) => {
      if (!img) return setStatus("", null); // crop canceled
      const png = NS.png.embedCard(img.bytes, JSON.stringify(exporters.aiccCard(card, state.blocks, inc)), ["ccv3", "chara"]);
      const url =
        FORGE_URL + "#aicc-import=" + b64url(png) + "&name=" + encodeURIComponent(exporters.slug(card.name) + ".png");
      if (url.length > FORGE_URL_CAP) {
        setStatus("Card is too large to open in Card Forge this way. Export the file and use Upload in the Forge instead.", "err");
        return;
      }
      const w = window.open(url, "_blank");
      if (!w) setStatus("Couldn't open Card Forge (popup blocked). Allow popups, or export the file and use Upload in the Forge.", "err");
      else setStatus("Opened the card in Card Forge.", "ok");
    };
    // The art is built at scan, so open synchronously (keeps the click's popup
    // permission). Only if that was skipped/canceled do we build first.
    if (state.cardPng) return launch(state.cardPng);
    setStatus("Preparing card for Card Forge...", "busy");
    cardImagePng(card).then(launch);
  }

  function setStatus(msg, kind) {
    if (!ui) return;
    ui.status.textContent = msg || "";
    ui.status.className = "jaix-status" + (kind ? " jaix-status--" + kind : "");
  }

  function syncBusy() {
    if (!ui) return;
    ui.panel.setAttribute("aria-busy", state.busy ? "true" : "false");
    ui.scanButtons.forEach((button) => {
      button.disabled = state.busy;
    });
  }

  function renderResult() {
    ui.result.textContent = "";
    const card = state.card;
    ui.panel.classList.toggle("jaix-panel--has-result", !!card);
    if (!card) {
      ui.exportRow.style.display = "none";
      return;
    }

    const loreCount = state.blocks.filter((b) => b.kind === "lorebook").length;
    const avatar = el("div", {
      class: "jaix-avatar",
      text: String(card.name || "?").slice(0, 1),
    });
    if (card.avatarUrl) {
      const avatarImage = el("img", {
        src: card.avatarUrl,
        alt: "",
        referrerpolicy: "no-referrer",
        onError: () => avatarImage.remove(),
      });
      avatar.appendChild(avatarImage);
    }
    ui.result.appendChild(
      el("div", { class: "jaix-cardhead" }, [
        avatar,
        el("div", { class: "jaix-cardcopy" }, [
          el("div", { class: "jaix-cardname", text: card.name }),
          el("div", {
            class: "jaix-cardmeta",
            text: "JanitorAI card",
          }),
        ]),
        el("div", { class: "jaix-counts" }, [
          el("span", {
            class: "jaix-count",
            text: state.blocks.length + (state.blocks.length === 1 ? " block" : " blocks"),
          }),
          el("span", {
            class: "jaix-count",
            text: loreCount + (loreCount === 1 ? " lore entry" : " lore entries"),
          }),
        ]),
      ]),
    );

    if (state.note) {
      ui.result.appendChild(el("div", { class: "jaix-note", text: state.note }));
    }

    const tokens = card.tokenData !== undefined ? card.tokenData : exporters.tokenReport(card);
    if (tokens) {
      ui.result.appendChild(renderTokens(tokens));
    }

    ui.result.appendChild(
      el("div", { class: "jaix-selrow" }, [
        el(
          "button",
          { class: "jaix-link", type: "button", onClick: () => toggleAll(true) },
          ["Select all"],
        ),
        el(
          "button",
          { class: "jaix-link", type: "button", onClick: () => toggleAll(false) },
          ["Select none"],
        ),
        el("span", {
          class: "jaix-selcount",
          text: state.included.size + "/" + state.blocks.length + " kept",
        }),
      ]),
    );

    const list = el("div", { class: "jaix-blocks" });
    state.blocks.forEach((b) => {
      const checked = state.included.has(b.id);
      const row = el("label", { class: "jaix-block" + (checked ? "" : " jaix-block--off") });
      const cb = el("input", {
        type: "checkbox",
        "aria-label": "Include " + (b.label || b.kind),
      });
      cb.checked = checked;
      cb.addEventListener("change", () => {
        if (cb.checked) state.included.add(b.id);
        else state.included.delete(b.id);
        row.classList.toggle("jaix-block--off", !cb.checked);
        updateSelCount();
      });
      const body = el("div", { class: "jaix-block-body" }, [
        el("div", { class: "jaix-block-tag", text: b.kind === "lorebook" ? "Lorebook" : b.label }),
        el("div", { class: "jaix-block-text", text: preview(b.text) }),
      ]);
      // View the whole field without toggling its checkbox.
      const view = el(
        "button",
        {
          class: "jaix-block-view",
          type: "button",
          title: "View full text",
          "aria-label": "View full " + (b.label || "field"),
          onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            openBlockModal(b);
          },
        },
        [icon("expand")],
      );
      row.appendChild(cb);
      row.appendChild(el("span", { class: "jaix-check", "aria-hidden": "true" }));
      row.appendChild(body);
      row.appendChild(view);
      list.appendChild(row);
    });
    ui.result.appendChild(list);
    ui.exportRow.style.display = "";
    ui.exportCount.textContent = state.included.size + " selected";
    // Only offer lorebook/images exports when the card actually has them.
    const hasLore = state.blocks.some((b) => b.kind === "lorebook");
    ui.lorebookBtn.style.display = hasLore ? "" : "none";
    ui.sepBtn.style.display = (card.lorebooks || []).length > 1 ? "" : "none";
    ui.imagesBtn.style.display = exporters.imageUrls(card).length ? "" : "none";
  }

  function openBlockModal(block) {
    const host = root.querySelector(".jaix-wrap");
    if (!host) return;
    host.querySelector(".jaix-modal") && host.querySelector(".jaix-modal").remove();
    const close = () => {
      overlay.remove();
      if (ui && ui.panel) ui.panel.focus({ preventScroll: true });
    };
    const overlay = el(
      "div",
      {
        class: "jaix-modal",
        role: "dialog",
        "aria-modal": "true",
        "aria-label": block.label || "Field",
        onClick: (e) => {
          if (e.target === overlay) close();
        },
        onKeydown: (e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
        },
      },
      [
        el("div", { class: "jaix-modal-card" }, [
          el("div", { class: "jaix-modal-head" }, [
            el("div", { class: "jaix-modal-title", text: block.label || "Field" }),
            el(
              "button",
              { class: "jaix-modal-x", type: "button", "aria-label": "Close", onClick: close },
              [icon("close")],
            ),
          ]),
          ...(block.keys && block.keys.length
            ? [el("div", { class: "jaix-modal-keys", text: "Keys: " + block.keys.join(", ") })]
            : []),
          el("pre", { class: "jaix-modal-body", text: block.text || "" }),
        ]),
      ],
    );
    host.appendChild(overlay);
    overlay.querySelector(".jaix-modal-x").focus();
  }

  function updateSelCount() {
    const c = root.querySelector(".jaix-selcount");
    if (c) c.textContent = state.included.size + "/" + state.blocks.length + " kept";
    if (ui && ui.exportCount) ui.exportCount.textContent = state.included.size + " selected";
  }

  function preview(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    return t.length > 220 ? t.slice(0, 220) + "..." : t;
  }

  // Reported (JanitorAI) vs extracted (~estimate) tokens, so you can see whether
  // the recovery captured the whole definition.
  function renderTokens(report) {
    const ratio = report.total.reported
      ? report.total.got / report.total.reported
      : 1;
    const ok = ratio >= 0.7;
    const pre = report.exact ? "" : "~";
    const row = (label, reported, got, strong) => {
      const pct = reported ? Math.round((got / reported) * 100) : 100;
      return el("div", { class: "jaix-tok-row" + (strong ? " jaix-tok-total" : "") }, [
        el("span", { class: "jaix-tok-label", text: label }),
        el("span", { class: "jaix-tok-cell", text: String(reported) }),
        el("span", { class: "jaix-tok-cell", text: pre + got }),
        el("span", { class: "jaix-tok-cell jaix-tok-pct", text: pct + "%" }),
      ]);
    };
    return el("div", { class: "jaix-tokens" + (ok ? "" : " jaix-tokens--warn") }, [
      el("div", { class: "jaix-tok-head" }, [
        el("span", { class: "jaix-tok-label", text: "Token check" }),
        el("span", { class: "jaix-tok-cell", text: "JanitorAI" }),
        el("span", { class: "jaix-tok-cell", text: "Extracted" }),
        el("span", { class: "jaix-tok-cell", text: "%" }),
      ]),
      ...report.rows.map((r) => row(r.label, r.reported, r.got)),
      row(report.total.label, report.total.reported, report.total.got, true),
      el("div", {
        class: "jaix-tok-foot",
        text: ok
          ? report.exact
            ? "Counted with the Llama 3 tokenizer (closest to JanitorAI's JLLM). Within a few percent of JanitorAI's count means the definition came through whole."
            : "Extracted counts are estimates (~4 chars/token); close to JanitorAI's means the definition came through."
          : "Extracted is well below JanitorAI's count - part of the definition may be missing.",
      }),
    ]);
  }

  function toggleAll(on) {
    state.included = on ? new Set(state.blocks.map((b) => b.id)) : new Set();
    renderResult();
  }

  const store = (typeof browser !== "undefined" ? browser : chrome).storage.local;

  // ── crop setting ────────────────────────────────────────────────────────────
  // When on, PNG exports skip the crop modal and use the automatic centered 2:3
  // crop. Persisted so the choice sticks across sessions.
  const SKIP_CROP_KEY = "jaix.skipCrop";
  let skipCrop = false;
  let skipCropInput = null;
  store
    .get(SKIP_CROP_KEY)
    .then((v) => {
      skipCrop = !!v[SKIP_CROP_KEY];
      if (skipCropInput) skipCropInput.checked = skipCrop;
    })
    .catch(() => {});
  function setSkipCrop(on) {
    skipCrop = on;
    store.set({ [SKIP_CROP_KEY]: on }).catch(() => {});
  }

  // ── update check ────────────────────────────────────────────────────────────
  // Ask the background to read the latest GitHub release, at most once a day, and
  // show a banner if it's newer than the installed version. The result is cached
  // so opening the panel repeatedly doesn't hammer GitHub's rate limit.
  const UPDATE_CACHE_KEY = "jaix.updateCheck";
  const UPDATE_TTL = 864e5; // 24h

  function currentVersion() {
    try {
      return (typeof browser !== "undefined" ? browser : chrome).runtime.getManifest().version;
    } catch {
      return "0";
    }
  }

  function versionParts(v) {
    return String(v)
      .replace(/^v/i, "")
      .split(".")
      .map((n) => parseInt(n, 10) || 0);
  }

  function isNewer(a, b) {
    const x = versionParts(a);
    const y = versionParts(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0;
    }
    return false;
  }

  // force: skip the cache and re-fetch now (the "Check for updates" button). It
  // also reports the outcome in the status line; the automatic call stays silent.
  async function checkUpdate(force) {
    const now = Date.now();
    let info;
    try {
      info = (await store.get(UPDATE_CACHE_KEY))[UPDATE_CACHE_KEY];
    } catch {}
    if (force || !info || now - (info.at || 0) > UPDATE_TTL) {
      if (force) setStatus("Checking for updates...", "busy");
      const r = await sendBg({ type: "aicc-check-update" });
      if (r && r.tag) {
        info = { tag: r.tag, url: r.url, at: now };
        try {
          await store.set({ [UPDATE_CACHE_KEY]: info });
        } catch {}
      } else if (force) {
        setStatus("Couldn't check for updates right now. Try again later.", "err");
        return;
      }
    }
    if (info && info.tag && isNewer(info.tag, currentVersion())) {
      showUpdateBanner(info.tag, info.url); // banner is the notice; no status too
      if (force) setStatus("", null);
    } else if (force) {
      setStatus("You're on the latest version (v" + currentVersion() + ").", "ok");
    }
  }

  function showUpdateBanner(tag, url) {
    if (!ui || !ui.updateBanner) return;
    ui.updateBanner.href = url || "https://github.com/" + "AIRoleplaySoftware/CharacterCardExtractionExtension/releases";
    ui.updateBanner.textContent = "";
    ui.updateBanner.appendChild(icon("download"));
    ui.updateBanner.appendChild(el("span", { text: "Update available: " + tag + " — download" }));
    ui.updateBanner.style.display = "";
  }

  // First-run welcome: a short how-to, shown once per profile (kept in storage).
  const WELCOME_KEY = "jaix.welcomeSeen";

  async function maybeWelcome() {
    try {
      const seen = await store.get(WELCOME_KEY);
      if (seen && seen[WELCOME_KEY]) return;
    } catch {}
    const host = root.querySelector(".jaix-wrap");
    if (!host) return;
    const finish = () => {
      try {
        store.set({ [WELCOME_KEY]: 1 });
      } catch {}
      overlay.remove();
      if (ui && ui.panel) ui.panel.focus({ preventScroll: true });
    };
    const steps = [
      "Open a character on janitorai.com or jani.com while signed in.",
      "Click Quick scan for the card, or Deep scan to also pull its lorebooks.",
      "Untick anything you don't want, then choose an export — AICC PNG is the default.",
      "A hidden definition your account can still view is recovered automatically, after you confirm you have the right to.",
    ];
    const overlay = el(
      "div",
      {
        class: "jaix-modal",
        role: "dialog",
        "aria-modal": "true",
        "aria-label": "Welcome",
        onKeydown: (e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            finish();
          }
        },
      },
      [
        el("div", { class: "jaix-modal-card jaix-welcome-card" }, [
          el("div", { class: "jaix-modal-head" }, [
            el("div", { class: "jaix-modal-title", text: "Welcome to Card Extractor" }),
            el("button", { class: "jaix-modal-x", type: "button", "aria-label": "Close", onClick: finish }, [
              icon("close"),
            ]),
          ]),
          el("div", { class: "jaix-welcome-body" }, [
            el("p", {
              class: "jaix-welcome-intro",
              text: "Save a JanitorAI character and its lorebook to a file you can import elsewhere. It all runs in your browser — nothing is uploaded.",
            }),
            el(
              "ol",
              { class: "jaix-welcome-steps" },
              steps.map((s) => el("li", { text: s })),
            ),
          ]),
          el("div", { class: "jaix-consent-actions" }, [
            el("button", { class: "jaix-btn jaix-btn--primary", type: "button", onClick: finish }, [
              el("span", { text: "Got it" }),
            ]),
          ]),
        ]),
      ],
    );
    host.appendChild(overlay);
    overlay.querySelector(".jaix-btn--primary").focus();
  }

  // One-time consent before recovering a hidden definition. Returns a Promise
  // that resolves true once the user has agreed (now or previously), false if
  // they decline. The agreement is kept in chrome.storage.local, so it's asked
  // only the first time per profile and survives extension updates.
  const RECOVER_CONSENT_KEY = "jaix.recoverConsent";

  async function confirmRecover() {
    try {
      const saved = await store.get(RECOVER_CONSENT_KEY);
      if (saved && saved[RECOVER_CONSENT_KEY]) return true;
    } catch {}
    return new Promise((resolve) => {
      const host = root.querySelector(".jaix-wrap");
      if (!host) return resolve(false);
      const finish = (ok) => {
        if (ok) {
          try {
            store.set({ [RECOVER_CONSENT_KEY]: 1 });
          } catch {}
        }
        overlay.remove();
        if (ui && ui.panel) ui.panel.focus({ preventScroll: true });
        resolve(ok);
      };
      const cont = el(
        "button",
        {
          class: "jaix-btn jaix-btn--primary",
          type: "button",
          disabled: "",
          onClick: () => {
            if (box.checked) finish(true);
          },
        },
        [el("span", { text: "Continue" })],
      );
      const box = el("input", {
        type: "checkbox",
        class: "jaix-consent-box",
        id: "jaix-consent-box",
        onChange: () => {
          cont.disabled = !box.checked;
        },
      });
      const overlay = el(
        "div",
        {
          class: "jaix-modal",
          role: "dialog",
          "aria-modal": "true",
          "aria-label": "Confirm recovery",
          onKeydown: (e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              finish(false);
            }
          },
        },
        [
          el("div", { class: "jaix-modal-card jaix-consent-card" }, [
            el("div", { class: "jaix-modal-head" }, [
              el("div", { class: "jaix-modal-title", text: "Recover hidden definition" }),
              el(
                "button",
                { class: "jaix-modal-x", type: "button", "aria-label": "Close", onClick: () => finish(false) },
                [icon("close")],
              ),
            ]),
            el("div", { class: "jaix-consent-body" }, [
              el("p", {
                class: "jaix-consent-text",
                text: "This character's definition was hidden by its creator. Only recover it if you have the right to.",
              }),
              el("label", { class: "jaix-consent-label", for: "jaix-consent-box" }, [
                box,
                el("span", {
                  text: "I am the original author recovering my cards or I have express permission from the author to download the card.",
                }),
              ]),
            ]),
            el("div", { class: "jaix-consent-actions" }, [
              el("button", { class: "jaix-btn jaix-btn--export", type: "button", onClick: () => finish(false) }, [
                el("span", { text: "Cancel" }),
              ]),
              cont,
            ]),
          ]),
        ],
      );
      host.appendChild(overlay);
      box.focus();
    });
  }

  async function scan(deep) {
    if (state.busy) return;
    state.busy = true;
    syncBusy();
    setStatus(deep ? "Deep scanning..." : "Scanning...", "busy");
    try {
      const card = await scraper.scanCharacter({
        deep,
        onProgress: (m) => setStatus(m, "busy"),
        confirmRecover,
      });
      state.card = card;
      state.cardPng = null;
      state.blocks = exporters.toBlocks(card);
      state.included = new Set(state.blocks.map((b) => b.id));
      const notes = [];
      if (card.recovered) notes.push("This card's definition was hidden and was recovered.");
      if (card.recoverDeclined) notes.push("This card's definition is hidden. Recovery was skipped because the confirmation wasn't accepted.");
      if (card.recoverError) notes.push(card.recoverError);
      if (card.failedLorebooks) {
        notes.push(card.failedLorebooks + " " + (card.failedLorebooks === 1 ? "lorebook" : "lorebooks") + " could not be read. Try scanning again.");
      }
      if (card.privateLorebooks) {
        notes.push(card.privateLorebooks + " " + (card.privateLorebooks === 1 ? "lorebook is" : "lorebooks are") + " private and can't be read.");
      }
      const imageCount = exporters.imageUrls(card).length;
      if (imageCount) {
        notes.push(imageCount + " " + (imageCount === 1 ? "image" : "images") + " found in the creator note.");
      }
      state.note = notes.join(" ");
      setStatus("", null);
      if (ui) renderResult();
      // Build the card art now, so the 2:3 crop (if the avatar isn't 2:3) is asked
      // for at extraction. Cached in state.cardPng so later sends/downloads are instant.
      await cardImagePng(card).catch(() => {});
      // Compute the token check with the real tokenizer, then refresh the panel.
      if (card.tokenCounts) {
        try {
          card.tokenData = exporters.tokenReport(card, await tokenCounter());
        } catch {
          card.tokenData = exporters.tokenReport(card);
        }
        if (ui && state.card === card) renderResult();
      }
    } catch (e) {
      state.card = null;
      state.cardPng = null;
      state.blocks = [];
      state.included = new Set();
      state.note = "";
      if (ui) renderResult();
      const message = e && (e.friendly || e.message);
      setStatus(message || "Scan failed.", "err");
    } finally {
      state.busy = false;
      syncBusy();
    }
  }

  function exportAs(kind) {
    const card = state.card;
    if (!card) return;
    const inc = state.included;
    const base = exporters.slug(card.name);
    if (kind === "aicc-png") {
      downloadPng(base + ".aicc.png", card, exporters.aiccCard(card, state.blocks, inc), ["ccv3", "chara"]);
    } else if (kind === "aicc-json") {
      download(base + ".aicc.json", json(exporters.aiccCard(card, state.blocks, inc)));
    } else if (kind === "tavern-png") {
      downloadPng(base + ".png", card, exporters.tavernCardV2(card, state.blocks, inc), ["chara"]);
    } else if (kind === "tavern") {
      download(base + ".card.json", json(exporters.tavernCardV2(card, state.blocks, inc)));
    } else if (kind === "lorebook") {
      download(base + ".lorebook.json", json(exporters.lorebookJson(card, state.blocks, inc)));
    } else if (kind === "lorebooks-separate") {
      const books = exporters.lorebooksSeparate(card, state.blocks, inc);
      if (!books.length) {
        setStatus("No lorebook entries selected to export.", "err");
        return;
      }
      books.forEach((b, i) => {
        const fname = base + "." + exporters.slug(b.name) + ".lorebook.json";
        setTimeout(() => download(fname, json(b.json)), i * 400);
      });
      setStatus("Exporting " + books.length + " separate lorebook file(s).", "ok");
    } else if (kind === "copy") {
      const text = json(exporters.aiccCard(card, state.blocks, inc));
      const clipboard = navigator.clipboard;
      if (!clipboard || typeof clipboard.writeText !== "function") {
        setStatus("Clipboard access is unavailable. Export the card instead.", "err");
        return;
      }
      clipboard
        .writeText(text)
        .then(() => setStatus("AICC card JSON copied to clipboard.", "ok"))
        .catch(() => setStatus("Couldn't copy - your browser blocked clipboard access.", "err"));
    } else if (kind === "images") {
      downloadImages(card, base);
    } else if (kind === "rin") {
      sendToRin(card, inc, base);
    } else if (kind === "forge") {
      openInForge(card, inc);
    }
  }

  // Secondary export button: icon on the left, label stacked over its format.
  function exportBtn(kind, iconName, label, format, extraClass) {
    return el(
      "button",
      {
        class: "jaix-btn jaix-btn--export" + (extraClass ? " " + extraClass : ""),
        type: "button",
        onClick: () => exportAs(kind),
      },
      [
        icon(iconName),
        format
          ? el("span", { class: "jaix-export-text" }, [
              el("span", { class: "jaix-export-label", text: label }),
              el("span", { class: "jaix-export-format", text: format }),
            ])
          : el("span", { class: "jaix-export-label", text: label }),
      ],
    );
  }

  function buildPanel() {
    const panel = el("section", {
      id: "jaix-panel",
      class: "jaix-panel",
      role: "dialog",
      "aria-label": "Card Extractor",
      "aria-busy": "false",
      tabindex: "-1",
    });

    const closeButton = el(
      "button",
      {
        class: "jaix-x",
        type: "button",
        title: "Close",
        "aria-label": "Close card extractor",
        onClick: togglePanel,
      },
      [icon("close")],
    );

    const header = el("div", { class: "jaix-header" }, [
      el("div", { class: "jaix-brand" }, [
        el("img", { class: "jaix-fab-mark", src: assetUrl("assets/icon-128.png"), alt: "" }),
        el("span", { class: "jaix-cardname", text: "Card Extractor" }),
      ]),
      closeButton,
    ]);

    // One scan: it recovers the hidden definition when needed and fetches any
    // public lorebooks automatically, so there's no quick/deep choice to make.
    const scanButton = el(
      "button",
      {
        class: "jaix-btn jaix-btn--primary jaix-btn--scan",
        type: "button",
        onClick: () => scan(true),
      },
      [
        el("span", { class: "jaix-btn-icon" }, [icon("scan")]),
        el("span", { class: "jaix-btn-copy" }, [
          el("span", { class: "jaix-btn-title", text: "Scan character" }),
          el("span", { class: "jaix-btn-sub", text: "Card, lorebooks & hidden definition" }),
        ]),
      ],
    );

    const status = el("div", {
      class: "jaix-status",
      role: "status",
      "aria-live": "polite",
    });
    const scanSection = el("div", { class: "jaix-scan" }, [
      el("h2", {
        id: "jaix-panel-title",
        class: "jaix-scan-title",
        text: "Character card",
      }),
      el("p", {
        class: "jaix-hint",
        text: "Grabs the card and every linked lorebook, and recovers a hidden definition when it can.",
      }),
      el("div", { class: "jaix-scanrow" }, [scanButton]),
      status,
    ]);

    const result = el("div", { class: "jaix-result" });

    const sepBtn = exportBtn("lorebooks-separate", "layers", "Separate books");
    sepBtn.style.display = "none";
    const lorebookBtn = exportBtn("lorebook", "book", "Lorebook", ".json");
    const imagesBtn = exportBtn("images", "image", "Images", ".zip");

    const section = (label, buttons) =>
      el("div", { class: "jaix-export-section" }, [
        el("div", { class: "jaix-export-section-label", text: label }),
        el("div", { class: "jaix-export-grid" }, buttons),
      ]);

    const moreSection = section("More", [
      exportBtn("copy", "copy", "Copy card JSON"),
      lorebookBtn,
      sepBtn,
      imagesBtn,
    ]);

    const exportCount = el("span", { class: "jaix-export-count", text: "0 selected" });
    const exportRow = el("div", { class: "jaix-exportrow" }, [
      el("div", { class: "jaix-export-head" }, [
        el("div", { class: "jaix-export-title", text: "Export selected" }),
        exportCount,
      ]),
      section("AICC · Rin Chat", [
        exportBtn("aicc-png", "image", "AICC card", ".aicc.png", "jaix-btn--export-accent"),
        exportBtn("aicc-json", "json", "AICC", ".aicc.json"),
        exportBtn("rin", "rin", "Send to Rin Chat"),
        exportBtn("forge", "external", "Open in Card Forge"),
      ]),
      section("SillyTavern", [
        exportBtn("tavern-png", "image", "SillyTavern", ".png"),
        exportBtn("tavern", "json", "SillyTavern", ".json"),
      ]),
      moreSection,
    ]);
    exportRow.style.display = "none";

    const updateBanner = el("a", {
      class: "jaix-update",
      target: "_blank",
      rel: "noopener noreferrer",
    });
    updateBanner.style.display = "none";

    skipCropInput = el("input", { type: "checkbox", onChange: (e) => setSkipCrop(e.target.checked) });
    skipCropInput.checked = skipCrop;
    const footer = el("div", { class: "jaix-footer" }, [
      el("span", { class: "jaix-version", text: "v" + currentVersion() }),
      el("label", { class: "jaix-cropToggle", title: "Skip the crop step and use an automatic 2:3 crop" }, [
        skipCropInput,
        el("span", { text: "Skip cropping" }),
      ]),
      el(
        "button",
        { class: "jaix-updatecheck", type: "button", onClick: () => checkUpdate(true) },
        [el("span", { text: "Check for updates" })],
      ),
    ]);

    panel.appendChild(header);
    panel.appendChild(updateBanner);
    panel.appendChild(scanSection);
    panel.appendChild(result);
    panel.appendChild(exportRow);
    panel.appendChild(footer);

    panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") togglePanel();
    });

    ui = {
      panel,
      closeButton,
      status,
      result,
      exportRow,
      exportCount,
      sepBtn,
      lorebookBtn,
      imagesBtn,
      updateBanner,
      scanButtons: [scanButton],
    };
    return panel;
  }

  function togglePanel() {
    const open = root.querySelector(".jaix-panel");
    if (open) {
      open.remove();
      ui = null;
      launcher.setAttribute("aria-expanded", "false");
      launcher.focus();
      return;
    }
    root.querySelector(".jaix-wrap").appendChild(buildPanel());
    maybeWelcome().catch(() => {});
    checkUpdate().catch(() => {});
    launcher.setAttribute("aria-expanded", "true");
    syncBusy();
    renderResult();
    requestAnimationFrame(() => {
      if (ui) ui.panel.focus({ preventScroll: true });
    });
  }

  function mount() {
    if (document.getElementById("jaix-host")) return;
    const host = el("div", { id: "jaix-host" });
    document.documentElement.appendChild(host);
    const shadow = host.attachShadow({ mode: "open" });

    const link = document.createElement("link");
    link.rel = "stylesheet";
    // Version query so a new release's CSS isn't served from the browser cache
    // under the old URL (which otherwise needs a hard refresh to update).
    link.href = assetUrl("src/panel.css") + "?v=" + currentVersion();
    shadow.appendChild(link);

    root = shadow;
    const wrap = el("div", { class: "jaix-wrap" });
    launcher = el(
      "button",
      {
        class: "jaix-fab",
        type: "button",
        title: "Open Card Extractor",
        "aria-label": "Open Card Extractor",
        "aria-controls": "jaix-panel",
        "aria-expanded": "false",
        onClick: togglePanel,
      },
      [
        el("img", {
          class: "jaix-fab-mark",
          src: assetUrl("assets/icon-128.png"),
          alt: "",
        }),
        el("span", { text: "Extract card" }),
      ],
    );
    wrap.appendChild(launcher);
    shadow.appendChild(wrap);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }
})();
