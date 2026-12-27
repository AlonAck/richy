// Where rooms and verdicts live. Two versions with the same methods: Firestore
// for the real thing, memory for tests and the local dev server.
//
// Everything here is written by the server only. The catch-all rule at the end
// of firestore.rules already denies clients every collection below, so the game
// needs no rules of its own.
//
//   gameRooms/{code}          one room; deleted a day after its last use
//   gameVerdicts/{question}   the permanent verdict book (verdicts.js)
//   gameUsage/{date}          how many times the judge was called that day
//
// Rooms and books are stored as one JSON string. Firestore indexes every nested
// field of a map separately, and a book has thousands of player-typed keys.
//
// updateRoom / updateBook take a function that decides on a change. It gets a
// private copy, returns { write: boolean, ... }, may throw to cancel, and must
// have no side effects: if someone else changed the document in the meantime
// nothing is written, and the function runs again on the new version.

function createMemoryStore() {
  var rooms = {}, books = {}, usage = {};
  function copy(v) { return v ? JSON.parse(JSON.stringify(v)) : null; }
  function room(code) { return rooms[code] ? copy(rooms[code]) : null; }
  return {
    readRoom: async function (code) { return room(code); },
    updateRoom: async function (code, fn) {
      var out = fn(room(code));
      if (out.write) rooms[code] = copy(out.room);
      return out;
    },
    touch: async function (code, pid, now) { if (rooms[code]) rooms[code].seen[pid] = now; },
    readBook: async function (id) { return copy(books[id]); },
    updateBook: async function (id, fn) {
      var out = fn(copy(books[id]));
      if (out.write) books[id] = copy(out.book);
      return out;
    },
    countJudgeCall: async function (day) { usage[day] = (usage[day] || 0) + 1; },
    judgeCalls: async function (day) { return usage[day] || 0; },
    sweepRooms: async function (olderThan) {
      Object.keys(rooms).forEach(function (c) { if (rooms[c].updatedAt < olderThan) delete rooms[c]; });
    }
  };
}

// Firestore's codes for "someone else got there first": not found (deleted),
// already exists, failed precondition, aborted.
var COLLISION = { 5: true, 6: true, 9: true, 10: true };

function createFirestoreStore(db, FieldValue) {
  var rooms = db.collection("gameRooms");
  var books = db.collection("gameVerdicts");
  var usage = db.collection("gameUsage");

  // Compare-and-swap: the write goes through only if the document is still the
  // version the decision was based on. Firestore's own transactions give the
  // same guarantee, but wait a second or more after every collision, and eight
  // friends answering together collide a lot - rounds took ten seconds to settle.
  var queues = {};
  async function swap(ref, parse, fn, serialize) {
    for (var attempt = 0; attempt < 60; attempt++) {
      var snap = await ref.get();
      var out = fn(parse(snap));
      if (!out.write) return out;
      try {
        if (snap.exists) await ref.update(serialize(out), { lastUpdateTime: snap.updateTime });
        else await ref.create(serialize(out));
        return out;
      } catch (e) {
        if (!COLLISION[e.code]) throw e;
        await new Promise(function (r) { setTimeout(r, Math.random() * Math.min(20 + attempt * 20, 250)); });
      }
    }
    throw new Error("Too many collisions on " + ref.path);
  }
  // Requests that reach the same server take turns instead of colliding.
  function inTurn(ref, work) {
    var turn = (queues[ref.path] || Promise.resolve()).then(work, work);
    queues[ref.path] = turn;
    function tidy() { if (queues[ref.path] === turn) delete queues[ref.path]; }
    turn.then(tidy, tidy);
    return turn;
  }

  // `seen` sits outside the JSON, so a sign of life can be written on its own
  // without racing the game.
  function readRoomDoc(snap) {
    if (!snap.exists) return null;
    var room = JSON.parse(snap.get("data"));
    room.seen = snap.get("seen") || {};
    return room;
  }
  function roomDoc(out) {
    var room = out.room;
    var data = Object.assign({}, room);
    delete data.seen;
    return { data: JSON.stringify(data), seen: room.seen, updatedAt: room.updatedAt };
  }
  function bookDoc(out) { return { data: JSON.stringify(out.book), answers: out.book.entries.length }; }
  function readBookDoc(snap) { return snap.exists ? JSON.parse(snap.get("data")) : null; }

  return {
    readRoom: async function (code) { return readRoomDoc(await rooms.doc(code).get()); },
    updateRoom: function (code, fn) {
      var ref = rooms.doc(code);
      return inTurn(ref, function () { return swap(ref, readRoomDoc, fn, roomDoc); });
    },
    touch: async function (code, pid, now) {
      var patch = {};
      patch["seen." + pid] = now;
      await rooms.doc(code).update(patch);
    },
    readBook: async function (id) { return readBookDoc(await books.doc(id).get()); },
    updateBook: function (id, fn) {
      var ref = books.doc(id);
      return inTurn(ref, function () { return swap(ref, readBookDoc, fn, bookDoc); });
    },
    countJudgeCall: async function (day) { await usage.doc(day).set({ calls: FieldValue.increment(1) }, { merge: true }); },
    judgeCalls: async function (day) { return (await usage.doc(day).get()).get("calls") || 0; },
    sweepRooms: async function (olderThan) {
      var old = await rooms.where("updatedAt", "<", olderThan).limit(20).get();
      await Promise.all(old.docs.map(function (d) { return d.ref.delete(); }));
    }
  };
}

module.exports = { createMemoryStore: createMemoryStore, createFirestoreStore: createFirestoreStore };
