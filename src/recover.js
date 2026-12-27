// Recovers a HIDDEN JanitorAI character definition for a character the signed-in
// account can view. The creator's "show definition" toggle only hides the fields
// in the public API; the site still sends them to the model to run the character.
// This opens a throwaway chat, sends one probe message, and asks JanitorAI to
// assemble the prompt with a dummy proxy config (model "TEST", url proxy.invalid)
// so no real model is ever called. The definition comes back inside that prompt.
// The throwaway chat is deleted afterwards, guarded so only the chat this run
// created can be removed.
//
// Format-learning, payload-building and the delete guard are vendored (MIT) from
// the "JanitorAI & Saucepan Character Card Scraper" userscript, trimmed to the
// JanitorAI path with the dummy proxy hardcoded.
(function () {
  "use strict";

  const NS = (window.JAIX = window.JAIX || {});

  const JANI_HOST = "jani.com";
  function baseUrl() {
    return location.hostname === JANI_HOST ? "https://" + JANI_HOST : "https://janitorai.com";
  }

  const DUMMY_ID = "fb2243b3-6ed6-4722-8935-4fca69bfc420";
  const PERSONA_SAMPLE = "JanitorFormatUserPersona";
  const SAMPLES = { description: "CharPersonality", scenario: "CharScenario", mesExample: "CharExampleDialogue" };
  const FIELD_KEYS = [...Object.keys(SAMPLES), "userPersona"];
  const MAX = 32768;
  const CACHE_KEY = "aicc-janitor-format-v1";
  const FUTURE_SKEW = 12e4;
  const PAST_SKEW = 12e4;

  // ── tiny helpers ───────────────────────────────────────────────────────────
  const isObj = (v) => v !== null && typeof v === "object";
  const isPlain = (v) => isObj(v) && !Array.isArray(v);
  const asStr = (v) => (typeof v === "string" ? v : "");
  const trim = (v) => (typeof v === "string" ? v.trim() : "");
  const optStr = (v) => trim(v) || null;
  const bool = (v, f = false) => (typeof v === "boolean" ? v : f);
  const normNewlines = (t) => t.replace(/\r\n?/g, "\n");

  function chatId(v) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    const s = trim(v);
    if (!s) return null;
    if (/^\d+$/.test(s)) {
      const n = Number(s);
      if (Number.isFinite(n)) return n;
    }
    return s;
  }

  function newId() {
    return (crypto.randomUUID && crypto.randomUUID()) ||
      "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
  }
  function marker() {
    const b = crypto.getRandomValues(new Uint8Array(16));
    return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  }

  // ── request transport (POST-capable, tracks server time) ────────────────────
  let serverOffset = 0;
  const now = () => Date.now() + serverOffset;

  async function request(path, { method = "GET", body, signal } = {}) {
    const headers = { Accept: "application/json, text/plain, */*" };
    const bearer = NS.scraper && NS.scraper.readBearer && NS.scraper.readBearer();
    if (bearer) headers.Authorization = "Bearer " + bearer;
    if (body !== undefined && body !== null && typeof body !== "string") {
      headers["content-type"] = "application/json";
      body = JSON.stringify(body);
    }
    const res = await fetch(baseUrl() + path, { method, headers, body, credentials: "include", signal });
    try {
      const d = Date.parse(res.headers.get("date"));
      if (Number.isFinite(d)) serverOffset = d - Date.now();
    } catch {}
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { rawText: text };
      }
    }
    if (!res.ok) {
      const err = new Error("HTTP " + res.status);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  const api = {
    getCharacter: (id) => request("/hampter/characters/" + encodeURIComponent(id)),
    getChat: (id) => request("/hampter/chats/" + encodeURIComponent(id)),
    deleteChat: (id) => request("/hampter/chats/" + encodeURIComponent(id), { method: "DELETE" }),
    generateAlpha: (payload) => request("/generateAlpha", { method: "POST", body: payload }),
    async createChat(characterId) {
      const payload = await request("/hampter/chats", { method: "POST", body: { character_id: characterId } });
      const id = chatId(payload && (payload.chat ? payload.chat.id : payload.id));
      if (id === null) throw new Error("Unable to resolve chat ID from create-chat response.");
      return { chatId: id, payload };
    },
    sendMessage(id, message, opts = {}) {
      return request("/hampter/chats/" + encodeURIComponent(id) + "/messages", {
        method: "POST",
        body: buildSendBody(id, { ...opts, message }),
      });
    },
  };

  function buildSendBody(id, payload) {
    const src = isPlain(payload) ? payload : {};
    const resolved = chatId(src.chat_id ?? src.chatId ?? id);
    const body = {
      is_bot: bool(src.is_bot ?? src.isBot, false),
      is_main: bool(src.is_main ?? src.isMain, true),
      message: typeof src.message === "string" ? src.message : "",
      chat_id: resolved,
    };
    const cid = trim(src.character_id ?? src.characterId);
    if (cid) body.character_id = cid;
    if (Array.isArray(src.script_ids ?? src.scriptIds)) body.script_ids = (src.script_ids ?? src.scriptIds);
    return body;
  }

  // ── generateAlpha context (dummy proxy, no real model) ──────────────────────
  function dummyContext(userId) {
    return {
      profile: { id: userId, name: "User", user_appearance: "", user_name: "User" },
      userConfig: {
        allow_mobile_nsfw: false,
        api: "openai",
        bad_words: [],
        generation_settings: { max_new_token: 600, temperature: 0.85 },
        llm_prompt: "",
        open_ai_jailbreak_prompt: "",
        proxy_global_prompt: "",
        open_ai_mode: "proxy",
        open_ai_reverse_proxy: "https://proxy.invalid",
        openAiModel: "TEST",
        reverseProxyKey: "TEST",
      },
      forcedPromptGenerationCacheRefetch: { character: false, chat: false, profile: false, script: false },
    };
  }
  async function runtimeContext() {
    let userId = "user";
    try {
      const token = NS.scraper && NS.scraper.readBearer && NS.scraper.readBearer();
      const parts = token && token.split(".");
      if (parts && parts.length >= 2) {
        const parsed = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (parsed && parsed.sub) userId = parsed.sub;
      }
    } catch {}
    return dummyContext(userId);
  }

  // ── payload building (vendored) ─────────────────────────────────────────────
  function chatSource(chatPayload, chat) {
    const direct = isPlain(chat) ? chat : {};
    if (Object.keys(direct).length) return direct;
    const nested = isPlain(chatPayload && chatPayload.chat) ? chatPayload.chat : {};
    if (Object.keys(nested).length) return nested;
    return isPlain(chatPayload) ? chatPayload : {};
  }
  function buildChat(chatPayload, chat) {
    const src = chatSource(chatPayload, chat);
    const out = {
      character_id: asStr(src.character_id ?? src.characterId).trim(),
      id: chatId(src.id ?? src.chat_id ?? src.chatId),
      summary: asStr(src.summary),
      user_id: asStr(src.user_id ?? src.userId).trim(),
    };
    if (!out.character_id) throw new Error("GenerateAlpha payload requires a character_id.");
    if (out.id === null) throw new Error("GenerateAlpha payload requires a chat ID.");
    const persona = optStr(src.persona_id ?? src.personaId);
    if (persona) out.persona_id = persona;
    return out;
  }
  function buildMessage(candidate, characterId) {
    const src = isPlain(candidate) ? candidate : {};
    const message = typeof src.message === "string" ? src.message : "";
    if (!message.trim()) return null;
    const cid = chatId(src.chat_id ?? src.chatId);
    const mid = chatId(src.id);
    if (cid === null || mid === null) return null;
    const isBot = bool(src.is_bot ?? src.isBot, false);
    const out = {
      chat_id: cid,
      created_at: asStr(src.created_at ?? src.createdAt),
      id: mid,
      is_bot: isBot,
      is_main: bool(src.is_main ?? src.isMain, true),
      message,
    };
    const resolvedCid = optStr(src.character_id ?? src.characterId) || optStr(characterId);
    if (isBot && resolvedCid) out.character_id = resolvedCid;
    return out;
  }
  function latestMessage(resp) {
    if (Array.isArray(resp)) {
      for (let i = resp.length - 1; i >= 0; i--) if (isPlain(resp[i])) return resp[i];
      return null;
    }
    return isPlain(resp) ? resp : null;
  }
  function buildProfile(profile) {
    if (!isPlain(profile)) return null;
    const out = { name: profile._anchor || marker() };
    const id = optStr(profile.id);
    const appearance = optStr(profile.user_appearance ?? profile.userAppearance);
    const userName = optStr(profile.user_name ?? profile.userName);
    if (id) out.id = id;
    if (appearance) out.user_appearance = appearance;
    if (userName) out.user_name = userName;
    return out;
  }
  function buildProfiles(messages, profile) {
    const profiles = [];
    const personaIds = new Set();
    let hasProfile = false;
    for (const m of messages) {
      if (m.is_bot) continue;
      if (m.persona_id) personaIds.add(m.persona_id);
      else hasProfile = true;
    }
    if (hasProfile || personaIds.size === 0) {
      const p = { name: profile.name, type: "profile" };
      if (profile.user_appearance) p.appearance = profile.user_appearance;
      if (profile.id) p.id = profile.id;
      if (profile.user_name) p.user_name = profile.user_name;
      profiles.push(p);
    }
    for (const id of personaIds) profiles.push({ id, name: "Unknown persona", type: "persona" });
    return profiles;
  }
  // Dummy proxy, always. The definition rides in the assembled prompt, so the
  // generation never needs to reach a real model.
  function hardProxy(base) {
    return {
      ...(isPlain(base) ? base : {}),
      api: "openai",
      llm_prompt: "",
      open_ai_jailbreak_prompt: "",
      proxy_global_prompt: "",
      open_ai_mode: "proxy",
      open_ai_reverse_proxy: "https://proxy.invalid",
      openAiModel: "TEST",
      reverseProxyKey: "TEST",
    };
  }
  function buildPayload({ chatPayload, chat, chatMessages, messageResponse, profile, userConfig, forcedPromptGenerationCacheRefetch }) {
    const normalizedChat = buildChat(chatPayload, chat);
    const base = Array.isArray(chatMessages) ? chatMessages
      : Array.isArray(chatPayload && chatPayload.chatMessages) ? chatPayload.chatMessages : [];
    const baseMessages = base.map((m) => buildMessage(m, normalizedChat.character_id)).filter(Boolean);
    const latest = buildMessage(latestMessage(messageResponse), normalizedChat.character_id);
    if (!latest) throw new Error("GenerateAlpha payload requires latest user message context.");
    const messages = [...baseMessages];
    if (!messages.some((m) => m.id === latest.id)) messages.push(latest);
    if (!messages.length) throw new Error("GenerateAlpha payload requires at least one chat message.");
    const normalizedProfile = buildProfile(profile);
    if (!normalizedProfile) throw new Error("GenerateAlpha payload requires profile context.");
    return {
      chat: normalizedChat,
      chatMessages: messages,
      clientPlatform: "web",
      forcedPromptGenerationCacheRefetch: { ...(isPlain(forcedPromptGenerationCacheRefetch) ? forcedPromptGenerationCacheRefetch : {}) },
      generateMode: "NEW",
      generateType: "CHAT",
      profile: normalizedProfile,
      profiles: buildProfiles(messages, normalizedProfile),
      userConfig: hardProxy(userConfig),
    };
  }
  function defaultPayload({ chatPayload, messageResponse, ctx }) {
    return buildPayload({
      chatPayload,
      messageResponse,
      profile: ctx && ctx.profile,
      userConfig: ctx && ctx.userConfig,
      forcedPromptGenerationCacheRefetch: ctx && ctx.forcedPromptGenerationCacheRefetch,
    });
  }

  // ── format learning (vendored) ──────────────────────────────────────────────
  const isWhitespace = (v) => typeof v === "string" && v.length <= MAX && !v.includes("\r") && /^\s*$/.test(v);
  const validName = (v) => typeof v === "string" && v.length > 0 && v.length <= MAX && v.trim() === v && !v.startsWith("/") && !/[<>\r\n]/.test(v);
  // Like validName but tolerant of surrounding whitespace: JanitorAI substitutes {{char}} with the raw,
  // untrimmed chat_name, so a composed section tag such as <Max 's Persona> can carry leading/trailing spaces.
  const validSectionName = (v) => typeof v === "string" && v.trim().length > 0 && v.length <= MAX && !v.startsWith("/") && !/[<>\r\n]/.test(v);

  function formatError(message, code = "JANITOR_FORMAT_MISMATCH") {
    return Object.assign(new Error(message), { code, detail: message });
  }
  function capturedSystem(payload) {
    const systems = Array.isArray(payload && payload.messages)
      ? payload.messages.filter((m) => m && m.role === "system") : [];
    if (systems.length !== 1 || typeof systems[0].content !== "string" || !systems[0].content.trim()) {
      throw formatError("The captured response is missing a single readable character text.", "JANITOR_INVALID_MESSAGES");
    }
    return normNewlines(systems[0].content);
  }
  function nextBoundary(system, entries, cursor, includeClosers) {
    let next = null;
    for (const entry of entries) {
      for (const closing of includeClosers ? [false, true] : [false]) {
        const literal = "<" + (closing ? "/" : "") + entry.name + ">";
        const start = system.indexOf(literal, cursor);
        if (start !== -1 && (!next || start < next.start)) next = { ...entry, start, end: start + literal.length, closing };
      }
    }
    return next;
  }
  function readSections(system, entries) {
    const sections = [];
    let cursor = 0;
    let boundary;
    while ((boundary = nextBoundary(system, entries, cursor, true))) {
      if (boundary.closing || sections.some((s) => s.field === boundary.field)) {
        throw formatError("The character text contains duplicate or ambiguous character sections.");
      }
      const opener = "<" + boundary.name + ">";
      const closer = "</" + boundary.name + ">";
      const candidates = [];
      let depth = 1;
      cursor = boundary.end;
      let next = null;
      while (cursor < system.length) {
        const closeStart = system.indexOf(closer, cursor);
        const nestedStart = system.indexOf(opener, cursor);
        next = depth === 1 && candidates.length ? nextBoundary(system, entries, cursor, false) : null;
        if (next && (closeStart === -1 || next.start < closeStart)) break;
        if (closeStart === -1) break;
        if (nestedStart !== -1 && nestedStart < closeStart) {
          depth++;
          cursor = nestedStart + opener.length;
        } else {
          cursor = closeStart + closer.length;
          if (depth > 1) depth--;
          else candidates.push({ closeStart, end: cursor });
        }
      }
      const selected = candidates[candidates.length - 1];
      if (!selected || depth !== 1 ||
        (candidates.length > 1 && !/^\s*$/.test(system.slice(selected.end, next ? next.start : system.length)))) {
        throw formatError("The character text contains an incomplete or ambiguous character section.");
      }
      sections.push({ ...boundary, openEnd: boundary.end, ...selected });
      cursor = selected.end;
    }
    return sections;
  }
  function exactKeys(value, keys) {
    return isPlain(value) && Object.keys(value).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(value, k));
  }
  function isFormat(value) {
    try {
      if (!exactKeys(value, ["version", "characterName", "preamble", "suffix", "fields"]) ||
        value.version !== 1 || !validName(value.characterName) || !isWhitespace(value.preamble) ||
        !isWhitespace(value.suffix) || !Array.isArray(value.fields) || value.fields.length !== FIELD_KEYS.length) return false;
      const keys = new Set();
      const names = new Set();
      for (const [index, entry] of value.fields.entries()) {
        if (!exactKeys(entry, ["field", "nameParts", "separator"]) || !FIELD_KEYS.includes(entry.field) ||
          keys.has(entry.field) || !isWhitespace(entry.separator) || (index === 0 && entry.separator !== "") ||
          !Array.isArray(entry.nameParts) || !entry.nameParts.length || entry.nameParts.length > 128 ||
          !entry.nameParts.every((p) => typeof p === "string" && p.length <= MAX && !/[<>\r\n]/.test(p))) return false;
        const name = entry.nameParts.join(value.characterName);
        if (!validName(name) || names.has(name) ||
          [...Object.values(SAMPLES), PERSONA_SAMPLE].some((sample) => name.includes(sample))) return false;
        const canonical = name.split(value.characterName);
        if (canonical.length !== entry.nameParts.length || canonical.some((p, i) => p !== entry.nameParts[i])) return false;
        names.add(name);
        keys.add(entry.field);
      }
      return true;
    } catch {
      return false;
    }
  }
  function readFields(system, format, characterName) {
    if (!isFormat(format)) throw formatError("The JanitorAI format has not been learned yet.", "JANITOR_FORMAT_REQUIRED");
    if (typeof system !== "string" ||
      typeof characterName !== "string" || !characterName.trim() ||
      characterName.length > MAX || /[<>\r\n]/.test(characterName)) {
      throw formatError("The character text or its supplied chat name could not be read.");
    }
    const text = normNewlines(system);
    const entries = format.fields.map((entry) => ({ ...entry, name: entry.nameParts.join(characterName) }));
    if (entries.some((e) => !validSectionName(e.name)) || new Set(entries.map((e) => e.name)).size !== entries.length) {
      throw formatError("The supplied chat name makes the character sections indistinguishable.");
    }
    const sections = readSections(text, entries);
    const result = { description: "", scenario: "", mesExample: "" };
    for (const section of sections) {
      if (section.field !== "userPersona") result[section.field] = text.slice(section.openEnd, section.closeStart);
    }
    if (!sections.length) throw formatError("The character text does not contain any recognized character sections.");
    return result;
  }
  function learnFormat(payload, characterName, personaSample) {
    if (!validName(characterName) || typeof personaSample !== "string" || !personaSample.trim() ||
      personaSample.length > MAX || /[<>\r\n]/.test(personaSample)) {
      throw formatError("The test card chat name or user persona sample is invalid.");
    }
    const system = capturedSystem(payload);
    const samples = { ...SAMPLES, userPersona: personaSample };
    for (const [, sample] of Object.entries(samples)) {
      const first = system.indexOf(sample);
      if (first === -1 || system.indexOf(sample, first + 1) !== -1) {
        throw formatError("The test card response must contain each sample exactly once.");
      }
    }
    const sections = Object.entries(samples).map(([field, sample]) => {
      const start = system.indexOf(sample);
      const before = system.slice(0, start);
      const opening = /<([^<>\r\n]+)>$/.exec(before);
      if (!opening || !validName(opening[1]) || !system.startsWith("</" + opening[1] + ">", start + sample.length)) {
        throw formatError("The test card samples must each fill one complete paired section.");
      }
      return { field, name: opening[1], start: opening.index, end: start + sample.length + opening[1].length + 3 };
    }).sort((a, b) => a.start - b.start);
    let prev = 0;
    const ws = (t) => (/^\s*$/.test(t) ? t : "");
    const fields = sections.map((section, index) => {
      if (section.start < prev) throw formatError("The test card response contains overlapping character sections.");
      const separator = index === 0 ? "" : ws(system.slice(prev, section.start));
      prev = section.end;
      return { field: section.field, nameParts: section.name.split(characterName), separator };
    });
    const format = {
      version: 1,
      characterName,
      preamble: ws(system.slice(0, sections[0].start)),
      suffix: ws(system.slice(sections[sections.length - 1].end)),
      fields,
    };
    if (!isFormat(format)) throw formatError("The test card response has ambiguous character sections.");
    const roundTrip = readFields(system, format, characterName);
    if (Object.entries(SAMPLES).some(([k, v]) => roundTrip[k] !== v)) {
      throw formatError("The test card fields could not be read back reliably.");
    }
    return format;
  }

  function characterName(payload) {
    const name = payload && (payload.chat_name || payload.name);
    if (typeof name !== "string" || !name.trim()) throw formatError("The character response is missing its chat name.");
    return name; // JanitorAI substitutes {{char}} with the raw, untrimmed chat_name, so keep surrounding whitespace for section matching
  }

  // JanitorAI substitutes {{user}} with the persona name and {{char}} with the
  // character name before it builds the prompt. Put the macros back so the
  // recovered card is portable instead of carrying our throwaway persona id and
  // a hardcoded character name.
  function escapeRe(v) {
    return v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function restoreMacro(text, anchor, macro) {
    const a = asStr(anchor).trim();
    if (!a || a.length < 2) return text;
    const esc = escapeRe(a);
    return asStr(text)
      .replace(new RegExp("\\b" + esc + "(?:'|’)s\\b", "g"), macro + "'s")
      .replace(new RegExp("\\b" + esc + "\\b", "g"), macro);
  }
  function restoreMacros(text, persona, charName) {
    return restoreMacro(restoreMacro(text, persona, "{{user}}"), charName, "{{char}}");
  }

  function openingBotMessage(chatPayload) {
    for (const m of (chatPayload && chatPayload.chatMessages) || []) {
      if (m && m.is_bot === true && m.is_main !== false) {
        const t = asStr(m.message).trim();
        if (t) return t;
      }
    }
    return null;
  }
  function collectGreetings(chatPayload, characterData) {
    const char = (chatPayload && chatPayload.character) || characterData || {};
    const out = [];
    const push = (v) => {
      const t = asStr(v).trim();
      if (t && !out.includes(t)) out.push(t);
    };
    push(char.first_message);
    push(openingBotMessage(chatPayload));
    (Array.isArray(char.first_messages) ? char.first_messages : []).forEach(push);
    return out;
  }

  function parseFields(rawPayload, characterPayload, format) {
    const system = capturedSystem(rawPayload);
    const fields = readFields(system, format, characterName(characterPayload));
    const expected = [
      ["description", "personality_tokens"],
      ["scenario", "scenario_tokens"],
      ["mesExample", "example_dialog_tokens"],
    ];
    for (const [field, key] of expected) {
      const count = characterPayload && characterPayload.token_counts && characterPayload.token_counts[key];
      if (!Number.isSafeInteger(count) || count < 0) continue;
      const present = Boolean(fields[field] && fields[field].trim());
      if (count > 0 && !present) throw formatError("A field reported by JanitorAI is missing from the captured response.");
    }
    return fields;
  }

  // ── format cache (localStorage) ─────────────────────────────────────────────
  function loadFormat() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const value = JSON.parse(raw);
      if (isFormat(value)) return value;
      localStorage.removeItem(CACHE_KEY);
    } catch {}
    return null;
  }
  function saveFormat(format) {
    try {
      if (isFormat(format)) localStorage.setItem(CACHE_KEY, JSON.stringify(format));
    } catch {}
  }

  // ── delete guard (vendored) ─────────────────────────────────────────────────
  function toTimestamp(v) {
    const t = Date.parse(asStr(v));
    return Number.isFinite(t) ? t : null;
  }
  function markerInChat(chatPayload, runMarker) {
    const messages = Array.isArray(chatPayload && chatPayload.chatMessages) ? chatPayload.chatMessages : [];
    const needle = asStr(runMarker);
    if (!needle) return false;
    return messages.some((m) => !(m && m.is_bot) && asStr(m && m.message).includes(needle));
  }
  // Only ever delete the chat THIS run created: id, character, ownership,
  // creation time inside the run window, and our run marker must all match.
  function safeToDelete({ runContext, chatPayload, expectedCharacterId, sessionUserId }) {
    const chat = (chatPayload && chatPayload.chat) || {};
    if (String(chat.id) !== String(runContext.createdChatId)) return false;
    if (!expectedCharacterId || asStr(chat.character_id) !== asStr(expectedCharacterId)) return false;
    const created = toTimestamp(chat.created_at);
    const earliest = runContext.runStartMs - PAST_SKEW;
    const latest = now() + FUTURE_SKEW;
    if (!Number.isFinite(created) || created < earliest || created > latest) return false;
    if (sessionUserId && asStr(chat.user_id) !== asStr(sessionUserId)) return false;
    if (!markerInChat(chatPayload, runContext.runMarker)) return false;
    return true;
  }
  async function guardedDelete({ runContext, chatPayload, expectedCharacterId, sessionUserId, force }) {
    if (!runContext.createdChatId) return;
    let payload = chatPayload;
    try {
      if (!payload) payload = await api.getChat(runContext.createdChatId);
    } catch (e) {
      if (force) {
        await api.deleteChat(runContext.createdChatId);
      }
      return;
    }
    if (safeToDelete({ runContext, chatPayload: payload, expectedCharacterId, sessionUserId }) || force) {
      await api.deleteChat(runContext.createdChatId);
    }
  }

  // ── format: learn from the dummy test card ──────────────────────────────────
  async function ensureFormat(ctx, onProgress) {
    const cached = loadFormat();
    if (cached) return cached;
    if (onProgress) onProgress("Learning JanitorAI format...");
    const runContext = { runId: newId(), runStartMs: now(), createdChatId: null, runMarker: null };
    runContext.runMarker = marker();
    let chatPayload = null;
    let failure = null;
    let format;
    try {
      const character = await api.getCharacter(DUMMY_ID);
      if (!character || character.id !== DUMMY_ID) throw formatError("The test card response did not match the requested card.");
      if (character.allow_proxy === false) throw formatError("The test card no longer allows the connection needed to read its format.");
      const name = characterName(character);
      const boot = await api.createChat(DUMMY_ID);
      runContext.createdChatId = boot.chatId;
      const messageResponse = await api.sendMessage(boot.chatId, runContext.runMarker, {
        characterId: DUMMY_ID, scriptIds: [], metadata: { persona_id: null },
      });
      chatPayload = await api.getChat(boot.chatId);
      const personaSample = marker();
      const payload = defaultPayload({
        chatPayload,
        messageResponse,
        ctx: {
          ...ctx,
          profile: { ...ctx.profile, user_appearance: personaSample },
          forcedPromptGenerationCacheRefetch: { character: false, chat: false, profile: false, script: false },
        },
      });
      const response = await api.generateAlpha(payload);
      format = learnFormat(response, name, personaSample);
      saveFormat(format);
    } catch (e) {
      failure = e;
    } finally {
      await guardedDelete({
        runContext,
        chatPayload,
        expectedCharacterId: DUMMY_ID,
        sessionUserId: ctx.profile && ctx.profile.id,
        force: Boolean(failure),
      }).catch(() => {});
    }
    if (failure) throw failure;
    return format;
  }

  // ── public: recover hidden fields for a real character ──────────────────────
  async function recoverFields(characterData, opts = {}) {
    const onProgress = typeof opts.onProgress === "function" ? opts.onProgress : null;
    const id = characterData && characterData.id;
    if (!id) return null;
    const ctx = await runtimeContext();
    let format;
    try {
      format = await ensureFormat(ctx, onProgress);
    } catch (e) {
      const err = new Error(e.message);
      err.friendly = "Couldn't read JanitorAI's prompt format, so the hidden definition can't be recovered right now.";
      throw err;
    }

    const anchor = marker();
    const rctx = { ...ctx, profile: { ...ctx.profile, _anchor: anchor } };
    const charName = characterData.chat_name || characterData.name || "";
    const runContext = { runId: newId(), runStartMs: now(), createdChatId: null, runMarker: null };
    runContext.runMarker = marker();
    let chatPayload = null;
    let failure = null;
    let fields = null;
    try {
      if (onProgress) onProgress("Opening session...");
      const boot = await api.createChat(id);
      runContext.createdChatId = boot.chatId;
      if (onProgress) onProgress("Reading hidden definition...");
      const messageResponse = await api.sendMessage(boot.chatId, runContext.runMarker, {
        characterId: id, scriptIds: [], metadata: { persona_id: null },
      });
      chatPayload = await api.getChat(boot.chatId);
      const payload = defaultPayload({ chatPayload, messageResponse, ctx: rctx });
      const response = await api.generateAlpha(payload);
      if (onProgress) onProgress("Extracting fields...");
      try {
        fields = parseFields(response, characterData, format);
      } catch (e) {
        // Format drifted: relearn once and retry.
        if (e && (e.code === "JANITOR_FORMAT_MISMATCH" || e.code === "JANITOR_INVALID_MESSAGES" || e.code === "JANITOR_FORMAT_REQUIRED")) {
          try {
            localStorage.removeItem(CACHE_KEY);
          } catch {}
          const relearned = await ensureFormat(ctx, onProgress);
          fields = parseFields(response, characterData, relearned);
        } else {
          throw e;
        }
      }
      // Put {{user}}/{{char}} back, and recover greetings the hidden API omitted.
      const restore = (t) => restoreMacros(t, anchor, charName);
      fields.description = restore(fields.description);
      fields.scenario = restore(fields.scenario);
      fields.mesExample = restore(fields.mesExample);
      fields.greetings = collectGreetings(chatPayload, characterData).map(restore);
    } catch (e) {
      failure = e;
    } finally {
      await guardedDelete({
        runContext,
        chatPayload,
        expectedCharacterId: id,
        sessionUserId: ctx.profile && ctx.profile.id,
        force: Boolean(failure),
      }).catch(() => {});
    }
    if (failure) {
      if (failure.status === 400 || failure.status === 403) {
        failure.friendly =
          "JanitorAI wouldn't run this character (it may have proxy connections disabled), so the hidden definition can't be recovered.";
      }
      throw failure;
    }
    return fields;
  }

  NS.recover = { recoverFields, _test: { learnFormat, readFields, parseFields, isFormat, restoreMacros } };
})();
