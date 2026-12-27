// The rarity algorithm: turns three opinions into one rating.
//
// One model call is a coin with a bias. So nothing here trusts one call:
//
//   1. Three jurors look at the answer at the same time, each picturing a
//      different crowd (young, middle, older). A word only teenagers say is not
//      "common", and neither is one only grandparents say.
//   2. Each places the answer on a scale of 1 to 5 by comparing it with answers
//      we rated by hand for the same question. That is what makes "rare" mean
//      the same thing for fruit and for African countries.
//   3. Two who agree settle the facts: is it real, does it fit, is it the same
//      as an answer we already know. The rating is the average of those who
//      looked at it as a new answer.
//   4. If no two agree, or nobody recognises it, a senior juror thinks it
//      through and decides.
//
// Why not ask the senior more often? We measured it. Letting it overrule a clear
// majority, or weigh in when the three were far apart on rarity, made the
// results no better and the wait longer (game/README.md has the numbers).
//
// The ruling made here is used once and then written down for good (verdicts.js),
// so the panel does not have to be repeatable.

var keyOf = require("./normalize.js").keyOf;

var CROWDS = ["Israelis aged 15 to 25", "Israelis aged 30 to 45", "Israelis aged 55 to 75"];
var EVERYONE = "Israelis of all ages";

var STEP = { common: 1, familiar: 2, rare: 3, veryRare: 4, million: 5 }; // a trap has no place on the scale
// [up to this level, tier]. Measured with tests/game/measure-judge.mjs. The last
// border is below 4.5 because nobody can answer above 5, which pulls every
// average of truly unheard-of answers down a little.
var TIER_BY_LEVEL = [[1.5, "common"], [2.5, "familiar"], [3.5, "rare"], [4.4, "veryRare"], [Infinity, "million"]];

var STRAGGLER_MS = 2000;    // how long to wait for the third once two have answered

function tierFor(level) {
  for (var i = 0; i < TIER_BY_LEVEL.length; i++) if (level < TIER_BY_LEVEL[i][0]) return TIER_BY_LEVEL[i][1];
}

// Collects the reports that arrive in time. Resolves early with two if the
// third is slow; rejects only if every juror failed.
function gather(promises, stragglerMs) {
  return new Promise(function (resolve, reject) {
    var reports = [], pending = promises.length, timer = null, lastError = null;
    function finish() {
      clearTimeout(timer);
      if (reports.length) resolve(reports); else reject(lastError);
    }
    promises.forEach(function (p) {
      p.then(function (r) { reports.push(r); }, function (e) { lastError = e; }).then(function () {
        pending -= 1;
        if (!pending) finish();
        else if (reports.length === 2 && !timer) timer = setTimeout(finish, stragglerMs);
      });
    });
  });
}

// What a report says the answer IS: a known answer, a new one, or not one.
function claim(report) {
  if (report.sameAs >= 0) return "same " + report.sameAs;
  return report.fits === "yes" ? "new" : report.fits;
}

function mostCommon(values) {
  var count = {}, best = null;
  values.forEach(function (v) { count[v] = (count[v] || 0) + 1; });
  values.forEach(function (v) { if (best === null || count[v] > count[best]) best = v; });
  return { value: best, votes: best === null ? 0 : count[best] };
}

// What at least two jurors claim, or "" if no two agree on something definite.
function majority(reports) {
  var top = mostCommon(reports.map(claim));
  return top.votes >= 2 && top.value !== "unsure" ? top.value : "";
}

// Pure arithmetic. `senior` is null unless there was no majority.
function decide(reports, senior) {
  var decision = senior ? claim(senior) : majority(reports);
  // A verdict stands forever, so without someone to vouch for it there is none.
  if (!decision) throw new Error("The panel could not agree");
  var agreeing = reports.concat(senior || []).filter(function (r) { return claim(r) === decision; });

  if (decision.indexOf("same ") === 0) {
    return { sameAs: agreeing[0].sameAs, ok: true, canonical: agreeing[0].canonical, tier: "", reason: "" };
  }
  if (decision !== "new") {
    return { sameAs: -1, ok: false, canonical: "", tier: "", reason: agreeing[0].reason };
  }
  var level = agreeing.reduce(function (sum, r) { return sum + r.step; }, 0) / agreeing.length;
  var name = mostCommon(agreeing.map(function (r) { return keyOf(r.canonical); }).filter(Boolean)).value;
  var named = agreeing.filter(function (r) { return keyOf(r.canonical) === name; })[0];
  return { sameAs: -1, ok: true, canonical: named ? named.canonical : "", tier: tierFor(level), reason: "", level: level };
}

// juror(question, answer, known, crowd, effort) -> report, as in judge.js.
// Returns the judge that verdicts.js expects.
function createPanel(juror, options) {
  var stragglerMs = options && options.stragglerMs !== undefined ? options.stragglerMs : STRAGGLER_MS;

  return async function judge(question, answer, known) {
    // Only ratings set by hand are shown as a yardstick. If the model's own
    // ratings were shown too, a rating would depend on who played before.
    var list = known.map(function (k) { return { answer: k.answer, step: k.byHand ? STEP[k.tier] : undefined }; });
    function ask(crowd, effort) {
      return juror(question, answer, list, crowd, effort).then(function (report) {
        // It named a known answer but did not point at it: point for it.
        if (report.sameAs < 0 && report.fits === "yes" && keyOf(report.canonical)) {
          report.sameAs = list.findIndex(function (k) { return keyOf(k.answer) === keyOf(report.canonical); });
        }
        return report;
      });
    }
    var reports = await gather(CROWDS.map(function (crowd) { return ask(crowd, "low"); }), stragglerMs);
    return decide(reports, majority(reports) ? null : await ask(EVERYONE, "high"));
  };
}

module.exports = { createPanel: createPanel, decide: decide, majority: majority, tierFor: tierFor, STEP: STEP, CROWDS: CROWDS, EVERYONE: EVERYONE };
