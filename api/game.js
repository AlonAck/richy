// The multiplayer rare-answers game (game/README.md). Separate from Richy: it
// shares the deployment and its keys, and no Richy user data.
//
// Open to anyone with a room code - friends should not need an account - so
// what it can cost is bounded instead: the server owns the prompt and the
// questions, a player only ever sends one short answer, only a member of a room
// with an open question can send it, and there is a daily ceiling on calls.
var admin = require("firebase-admin");
var createService = require("../game/server/service.js").createService;
var createFirestoreStore = require("../game/server/store.js").createFirestoreStore;
var createJuror = require("../game/server/judge.js").createJuror;
var createPanel = require("../game/server/panel.js").createPanel;

function initAdmin() {
  if (admin.apps.length) return true;
  var raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return false;
  raw = raw.trim();
  var svc = JSON.parse(raw[0] === "{" ? raw : Buffer.from(raw, "base64").toString("utf8"));
  admin.initializeApp({ credential: admin.credential.cert(svc) });
  return true;
}

var service = null;
function getService() {
  if (service) return service;
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
  if (!initAdmin()) throw new Error("FIREBASE_SERVICE_ACCOUNT is not set");
  service = createService({
    store: createFirestoreStore(admin.firestore(), admin.firestore.FieldValue),
    judge: createPanel(createJuror(process.env.ANTHROPIC_API_KEY)),
    log: function (line) { console.error(line); }
  });
  return service;
}

// Best effort and per server instance, like the other endpoints here. Wide
// enough for eight friends on one wifi, tight enough to stop a script.
var LIMITS = { create: [20, 10 * 60000], join: [60, 10 * 60000], "": [1200, 60000] };
var hits = {};
function rateLimited(ip, action) {
  var name = LIMITS[action] ? action : "";
  var now = Date.now();
  var key = name + "|" + ip;
  if (!hits[key] || now - hits[key].since > LIMITS[name][1]) hits[key] = { since: now, count: 0 };
  hits[key].count += 1;
  if (Object.keys(hits).length > 5000) hits = {};
  return !!hits[key] && hits[key].count > LIMITS[name][0];
}

var STATUS = { room_not_found: 404, not_member: 403, not_host: 403, bad_request: 400, empty: 400 };

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  function fail(status, type, message) { res.status(status).json({ error: { type: type, message: message } }); }

  if (req.method !== "POST") { fail(405, "method_not_allowed", "Method not allowed"); return; }
  var body;
  try { body = req.body; } catch (e) { body = null; } // Vercel parses lazily, and throws on bad JSON
  if (!body || typeof body !== "object") { fail(400, "bad_request", "בקשה לא תקינה."); return; }

  var ip = String(req.headers["x-forwarded-for"] || (req.socket && req.socket.remoteAddress) || "").split(",")[0].trim();
  if (rateLimited(ip, body.action)) { fail(429, "rate_limited", "יותר מדי בקשות. כדאי לחכות רגע."); return; }

  try {
    res.status(200).json(await getService().handle(body));
  } catch (e) {
    if (e && e.gameError) { fail(STATUS[e.type] || 409, e.type, e.message); return; }
    console.error("game failed:", e && e.stack || e);
    fail(500, "server_error", "משהו השתבש אצלנו. כדאי לנסות שוב.");
  }
};
