// Small synthesised sounds, so there is nothing to download.
let ctx = null;
let muted = false;
try { muted = localStorage.getItem("tehom.muted") === "1"; } catch {}

export const isMuted = () => muted;
export function setMuted(value) {
  muted = value;
  try { localStorage.setItem("tehom.muted", value ? "1" : "0"); } catch {}
}
// Browsers allow sound only after a tap.
export function unlock() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  ctx = ctx || new Audio();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
}

function note(frequency, start, length, { type = "square", volume = 0.05, slideTo = null } = {}) {
  const at = ctx.currentTime + start;
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, at);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + length);
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

const PITCH = { "": 160, common: 262, trap: 220, familiar: 330, rare: 440, veryRare: 587, million: 784 };
const sounds = {
  tick: () => note(880, 0, 0.05, { volume: 0.025 }),
  go: () => note(523, 0, 0.18, { volume: 0.05 }),
  locked: () => { note(440, 0, 0.09); note(660, 0.08, 0.14); },
  rejected: () => note(200, 0, 0.22, { type: "sawtooth", slideTo: 110 }),
  reveal: (tier) => {
    const base = PITCH[tier] || 160;
    note(base, 0, 0.16);
    if (tier === "trap") note(base * 0.75, 0.12, 0.2);
    if (tier === "veryRare" || tier === "million") note(base * 1.25, 0.09, 0.16);
    if (tier === "million") { note(base * 1.5, 0.18, 0.16); note(base * 2, 0.27, 0.4); }
  },
  dive: () => { note(300, 0, 2.4, { type: "sine", volume: 0.09, slideTo: 60 }); for (let i = 0; i < 9; i++) note(500 + ((i * 137) % 400), 0.15 + i * 0.24, 0.07, { type: "sine", volume: 0.03, slideTo: 1100 }); },
  final: () => [392, 523, 659, 784].forEach((f, i) => note(f, i * 0.13, i === 3 ? 0.5 : 0.14))
};
export function play(name, detail) {
  if (muted || !ctx || ctx.state !== "running") return;
  sounds[name](detail);
}
