// Plays the game on this computer, without Vercel or Firestore:
//
//   ANTHROPIC_API_KEY=... node game/dev-server.mjs      the real judge
//   node game/dev-server.mjs --pretend                  made-up ratings, no key
//
// Everything is kept in memory and gone when it stops. Friends on the same
// wifi can join through this computer's address.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
const require = createRequire(import.meta.url);
const { createService } = require("./server/service.js");
const { createMemoryStore } = require("./server/store.js");
const { createPanel } = require("./server/panel.js");
const { createJuror } = require("./server/judge.js");

const WEB = fileURLToPath(new URL("./web/", import.meta.url));
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".png": "image/png", ".txt": "text/plain; charset=utf-8" };

export function startServer({ port = 0, judge, log = () => {} }) {
  const service = createService({ store: createMemoryStore(), judge, log });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/game") {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      let status = 200, body;
      try { body = await service.handle(JSON.parse(Buffer.concat(chunks).toString() || "null")); }
      catch (e) { status = e.gameError ? 409 : 500; body = { error: { type: e.type || "server_error", message: e.message } }; if (!e.gameError) log(e.stack); }
      res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
      return;
    }
    if (url.pathname === "/") { res.writeHead(302, { Location: "/tehom/" }).end(); return; }
    const name = url.pathname.replace(/^\/tehom\/?/, "") || "index.html";
    const file = path.join(WEB, path.normalize(name));
    if (!url.pathname.startsWith("/tehom") || !file.startsWith(WEB)) { res.writeHead(404).end(); return; }
    try {
      const data = await readFile(file);
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" }).end(data);
    } catch { res.writeHead(404).end(); }
  });
  return new Promise((resolve) => server.listen(port, () => resolve({ port: server.address().port, close: () => server.close() })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pretend = process.argv.includes("--pretend");
  if (!pretend && !process.env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY is not set. Set it, or run with --pretend for made-up ratings.");
    process.exit(1);
  }
  const judge = pretend
    ? (await import("../tests/game/moody-judge.mjs")).moodyJudge({ maxDelay: 1500 })
    : createPanel(createJuror(process.env.ANTHROPIC_API_KEY));
  const { port } = await startServer({ port: Number(process.env.PORT) || 4321, judge, log: console.error });
  console.log(`http://localhost:${port}/tehom/${pretend ? "   (PRETEND ratings)" : ""}`);
}
