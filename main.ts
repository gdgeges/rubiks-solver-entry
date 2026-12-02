// Two-phase (Kociemba) Rubik's cube solver with a length-reduction search in
// the style of min2phase: enumerate phase-1 solutions and finish each with a
// bounded phase-2 search, keeping the shortest total. Deterministic: all
// search limits are node counters, never the clock, and there is no
// randomness, so two executions on the same input write identical bytes.
//
// Reads <input>/<id>/cube.txt (54-letter facelet string, Kociemba order) for
// every id in the input directory and writes <output>/<id>/solution.txt.
// Directories default to /input and /output; MAKEFUN_INPUT_DIR and
// MAKEFUN_OUTPUT_DIR override them (as the kit's starter does).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Cubie model. The six basic turns and the facelet tables are the subject's
// own definitions (the kit's generator/subject/cube.mjs, cubejs-derived, MIT):
// corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR,
// DF, DL, DB, FR, FL, BL, BR.
// ---------------------------------------------------------------------------
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The 18 moves: move m turns face (m / 3 | 0) by (m % 3) + 1 quarter turns.
// Faces are numbered U=0, R=1, F=2, D=3, L=4, B=5.
const MOVE_CP = [], MOVE_CO = [], MOVE_EP = [], MOVE_EO = [], MOVE_INV = [];
for (let face = 0; face < 6; face++) {
  let cp = [0, 1, 2, 3, 4, 5, 6, 7], co = [0, 0, 0, 0, 0, 0, 0, 0];
  let ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const b = BASIC[face];
  for (let p = 0; p < 3; p++) {
    const ncp = new Array(8), nco = new Array(8), nep = new Array(12), neo = new Array(12);
    for (let i = 0; i < 8; i++) { ncp[i] = cp[b.cp[i]]; nco[i] = (co[b.cp[i]] + b.co[i]) % 3; }
    for (let i = 0; i < 12; i++) { nep[i] = ep[b.ep[i]]; neo[i] = (eo[b.ep[i]] + b.eo[i]) % 2; }
    cp = ncp; co = nco; ep = nep; eo = neo;
    MOVE_CP.push(cp); MOVE_CO.push(co); MOVE_EP.push(ep); MOVE_EO.push(eo);
    MOVE_INV.push(face * 3 + [2, 1, 0][p]);
  }
}
// Phase 2 (subgroup G1 = <U, D, R2, F2, L2, B2>) moves, as indices into the 18.
const P2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const P2_FACE = P2_MOVES.map((m) => (m / 3) | 0);

function fromFacelets(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (let k = 0; k < 3; k++) {
      const c = s[CORNER_FACELET[i][k]];
      if (c === 'U' || c === 'D') { ori = k; break; }
    }
    const colors = s[CORNER_FACELET[i][ori]] + s[CORNER_FACELET[i][(ori + 1) % 3]] + s[CORNER_FACELET[i][(ori + 2) % 3]];
    cp[i] = CORNER_COLOR.indexOf(colors);
    co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 12; j++) {
      if (s[EDGE_FACELET[i][0]] === EDGE_COLOR[j][0] && s[EDGE_FACELET[i][1]] === EDGE_COLOR[j][1]) { ep[i] = j; eo[i] = 0; break; }
      if (s[EDGE_FACELET[i][0]] === EDGE_COLOR[j][1] && s[EDGE_FACELET[i][1]] === EDGE_COLOR[j][0]) { ep[i] = j; eo[i] = 1; break; }
    }
  }
  return { cp, co, ep, eo };
}

// ---------------------------------------------------------------------------
// Coordinates (Kociemba's): twist 2187, flip 2048, slice 495 for phase 1;
// corner permutation 40320, UD-edge permutation 40320, slice permutation 24
// for phase 2.
// ---------------------------------------------------------------------------
const BINOM = [];
for (let n = 0; n <= 12; n++) { BINOM.push([]); for (let k = 0; k <= 12; k++) BINOM[n].push(k === 0 ? 1 : n === 0 ? 0 : BINOM[n - 1][k - 1] + BINOM[n - 1][k]); }
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];

function getTwist(co) { let r = 0; for (let i = 0; i < 7; i++) r = 3 * r + co[i]; return r; }
function setTwist(co, coord) { let s = 0; for (let i = 6; i >= 0; i--) { co[i] = coord % 3; s += co[i]; coord = (coord / 3) | 0; } co[7] = (3 - (s % 3)) % 3; }
function getFlip(eo) { let r = 0; for (let i = 0; i < 11; i++) r = 2 * r + eo[i]; return r; }
function setFlip(eo, coord) { let s = 0; for (let i = 10; i >= 0; i--) { eo[i] = coord % 2; s += eo[i]; coord = (coord / 2) | 0; } eo[11] = (2 - (s % 2)) % 2; }
function getSlice(ep) { let r = 0, k = 0; for (let j = 0; j < 12; j++) if (ep[j] >= 8) { k++; r += BINOM[j][k]; } return r; }
function setSlice(ep, coord) {
  const pos = [0, 0, 0, 0];
  let r = coord;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (BINOM[p + 1][k] <= r) p++;
    pos[k - 1] = p; r -= BINOM[p][k];
  }
  const isSlicePos = [false, false, false, false, false, false, false, false, false, false, false, false];
  for (const p of pos) isSlicePos[p] = true;
  let se = 8, ne = 0;
  for (let j = 0; j < 12; j++) ep[j] = isSlicePos[j] ? se++ : ne++;
}
function getPerm(p, n) {
  let r = 0;
  for (let i = 0; i < n - 1; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++; r = r * (n - i) + c; }
  return r;
}
function setPerm(p, n, coord) {
  const avail = []; for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const idx = (coord / f) | 0; coord -= idx * f; p[i] = avail.splice(idx, 1)[0]; }
}

const SLICE_GOAL = getSlice([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]); // 494

// --- Coordinate move tables, built from representative cubie cubes. --------
const _cp = new Array(8), _co = new Array(8), _ep = new Array(12), _eo = new Array(12);
const _tcp = new Array(8), _tco = new Array(8), _tep = new Array(12), _teo = new Array(12);
function applyMoveInPlace(m) {
  const MC = MOVE_CP[m], MO = MOVE_CO[m], ME = MOVE_EP[m], MEO = MOVE_EO[m];
  for (let i = 0; i < 8; i++) { _tcp[i] = _cp[MC[i]]; _tco[i] = (_co[MC[i]] + MO[i]) % 3; }
  for (let i = 0; i < 12; i++) { _tep[i] = _ep[ME[i]]; _teo[i] = (_eo[ME[i]] + MEO[i]) % 2; }
  for (let i = 0; i < 8; i++) { _cp[i] = _tcp[i]; _co[i] = _tco[i]; }
  for (let i = 0; i < 12; i++) { _ep[i] = _tep[i]; _eo[i] = _teo[i]; }
}
function resetCube() {
  for (let i = 0; i < 8; i++) { _cp[i] = i; _co[i] = 0; }
  for (let i = 0; i < 12; i++) { _ep[i] = i; _eo[i] = 0; }
}
const twistMove = new Uint16Array(2187 * 18);
const flipMove = new Uint16Array(2048 * 18);
const sliceMove = new Uint16Array(495 * 18);
const cornerMove = new Uint16Array(40320 * 10);
const edgeMove = new Uint16Array(40320 * 10);
const slicePermMove = new Uint8Array(24 * 10);
{
  const p8 = new Array(8);
  for (let c = 0; c < 2187; c++) {
    resetCube(); setTwist(_co, c);
    for (let m = 0; m < 18; m++) { applyMoveInPlace(m); twistMove[c * 18 + m] = getTwist(_co); applyMoveInPlace(MOVE_INV[m]); }
  }
  for (let c = 0; c < 2048; c++) {
    resetCube(); setFlip(_eo, c);
    for (let m = 0; m < 18; m++) { applyMoveInPlace(m); flipMove[c * 18 + m] = getFlip(_eo); applyMoveInPlace(MOVE_INV[m]); }
  }
  for (let c = 0; c < 495; c++) {
    resetCube(); setSlice(_ep, c);
    for (let m = 0; m < 18; m++) { applyMoveInPlace(m); sliceMove[c * 18 + m] = getSlice(_ep); applyMoveInPlace(MOVE_INV[m]); }
  }
  for (let c = 0; c < 40320; c++) {
    resetCube(); setPerm(p8, 8, c); for (let i = 0; i < 8; i++) _cp[i] = p8[i];
    for (let s = 0; s < 10; s++) { const m = P2_MOVES[s]; applyMoveInPlace(m); cornerMove[c * 10 + s] = getPerm(_cp, 8); applyMoveInPlace(MOVE_INV[m]); }
  }
  for (let c = 0; c < 40320; c++) {
    resetCube(); setPerm(p8, 8, c); for (let i = 0; i < 8; i++) _ep[i] = p8[i];
    for (let s = 0; s < 10; s++) { const m = P2_MOVES[s]; applyMoveInPlace(m); edgeMove[c * 10 + s] = getPerm(_ep, 8); applyMoveInPlace(MOVE_INV[m]); }
  }
  for (let c = 0; c < 24; c++) {
    resetCube(); const p4 = new Array(4); setPerm(p4, 4, c);
    for (let i = 0; i < 4; i++) _ep[8 + i] = 8 + p4[i];
    const sp4 = [0, 0, 0, 0];
    for (let s = 0; s < 10; s++) { const m = P2_MOVES[s]; applyMoveInPlace(m); for (let i = 0; i < 4; i++) sp4[i] = _ep[8 + i] - 8; slicePermMove[c * 10 + s] = getPerm(sp4, 4); applyMoveInPlace(MOVE_INV[m]); }
  }
}

// --- Pruning tables by BFS from the goal states. ---------------------------
function bfs(size, start, expand) {
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  dist[start] = 0; queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur] + 1;
    tail = expand(cur, d, dist, queue, tail);
  }
  return dist;
}
const pruneTS = bfs(495 * 2187, SLICE_GOAL * 2187, (cur, d, dist, queue, tail) => {
  const sl = (cur / 2187) | 0, tw = cur - sl * 2187;
  const sb = sl * 18, tb = tw * 18;
  for (let m = 0; m < 18; m++) {
    const nxt = sliceMove[sb + m] * 2187 + twistMove[tb + m];
    if (dist[nxt] === 255) { dist[nxt] = d; queue[tail++] = nxt; }
  }
  return tail;
});
const pruneFS = bfs(495 * 2048, SLICE_GOAL * 2048, (cur, d, dist, queue, tail) => {
  const sl = (cur / 2048) | 0, fl = cur - sl * 2048;
  const sb = sl * 18, fb = fl * 18;
  for (let m = 0; m < 18; m++) {
    const nxt = sliceMove[sb + m] * 2048 + flipMove[fb + m];
    if (dist[nxt] === 255) { dist[nxt] = d; queue[tail++] = nxt; }
  }
  return tail;
});
const pruneTF = bfs(2187 * 2048, 0, (cur, d, dist, queue, tail) => {
  const tw = (cur / 2048) | 0, fl = cur - tw * 2048;
  const tb = tw * 18, fb = fl * 18;
  for (let m = 0; m < 18; m++) {
    const nxt = twistMove[tb + m] * 2048 + flipMove[fb + m];
    if (dist[nxt] === 255) { dist[nxt] = d; queue[tail++] = nxt; }
  }
  return tail;
});
const pruneCS = bfs(24 * 40320, 0, (cur, d, dist, queue, tail) => {
  const sp = (cur / 40320) | 0, cp = cur - sp * 40320;
  const sb = sp * 10, cb = cp * 10;
  for (let s = 0; s < 10; s++) {
    const nxt = slicePermMove[sb + s] * 40320 + cornerMove[cb + s];
    if (dist[nxt] === 255) { dist[nxt] = d; queue[tail++] = nxt; }
  }
  return tail;
});
const pruneES = bfs(24 * 40320, 0, (cur, d, dist, queue, tail) => {
  const sp = (cur / 40320) | 0, ep = cur - sp * 40320;
  const sb = sp * 10, eb = ep * 10;
  for (let s = 0; s < 10; s++) {
    const nxt = slicePermMove[sb + s] * 40320 + edgeMove[eb + s];
    if (dist[nxt] === 255) { dist[nxt] = d; queue[tail++] = nxt; }
  }
  return tail;
});

// ---------------------------------------------------------------------------
// Search. All limits are node counters (deterministic, clock-free).
// ---------------------------------------------------------------------------
const path1 = new Int8Array(24);
const path2 = new Int8Array(24);
let p2Budget = 0; // node budget for the current phase-2 attempt

// Allowed moves per previous face (indexed by lastFace + 1): never the same
// face twice in a row, and opposite faces only in increasing face order, so
// each canonical move sequence is enumerated exactly once. Precomputing the
// lists keeps the per-node loops free of face arithmetic.
const NEXT1 = [], NEXT1_FACE = [], NEXT2 = [], NEXT2_FACE = [];
for (let lf = -1; lf < 6; lf++) {
  const l1 = [], l2 = [];
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lf) continue;
    if (lf >= 0 && face === ((lf + 3) % 6) && face < lf) continue;
    l1.push(m);
  }
  for (let s = 0; s < 10; s++) {
    const face = P2_FACE[s];
    if (face === lf) continue;
    if (lf >= 0 && face === ((lf + 3) % 6) && face < lf) continue;
    l2.push(s);
  }
  NEXT1.push(Int8Array.from(l1));
  NEXT1_FACE.push(Int8Array.from(l1, (m) => (m / 3) | 0));
  NEXT2.push(Int8Array.from(l2));
  NEXT2_FACE.push(Int8Array.from(l2, (s) => P2_FACE[s]));
}
// Reversed copies of the phase-1 lists, so the deep-dive passes (which
// enumerate children in reverse move order) need no per-child index math.
const NEXT1R = [], NEXT1R_FACE = [];
for (let lf = 0; lf < 7; lf++) {
  NEXT1R.push(Int8Array.from(NEXT1[lf]).reverse());
  NEXT1R_FACE.push(Int8Array.from(NEXT1_FACE[lf]).reverse());
}
// Fringe masks: for each coordinate value, the set of moves (as a bitmask)
// that take that coordinate to its phase-1 goal value, plus the allowed-move
// mask per previous face. A depth-1 node's goal-reaching children are then
// one AND of four small, cache-resident tables instead of a per-child scan
// of the three move tables.
const T0MASK = new Uint32Array(2187), F0MASK = new Uint32Array(2048), S0MASK = new Uint32Array(495);
for (let c = 0; c < 2187; c++) { let mask = 0; for (let m = 0; m < 18; m++) if (twistMove[c * 18 + m] === 0) mask |= (1 << m); T0MASK[c] = mask; }
for (let c = 0; c < 2048; c++) { let mask = 0; for (let m = 0; m < 18; m++) if (flipMove[c * 18 + m] === 0) mask |= (1 << m); F0MASK[c] = mask; }
for (let c = 0; c < 495; c++) { let mask = 0; for (let m = 0; m < 18; m++) if (sliceMove[c * 18 + m] === SLICE_GOAL) mask |= (1 << m); S0MASK[c] = mask; }
const ALLOW1 = new Uint32Array(7);
for (let lf = 0; lf < 7; lf++) { let mask = 0; for (const m of NEXT1[lf]) mask |= (1 << m); ALLOW1[lf] = mask; }
// Same idea for phase 2: per coordinate value, the set of phase-2 move
// slots (bitmask) that take it to 0, plus allowed-slot masks.
const C0MASK = new Uint32Array(40320), E0MASK = new Uint32Array(40320), SP0MASK = new Uint32Array(24);
for (let c = 0; c < 40320; c++) { let mask = 0; for (let s = 0; s < 10; s++) if (cornerMove[c * 10 + s] === 0) mask |= (1 << s); C0MASK[c] = mask; }
for (let c = 0; c < 40320; c++) { let mask = 0; for (let s = 0; s < 10; s++) if (edgeMove[c * 10 + s] === 0) mask |= (1 << s); E0MASK[c] = mask; }
for (let c = 0; c < 24; c++) { let mask = 0; for (let s = 0; s < 10; s++) if (slicePermMove[c * 10 + s] === 0) mask |= (1 << s); SP0MASK[c] = mask; }
const ALLOW2 = new Uint32Array(7);
for (let lf = 0; lf < 7; lf++) { let mask = 0; for (const s of NEXT2[lf]) mask |= (1 << s); ALLOW2[lf] = mask; }
// Row offsets for the slice x twist pruning table (the only non-power-of-two
// stride in the phase-1 heuristic index arithmetic).
const sliceRowTS = new Int32Array(495);
for (let sl = 0; sl < 495; sl++) sliceRowTS[sl] = sl * 2187;

// Phase 2 IDA*: find a solution of length <= depth. On success, path2 holds
// the moves and the return value is their count; -1 on failure or budget out.
function dfs2(cp, ep, sp, depth, lastFace, len) {
  if (cp === 0 && ep === 0 && sp === 0) return len;
  if (depth === 0) return -1;
  const base = sp * 40320;
  const hC = pruneCS[base + cp], hE = pruneES[base + ep];
  if ((hC > hE ? hC : hE) > depth) return -1;
  if (--p2Budget < 0 || --callNodes < 0) return -1;
  const cb = cp * 10, eb = ep * 10, sb = sp * 10;
  const moves = NEXT2[lastFace + 1], faces = NEXT2_FACE[lastFace + 1];
  if (depth === 1) {
    // Fringe fast path: a child finishes exactly when all three of its
    // coordinates are 0, i.e. when its slot is in all three goal masks.
    // Slots are tried in list order (ascending), as in the general loop,
    // and depth-0 calls consume no budget, so the accounting is unchanged.
    let gm = C0MASK[cp] & E0MASK[ep] & SP0MASK[sp] & ALLOW2[lastFace + 1];
    while (gm !== 0) {
      const bit = gm & -gm;
      const s = 31 - Math.clz32(bit);
      gm ^= bit;
      path2[len] = P2_MOVES[s];
      return len + 1;
    }
    return -1;
  }
  for (let i = 0; i < moves.length; i++) {
    const s = moves[i];
    path2[len] = P2_MOVES[s];
    const r = dfs2(cornerMove[cb + s], edgeMove[eb + s], slicePermMove[sb + s], depth - 1, faces[i], len + 1);
    if (r >= 0) return r;
    if (p2Budget < 0 || callNodes < 0) return -1;
  }
  return -1;
}

// Phase 1 enumeration state: the initial cube permutations of the state
// being solved, and a scratch pair rebuilt at each phase-1 leaf.
const initCP = new Array(8), initEP = new Array(12);
const curCP = new Array(8), curEP = new Array(12);
const tmpCP = new Array(8), tmpEP = new Array(12);
const permE8 = new Array(8), permS4 = new Array(4); // leaf scratch, reused
function applyPermMove(m) {
  const MC = MOVE_CP[m], ME = MOVE_EP[m];
  for (let i = 0; i < 8; i++) tmpCP[i] = curCP[MC[i]];
  for (let i = 0; i < 12; i++) tmpEP[i] = curEP[ME[i]];
  for (let i = 0; i < 8; i++) curCP[i] = tmpCP[i];
  for (let i = 0; i < 12; i++) curEP[i] = tmpEP[i];
}

let best = null;       // best solution so far (array of moves, merged)
let bestLen = 99;      // its length
let p1Budget = 0;      // node budget for the current phase-1 enumeration
let p2TotalBudget = 0; // total phase-2 nodes allowed in this enumeration
let callNodes = 0;     // hard node cap for the current solveState call
let leafCap = 120000;  // phase-2 node budget per phase-1 leaf
let nodePool = 150000000;
let dfs1Reverse = false; // deep-dive pass enumerates children in reverse move order // global search-node pool for the whole run
let nodesUsed = 0; // total search nodes consumed (debug accounting)

// Leaf processing: path1[0..len) reaches the phase-1 goal; rebuild the
// permutations for this leaf and try to finish with a bounded phase-2
// search within the remaining length allowance.
function processLeaf(len, lastFace) {
  for (let i = 0; i < 8; i++) curCP[i] = initCP[i];
  for (let i = 0; i < 12; i++) curEP[i] = initEP[i];
  for (let i = 0; i < len; i++) applyPermMove(path1[i]);
  for (let i = 0; i < 8; i++) permE8[i] = curEP[i];
  for (let i = 0; i < 4; i++) permS4[i] = curEP[8 + i] - 8;
  const cPerm = getPerm(curCP, 8), ePerm = getPerm(permE8, 8), sPerm = getPerm(permS4, 4);
  const lb2 = Math.max(pruneCS[sPerm * 40320 + cPerm], pruneES[sPerm * 40320 + ePerm]);
  const allowance = bestLen - 1 - len;
  if (lb2 <= allowance && p2TotalBudget > 0 && callNodes > 0) {
    // Iterative deepening on the phase-2 length, shortest first, under
    // one shared node budget for this leaf.
    p2Budget = Math.min(leafCap, p2TotalBudget);
    const budget0 = p2Budget;
    let r = -1;
    const limMax = Math.min(allowance, lb2 + 12);
    for (let lim = lb2; lim <= limMax; lim++) {
      r = dfs2(cPerm, ePerm, sPerm, lim, lastFace, 0);
      if (r >= 0 || p2Budget < 0) break;
    }
    p2TotalBudget -= (budget0 - Math.max(p2Budget, 0));
    if (r >= 0) {
      const sol = [];
      for (let i = 0; i < len; i++) sol.push(path1[i]);
      for (let i = 0; i < r; i++) sol.push(path2[i]);
      const merged = mergeMoves(sol);
      if (merged.length < bestLen) { best = merged; bestLen = merged.length; if (process.env.SOLVER_DEBUG) console.error('  leaf win total=' + merged.length + ' d1=' + len + ' p2=' + r + ' pool=' + nodePool); }
    }
  }
}

// Enumerate phase-1 paths of exactly `depth` moves reaching the phase-1
// goal; at each, try phase 2 within the remaining length allowance.
function dfs1(tw, fl, sl, depth, lastFace, len) {
  if (depth === 0) {
    if (tw === 0 && fl === 0 && sl === SLICE_GOAL) processLeaf(len, lastFace);
    return;
  }
  if (--p1Budget < 0 || --callNodes < 0) return;
  const sb = sl * 18, tb = tw * 18, fb = fl * 18;
  const li = lastFace + 1;
  const moves = dfs1Reverse ? NEXT1R[li] : NEXT1[li], faces = dfs1Reverse ? NEXT1R_FACE[li] : NEXT1_FACE[li];
  const dm1 = depth - 1, nMoves = moves.length;
  if (depth === 1) {
    // Fringe fast path: a child is a phase-1 leaf exactly when its three
    // coordinates are the goal values, i.e. when the move belongs to all
    // three goal masks and the allowed-move mask. Bits are consumed in
    // list order (ascending move index, or descending when the pass
    // enumerates in reverse), matching the general loop exactly; depth-0
    // calls consume no budget, so the accounting is unchanged, and the
    // bail-out check runs exactly when a leaf was processed.
    let gm = T0MASK[tw] & F0MASK[fl] & S0MASK[sl] & ALLOW1[li];
    if (dfs1Reverse) {
      while (gm !== 0) {
        const m = 31 - Math.clz32(gm);
        gm &= ~(1 << m);
        path1[len] = m;
        processLeaf(len + 1, (m / 3) | 0);
        if (p1Budget < 0 || callNodes < 0 || bestLen <= len + 1) return;
      }
    } else {
      while (gm !== 0) {
        const bit = gm & -gm;
        const m = 31 - Math.clz32(bit);
        gm ^= bit;
        path1[len] = m;
        processLeaf(len + 1, (m / 3) | 0);
        if (p1Budget < 0 || callNodes < 0 || bestLen <= len + 1) return;
      }
    }
    return;
  }
  for (let i = 0; i < nMoves; i++) {
    const m = moves[i];
    const ntw = twistMove[tb + m], nfl = flipMove[fb + m];
    // Strongest table first: when twist x flip already prunes, the slice
    // lookup and the other two pruning lookups are skipped entirely.
    let h = pruneTF[(ntw << 11) + nfl];
    if (h > dm1) continue;
    const nsl = sliceMove[sb + m];
    const hS = pruneTS[sliceRowTS[nsl] + ntw];
    if (hS > h) h = hS;
    if (h > dm1) continue;
    const hF = pruneFS[(nsl << 11) + nfl];
    if (hF > h) h = hF;
    if (h > dm1) continue;
    path1[len] = m;
    dfs1(ntw, nfl, nsl, dm1, faces[i], len + 1);
    if (p1Budget < 0 || callNodes < 0 || bestLen <= len + 1) return;
  }
}

function mergeMoves(moves) {
  const out = [];
  for (const m of moves) {
    const face = (m / 3) | 0, pow = (m % 3) + 1;
    if (out.length && ((out[out.length - 1] / 3) | 0) === face) {
      const prev = out.pop();
      const q = (((prev % 3) + 1) + pow) % 4;
      if (q !== 0) out.push(face * 3 + (q - 1));
    } else out.push(m);
  }
  return out;
}

// Search one cube state (one orientation) for a solution shorter than
// initBestLen (99 = none known yet). Budgets are drawn from the global node
// pool. Returns the best solution found in this orientation's frame, or null
// if none shorter than initBestLen turned up.
function solveState(cube, p1Cap, p2Cap, leafCapVal, initBestLen, callCap, d1Max, targetLen) {
  const usedAtEntry = nodesUsed;
  callNodes = callCap;
  const tw = getTwist(cube.co), fl = getFlip(cube.eo), sl = getSlice(cube.ep);
  const lb1 = Math.max(pruneTS[sl * 2187 + tw], pruneFS[sl * 2048 + fl], pruneTF[tw * 2048 + fl]);
  best = null; bestLen = initBestLen;
  leafCap = leafCapVal;
  for (let i = 0; i < 8; i++) initCP[i] = cube.cp[i];
  for (let i = 0; i < 12; i++) initEP[i] = cube.ep[i];

  for (let d1 = lb1; d1 <= d1Max; d1++) {
    if (d1 >= bestLen || nodePool <= 0) break;
    if (bestLen <= targetLen) break; // good enough for this pass: stop spending
    if (nodesUsed - usedAtEntry >= callCap) break; // per-attempt node cap
    p1Budget = Math.min(p1Cap, nodePool);
    p2TotalBudget = Math.min(p2Cap, nodePool);
    const p1Before = p1Budget, p2Before = p2TotalBudget;
    dfs1(tw, fl, sl, d1, -1, 0);
    const used = (p1Before - Math.max(p1Budget, 0)) + (p2Before - p2TotalBudget);
    nodePool -= used; nodesUsed += used;
    if (bestLen <= lb1) break; // cannot do better than the phase-1 bound
  }
  if (process.env.SOLVER_DEBUG) console.error('solveState init=' + initBestLen + ' lb1=' + lb1 + ' -> ' + (best === null ? 'null' : best.length) + ' nodes=' + (nodesUsed - usedAtEntry) + ' pool=' + nodePool);
  return best;
}

const FACE_NAME = 'URFDLB';
function moveName(m) {
  const face = FACE_NAME[(m / 3) | 0], pow = m % 3;
  return pow === 0 ? face : pow === 1 ? face + '2' : face + "'";
}

// ---------------------------------------------------------------------------
// Whole-cube reorientations. The two-phase algorithm is tied to one axis
// (the U/D slice); solving the cube physically rotated so that another axis
// plays that role often finds shorter solutions. A rotation is built from
// each facelet's 3D position and outward normal on the net in cube.mjs's
// header. If R rotates the cube, a solution M' of the rotated cube maps back
// to R^-1 M' R, which sends each face turn to the turn of one face, with the
// same power (proper rotations preserve handedness).
// ---------------------------------------------------------------------------
const FACE_NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]]; // U R F D L B
function faceletCoords() {
  const arr = [];
  const push = (p, n) => arr.push({ p, n });
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([c - 1, 1, r - 1], [0, 1, 0]);   // U
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([1, 1 - r, 1 - c], [1, 0, 0]);   // R
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([c - 1, 1 - r, 1], [0, 0, 1]);   // F
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([c - 1, -1, 1 - r], [0, -1, 0]); // D
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([-1, 1 - r, c - 1], [-1, 0, 0]); // L
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([1 - c, 1 - r, -1], [0, 0, -1]); // B
  return arr;
}
function buildRotation(rot, inv) {
  const coords = faceletCoords();
  const keyOf = (p, n) => p.join(',') + '|' + n.join(',');
  const indexByKey = new Map();
  coords.forEach((c, i) => indexByKey.set(keyOf(c.p, c.n), i));
  const perm = new Array(54); // rotated string: out[j] = in[perm[j]]
  coords.forEach((c, i) => {
    const j = indexByKey.get(keyOf(rot(c.p), rot(c.n)));
    perm[j] = i;
  });
  // backMap[rotated face] = original face: the original face whose normal n
  // satisfies rot(n) = the rotated face's normal.
  const backMap = new Array(6);
  for (let f = 0; f < 6; f++) {
    const target = FACE_NORMALS[f].join(',');
    for (let g = 0; g < 6; g++) if (rot(FACE_NORMALS[g]).join(',') === target) backMap[f] = g;
  }
  return { perm, backMap, inv };
}
const ROT_ID = { perm: Array.from({ length: 54 }, (_, i) => i), backMap: [0, 1, 2, 3, 4, 5] };
const ROT_X = buildRotation((v) => [v[0], -v[2], v[1]], (v) => [v[0], v[2], -v[1]]); // new U/D = old F/B
const ROT_Z = buildRotation((v) => [-v[1], v[0], v[2]], (v) => [v[1], -v[0], v[2]]); // new U/D = old L/R

// The inverse of a cubie cube: solving it and inverting the move sequence
// gives a solution of the original, often of a different (shorter) length.
function invertCube(cube) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[cube.cp[i]] = i; co[cube.cp[i]] = (3 - cube.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[cube.ep[i]] = i; eo[cube.ep[i]] = cube.eo[i]; }
  return { cp, co, ep, eo };
}

// Search frames for one cube: each of the three axes, both as drawn and
// inverted, ordered by their phase-1 lower bound (most promising first;
// ties keep the fixed construction order, so the order is deterministic).
function buildFrames(facelets) {
  const frames = [];
  for (const rot of [ROT_ID, ROT_X, ROT_Z]) {
    let cube;
    if (rot === ROT_ID) cube = fromFacelets(facelets);
    else {
      const chars = new Array(54);
      for (let j = 0; j < 54; j++) chars[j] = facelets[rot.perm[j]];
      cube = fromFacelets(chars.join(''));
    }
    for (const invFlag of [false, true]) {
      const c = invFlag ? invertCube(cube) : cube;
      const tw = getTwist(c.co), fl = getFlip(c.eo), sl = getSlice(c.ep);
      const lb1 = Math.max(pruneTS[sl * 2187 + tw], pruneFS[sl * 2048 + fl], pruneTF[tw * 2048 + fl]);
      frames.push({ rot, invFlag, cube: c, lb1, ord: frames.length });
    }
  }
  frames.sort((a, b) => (a.lb1 - b.lb1) || (a.ord - b.ord));
  return frames;
}

// Map a solution found in a frame back to the original cube's frame.
function mapBack(frame, sol) {
  let mapped = sol;
  if (frame.invFlag) {
    mapped = new Array(sol.length);
    for (let i = 0; i < sol.length; i++) mapped[i] = MOVE_INV[sol[sol.length - 1 - i]];
  }
  if (frame.rot !== ROT_ID) mapped = mapped.map((m) => frame.rot.backMap[(m / 3) | 0] * 3 + (m % 3));
  return mergeMoves(mapped);
}

// Search passes over the whole set: a quick pass gives every cube a decent
// solution first, later passes spend the remaining node pool only on cubes
// still above their pass threshold. All limits are node counters.
const PASSES = process.env.SOLVER_PASSES ? JSON.parse(process.env.SOLVER_PASSES) : [
  { p1: 250000, p2: 500000, leaf: 40000, frames: 6, skipIf: 15, enough: 16, callCap: 1200000, d1Max: 12 },
  { p1: 700000, p2: 1400000, leaf: 80000, frames: 6, skipIf: 16, enough: 16, callCap: 3000000, d1Max: 12, reserve: 120000000 },
  { p1: 5000000, p2: 5000000, leaf: 250000, frames: 1, skipIf: 16, enough: 15, callCap: 7000000, d1Max: 14, frameFilter: 'ord1', rev: true },
  { p1: 65000000, p2: 65000000, leaf: 300000, frames: 1, skipIf: 19, enough: 15, callCap: 20000000, d1Max: 15, frameFilter: 'ord0', rev: true },
  { p1: 30000000, p2: 30000000, leaf: 300000, frames: 1, skipIf: 17, enough: 15, callCap: 45000000, d1Max: 15, frameFilter: 'ord1', rev: true, order: 'asc' },
  { p1: 5000000, p2: 5000000, leaf: 250000, frames: 1, skipIf: 17, enough: 15, callCap: 9000000, d1Max: 14, frameFilter: 'ord0', rev: true },
];
if (process.env.SOLVER_POOL) nodePool = parseInt(process.env.SOLVER_POOL, 10);

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const jobs = [];
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  jobs.push({ id, frames: buildFrames(facelets), bestMoves: null });
}
for (let pi = 0; pi < PASSES.length; pi++) {
  const cfg = PASSES[pi];
  jobs.sort((a, b) => {
    const la = a.bestMoves === null ? 99 : a.bestMoves.length;
    const lb = b.bestMoves === null ? 99 : b.bestMoves.length;
    if (lb !== la) return cfg.order === 'asc' ? la - lb : lb - la;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  for (const job of jobs) {
    const curLen = job.bestMoves === null ? 99 : job.bestMoves.length;
    if (curLen <= cfg.skipIf) continue;
    if (nodePool <= 0 && job.bestMoves !== null) continue;
    let frameList = job.frames;
    if (cfg.frameFilter === 'id') frameList = job.frames.filter((fr) => fr.rot === ROT_ID);
    else if (typeof cfg.frameFilter === 'string' && cfg.frameFilter.startsWith('ord')) frameList = job.frames.filter((fr) => fr.ord === parseInt(cfg.frameFilter.slice(3), 10));
    const n = Math.min(cfg.frames, frameList.length);
    for (let f = 0; f < n; f++) {
      if (nodePool <= 0 && !(job.bestMoves === null && f === 0)) break;
      if (cfg.reserve !== undefined && nodePool < cfg.reserve && job.bestMoves !== null) break;
      const fr = frameList[f];
      if (process.env.SOLVER_DEBUG) console.error('attempt pass=' + pi + ' job=' + job.id + ' frameOrd=' + fr.ord + ' inv=' + fr.invFlag + ' lb1=' + fr.lb1);
      dfs1Reverse = cfg.rev === true;
      const sol = solveState(fr.cube, cfg.p1, cfg.p2, cfg.leaf, job.bestMoves === null ? 99 : job.bestMoves.length, cfg.callCap, cfg.d1Max, cfg.enough);
      dfs1Reverse = false;
      if (sol !== null) {
        const mapped = mapBack(fr, sol);
        if (job.bestMoves === null || mapped.length < job.bestMoves.length) job.bestMoves = mapped;
      }
      if (job.bestMoves !== null && job.bestMoves.length <= cfg.enough) break;
    }
  }
}
// Fallback (never expected to run): any cube still without a solution gets
// one dedicated strong attempt per frame, identity frame first, until a
// solution turns up. Bounded by the per-attempt node cap.
for (const job of jobs) {
  if (job.bestMoves !== null) continue;
  const framesByOrd = [...job.frames].sort((a, b) => a.ord - b.ord);
  for (const fr of framesByOrd) {
    if (nodePool < 8000000) nodePool = 8000000; // the fallback has its own reserve
    const sol = solveState(fr.cube, 1000000, 2000000, 150000, 99, 8000000, 12, 99);
    if (sol !== null) { job.bestMoves = mapBack(fr, sol); break; }
  }
}
if (process.env.SOLVER_DEBUG) console.error('pool left:', nodePool, 'nodes used:', nodesUsed);
for (const job of jobs) {
  const sol = job.bestMoves ?? [];
  mkdirSync(join(O, job.id), { recursive: true });
  writeFileSync(join(O, job.id, 'solution.txt'), sol.map(moveName).join(' ') + '\n');
}
