// The sea. Draws everything behind the interface: sky, boat, water that darkens
// with depth, animals, and every player's diver.
//
// It is drawn small and scaled up, so one drawn pixel is a few screen pixels.
// The scene knows nothing about the game's rules. It is told who is diving and
// how deep, and moves them there.

import { sprite, DIGITS, PLAYER_COLORS } from "./sprites.js";

const PX_PER_METER = 0.5;
const SEA_FLOOR_EXTRA = 150;   // metres of water under the deepest possible dive
const DIVE_MS = 2800;

// Colour of the water at each depth, in metres.
const WATER = [
  [0, [72, 199, 214]], [120, [41, 158, 200]], [450, [27, 111, 170]], [1000, [18, 75, 133]],
  [2000, [13, 49, 99]], [3500, [9, 30, 70]], [5000, [6, 17, 46]], [7000, [4, 9, 28]], [10000, [2, 4, 15]]
];

export const ZONES = [
  [0, "ממי השמש"], [200, "אזור הדמדומים"], [1000, "אזור החצות"], [4000, "התהום"], [6000, "התעלה העמוקה"]
];
export function zoneAt(meters) {
  let name = ZONES[0][1];
  for (const [from, label] of ZONES) if (meters >= from) name = label;
  return name;
}

// Who lives where: [sprite, from metre, to metre, how many per 1000 m, speed, glow]
const LIFE = [
  ["fishA", 20, 500, 26, 7], ["fishB", 60, 900, 18, 6], ["fishC", 30, 400, 9, 5],
  ["turtle", 40, 420, 5, 3], ["shark", 250, 1500, 2.4, 9], ["krill", 300, 2600, 9, 3],
  ["whale", 700, 2300, 1.3, 4], ["jelly", 500, 4200, 5, 1.2, "#f39ac0"], ["octopus", 1300, 4300, 2.4, 2],
  ["squid", 1900, 6200, 2.6, 2.5, "#e2513f"], ["angler", 2800, 10000, 3, 3, "#ffe59a"], ["krill", 4200, 10000, 6, 2, "#f39ac0"],
  ["jelly", 5200, 10000, 2.4, 1, "#5fd4c4"]
];

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function randomFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function waterAt(meters) {
  for (let i = 1; i < WATER.length; i++) {
    if (meters <= WATER[i][0]) {
      const [d0, a] = WATER[i - 1], [d1, b] = WATER[i];
      const k = (meters - d0) / (d1 - d0);
      return a.map((v, c) => v + (b[c] - v) * k);
    }
  }
  return WATER[WATER.length - 1][1];
}
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const mod = (a, n) => ((a % n) + n) % n;

export function createScene(canvas, labels) {
  const ctx = canvas.getContext("2d");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let W = 1, H = 1, scale = 3;
  let floorMeters = 7000 + SEA_FLOOR_EXTRA;
  let seed = 1;
  let water = null, animals = [], bubbles = [], glows = {};
  let divers = [];
  let focus = null;
  let anchor = 0.72;          // where the focused diver sits on screen, 0 top, 1 bottom
  let camera = null;
  let last = 0;

  function resize() {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    scale = Math.max(2, Math.round(Math.min(box.width, box.height * 0.62) / 130));
    W = Math.ceil(box.width / scale);
    H = Math.ceil(box.height / scale);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    canvas.style.setProperty("--px", scale + "px");
    ctx.imageSmoothingEnabled = false;
  }

  // The whole column of water once, four pixels wide, with dithered bands.
  function paintWater() {
    const height = Math.ceil(floorMeters * PX_PER_METER) + 400;
    const strip = document.createElement("canvas");
    strip.width = 4;
    strip.height = height;
    const g = strip.getContext("2d");
    const image = g.createImageData(4, height);
    for (let y = 0; y < height; y++) {
      const color = waterAt(y / PX_PER_METER);
      for (let x = 0; x < 4; x++) {
        const nudge = (BAYER[(y % 4) * 4 + x] / 16 - 0.5) * 9;
        const at = (y * 4 + x) * 4;
        for (let c = 0; c < 3; c++) image.data[at + c] = Math.round((color[c] + nudge) / 9) * 9;
        image.data[at + 3] = 255;
      }
    }
    g.putImageData(image, 0, 0);
    water = ctx.createPattern(strip, "repeat");
  }

  function populate() {
    const random = randomFrom(seed);
    animals = [];
    for (const [name, from, to, density, speed, glow] of LIFE) {
      const end = Math.min(to, floorMeters - 120);
      const count = Math.round(((end - from) / 1000) * density);
      for (let i = 0; i < count; i++) {
        const right = random() < 0.5;
        animals.push({
          name, glow, right, x: random(), y: (from + random() * (end - from)) * PX_PER_METER,
          speed: speed * (0.7 + random() * 0.6) * (right ? 1 : -1), phase: random() * 6.28,
          school: name.startsWith("fish") && name !== "fishC" ? 1 + Math.floor(random() * 4) : 1
        });
      }
    }
  }

  function setWorld(options) {
    const floor = options.maxMeters + SEA_FLOOR_EXTRA;
    if (water && floor === floorMeters && options.seed === seed) return;
    floorMeters = floor;
    seed = options.seed;
    paintWater();
    populate();
  }

  // list: [{ id, name, color, meters, faded }], in seating order
  function setDivers(list, focusId) {
    divers = list.map((d, i) => {
      const old = divers.find((x) => x.id === d.id);
      return { ...d, slot: (i + 1) / (list.length + 1), x: old ? old.x : null, at: old ? old.at : d.meters, from: 0, to: d.meters, start: 0, ...(old && old.start ? { from: old.from, to: old.to, start: old.start } : {}) };
    });
    divers.forEach((d) => { if (!d.start) d.at = d.to = d.meters; });
    focus = focusId;
    labels.replaceChildren(...divers.map((d) => {
      const tag = document.createElement("span");
      tag.className = "tag" + (d.id === focusId ? " tag-me" : "");
      tag.textContent = d.name;
      tag.style.setProperty("--c", PLAYER_COLORS[d.color][0]);
      d.tag = tag;
      return tag;
    }));
  }

  // Send everyone from one depth to the next. Resolves when they have arrived.
  function dive(moves) {
    const now = performance.now();
    let longest = 0;
    for (const { id, from, to } of moves) {
      const d = divers.find((x) => x.id === id);
      if (!d) continue;
      d.meters = to;
      if (calm.matches || from === to) { d.at = d.to = to; d.start = 0; continue; }
      d.from = from; d.to = to; d.at = from; d.start = now;
      longest = DIVE_MS;
    }
    return new Promise((r) => setTimeout(r, longest));
  }

  function glow(color, radius) {
    const key = color + radius;
    if (!glows[key]) {
      const c = document.createElement("canvas");
      c.width = c.height = radius * 2;
      const g = c.getContext("2d");
      g.fillStyle = color;
      for (let y = 0; y < radius * 2; y++) for (let x = 0; x < radius * 2; x++) {
        const strength = 1 - Math.hypot(x - radius + 0.5, y - radius + 0.5) / radius;
        if (strength * 11 > BAYER[(y % 4) * 4 + (x % 4)] + 1) g.fillRect(x, y, 1, 1);
      }
      glows[key] = c;
    }
    return glows[key];
  }

  function digits(number, x, y) {
    for (const ch of String(number)) {
      DIGITS[ch].forEach((row, dy) => { for (let dx = 0; dx < 3; dx++) if (row[dx] === "1") ctx.fillRect(x + dx, y + dy, 1, 1); });
      x += 4;
    }
  }

  function drawSky(top, t) {
    if (top >= 0) return;
    const horizon = -top;
    ctx.fillStyle = "#8fd9ee";
    ctx.fillRect(0, 0, W, horizon);
    ctx.fillStyle = "#b9e9f2";
    ctx.fillRect(0, horizon - 26, W, 26);
    ctx.fillStyle = "#dff5f3";
    ctx.fillRect(0, horizon - 10, W, 10);
    ctx.fillStyle = "#fff3c4";
    const sx = Math.round(W * 0.8), sy = horizon - 58;
    for (let y = -9; y <= 9; y++) { const w = Math.round(Math.sqrt(81 - y * y)); ctx.fillRect(sx - w, sy + y, w * 2, 1); }
    ctx.fillStyle = "#ffffff";
    [[0.12, 74, 26], [0.46, 92, 34], [0.78, 34, 22]].forEach(([fx, up, w], i) => {
      const x = Math.round(mod(fx * W + t * (0.8 + i * 0.3), W + 60) - 40), y = horizon - up;
      ctx.fillRect(x, y, w, 4); ctx.fillRect(x + 5, y - 3, w - 13, 3); ctx.fillRect(x + 9, y - 5, w - 24, 2);
    });
    ctx.drawImage(sprite("gull"), Math.round(mod(t * 5, W + 40) - 20), Math.round(horizon - 50 + Math.sin(t) * 3));
    ctx.drawImage(sprite("gull"), Math.round(mod(t * 5 + 16, W + 40) - 20), Math.round(horizon - 44 + Math.sin(t + 1) * 3));
  }

  function drawSurface(top, t) {
    const y0 = Math.round(-top);
    if (y0 < -12 || y0 > H + 30) return;
    const boat = sprite("boat");
    ctx.drawImage(boat, Math.round(W / 2 - boat.width / 2), y0 - 15 + Math.round(Math.sin(t * 1.3)));
    for (let x = 0; x < W; x++) {
      const wave = Math.round(Math.sin(x * 0.16 + t * 1.6) * 1.2 + Math.sin(x * 0.07 - t) * 1.2);
      ctx.fillStyle = "#48c7d6";
      ctx.fillRect(x, y0 + wave, 1, 4 - wave);
      ctx.fillStyle = "#e9fbfb";
      ctx.fillRect(x, y0 + wave, 1, 1);
      if ((x + Math.floor(t * 4)) % 13 < 4) ctx.fillRect(x, y0 + wave + 3, 1, 1);
    }
  }

  function drawRays(top, t) {
    const depth = Math.max(0, top) / PX_PER_METER;
    const strength = 0.16 * (1 - depth / 700);
    if (strength <= 0) return;
    ctx.fillStyle = "#eaffff";
    for (let i = 0; i < 6; i++) {
      ctx.globalAlpha = strength * (0.5 + 0.5 * Math.sin(t * 0.5 + i * 1.7));
      const x0 = ((i + 0.3) / 6) * (W + 60) - 20, width = 5 + (i % 3) * 4;
      const start = Math.max(0, -top);
      for (let y = start; y < H; y++) ctx.fillRect(Math.round(x0 - (y + top) * 0.28), y, width, 1);
    }
    ctx.globalAlpha = 1;
  }

  function drawSnow(top, t) {
    ctx.fillStyle = "#cfe9f5";
    for (let i = 0; i < 60; i++) {
      const parallax = 0.55 + (i % 5) * 0.13;
      const x = mod(i * 47.3 + Math.sin(t * 0.3 + i) * 4, W);
      const y = mod(i * 91.7 + t * (1 + (i % 4)) - top * parallax, H);
      if (y + top < 6) continue;
      ctx.globalAlpha = 0.12 + (i % 4) * 0.08;
      ctx.fillRect(Math.round(x), Math.round(y), i % 9 === 0 ? 2 : 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  function drawMarks(top) {
    const from = Math.max(100, Math.floor(top / PX_PER_METER / 100) * 100);
    for (let m = from; m <= floorMeters - SEA_FLOOR_EXTRA; m += 100) {
      const y = Math.round(m * PX_PER_METER - top);
      if (y > H + 6) break;
      const big = m % 500 === 0;
      ctx.fillStyle = "#ffffff";
      ctx.globalAlpha = big ? 0.5 : 0.25;
      ctx.fillRect(0, y, big ? 8 : 4, 1);
      if (big) digits(m, 10, y - 2);
    }
    ctx.globalAlpha = 1;
  }

  function drawAnimals(top, t) {
    for (const a of animals) {
      const y = a.y - top + Math.sin(t * 0.8 + a.phase) * 2;
      if (y < -40 || y > H + 40 || a.y < 14) continue;
      const image = sprite(a.name, { flip: a.right });
      const span = W + image.width * 2 + 20;
      const x = mod(a.x * span + a.speed * t, span) - image.width - 10;
      if (a.glow) {
        const g = glow(a.glow, 13);
        const gx = a.name === "angler" ? (a.right ? image.width + 2 : -2) : image.width / 2;
        ctx.globalAlpha = 0.3 + 0.12 * Math.sin(t * 2 + a.phase);
        ctx.drawImage(g, Math.round(x + gx - 13), Math.round(y + (a.name === "angler" ? 0 : image.height / 2) - 13));
        ctx.globalAlpha = 1;
        if (a.name === "angler") {
          ctx.fillStyle = "#3a4668";
          const tip = Math.round(x + gx);
          for (let i = 0; i < 6; i++) ctx.fillRect(tip + (a.right ? -i : i), Math.round(y - 1 - Math.sin((i / 6) * 3.1) * 3), 1, 1);
          ctx.fillStyle = "#fff3c4";
          ctx.fillRect(tip - 1, Math.round(y - 1), 2, 2);
        }
      }
      for (let i = 0; i < a.school; i++) {
        ctx.drawImage(image, Math.round(x - Math.sign(a.speed) * i * 10), Math.round(y + ((i * 5) % 9) - 3));
      }
    }
  }

  function drawFloor(top, t) {
    const y = Math.round((floorMeters - 30) * PX_PER_METER - top);
    if (y > H + 30) return;
    for (let i = -1; i * 74 < W + 74; i++) {
      const x = i * 74;
      ctx.drawImage(sprite("rock"), x + 6, y - 5);
      ctx.drawImage(sprite("weed"), x + 27, y - 11 + Math.round(Math.sin(t + i)));
      ctx.drawImage(sprite("vent"), x + 46, y - 7);
      ctx.fillStyle = "#8c97aa";
      for (let b = 0; b < 5; b++) {
        ctx.globalAlpha = 0.45 - b * 0.08;
        ctx.fillRect(Math.round(x + 48 + Math.sin(t * 2 + b) * (1 + b * 0.5)), Math.round(y - 9 - b * 4 - mod(t * 5, 4)), 2, 2);
      }
      ctx.globalAlpha = 1;
    }
    ctx.drawImage(sprite("wreck"), Math.round(W * 0.06), y - 14);
    ctx.globalAlpha = 0.5;
    ctx.drawImage(glow("#ffd34d", 16), Math.round(W * 0.72) - 9, y - 21);
    ctx.globalAlpha = 1;
    ctx.drawImage(sprite("chest"), Math.round(W * 0.72), y - 9);
    ctx.drawImage(sprite("crab"), Math.round(W * 0.5 + Math.sin(t * 0.4) * 12), y - 5);
    ctx.fillStyle = "#2c3350";
    ctx.fillRect(0, y, W, 2);
    ctx.fillStyle = "#1a2038";
    ctx.fillRect(0, y + 2, W, H);
    ctx.fillStyle = "#39415f";
    for (let i = 0; i < W; i += 7) ctx.fillRect(i + ((i * 13) % 5), y + 3 + ((i * 7) % 9), 2, 1);
  }

  function drawDivers(top, t) {
    const order = divers.slice().sort((a, b) => (a.id === focus) - (b.id === focus));
    for (const d of order) {
      const moving = d.start > 0;
      const bob = calm.matches ? 0 : Math.sin(t * 1.6 + d.slot * 20) * 1.5;
      const x = Math.round(d.x - 8);
      const y = Math.round(d.at * PX_PER_METER + 8 - top + bob);
      const shown = y > -30 && y < H + 10;
      const color = PLAYER_COLORS[d.color];

      // The air hose, all the way up to the boat.
      const hoseEnd = Math.min(H, y + 1);
      const hoseTop = Math.max(0, Math.round(-top) - 1);
      ctx.fillStyle = color[1];
      ctx.globalAlpha = d.faded ? 0.25 : 0.75;
      const boatX = W / 2 + 9 + (d.slot - 0.5) * 16;
      let from = null;
      for (let hy = hoseTop; hy < hoseEnd; hy++) {
        const below = hy + top;
        const reach = Math.min(1, below / Math.min(46, Math.max(1, y + top)));
        const sway = Math.sin(below * 0.05 + t * 0.9 + d.slot * 9) * 2.2 * Math.min(1, (y - hy) / 24) * reach;
        const to = Math.round(boatX + (d.x - boatX) * easeInOut(reach) + sway);
        const left = from === null ? to : Math.min(to, from + 1), right = from === null ? to : Math.max(to, from - 1);
        ctx.fillRect(left, hy, right - left + 1, 1); // no gaps where it runs sideways
        from = to;
      }
      ctx.globalAlpha = 1;

      d.tag.hidden = !shown;
      if (!shown) continue;
      if (d.at > 900) {
        ctx.globalAlpha = Math.min(0.34, (d.at - 900) / 4000 + 0.08);
        ctx.drawImage(glow("#bfeaff", 26), x + 8 - 26, y + 6 - 26);
        ctx.globalAlpha = 1;
      }
      if (d.faded) ctx.globalAlpha = 0.45;
      const frame = Math.floor(t * (moving ? 7 : 1.6) + d.slot * 3) % 2 ? "diverA" : "diverB";
      ctx.drawImage(sprite(frame, { player: d.color }), x, y);
      ctx.globalAlpha = 1;
      if (!calm.matches && Math.random() < (moving ? 0.3 : 0.02)) bubbles.push({ x: x + 5 + Math.random() * 6, y: y + top, r: Math.random() < 0.3 ? 2 : 1, life: 0 });
      d.tag.style.transform = `translate(${d.x * scale}px, ${(y - 2) * scale}px) translate(-50%, -100%)`;
    }
  }

  function drawBubbles(top, dt) {
    ctx.strokeStyle = "#dff8ff";
    ctx.fillStyle = "#dff8ff";
    bubbles = bubbles.filter((b) => b.life < 5 && b.y > 3);
    for (const b of bubbles) {
      b.life += dt;
      b.y -= dt * (16 + b.r * 6);
      ctx.globalAlpha = 0.7 * (1 - b.life / 5);
      const x = Math.round(b.x + Math.sin(b.life * 5 + b.x) * 1.5), y = Math.round(b.y - top);
      if (b.r === 1) ctx.fillRect(x, y, 1, 1);
      else { ctx.fillRect(x, y - 1, 2, 1); ctx.fillRect(x, y + 2, 2, 1); ctx.fillRect(x - 1, y, 1, 2); ctx.fillRect(x + 2, y, 1, 2); }
    }
    ctx.globalAlpha = 1;
  }

  function step(ms) {
    const dt = Math.min(0.05, (ms - last) / 1000 || 0);
    last = ms;
    const t = ms / 1000;
    for (const d of divers) {
      const home = d.slot * W;
      d.x = d.x === null || calm.matches ? home : d.x + (home - d.x) * Math.min(1, dt * 5);
      if (d.start) {
        const k = Math.min(1, (ms - d.start) / DIVE_MS);
        d.at = d.from + (d.to - d.from) * easeInOut(Math.max(0, k));
        if (k >= 1) { d.at = d.to; d.start = 0; }
      }
    }
    const me = divers.find((d) => d.id === focus) || divers[0];
    const target = (me ? me.at * PX_PER_METER + 8 : 0) - H * anchor;
    // Follow closely while diving; drift gently otherwise.
    camera = camera === null || calm.matches ? target : camera + (target - camera) * Math.min(1, dt * (me && me.start ? 14 : 4));
    const top = Math.round(camera);

    if (!water) return;
    ctx.save();
    ctx.translate(0, -top);
    ctx.fillStyle = water;
    ctx.fillRect(0, Math.max(0, top), W, H + 1);
    ctx.restore();
    drawSky(top, t);
    drawRays(top, t);
    drawSnow(top, t);
    drawMarks(top);
    drawAnimals(top, t);
    drawFloor(top, t);
    drawSurface(top, t);
    drawDivers(top, t);
    drawBubbles(top, dt);
  }

  resize();
  new ResizeObserver(resize).observe(canvas);
  setWorld({ maxMeters: 7000, seed: 7 });
  (function loop(ms) { step(ms); requestAnimationFrame(loop); })(performance.now());

  return {
    setWorld, setDivers, dive,
    setAnchor(value) { anchor = value; },
    depthOf(id) { const d = divers.find((x) => x.id === id); return d ? d.at : 0; }
  };
}
