// The interface. The server decides everything; this file shows the latest view
// it sent and passes taps back. render() can be called at any moment with any
// view and brings the page to match it.

import { createScene, zoneAt } from "./scene.js";
import { headImage, PLAYER_COLORS } from "./sprites.js";
import { enter, openSeat, serverNow } from "./net.js";
import { play, unlock, isMuted, setMuted } from "./sound.js";

const METERS_PER_POINT = 10;
const TIERS = {
  common: ["נפוץ", 10], trap: ["מלכודת", 15], familiar: ["מוכר", 30],
  rare: ["נדיר", 60], veryRare: ["נדיר מאוד", 85], million: ["אחד במיליון", 100]
};
const MAX_PLAYERS = 8;
const ROW_EVERY_MS = 850;   // between one answer and the next in a reveal
const DIVE_MS = 2800;

const $ = (id) => document.getElementById(id);
const meters = (points) => (points * METERS_PER_POINT).toLocaleString("he-IL");
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("--")) node.style.setProperty(key, value);
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
// Rebuilds a part of the page only when what it shows has changed.
const drawn = new Map();
function fill(node, signature, build) {
  const key = JSON.stringify(signature);
  if (drawn.get(node) === key) return;
  drawn.set(node, key);
  node.replaceChildren(...[build()].flat().filter(Boolean));
}
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };
const head = (color) => h("img", { class: "head", src: headImage(color), alt: "" });

// ---- what is kept on the device ---------------------------------------------------
function keep(storage, key, value) {
  try { value === null ? storage.removeItem(key) : storage.setItem(key, typeof value === "string" ? value : JSON.stringify(value)); } catch {}
}
function kept(storage, key) { try { return storage.getItem(key); } catch { return null; } }
function keptSeat(storage) {
  try {
    const seat = JSON.parse(kept(storage, "tehom.seat"));
    return seat && seat.room && seat.player && seat.token ? seat : null;
  } catch { return null; }
}

// ---- state ----------------------------------------------------------------------------
const scene = createScene($("sea"), $("tags"));
let table = null;        // the open seat, from net.js
let view = null;
let busy = false;        // a create or join request is on its way
let sending = null;      // the text of an answer on its way
let reveal = null;       // { key, seenAt, step, rows, dived, landed }
let lastSecond = null;
let questionKey = "";
let toastTimer = 0;

const isHost = () => view.hostId === view.me;
const nameOf = (id) => (view.players.find((p) => p.id === id) || { name: "" }).name;
const linkTo = (room) => `${location.origin}/tehom/${room ? "?room=" + room : ""}`;

function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 4500);
}

function show(screen) {
  if (document.body.dataset.screen === screen) return;
  document.body.dataset.screen = screen;
  document.querySelector("main").scrollTop = 0;
}

// ---- coming and going ---------------------------------------------------------------
function goHome(message) {
  if (table) table.close();
  table = null;
  view = null;
  sending = null;
  reveal = null;
  questionKey = "";
  keep(sessionStorage, "tehom.seat", null);
  $("offline").hidden = true;
  if ($("leave").open) $("leave").close();
  scene.setWorld({ maxMeters: 7000, seed: 7 });
  scene.setAnchor(0.86);
  scene.setDivers([0, 1, 3].map((color, i) => ({ id: "demo" + i, name: "", color, meters: 4 + ((i * 7) % 10) })), "demo1");
  setUpHome();
  show("home");
  if (message) toast(message);
}

function setUpHome() {
  const invited = (new URLSearchParams(location.search).get("room") || "").replace(/\D/g, "").slice(0, 5);
  if (invited) $("code").value = invited;
  $("name").value = $("name").value || kept(localStorage, "tehom.name") || "";
  document.body.classList.toggle("invited", !!invited);
  // A seat from a tab that was closed. Offered, not taken: two people may be
  // sharing this device.
  const old = keptSeat(localStorage);
  $("resume").hidden = !(old && (!invited || old.room === invited));
  if (old) $("resume-go").textContent = `חזרה לחדר ${old.room} בתור ${old.name || "מי שהייתי"}`;
}

function sit(seat) {
  keep(sessionStorage, "tehom.seat", seat);
  keep(localStorage, "tehom.seat", seat);
  history.replaceState(null, "", linkTo(seat.room));
  table = openSeat(seat, {
    onView(next) { view = next; render(); },
    onLink(ok) { $("offline").hidden = ok; },
    onGone(message) {
      const old = keptSeat(localStorage);
      if (old && old.token === seat.token) keep(localStorage, "tehom.seat", null);
      goHome(message);
    }
  });
}

async function goIn(action, extra) {
  if (busy) return;
  const name = $("name").value.trim();
  if (!name) { toast("קודם צריך לכתוב שם."); $("name").focus(); return; }
  keep(localStorage, "tehom.name", name);
  busy = true;
  document.body.classList.add("busy");
  try {
    const data = await enter(action, { name, ...extra });
    const me = data.view.players.find((p) => p.id === data.player);
    sit({ room: data.room, player: data.player, token: data.token, name: me ? me.name : name });
    table.accept(data.view);
    table.poll();
  } catch (e) {
    toast(e.message);
  } finally {
    busy = false;
    document.body.classList.remove("busy");
  }
}

// A tap that asks the server for something. The button waits for the answer.
async function ask(button, action, extra) {
  if (!table || button.disabled) return;
  button.disabled = true;
  try { await table.send(action, extra); }
  catch (e) { toast(e.message); if (table) table.poll(); }
  finally { button.disabled = false; }
}

async function sendAnswer() {
  const text = $("text").value.trim();
  if (!text || sending || !view || view.phase !== "question" || view.mine.status !== "open") return;
  if (serverNow() < view.question.startsAt) return;
  const at = questionKey;
  sending = text;
  render();
  try {
    // Longer than the server allows itself to think.
    await table.send("answer", { text, round: view.round, game: view.game }, 28000);
  } catch (e) {
    if (at === questionKey) toast(e.message);
    if (table) table.poll();
  } finally {
    if (at === questionKey) sending = null;
    if (view) render();
  }
}

// ---- drawing --------------------------------------------------------------------------
function render() {
  if (!view) return;
  setText($("bar-room"), "חדר " + view.code);
  setText($("bar-round"), view.phase === "question" || view.phase === "reveal" ? `שאלה ${view.round + 1} מתוך ${view.rounds}` : "");
  if (view.phase !== "reveal") reveal = null;
  scene.setWorld({ maxMeters: view.rounds * 100 * METERS_PER_POINT, seed: Number(view.code) });
  scene.setAnchor(view.phase === "lobby" || view.phase === "final" ? 0.86 : 0.74);

  ({ lobby: renderLobby, question: renderQuestion, reveal: renderReveal, final: renderFinal })[view.phase]();
  show(view.phase);
  placeDivers();
  renderRail();
}

const here = () => view.players.filter((p) => !p.left);
function depthOf(player) {
  const landed = view.phase === "final" || (view.phase === "reveal" && reveal && reveal.dived);
  return (landed ? player.score : player.before) * METERS_PER_POINT;
}

function placeDivers() {
  const list = here().map((p) => ({ id: p.id, name: p.name, color: p.color, faded: !p.active, meters: depthOf(p) }));
  const key = JSON.stringify([list, view.me]);
  if (placeDivers.key === key) return;
  placeDivers.key = key;
  scene.setDivers(list, view.me);
}

function renderRail() {
  const playing = view.phase === "question" || view.phase === "reveal";
  $("rail").hidden = !playing;
  if (!playing) return;
  const deepest = view.rounds * 100 * METERS_PER_POINT;
  const list = here().map((p) => ({ id: p.id, color: p.color, at: depthOf(p), me: p.id === view.me })).sort((a, b) => a.me - b.me);
  // Heads move by changing one number, so the change can be animated.
  const ids = list.map((p) => p.id + p.color).sort().join();
  if (renderRail.ids !== ids) {
    renderRail.ids = ids;
    renderRail.heads = new Map(list.map((p) => [p.id, h("span", { class: p.me ? "me" : null }, head(p.color))]));
    $("rail").replaceChildren(...renderRail.heads.values());
  }
  for (const p of list) {
    const beside = list.filter((q) => Math.abs(q.at - p.at) < deepest * 0.05).findIndex((q) => q.id === p.id);
    const node = renderRail.heads.get(p.id);
    node.style.top = (p.at / deepest) * 100 + "%";
    node.style.left = beside * 9 + "px";
  }
}

function renderLobby() {
  const crew = here();
  setText($("lobby-code"), view.code);
  $("whatsapp").href = "https://wa.me/?text=" + encodeURIComponent(`בואו לצלול איתי בתהום. החדר: ${view.code}\n${linkTo(view.code)}`);
  setText($("crew-title"), `בסירה (${crew.length} מתוך ${MAX_PLAYERS})`);
  fill($("lobby-crew"), [crew.map((p) => [p.id, p.name, p.color, p.active]), view.hostId, view.me], () => crew.map((p) =>
    h("li", { class: p.active ? null : "away" }, head(p.color), h("b", {}, p.name),
      h("small", {}, [p.id === view.me && "אני", p.id === view.hostId && "ניהול החדר", !p.active && "אין חיבור"].filter(Boolean).join(" · ")))));

  $("settings").hidden = !isHost();
  $("settings-text").hidden = isHost();
  setText($("settings-text"), `${view.settings.rounds} שאלות, ${view.settings.seconds} שניות לכל שאלה.`);
  for (const input of $("settings").querySelectorAll("input")) input.checked = view.settings[input.name] === Number(input.value);

  $("start").hidden = !isHost();
  setText($("lobby-hint"), isHost()
    ? (crew.length === 1 ? "אפשר לצלול גם לבד, אבל עם חברים זה הרבה יותר מעניין." : "")
    : `ההתחלה בידיים של ${nameOf(view.hostId)}.`);
}

function renderQuestion() {
  const key = view.game + "/" + view.round;
  if (questionKey !== key) {
    questionKey = key;
    sending = null;
    lastSecond = null;
    $("text").value = "";
  }
  const mine = view.mine;
  const judging = !!sending || mine.status === "judging";
  const open = mine.status === "open" && !judging && mine.triesLeft > 0;
  const started = serverNow() >= view.question.startsAt;
  const over = serverNow() > view.question.endsAt + 900;

  setText($("question"), started ? view.question.text : "");
  setText($("lead"), started ? "צריך לתת שם של:" : "מתכוננים לצלול");
  // The box stays enabled while an answer is being checked, so that phones do
  // not close the keyboard under the player.
  $("answer").hidden = !started || over || !(open || judging);
  $("answer").classList.toggle("waiting", judging);
  $("text").readOnly = judging;
  $("pass").hidden = !started || over || !open;

  const [mood, line] =
    judging ? ["wait", `בודקים כמה ״${sending || mine.text}״ נדיר…`] :
    mine.status === "locked" ? ["good", `״${mine.text}״ ננעלה. הדרגה תתגלה כשכולם יסיימו.`] :
    mine.status === "passed" ? ["", "דילגת על השאלה הזאת."] :
    mine.triesLeft <= 0 ? ["bad", "נגמרו הניסיונות לשאלה הזאת."] :
    over ? ["wait", "נגמר הזמן. מחכים לתשובות האחרונות…"] :
    mine.failed ? ["bad", "לא הצלחנו לבדוק את התשובה. אפשר לשלוח אותה שוב."] : ["", ""];
  setText($("mine"), line);
  $("mine").dataset.mood = mood;

  fill($("rejected"), mine.rejected, () => mine.rejected.slice().reverse().map((r) => h("li", {}, h("s", {}, r.text), " ", r.reason)));
  const count = key + ":" + mine.rejected.length;
  if (renderQuestion.count !== count) {
    if (mine.rejected.length) { play("rejected"); $("text").value = ""; }
    renderQuestion.count = count;
  }
  const lock = key + mine.status;
  if (renderQuestion.lock !== lock) {
    if (mine.status === "locked") { play("locked"); $("text").blur(); }
    renderQuestion.lock = lock;
  }

  const crew = here();
  fill($("crew"), crew.map((p) => [p.id, p.name, p.color, p.state, p.active]), () => crew.map((p) =>
    h("li", { class: [p.state, p.active ? "" : "away"].join(" ").trim() }, head(p.color), h("span", {}, p.name),
      h("small", {}, { open: p.active ? "במחשבה" : "אין חיבור", judging: "בבדיקה", locked: "ננעל", passed: "דילוג" }[p.state]))));
}

function renderReveal() {
  const key = view.game + "/" + view.round;
  if (!reveal || reveal.key !== key) {
    const rows = view.results.slice().sort((a, b) => a.points - b.points);
    // Someone who comes in late sees the end of the reveal, not a rushed one.
    const needed = 600 + rows.length * ROW_EVERY_MS + DIVE_MS;
    const late = view.revealEndsAt - serverNow() < needed;
    reveal = { key, rows, seenAt: performance.now(), step: late ? 0 : ROW_EVERY_MS, shown: 0, dived: false };
    if ($("text") === document.activeElement) $("text").blur();
    setText($("reveal-question"), view.question.text);
    $("results").replaceChildren(...rows.map(resultRow));
    $("results").classList.toggle("many", rows.length > 5);
  }
  $("next").hidden = !isHost() || !reveal.dived;
  setText($("next"), view.round + 1 < view.rounds ? "לשאלה הבאה" : "לתוצאות");
}

function resultRow(r) {
  const player = view.players.find((p) => p.id === r.id);
  const twins = r.answer ? view.results.filter((o) => o.id !== r.id && o.answer === r.answer && o.tier === r.tier) : [];
  const note = r.answer ? (twins.length ? "אותה תשובה כמו " + twins.map((o) => nameOf(o.id)).join(", ") : "")
    : r.failed ? "הבדיקה לא הסתיימה בזמן" : r.tried ? `ניסיון: ״${r.tried}״` : "";
  return h("li", { class: (r.tier || "none") + (r.id === view.me ? " me" : ""), "--c": PLAYER_COLORS[player.color][0] },
    head(player.color),
    h("span", { class: "who" }, h("small", {}, player.name), h("b", {}, r.answer || "בלי תשובה"), note ? h("small", { class: "note" }, note) : null),
    h("span", { class: "tier" }, h("b", {}, r.tier ? TIERS[r.tier][0] : ""), h("small", {}, r.points ? `+${meters(r.points)} מ׳` : "0 מ׳")));
}

// Called on every frame of a reveal: brings the answers in one at a time, then
// sends everyone down.
function playReveal() {
  const passed = performance.now() - reveal.seenAt - (reveal.step ? 500 : 0);
  const due = reveal.step ? Math.min(reveal.rows.length, Math.floor(passed / reveal.step) + 1) : reveal.rows.length;
  while (reveal.shown < due) {
    $("results").children[reveal.shown].classList.add("shown");
    if (reveal.step) play("reveal", reveal.rows[reveal.shown].tier);
    reveal.shown += 1;
  }
  if (!reveal.dived && reveal.shown === reveal.rows.length && passed > reveal.rows.length * reveal.step + 300) {
    reveal.dived = true;
    const moves = here().map((p) => ({ id: p.id, from: p.before * METERS_PER_POINT, to: p.score * METERS_PER_POINT }));
    if (moves.some((m) => m.to > m.from)) play("dive");
    scene.dive(moves);
    render();
  }
}

function ranking() {
  const sorted = view.players.filter((p) => !p.left || p.score > 0).sort((a, b) => b.score - a.score);
  return sorted.map((p) => ({ ...p, place: sorted.findIndex((q) => q.score === p.score) + 1 }));
}

function renderFinal() {
  const ranks = ranking();
  const first = ranks.filter((p) => p.place === 1);
  setText($("winner-label"), first.length > 1 ? "הכי עמוק, ביחד" : "הכי עמוק");
  setText($("winner"), first.map((p) => p.name).join(" · "));
  fill($("ranks"), ranks.map((p) => [p.id, p.score, p.name]), () => ranks.map((p) =>
    h("li", { class: p.id === view.me ? "me" : null }, h("i", {}, String(p.place)), head(p.color), h("b", {}, p.name),
      h("span", {}, `${meters(p.score)} מ׳`, h("small", {}, zoneAt(p.score * METERS_PER_POINT))))));
  fill($("recap"), view.recap, () => view.recap.map((round) => h("div", {}, h("h3", {}, round.question),
    h("ul", {}, ...round.results.slice().sort((a, b) => b.points - a.points).map((r) =>
      h("li", { class: r.tier || "none" }, h("small", {}, nameOf(r.id)), h("b", {}, r.answer || "בלי תשובה"), h("span", {}, r.tier ? TIERS[r.tier][0] : "")))))));
  $("again").hidden = !isHost();
  setText($("final-hint"), isHost() ? "" : `משחק נוסף? זה בידיים של ${nameOf(view.hostId)}.`);
  const key = view.code + "/" + view.game;
  if (renderFinal.key !== key) { renderFinal.key = key; play("final"); }
}

// ---- everything that moves with the clock ------------------------------------------
function tick() {
  requestAnimationFrame(tick);
  if (!view) return;

  if (view.phase === "question") {
    const now = serverNow();
    const { startsAt, endsAt } = view.question;
    const lead = now < startsAt;
    const left = Math.max(0, (lead ? startsAt : endsAt) - now);
    const second = Math.ceil(left / 1000);
    $("timer-fill").style.transform = `scaleX(${lead ? 1 : left / (endsAt - startsAt)})`;
    const mark = (lead ? "L" : "Q") + second;
    if (lastSecond !== mark) {
      const opened = !lead && (lastSecond === null || lastSecond[0] === "L");
      const wasLead = lastSecond !== null && opened;
      lastSecond = mark;
      setText($("timer-text"), String(second));
      $("card").classList.toggle("counting", lead);
      $("card").classList.toggle("hurry", !lead && second <= 5);
      if (opened || left === 0) render();
      if (opened && view.mine.status === "open") { $("text").focus({ preventScroll: true }); if (wasLead) play("go"); }
      if (lead || (second <= 5 && second > 0 && view.mine.status === "open")) play("tick");
    }
  }
  if (view.phase === "reveal" && reveal) playReveal();

  const depth = $("depth");
  depth.hidden = view.phase === "lobby";
  if (!depth.hidden) {
    const at = Math.round(scene.depthOf(view.me));
    setText(depth.firstElementChild, at.toLocaleString("he-IL") + " מ׳");
    setText(depth.lastElementChild, zoneAt(at));
  }
}

// ---- taps --------------------------------------------------------------------------------
document.addEventListener("pointerdown", unlock);
document.addEventListener("keydown", unlock);

function showMute() {
  $("mute").setAttribute("aria-pressed", String(!isMuted()));
}
$("mute").addEventListener("click", () => { setMuted(!isMuted()); showMute(); });

$("create").addEventListener("click", () => goIn("create"));
$("join").addEventListener("submit", (e) => {
  e.preventDefault();
  const room = $("code").value.replace(/\D/g, "");
  if (room.length !== 5) { toast("קוד חדר הוא 5 ספרות."); $("code").focus(); return; }
  goIn("join", { room });
});
$("resume-go").addEventListener("click", () => {
  const old = keptSeat(localStorage);
  if (old) { sit(old); show("loading"); table.poll(); }
});

for (const [name, values] of [["rounds", [5, 7, 10]], ["seconds", [15, 25, 40]]]) {
  $("set-" + name).append(...values.map((value) => h("label", {},
    h("input", { type: "radio", name, value, onchange: () => table && table.send("settings", { settings: { [name]: value } }).catch((e) => { toast(e.message); render(); }) }),
    h("span", {}, String(value)))));
}
$("tiers").append(...Object.entries(TIERS).map(([tier, [label, points]]) => h("li", { class: tier }, h("b", {}, label), h("span", {}, `${meters(points)} מ׳`))));

async function copy(text, button) {
  const before = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = "הועתק";
    setTimeout(() => { button.textContent = before; }, 1600);
  } catch { window.prompt("להעתקה:", text); }
}
$("copy").addEventListener("click", () => { if ($("copy").textContent !== "הועתק") copy(linkTo(view.code), $("copy")); });
$("start").addEventListener("click", () => ask($("start"), "start"));
$("answer").addEventListener("submit", (e) => { e.preventDefault(); sendAnswer(); });
$("pass").addEventListener("click", () => ask($("pass"), "pass", { round: view.round, game: view.game }));
$("next").addEventListener("click", () => ask($("next"), "next", { round: view.round }));
$("again").addEventListener("click", () => ask($("again"), "again"));
$("share").addEventListener("click", async () => {
  const text = "תהום: מי צלל הכי עמוק\n" + ranking().map((p) => `${p.place}. ${p.name}: ${meters(p.score)} מ׳`).join("\n") + "\n" + linkTo("");
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ text }); } catch {}
  } else if ($("share").textContent !== "הועתק") copy(text, $("share"));
});

$("exit").addEventListener("click", () => $("leave").showModal());
$("leave-no").addEventListener("click", () => $("leave").close());
$("leave-yes").addEventListener("click", () => {
  if (!table) { $("leave").close(); return; }
  const leaving = table;
  // Best effort: a seat nobody comes back to is marked as away anyway.
  leaving.send("leave").catch(() => {});
  keep(localStorage, "tehom.seat", null);
  history.replaceState(null, "", linkTo(""));
  $("code").value = "";
  goHome();
});

// ---- begin ---------------------------------------------------------------------------------
showMute();
const seat = keptSeat(sessionStorage);
const wanted = (new URLSearchParams(location.search).get("room") || "").replace(/\D/g, "");
if (seat && (!wanted || wanted === seat.room)) { sit(seat); table.poll(); }
else goHome();
tick();
