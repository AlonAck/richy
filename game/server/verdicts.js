// One answer, one verdict, forever.
//
// THE PROMISE: two players who give the same answer to the same question always
// get the same rating - in the same second, in different rooms, or a year apart.
//
// A language model cannot promise that on its own: ask it twice and it may say
// "rare" once and "very rare" the next time. So its word is only ever used once.
// Each question has a book of verdicts, and three rules keep the promise:
//
//   1. The book is read first. A spelling that is already in it never reaches
//      the model.
//   2. A new spelling is shown to the model together with everything in the
//      book. If it is the same thing, the spelling is linked to the existing
//      verdict and the model's own rating is thrown away.
//   3. A new verdict is written only if the book has not changed since the
//      model read it. If a friend's answer got there first, the model looks
//      again with that answer in front of it.
//
// Verdicts are never edited or removed by the game, so a copy in memory can be
// out of date but can never be wrong.
//
// Answers rated by hand in questions.js come first and always win.

var normalize = require("./normalize.js");

var MAX_ATTEMPTS = 12;       // more than a full room answering at the same moment
var MAX_REJECTED_SHOWN = 150; // keeps the prompt small if people type nonsense

// A book is { entries: [{ id, ok, answer, tier, reason }], keys: { key: id } }.
// Hand-rated answers are referred to by name ("s:..."), not by position, so the
// bank can be reordered without pointing old spellings at the wrong answer.
function emptyBook() { return { entries: [], keys: {} }; }

function seedEntries(question) {
  if (!question.seedIndex) {
    var index = { entries: [], byKey: {}, byId: {} };
    question.seeds.forEach(function (s) {
      var entry = { id: "s:" + s.keys[0], ok: true, answer: s.answer, tier: s.tier, reason: "", byHand: true };
      index.entries.push(entry);
      index.byId[entry.id] = entry;
      s.keys.forEach(function (k) { index.byKey[k] = entry; });
    });
    question.seedIndex = index;
  }
  return question.seedIndex;
}

function has(object, key) { return Object.prototype.hasOwnProperty.call(object, key); }

function entryById(question, book, id) {
  var seeds = seedEntries(question);
  if (has(seeds.byId, id)) return seeds.byId[id];
  for (var i = 0; i < book.entries.length; i++) if (book.entries[i].id === id) return book.entries[i];
  return null; // a hand-rated answer that has since been removed from the bank
}

function find(question, book, key) {
  var seeds = seedEntries(question);
  if (has(seeds.byKey, key)) return seeds.byKey[key];
  return has(book.keys, key) ? entryById(question, book, book.keys[key]) : null;
}

function shownToJudge(question, book) {
  var rejected = book.entries.filter(function (e) { return !e.ok; }).slice(-MAX_REJECTED_SHOWN);
  return seedEntries(question).entries
    .concat(book.entries.filter(function (e) { return e.ok; }))
    .concat(rejected);
}

function publicVerdict(entry) {
  return entry.ok
    ? { ok: true, answer: entry.answer, tier: entry.tier }
    : { ok: false, reason: entry.reason };
}

function createVerdicts(store, judge) {
  var memory = {}; // question id -> the latest book this server has seen

  async function verdictFor(question, text) {
    var key = normalize.keyOf(text);
    if (!key) return { ok: false, reason: "צריך לכתוב תשובה במילים." };

    var hit = find(question, memory[question.id] || emptyBook(), key);
    if (hit) return publicVerdict(hit);

    var book = await store.readBook(question.id) || emptyBook();
    var ruling = null;

    for (var attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      memory[question.id] = book;
      hit = find(question, book, key);
      if (hit) return publicVerdict(hit);

      // After losing a race, the ruling in hand may already name what the
      // friend's answer was. Then there is nothing left to ask.
      var twin = ruling && ruling.ok ? find(question, book, normalize.keyOf(ruling.canonical)) : null;
      if (!twin) {
        var known = shownToJudge(question, book);
        ruling = await judge(question.text, text, known);
        twin = ruling.sameAs >= 0 ? known[ruling.sameAs] : null;
      }

      var outcome = await store.updateBook(question.id, commit(question, key, text, ruling, twin, book.entries.length));
      book = outcome.book;
      memory[question.id] = book;
      if (outcome.entry) return publicVerdict(outcome.entry);
    }
    throw new Error("Could not settle a verdict");
  }

  return { verdictFor: verdictFor };
}

// Decides on one change to the book. The store writes it only if the book is
// still the one that was passed in, and otherwise calls this again with the new
// one (store.js), so it must stay free of side effects.
function commit(question, key, text, ruling, twin, entriesJudged) {
  return function (stored) {
    var book = stored || emptyBook();

    var already = find(question, book, key);
    if (already) return { book: book, entry: already, write: false };

    var canonicalKey = ruling.ok ? normalize.keyOf(ruling.canonical) || key : key;
    var match = (twin && entryById(question, book, twin.id)) || find(question, book, canonicalKey);

    if (!match) {
      // Rule 3: someone added an answer the model has not been shown.
      if (book.entries.length !== entriesJudged) return { book: book, entry: null, write: false };
      match = {
        id: "d" + book.entries.length,
        ok: ruling.ok,
        answer: normalize.cleanText(ruling.ok && normalize.keyOf(ruling.canonical) ? ruling.canonical : text, 40),
        tier: ruling.ok ? ruling.tier : "",
        reason: ruling.ok ? "" : normalize.cleanText(ruling.reason, 90) || "התשובה הזאת לא מתאימה לשאלה."
      };
      book.entries.push(match);
      book.keys[canonicalKey] = match.id;
    }
    book.keys[key] = match.id;
    return { book: book, entry: match, write: true };
  };
}

module.exports = { createVerdicts: createVerdicts, emptyBook: emptyBook };
