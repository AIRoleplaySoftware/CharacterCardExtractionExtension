import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "..", "src", "exporters.js"), "utf8");
const win = {};
new Function("window", src)(win);
const X = win.JAIX.exporters;

const sampleCard = () => ({
  name: "Tanjiro",
  charUiName: "Tanjiro, Demon Slayer",
  creator: "someone",
  notes: "A fan-made card.",
  avatarUrl: "https://ella.janitorai.com/bot-avatars/x.png",
  nsfw: false,
  tags: ["anime", "adventure"],
  fields: {
    description: "A kind demon slayer.\n\nWears checkered haori.",
    scenario: "The forest at dusk.",
    greeting: "Hello there.",
    altGreetings: ["Oh, hi."],
    exampleDialogue: "{{user}}: Hi\nTanjiro: Hello!",
  },
  lorebooks: [
    {
      name: "Demon Slayer lore",
      description: "",
      entries: [
        { keys: ["nichirin"], secondaryKeys: ["blade"], content: "A nichirin blade changes color.", comment: "Blades", order: 90, before: true },
        { keys: ["breathing"], content: "Water breathing has ten forms.", comment: "Breathing" },
      ],
    },
  ],
});

test("toBlocks makes one block per field and lists each lore entry", () => {
  const blocks = X.toBlocks(sampleCard());
  const desc = blocks.filter((b) => b.field === "description");
  assert.equal(desc.length, 1);
  assert.equal(desc[0].text, "A kind demon slayer.\n\nWears checkered haori.");
  const lore = blocks.filter((b) => b.kind === "lorebook");
  assert.equal(lore.length, 2);
  assert.ok(blocks.some((b) => b.field === "greeting"));
  assert.ok(blocks.some((b) => b.field === "altGreetings"));
});

test("toBlocks keeps each field whole and tolerates missing fields", () => {
  const card = sampleCard();
  card.fields.description = "First paragraph.\r\n\r\nSecond paragraph.";
  const desc = X.toBlocks(card).filter((block) => block.field === "description");
  assert.equal(desc.length, 1);
  assert.equal(desc[0].text, "First paragraph.\n\nSecond paragraph.");
  assert.deepEqual(X.toBlocks({ name: "Empty" }), []);
});

test("tavernCardV2 has the spec envelope and merged fields", () => {
  const card = sampleCard();
  const blocks = X.toBlocks(card);
  const out = X.tavernCardV2(card, blocks, null);
  assert.equal(out.spec, "chara_card_v2");
  assert.equal(out.spec_version, "2.0");
  assert.equal(out.data.name, "Tanjiro");
  assert.equal(out.data.first_mes, "Hello there.");
  assert.equal(out.data.description, "A kind demon slayer.\n\nWears checkered haori.");
  assert.deepEqual(out.data.alternate_greetings, ["Oh, hi."]);
  assert.deepEqual(out.data.tags, ["anime", "adventure"]);
  assert.equal(out.data.character_book.entries.length, 2);
  assert.deepEqual(out.data.character_book.entries[0].keys, ["nichirin"]);
});

test("unchecked blocks are excluded from the export", () => {
  const card = sampleCard();
  const blocks = X.toBlocks(card);
  const drop = new Set(
    blocks.filter((b) => b.kind === "lorebook" || b.field === "scenario").map((b) => b.id),
  );
  const included = new Set(blocks.map((b) => b.id).filter((id) => !drop.has(id)));
  const out = X.tavernCardV2(card, blocks, included);
  assert.equal(out.data.description, "A kind demon slayer.\n\nWears checkered haori.");
  assert.equal(out.data.scenario, "");
  assert.equal(out.data.character_book, undefined);
});

test("lorebookJson emits an indexed World Info map", () => {
  const card = sampleCard();
  const blocks = X.toBlocks(card);
  const out = X.lorebookJson(card, blocks, null);
  assert.equal(Object.keys(out.entries).length, 2);
  assert.deepEqual(out.entries[0].key, ["nichirin"]);
  assert.equal(out.entries[1].content, "Water breathing has ten forms.");
});

test("aiccCard follows the aicc_card 1.0 shape", () => {
  const card = sampleCard();
  card.fields.exampleDialogue = "<START>\n{{user}}: Hi\n{{char}}: Hello!\n<START>\n{{user}}: Bye\n{{char}}: Later.";
  const out = X.aiccCard(card, X.toBlocks(card), null);
  assert.equal(out.spec, "aicc_card");
  assert.equal(out.spec_version, "1.0");
  assert.match(out.id, /^[0-9a-f-]{36}$/);
  const d = out.data;
  assert.equal(typeof d.personality, "object");
  assert.equal(d.personality.core, "");
  assert.equal(d.general_description, "A kind demon slayer.\n\nWears checkered haori.");
  assert.equal(d.world_setting_context, "The forest at dusk.");
  assert.equal(d.metadata.notes, "A fan-made card.");
  assert.equal(d.metadata.char_ui_name, "Tanjiro, Demon Slayer");
  assert.deepEqual(d.dialogue.greetings, ["Hello there.", "Oh, hi."]);
  assert.equal(d.dialogue.dialogue_examples.length, 2);
  assert.equal(d.world.worldbook_entries.length, 2);
  assert.deepEqual(d.world.worldbook_entries.map((e) => e.id), [0, 1]);
  assert.equal(d.world.worldbook_entries[0].position, "before_char");
  assert.deepEqual(d.world.worldbook_entries[0].secondary_keys, ["blade"]);
  assert.equal(d.metadata.card_format, "AICC-Chat");
  assert.ok(!JSON.stringify(out).includes("null"), "no nulls anywhere");
  assert.ok(!("aicc_id" in out) && !("source_url" in out));
});

test("tokenReport compares reported counts with an estimate", () => {
  const card = sampleCard();
  card.tokenCounts = {
    personality_tokens: 10,
    scenario_tokens: 4,
    example_dialog_tokens: 3,
    total_tokens: 20,
  };
  const r = X.tokenReport(card);
  assert.equal(r.rows.length, 3);
  assert.equal(r.rows[0].label, "Definition");
  assert.equal(r.rows[0].reported, 10);
  assert.ok(r.rows[0].got > 0);
  assert.equal(r.total.reported, 20);
  assert.equal(X.tokenReport({ fields: {} }), null);
});

test("imageUrls collects and dedupes images across fields", () => {
  const card = {
    notesHtml: '<p>hi</p><img src="https://ella.janitorai.com/media-approved/aaa.webp"> and <img src="https://ella.janitorai.com/media-approved/bbb.webp">',
    notes: "![](https://ella.janitorai.com/media-approved/aaa.webp)",
    fields: {
      description: "look ![pic](https://ella.janitorai.com/media-approved/ccc.png)",
      scenario: "raw https://example.com/d.jpg?x=1 end",
      greeting: "",
      altGreetings: [],
      exampleDialogue: "",
    },
  };
  const urls = X.imageUrls(card);
  assert.deepEqual(urls, [
    "https://ella.janitorai.com/media-approved/aaa.webp",
    "https://ella.janitorai.com/media-approved/bbb.webp",
    "https://ella.janitorai.com/media-approved/ccc.png",
    "https://example.com/d.jpg?x=1",
  ]);
  assert.deepEqual(X.imageUrls({ fields: {} }), []);
});

test("slug is filesystem-safe", () => {
  assert.equal(X.slug("Tanjiro Kamado!! (v2)"), "tanjiro-kamado-v2");
  assert.equal(X.slug("星野 アイ"), "星野-アイ");
  assert.equal(X.slug(""), "character");
});

const twoBookCard = () => ({
  name: "Arthur",
  creator: "io",
  tags: [],
  fields: { description: "", personality: "", scenario: "", greeting: "Hi.", altGreetings: [], exampleDialogue: "" },
  lorebooks: [
    { name: "Arthur personal", description: "char book", entries: [
      { keys: ["nsfw"], content: "kink info", comment: "NSFW" },
      { keys: ["demi"], content: "demihuman rules", comment: "INSTRUCTIONS" },
    ]},
    { name: "The Sinners world", description: "shared", entries: [
      { keys: ["rory"], content: "dragon crime lord", comment: "Rory" },
      { keys: ["ambrosia"], content: "magic drug", comment: "Ambrosia" },
      { keys: ["sinners"], content: "rival syndicate", comment: "Sinners" },
    ]},
  ],
});

test("lorebooksSeparate keeps each source book as its own file", () => {
  const card = twoBookCard();
  const blocks = X.toBlocks(card);
  const files = X.lorebooksSeparate(card, blocks, null);
  assert.equal(files.length, 2);
  assert.equal(files[0].name, "Arthur personal");
  assert.equal(files[1].name, "The Sinners world");
  assert.equal(Object.keys(files[0].json.entries).length, 2);
  assert.equal(Object.keys(files[1].json.entries).length, 3);
  assert.equal(files[1].json.entries[0].content, "dragon crime lord");
  assert.equal(files[1].json.description, "shared");
});

test("lorebooksSeparate respects unchecked entries and drops empty books", () => {
  const card = twoBookCard();
  const blocks = X.toBlocks(card);
  const drop = new Set(
    blocks.filter((b) => b.kind === "lorebook" && (b.bookIndex === 0 || b.id === "lore:1:0")).map((b) => b.id),
  );
  const included = new Set(blocks.map((b) => b.id).filter((id) => !drop.has(id)));
  const files = X.lorebooksSeparate(card, blocks, included);
  assert.equal(files.length, 1);
  assert.equal(files[0].name, "The Sinners world");
  assert.equal(Object.keys(files[0].json.entries).length, 2);
});
