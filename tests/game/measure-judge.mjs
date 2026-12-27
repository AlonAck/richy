// How good is the rarity algorithm? Asks the real model about answers whose
// right ruling is known (judge-cases.mjs) and prints a report card. Not part of
// `npm test`: it needs a key, costs a few cents and takes a few minutes.
//
//   ANTHROPIC_API_KEY=... node tests/game/measure-judge.mjs [0-4]
//
// The number picks which fifth of the questions the rarity cases come from.
// Run it after changing the prompt in judge.js or the numbers in panel.js, and
// compare with the table in game/README.md.
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { buildCases, STEP } from "./judge-cases.mjs";
const require = createRequire(import.meta.url);
const { createPanel } = require("../../game/server/panel.js");
const { createJuror } = require("../../game/server/judge.js");
const { BY_ID } = require("../../game/server/questions.js");
const { keyOf } = require("../../game/server/normalize.js");

const percent = (part, all) => `${Math.round((100 * part) / Math.max(1, all))}%`;

export async function measure(juror, offset, print = console.log) {
  const cases = buildCases(offset);
  let calls = 0;
  const judge = createPanel((...args) => { calls += 1; return juror(...args); });
  const times = [], misses = [], done = { same: 0, new: 0, false: 0 }, total = { same: 0, new: 0, false: 0 };
  const placed = [];
  let failed = 0;

  async function one(c) {
    const started = Date.now();
    let ruling;
    try { ruling = await judge(c.question, c.answer, c.known); }
    catch (e) { failed += 1; misses.push(`${c.q}: ${c.answer} -> no ruling (${e.message})`); return; }
    times.push(Date.now() - started);
    // The game also recognises an answer by any spelling in the bank.
    const byName = ruling.ok && ruling.sameAs < 0 && BY_ID[c.q].seeds.find((s) => s.keys.includes(keyOf(ruling.canonical)));
    const twin = ruling.sameAs >= 0 ? c.known[ruling.sameAs].answer : byName ? byName.answer : "";
    if (c.kind === "rarity") {
      if (!ruling.ok || ruling.sameAs >= 0) misses.push(`${c.q}: ${c.answer} -> ${twin ? "taken for " + twin : "rejected"}`);
      else placed.push({ q: c.q, answer: c.answer, want: c.step, got: STEP[ruling.tier], level: ruling.level });
      return;
    }
    const right = c.kind === "same" ? twin === c.known[c.same].answer : c.kind === "new" ? ruling.ok && !twin : !ruling.ok;
    total[c.kind] += 1;
    if (right) done[c.kind] += 1;
    else misses.push(`${c.kind} / ${c.q}: ${c.answer} -> ${twin ? "taken for " + twin : ruling.ok ? "accepted as " + ruling.canonical : "rejected"}`);
  }
  const queue = cases.slice();
  await Promise.all(Array.from({ length: 5 }, async () => { while (queue.length) await one(queue.shift()); }));

  let pairs = 0, inverted = 0;
  for (const a of placed) for (const b of placed) if (a.q === b.q && a.want < b.want) { pairs += 1; if (a.got > b.got) inverted += 1; }
  for (const p of placed) if (Math.abs(p.got - p.want) > 1) misses.push(`${p.q}: ${p.answer} -> step ${p.level.toFixed(1)}, by hand ${p.want}`);
  times.sort((a, b) => a - b);

  print(`Same answer recognised     ${done.same} of ${total.same}`);
  print(`Real answers accepted      ${done.new} of ${total.new}`);
  print(`Wrong or invented refused  ${done.false} of ${total.false}`);
  print(`Rarity, exact step         ${percent(placed.filter((p) => p.got === p.want).length, placed.length)} of ${placed.length}`);
  print(`Rarity, within one step    ${percent(placed.filter((p) => Math.abs(p.got - p.want) <= 1).length, placed.length)}`);
  print(`Pairs rated upside down    ${percent(inverted, pairs)} of ${pairs}`);
  print(`Model calls per answer     ${(calls / cases.length).toFixed(2)}`);
  if (times.length) print(`Time per answer            ${times[times.length >> 1]} ms typical, ${times[Math.floor(times.length * 0.95)]} ms slowest 5%`);
  if (failed) print(`No ruling at all           ${failed}`);
  print("\nMisses:\n  " + (misses.join("\n  ") || "none"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.env.ANTHROPIC_API_KEY) { console.error("ANTHROPIC_API_KEY is not set."); process.exit(1); }
  await measure(createJuror(process.env.ANTHROPIC_API_KEY), Number(process.argv[2] ?? 1));
}
