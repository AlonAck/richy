// Turning what a player typed into a lookup key.
//
// Two spellings with the same key are the same answer, with no model call
// needed: "תל-אביב", "תל אביב" and "תל אביב!" all meet here. Anything looser
// than this (פריז / פאריס / Paris) is left to the judge, which links the new
// spelling to the entry that already exists (see verdicts.js).

var FINALS = { "ך": "כ", "ם": "מ", "ן": "נ", "ף": "פ", "ץ": "צ" };

// Control characters, and the bidi marks that can visually reorder a line.
var INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  var text = value.normalize("NFC").replace(INVISIBLE, " ").replace(/\s+/g, " ").trim();
  // Cut by code point, so an emoji is never sliced in half.
  return Array.from(text).slice(0, maxLength).join("").trim();
}

function keyOf(value) {
  return String(value == null ? "" : value)
    .normalize("NFKD")
    .replace(/[\u0591-\u05c7\u0300-\u036f]/g, "") // niqqud, cantillation, Latin accents
    .toLowerCase()
    .replace(/[ךםןףץ]/g, function (c) { return FINALS[c]; })
    .replace(/[^\p{L}\p{N}]/gu, "");
}

module.exports = { cleanText: cleanText, keyOf: keyOf };
