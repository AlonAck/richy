// A stand-in for the model, for tests only. It is deliberately WORSE than the
// real one: it takes a random time and gives a random rating on every call, so
// any test that passes with it proves the consistency comes from our code and
// not from the model happening to agree with itself.
//
// `meanings` maps a typed spelling to the thing it means. Two spellings with
// one meaning are recognised as the same, the way the real judge is asked to.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { keyOf } = require("../../game/server/normalize.js");
const { TIERS } = require("../../game/server/tiers.js");

export function moodyJudge({ meanings = {}, random = Math.random, maxDelay = 5, rejects = () => false, sameName = true } = {}) {
  const tiers = Object.keys(TIERS);
  const meaning = (text) => meanings[keyOf(text)] ?? keyOf(text);
  const judge = async (question, text, known) => {
    judge.calls.push({ question, text, known: known.length });
    await new Promise((r) => setTimeout(r, random() * maxDelay));
    const ok = !rejects(text);
    return {
      sameAs: known.findIndex((k) => meaning(k.answer) === meaning(text)),
      ok,
      // With sameName off, the model names the same thing differently each time.
      canonical: sameName ? meaning(text) : text,
      tier: tiers[Math.floor(random() * tiers.length)],
      reason: ok ? "" : "לא מתאים " + Math.floor(random() * 1000)
    };
  };
  judge.calls = [];
  return judge;
}

export function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
