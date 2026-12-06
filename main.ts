// Rubik's Cube solver — Kociemba two-phase search, written from scratch.
// Node 22, stdlib only, no network, no wall-clock reads: every budget is a
// node count, so two runs on the same input write byte-identical outputs.
// Reads MAKEFUN_INPUT_DIR (fallback /input), writes MAKEFUN_OUTPUT_DIR
// (fallback /output): /output/<id>/solution.txt per instance i001..i010.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;

// The six face turns as cubie permutations and orientation changes (the kit's
// cube model: generator/subject/cube.mjs header, cubejs BASIC moves).
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Facelet string (Kociemba order U,R,F,D,L,B) -> cubie arrays, or null.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j; co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---- Coordinates ----
// twist: corner orientation, 3^7 = 2187. flip: edge orientation, 2^11 = 2048.
// slice: UD-slice edges — combination of 4 positions of 12 (495) x permutation (24) = 11880.
// cp: corner permutation, 8! = 40320. ep8: U/D edge permutation, 8! = 40320.
// slice2: permutation of the 4 slice edges within the slice, 4! = 24.
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const Cnk = (n, k) => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
};

function twistEncode(co) {
  let idx = 0;
  for (let i = 0; i < 7; i++) idx = idx * 3 + co[i];
  return idx;
}
function twistDecode(idx) {
  const co = new Array(8);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = idx % 3; sum += co[i]; idx = (idx / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function flipEncode(eo) {
  let idx = 0;
  for (let i = 0; i < 11; i++) idx = idx * 2 + eo[i];
  return idx;
}
function flipDecode(idx) {
  const eo = new Array(12);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = idx % 2; sum += eo[i]; idx = (idx / 2) | 0; }
  eo[11] = sum % 2;
  return eo;
}
// Slice coordinate: sorted slice-edge positions p[0..3], colex rank * 24 + permutation
// (Lehmer code of the slice edges, in position order, as values 0..3 for FR,FLIPM,BL,BR).
function sliceEncode(ep) {
  const pos = [];
  const vals = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { pos.push(i); vals.push(ep[i] - 8); }
  let comb = 0;
  for (let k = 0; k < 4; k++) comb += Cnk(pos[k], k + 1);
  let perm = 0;
  for (let i = 0; i < 4; i++) {
    let c = 0;
    for (let j = i + 1; j < 4; j++) if (vals[j] < vals[i]) c++;
    perm += c * FACT[3 - i];
  }
  // Solved slice (edges at positions 8..11) ranks 494 in colex order; flip so solved = 0.
  return (494 - comb) * 24 + perm;
}
function sliceDecode(idx) {
  const perm = idx % 24;
  let comb = 494 - ((idx / 24) | 0);
  const pos = new Array(4);
  for (let k = 3; k >= 0; k--) {
    let p = k;
    while (Cnk(p + 1, k + 1) <= comb) p++;
    pos[k] = p;
    comb -= Cnk(p, k + 1);
  }
  const vals = new Array(4);
  let rem = perm;
  const avail = [0, 1, 2, 3];
  for (let i = 0; i < 4; i++) {
    const f = FACT[3 - i];
    const q = (rem / f) | 0;
    rem -= q * f;
    vals[i] = avail.splice(q, 1)[0];
  }
  const ep = new Array(12);
  let ns = 0;
  const others = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = 0; i < 12; i++) {
    if (pos.includes(i)) ep[i] = vals[pos.indexOf(i)] + 8;
    else ep[i] = others[ns++];
  }
  return ep;
}
function permEncode(arr, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function permDecode(idx, n) {
  const arr = new Array(n);
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0;
    idx -= q * f;
    arr[i] = avail.splice(q, 1)[0];
  }
  return arr;
}

// Single-array move applies (scratch reused): each move table only needs one
// of the four cubie arrays, so building them never touches the other three.
const _sc8 = new Array(8), _sc12 = new Array(12);
function applyCo(co, face, times) {
  const m = BASIC[face];
  for (let k = 0; k < times; k++) {
    for (let to = 0; to < 8; to++) _sc8[to] = (co[m.cp[to]] + m.co[to]) % 3;
    for (let i = 0; i < 8; i++) co[i] = _sc8[i];
  }
}
function applyEo(eo, face, times) {
  const m = BASIC[face];
  for (let k = 0; k < times; k++) {
    for (let to = 0; to < 12; to++) _sc12[to] = (eo[m.ep[to]] + m.eo[to]) % 2;
    for (let i = 0; i < 12; i++) eo[i] = _sc12[i];
  }
}
function applyEpArr(ep, face, times) {
  const m = BASIC[face];
  for (let k = 0; k < times; k++) {
    for (let to = 0; to < 12; to++) _sc12[to] = ep[m.ep[to]];
    for (let i = 0; i < 12; i++) ep[i] = _sc12[i];
  }
}
function applyCpArr(cp, face, times) {
  const m = BASIC[face];
  for (let k = 0; k < times; k++) {
    for (let to = 0; to < 8; to++) _sc8[to] = cp[m.cp[to]];
    for (let i = 0; i < 8; i++) cp[i] = _sc8[i];
  }
}

// ---- Move tables (built once at startup by decode -> apply -> encode) ----
function buildMoveTables() {
  const twistM = new Int32Array(2187 * 18);
  const flipM = new Int32Array(2048 * 18);
  const sliceM = new Int32Array(11880 * 18);
  const cpM = new Int32Array(40320 * 18);
  const epM = new Int32Array(40320 * 18);
  const s2M = new Int32Array(24 * 18);
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0, times = (m % 3) + 1;
    for (let c = 0; c < 2187; c++) {
      const co = twistDecode(c);
      applyCo(co, face, times);
      twistM[c * 18 + m] = twistEncode(co);
    }
    for (let c = 0; c < 2048; c++) {
      const eo = flipDecode(c);
      applyEo(eo, face, times);
      flipM[c * 18 + m] = flipEncode(eo);
    }
    for (let c = 0; c < 11880; c++) {
      const ep = sliceDecode(c);
      applyEpArr(ep, face, times);
      sliceM[c * 18 + m] = sliceEncode(ep);
    }
    for (let c = 0; c < 40320; c++) {
      const cp = permDecode(c, 8);
      applyCpArr(cp, face, times);
      cpM[c * 18 + m] = permEncode(cp, 8);
    }
    for (let c = 0; c < 40320; c++) {
      const ep = permDecode(c, 8).concat([8, 9, 10, 11]);
      applyEpArr(ep, face, times);
      epM[c * 18 + m] = permEncode(ep.slice(0, 8), 8);
    }
    for (let c = 0; c < 24; c++) {
      const p = permDecode(c, 4);
      const ep = [0, 1, 2, 3, 4, 5, 6, 7, p[0] + 8, p[1] + 8, p[2] + 8, p[3] + 8];
      applyEpArr(ep, face, times);
      s2M[c * 18 + m] = permEncode(ep.slice(8).map((v) => v - 8), 4);
    }
  }
  return { twistM, flipM, sliceM, cpM, epM, s2M };
}

// ---- Pruning tables (BFS from solved, Int8Array, -1 = unseen) ----
function buildPrune(size, moveTable, moves) {
  const t = new Int8Array(size).fill(-1);
  t[0] = 0;
  const q = new Int32Array(size);
  let head = 0, tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const c = q[head++];
    const d = t[c] + 1;
    for (const m of moves) {
      const n = moveTable[c * 18 + m];
      if (t[n] < 0) { t[n] = d; q[tail++] = n; }
    }
  }
  return t;
}
const ALL18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
// G1 moves: U,U2,U', D,D2,D', R2, L2, F2, B2.
const G1 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// ---- Two-phase IDA* search ----
// Phase 1: twist/flip/slice -> 0 (subgroup G1). Phase 2: within G1 (10 moves)
// corner permutation, UD-edge permutation, slice permutation -> 0.
// The phase-1 heuristic is max(combined twist+flip table, slice table): the
// combined table is far stronger than the separate twist/flip tables.
// Both phases use iterative deepening; the search is anytime (it keeps the
// shortest solution found) and every budget is a node count only: no clock
// reads, so two runs on the same input write byte-identical outputs.
const ABORT = { abort: true };
const MAX_D1 = 12;            // deepest phase 1 searched
const NODE_BUDGET = 20000000;  // node budget per cube (phase 1 + phase 2)
const MAX_P2_ATTEMPTS = 2000;  // phase-2 attempts per phase-1 depth limit
const MAX_P2_NODES = 30000;   // node budget per phase-2 attempt at one depth limit

let TW, FLIPM, SL, CPM, EPM, S2M;
let twistFlipP, sliceP, cpP, epP, s2P;

// Per-cube search state.
let S;            // {tw, fl, sl, cp} numeric coordinates (all valid under any move)
let EP0;          // the cube's starting edge permutation (replayed at G1 nodes)
const TMP12 = new Array(12);
const EPW = new Array(12); // scratch for the G1-node edge replay
let nodes, budgetEnd, p2Attempts, p2Nodes, p2Budget, foundP2Len;
let p1path, p2path, best, bestLen;

// Edge permutation for each of the 18 moves (newEp[to] = oldEp[perm[to]]).
// Phase 1 does NOT maintain the edge array (that costs 48 array ops a node);
// at a G1 node the edge permutation is replayed from EP0 along p1path.
const EPMOVE = [];
for (let m = 0; m < 18; m++) {
  const face = (m / 3) | 0, times = (m % 3) + 1;
  let p = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  for (let k = 0; k < times; k++) {
    const np = new Array(12);
    for (let to = 0; to < 12; to++) np[to] = p[BASIC[face].ep[to]];
    p = np;
  }
  EPMOVE.push(p);
}

function dfs2(depth, maxD, lastFace) {
  nodes++; p2Nodes++;
  if (p2Nodes > p2Budget) return false;
  if (nodes > budgetEnd) throw ABORT;
  if (S.cp === 0 && S.ep === 0 && S.s2 === 0) { foundP2Len = depth; return true; }
  const h = Math.max(cpP[S.cp], epP[S.ep], s2P[S.s2]);
  if (depth + h > maxD) return false;
  for (let i = 0; i < G1.length; i++) {
    const m = G1[i];
    const face = (m / 3) | 0;
    // Same-face and opposite-face-order pruning, as in phase 1.
    if (face === lastFace || (lastFace >= 3 && face === lastFace - 3)) continue;
    const ocp = S.cp, oep = S.ep, os2 = S.s2;
    S.cp = CPM[ocp * 18 + m]; S.ep = EPM[oep * 18 + m]; S.s2 = S2M[os2 * 18 + m];
    p2path[depth] = m;
    if (dfs2(depth + 1, maxD, face)) return true;
    S.cp = ocp; S.ep = oep; S.s2 = os2;
  }
  return false;
}

function dfs1(depth, maxD1, lastFace) {
  nodes++;
  if (nodes > budgetEnd) throw ABORT;
  if (S.tw === 0 && S.fl === 0 && S.sl === 0) {
    // In G1: try phase 2 (iterative deepening), but only if it can beat best.
    // The edge permutation here is replayed from EP0 along the phase-1 path.
    const rem = bestLen - 1 - depth;
    for (let i = 0; i < 12; i++) EPW[i] = EP0[i];
    for (let i = 0; i < depth; i++) {
      const p = EPMOVE[p1path[i]];
      for (let to = 0; to < 12; to++) TMP12[to] = EPW[p[to]];
      for (let to = 0; to < 12; to++) EPW[to] = TMP12[to];
    }
    const epCoord = permEncode(EPW.slice(0, 8), 8);
    const s2Coord = permEncode(EPW.slice(8).map((v) => v - 8), 4);
    const h2 = Math.max(cpP[S.cp], epP[epCoord], s2P[s2Coord]);
    if (h2 <= rem && p2Attempts < MAX_P2_ATTEMPTS) {
      p2Attempts++;
      const saveCp = S.cp, saveEp = S.ep, saveS2 = S.s2;
      S.ep = epCoord; S.s2 = s2Coord;
      for (let lim2 = h2; lim2 <= rem; lim2++) {
        p2Nodes = 0; p2Budget = MAX_P2_NODES;
        if (dfs2(0, lim2, -1)) {
          const cand = p1path.slice(0, depth).concat(p2path.slice(0, foundP2Len));
          if (cand.length < bestLen) { best = cand; bestLen = cand.length; }
          break; // shortest phase 2 for this G1 node (iterative deepening)
        }
        if (nodes > budgetEnd) throw ABORT;
      }
      S.cp = saveCp; S.ep = saveEp; S.s2 = saveS2;
    }
    if (depth >= maxD1) return;
  }
  const h1 = Math.max(twistFlipP[S.tw * 2048 + S.fl], sliceP[S.sl]);
  if (depth + h1 > maxD1) return;
  if (depth >= maxD1) return;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    // Same face twice is redundant (U U = U2, a move of its own). Opposite
    // faces commute (U D = D U), so only allow one order: after D never U,
    // after L never R, after B never F. Any sequence has an equivalent one
    // obeying this, at the same length and state, so nothing is lost.
    if (face === lastFace || (lastFace >= 3 && face === lastFace - 3)) continue;
    // Child coordinates + heuristic first: skip hopeless moves without applying.
    const ntw = TW[S.tw * 18 + m], nfl = FLIPM[S.fl * 18 + m], nsl = SL[S.sl * 18 + m];
    if (depth + 1 + Math.max(twistFlipP[ntw * 2048 + nfl], sliceP[nsl]) > maxD1) continue;
    const otw = S.tw, ofl = S.fl, osl = S.sl, ocp = S.cp;
    S.tw = ntw; S.fl = nfl; S.sl = nsl; S.cp = CPM[ocp * 18 + m];
    p1path[depth] = m;
    dfs1(depth + 1, maxD1, face);
    S.tw = otw; S.fl = ofl; S.sl = osl; S.cp = ocp;
  }
}

// Solve one cube; returns the shortest solving move sequence found within the
// node budget (a valid solution whenever one was found at all).
function solveCube(cube) {
  S = { tw: twistEncode(cube.co), fl: flipEncode(cube.eo), sl: sliceEncode(cube.ep), cp: permEncode(cube.cp, 8), ep: 0, s2: 0 };
  EP0 = cube.ep.slice();
  p1path = new Array(32);
  p2path = new Array(32);
  best = null; bestLen = 25;
  nodes = 0; budgetEnd = NODE_BUDGET;
  const lb1 = Math.max(twistFlipP[S.tw * 2048 + S.fl], sliceP[S.sl]);
  try {
    for (let d1lim = lb1; d1lim <= MAX_D1; d1lim++) {
      p2Attempts = 0;
      dfs1(0, d1lim, -1);
      if (nodes > budgetEnd) break;
    }
  } catch (e) {
    if (e !== ABORT) throw e;
  }
  return best || [];
}

// Combined twist+flip pruning table: index tw*2048+fl, BFS from solved.
function buildTwistFlip() {
  const N = 2187 * 2048;
  const t = new Int8Array(N).fill(-1);
  t[0] = 0;
  const q = new Int32Array(N);
  let head = 0, tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const c = q[head++];
    const tw = c >> 11, fl = c & 2047;
    const d = t[c] + 1;
    const baseT = tw * 18, baseF = fl * 18;
    for (let m = 0; m < 18; m++) {
      const n = TW[baseT + m] * 2048 + FLIPM[baseF + m];
      if (t[n] < 0) { t[n] = d; q[tail++] = n; }
    }
  }
  return t;
}

// ---- Driver ----
function buildAll() {
  const t = buildMoveTables();
  TW = t.twistM; FLIPM = t.flipM; SL = t.sliceM; CPM = t.cpM; EPM = t.epM; S2M = t.s2M;
  twistFlipP = buildTwistFlip();
  sliceP = buildPrune(11880, SL, ALL18);
  cpP = buildPrune(40320, CPM, G1);
  epP = buildPrune(40320, EPM, G1);
  s2P = buildPrune(24, S2M, G1);
}

function main() {
  buildAll();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort().filter((id) => /^i\d{3}$/.test(id));
  for (const id of ids) {
    const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(text);
    let moves = [];
    if (cube) moves = solveCube(cube);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

main();
