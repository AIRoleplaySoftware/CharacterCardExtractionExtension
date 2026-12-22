(function () {
  "use strict";

  const NS = (window.JAIX = window.JAIX || {});

  const AVATAR_BASE = "https://ella.janitorai.com/bot-avatars";
  const TIMEOUT_MS = 20000;

  function currentCharacterId() {
    const m = location.pathname.match(/\/characters\/([0-9a-f-]{8,})/i);
    return m ? m[1] : null;
  }

  // Firefox: content.fetch runs as the page (its cookies, origin); plain fetch would not.
  const pageFetch =
    typeof content !== "undefined" && content && typeof content.fetch === "function"
      ? content.fetch.bind(content)
      : fetch;

  function readBearer() {
    for (const raw of sessionBlobs()) {
      const token = extractAccessToken(raw);
      if (token) return token;
    }
    return null;
  }

  function sessionBlobs() {
    const blobs = [];

    try {
      for (const parts of groupTokenKeys(Object.keys(localStorage))) {
        blobs.push(parts.map((k) => localStorage.getItem(k) || "").join(""));
      }
    } catch {}

    try {
      const jar = {};
      for (const c of (document.cookie || "").split(";")) {
        const i = c.indexOf("=");
        if (i < 0) continue;
        jar[c.slice(0, i).trim()] = c.slice(i + 1).trim();
      }
      for (const parts of groupTokenKeys(Object.keys(jar))) {
        let raw = parts.map((k) => jar[k] || "").join("");
        try {
          raw = decodeURIComponent(raw);
        } catch {}
        blobs.push(raw);
      }
    } catch {}

    return blobs;
  }

  function groupTokenKeys(keys) {
    const groups = {};
    for (const k of keys) {
      if (!/^sb-.*-auth-token(\.\d+)?$/.test(k)) continue;
      const base = k.replace(/\.\d+$/, "");
      (groups[base] = groups[base] || []).push(k);
    }
    const chunkIndex = (k) => {
      const m = k.match(/\.(\d+)$/);
      return m ? parseInt(m[1], 10) : -1;
    };
    return Object.keys(groups).map((base) =>
      groups[base].sort((a, b) => chunkIndex(a) - chunkIndex(b)),
    );
  }

  function extractAccessToken(raw) {
    if (!raw) return null;
    let text = raw;
    if (text.startsWith("base64-")) text = decodeBase64(text.slice(7));
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      return null;
    }
    if (Array.isArray(data) && typeof data[0] === "string") return data[0];
    if (data && typeof data.access_token === "string") return data.access_token;
    if (data && data.currentSession && typeof data.currentSession.access_token === "string") {
      return data.currentSession.access_token;
    }
    return null;
  }

  function decodeBase64(value) {
    try {
      const normalized = value.replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
      const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
      const bin = atob(padded);
      return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } catch {
      return "";
    }
  }

  async function fetchJson(url, extraHeaders) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    const headers = { Accept: "application/json", ...(extraHeaders || {}) };
    const bearer = extraHeaders ? null : readBearer();
    if (bearer) headers.Authorization = "Bearer " + bearer;
    try {
      const res = await pageFetch(url, {
        headers,
        credentials: "include",
        signal: ctrl.signal,
      });
      const body = await res.text();
      if (!res.ok) {
        const err = new Error("HTTP " + res.status);
        err.status = res.status;
        throw err;
      }
      try {
        return JSON.parse(body);
      } catch {
        const err = new Error("non-json");
        err.status = res.status;
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  const s = (v) => (typeof v === "string" ? v.trim() : "");
  const arrStr = (v) =>
    Array.isArray(v) ? v.map(s).filter(Boolean) : [];

  function stripAttributionBoilerplate(value, creator) {
    const text = s(value);
    if (!text) return "";
    return text
      // JanitorAI appends a "created by … janitorai.com" footer to some fields.
      .replace(/\n{0,3}\s*created by[^\n]*janitorai\.com\s*$/i, "")
      .replace(/(<br\s*\/?>|<\/(?:p|div|li|h[1-6])\s*>)/gi, "$1\n")
      .split(/\r?\n/)
      .filter((line) => !isAttributionLine(line, creator))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function isAttributionLine(line, creator) {
    const plain = String(line || "")
      .trim()
      .replace(/<[^>]*>/g, " ")
      .replace(/(?:&nbsp;|&#160;)/gi, " ")
      .replace(/(?:&commat;|&#64;)/gi, "@")
      .replace(/^(?:>\s*|[-*#]\s*)+/, "")
      .replace(/[*_~`]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!plain || plain.length > 120) return false;

    const match =
      plain.match(
        /^(?:(?:this\s+)?(?:character|bot|card)\s+)?(?:created|made|written)\s+by\s*:?\s+(.+)$/i,
      ) ||
      plain.match(/^(?:creator|author)\s*:\s*(.+)$/i) ||
      plain.match(/^by\s+(@\S+|https?:\/\/\S+|\[[^\]]+\]\([^)]+\))$/i) ||
      plain.match(/^©\s*(.+)$/);
    if (!match) return false;

    const target = match[1].trim();
    if (/^@[\p{L}\p{N}_.-]+$/u.test(target)) return true;
    if (/^https?:\/\/\S+$/i.test(target)) return true;
    if (/^\[[^\]]+\]\([^)]+\)$/.test(target)) return true;

    const targetKey = identityKey(target);
    const creatorKey = identityKey(creator);
    return !!creatorKey && (
      targetKey === creatorKey ||
      targetKey === creatorKey + "onjanitorai"
    );
  }

  function identityKey(value) {
    return s(value)
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "");
  }

  function tagNames(v) {
    if (!Array.isArray(v)) return [];
    return v
      .map((t) => s(typeof t === "string" ? t : t && t.name))
      .filter(Boolean);
  }

  function absAvatar(v) {
    const a = s(v);
    if (!a) return "";
    if (/^https?:\/\//i.test(a)) return a;
    // width=1200 asks the CDN for a high-res image; harmless if ignored.
    return AVATAR_BASE + "/" + a.replace(/^\/+/, "") + "?width=1200";
  }

  const IMG_URL_RE = /https?:\/\/[^\s"'<>)\]]+?\.(?:webp|png|jpe?g|gif)(?:\?[^\s"'<>)\]]*)?/gi;

  function stripHtml(v) {
    const html = s(v);
    if (!html) return "";
    // Every image the note references, however it's embedded (JanitorAI creator
    // notes put most images in CSS background-image:url(...), not <img>).
    const allImgs = [...new Set(html.match(IMG_URL_RE) || [])];
    let text = html
      // Inline <img> keeps its place as a Markdown image.
      .replace(/<img\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]+)[^>]*>/gi, "\n![]($1)\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|h[1-6])\s*>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;|&#160;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    // Append any images not already inline (backgrounds, links, bare URLs) as
    // Markdown so Rin Chat / SillyTavern render every one.
    const inline = new Set([...text.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => m[1]));
    const extra = allImgs.filter((u) => !inline.has(u));
    if (extra.length) text += (text ? "\n\n" : "") + extra.map((u) => "![](" + u + ")").join("\n");
    return text;
  }

  function normalizeCharacter(data) {
    data = data && typeof data === "object" ? data : {};
    const creator = s(data.creator_name);
    const clean = (value) => stripAttributionBoilerplate(value, creator);
    const firstMsgs = arrStr(data.first_messages).map(clean).filter(Boolean);
    const firstMessage = clean(data.first_message);
    const greeting = firstMessage || firstMsgs[0] || "";
    const altGreetings = [
      ...new Set(
        (firstMessage ? firstMsgs : firstMsgs.slice(1)).filter(
          (message) => message !== greeting,
        ),
      ),
    ];
    // On JanitorAI, `personality` holds the actual character definition and
    // `description` is the creator's public bio (HTML). Map them accordingly:
    // the definition is the card's main text, the bio becomes creator notes.
    const name = s(data.name) || "Imported character";
    const chatName = s(data.chat_name);
    const scripts = Array.isArray(data.scripts) ? data.scripts : [];
    return {
      id: s(data.id),
      name: chatName || name,
      charUiName: chatName && chatName !== name ? name : "",
      creator,
      notes: stripHtml(clean(data.description)),
      // Raw creator-note HTML, kept for the image/HTML zip export.
      notesHtml: clean(data.description),
      avatarUrl: absAvatar(data.avatar),
      nsfw: !!data.is_nsfw,
      allowProxy: data.allow_proxy !== false,
      hasDefinition: hasPublicDefinition(data),
      // JanitorAI reports token counts even when the definition is hidden, so we
      // can compare them against what we extracted as a completeness check.
      tokenCounts: data.token_counts && typeof data.token_counts === "object" ? data.token_counts : null,
      tags: [...new Set([...tagNames(data.tags), ...tagNames(data.custom_tags)])],
      fields: {
        description: clean(data.personality),
        scenario: clean(data.scenario),
        greeting,
        altGreetings,
        exampleDialogue: clean(data.example_dialogs),
      },
      scriptRefs: scripts
        .filter((x) => x && x.type === "lorebook" && typeof x.id === "string")
        .map((x) => ({
          id: x.id,
          title: s(x.title),
          description: clean(x.description),
          isPublic: x.is_public !== false,
        })),
      privateLorebooks: scripts.filter(
        (x) => x && x.type === "lorebook" && x.is_public !== true,
      ).length,
      lorebooks: [],
      failedLorebooks: 0,
    };
  }

  const DEFINITION_FIELDS = ["personality", "scenario", "example_dialogs", "first_message"];
  function hasPublicDefinition(data) {
    return DEFINITION_FIELDS.some((f) => Object.prototype.hasOwnProperty.call(data || {}, f));
  }

  // JanitorAI script entries are sometimes an object keyed by index, not an array.
  function entryList(entries) {
    if (Array.isArray(entries)) return entries;
    if (entries && typeof entries === "object") {
      return Object.keys(entries)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((k) => entries[k]);
    }
    return [];
  }

  async function fetchScript(ref, creator) {
    const data = await fetchJson(
      "/hampter/script/" + encodeURIComponent(ref.id),
    );
    let entries = data && data.script;
    if (typeof entries === "string") {
      try {
        entries = JSON.parse(entries);
      } catch {
        throw new Error("invalid-script");
      }
    }
    let settings = data && data.settings;
    if (typeof settings === "string") {
      try {
        settings = JSON.parse(settings);
      } catch {
        settings = {};
      }
    }
    const scanDepth = settings && Number.isInteger(settings.depth) ? settings.depth : 3;
    return {
      name: ref.title || "Lorebook",
      description: stripAttributionBoilerplate(ref.description, creator),
      scanDepth,
      entries: entryList(entries)
        .map((entry) => normalizeEntry(entry, creator))
        .filter((e) => e.content),
    };
  }

  function normalizeEntry(e, creator) {
    if (!e || typeof e !== "object") return { keys: [], content: "", comment: "" };
    const keys = [
      ...new Set(arrStr(e.keys).concat(arrStr(e.key)).concat(arrStr(e.keywords))),
    ];
    const secondary = arrStr(e.keysecondary).concat(arrStr(e.secondary_keys));
    const ext = e.extensions && typeof e.extensions === "object" ? e.extensions : {};
    const before =
      e.position === "before_char" ||
      e.position === 0 ||
      ext.position === 0 ||
      e.placementPosition === "before";
    return {
      keys: keys.length ? keys : arrStr(e.secondary_keys),
      secondaryKeys: [...new Set(secondary)],
      content: stripAttributionBoilerplate(
        s(e.content) || s(e.entry) || s(e.text),
        creator,
      ),
      comment: s(e.name) || s(e.comment) || s(e.title),
      constant: !!e.constant || e.activationMode === "constant",
      selective: e.selective !== false,
      enabled: (e.enabled ?? e.active) !== false,
      before,
      order: Number.isFinite(e.order ?? e.insertion_order ?? e.insertionOrder)
        ? e.order ?? e.insertion_order ?? e.insertionOrder
        : 100,
      caseSensitive: !!(e.case_sensitive ?? e.caseSensitive ?? ext.case_sensitive),
      matchWholeWords:
        e.matchWholeWords ?? e.match_whole_word ?? ext.match_whole_words ?? true,
      probability: Number.isFinite(e.probability ?? ext.probability)
        ? e.probability ?? ext.probability
        : 100,
      group: s(e.inclusionGroupRaw ?? ext.group),
    };
  }

  async function scanCharacter(opts = {}) {
    const id = opts.id || currentCharacterId();
    if (!id) {
      const err = new Error("no-character");
      err.friendly =
        "Open a character page first (its URL should look like janitorai.com/characters/...).";
      throw err;
    }
    const onProgress = typeof opts.onProgress === "function" ? opts.onProgress : null;
    if (onProgress) onProgress("Fetching character...");
    let data;
    try {
      data = await fetchJson("/hampter/characters/" + encodeURIComponent(id));
    } catch (e) {
      if (e.status === 401 || e.status === 403) {
        e.friendly =
          "JanitorAI rejected the request. Make sure you're signed in and can view this character, then reload the page and try again.";
      } else if (e.status === 404) {
        e.friendly = "That character couldn't be found (it may be private or deleted).";
      } else {
        e.friendly = "Couldn't reach JanitorAI just now. Reload the page and try again.";
      }
      throw e;
    }
    const card = normalizeCharacter(data);

    // Hidden definition: the creator turned off "show definition". If the
    // character still allows a proxy connection and the recovery engine is
    // loaded, read the definition back through a throwaway chat (same technique
    // the site uses to run the character). This is how someone locked out of
    // their account recovers their own cards from an alt that can view them.
    if (!card.hasDefinition && card.allowProxy && NS.recover && opts.recover !== false) {
      // First-time consent gate: the caller may require the user to confirm they
      // have the right to recover this card before the throwaway chat runs.
      const consented = typeof opts.confirmRecover === "function" ? await opts.confirmRecover() : true;
      if (!consented) {
        card.recoverDeclined = true;
      } else {
        try {
          const recovered = await NS.recover.recoverFields(data, {
            onProgress,
            fetchJson,
            readBearer,
          });
          if (recovered) {
            if (recovered.description) card.fields.description = clean(recovered.description, card.creator);
            if (recovered.scenario) card.fields.scenario = clean(recovered.scenario, card.creator);
            if (recovered.mesExample) card.fields.exampleDialogue = clean(recovered.mesExample, card.creator);
            const greetings = (recovered.greetings || []).map((g) => clean(g, card.creator)).filter(Boolean);
            if (greetings.length && !card.fields.greeting) {
              card.fields.greeting = greetings[0];
              card.fields.altGreetings = [...new Set(greetings.slice(1))].filter((g) => g !== greetings[0]);
            }
            card.recovered = true;
          }
        } catch (e) {
          card.recoverError = (e && (e.friendly || e.message)) || "Recovery failed.";
        }
      }
    }

    if (opts.deep && card.scriptRefs.length) {
      let done = 0;
      for (const ref of card.scriptRefs) {
        // Private lorebooks are already counted in privateLorebooks (set in
        // normalizeCharacter); just skip fetching them here. Don't re-count.
        if (ref.isPublic === false) continue;
        if (onProgress) {
          onProgress("Fetching lorebook " + ++done + "/" + card.scriptRefs.length + "...");
        }
        try {
          const book = await fetchScript(ref, card.creator);
          if (book.entries.length) card.lorebooks.push(book);
        } catch {
          card.failedLorebooks++;
        }
      }
    }
    return card;
  }

  const clean = (value, creator) => stripAttributionBoilerplate(value, creator);

  NS.scraper = {
    currentCharacterId,
    readBearer,
    scanCharacter,
    normalizeCharacter,
    normalizeEntry,
    stripAttributionBoilerplate,
  };
})();
