# Statement import: why a fresh Claude chat gets it right and Richy gets it wrong, and the plan to fix it

Written 21 Dec 2026. Every finding below was reproduced against the shipping code, not just read.
Reproductions: `node tests/statement-import/audit/repro.mjs` (7 of 7 findings reproduce today).

---

## 1. The short version

**Richy's design is not the problem. Richy does one blind pass; the chat does a verified loop.**

Richy already works the way a chat does under the hood: the model decides the layout (which column is
the date, which way the money moves) and plain code does the arithmetic. That is a good design, because
the model never retypes a number. What Richy is missing is everything the chat does *around* that step:

| What the chat does | What Richy does |
|---|---|
| Reads **every row** of the file | The model sees ~90 rows of any file over 260 rows: 30% of a 300-row file, 9% of 1,000 rows, 3% of 3,000 (F4) |
| Runs code on the whole file, **looks at the result**, notices NaNs, dropped rows, a sum that is off, and fixes it | Applies the reading once, checks it on **3 example rows** plus "do the dates parse", and stops. No row is ever counted as lost (F1) |
| **Reconciles to the file's own numbers**: opening + sum = closing balance, row count, printed totals | Never compares anything to the file's numbers. When a missing row breaks the balance chain, it silently throws the bank's closing balance away (F2) |
| Decides number format, date format and sign convention **once, for the whole file** | Decides number format **per cell**: `1.234` becomes `1.23`; `CHF 12.50` becomes nothing (F3) |
| Uses the bank's own category column as a hint | Instructs the reader to **discard** it (F7) |
| Categorises with the whole file in view (dates, repeat cadence, amounts), thinking on, free-form categories | Categorises 40 distinct merchant names at a time, **no dates, thinking off**, forced into ~10 buckets (F7) |
| Starts fresh every time | Remembers a file's layout and reuses it with **no model call and no proof**, so one wrong or colliding layout is wrong forever (F5) |
| Says "I couldn't read row 37" | Drops rows without a word |
| Reports the balance as the file says | Sets the card bill aside, so a bank file without a balance column lands **4,000 off** in a test (F6) |

That is why it feels like "ALWAYS wrong": the failures are silent and some of them persist. It is also
why the fix is not "better regexes". It is **verification, accounting and visibility**.

### The target

> Richy is never *silently* wrong. Every import either reconciles to the file's own numbers, or says
> exactly which rows or totals do not, and why.

"Once and for all" cannot honestly mean "no bank will ever surprise us". It means: a wrong import is
always visible, and every wrong file becomes a permanent regression test within a day.

### What I could not test

* **The model leg.** This container has no Anthropic API key, so I could not run the live prompt test
  (`tests/statement-import/live.mjs --api`). Everything about model behaviour below is from reading the
  prompts and payloads, not measured. Every code finding was tested with a *perfect* hand-written reading, so
  those bugs exist even when the model is flawless.
* **Your actual file.** I do not have the CSV that fails. The bugs below are real and serious, but I cannot
  promise they are the ones *your* file hits. Phase 0 closes that gap, and step 1.7 makes it impossible to
  guess again.

---

## 2. Findings

Severity: **S1** wrong money with no warning. **S2** wrong or degraded result, partly visible.

| ID | Sev | Finding | Evidence |
|---|---|---|---|
| F1 | S1 | **Rows vanish silently.** `IMP_SUMMARY` (`budget-app.jsx:16521`) drops any row whose description *starts with* "Total", "Balance", "יתרה", "סה"כ". Real merchants: Total Wine, Balance Bar, Balance Transfer Fee. The reading is accepted (`ok: true`). Any row whose amount cannot be parsed is dropped the same way (`impApply`, `if (!m) continue`). Nothing counts rows in vs rows out. | 300-row file, perfect reading: **210 of 300** imported, net off by 2,645.70 |
| F2 | S1 | **Nothing reconciles.** The only checks are 3 example rows, date readability and a date-range sanity test. The balance chain (`impBalanceDirs`) is used only to find direction; if under 70% of links match it returns `null` and the closing balance is discarded with no message. F1 breaks the chain, so the bank's real balance is lost exactly when it is needed. | Same file: `closing: null` |
| F3 | S1 | **Number format is decided per cell** (`impParseMoney`). `1.234` reads 1.23, `€ 1.099` reads 1.10, `12.345` reads 12.35. Currency tokens outside a short list (`CHF`, `kr`, `zł`) make the amount unreadable, so the row is dropped. | `repro.mjs` F3 |
| F4 | S2 | **The model sees a sample.** Files over 260 rows show head 70, tail 20 and the edges of sections (`IMP_SAMPLE_*`), capped at 340 rows and 80 chars per cell. The layout is guessed from that and applied blind to the rest. Proof is 3 rows the model chose itself. | 30% / 9% / 3% seen |
| F5 | S1 | **A saved layout is trusted forever.** Same fingerprint means no model call, and the cached path has no proof rows (`impRecipeFromLayout` builds `examples: []`). Two exports with identical column titles but opposite sign conventions (checking vs card) collide. Also, a wrong layout the user confirmed once is reused on every later import until they tap "read again". | A card file read with a checking layout: **4 of 5 purchases became income** |
| F6 | S1 | **The balance model disagrees with the bank.** Card-bill lines are set aside by default (`impSetAside`) so spending is not double counted when the card file is also imported. If it is not, the balance is overstated by the bills. The bank's figure only rescues this when the file has a running-balance column. | Bank 8,300 vs Richy 12,300 |
| F7 | S2 | **Categorising is starved.** `importSort` sends `id │ direction │ count │ median amount │ text`, with `thinking: disabled` and one of ~10 buckets, falling back to "Other". The reader prompt says "never the bank's own category column", discarding the best hint Israeli card files and Chase/Amex exports carry. | `repro.mjs` F7 |
| F8 | S2 | **Failure reasons are thrown away.** Any server failure (token expired, rate limit, 504 after 50s, bad JSON) drops silently to a deliberately narrow offline reader with keyword categories, where everything unknown is "Other". The user sees a note, but nobody can tell from outside how often imports take this path. | `impReadSheets` catch, `impOfflineInfo` |
| F9 | S2 | **The safety net had holes.** (a) `npm test` stopped at suite 3 since 30 Sep: the Restaurants commit added `keywordCatIn` to `impOfflineInfo` but not to the test extractor, so the review, balance and server suites behind it never ran. **Fixed in this branch** (one word in `extract.mjs`); all 11 suites are green again. (b) The whole corpus is 18 hand-written fixtures, the largest 86 rows, most 3 to 25, written by the same author as the code. (c) The live model test needs a Windows-only CLI path (`live.mjs:31`) and is not in CI, so a prompt regression is never caught. | `npm test` before/after |

### Smaller things worth fixing in passing
* `importRead` runs at effort `"low"` on the first attempt, on the single call every later number depends on.
* The review never asks "does this look like a real statement?" until the user has manually flipped a line (`fileFlipFor`).
* Files of one format are treated as one account (`impBankBalance` keys on fingerprint). Checking and savings at one bank share an export format, so only one balance counts.
* Zero-amount rows are dropped (harmless, but they are not counted either).

---

## 3. The plan

Principles, so this does not become a mess:

1. **Invariants before intelligence.** Nothing gets smarter until wrongness is detectable.
2. **No silent paths.** Every row has a recorded fate. Every fallback records its reason.
3. **The model proposes, code verifies, the loop closes.** The model never retypes numbers; it is shown exact discrepancies and revises the declarative reading.
4. **Every bug becomes a test the day it is found.**
5. **One core.** The import logic ends up in one pure module that web, server and (later) iOS all use.

Sizes: **S** under a day, **M** 1 to 3 days, **L** about a week. All phases run on your Windows machine except 5.2.

### Phase 0: Ground truth and a safety net (do first)

| # | Step | Size | Done when |
|---|---|---|---|
| 0.1 | ✅ Repair the test chain (`keywordCatIn` in `extract.mjs`). | done | `npm test`: 11 suites green |
| 0.2 | ✅ Add `audit/repro.mjs` as the open-bug list. | done | 7 of 7 reproduce |
| 0.3 | **Collect real files.** 8 to 12 real exports: every bank and card you and your girlfriend use, plus a US and a European one if you can. For each, save the chat's answer as the truth: row count, total in, total out, closing balance, and categories for ~30 lines. Needs your files. | S (you) | Files exist locally |
| 0.4 | **Anonymiser** (`tools/anonymise-statement.mjs`): replaces merchant names and perturbs amounts consistently while keeping shape, signs, sums relationships and balance chains. Real bank data must never enter git; the anonymised copy can. | M | A real file in, a shareable file out, same reconciliation result |
| 0.5 | **Truth format and scoreboard** (`corpus/*.csv` + `*.truth.json`, `npm run import:score`): per file prints rows recovered vs expected, sum match, closing-balance match, category accuracy. Two modes: perfect-model (code only) and live. | M | One table, one row per file |
| 0.6 | **Live eval in CI nightly** with an API key; remove the hard-coded Windows CLI path from `live.mjs`. | S | Red build when a prompt change breaks a file |
| 0.7 | **Make the repro bugs permanent tests** as each fix lands: move the F-case into `reading.test.mjs` or `pipeline.test.mjs`. | rolling | `audit/repro.mjs` prints "0 of 7" |

### Phase 1: Make wrong impossible to hide (code only, no model change)

| # | Step | Fixes | Size | Done when |
|---|---|---|---|---|
| 1.1 | **Row ledger.** Every row in every table ends in exactly one fate: `transaction`, `header`, `model-skipped`, `summary`, `unreadable(reason)`. Totals are carried on the result. | F1 | M | Rows in = rows out + named exceptions, for every fixture |
| 1.2 | **Evidence-based summary detection** replaces the prefix regex. A row is a summary only if it has no real counterparty text and (a) its amount equals the sum of the block above it, or (b) it is outside the date column's pattern. Anything ambiguous goes to the exception list, never to the bin. | F1 | M | "Total Wine", "Balance Transfer Fee", "יתרה" merchants import; a real "סה"כ" row is still skipped |
| 1.3 | **Per-file number format.** Infer once from every numeric cell (`1.234,56`, `1,234.56`, `1'234.50`, `1 234,56`, Indian lakh). A single-separator cell is resolved by what the column's other cells do. Accept any ISO 4217 code and every symbol in `CURRENCY_OPTIONS`. Unknown token means unreadable-with-reason, counted, never dropped. | F3 | M | `1.234` in a European file reads 1234; `CHF 12.50` reads 12.50 |
| 1.4 | **Reconciliation engine** `impReconcile()`: balance chain (opening + sum = closing, every step), control totals and counts printed in the file ("סה"כ חובה", "Total debits", "Number of transactions"), direction plausibility (a card file is mostly charges), date-range plausibility. Returns `reconciled` / `partial` / `failed` plus the exact rows that disagree. **A reading is never `ok` with unreadable rows or a broken chain.** | F2 | L | The F1 file fails loudly before 1.2 and reconciles after it |
| 1.5 | **Keep the closing balance even when the chain breaks.** The printed balance on the newest line is the bank's truth. Use it, with `confidence: low` and the broken links listed, instead of `null`. | F2 | S | F2 repro prints a closing balance |
| 1.6 | **Trust saved layouts only after re-proof.** Every cached use re-runs the invariants. With no balance column and no control totals, send a 15-row verification call before trusting it. Fingerprint adds column count, sign distribution and value shape. A layout is never saved when invariants failed or the user flipped lines. | F5 | M | Card-vs-checking collision is caught; both repro lines read right |
| 1.7 | **Import report.** A "Something looks wrong → copy report" button on the review screen. The JSON holds the layout, every row's fate, invariants, which path ran (model / cached / offline) and why a fallback happened. User-initiated, no telemetry. | F8 | M | One pasted blob is enough to diagnose any bad import, so no more guessing |

### Phase 2: Let the model see everything and iterate (this is the chat's loop)

| # | Step | Fixes | Size | Done when |
|---|---|---|---|---|
| 2.1 | **Whole-file view.** Remove the 340-row cap. Up to ~60k characters (about 1,500 rows) show every row. Beyond that, *shape-run compression*: runs of rows with an identical cell-shape signature show first 3, last 3 and a count, and every row whose shape differs, fails to parse, or is a summary candidate is always included. | F4 | M | Model sees every distinct shape in a 3,000-row file |
| 2.2 | **Exceptions pass.** After the reading is applied, send only the exceptions (unreadable rows, summary candidates, minority-sign rows, chain breaks) with raw cells and the reason. The model answers per row: transaction (with the fix), summary, or noise. Apply, re-run `impReconcile`. Up to 3 rounds, each showing only what changed. | F1 F2 F4 | L | A file with 5 odd rows converges to `reconciled` without the user doing anything |
| 2.3 | **Evidence in the schema.** The reading must declare `numberFormat`, `signConvention` and date order, each with a quoted row as evidence, so a guess has to point at data. | F3 | S | Schema requires them |
| 2.4 | **Right effort for the job.** First read of a new format and any file over ~250 rows: `medium`. A verified cached format: `low`. | | S | Measured in the scoreboard |
| 2.5 | **Keep the bank's category column** as `bankCategoryColumn` and pass it to the sorter as a hint, not an authority. | F7 | S | Reader prompt no longer says to discard it |

### Phase 3: Categories as good as the chat's

| # | Step | Fixes | Size | Done when |
|---|---|---|---|---|
| 3.1 | **Context-rich sort request:** first and last date, count, repeat cadence (weekly / monthly / one-off), amount range, direction, bank category, statement type. Thinking on at low effort, ~25 lines per chunk. | F7 | M | Scoreboard category accuracy up vs baseline |
| 3.2 | **Do not dump into "Other".** The model may return `suggestNew` with a name when nothing fits. The review already lets a user make a category, so this becomes one tap. | F7 | M | "Other" share on the corpus is small |
| 3.3 | **Kind accuracy** (card bill, own transfer, person, cash, fee) measured and tuned on the corpus, since these decide the balance. | F6 | M | Kind accuracy reported separately |
| 3.4 | **Targets:** confident lines ≥ 95% correct against the chat's labels; "unsure, please check" lines ≤ 15% of a file. | | | On the scoreboard, live mode |

### Phase 4: A balance that matches the bank

| # | Step | Fixes | Size | Done when |
|---|---|---|---|---|
| 4.1 | **Card-bill rule (needs your decision, D2).** Recommended: set a card bill aside **only when that card's own file is in Richy or in this import**; otherwise count it as spending ("Card bill, not itemised") so the balance equals the bank's. | F6 | M | F6 repro: 8,300 = 8,300 |
| 4.2 | **Proof card** at the top of the review: `Your file: 214 rows · in ₪X · out ₪Y · closing ₪Z` then `✓ every row read · ✓ totals match · ✓ closing balance will be ₪Z`, or the exact red items with tap-to-inspect. This is the chat's "let me double-check" made visible, and it is what the user sees instead of "trust me". | all | M | Wrong imports are visibly wrong |
| 4.3 | **Account identity.** Key accounts on a masked account suffix from the file's preamble, not the layout fingerprint, so checking and savings at one bank stay separate. | | M | Two accounts, one format, two balances |
| 4.4 | **Reconcile with what Richy already holds**: "Richy had X, the file says Y, set to Y?" | | S | Visible, one tap |

### Phase 5: Ship it everywhere

| # | Step | Size | Notes |
|---|---|---|---|
| 5.1 | **One core.** Extract the import logic from `budget-app.jsx` into a pure module (`lib/import-core.js`) used by the web build and the server. | L | Enables the server-side loop and gives iOS and Android the same import with no port |
| 5.2 | **iOS** (MacBook session): file picker, upload, native review screen. Native calls the same API. | M | Only step needing the Mac. The SwiftUI app has no importer today |
| 5.3 | **Privacy and store forms.** Whole-file upload changes what is sent; update `privacy.html`, the App Store privacy label (Financial Info), Play Data safety, and run the `open-finance-legal` checklist (Amendment 13, cross-border). | S | Required before release |
| 5.4 | **Beta loop.** 10 real users, "copy report" button, consent to add failing files (anonymised) to the corpus. | S | The corpus grows from reality, not imagination |
| 5.5 | **Monitoring.** Counters: import path (model / cached / offline), reconcile pass rate, user flips per import. Alert when the pass rate dips. | S | Catches a bank changing its export format |

### Order and dependencies

`0.3` (your files) is the only thing blocking. `0.4`, `0.5`, `0.6` need it. Phase 1 needs nothing but
this repo and can start immediately. Phase 2 needs Phase 1's `impReconcile` (it is the loop's judge).
Phase 3 and 4 can run in parallel after Phase 2. Phase 5 last.

### Definition of done

* **Gate A, code:** all 7 repro cases fixed and moved into the real suites; corpus ≥ 30 files across ≥ 12 formats; with a perfect reading, **100%** of rows recovered, sums matched, closing balance matched.
* **Gate B, live model:** ≥ 95% of corpus files reconcile first try; the rest reconcile within the loop; **zero imports that finish unreconciled without saying so**.
* **Gate C, categories:** step 3.4 targets met.
* **Gate D, yours:** the files that fail for you today pass.

---

## 4. Decisions I need from you

| # | Decision | My recommendation |
|---|---|---|
| D1 | **Send the whole file to the server** instead of a sample? Rows are already sent today and `privacy.html` says so, but a whole year is a bigger share. | Yes. It is the single biggest accuracy lever, and it needs the privacy update in 5.3. |
| D2 | **Card bills:** count them unless the card's own file is present (4.1)? | Yes. Balance then matches the bank. |
| D3 | **Cost per import:** `medium` effort on first read of a new format. Roughly a few cents of model cost, then cached. | Yes. A wrong import costs far more than that in trust. |
| D4 | **Where the loop runs:** client (reuses what exists, quicker) or server (needs the shared core, serves iOS too). | Client for Phases 1 to 4, server after 5.1. |

## 5. What I need from you now

1. **One failing file** (anonymise the names if you like) **and the chat's answer for it**: the rows, totals, balance and categories it got right.
2. **Which Richy** you tested: the web app at richy-mgkl.vercel.app, or the iOS app. The iOS app has no importer yet (ROADMAP, Tier 0).
3. Answers to D1 to D4.

With the file I can tell you *which* of F1 to F8 your file hits, which is worth knowing before you spend a week on the rest.

---

## 6. What changed in the repo so far

* `tests/statement-import/extract.mjs`: added `keywordCatIn` to the extracted helpers. Restores `npm test` (all 11 suites pass). No app code changed.
* `tests/statement-import/audit/repro.mjs`: the seven reproductions. Not in `npm test` by design.
* This document.
