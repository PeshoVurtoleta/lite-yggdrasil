# Changelog

All notable changes to `@zakkster/lite-yggdrasil` are documented here. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- README: "How an operation runs", three Mermaid diagrams (positional ops with the finger test and the cold
  split / repair paths; append, splitAt, the seeks and the cursor; the arena and view storage), checked against the
  engine source.
- GitHub Actions CI: .github/workflows/ci.yml runs npm test and npm run test:types on every push and pull request
  (node 22, 24 and 26 on ubuntu-latest and macos-latest, plus node 26.8.2 on each OS), and
  .github/workflows/nightly.yml runs the full npm run verify every night (node 26 and 22 on both OSes; 26 resolves to
  the newest 26.x release). Both install the declared devDependency ranges with npm install (lite-utils pinned exact at
  1.5.0; no lockfile, no cache) and record the versions they tested with npm ls --depth=0. Deterministic gates only; no
  timing or statistical claim is gated in CI. Neither workflow had run on GitHub when it was committed.
- CI on node 22: the allocation-meter lane rows and must-fail control rows of the four alloc-child tests are printed
  as REPORTED instead of asserted on node < 24 (the meter is uncalibrated there); node 24 and later assert every row
  unchanged. EditorFeed's A5 lanes run in one child per BlockedArray variant.
- LiteUtils integration (dev tooling, not shipped; files[] unchanged): devDependency "@zakkster/lite-utils" pinned exact
  at 1.5.0; test/tools/lite-utils-run.mjs finds it only at <root>/node_modules/@zakkster/lite-utils, checks name and
  exact version, runs its bash scripts and exits 2 with VERDICT NO-VERDICT on any unverified state (npm scripts
  bytecode-budget, inline-budget-diff, import-audit go through it). Four DETERMINISTIC test files: LiteUtilsPin (exact
  dev-only pin, installed name + version, sha256 + byte length of the three wired scripts), LiteUtilsRun (runner
  fail-closed rows), LiteUtilsSelfTest (the three tools' --self-test through the runner, inlining-budget-diff
  fail-closed rows, import-audit CLEAN on Yggdrasil.js), HotBodyBudget (every census inlinee, the Yggdrasil.js
  function X of an "Inlining X into Y" line, stays <= 460 B bytecode, pinned on node v26.8.2, RED on the historical
  build test/fixtures/Yggdrasil-92e67fa0.js; the five public hot entries over 460 B that are never an inlinee --
  seekIndex, seekSum, insertAt, removeAt, setMeasure -- get exact-length PIN rows instead of a <= 460 row). Real
  inlining-budget-diff runs stay STATISTICAL (quiet lock), never in npm test. ci.yml and nightly.yml run a
  "lite-utils self-tests" step on every leg.
- Benchmark tooling (repo tooling, not shipped): a twin A/A control that reads non-TIE on the crossover phase at a
  (scenario, n) now re-measures that whole group once (K fresh interleaved passes, after the K passes and before the
  drift sentinel) and the re-measure replaces the group's cells; the run is CONCLUSIVE only if every re-measured twin
  reads TIE (R-BA57). results.json gains a top-level `remeasure` record, validated on new-format files (R-BA58);
  report.html gains a "twin re-measure" section and the README provenance names each re-measured group (R-BA59); a
  re-measure cell failure fails the run (R-BA60). A missing twin is never re-measured; BAND 0.95 and min-of-K are
  unchanged.
- README Benchmarks: the section now carries measured numbers from run of record #7 (commit e9fcf9c, 2026-11-07
  22:03:15Z -> 23:36:56Z, node v26.8.2, Apple M4 Pro x12 darwin arm64, K = 5, 358 cells; QUIET start, load1 1.14 vs
  baseline 2.21, quiet-lock run --strict exit 0; CONCLUSIVE: twin A/A non-TIE 0 / 57, no group re-measured, drift
  sentinel 1.7%). Its 60 s load trace crossed the R-BA53 line in 1 of 94 samples (load1 3.67 at 23:04:17Z,
  unattributed), so it is published on replication (R-BA64): runs #2 (8e27490) and #4 (8d0113f), same Yggdrasil.js
  e0618227 and chunkcap.json f79b43a6, agree with it on all 28 crossover rows and on BA-16 (= PAUSE, R-BA49). Run #8
  (ac6b4cf, CONCLUSIVE) crossed 6 of 94 samples (peak load1 4.09), attributed to interactive desktop use; archived,
  not committed. Every time in the README is REPORTED (one host's run; gates nothing). README "Not a benchmarked
  package" is now "Not a speed promise".
- Benchmark tooling (repo tooling, not shipped): benchmark/Trace.mjs writes the committed benchmark/trace.json from a
  run's 60 s load trace (`node benchmark/Trace.mjs <load> <baseline> <benchPid>`); benchmark/Readme.mjs reads it and
  adds the R-BA53 trace verdict and the replication note to the provenance line (R-BA65); without trace.json the
  section is byte-identical. test/Trace.test.mjs adds 32 tests.

## [0.1.1] - 2026-10-27

### Fixed

- The cursor class was constructible through `v.cursor().constructor`. It now throws
  `TypeError 'lite-yggdrasil: SumCursor is not constructible'` with any arguments; only the engine creates cursors.
  (audit AF3, R-A7)
- The 16 `index` / `dim` upper-bound guards are written NaN-closed (`!(i <= n)`, `!(i < n)`, `!(d < dims)`). Same throw text; hardening only,
  no behavior change on a reachable input. (audit AF3, R-A9)
- `readCounters` on a fake or short `out` (`Object.create(Int32Array.prototype)`, an `Int32Array(4)` with an own
  `length` of 12) threw a `TypeError` or an untokened `RangeError 'offset is out of bounds'`; it now throws
  `RangeError 'counters'`, and an own `length` valueOf is never called. (audit AF3, R-A8)

### Changed

- `readCounters(out)` checks `out` through the `%TypedArray%` toStringTag getter (must be `'Int32Array'`) and its
  true length (internal slot) `>= 12`, both cached at module load, so the checks run no user code; otherwise
  `RangeError 'counters'`. (audit AF3, R-A8, R-A11)
- `readCounters` accepts an `Int32Array` from another realm (vm / iframe); 0.1.0 rejected it. (audit AF3, R-A8)
- `readCounters` ignores an own `length` property on `out`: a genuine `Int32Array(12)` with an own NaN `length`
  now copies instead of throwing. (audit AF3, R-A8)
- `readCounters` on a genuine `Int32Array` whose prototype was swapped (null / `Object.prototype`) throws
  `TypeError 'out.set is not a function'` (0.1.0: `RangeError 'counters'`); the copy still calls `out.set`.
  (audit AF3, R-A11)

## [0.1.0] - 2026-10-27

The first engine release. Nothing was published before it; the unpublished 0.0.0 scaffold exported only
`VERSION`.

### Added

- `SumSequence`: a fixed-capacity mutable ordered sequence with 1 to 4 integer measures per element and a cached
  subtree sum per dimension. `insertAt`, `removeAt`, `setMeasure`, `getMeasure`, `entityAt`, `total`,
  `indexAtSum`, `sumBefore`, `clear` and the `length` / `capacity` / `available` getters. (rungs 2..8)
- `SumSequence.arena(capacity, options, count)`: up to 4096 views sharing one arena, and `splitAt(i, out)` /
  `append(other)` to move a range between views. (rungs 5..7)
- A finger on the last touched leaf: positional ops that land in it skip the descent. (rung 8)
- A reusable cursor per view: `cursor()`, `seekIndex`, `seekSum`, `next`, `valid` / `index` / `entity`,
  `offset(d)` / `measure(d)`. (rungs 9, 10)
- Exact operation counters: `SumSequence.COUNTERS`, `readCounters(out)`, `resetCounters()`.
- A byte cap: the constructor rejects an arena whose typed arrays would total more than 2^32 bytes with
  `RangeError 'capacity'`, before allocating anything. (byte-cap unit)
- Fail-closed validation: every argument error is a `RangeError` whose message starts with a token (`index`, `dim`,
  `entity`, `measure`, `extra`, `capacity`, `headroom`, `seek`, `options`, `dims`, `count`, `operand`, `counters`,
  `pool`).
- TypeScript declarations (`Yggdrasil.d.ts`) for the whole surface, and a rewritten README and `llms.txt`.
- Tests (repo only): 838 `node:test` cases, a type test, exhaustive engine lanes (`npm run test:lanes`) and a
  torture gate (`npm run torture`: retention, allocation lanes with must-fail controls, a JIT nil-guard check),
  chained as `npm run verify`. (G-B2, G2)

### Changed

- `SumSequence.COUNTERS` is now a read-only binding (non-writable, non-configurable; the object was already
  frozen). In strict code, including every ES module, assigning to `SumSequence.COUNTERS` now throws `TypeError`;
  in sloppy-mode code the assignment is silently ignored. (audit AF2)

### Fixed

- `clear()` checks the view's internal state before it writes and throws a plain `Error` (`lite-yggdrasil:
  clear() corrupt view: ...`) when `_len` or the root is corrupt, instead of looping forever; a bad child ref or a
  cycle found mid-walk throws after partial frees (the arena is not trusted after it), and a ref naming another
  view's node is not detected. (audit AF)
- The headroom, capacity, `dims` and `count` guards are written so a NaN takes the throw branch (fail closed),
  including a NaN cached total on a damaged view. (audit AF)
- `readCounters` with a NaN `out.length` throws `RangeError 'counters'`. (audit AF2)
- `getMeasure` now fits under V8's inlining limit, so a big-value read no longer boxes a double on the gated
  lane; the cursor's `offset(d)` / `measure(d)` no longer box on an invalid cursor. (audit AF2)
- Every counter write uses the documented wrap-to-int32 form `(n + x) | 0`; values are unchanged below 2^31. (audit AF)
- Views dropped from a `SumSequence.arena()` can be garbage-collected: the shared arena no longer holds a list of
  its views. (audit AF)

### Known limits

- `insertAt` on values beyond 2^30 may allocate up to `16 * dims + 1` bytes per call (one boxed double per
  measure argument); values below 2^30 allocate nothing on the gated lane. See the README, "Zero-GC design notes".
- The allocation gates are measured on Node v26.8.2 only. No timing claims are made. Benchmarks are PENDING.
