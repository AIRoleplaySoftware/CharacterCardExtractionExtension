import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const win = { JAIX: {} };
new Function("window", readFileSync(join(here, "..", "src", "recover.js"), "utf8"))(win);
const R = win.JAIX.recover._test;

const PERSONA = "aUserPersonaMarker123";

// A captured system prompt wraps each field in a tag whose name embeds the
// character's chat name. The dummy "learning" card uses fixed sample strings.
const dummySystem = [
  "Some preamble the model is told.",
  "<RinDescription>CharPersonality</RinDescription>",
  "<RinScenario>CharScenario</RinScenario>",
  "<RinExamples>CharExampleDialogue</RinExamples>",
  `<RinPersona>${PERSONA}</RinPersona>`,
].join("\n");

const realSystem = [
  "Some preamble the model is told.",
  "<RinDescription>Real personality text.</RinDescription>",
  "<RinScenario>Real scenario.</RinScenario>",
  "<RinExamples>{{user}}: hi\n{{char}}: yo</RinExamples>",
  `<RinPersona>${PERSONA}</RinPersona>`,
].join("\n");

test("learnFormat derives the tag structure from the dummy card", () => {
  const format = R.learnFormat({ messages: [{ role: "system", content: dummySystem }] }, "Rin", PERSONA);
  assert.ok(R.isFormat(format));
  assert.equal(format.characterName, "Rin");
  assert.equal(format.fields.length, 4);
});

test("parseFields reads the hidden definition back with a learned format", () => {
  const format = R.learnFormat({ messages: [{ role: "system", content: dummySystem }] }, "Rin", PERSONA);
  const fields = R.parseFields(
    { messages: [{ role: "system", content: realSystem }] },
    { chat_name: "Rin", token_counts: { personality_tokens: 5, scenario_tokens: 3, example_dialog_tokens: 4 } },
    format,
  );
  assert.equal(fields.description, "Real personality text.");
  assert.equal(fields.scenario, "Real scenario.");
  assert.equal(fields.mesExample, "{{user}}: hi\n{{char}}: yo");
});

test("restoreMacros swaps the persona id and character name back to macros", () => {
  const anchor = "41874fe6cdc96944a7793f8d5bd8f796";
  const text = `${anchor} greets Modern Life RPG. ${anchor}'s turn.`;
  assert.equal(
    R.restoreMacros(text, anchor, "Modern Life RPG"),
    "{{user}} greets {{char}}. {{user}}'s turn.",
  );
});

test("parseFields throws when a reported field is missing", () => {
  const format = R.learnFormat({ messages: [{ role: "system", content: dummySystem }] }, "Rin", PERSONA);
  const missingScenario = realSystem.replace("<RinScenario>Real scenario.</RinScenario>", "<RinScenario></RinScenario>");
  assert.throws(() =>
    R.parseFields(
      { messages: [{ role: "system", content: missingScenario }] },
      { chat_name: "Rin", token_counts: { scenario_tokens: 3 } },
      format,
    ),
  );
});
