// Talking to the server: requests, the shared clock, and the polling loop.

export class ServerError extends Error {
  constructor(type, message) { super(message); this.type = type; }
}
const OFFLINE = "אין חיבור כרגע. כדאי לנסות שוב.";

async function post(body, timeoutMs) {
  let response, data;
  try {
    response = await fetch("/api/game", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    data = await response.json();
  } catch {
    throw new ServerError("offline", OFFLINE);
  }
  if (!response.ok) {
    const error = data && data.error;
    throw new ServerError((error && error.type) || "server_error", (error && error.message) || OFFLINE);
  }
  return data;
}

// ---- the clock ----------------------------------------------------------------
// Every deadline comes from the server, so a phone whose clock is wrong still
// counts down together with everyone else.
let offset = 0;
let bestTrip = Infinity;
const local = () => performance.timeOrigin + performance.now();
export const serverNow = () => local() + offset;

function learnClock(sent, received, serverTime) {
  const trip = received - sent;
  const guess = serverTime - (sent + received) / 2;
  // The quickest round trip tells the time best. A big jump means the device
  // slept, and then the old measurement is worthless.
  if (trip <= bestTrip || Math.abs(guess - offset) > trip / 2 + 1500) { bestTrip = trip; offset = guess; }
  else bestTrip *= 1.02;
}

// ---- one seat at one table -------------------------------------------------------
// onView(view) gets every fresh view, in order. onGone(message) means the seat
// no longer exists. onLink(ok) says whether the server is reachable.
export function openSeat(seat, { onView, onGone, onLink }) {
  let last = null;
  let timer = 0;
  let closed = false;
  let failures = 0;
  let polling = false;

  function accept(view) {
    if (closed || !view) return;
    // Answers can arrive out of order, and a server may hand out a view that is
    // a moment old. Never go backwards.
    if (last && (view.rev < last.rev || (view.rev === last.rev && view.now < last.now))) return;
    last = view;
    onView(view);
  }

  async function send(action, extra = {}, timeoutMs = 12000) {
    const sent = local();
    const data = await post({ action, room: seat.room, player: seat.player, token: seat.token, ...extra }, timeoutMs);
    // Only quick requests say anything about the time.
    if (data.view && action !== "answer") learnClock(sent, local(), data.view.now);
    accept(data.view);
    return data;
  }

  function untilNext() {
    if (failures) return Math.min(5000, 1000 * failures);
    if (document.hidden) return 8000;
    if (!last) return 1000;
    const usual = last.phase === "question" || last.phase === "reveal" ? 1400 : 2000;
    // Be there on the second when a question or a reveal ends.
    const edge = last.phase === "question" ? last.question.endsAt + 1050 : last.phase === "reveal" ? last.revealEndsAt + 50 : 0;
    const left = edge - serverNow();
    return left > 0 ? Math.min(usual, left) : Math.min(usual, 500);
  }

  async function poll() {
    clearTimeout(timer);
    if (closed || polling) return;
    polling = true;
    try {
      await send("state");
      if (failures) onLink(true);
      failures = 0;
    } catch (e) {
      if (closed) return;
      if (e.type === "not_member" || e.type === "room_not_found") { close(); onGone(e.message); return; }
      failures += 1;
      if (failures >= 2) onLink(false);
    } finally {
      polling = false;
    }
    if (!closed) { clearTimeout(timer); timer = setTimeout(poll, untilNext()); }
  }

  const wake = () => { if (!document.hidden) poll(); };
  function close() {
    closed = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", wake);
    window.removeEventListener("online", wake);
  }
  document.addEventListener("visibilitychange", wake);
  window.addEventListener("online", wake);

  return { seat, send, poll, close, accept };
}

export async function enter(action, extra) {
  const sent = local();
  const data = await post({ action, ...extra }, 12000);
  learnClock(sent, local(), data.view.now);
  return data;
}
