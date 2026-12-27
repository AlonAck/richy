// The promise of the game: the same answer always gets the same rating.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { moodyJudge, seededRandom } from "./moody-judge.mjs";
const require = createRequire(import.meta.url);
const { createVerdicts } = require("../../game/server/verdicts.js");
const { createMemoryStore } = require("../../game/server/store.js");
const { keyOf, cleanText } = require("../../game/server/normalize.js");
const { BY_ID } = require("../../game/server/questions.js");

// A store that is slow and answers out of order, like a real database.
function slowStore(random) {
  const store = createMemoryStore();
  const wait = () => new Promise((r) => setTimeout(r, random() * 3));
  return {
    ...store,
    readBook: async (id) => { await wait(); const b = await store.readBook(id); await wait(); return b; },
    updateBook: async (id, fn) => { await wait(); const o = await store.updateBook(id, fn); await wait(); return o; }
  };
}

test("spelling: the same words typed differently share one key", () => {
  for (const [a, b] of [
    ["תל אביב", "תל-אביב"], ["תל אביב", "  תל   אביב! "], ["צ'ילה", "צ׳ילה"], ["צה\"ל", "צה״ל"],
    ["שָׁלוֹם", "שלום"], ["Café", "cafe"], ["מלך", "מלכ"], ["NIKE", "nike"], ["אבן\u200fגבירול", "אבן גבירול"]
  ]) assert.equal(keyOf(a), keyOf(b), `${a} / ${b}`);
  assert.notEqual(keyOf("כלב"), keyOf("כלבה"));
  assert.equal(keyOf("!!! 😀"), "");
  assert.equal(cleanText("  א\u202eב\n\nג  ", 40), "א ב ג");
  assert.equal(cleanText("😀😀😀", 2), "😀😀");
  assert.equal(cleanText({ evil: 1 }, 40), "");
});

test("hand-rated answers never reach the model, in any of their spellings", async () => {
  const judge = moodyJudge();
  const { verdictFor } = createVerdicts(createMemoryStore(), judge);
  assert.deepEqual(await verdictFor(BY_ID.fruit, "תפוח"), { ok: true, answer: "תפוח", tier: "common" });
  assert.deepEqual(await verdictFor(BY_ID.fruit, "Dragon Fruit"), { ok: true, answer: "פיטאיה", tier: "trap" });
  assert.equal(judge.calls.length, 0);
});

test("a new spelling of a hand-rated answer gets the hand-given rating, whatever the model says", async () => {
  for (let seed = 0; seed < 40; seed++) {
    const judge = moodyJudge({ meanings: { [keyOf("תפוחח")]: keyOf("תפוח") }, random: seededRandom(seed) });
    const { verdictFor } = createVerdicts(createMemoryStore(), judge);
    assert.equal((await verdictFor(BY_ID.fruit, "תפוחח")).tier, "common");
  }
});

test("asked again later, even by another server, the first verdict stands", async () => {
  const store = createMemoryStore();
  const judge = moodyJudge();
  const first = await createVerdicts(store, judge).verdictFor(BY_ID.fruit, "סברס");
  for (let i = 0; i < 30; i++) {
    assert.deepEqual(await createVerdicts(store, judge).verdictFor(BY_ID.fruit, "סברס"), first);
  }
  assert.equal(judge.calls.length, 1);
});

test("friends answering at the same moment, in different spellings, on different servers", async () => {
  const things = {
    paris: ["פריזז", "פאריז", "Pariz", "פריזה"], rome: ["רומאא", "Roma", "רומה"],
    oslo: ["אוסלוו", "Osllo", "אוסלה"], junk: ["בלה בלה", "blabla", "בלהבלה"]
  };
  const meanings = {};
  for (const [thing, spellings] of Object.entries(things)) for (const s of spellings) meanings[keyOf(s)] = thing;

  for (let seed = 1; seed <= 150; seed++) {
    const random = seededRandom(seed);
    const store = slowStore(random);
    const judge = moodyJudge({ meanings, random, maxDelay: 4, sameName: seed % 2 === 0, rejects: (t) => meanings[keyOf(t)] === "junk" });
    const servers = [createVerdicts(store, judge), createVerdicts(store, judge), createVerdicts(store, judge)];
    const asks = Object.entries(things).flatMap(([thing, spellings]) => spellings.map((s) => ({ thing, s }))).sort(() => random() - 0.5);
    const results = await Promise.all(asks.map(async ({ thing, s }, i) => ({ thing, s, v: await servers[i % 3].verdictFor(BY_ID.wedding, s) })));

    const byThing = {};
    for (const { thing, s, v } of results) {
      byThing[thing] ??= v;
      assert.deepEqual(v, byThing[thing], `seed ${seed}: ${s} disagreed`);
    }
    assert.equal(byThing.junk.ok, false);
    // And it is still so afterwards, on a server that has never seen them.
    const late = createVerdicts(store, judge);
    for (const { s, v } of results) assert.deepEqual(await late.verdictFor(BY_ID.wedding, s), v);
  }
});

test("the same spelling in two questions is two separate verdicts", async () => {
  const store = createMemoryStore();
  let n = 0;
  const judge = async () => ({ sameAs: -1, ok: true, canonical: "דבר", tier: n++ ? "million" : "familiar", reason: "" });
  const { verdictFor } = createVerdicts(store, judge);
  assert.equal((await verdictFor(BY_ID.fruit, "דבר")).tier, "familiar");
  assert.equal((await verdictFor(BY_ID.tree, "דבר")).tier, "million");
});

test("a judge that fails leaves nothing behind", async () => {
  const store = createMemoryStore();
  let down = true;
  const inner = moodyJudge();
  const { verdictFor } = createVerdicts(store, async (...a) => { if (down) throw new Error("down"); return inner(...a); });
  await assert.rejects(verdictFor(BY_ID.fruit, "סברס"));
  assert.equal(await store.readBook("fruit"), null);
  down = false;
  assert.equal((await verdictFor(BY_ID.fruit, "סברס")).ok, true);
});

test("awkward words are safe as keys", async () => {
  const judge = moodyJudge();
  const store = createMemoryStore();
  const { verdictFor } = createVerdicts(store, judge);
  for (const word of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    const v = await verdictFor(BY_ID.fruit, word);
    assert.equal(v.ok, true);
    assert.deepEqual(await createVerdicts(store, judge).verdictFor(BY_ID.fruit, word), v);
  }
  assert.equal((await verdictFor(BY_ID.fruit, "🍎")).ok, false);
});

test("a rating removed from the bank does not strand the spellings that pointed at it", async () => {
  const store = createMemoryStore();
  await store.updateBook("fruit", () => ({ write: true, book: { entries: [], keys: { [keyOf("אפרסקיה")]: "s:נעלם" } } }));
  const { verdictFor } = createVerdicts(store, moodyJudge());
  const v = await verdictFor(BY_ID.fruit, "אפרסקיה");
  assert.equal(v.ok, true);
  assert.deepEqual(await createVerdicts(store, moodyJudge()).verdictFor(BY_ID.fruit, "אפרסקיה"), v);
});
