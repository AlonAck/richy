// Reproductions of the import bugs found in the 21 Dec 2026 audit (see
// IMPORT_RELIABILITY_PLAN.md). Run it with:
//
//   node tests/statement-import/audit/repro.mjs
//
// It is deliberately NOT part of `npm test`: while a bug is open this prints
// "REPRODUCED". When the plan's step for it lands, the line flips to "fixed"
// and the step moves into the real suites as a permanent test.
//
// Every case feeds the SHIPPING code (extracted from budget-app.jsx, like the
// real tests) a perfect, hand-written reading - the answer a flawless model
// would give. So whatever goes wrong here is the code's fault, not the model's.
import { createRequire } from "module";
import { app, ROOT } from "../extract.mjs";
import { answer } from "../answers.mjs";

const require = createRequire(import.meta.url);
const server = require(ROOT + "/api/_import.js");
const { impParseMoney, impParseDelimited, impRecipeFrom, impReadWithRecipe, impLayoutFrom, impFingerprint, impReadSheets,
  impSample, impSetAside, impBalancePlan, impAnchorBalance, balanceAt } = app;
const TODAY = "2026-12-21";
const sheetsOf = (csv) => [{ name: "s", rows: impParseDelimited(csv) }];
const results = [];
function report(id, title, reproduced, detail) {
  results.push(reproduced);
  console.log((reproduced ? "REPRODUCED " : "fixed      ") + id + "  " + title);
  detail.forEach((d) => console.log("             " + d));
}

// F1 + F2 -------------------------------------------------------------------------
// A checking export whose merchants include real businesses that START with
// "Total" or "Balance". The reading is perfect; rows still vanish, nothing says
// so, and the loss breaks the running-balance chain so the bank's closing
// balance is lost as well.
{
  const merch = [["TOTAL WINE & MORE", -48.2], ["TOTALENERGIES 4411", -61.5], ["BALANCE TRANSFER FEE", -15], ["WHOLE FOODS #123", -82.15],
    ["PAYROLL ACME", 3100], ["NETFLIX", -15.99], ["Balance Bar Co", -24.99], ["SHELL OIL", -45], ["REFUND TARGET", 32.5], ["CHASE CARD PMT", -900]];
  let bal = 5000; const rows = []; let net = 0;
  for (let i = 0; i < 300; i++) {
    const [d, a] = merch[i % merch.length];
    bal = Math.round((bal + a) * 100) / 100; net += a;
    const date = String(1 + Math.floor(i / 28) % 12).padStart(2, "0") + "/" + String(1 + (i % 28)).padStart(2, "0") + "/2026";
    rows.push([date, /,|&/.test(d) ? '"' + d + '"' : d, a.toFixed(2), bal.toFixed(2)].join(","));
  }
  const sheets = sheetsOf("Date,Description,Amount,Balance\n" + rows.join("\n"));
  const ans = answer([{ headerRow: 0, firstRow: 1, dateOrder: "MDY", description: 1, balanceColumn: 3, amount: { column: 2 } }], [], { currency: "USD" });
  const res = impReadWithRecipe(sheets, impRecipeFrom(ans, sheets, false), TODAY);
  const read = res.ok ? res.lines.length : 0;
  const netRead = res.ok ? res.lines.reduce((s, l) => s + (l.dir === "out" ? -l.amount : l.amount), 0) : 0;
  report("F1", "real merchants starting with 'Total' / 'Balance' are dropped, silently", res.ok && read < 300,
    ["file has 300 transactions, the reading was accepted (ok=" + res.ok + ") with " + read + " of them",
      "net of the file " + net.toFixed(2) + " vs net imported " + netRead.toFixed(2)]);
  report("F2", "the bank's closing balance is lost when rows are missing; nothing reconciles the totals", res.ok && !res.closing,
    ["closing balance kept: " + JSON.stringify(res.closing) + " (the file's newest balance is " + rows[299].split(",")[3] + ")"]);
}

// F3 -----------------------------------------------------------------------------
{
  const want = { "1.234": 1234, "€ 1.099": 1099, "12.345": 12345 }; // European thousands, no decimals
  const got = Object.keys(want).map((k) => k + " -> " + impParseMoney(k));
  const dropped = ["CHF 12.50", "kr 125,00", "zł 40,00"].filter((c) => impParseMoney(c) === null);
  report("F3", "number format is guessed per cell, not per file; unknown currency tokens drop the row", Object.keys(want).some((k) => impParseMoney(k) !== want[k]) || dropped.length > 0,
    ["a European file's integers read as: " + got.join(", "), "rows with these amounts vanish: " + dropped.join(", ")]);
}

// F4 -----------------------------------------------------------------------------
{
  const pct = (n) => {
    const rows = ["Date,Description,Amount"];
    for (let i = 0; i < n; i++) rows.push(String(1 + (i % 28)).padStart(2, "0") + "/" + String(1 + (i % 12)).padStart(2, "0") + "/2026,SHOP " + i + ",-" + (10 + (i % 90)) + ".50");
    const sample = impSample(sheetsOf(rows.join("\n")));
    return sample.split("\n").filter((l) => /^r\d+ \|/.test(l)).length / (n + 1);
  };
  const p = [300, 1000, 3000].map((n) => n + " rows -> " + Math.round(pct(n) * 100) + "% seen");
  report("F4", "the model reads a sample of the file, never the whole of it", pct(3000) < 0.5, [p.join(" | ")]);
}

// F5 -----------------------------------------------------------------------------
{
  const checking = sheetsOf("Date,Description,Amount\n03/11/2026,PAYROLL ACME,3100.00\n05/11/2026,WHOLE FOODS,-82.15\n09/11/2026,NETFLIX,-15.99\n12/11/2026,SHELL OIL,-45.00\n18/11/2026,RENT,-1500.00");
  const rec = impRecipeFrom(answer([{ headerRow: 0, firstRow: 1, amount: { column: 2 } }], [], { currency: "USD" }), checking, false);
  const layout = impLayoutFrom(impReadWithRecipe(checking, rec, TODAY).recipe, checking);
  const card = sheetsOf("Date,Description,Amount\n03/12/2026,WHOLE FOODS,82.15\n05/12/2026,NETFLIX,15.99\n09/12/2026,SHELL OIL,45.00\n12/12/2026,AMAZON,129.90\n18/12/2026,PAYMENT THANK YOU,-1000.00");
  let calls = 0;
  const out = await impReadSheets({ sheets: card, name: "card.csv" }, { today: TODAY, layouts: { [impFingerprint(checking)]: layout }, server: async () => { calls++; throw new Error("unreachable"); } }, () => {});
  const asIncome = out.lines.filter((l) => l.dir === "in").length;
  report("F5", "a saved layout is reused with no model call and no proof; a header collision flips the whole file", out.source === "cached" && asIncome >= 4,
    ["source=" + out.source + ", model calls=" + calls + ", " + asIncome + " of 5 lines read as income (4 are card purchases)"]);
}

// F6 -----------------------------------------------------------------------------
{
  const tx = (id, type, amount, label, date, extra) => Object.assign({ id, type, amount, label, date, category: "Other", catId: "x", repeat: "none", pending: false }, extra || {});
  const items = [
    { id: 1, tx: tx(1, "income", 10000, "משכורת", "2026-11-01"), kind: "income", file: 0, dirRead: "in" },
    { id: 2, tx: tx(2, "expense", 3500, "שכר דירה", "2026-11-02"), kind: "purchase", file: 0, dirRead: "out" },
    { id: 3, tx: tx(3, "expense", 1200, "שופרסל", "2026-11-05"), kind: "purchase", file: 0, dirRead: "out" },
    { id: 4, tx: tx(4, "expense", 4000, "ישראכרט", "2026-11-10"), kind: "card_bill", file: 0, dirRead: "out" },
    { id: 5, tx: tx(5, "expense", 1000, "חיסכון", "2026-11-12", { transfer: true }), kind: "own_transfer", file: 0, dirRead: "out" }
  ];
  const aside = impSetAside(items, [0]);
  const adding = items.filter((it) => !aside[it.id]).map((it) => it.tx);
  const opening = [{ id: 99, type: "income", amount: 8000, label: "Opening balance", catId: "opening", category: "Opening balance", opening: true, date: "2026-10-31", asOf: "2026-10-31" }];
  const richy = balanceAt(impAnchorBalance(opening, adding, null, TODAY));
  const truth = 8000 + 10000 - 3500 - 1200 - 4000 - 1000;
  report("F6", "a bank file with no balance column, card bill set aside: Richy's balance is wrong by the bill", richy !== truth,
    ["bank's balance " + truth + " vs Richy's " + richy + " (off by " + (richy - truth) + " = the card bill left out)"]);
}

// F7 -----------------------------------------------------------------------------
{
  const sp = server.sortPayloads({ statement: "bank", currency: "ILS", categories: ["Housing", "Food", "Other"], lines: [{ id: 0, text: "ביט - דנה כהן", dir: "out", n: 2, amount: 120 }] });
  const p = sp.chunks[0].payload;
  const noDates = !/\d{4}-\d{2}-\d{2}/.test(p.messages[0].content);
  const discards = /Never a date[^"]*bank's own category column/.test(server.readPayload({ sample: "x" }).payload.system);
  report("F7", "the sorter gets no dates or context, runs with thinking off, and the reader is told to discard the bank's own category column",
    p.thinking.type === "disabled" && noDates && discards,
    ["sort thinking=" + p.thinking.type + ", dates in request=" + !noDates + ", bank category column discarded by instruction=" + discards]);
}

const open = results.filter(Boolean).length;
console.log("\n" + open + " of " + results.length + " findings still reproduce.");
