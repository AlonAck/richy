// What the game can be asked to do. Ties the pure engine to the store and the
// judge; api/game.js is the HTTP skin around it.
var crypto = require("crypto");
var engine = require("./engine.js");
var bank = require("./questions.js");
var cleanText = require("./normalize.js").cleanText;
var createVerdicts = require("./verdicts.js").createVerdicts;

var GameError = engine.GameError;
var HOUR = 60 * 60 * 1000;
var ROOM_LIFE_MS = 12 * HOUR;
var SWEEP_AFTER_MS = 24 * HOUR;
var PEEK_MS = 600;            // friends polling the same server share one read
var TOUCH_EVERY_MS = 12000;   // how often a player's presence is written down
var JUDGE_DEADLINE_MS = 15000;

// Ratings spend real money and the game has no login, so there is a hard ceiling
// for everyone together. Only an answer nobody has given before costs anything:
// one ruling, which is three or four model calls (panel.js).
var DAILY_JUDGE_CALLS = 4000;

var NAME_LENGTH = 14;
var ANSWER_LENGTH = 40;

function questionText(id) { return bank.BY_ID[id] ? bank.BY_ID[id].text : ""; }

function createService(options) {
  var store = options.store;
  var clock = options.now || Date.now;
  var random = options.random || Math.random;
  var log = options.log || function () {};
  var peeked = {};   // code -> { at, room }
  var usageSeen = { day: "", calls: 0, at: 0 };

  // ---- the judge, with its daily ceiling --------------------------------------
  async function meteredJudge(question, answer, known) {
    var now = clock();
    var day = new Date(now).toISOString().slice(0, 10);
    if (usageSeen.day !== day || now - usageSeen.at > 60000) {
      usageSeen = { day: day, calls: await store.judgeCalls(day), at: now };
    }
    if (usageSeen.calls >= DAILY_JUDGE_CALLS) throw new Error("Daily judge limit reached");
    usageSeen.calls += 1;
    var results = await Promise.all([options.judge(question, answer, known), store.countJudgeCall(day)]);
    return results[0];
  }
  var verdicts = createVerdicts(store, meteredJudge);

  // Resolves to a verdict, or null when there is none to be had. Never rejects:
  // a judge that is down must give the player their turn back, not eat it.
  async function rule(question, text) {
    var timer;
    var deadline = new Promise(function (resolve, reject) {
      timer = setTimeout(function () { reject(new Error("Judge deadline")); }, JUDGE_DEADLINE_MS);
    });
    try {
      return await Promise.race([verdicts.verdictFor(question, text), deadline]);
    } catch (e) {
      log("game judge failed: " + (e && e.message));
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // ---- rooms ---------------------------------------------------------------------
  function alive(room, now) { return room && now - room.updatedAt < ROOM_LIFE_MS; }

  function requireMember(room, body, now) {
    if (!alive(room, now)) throw GameError("room_not_found", "החדר הזה לא קיים או שכבר נסגר.");
    var pid = typeof body.player === "string" ? body.player : "";
    var player = Object.prototype.hasOwnProperty.call(room.players, pid) ? room.players[pid] : null;
    if (!player || player.left || player.token !== body.token) throw GameError("not_member", "כבר לא בחדר הזה. אפשר להצטרף מחדש.");
    return pid;
  }

  function codeOf(body) {
    var code = typeof body.room === "string" ? body.room.replace(/\D/g, "") : "";
    if (!/^\d{5}$/.test(code)) throw GameError("room_not_found", "קוד חדר הוא 5 ספרות.");
    return code;
  }

  function remember(room) {
    var old = peeked[room.code];
    if (!old || old.room.rev <= room.rev) peeked[room.code] = { at: clock(), room: room };
  }
  async function peek(code) {
    var hit = peeked[code];
    if (hit && clock() - hit.at < PEEK_MS) return hit.room;
    var room = await store.readRoom(code);
    if (room) remember(room); else delete peeked[code];
    // Rooms come and go for as long as the server runs; keep the shelf short.
    var codes = Object.keys(peeked);
    if (codes.length > 200) codes.forEach(function (c) { if (clock() - peeked[c].at > PEEK_MS) delete peeked[c]; });
    return room;
  }

  // One change to one room. `change` gets the room, already moved to the present,
  // and the caller's id. Whatever it returns comes back with the room.
  async function act(body, change) {
    var out = await store.updateRoom(codeOf(body), function (room) {
      var now = clock();
      var pid = requireMember(room, body, now);
      room.seen[pid] = now;
      engine.advance(room, now);
      var value = change(room, pid, now);
      engine.advance(room, now);
      room.rev += 1;
      room.updatedAt = now;
      return { write: true, room: room, pid: pid, value: value };
    });
    remember(out.room);
    return out;
  }
  function view(out) { return engine.viewFor(out.room, out.pid, questionText, clock()); }

  // A tap that belongs to a question that is already over.
  function requireSameQuestion(room, body) {
    if (body.game !== room.game || body.round !== room.round) throw GameError("too_late", "נגמר הזמן לשאלה הזאת.");
  }

  function newPlayer(body) {
    return {
      id: "p" + crypto.randomBytes(5).toString("hex"),
      token: crypto.randomBytes(16).toString("hex"),
      name: cleanText(body.name, NAME_LENGTH)
    };
  }
  function welcome(out, who) {
    remember(out.room);
    return { player: who.id, token: who.token, room: out.room.code, view: engine.viewFor(out.room, who.id, questionText, clock()) };
  }

  var actions = {
    create: async function (body) {
      var who = newPlayer(body);
      for (var i = 0; i < 20; i++) {
        var code = String(crypto.randomInt(10000, 100000));
        var out = await store.updateRoom(code, function (existing) {
          var now = clock();
          if (alive(existing, now)) return { write: false, room: null };
          var room = engine.newRoom(code, now);
          engine.join(room, who, now);
          room.updatedAt = now;
          return { write: true, room: room };
        });
        if (out.room) {
          await store.sweepRooms(clock() - SWEEP_AFTER_MS).catch(function (e) { log("game sweep failed: " + e.message); });
          delete peeked[code];
          return welcome(out, who);
        }
      }
      throw GameError("busy", "לא הצלחנו לפתוח חדר. כדאי לנסות שוב.");
    },

    join: async function (body) {
      var who = newPlayer(body);
      var out = await store.updateRoom(codeOf(body), function (room) {
        var now = clock();
        if (!alive(room, now)) throw GameError("room_not_found", "לא מצאנו חדר עם הקוד הזה.");
        engine.advance(room, now);
        engine.join(room, who, now);
        room.rev += 1;
        room.updatedAt = now;
        return { write: true, room: room };
      });
      return welcome(out, who);
    },

    state: async function (body) {
      var code = codeOf(body);
      var now = clock();
      var room = await peek(code);
      var pid = requireMember(room, body, now);
      if (engine.advance(JSON.parse(JSON.stringify(room)), now)) {
        return { view: view(await act(body, function () {})) };
      }
      if (now - (room.seen[pid] || 0) > TOUCH_EVERY_MS) {
        room.seen[pid] = now;
        // Losing one sign of life is harmless; failing the poll over it is not.
        await store.touch(code, pid, now).catch(function (e) { log("game touch failed: " + e.message); });
      }
      return { view: engine.viewFor(room, pid, questionText, now) };
    },

    settings: async function (body) {
      return { view: view(await act(body, function (room, pid, now) { engine.setSettings(room, pid, body.settings || {}, now); })) };
    },

    start: async function (body) {
      var ids = bank.QUESTIONS.map(function (q) { return q.id; });
      return { view: view(await act(body, function (room, pid, now) { engine.start(room, pid, ids, random, now); })) };
    },

    answer: async function (body) {
      var text = cleanText(body.text, ANSWER_LENGTH);
      if (!text) throw GameError("empty", "צריך לכתוב תשובה.");
      var ticket = crypto.randomBytes(6).toString("hex");
      var held = await act(body, function (room, pid, now) {
        requireSameQuestion(room, body);
        engine.beginTurn(room, pid, text, ticket, now);
        return bank.BY_ID[room.questions[room.round]];
      });
      var verdict = await rule(held.value, text);
      return { view: view(await act(body, function (room, pid) { engine.settleTurn(room, pid, ticket, verdict); })) };
    },

    pass: async function (body) {
      return { view: view(await act(body, function (room, pid, now) { requireSameQuestion(room, body); engine.pass(room, pid, now); })) };
    },
    next: async function (body) {
      return { view: view(await act(body, function (room, pid, now) { engine.skipReveal(room, pid, body.round, now); })) };
    },
    again: async function (body) {
      return { view: view(await act(body, function (room, pid, now) { engine.again(room, pid, now); })) };
    },
    leave: async function (body) {
      await act(body, function (room, pid, now) { engine.leave(room, pid, now); });
      return { left: true };
    }
  };

  return {
    // Resolves to the response body. Rejects with a GameError for anything the
    // player should be told about.
    handle: function (body) {
      var name = body && typeof body.action === "string" ? body.action : "";
      if (!Object.prototype.hasOwnProperty.call(actions, name)) return Promise.reject(GameError("bad_request", "בקשה לא מוכרת."));
      return actions[name](body);
    }
  };
}

module.exports = { createService: createService };
