// A table to play at: the real service on a memory store, with a clock the test
// controls.
import { createRequire } from "node:module";
import { moodyJudge } from "./moody-judge.mjs";
const require = createRequire(import.meta.url);
const { createService } = require("../../game/server/service.js");
const { createMemoryStore } = require("../../game/server/store.js");

export function table(options = {}) {
  let now = 1_800_000_000_000;
  const store = options.store ?? createMemoryStore();
  const judge = options.judge ?? moodyJudge({ random: options.random, maxDelay: options.maxDelay ?? 0 });
  const service = createService({ store, judge, now: () => now, random: options.random });
  const call = (action, who, extra = {}) => service.handle({ action, ...(who ? { room: who.room, player: who.player, token: who.token } : {}), ...extra });
  return {
    store, judge, call, service,
    get now() { return now; },
    pass(ms) { now += ms; },
    create: (name) => call("create", null, { name }),
    join: (host, name) => call("join", null, { room: host.room, name }),
    state: async (who) => (await call("state", who)).view,
    answer: async (who, text, view) => (await call("answer", who, { text, round: view.round, game: view.game })).view,
    skip: async (who, view) => (await call("pass", who, { round: view.round, game: view.game })).view
  };
}
export const type = (t) => (e) => e.gameError === true && e.type === t;
