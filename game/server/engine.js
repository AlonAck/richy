// The room's state machine. Pure: every function takes the room and the time,
// and touches nothing else - no database, no network, no clock. That is what
// lets tests/game/engine.test.mjs replay thousands of games in a second.
//
//   lobby -> question -> reveal -> question -> ... -> reveal -> final -> lobby
//
// The server owns the clock. There is no background job: any request that
// arrives moves the room forward to where it should be by now (advance), so a
// room nobody is looking at simply waits.

var TIERS = require("./tiers.js").TIERS;

var MAX_PLAYERS = 8;
var MAX_TRIES = 8;            // rejected answers allowed per question
var ROUND_CHOICES = [5, 7, 10];
var SECOND_CHOICES = [15, 25, 40];

var FIRST_LEAD_MS = 4000;     // "3, 2, 1" before the first question
var NEXT_LEAD_MS = 3000;      // pause before each later question
var LATE_GRACE_MS = 1000;     // an answer sent on the buzzer still has to travel
var JUDGE_GIVE_UP_MS = 25000; // a judge call older than this died with its function
var AWAY_MS = 35000;          // no sign of life for this long = nobody waits for you

function GameError(type, message) {
  var e = new Error(message);
  e.gameError = true;
  e.type = type;
  return e;
}

// ---- people --------------------------------------------------------------------
function list(room) {
  return Object.keys(room.players)
    .map(function (id) { return room.players[id]; })
    .sort(function (a, b) { return a.seat - b.seat; });
}
function isActive(room, player, now) {
  return !player.left && now - (room.seen[player.id] || 0) < AWAY_MS;
}
// The host is whoever opened the room. If they are gone, the longest-standing
// player who is still here fills in, so a room can never get stuck.
function hostOf(room, now) {
  var host = room.players[room.hostId];
  if (host && isActive(room, host, now)) return host.id;
  var next = list(room).filter(function (p) { return isActive(room, p, now); })[0];
  return next ? next.id : room.hostId;
}
function requireHost(room, pid, now) {
  if (hostOf(room, now) !== pid) throw GameError("not_host", "רק מי שפתח את החדר יכול לעשות את זה.");
}

function newRoom(code, now) {
  return {
    code: code, rev: 1, createdAt: now, hostId: "", phase: "lobby",
    settings: { rounds: 7, seconds: 25 },
    game: 0, round: 0, startsAt: 0, endsAt: 0, revealEndsAt: 0,
    questions: [], used: [], turns: [], seats: 0, players: {}, seen: {}
  };
}

function join(room, who, now) {
  var here = list(room).filter(function (p) { return !p.left; });
  if (here.length >= MAX_PLAYERS) throw GameError("room_full", "החדר מלא. אפשר עד " + MAX_PLAYERS + " צוללים.");

  var usedColors = list(room).map(function (p) { return p.color; });
  var color = 0;
  while (usedColors.indexOf(color) !== -1) color++;

  var base = who.name || "צולל " + (here.length + 1);
  var name = base;
  for (var n = 2; list(room).some(function (p) { return p.name === name; }); n++) name = base + " " + n;

  room.players[who.id] = { id: who.id, token: who.token, name: name, color: color % MAX_PLAYERS, seat: room.seats++, left: false };
  room.seen[who.id] = now;
  if (!room.hostId) room.hostId = who.id;
}

function leave(room, pid, now) {
  room.players[pid].left = true;
  delete room.seen[pid];
  if (room.phase === "lobby") delete room.players[pid];
  if (room.hostId === pid) {
    var next = hostOf(room, now);
    if (next !== pid) room.hostId = next;
    else if (!room.players[pid]) room.hostId = (list(room)[0] || { id: "" }).id;
  }
}

// ---- the game --------------------------------------------------------------------
function setSettings(room, pid, settings, now) {
  requireHost(room, pid, now);
  if (room.phase !== "lobby") throw GameError("wrong_phase", "אפשר לשנות את זה רק לפני שצוללים.");
  if (ROUND_CHOICES.indexOf(settings.rounds) !== -1) room.settings.rounds = settings.rounds;
  if (SECOND_CHOICES.indexOf(settings.seconds) !== -1) room.settings.seconds = settings.seconds;
}

function openQuestion(room, round, now, lead) {
  room.phase = "question";
  room.round = round;
  room.startsAt = now + lead;
  room.endsAt = room.startsAt + room.settings.seconds * 1000;
  room.revealEndsAt = 0;
  room.turns[round] = {};
}

// `allIds` is the question bank. Questions this room has already seen are held
// back until the bank runs out.
function start(room, pid, allIds, random, now) {
  requireHost(room, pid, now);
  if (room.phase !== "lobby") throw GameError("wrong_phase", "המשחק כבר התחיל.");
  var fresh = allIds.filter(function (id) { return room.used.indexOf(id) === -1; });
  if (fresh.length < room.settings.rounds) { room.used = []; fresh = allIds.slice(); }
  var picked = [];
  while (picked.length < room.settings.rounds) picked.push(fresh.splice(Math.floor(random() * fresh.length), 1)[0]);
  room.questions = picked;
  room.used = room.used.concat(picked);
  room.game += 1;
  room.turns = [];
  openQuestion(room, 0, now, FIRST_LEAD_MS);
}

function turnOf(room, pid) {
  var turns = room.turns[room.round];
  if (!turns[pid]) turns[pid] = { status: "open", rejected: [] };
  return turns[pid];
}

function requireOpenTurn(room, pid, now) {
  if (room.phase !== "question" || now > room.endsAt + LATE_GRACE_MS) throw GameError("too_late", "נגמר הזמן לשאלה הזאת.");
  if (now < room.startsAt - 500) throw GameError("too_early", "השאלה עוד לא נפתחה.");
  var turn = turnOf(room, pid);
  if (turn.status === "judging") throw GameError("judging", "התשובה הקודמת עוד בבדיקה.");
  if (turn.status !== "open") throw GameError("locked", "כבר ננעלה תשובה לשאלה הזאת.");
  return turn;
}

// An answer has two halves: beginTurn holds the player's place while the judge
// thinks, and settleTurn records the ruling. The ticket ties the two together,
// so a ruling that arrives after the room has moved on is dropped.
function beginTurn(room, pid, text, ticket, now) {
  var turn = requireOpenTurn(room, pid, now);
  if (turn.rejected.length >= MAX_TRIES) throw GameError("no_tries", "נגמרו הניסיונות לשאלה הזאת.");
  turn.status = "judging";
  turn.ticket = ticket;
  turn.text = text;
  turn.at = now;
  turn.failed = false;
}

function settleTurn(room, pid, ticket, verdict) {
  var turns = room.phase === "question" ? room.turns[room.round] : null;
  var turn = turns && turns[pid];
  if (!turn || turn.status !== "judging" || turn.ticket !== ticket) return false;
  delete turn.ticket;
  delete turn.at;
  if (!verdict) {
    turn.status = "open";
    turn.failed = true;
  } else if (verdict.ok) {
    turn.status = "locked";
    turn.answer = verdict.answer;
    turn.tier = verdict.tier;
  } else {
    turn.status = "open";
    turn.rejected.push({ text: turn.text, reason: verdict.reason });
  }
  return true;
}

function pass(room, pid, now) {
  requireOpenTurn(room, pid, now).status = "passed";
}

// Give people longer to read when there are more answers to read.
function revealMs(room) {
  return 7000 + 900 * list(room).filter(function (p) { return !p.left; }).length;
}

function nextRound(room, now) {
  if (room.round + 1 < room.questions.length) openQuestion(room, room.round + 1, now, NEXT_LEAD_MS);
  else { room.phase = "final"; room.revealEndsAt = 0; }
}

// The host can cut a reveal short. The round is part of the request, so a
// double tap - or a tap that lands just after the clock did it - skips once.
function skipReveal(room, pid, round, now) {
  requireHost(room, pid, now);
  if (room.phase === "reveal" && room.round === round) nextRound(room, now);
}

function again(room, pid, now) {
  requireHost(room, pid, now);
  if (room.phase !== "final") return;
  list(room).forEach(function (p) { if (p.left) { delete room.players[p.id]; delete room.seen[p.id]; } });
  room.phase = "lobby";
  room.round = 0;
  room.questions = [];
  room.turns = [];
}

// Moves the room to where it should be at `now`. Returns true if it changed.
function advance(room, now) {
  if (room.phase === "question") {
    var turns = room.turns[room.round];
    var changed = false;
    Object.keys(turns).forEach(function (pid) {
      if (turns[pid].status === "judging" && now - turns[pid].at > JUDGE_GIVE_UP_MS) {
        settleTurn(room, pid, turns[pid].ticket, null);
        changed = true;
      }
    });
    var judging = Object.keys(turns).some(function (pid) { return turns[pid].status === "judging"; });
    var waitingFor = list(room).filter(function (p) {
      var t = turns[p.id];
      return isActive(room, p, now) && !(t && (t.status === "locked" || t.status === "passed"));
    });
    var anyoneHere = list(room).some(function (p) { return isActive(room, p, now); });
    var everyoneDone = anyoneHere && waitingFor.length === 0 && now >= room.startsAt;
    var timeIsUp = now >= room.endsAt + LATE_GRACE_MS;
    if (!judging && (everyoneDone || timeIsUp)) {
      room.phase = "reveal";
      room.revealEndsAt = now + revealMs(room);
      return true;
    }
    return changed;
  }
  if (room.phase === "reveal" && now >= room.revealEndsAt) {
    nextRound(room, now);
    return true;
  }
  return false;
}

// ---- what a player is allowed to see ------------------------------------------------
function pointsIn(room, round, pid) {
  var turn = room.turns[round] && room.turns[round][pid];
  return turn && turn.status === "locked" ? TIERS[turn.tier].points : 0;
}
function scoreBefore(room, round, pid) {
  var sum = 0;
  for (var r = 0; r < round; r++) sum += pointsIn(room, r, pid);
  return sum;
}
function resultsOf(room, round) {
  return list(room)
    .filter(function (p) { return !p.left || (room.turns[round] || {})[p.id]; })
    .map(function (p) {
      var turn = (room.turns[round] || {})[p.id] || { status: "open", rejected: [] };
      if (turn.status === "locked") {
        return { id: p.id, answer: turn.answer, tier: turn.tier, points: TIERS[turn.tier].points };
      }
      var last = turn.rejected[turn.rejected.length - 1];
      return { id: p.id, answer: "", tier: "", points: 0, tried: last ? last.text : "", failed: !!turn.failed };
    });
}

// Tokens never leave the server. During a question nobody's answer or rating
// does either - not even the player's own, so the reveal is news to everyone.
function viewFor(room, pid, questionText, now) {
  var revealed = room.phase === "reveal" || room.phase === "final";
  var playing = room.phase === "question" || revealed;
  var view = {
    now: now, rev: room.rev, code: room.code, phase: room.phase, me: pid,
    hostId: hostOf(room, now), settings: room.settings, game: room.game,
    round: room.round, rounds: playing ? room.questions.length : room.settings.rounds,
    players: list(room).map(function (p) {
      var before = playing ? scoreBefore(room, room.round, p.id) : 0;
      var turn = playing && room.turns[room.round][p.id];
      return {
        id: p.id, name: p.name, color: p.color, left: p.left, active: isActive(room, p, now),
        before: before, score: before + (revealed ? pointsIn(room, room.round, p.id) : 0),
        state: turn ? turn.status : "open"
      };
    })
  };
  if (playing) {
    view.question = { text: questionText(room.questions[room.round]), startsAt: room.startsAt, endsAt: room.endsAt };
  }
  if (room.phase === "question") {
    var mine = room.turns[room.round][pid] || { status: "open", rejected: [] };
    view.mine = {
      status: mine.status, text: mine.text || "", failed: !!mine.failed,
      rejected: mine.rejected, triesLeft: MAX_TRIES - mine.rejected.length
    };
  }
  if (room.phase === "reveal") {
    view.revealEndsAt = room.revealEndsAt;
    view.results = resultsOf(room, room.round);
  }
  if (room.phase === "final") {
    view.recap = room.questions.map(function (id, round) {
      return { question: questionText(id), results: resultsOf(room, round) };
    });
  }
  return view;
}

module.exports = {
  GameError: GameError, newRoom: newRoom, join: join, leave: leave, setSettings: setSettings,
  start: start, beginTurn: beginTurn, settleTurn: settleTurn, pass: pass, skipReveal: skipReveal,
  again: again, advance: advance, viewFor: viewFor, hostOf: hostOf,
  MAX_PLAYERS: MAX_PLAYERS, MAX_TRIES: MAX_TRIES, AWAY_MS: AWAY_MS, LATE_GRACE_MS: LATE_GRACE_MS,
  JUDGE_GIVE_UP_MS: JUDGE_GIVE_UP_MS, ROUND_CHOICES: ROUND_CHOICES, SECOND_CHOICES: SECOND_CHOICES
};
