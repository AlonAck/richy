// The question bank is hand-written, so its format is checked, not trusted.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { QUESTIONS, BY_ID } = require("../../game/server/questions.js");
const { TIERS } = require("../../game/server/tiers.js");

test("ids and texts are unique, and there are enough questions for long evenings", () => {
  assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, QUESTIONS.length);
  assert.equal(new Set(QUESTIONS.map((q) => q.text)).size, QUESTIONS.length);
  assert.ok(QUESTIONS.length >= 60);
  for (const q of QUESTIONS) assert.equal(BY_ID[q.id], q);
});

test("every rated answer has one key, one tier, and appears once in its question", () => {
  for (const q of QUESTIONS) {
    const owner = new Map();
    for (const seed of q.seeds) {
      assert.ok(TIERS[seed.tier], `${q.id}: ${seed.answer} has no tier`);
      for (const key of seed.keys) {
        assert.ok(key, `${q.id}: empty spelling next to ${seed.answer}`);
        assert.ok(!owner.has(key) || owner.get(key) === seed.id, `${q.id}: ${seed.answer} appears twice`);
        owner.set(key, seed.id);
      }
    }
  }
});

test("every question has a yardstick at every tier", () => {
  for (const q of QUESTIONS) {
    const tiers = new Set(q.seeds.map((s) => s.tier));
    assert.deepEqual([...tiers].sort(), Object.keys(TIERS).sort(), q.id);
  }
});

test("question ids are safe as Firestore document names", () => {
  for (const q of QUESTIONS) assert.match(q.id, /^[a-z][a-z-]*$/);
});
