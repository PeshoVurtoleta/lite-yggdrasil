// test/fixtures/bytecode-budget/hot-driver.mjs -- the hot-path driver of the hot-body bytecode budget (LiteUtils U1,
// R-LU5; .handoff/liteutils/SPEC-u1.md TASK 4). Staged by the test beside ONE build of the engine, copied as
// ./Yggdrasil.js (the live file, or the frozen RED fixture test/fixtures/Yggdrasil-92e67fa0.js), then run by
// @zakkster/lite-utils bytecode-budget.sh (cwd = its own directory). V8 prints a function's bytecode only once it is
// compiled, so every public hot entry is CALLED here: it replays the calls of test/torture-alloc.mjs sections (1) Smi
// lanes and (2) big lanes (seekIndex / seekSum + next, getMeasure, entityAt, the dims = 4 positional insertAt +
// removeAt pair; setMeasure, sumBefore, total, indexAtSum, seekSum, offset, measure, seekIndex, next, splitAt +
// append, removeAt on a refilled dims = 1 arena, insertAt + removeAt at dims 1..4), through one shared loop as
// test/torture-meter.mjs drive(step, ops) does, long enough that TurboFan compiles every step: its
// `--trace-turbo-inlining` census holds the torture-alloc census (TASK 0d).
// Every function of this file is named drv*, so no driver name equals an engine name. Results land in typed-array
// slots; nothing is printed and the exit status is 0 (a throw exits non-zero: the script reads NO-VERDICT).
// Not a timed lane. Test fixture only, never shipped. ASCII only.
//
// MIT (c) Zahary Shinikchiev <shinikchiev@yahoo.com>
import { SumSequence } from './Yggdrasil.js';

const DRV_OPS = 200000;
const DRV_BIG_OPS = 1 << 16;
const DRV_LIVE = 4096;
const DRV_MASK = 4095;
const DRV_TWO30 = 1073741824;
const DRV_TWO40 = 1099511627776;
const DRV_TWO38 = 274877906944;
const DRV_RM_LIVE = 1 << 14;

const DRV_OUT = new Float64Array(4);
const DRV_IOUT = new Int32Array(4);
const DRV_RNG = new Int32Array([0x2545F491]);
const DRV_IX = new Int32Array(DRV_LIVE);
const DRV_BIX = new Int32Array(DRV_LIVE);
const DRV_BM = new Float64Array(DRV_LIVE);
const DRV_BY = new Float64Array(DRV_LIVE);
const DRV_RM = new Float64Array(DRV_RM_LIVE);
const DRV_YS = new Int32Array(DRV_LIVE);

function drvU01() {
  DRV_RNG[0] = (Math.imul(DRV_RNG[0], 1664525) + 1013904223) | 0;
  return (DRV_RNG[0] >>> 0) / 4294967296;
}

function drvTables() {
  for (let k = 0; k < DRV_LIVE; k++) {
    DRV_IX[k] = (k * 7919) % 3900;
    DRV_BIX[k] = (k * 7919) % DRV_LIVE;
    DRV_BM[k] = DRV_TWO30 + Math.floor(drvU01() * (DRV_TWO40 - DRV_TWO30));
    DRV_BY[k] = DRV_TWO30 + Math.floor(drvU01() * (DRV_LIVE - 1) * DRV_TWO30) + 0.5;
  }
  for (let k = 0; k < DRV_RM_LIVE; k++) DRV_RM[k] = DRV_TWO30 + Math.floor(drvU01() * (DRV_TWO38 - DRV_TWO30));
}

// One shared loop for every lane: its call site sees every step, so it inlines none of them, and each step is
// optimised on its own with the engine entry it calls inlined into it (`Inlining <entry> into <step>`).
function drvRun(step, ops) {
  for (let k = 0; k < ops; k++) step(k);
}

// (1) Smi lanes: dims 4, 4000 elements with Smi measures.
function drvSmi() {
  const [v] = SumSequence.arena(8192, { leafSize: 16, dims: 4 }, 1);
  for (let j = 0; j < 4000; j++) v.insertAt(j, j, j % 7, j % 3, j % 5, 1);
  const c = v.cursor();
  const t = v.total(0);
  for (let k = 0; k < DRV_LIVE; k++) DRV_YS[k] = (k * 104729) % (t - 200);
  const drvSmiSeekIndex = (k) => {
    c.seekIndex(DRV_IX[k & DRV_MASK]);
    for (let j = 0; j < 50; j++) c.next();
  };
  const drvSmiSeekSum = (k) => {
    c.seekSum(0, DRV_YS[k & DRV_MASK]);
    for (let j = 0; j < 50; j++) c.next();
  };
  const drvSmiGetMeasure = (k) => { DRV_OUT[0] = v.getMeasure(DRV_IX[k & DRV_MASK], k & 3); };
  const drvSmiEntityAt = (k) => { DRV_IOUT[0] = v.entityAt(DRV_IX[k & DRV_MASK]); };
  const drvSmiInsRm = (k) => {
    const i = DRV_IX[k & DRV_MASK];
    v.insertAt(i, k & 0xFFFF, k & 7, k & 3, 5, 9);
    v.removeAt(i);
  };
  drvRun(drvSmiSeekIndex, DRV_OPS);
  drvRun(drvSmiSeekSum, DRV_OPS);
  drvRun(drvSmiGetMeasure, DRV_OPS);
  drvRun(drvSmiEntityAt, DRV_OPS);
  drvRun(drvSmiInsRm, DRV_OPS);
}

// Big views [v, w] at dims: v holds DRV_LIVE elements with measures from DRV_BM; w is empty (splitAt's out).
function drvBigViews(dims) {
  const vs = SumSequence.arena(8192, { leafSize: 16, dims }, 2);
  const v = vs[0];
  for (let j = 0; j < DRV_LIVE; j++) {
    const a = DRV_BM[j];
    const b = DRV_BM[(j + 1) & DRV_MASK];
    const c = DRV_BM[(j + 2) & DRV_MASK];
    const d = DRV_BM[(j + 3) & DRV_MASK];
    if (dims === 1) v.insertAt(j, j, a);
    else if (dims === 2) v.insertAt(j, j, a, b);
    else if (dims === 3) v.insertAt(j, j, a, b, c);
    else v.insertAt(j, j, a, b, c, d);
  }
  return vs;
}

// (2) big lanes: measures in [2^30, 2^40], y with a .5 fraction.
function drvBig() {
  const [v, w] = drvBigViews(2);
  const c = v.cursor();
  const drvBigSetMeasure = (k) => { v.setMeasure(DRV_BIX[k & DRV_MASK], k & 1, DRV_BM[(k + 7) & DRV_MASK]); };
  const drvBigGetMeasure = (k) => { DRV_OUT[0] = v.getMeasure(DRV_BIX[k & DRV_MASK], k & 1); };
  const drvBigSumBefore = (k) => { DRV_OUT[0] = v.sumBefore(k & 1, DRV_BIX[k & DRV_MASK]); };
  const drvBigTotal = (k) => { DRV_OUT[0] = v.total(k & 1); };
  const drvBigIndexAtSum = (k) => { DRV_IOUT[0] = v.indexAtSum(k & 1, DRV_BY[k & DRV_MASK]); };
  const drvBigSeekSum = (k) => { DRV_IOUT[0] = c.seekSum(k & 1, DRV_BY[k & DRV_MASK]) ? 1 : 0; };
  const drvBigOffset = (k) => { DRV_OUT[0] = c.offset(k & 1); };
  const drvBigMeasure = (k) => { DRV_OUT[0] = c.measure(k & 1); };
  const drvBigEntityAt = (k) => { DRV_IOUT[0] = v.entityAt(DRV_BIX[k & DRV_MASK]); };
  const drvBigSeekIndex = (k) => { DRV_IOUT[0] = c.seekIndex(DRV_BIX[k & DRV_MASK]) ? 1 : 0; };
  const drvBigNext = (k) => { if (!c.next()) c.seekIndex(0); };
  const drvBigSplitAppend = (k) => {
    v.splitAt(DRV_BIX[k & DRV_MASK], w);
    v.append(w);
  };
  drvRun(drvBigSetMeasure, DRV_BIG_OPS);
  drvRun(drvBigGetMeasure, DRV_BIG_OPS);
  drvRun(drvBigSumBefore, DRV_BIG_OPS);
  drvRun(drvBigTotal, DRV_BIG_OPS);
  drvRun(drvBigIndexAtSum, DRV_BIG_OPS);
  drvRun(drvBigSeekSum, DRV_BIG_OPS);
  c.seekIndex(17);
  drvRun(drvBigOffset, DRV_BIG_OPS);
  drvRun(drvBigMeasure, DRV_BIG_OPS);
  drvRun(drvBigEntityAt, DRV_BIG_OPS);
  drvRun(drvBigSeekIndex, DRV_BIG_OPS);
  c.seekIndex(0);
  drvRun(drvBigNext, DRV_BIG_OPS);
  drvRun(drvBigSplitAppend, DRV_BIG_OPS);
  const [rm] = SumSequence.arena(DRV_RM_LIVE + 64, { leafSize: 16, dims: 1 }, 1);
  const drvBigRemoveAt = (k) => { rm.removeAt((k * 7919) % (DRV_RM_LIVE - k)); };
  for (let r = 0; r < 4; r++) {
    rm.clear();
    for (let j = 0; j < DRV_RM_LIVE; j++) rm.insertAt(j, j, DRV_RM[j]);
    drvRun(drvBigRemoveAt, DRV_RM_LIVE);
  }
}

// insertAt + removeAt at dims 1..4 (one view per dims, as torture-alloc).
function drvInsRm() {
  const [v1] = drvBigViews(1);
  const [v2] = drvBigViews(2);
  const [v3] = drvBigViews(3);
  const [v4] = drvBigViews(4);
  const drvInsRm1 = (k) => {
    const i = DRV_BIX[k & DRV_MASK];
    v1.insertAt(i, k & 0xFFFF, DRV_BM[(k + 11) & DRV_MASK]);
    v1.removeAt(i);
  };
  const drvInsRm2 = (k) => {
    const i = DRV_BIX[k & DRV_MASK];
    v2.insertAt(i, k & 0xFFFF, DRV_BM[(k + 11) & DRV_MASK], DRV_BM[(k + 12) & DRV_MASK]);
    v2.removeAt(i);
  };
  const drvInsRm3 = (k) => {
    const i = DRV_BIX[k & DRV_MASK];
    v3.insertAt(i, k & 0xFFFF, DRV_BM[(k + 11) & DRV_MASK], DRV_BM[(k + 12) & DRV_MASK], DRV_BM[(k + 13) & DRV_MASK]);
    v3.removeAt(i);
  };
  const drvInsRm4 = (k) => {
    const i = DRV_BIX[k & DRV_MASK];
    v4.insertAt(i, k & 0xFFFF, DRV_BM[(k + 11) & DRV_MASK], DRV_BM[(k + 12) & DRV_MASK], DRV_BM[(k + 13) & DRV_MASK],
      DRV_BM[(k + 14) & DRV_MASK]);
    v4.removeAt(i);
  };
  drvRun(drvInsRm1, DRV_BIG_OPS);
  drvRun(drvInsRm2, DRV_BIG_OPS);
  drvRun(drvInsRm3, DRV_BIG_OPS);
  drvRun(drvInsRm4, DRV_BIG_OPS);
}

drvTables();
drvSmi();
drvBig();
drvInsRm();
