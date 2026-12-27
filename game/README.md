# תהום

A party game for up to 8 friends, in the style of "rare answers" diving games.
Everyone gets the same question ("a fruit"), each names one thing, and the fewer
people who would have thought of it, the deeper that diver goes.

Lives at `/tehom/` on the same deployment as Richy, and shares nothing with it but
the server and its keys. A room opens with a 5-digit code; nobody needs an account.

| Rating | Points | Metres |
|---|---|---|
| נפוץ | 10 | 100 |
| מלכודת | 15 | 150 |
| מוכר | 30 | 300 |
| נדיר | 60 | 600 |
| נדיר מאוד | 85 | 850 |
| אחד במיליון | 100 | 1,000 |

## Where things are

```
api/game.js               HTTP entry point
game/server/service.js    what the game can be asked to do
game/server/engine.js     the rules: rooms, rounds, clock, score (pure)
game/server/verdicts.js   one answer, one rating, forever
game/server/panel.js      the rarity algorithm
game/server/judge.js      one model call: prompt, schema, checking the reply
game/server/questions.js  73 questions, 2,155 answers rated by hand
game/server/store.js      Firestore, and an in-memory twin for tests
game/web/                 the page: plain files, copied to public/tehom
tests/game/               tests, and the algorithm's report card
```

## How an answer is rated

1. **Is it in the bank or was it given before?** Then the rating is already written
   down. No model call, no waiting.
2. **Three jurors** (Claude Haiku) look at it at the same time, each picturing a
   different crowd: 15-25, 30-45 and 55-75. Each says whether the answer is real,
   whether it is the same as one already known, and where it sits next to the
   answers we rated by hand for that question.
3. **Two who agree settle the facts.** If no two agree, or nobody recognises it, a
   fourth juror thinks harder and decides.
4. **The rating is the average** of the jurors who took it for a new answer.
5. **It is written down**, and nobody is ever asked about it again.

### Why two friends can never get different ratings

The model's word is used once. Whatever it says is stored under that question
before anyone sees it, and every later answer is read from there. If two friends
send the same new answer at the same moment, only one rating can be written; the
other request finds it and takes it. Another spelling of the same thing ("ליצי",
"ליצ'י", "lychee") is linked to the existing rating, and the model's second
opinion is thrown away.

The tests run this with a fake judge that gives a random rating every time it is
asked, so they pass because of the code and not because the model is consistent.

### How good is it

Measured on questions that were not used for tuning, with 151 answers whose right
ruling is known. The rarity rows hide answers we rated by hand and compare.

| | |
|---|---|
| Same answer in another spelling, language or with a trick added | 25 of 25 |
| Real answers accepted | 21 of 21 |
| Wrong or invented answers refused | 32 of 35 |
| Rarity: exactly the rating we gave by hand | 58% |
| Rarity: within one step | 95% |
| Two answers rated in the wrong order | 4% |

These were measured with the same model run as an assistant working through a list,
not through the API calls the game makes. To measure the real thing:

    ANTHROPIC_API_KEY=... node tests/game/measure-judge.mjs 3

What we tried and dropped: a "trap" flag from the model (it was wrong every time;
traps are now only set by hand), and letting the fourth juror overrule a clear
majority or weigh in on rarity (no better, and slower).

## Fixing a rating you disagree with

Add the answer to its question in `game/server/questions.js`, under the letter of
the rating you want. Answers in the bank always win over stored ones. This also
rescues a real answer that the model did not recognise.

Never reuse a question's id for a different question: stored ratings are filed
under it.

## Running it

    npm run game -- --pretend            made-up ratings, no key needed
    ANTHROPIC_API_KEY=... npm run game   the real judge
    npm run test:game                    the tests

`tests/game/firestore.emulator.mjs` runs the same promise against a real Firestore
emulator; its first lines say how.

On the server it needs `ANTHROPIC_API_KEY` and `FIREBASE_SERVICE_ACCOUNT`, which
Richy already uses. It keeps three collections, `gameRooms`, `gameVerdicts` and
`gameUsage`, that only the server can touch. Rooms are deleted after a day.

## What it can cost

Only an answer nobody has given before costs anything: three small model calls,
rarely four. There is a ceiling of 4,000 such answers a day for everyone together
(`DAILY_JUDGE_CALLS` in `service.js`). Past it, answers already known still work.
