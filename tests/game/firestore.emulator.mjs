// The same promises against a real Firestore, where transactions really do
// collide. Needs the emulator, so it is not part of `npm test`:
//
//   npx firebase-tools emulators:exec --only firestore --project demo-game \
//     "node tests/game/firestore.emulator.mjs"
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { moodyJudge } from "./moody-judge.mjs";
const require = createRequire(import.meta.url);
const admin = require("firebase-admin");
const { createService } = require("../../game/server/service.js");
const { createFirestoreStore } = require("../../game/server/store.js");
const { keyOf } = require("../../game/server/normalize.js");

assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "Run this inside the Firestore emulator (see the top of the file).");
const FRIENDS = 8;

// Eight friends, each on a different server, all answering at the same moment.
// They name two new things between them, in eight different spellings.
const spellings = ["סברס", "צברס", "Sabres", "סאברס", "חבושש", "חבווש", "Quince", "קווינס"];
const meanings = Object.fromEntries(spellings.map((s, i) => [keyOf(s), i < 4 ? "סברס" : "חבוש"]));
const servers = Array.from({ length: FRIENDS }, (_, i) => {
  const app = admin.initializeApp({ projectId: "demo-game" }, "server" + i);
  const db = app.firestore();
  return {
    db,
    service: createService({
      store: createFirestoreStore(db, admin.firestore.FieldValue),
      judge: moodyJudge({ meanings, maxDelay: 400, sameName: false }),
      log: (line) => console.log("  log:", line)
    })
  };
});
const ask = (i, action, who, extra) => servers[i].service.handle({ action, ...(who && { room: who.room, player: who.player, token: who.token }), ...extra });

// A server may show a room as it was up to 0.6 s ago (PEEK_MS in service.js).
const settled = async (i, who) => { await new Promise((r) => setTimeout(r, 700)); return (await ask(i, "state", who)).view; };

const host = await ask(0, "create", null, { name: "מארחת" });
const joins = await Promise.all(servers.slice(1).map((_, i) => ask(i + 1, "join", null, { room: host.room, name: "חבר" })));
const people = [host, ...joins];
const lobby = await settled(3, host);
assert.equal(lobby.players.length, FRIENDS, "someone was lost while joining together");
assert.equal(new Set(lobby.players.map((p) => p.name)).size, FRIENDS);
assert.equal(new Set(lobby.players.map((p) => p.color)).size, FRIENDS);

await ask(0, "settings", host, { settings: { rounds: 5, seconds: 40 } });
let view = (await ask(0, "start", host)).view;
let slowest = 0;
for (let round = 0; round < 5; round++) {
  await new Promise((r) => setTimeout(r, Math.max(0, view.question.startsAt - Date.now() + 50)));
  const order = people.map((_, i) => (i + round) % FRIENDS);
  await Promise.all(people.map(async (who, i) => {
    const began = Date.now();
    await ask(order[i], "answer", who, { text: spellings[i], round: view.round, game: view.game });
    slowest = Math.max(slowest, Date.now() - began);
  }));
  view = await settled(5, host);
  assert.equal(view.phase, "reveal", "everyone answered, so the reveal should be open");
  const tiers = people.map((who) => {
    const r = view.results.find((x) => x.id === who.player);
    return r.answer + "/" + r.tier;
  });
  assert.equal(new Set(tiers.slice(0, 4)).size, 1, "friends disagreed: " + tiers);
  assert.equal(new Set(tiers.slice(4)).size, 1, "friends disagreed: " + tiers);
  console.log(`round ${round + 1}: ${tiers[0]} x4, ${tiers[4]} x4`);
  if (round < 4) {
    // Everyone taps "next" at once; the round moves by one.
    const taps = await Promise.allSettled(people.map((who, i) => ask(i, "next", who, { round })));
    view = taps[0].value.view;
    assert.equal((await settled(2, host)).round, round + 1);
  }
}
await servers[0].db.collection("gameRooms").doc("11111").set({ data: "{}", seen: {}, updatedAt: 5 });
await ask(1, "create", null, { name: "אחר" });
assert.equal((await servers[0].db.collection("gameRooms").doc("11111").get()).exists, false, "old rooms are swept");
const day = new Date().toISOString().slice(0, 10);
assert.ok((await servers[0].db.collection("gameUsage").doc(day).get()).get("calls") > 0);
console.log("slowest answer, with 8 at once: " + slowest + " ms");
console.log("ok");
process.exit(0);
