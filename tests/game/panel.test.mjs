// The arithmetic that turns jurors' reports into one ruling.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { createPanel, decide, tierFor, EVERYONE } = require("../../game/server/panel.js");
const { readReport } = require("../../game/server/judge.js");

const report = (over) => ({ sameAs: -1, fits: "yes", canonical: "ליצ'י", step: 3, reason: "", ...over });
const known = [
  { id: "s:1", ok: true, answer: "תפוח", tier: "common", byHand: true },
  { id: "s:2", ok: true, answer: "פיטאיה", tier: "trap", byHand: true },
  { id: "d0", ok: true, answer: "קיווי", tier: "rare" }
];
// A juror whose answers are written in advance, in the order it is asked.
function scripted(replies) {
  const asked = [];
  const juror = (question, answer, list, crowd, effort) => {
    const reply = replies[asked.length];
    asked.push({ list, crowd, effort });
    return typeof reply === "function" ? reply() : Promise.resolve({ ...reply });
  };
  juror.asked = asked;
  return juror;
}
const fail = () => Promise.reject(new Error("down"));
const never = () => new Promise(() => {});
const after = (ms, value) => () => new Promise((r) => setTimeout(() => r(value), ms));

test("the borders between ratings", () => {
  const got = [1, 1.49, 1.5, 2.49, 2.5, 3.49, 3.5, 4.39, 4.4, 5].map(tierFor);
  assert.deepEqual(got, ["common", "common", "familiar", "familiar", "rare", "rare", "veryRare", "veryRare", "million", "million"]);
});

test("three who agree settle it alone, and the rating is their average", async () => {
  const juror = scripted([report({ step: 3 }), report({ step: 3.9 }), report({ step: 3.8 })]);
  const ruling = await createPanel(juror)("פרי", "ליצי", known);
  assert.equal(juror.asked.length, 3);
  assert.equal(new Set(juror.asked.map((a) => a.crowd)).size, 3, "each pictures a different crowd");
  assert.equal(ruling.tier, "veryRare");
  assert.equal(ruling.sameAs, -1);
  assert.equal(ruling.canonical, "ליצ'י");
});

test("only ratings set by hand are shown as a yardstick, and a trap is not a step", async () => {
  const juror = scripted([report(), report(), report()]);
  await createPanel(juror)("פרי", "ליצי", known);
  assert.deepEqual(juror.asked[0].list.map((k) => k.step), [1, undefined, undefined]);
});

test("two who agree on the facts are enough, and only they rate it", async () => {
  const same = report({ sameAs: 0, canonical: "תפוח" });
  const juror = scripted([report({ step: 2 }), same, report({ step: 4 })]);
  const ruling = await createPanel(juror)("פרי", "x", known);
  assert.equal(juror.asked.length, 3, "no senior");
  assert.equal(ruling.sameAs, -1);
  assert.equal(ruling.level, 3);
  assert.equal((await createPanel(scripted([same, same, report()]))("פרי", "x", known)).sameAs, 0);
});

test("no two agree: a senior who thinks harder decides", async () => {
  const same = report({ sameAs: 0, canonical: "תפוח" }), no = report({ fits: "no", reason: "לא." });
  const juror = scripted([report({ step: 3 }), same, no, report({ step: 4 })]);
  const ruling = await createPanel(juror)("פרי", "x", known);
  assert.equal(juror.asked[3].crowd, EVERYONE);
  assert.equal(juror.asked[3].effort, "high");
  assert.equal(ruling.level, 3.5);
  assert.equal((await createPanel(scripted([report(), same, no, same]))("פרי", "x", known)).sameAs, 0);
  assert.equal((await createPanel(scripted([report(), same, no, no]))("פרי", "x", known)).ok, false);
});

test("nobody recognises it: the senior decides whether it is real", async () => {
  const unsure = report({ fits: "unsure", reason: "לא מוכר." });
  let ruling = await createPanel(scripted([unsure, unsure, unsure, report({ step: 4.8 })]))("פרי", "x", known);
  assert.equal(ruling.ok, true);
  assert.equal(ruling.tier, "million");
  ruling = await createPanel(scripted([unsure, unsure, unsure, unsure]))("פרי", "x", known);
  assert.deepEqual([ruling.ok, ruling.reason], [false, "לא מוכר."]);
});

test("three who say no need no senior", async () => {
  const no = report({ fits: "no", reason: "זה ירק." });
  const juror = scripted([no, no, no]);
  const ruling = await createPanel(juror)("פרי", "גזר", known);
  assert.equal(juror.asked.length, 3);
  assert.deepEqual([ruling.ok, ruling.reason], [false, "זה ירק."]);
});

test("a juror that names a known answer without pointing at it still means it", async () => {
  const juror = scripted([report({ canonical: "תפוחַ" }), report({ canonical: "תפוח" }), report({ canonical: "תפוח" })]);
  assert.equal((await createPanel(juror)("פרי", "apple tree fruit", known)).sameAs, 0);
});

test("one juror down: the two others are enough", async () => {
  const ruling = await createPanel(scripted([fail, report({ step: 2 }), report({ step: 2.2 })]))("פרי", "x", known);
  assert.equal(ruling.tier, "familiar");
});

test("one juror hangs: nobody waits for it", async () => {
  const started = Date.now();
  await createPanel(scripted([never, report(), after(10, report())]), { stragglerMs: 40 })("פרי", "x", known);
  assert.ok(Date.now() - started < 400);
});

test("a single juror left standing is backed up by the senior", async () => {
  const juror = scripted([fail, report({ step: 1 }), fail, report({ step: 2 })]);
  assert.equal((await createPanel(juror)("פרי", "x", known)).level, 1.5);
  assert.equal(juror.asked.length, 4);
});

test("no verdict is made up when there is not enough to go on", async () => {
  await assert.rejects(createPanel(scripted([fail, fail, fail]))("פרי", "x", known), /down/);
  await assert.rejects(createPanel(scripted([fail, report(), fail, fail]))("פרי", "x", known), /down/);
  await assert.rejects(createPanel(scripted([report(), report({ fits: "no" }), report({ sameAs: 0 }), fail]))("פרי", "x", known), /down/);
  assert.throws(() => decide([report(), report({ fits: "no" })], null), /could not agree/);
});

test("the order jurors answer in changes nothing", () => {
  const a = report({ step: 2.1, canonical: "א" }), b = report({ step: 2.6, canonical: "ב" }), c = report({ step: 2.9, canonical: "ב" });
  const all = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]];
  assert.equal(new Set(all.map((r) => decide(r, null).tier + decide(r, null).canonical)).size, 1);
});

test("an unreadable report is an error, never a guess", () => {
  const good = { same_as: 0, fits: "yes", canonical: "x", step: 3, reason: "" };
  assert.equal(readReport(good, 3).step, 3);
  assert.equal(readReport({ ...good, same_as: 9 }, 3).sameAs, -1);
  assert.equal(readReport({ ...good, step: 77 }, 3).step, 5);
  for (const bad of [{ ...good, fits: "maybe" }, { ...good, step: null }, { ...good, step: "3" }, {}]) assert.throws(() => readReport(bad, 3));
});
