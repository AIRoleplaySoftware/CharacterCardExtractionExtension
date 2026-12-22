(function () {
  "use strict";

  const NS = (window.JAIX = window.JAIX || {});

  const FIELD_LABELS = {
    description: "Description",
    personality: "Personality",
    scenario: "Scenario",
    greeting: "Greeting",
    altGreetings: "Alternate greeting",
    exampleDialogue: "Example dialogue",
  };

  function toBlocks(card) {
    const blocks = [];
    const f = card.fields || {};

    // One selectable block per field. (Alternate greetings are already separate
    // array items, handled below.)
    const pushField = (key, text) => {
      const trimmed = String(text || "").replace(/\r\n?/g, "\n").trim();
      if (!trimmed) return;
      blocks.push({
        id: "field:" + key + ":0",
        kind: "field",
        field: key,
        label: FIELD_LABELS[key] || key,
        text: trimmed,
      });
    };

    pushField("greeting", f.greeting);
    (f.altGreetings || []).forEach((g, i) =>
      blocks.push({
        id: "alt:" + i,
        kind: "field",
        field: "altGreetings",
        label: FIELD_LABELS.altGreetings,
        text: g,
      }),
    );
    pushField("description", f.description);
    pushField("personality", f.personality);
    pushField("scenario", f.scenario);
    pushField("exampleDialogue", f.exampleDialogue);

    (card.lorebooks || []).forEach((book, bi) => {
      (Array.isArray(book.entries) ? book.entries : []).forEach((entry, ei) => {
        blocks.push({
          id: "lore:" + bi + ":" + ei,
          kind: "lorebook",
          bookIndex: bi,
          entryIndex: ei,
          label: entry.comment || (entry.keys || []).join(", ") || "Entry",
          keys: entry.keys || [],
          text: entry.content,
          entry,
        });
      });
    });

    return blocks;
  }

  const on = (block, included) => !included || included.has(block.id);

  function rebuild(card, blocks, included) {
    const fields = {
      description: [],
      personality: [],
      scenario: [],
      greeting: [],
      altGreetings: [],
      exampleDialogue: [],
    };
    const entries = [];
    for (const b of blocks) {
      if (!on(b, included)) continue;
      if (b.kind === "field") fields[b.field].push(b.text);
      else entries.push(b.entry);
    }
    return {
      name: card.name,
      creator: card.creator,
      charUiName: card.charUiName || "",
      notes: card.notes || "",
      avatarUrl: card.avatarUrl,
      nsfw: card.nsfw,
      tags: card.tags || [],
      description: fields.description.join("\n\n"),
      personality: fields.personality.join("\n\n"),
      scenario: fields.scenario.join("\n\n"),
      greeting: fields.greeting.join("\n\n"),
      altGreetings: fields.altGreetings,
      exampleDialogue: fields.exampleDialogue.join("\n\n"),
      entries,
    };
  }

  function tavernCardV2(card, blocks, included) {
    const c = rebuild(card, blocks, included);
    const book =
      c.entries.length > 0
        ? {
            name: c.name + " lorebook",
            entries: c.entries.map((e, i) => ({
              keys: e.keys || [],
              secondary_keys: e.secondaryKeys || [],
              content: e.content || "",
              comment: e.comment || "",
              enabled: e.enabled !== false,
              insertion_order: Number.isFinite(e.order) ? e.order : i,
              case_sensitive: !!e.caseSensitive,
              constant: !!e.constant,
              selective: e.selective !== false,
              position: e.before ? "before_char" : "after_char",
              extensions: {
                position: e.before ? 0 : 1,
                probability: Number.isFinite(e.probability) ? e.probability : 100,
                useProbability: true,
                match_whole_words: e.matchWholeWords !== false,
                case_sensitive: !!e.caseSensitive,
                group: e.group || "",
              },
            })),
          }
        : undefined;
    return {
      spec: "chara_card_v2",
      spec_version: "2.0",
      data: {
        name: c.name,
        description: c.description,
        personality: c.personality,
        scenario: c.scenario,
        first_mes: c.greeting,
        mes_example: c.exampleDialogue,
        creator_notes: c.notes || "",
        system_prompt: "",
        post_history_instructions: "",
        alternate_greetings: c.altGreetings || [],
        tags: c.tags || [],
        creator: c.creator || "",
        character_version: "",
        extensions: c.avatarUrl ? { avatar: c.avatarUrl } : {},
        ...(book ? { character_book: book } : {}),
      },
    };
  }

  function worldInfoEntries(sourceEntries) {
    const entries = {};
    sourceEntries.forEach((entry, index) => {
      entries[index] = {
        uid: index,
        key: entry.keys || [],
        keysecondary: entry.secondaryKeys || [],
        comment: entry.comment || "",
        content: entry.content || "",
        constant: !!entry.constant,
        selective: entry.selective !== false,
        order: Number.isFinite(entry.order) ? entry.order : index,
        position: entry.before ? 0 : 1,
        disable: entry.enabled === false,
        caseSensitive: !!entry.caseSensitive,
        matchWholeWords: entry.matchWholeWords !== false,
        probability: Number.isFinite(entry.probability) ? entry.probability : 100,
        useProbability: true,
        group: entry.group || "",
      };
    });
    return entries;
  }

  function lorebookJson(card, blocks, included) {
    const c = rebuild(card, blocks, included);
    return {
      name: c.name + " lorebook",
      entries: worldInfoEntries(c.entries),
    };
  }

  function lorebooksSeparate(card, blocks, included) {
    const books = card.lorebooks || [];
    const byBook = new Map();
    for (const b of blocks) {
      if (b.kind !== "lorebook" || !on(b, included)) continue;
      if (!byBook.has(b.bookIndex)) byBook.set(b.bookIndex, []);
      byBook.get(b.bookIndex).push(b.entry);
    }
    const out = [];
    for (const [bi, chosen] of byBook) {
      if (!chosen.length) continue;
      const src = books[bi] || {};
      const name = src.name || card.name + " lorebook";
      out.push({
        name,
        json: {
          name,
          description: src.description || "",
          entries: worldInfoEntries(chosen),
        },
      });
    }
    return out;
  }

  function aiccEntries(sourceEntries) {
    return sourceEntries.map((e, i) => {
      const before = !!e.before;
      const secondary = e.secondaryKeys || [];
      return {
        id: i,
        keys: e.keys || [],
        secondary_keys: secondary,
        comment: e.comment || "",
        content: e.content || "",
        constant: !!e.constant,
        selective: e.selective !== false && secondary.length > 0,
        insertion_order: Number.isFinite(e.order) ? e.order : 100,
        enabled: e.enabled !== false,
        position: before ? "before_char" : "after_char",
        use_regex: false,
        extensions: {
          position: before ? 0 : 1,
          depth: 4,
          probability: Number.isFinite(e.probability) ? e.probability : 100,
          useProbability: true,
          selectiveLogic: 0,
          exclude_recursion: false,
          prevent_recursion: false,
          delay_until_recursion: false,
          group: e.group || "",
          role: 0,
          match_whole_words: e.matchWholeWords !== false,
        },
      };
    });
  }

  function splitExamples(text) {
    return String(text || "")
      .split(/<START>/i)
      .map((t) => t.trim())
      .filter(Boolean);
  }

  function newId() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
    return "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
      (c ^ (Math.random() * 16) >> (c / 4)).toString(16),
    );
  }

  // AICC card (spec "aicc_card" 1.0). JanitorAI has no appearance/rules/background
  // split: the definition -> general_description, scenario -> world_setting_context,
  // the creator bio -> metadata.notes. personality.core stays empty.
  function aiccCard(card, blocks, included) {
    const c = rebuild(card, blocks, included);
    return {
      spec: "aicc_card",
      spec_version: "1.0",
      id: newId(),
      data: {
        name: c.name,
        general_description: c.description,
        appearance: "",
        personality: {
          core: c.personality,
          behavior_rules: [],
          speech_style: { tone: "", verbosity: "", format: "", patterns: [] },
        },
        background_history: "",
        world_setting_context: c.scenario,
        dialogue: {
          greetings: [c.greeting, ...(c.altGreetings || [])].filter(Boolean),
          dialogue_examples: splitExamples(c.exampleDialogue),
          group_only_greetings: [],
        },
        prompts: {
          system_prompt: "",
          post_history_instructions: "",
          depth_prompt: { text: "", depth: 4, role: "system" },
        },
        world: {
          worldbook_name: c.entries.length ? c.name + " lorebook" : "",
          worldbook_entries: aiccEntries(c.entries),
        },
        metadata: {
          card_format: "AICC-Chat",
          char_ui_name: c.charUiName || "",
          creator: c.creator || "",
          notes: c.notes || "",
          version: "",
          tags: c.tags || [],
        },
      },
    };
  }

  // Rough token estimate (~4 chars/token, the usual LLM heuristic). Good enough
  // to compare against JanitorAI's reported counts and flag a short/missing field.
  function estimateTokens(text) {
    const t = String(text || "").trim();
    if (!t) return 0;
    return Math.round(t.length / 4);
  }

  // Compare JanitorAI's reported per-field token counts against the extracted
  // text. `count` counts tokens of a string (the Llama 3 tokenizer when loaded,
  // otherwise the estimate). Returns one row per reported field, plus a total.
  function tokenReport(card, count) {
    const countFn = typeof count === "function" ? count : estimateTokens;
    const tc = card && card.tokenCounts;
    if (!tc) return null;
    const f = card.fields || {};
    const greetings = [f.greeting, ...(f.altGreetings || [])].filter(Boolean).join("\n");
    const rows = [
      ["Definition", tc.personality_tokens, f.description],
      ["Scenario", tc.scenario_tokens, f.scenario],
      ["First message", tc.first_message_tokens, greetings],
      ["Example dialogue", tc.example_dialog_tokens, f.exampleDialogue],
    ]
      .filter(([, reported]) => Number.isFinite(reported))
      .map(([label, reported, text]) => ({ label, reported, got: countFn(text) }));
    if (!rows.length && !Number.isFinite(tc.total_tokens)) return null;
    const total = {
      label: "Total",
      reported: Number.isFinite(tc.total_tokens) ? tc.total_tokens : rows.reduce((n, r) => n + r.reported, 0),
      got: countFn(
        [f.description, f.scenario, greetings, f.exampleDialogue].filter(Boolean).join("\n"),
      ),
    };
    return { rows, total, exact: countFn !== estimateTokens };
  }

  // Every image URL referenced anywhere in the card (creator-note HTML, and any
  // Markdown/HTML image in the text fields). Used by the image zip export.
  const IMG_URL = /https?:\/\/[^\s"'<>)\]]+?\.(?:webp|png|jpe?g|gif)(?:\?[^\s"'<>)\]]*)?/gi;
  function imageUrls(card) {
    const f = (card && card.fields) || {};
    const texts = [
      card && (card.notesRaw || card.notes), // original creator-note HTML
      f.description,
      f.personality,
      f.scenario,
      f.greeting,
      f.exampleDialogue,
      ...(f.altGreetings || []),
    ];
    const urls = [];
    const seen = new Set();
    for (const t of texts) {
      for (const m of String(t || "").matchAll(IMG_URL)) {
        // Serialized HTML writes & as &amp;; decode so the fetch URL is valid.
        const url = m[0].replace(/&amp;/gi, "&");
        if (!seen.has(url)) {
          seen.add(url);
          urls.push(url);
        }
      }
    }
    return urls;
  }

  function slug(name) {
    const normalized = String(name || "character")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-+|-+$/g, "");
    return [...normalized].slice(0, 60).join("") || "character";
  }

  NS.exporters = {
    toBlocks,
    rebuild,
    tavernCardV2,
    lorebookJson,
    lorebooksSeparate,
    aiccCard,
    estimateTokens,
    tokenReport,
    imageUrls,
    slug,
    FIELD_LABELS,
  };
})();
