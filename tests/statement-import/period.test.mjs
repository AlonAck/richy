// An import has to show up in Money in, Money out and the savings rate. Those
// numbers read the app-wide period (periodWindow), which opens on the CURRENT
// month - while a bank file is almost always about a past one. Left alone, a
// September file imported in December sat entirely outside "December": income
// and expense read 0 and the savings rate read "-". The import now moves the
// period to the smallest one that holds it (periodFitting).
//
//   node tests/statement-import/period.test.mjs
import { app } from "./extract.mjs";
import { section, check, eq, done } from "./harness.mjs";

const { impFlowSpan, periodFitting, periodWindow, periodFlow } = app;

const TODAY = "2026-12-14";
const O = { today: TODAY, lang: "en" };
const win = (p, extra) => periodWindow(p, Object.assign({}, O, extra || {}));
const row = (date, type, amount, extra) => Object.assign({ id: date + type + amount, type, amount, label: "x", date, repeat: "none", pending: false, catId: "c1", category: "Food" }, extra || {});

// ---------------------------------------------------------------------------
section("the stretch of dates an import has to cover");
eq("one month of rows", impFlowSpan([row("2026-09-03", "expense", 10), row("2026-09-28", "income", 100)], TODAY), { from: "2026-09-03", to: "2026-09-28" });
eq("transfers, pending and future rows do not count", impFlowSpan([
  row("2026-01-02", "expense", 500, { transfer: true, catId: "savings-transfer", category: "Card bill" }),
  row("2026-12-30", "expense", 5),
  row("2026-12-01", "expense", 5, { pending: true }),
  row("2026-10-10", "expense", 7)], TODAY), { from: "2026-10-10", to: "2026-10-10" });
eq("nothing countable gives no span", impFlowSpan([row("2026-02-02", "expense", 9, { transfer: true })], TODAY), null);
eq("no rows gives no span", impFlowSpan([], TODAY), null);

// ---------------------------------------------------------------------------
section("the period that holds an import");
eq("a September file picks September", periodFitting("2026-09-01", "2026-09-30", O), { unit: "month", back: 3 });
eq("this month's file picks this month", periodFitting("2026-12-02", "2026-12-13", O), { unit: "month", back: 0 });
eq("a file across two months picks the quarter", periodFitting("2026-11-15", "2026-12-10", O), { unit: "quarter", back: 0 });
eq("a file across a year end that no single month, quarter or year holds picks all time", periodFitting("2025-12-20", "2026-01-10", O), { unit: "all", back: 0 });
eq("a whole earlier year picks that year", periodFitting("2025-01-05", "2025-12-30", O), { unit: "year", back: 1 });
eq("a file older than anything reachable falls back to all time", periodFitting("2010-01-01", "2010-02-01", O), { unit: "all", back: 0 });
{
  const p = periodFitting("2026-09-01", "2026-09-30", O);
  const w = win(p);
  check("the chosen window really holds the file", w.from <= "2026-09-01" && "2026-09-30" <= w.end, w);
  eq("and is labelled for the done screen", w.label, "Sep 2026");
  // Rolling windows (Settings > Date Range) are 30 days, not calendar months.
  const r = periodFitting("2026-11-20", "2026-12-10", Object.assign({ mode: "rolling" }, O));
  const rw = win(r, { mode: "rolling" });
  check("a rolling window is searched too, and holds the file", rw.from <= "2026-11-20" && "2026-12-10" <= rw.end, [r, rw]);
}

// ---------------------------------------------------------------------------
section("the numbers on screen after a September import in December");
{
  const imported = [
    row("2026-09-01", "income", 5000, { catId: "salary", category: "Salary" }),
    row("2026-09-05", "expense", 1200), row("2026-09-12", "expense", 800),
    row("2026-09-20", "expense", 500, { transfer: true, catId: "savings-transfer", category: "Account transfer" })
  ];
  const before = periodFlow(imported, win({ unit: "month", back: 0 }), TODAY);
  eq("on the current month the import reads 0 in / 0 out (the bug)", [before.income, before.expense], [0, 0]);
  const span = impFlowSpan(imported, TODAY);
  const fit = periodFitting(span.from, span.to, O);
  const after = periodFlow(imported, win(fit), TODAY);
  eq("on the fitted period money in is the statement's", after.income, 5000);
  eq("money out is the statement's, without the transfer", after.expense, 2000);
  eq("so the savings rate is real", Math.round(((after.income - after.expense) / after.income) * 100), 60);
}

done("period");
