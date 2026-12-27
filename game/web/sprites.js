// Pixel art, drawn as text. Every character is one pixel; the letters are
// colours in PALETTE. "s" and "S" are the player's own colour and its shade.

export const PLAYER_COLORS = [
  ["#ff6b57", "#c23f38"], ["#ffc93c", "#c98a1b"], ["#4fd18b", "#27905c"], ["#5ab8ff", "#2f79c4"],
  ["#c58bff", "#8450c9"], ["#ff8fc7", "#c4538f"], ["#f4f1e6", "#a9a898"], ["#ff9d42", "#c06315"]
];

const PALETTE = {
  o: "#0a1626", b: "#e9ad45", B: "#a96b22", h: "#ffe59a", g: "#a5efff", G: "#4aa9cf", w: "#ffffff",
  k: "#28303f", l: "#8c97aa", n: "#6b4226", N: "#48290f", t: "#c98d4e", T: "#9a6430",
  r: "#e2513f", R: "#a22f2d", y: "#ffd34d", Y: "#d99a24", c: "#5fd4c4", C: "#2b8d88",
  e: "#7fbf5a", E: "#4a8238", p: "#f39ac0", P: "#b85a92", q: "#7d8fb0", Q: "#4c5b80",
  d: "#33415f", D: "#1c2740", v: "#8f6bd6", V: "#573a99", x: "#f7f3dd", z: "#cfd8e6"
};

const DIVER_TOP = [
  ".......oo.......",
  ".....oohhoo.....",
  "....ohhbbbBo....",
  "...ohbooooBBo...",
  "..oobogggGoBoo..",
  "..obbogwgGobBo..",
  "..obbogggGobBo..",
  "..oobbooooBBoo..",
  "...ohbbbbbBBo...",
  "....ooBBBBoo...."
];

const ART = {
  diverA: DIVER_TOP.concat([
    "..oossllllsSoo..", ".osssslbblsSSSo.", "osSossllllsSoSSo", "oxooosssssSSooxo",
    ".oo.ossssssSo.oo", "....okkkkkkko...", "....osso.sSo....", "....osso.osSo...",
    "...osSo...osSo..", "...okko...okko..", "..okkko...okkko."
  ]),
  diverB: DIVER_TOP.concat([
    "oxoossllllsSooxo", "osssssbbllsSSSSo", ".osSsslllssSSSo.", "..oosssssssSoo..",
    "....ossssssSo...", "....okkkkkkko...", "....osso.sSo....", "...osSo..osSo...",
    "...osSo..osSo...", "..okko....okko..", "..okkko...okkko."
  ]),
  boat: [
    "..................oo....................", "..................orro..................",
    "..................orrrro................", "..................orrrrrro..............",
    "..................orrrro................", "..................orro..................",
    "..................ooo...................", "..................oo....................",
    "...........ooooooooo....................", "...........owwwwwwwo....................",
    "...........owGowGowo........oo..........", "oo.........owwwwwwwo......oooooo......oo",
    "ottoooooooooooooooooooooooobbbboooooooto", ".otttttttttttttttttttttttttttttttttttto.",
    ".ottxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxtto.", "..oTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTo..",
    "...oTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTo...", "....onnnnnnnnnnnnnnnnnnnnnnnnnnnnnno....",
    ".....oooooooooooooooooooooooooooooo....."
  ],
  gull: ["ww...ww", "..w.w..", "...w..."],
  fishA: ["..yyy..y", ".yyyyyyy", "yoyyYYYy", ".yyyYY.y", "..YYY..."],
  fishB: ["..cc...c", ".cccc.cc", "cocwccC.", ".cCCC.CC", "..CC...C"],
  fishC: ["...rrrr....r", "..rrwwrrr.rr", ".rorwwrwwrrr", "rrrrwwrwwRR.", ".rRRwwRwwRRR", "..RRwwRRR.RR", "...RRRR....R"],
  turtle: [
    "........EEEEE.......", "......EEeeeeeEE.....", ".ee..EeeEeeeEeeE....", "eoeeEeeeeEeEeeeeE...",
    "eeeeEEEEEEEEEEEEEEe.", ".eeexxxxxxxxxxxx.ee.", "....ee.......ee.....", "...ee.........ee....", "..ee..........ee...."
  ],
  jelly: [
    "...pppp....", ".ppwwpppp..", "ppwpppppPp.", "pppppppPPp.", "pPPPPPPPPp.", ".p.p.p.p.p.",
    ".p.p..pp.p.", "..p.p.p.p..", "..p.p..p.p.", ".p..p.p..p.", "....p.p....", "...p...p..."
  ],
  shark: [
    "..............QQ................", ".............QQQ................", "............QQQQ..............QQ",
    "......QQQQQQQQQQQQQQQ........QQQ", "...QQQqqqqqqqqqqqqqqqQQQQ...QQQ.", ".QQqqqqqqqqqqqqqqqqqqqqqqQQQQQ..",
    "QqoqqqqqdqdqqqqqqqqqqqqqqqqqQQ..", "zzzzzqqqdqdqqqqqqqqqqqqqQQQQQQ..", ".rwwzzzzzzzzzzqqqqqQQQQ....QQQ..",
    "..zzzzzzzzzzzzzzzz..........QQQ.", "........QQQQ.................QQ.", ".........QQQ....................", "..........QQ...................."
  ],
  whale: [
    ".........qqqqqqqqqqqqqqq....................qq...qq.", ".....qqqqqqqqqqqqqqqqqqqqqqqq...............qqq.qqq.",
    "...qqqqqqqqqqqqqqqqqqqqqqqqqqqqqq............qqqqq..", "..qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq.........qqq...",
    ".qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq...qqqq...", ".qqqqqqoqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq....",
    "qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq......", "qoooooooqqqqqqqqqqqqqqqqqqqqQQQQQQQQQQQQQQQ.........",
    "qzzzzzzzoqqqqqqqqqqqqqqQQQQQQQQQQQ..................", ".zdzdzdzzzzzzQqqqqqqQQQQQQQQQ.......................",
    ".zzdzdzdzzzzzzQqqqQzzzzzz...........................", "..zzzzzzzzzzzzzQqqqQ................................",
    ".....zzzzzzzzz..QqqqQ...............................", ".................QQQ................................"
  ],
  squid: [
    "....rr....", "...rrrr...", "..rrrrRr..", ".rrrrrRRr.", "rrrrrrRRRr", "..rrrrRR..", "..rrrrRR..",
    "..rrrrRR..", "..xorrox..", "..rrrrRR..", "..r.rr.R..", ".r.r.R.r..", ".r.r.R..r.", "r..r..R.r.",
    "r.r...R..r", "..r..R...r", ".r...R..r.", ".r....R...", "r.....R..."
  ],
  angler: [
    "......DDDDD.........", "....DDDDDDDDDD....D.", "...DDDdDDDDDDDD..DD.", "..DDxoDDDDDDDDDDDDD.", ".DDDDDDDDDDDDDDDDD..",
    "xDxDxDDDDDDDDDDDDD..", ".x.x.xDDDDdddDDDDDD.", "x.x.xDDDDDddDDDD.DD.", "DxDxDDDDDDDDDDD...D.", ".DDDDDDDDDDDD.......", "...DDDDDDD.........."
  ],
  octopus: [
    ".....vvvv.....", "...vvvvvvvv...", "..vvwvvvvvVv..", "..vvvvvvvvVv..", "..vxovvxovVv..", "..vvvvvvvVVv..",
    "...vvvvvvVv...", "..vvVvVvVvvv..", ".vv.vv.vV.vVv.", "vv.vv..vV..vV.", "v..v...v.V..Vv", "vv.vv.vv.VV..V"
  ],
  krill: [".pp.....", "poppppp.", ".p.p.pPp", "p.p.p..."],
  crab: ["rr........rr", "r.r.o..o.r.r", ".rrrrrrrrrr.", "..rrwrrwrR..", ".rrrrrrrrRR.", "r.r.r..R.R.R"],
  chest: [
    "..oooooooooo..", ".oTttttttttTo.", "oTtttttttttTTo", "oBBBBBBBBBBBBo", "oyyhyyyhyyyyYo", "obbbbbhbbbbbBo",
    "oTtttbobtttTTo", "oTtttbbbtttTTo", "oNNNNNNNNNNNNo", ".oooooooooooo."
  ],
  wreck: [
    "..............N.........................", "..............N............N............", "..............NN...........N............",
    "......N.......N............NN...........", "......N.......N.........NNNNN...........", ".....NNN......N............N............",
    "......N.......N............N..........NN", "N.....N.......N............N........NNnN", "NN....N.......N...........NN......NNnnnN",
    "NnNNNNNNNNNNNNNNNNNNNN.NNNNNNNNNNNNnnnN.", ".NnnnnnnnnnnnnnnnnnnnN..NnnnnnnnnnnnnnN.", ".NnnoonnnoonnnoonnnnN....NnnoonnnoonnN..",
    "..NnoonnnoonnnoonnnnnN..NnnnoonnnoonnN..", "..NnnnnnnnnnnnnnnnnnN....NnnnnnnnnnnN...", "...NNnnnnnnnnnnnnnnnnN..NnnnnnnnnnNN....", ".....NNNNNNNNNNNNNNNN....NNNNNNNNN......"
  ],
  weed: ["..e..", ".ee..", ".e.e.", ".eee.", "..eE.", ".eE..", "eeE..", ".eeE.", "..eE.", ".eE..", ".eEe.", "..E.."],
  rock: ["......dddd......", "...ddddddDDd....", "..dddddddDDDDd..", ".ddddDddddDDDDd.", "ddddddddDDDDDDDD", "dDDdddDDDDDDDDDD"],
  vent: ["..dd..", "..dD..", ".ddD..", ".ddDD.", ".dddD.", "dddDDD", "ddDDDD", "ddddDDDD".slice(0, 6)]
};

// Tiny digits, for the depth marks on the wall of the sea.
export const DIGITS = {
  0: ["111", "101", "101", "101", "111"], 1: ["010", "110", "010", "010", "111"], 2: ["111", "001", "111", "100", "111"],
  3: ["111", "001", "011", "001", "111"], 4: ["101", "101", "111", "001", "001"], 5: ["111", "100", "111", "001", "111"],
  6: ["111", "100", "111", "101", "111"], 7: ["111", "001", "001", "010", "010"], 8: ["111", "101", "111", "101", "111"],
  9: ["111", "101", "111", "001", "111"]
};

function draw(rows, colors, flip) {
  const width = Math.max(...rows.map((r) => r.length));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = rows.length;
  const ctx = canvas.getContext("2d");
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = colors[row[x]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(flip ? width - 1 - x : x, y, 1, 1);
    }
  });
  return canvas;
}

const cache = {};
export function sprite(name, { player = null, flip = false } = {}) {
  const key = name + "|" + player + "|" + flip;
  if (!cache[key]) {
    const colors = player === null ? PALETTE : { ...PALETTE, s: PLAYER_COLORS[player][0], S: PLAYER_COLORS[player][1] };
    cache[key] = draw(ART[name], colors, flip);
  }
  return cache[key];
}

// The helmet alone, as an image for the player lists.
const heads = {};
export function headImage(player) {
  if (!heads[player]) {
    const rows = DIVER_TOP.concat(["...osssssssSo...", "..ossssssssSSo.."]);
    heads[player] = draw(rows, { ...PALETTE, s: PLAYER_COLORS[player][0], S: PLAYER_COLORS[player][1] }, false).toDataURL();
  }
  return heads[player];
}
