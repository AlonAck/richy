// Hundreds of messy games: people joining, leaving, double-tapping and answering
// over each other, with a judge that changes its mind on every call.
import test from "node:test";
import assert from "node:assert/strict";
import { moodyJudge, seededRandom } from "./moody-judge.mjs";
import { table } from "./table.mjs";

test("chaos: random players doing random things never break a room", async () => {
  for (let seed = 1; seed <= 120; seed++) {
    const random = seededRandom(seed);
    const pick = (xs) => xs[Math.floor(random() * xs.length)];
    const t = table({ random, judge: moodyJudge({ random, maxDelay: 0, rejects: (x) => x.endsWith("3") }) });
    const people = [await t.create("מארח")];
    const known = {}; // question + answer -> tier, across the whole run
    let running = [];
    for (let step = 0; step < 160; step++) {
      const who = pick(people);
      const act = pick(["state", "state", "answer", "answer", "answer", "pass", "next", "start", "again", "join", "leave", "settings", "wait"]);
      const quietly = async () => {
        try {
          const v = await t.state(who);
          if (act === "answer") return await t.answer(who, "מילה " + Math.floor(random() * 6), v);
          if (act === "pass") return await t.skip(who, v);
          if (act === "next") return (await t.call("next", who, { round: v.round })).view;
          if (act === "join" && people.length < 12) { people.push(await t.join(who, "חבר")); return null; }
          if (act === "leave" && random() < 0.2) { await t.call("leave", who); return null; }
          if (act === "settings") return (await t.call("settings", who, { settings: { rounds: 5, seconds: pick([15, 25]) } })).view;
          if (act === "start" || act === "again") return (await t.call(act, who)).view;
          return v;
        } catch (e) {
          if (!e.gameError) throw e;
          return null;
        }
      };
      const job = quietly().then((v) => {
        if (!v) return;
        assert.ok(["lobby", "question", "reveal", "final"].includes(v.phase));
        const rows = v.phase === "reveal" ? [{ question: v.question.text, results: v.results }] : v.recap || [];
        for (const row of rows) for (const r of row.results) {
          if (!r.tier) { assert.equal(r.points, 0); continue; }
          const k = row.question + "|" + r.answer;
          known[k] ??= r.tier;
          assert.equal(r.tier, known[k], `seed ${seed}: ${k}`);
        }
        for (const p of v.players) assert.ok(p.score >= p.before && p.score <= 1000);
      });
      running.push(job);
      if (random() < 0.6) { await Promise.all(running); running = []; }
      if (act === "wait") t.pass(random() * 20000); else t.pass(random() * 1500);
    }
    await Promise.all(running);
  }
});
