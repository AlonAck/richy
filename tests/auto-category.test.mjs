// A hand-typed entry lands in the category its name belongs to, without the
// user having to tap a suggestion. Runs the shipped functions.
//
//   node tests/auto-category.test.mjs
import { section, eq, done } from "./statement-import/harness.mjs";
import { pullApp } from "./motivation/extract.mjs";

const { autoCatId, DEFAULT_CATEGORIES } = pullApp(["autoCatId", "DEFAULT_CATEGORIES"]);
const cats = DEFAULT_CATEGORIES.concat([
  { id: 171, name: "כלב" }, { id: 172, name: "Pets & vet" },
  { id: "tag-business", name: "Business", synced: "business" }
]);
const at = (label, tx = [], income = false) => {
  const id = autoCatId(label, income, tx, cats);
  return (cats.find((c) => c.id === id) || {}).name;
};
const row = (label, catId, date = "2026-12-01", more = {}) => ({ type: "expense", amount: 10, label, catId, date, ...more });

section("everyday words, in Hebrew and English");
for (const [label, want] of [
  ["סופר", "Food"], ["קניות בסופר", "Food"], ["שופרסל", "Food"], ["grocery shopping", "Food"],
  ["סופר פארם", "Health"], ["תרופות", "Health"], ["ארוחת צהריים", "Restaurants"], ["coffee", "Restaurants"],
  ["דלק", "Transport"], ["אוטובוס", "Transport"], ["ביטוח רכב", "Transport"], ["שכירות", "Housing"],
  ["נעליים", "Shopping"], ["סרט", "Entertainment"], ["Food", "Food"]
]) eq(label, at(label), want);

section("categories the user made");
eq("named in the label", at("אוכל לכלב"), "כלב");
eq("the label is part of the name", at("vet"), "Pets & vet");
eq("a mirrored tag is never chosen", at("business"), "Other");

section("nothing recognised");
eq("an expense is Other, not the first category", at("qwzx"), "Other");
eq("so is an empty label", at(""), "Other");
eq("income is Salary", at("", [], true), "Salary");

section("the user's own history");
eq("beats the keyword list", at("דלק", [row("דלק", "c11")]), "Other");
eq("the latest filing wins", at("yoga", [row("yoga", "c5", "2026-10-01"), row("yoga", "c5", "2026-10-02"), row("yoga", "c4", "2026-11-01")]), "Health");
eq("a shared whole word is enough", at("yoga class", [row("yoga", "c4")]), "Health");
eq("a longer word starting the same does not beat a keyword", at("car", [row("carrefour", "c2")]), "Transport");
eq("but still helps while typing", at("yog", [row("yoga", "c4")]), "Health");
eq("a deleted category is ignored", at("yoga", [row("yoga", "gone")]), "Other");

section("rows the old add sheet left in the first category");
eq("lose to a keyword", at("דלק", [row("דלק", "c1"), row("דלק", "c1")]), "Transport");
eq("unless the user picked it", at("דלק", [row("דלק", "c1", "2026-12-01", { catPicked: true })]), "Housing");
eq("and still count when nothing else fits", at("qwzx", [row("qwzx", "c1")]), "Housing");

done("auto-category");
