import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const win = {};
new Function("window", readFileSync(join(here, "..", "src", "png.js"), "utf8"))(win);
const P = win.JAIX.png;

function tinyPng() {
  const ihdr = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  const parts = [Uint8Array.from(P.SIG), P.chunk("IHDR", ihdr), P.chunk("IEND", new Uint8Array())];
  return Uint8Array.from(parts.flatMap((p) => [...p]));
}

test("crc32 matches the known value for IEND", () => {
  assert.equal(P.crc32(new TextEncoder().encode("IEND")), 0xae426082);
});

test("embedCard writes the JSON to every keyword with valid CRCs", () => {
  const json = JSON.stringify({ spec: "aicc_card", data: { name: "Zoë ✨" } });
  const out = P.embedCard(tinyPng(), json, ["ccv3", "chara"]);
  assert.ok(P.validCrcs(out));
  const cards = P.readCards(out);
  assert.equal(cards.ccv3, json);
  assert.equal(cards.chara, json);
});

test("re-embedding replaces old card chunks instead of adding more", () => {
  const once = P.embedCard(tinyPng(), '{"a":1}', ["chara"]);
  const twice = P.embedCard(once, '{"b":2}', ["chara"]);
  assert.deepEqual(P.readCards(twice), { chara: '{"b":2}' });
  assert.equal(twice.length, once.length);
});

test("rejects non-PNG input", () => {
  assert.throws(() => P.embedCard(new Uint8Array(20), "{}", ["chara"]), /not-a-png/);
});
