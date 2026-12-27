// The game as the players' phones see it: through the service.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { moodyJudge } from "./moody-judge.mjs";
import { table, type } from "./table.mjs";
const require = createRequire(import.meta.url);
const { createMemoryStore } = require("../../game/server/store.js");
const { TIERS } = require("../../game/server/tiers.js");
const engine = require("../../game/server/engine.js");

test("a full game for three, start to finish", async () => {
  const t = table();
  const dana = await t.create("דנה");
  const omer = await t.join(dana, "עומר");
  const noa = await t.join(dana, "נועה");
  assert.match(dana.room, /^\d{5}$/);
  assert.equal(dana.view.hostId, dana.player);
  assert.deepEqual((await t.state(dana)).players.map((p) => p.name), ["דנה", "עומר", "נועה"]);

  await assert.rejects(t.call("start", omer), type("not_host"));
  await t.call("settings", dana, { settings: { rounds: 5, seconds: 15 } });
  let view = (await t.call("start", dana)).view;
  assert.equal(view.phase, "question");

  const totals = { [dana.player]: 0, [omer.player]: 0, [noa.player]: 0 };
  for (let round = 0; round < 5; round++) {
    view = await t.state(dana);
    assert.equal(view.round, round);
    t.pass(view.question.startsAt - t.now + 100);
    view = await t.answer(dana, "תשובה א" + round, view);
    assert.equal(view.phase, "question");
    assert.equal(view.mine.status, "locked");
    const seenByOmer = await t.state(omer);
    assert.equal(seenByOmer.players[0].state, "locked");
    assert.ok(!JSON.stringify(seenByOmer).includes("תשובה א"), "an answer leaked before the reveal");
    assert.ok(!/tier|points/.test(JSON.stringify(view)), "a rating leaked before the reveal");
    await t.answer(omer, "תשובה א" + round, view);
    view = await t.answer(noa, "תשובה ב" + round, view);
    assert.equal(view.phase, "reveal");
    const [a, b, c] = view.results;
    assert.deepEqual([a.answer, a.tier, a.points], [b.answer, b.tier, b.points]);
    for (const r of [a, b, c]) { assert.equal(r.points, TIERS[r.tier].points); totals[r.id] += r.points; }
    for (const p of view.players) { assert.equal(p.score, totals[p.id]); assert.equal(p.before, totals[p.id] - view.results.find((r) => r.id === p.id).points); }
    t.pass(view.revealEndsAt - t.now);
  }
  view = await t.state(noa);
  assert.equal(view.phase, "final");
  assert.equal(view.recap.length, 5);
  for (const p of view.players) assert.equal(p.score, totals[p.id]);

  view = (await t.call("again", dana)).view;
  assert.equal(view.phase, "lobby");
  assert.ok(view.players.every((p) => p.score === 0));
  assert.equal((await t.call("start", dana)).view.game, 2);
});

test("a rejected answer can be tried again until the time runs out", async () => {
  const t = table({ judge: moodyJudge({ maxDelay: 0, rejects: (x) => x.startsWith("לא") }) });
  const a = await t.create("א");
  await t.join(a, "ב");
  let v = (await t.call("start", a)).view;
  await assert.rejects(t.answer(a, "מוקדם", v), type("too_early"));
  t.pass(4100);
  v = await t.answer(a, "לא נכון", v);
  assert.equal(v.mine.status, "open");
  assert.equal(v.mine.rejected.length, 1);
  assert.equal(v.mine.rejected[0].text, "לא נכון");
  v = await t.answer(a, "כן נכון", v);
  assert.equal(v.mine.status, "locked");
  await assert.rejects(t.answer(a, "עוד אחת", v), type("locked"));
  t.pass(v.question.endsAt - t.now + 5000);
  v = await t.state(a);
  assert.equal(v.phase, "reveal");
  assert.deepEqual(v.results[1], { id: v.players[1].id, answer: "", tier: "", points: 0, tried: "", failed: false });
});

test("tries run out, and skipping counts as done", async () => {
  const t = table({ judge: moodyJudge({ maxDelay: 0, rejects: () => true }) });
  const a = await t.create("א"), b = await t.join(a, "ב");
  let v = (await t.call("start", a)).view;
  t.pass(4100);
  for (let i = 0; i < engine.MAX_TRIES; i++) v = await t.answer(a, "ניסיון " + i, v);
  assert.equal(v.mine.triesLeft, 0);
  await assert.rejects(t.answer(a, "עוד", v), type("no_tries"));
  v = await t.skip(a, v);
  assert.equal(v.phase, "question");
  v = await t.skip(b, v);
  assert.equal(v.phase, "reveal");
  assert.equal(v.results[0].tried, "ניסיון " + (engine.MAX_TRIES - 1));
});

test("an answer sent on the buzzer is still judged, and the reveal waits for it", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const t = table({ judge: async (...x) => { await gate; return moodyJudge({ maxDelay: 0 })(...x); } });
  const a = await t.create("א"), b = await t.join(a, "ב");
  let v = (await t.call("start", a)).view;
  t.pass(v.question.endsAt - t.now + 500);
  const pending = t.answer(a, "ברגע האחרון", v);
  await new Promise((r) => setTimeout(r, 10));
  t.pass(3000);
  v = await t.state(b);
  assert.equal(v.phase, "question");
  assert.equal(v.players[0].state, "judging");
  await assert.rejects(t.answer(b, "מאוחר מדי", v), type("too_late"));
  await assert.rejects(t.answer(a, "פעמיים", v), (e) => ["too_late", "judging"].includes(e.type));
  release();
  v = await pending;
  assert.equal(v.phase, "reveal");
  assert.ok(v.results[0].tier);
});

test("when the judge is down the player gets the turn back, and nobody is stuck", async () => {
  const t = table({ judge: async () => { throw new Error("down"); } });
  const a = await t.create("א");
  let v = (await t.call("start", a)).view;
  t.pass(4100);
  v = await t.answer(a, "משהו חדש", v);
  assert.equal(v.mine.status, "open");
  assert.equal(v.mine.failed, true);
  assert.equal(v.mine.triesLeft, engine.MAX_TRIES);
  t.pass(60000);
  v = await t.state(a);
  assert.equal(v.phase, "reveal");
  assert.equal(v.results[0].failed, true);
});

test("a judge call that died with its server does not freeze the room", async () => {
  const t = table({ judge: () => new Promise(() => {}) });
  const a = await t.create("א"), b = await t.join(a, "ב");
  const v = (await t.call("start", a)).view;
  t.pass(4100);
  t.answer(a, "נתקע", v).catch(() => {});
  await new Promise((r) => setTimeout(r, 10));
  t.pass(engine.JUDGE_GIVE_UP_MS + 3000);
  assert.equal((await t.state(b)).phase, "reveal");
});

test("a tap from the previous question does nothing to this one", async () => {
  const t = table();
  const a = await t.create("א");
  const first = (await t.call("start", a)).view;
  t.pass(4100);
  let v = await t.answer(a, "ראשון", first);
  assert.equal(v.phase, "reveal");
  v = (await t.call("next", a, { round: 0 })).view;
  assert.equal(v.round, 1);
  v = (await t.call("next", a, { round: 0 })).view; // double tap
  assert.equal(v.round, 1);
  t.pass(3100);
  await assert.rejects(t.answer(a, "מאוחר", first), type("too_late"));
  await assert.rejects(t.skip(a, first), type("too_late"));
});

test("someone who disappears stops holding up the others, and can come back", async () => {
  const t = table();
  const a = await t.create("א"), b = await t.join(a, "ב");
  let v = (await t.call("start", b).catch(() => t.call("start", a))).view;
  t.pass(engine.AWAY_MS + 1000);
  v = await t.state(a); // time ran out meanwhile
  assert.equal(v.phase, "reveal");
  assert.equal(v.players[1].active, false);
  v = (await t.call("next", a, { round: 0 })).view;
  t.pass(3100);
  v = await t.answer(a, "לבד", v);
  assert.equal(v.phase, "reveal", "the room waited for someone who left");
  v = await t.state(b);
  assert.equal(v.players[1].active, true);
});

test("if the host goes, someone else can run the game; the host gets it back on return", async () => {
  const t = table();
  const a = await t.create("א"), b = await t.join(a, "ב"), c = await t.join(a, "ג");
  t.pass(engine.AWAY_MS + 1);
  let v = await t.state(b);
  assert.equal(v.hostId, b.player);
  await t.state(c);
  await assert.rejects(t.call("start", c), type("not_host"));
  assert.equal((await t.state(a)).hostId, a.player);
  await t.call("leave", a);
  assert.equal((await t.state(c)).hostId, b.player);
  await assert.rejects(t.state(a), type("not_member"));
  assert.equal((await t.call("start", b)).view.phase, "question");
});

test("joining: full rooms, twin names, colours, odd names, late arrivals", async () => {
  const t = table();
  const a = await t.create("נועם");
  const b = await t.join(a, "נועם");
  assert.equal(b.view.players[1].name, "נועם 2");
  assert.equal((await t.join(a, "  ")).view.players[2].name, "צולל 3");
  assert.equal((await t.join(a, "<b>א</b>\u202e" + "ב".repeat(50))).view.players[3].name.length, 14);
  while ((await t.state(a)).players.length < 8) await t.join(a, "עוד");
  await assert.rejects(t.join(a, "תשיעי"), type("room_full"));
  const v = await t.state(a);
  assert.equal(new Set(v.players.map((p) => p.color)).size, 8);
  assert.equal(new Set(v.players.map((p) => p.name)).size, 8);
  await t.call("leave", b);
  await t.call("start", a);
  t.pass(4100);
  const late = await t.join(a, "מאחרת");
  assert.equal(late.view.phase, "question");
  assert.equal((await t.answer(late, "הספקתי", late.view)).mine.status, "locked");
});

test("strangers: wrong codes, wrong tokens and nonsense are turned away", async () => {
  const t = table();
  const a = await t.create("א"), b = await t.join(a, "ב");
  await assert.rejects(t.call("join", null, { room: "00000" }), type("room_not_found"));
  await assert.rejects(t.call("join", null, { room: "12" }), type("room_not_found"));
  await assert.rejects(t.call("join", null, {}), type("room_not_found"));
  await assert.rejects(t.state({ ...a, token: b.token }), type("not_member"));
  await assert.rejects(t.state({ ...a, player: "constructor", token: undefined }), type("not_member"));
  await assert.rejects(t.service.handle({ action: "toString" }), type("bad_request"));
  await assert.rejects(t.service.handle(null), type("bad_request"));
  await t.call("settings", a, { settings: { rounds: 9999, seconds: "x" } });
  assert.deepEqual((await t.state(a)).settings, { rounds: 7, seconds: 25 });
  assert.ok(!JSON.stringify(await t.state(a)).includes(b.token), "a token leaked");
  t.pass(13 * 3600 * 1000);
  await assert.rejects(t.state(a), type("room_not_found"));
});

test("questions do not repeat in a room until the bank runs out", async () => {
  const t = table();
  const a = await t.create("א");
  const seen = [];
  for (let game = 0; game < 7; game++) {
    await t.call("settings", a, { settings: { rounds: 10 } });
    let v = (await t.call("start", a)).view;
    for (let r = 0; r < 10; r++) {
      seen.push(v.question.text);
      t.pass(4100);
      await t.skip(a, v);
      v = (await t.call("next", a, { round: r })).view;
    }
    await t.call("again", a);
  }
  assert.equal(new Set(seen).size, 70);
  await t.call("settings", a, { settings: { rounds: 10 } });
  assert.equal((await t.call("start", a)).view.rounds, 10);
});

test("the daily ceiling stops calls to the model, not the game", async () => {
  const store = createMemoryStore();
  const t = table({ store: { ...store, judgeCalls: async () => 1e9 } });
  const a = await t.create("א");
  let v = (await t.call("start", a)).view;
  t.pass(4100);
  v = await t.answer(a, "חדש לגמרי", v);
  assert.equal(v.mine.failed, true);
  assert.equal(t.judge.calls.length, 0);
});
