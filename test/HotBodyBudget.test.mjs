// test/HotBodyBudget.test.mjs -- LiteUtils U1 B3 (SPEC-u1 TASK 7, ASSERTION A3, ruling R-LU6): the DETERMINISTIC hot-body
// bytecode gate. Written FROM THE SPEC / census (u1/census.md, node v26.8.2 at 98cd9ed), not from this run's output.
//
// R-LU6: a public hot entry over 460 B on v26.8.2 that is never the inlinee of a census line gets an exact-length PIN
// row on v26.8.2 and a REPORTED line elsewhere, not a <= 460 gate; every census inlinee and every public hot entry
// <= 460 is gated. So: 22 names are gated (<= 460) and pinned exactly; the 5 hosts (seekIndex, seekSum, insertAt,
// removeAt, setMeasure) are exact-length PIN rows only, never a <= 460 row.
//
// Rows tagged [PIN v26.8.2] run only on node v26.8.2 (the calibration version; a length is a property of one node
// binary and one source text) and skip with a stated reason elsewhere; off v26.8.2 every length is printed as a
// `# REPORTED` line, not asserted. The two LEG rows (the v8 default of --max-inlined-bytecode-size is 460; ci.yml's
// matrix carries node 26.8.2 on BOTH ubuntu-latest and macos-latest) run on EVERY leg with no version skip: they are
// what keep the v26.8.2 skip from being fail-open (a node that changed the 460 cap, or a matrix that dropped a
// 26.8.2 leg, fails loudly). Each has a teeth row: its parser is fed a canned bad input and must reject it.
//
// Engine under test: ../Yggdrasil.js, or the absolute path in env YG_ENGINE (the revert check, as AuditFixes2).
// RED reference: test/fixtures/Yggdrasil-92e67fa0.js (git show 4e92b863:Yggdrasil.js; getMeasure 464), sha256/8 pinned.
// Tooling: @zakkster/lite-utils bytecode-budget.sh via test/tools/lite-utils.mjs (the pin test pins its bytes).
// POSIX only (the script is bash). Never reads .handoff/ (CI is a fresh clone): the census is hard-coded below.
//
// MIT (c) Zahary Shinikchiev <shinikchiev@yahoo.com>
// ASCII only.

import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liteUtilsScript, liteUtilsNodeSkip } from './tools/lite-utils.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DRIVER = fileURLToPath(new URL('./fixtures/bytecode-budget/hot-driver.mjs', import.meta.url));
const FIXTURE_PATH = fileURLToPath(new URL('./fixtures/Yggdrasil-92e67fa0.js', import.meta.url));
const CI_YML = fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url));
const ENGINE_PATH = process.env.YG_ENGINE ? resolve(process.env.YG_ENGINE) : fileURLToPath(new URL('../Yggdrasil.js', import.meta.url));

const CAP = 460;
if (process.env.YG_ENGINE) console.log('# engine ' + ENGINE_PATH);
const PIN_KEY = 'v26.8.2';
const PINNED = process.version === PIN_KEY;
const SPAWN = { encoding: 'utf8', timeout: 300000, killSignal: 'SIGKILL', maxBuffer: 1 << 26 };

// The census (u1/census.md, bb-list.txt, in the list's order): 22 gated names then the 5 hosts.
const CENSUS = ['_cross', 'entityAt', 'getMeasure', 'indexAtSum', 'measure', 'next', 'offset', 'sumBefore', 'total', 'ygAllocInt',
    'ygAllocLeaf', 'ygFreeInt', 'ygFreeLeaf', 'ygHeadroomIns', 'ygHome', 'ygMove', 'ygPullC', 'ygPullW', 'ygRecount', 'ygSeamJoin',
    'ygSlots', 'ygSplitSeam', 'seekIndex', 'seekSum', 'insertAt', 'removeAt', 'setMeasure'];
const GATED = CENSUS.slice(0, 22);
const HOSTS = CENSUS.slice(22);
// Exact lengths on v26.8.2 at 98cd9ed (census.md). Hosts are > 460 and never an inlinee: PIN only.
const LENGTHS = {
    _cross: 205, entityAt: 401, getMeasure: 457, indexAtSum: 421, measure: 116, next: 172, offset: 82, sumBefore: 424, total: 124,
    ygAllocInt: 100, ygAllocLeaf: 97, ygFreeInt: 32, ygFreeLeaf: 32, ygHeadroomIns: 131, ygHome: 139, ygMove: 100, ygPullC: 197,
    ygPullW: 248, ygRecount: 114, ygSeamJoin: 424, ygSlots: 119, ygSplitSeam: 264,
    seekIndex: 557, seekSum: 701, insertAt: 1561, removeAt: 1043, setMeasure: 879,
};

const skip = process.platform === 'win32' ? 'bash script: POSIX hosts only' : (liteUtilsNodeSkip() || false);
const pinSkip = skip || (PINNED ? false : 'PIN rows are ' + PIN_KEY + ' only, running ' + process.version);

// ---- parsers (pure; each has a teeth row) -------------------------------------------------------------------------
// `node --v8-options` default of --max-inlined-bytecode-size -> number, or null when the line is absent.
function parseInlineCap(text) {
    const m = String(text).match(/^\s*--max-inlined-bytecode-size \([^\n]*\)\n\s*type: int\s+default: --max-inlined-bytecode-size=(\d+)\s*$/m);
    return m ? Number(m[1]) : null;
}
// ci.yml text -> the OS names whose matrix `include:` entry is node 26.8.2.
function parseMatrix2682(text) {
    const out = [];
    const re = /-\s*os:\s*([A-Za-z0-9._-]+)[ \t]*\r?\n[ \t]*node:\s*['"]?26\.8\.2['"]?[ \t]*(?:#[^\n]*)?\r?$/gm;
    let m;
    while ((m = re.exec(text)) !== null) out.push(m[1]);
    return out;
}
const matrixOk = (text) => { const o = parseMatrix2682(text); return o.includes('ubuntu-latest') && o.includes('macos-latest'); };

// ---- bb runner ----------------------------------------------------------------------------------------------------
const dirs = [];
const stages = new Map();
function stage(key, buildPath) {
    if (stages.has(key)) return stages.get(key);
    const dir = mkdtempSync(join(tmpdir(), 'yg-hb-'));
    dirs.push(dir);
    copyFileSync(buildPath, join(dir, 'Yggdrasil.js'));
    const drv = join(dir, 'hot-driver.mjs');
    copyFileSync(DRIVER, drv);
    stages.set(key, drv);
    return drv;
}
function bb(args, drv) {
    const s = liteUtilsScript(ROOT, 'bytecode-budget.sh');
    assert.ok(s.ok, s.ok ? '' : s.why);
    const r = spawnSync('bash', [s.path, '--node', process.execPath, ...args, drv], SPAWN);
    if (r.error) assert.fail('script error: ' + r.error.message);
    if (r.signal !== null) assert.fail('script killed by ' + r.signal);
    return r;
}
const memo = new Map();
function once(key, fn) { if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); }
const liveDrv = () => stage('live', ENGINE_PATH);
const fixDrv = () => stage('fix', FIXTURE_PATH);
const maxArg = (names, n) => names.map((f) => f + '=' + (typeof n === 'number' ? n : n[f])).join(',');
// one gate run for all 22 gated names (shared by the rows)
const gateRun = () => once('gate', () => bb(['--max', maxArg(GATED, CAP), '--node-version', process.version], liveDrv()));
// one report run for all 27 names (lengths, shared by the table rows)
const reportRun = () => once('report', () => {
    const r = bb(['--fn', CENSUS.join(','), '--node-version', process.version], liveDrv());
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r;
});
function lensOf(out, fn) {
    const m = out.match(new RegExp('^  ' + fn + ': (\\d+) match\\(es\\): ([0-9,]+)$', 'm'));
    assert.ok(m, 'no match line for ' + fn + '\n' + out);
    return { matches: Number(m[1]), lens: m[2].split(',').map(Number) };
}
function verdictOf(out, fn) {
    const m = out.match(new RegExp('^  ' + fn + ': (WITHIN|OVER|REPORTED|NO-VERDICT) -- (.*)$', 'm'));
    assert.ok(m, 'no verdict line for ' + fn + '\n' + out);
    return { v: m[1], why: m[2] };
}
after(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

// ---- rows that run on every leg -----------------------------------------------------------------------------------
describe('HotBodyBudget: fixed census, fixture identity', () => {
    it('[PIN] the hard-coded census is 22 gated + 5 hosts = the u1/census.md bb list; LENGTHS covers exactly it', () => {
        assert.equal(CENSUS.length, 27);
        assert.equal(new Set(CENSUS).size, 27);
        assert.deepEqual(GATED.length, 22);
        assert.deepEqual(HOSTS, ['seekIndex', 'seekSum', 'insertAt', 'removeAt', 'setMeasure']);
        assert.deepEqual(Object.keys(LENGTHS), CENSUS);
        for (const f of GATED) assert.ok(LENGTHS[f] <= CAP, f + ' pinned over the cap');
        for (const f of HOSTS) assert.ok(LENGTHS[f] > CAP, f + ' is a host over the cap: PIN only, never gated');
    });
    it('[PIN] the vendored RED reference is 92e67fa0', () => {
        assert.equal(createHash('sha256').update(readFileSync(FIXTURE_PATH)).digest('hex').slice(0, 8), '92e67fa0');
    });
});

describe('HotBodyBudget: legs (no version skip; these make the v26.8.2 skip not fail-open)', () => {
    it('[LEG] this node\'s --max-inlined-bytecode-size default is 460', () => {
        const r = spawnSync(process.execPath, ['--v8-options'], { ...SPAWN, env: { ...process.env, NODE_OPTIONS: '' } });
        assert.equal(r.status, 0);
        assert.equal(parseInlineCap(r.stdout), CAP);
    });
    it('[LEG teeth] the cap parser rejects a canned 459 line and a missing line, and accepts a canned 460 line', () => {
        const mk = (n) => '  --max-inlined-bytecode-size (maximum size of bytecode for a function to be considered for inlining)\n        type: int  default: --max-inlined-bytecode-size=' + n + '\n';
        assert.equal(parseInlineCap(mk(460)), 460);
        assert.notEqual(parseInlineCap(mk(459)), CAP);
        assert.equal(parseInlineCap('  --other-flag (x)\n        type: int  default: --other-flag=460\n'), null);
    });
    it('[LEG] PIN_KEY is the ci.yml 26.8.2 leg and the PIN rows run there (oracle: process.versions.node)', () => {
        assert.equal(PIN_KEY, 'v26.8.2');
        assert.equal(PINNED, process.versions.node === '26.8.2');
        if (process.versions.node === '26.8.2' && process.platform !== 'win32') assert.equal(pinSkip, false);
    });
    it('[LEG] ci.yml\'s matrix carries node 26.8.2 on BOTH ubuntu-latest and macos-latest', () => {
        const os = parseMatrix2682(readFileSync(CI_YML, 'utf8'));
        assert.ok(os.includes('ubuntu-latest'), 'no 26.8.2 leg on ubuntu-latest: ' + os.join(','));
        assert.ok(os.includes('macos-latest'), 'no 26.8.2 leg on macos-latest: ' + os.join(','));
    });
    it('[LEG teeth] the matrix parser rejects canned YAML missing either 26.8.2 leg (and a wrong version), accepts both', () => {
        const yml = (a, b) => 'strategy:\n  matrix:\n    os: [ubuntu-latest, macos-latest]\n    node: [\'22\', \'24\', \'26\']\n    include:\n' +
            a.map((x) => '      - os: ' + x[0] + '\n        node: \'' + x[1] + '\'\n').join('') + b;
        const U = ['ubuntu-latest', '26.8.2'], M = ['macos-latest', '26.8.2'];
        assert.equal(matrixOk(yml([U, M], '')), true);
        assert.equal(matrixOk(yml([U], '')), false, 'macos leg missing');
        assert.equal(matrixOk(yml([M], '')), false, 'ubuntu leg missing');
        assert.equal(matrixOk(yml([], '')), false, 'both missing');
        assert.equal(matrixOk(yml([U, ['macos-latest', '26.8.1']], '')), false, 'wrong version on macos');
    });
});

// ---- [PIN v26.8.2] rows (one at a time: each shares a bb run) -----------------------------------------------------
describe('HotBodyBudget: [PIN ' + PIN_KEY + '] gate, exact lengths, RED fixture, boundary', () => {
    it('[PIN v26.8.2] gate: --max name=460 for all 22 gated names -> exit 0, VERDICT WITHIN', { skip: pinSkip }, () => {
        const r = gateRun();
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.match(r.stdout, /^VERDICT WITHIN$/m);
    });
    for (const f of GATED) {
        it('[PIN v26.8.2] gate: ' + f + ' is WITHIN 460 with exactly 1 match', { skip: pinSkip }, () => {
            const r = gateRun();
            const v = verdictOf(r.stdout, f);
            assert.equal(v.v, 'WITHIN', f + ': ' + v.why);
            assert.equal(lensOf(r.stdout, f).matches, 1);
        });
    }
    for (const f of CENSUS) {
        const host = HOSTS.includes(f);
        it('[PIN v26.8.2] exact length: ' + f + ' = ' + LENGTHS[f] + (host ? ' (host, over 460: PIN only)' : ''), { skip }, (t) => {
            const { matches, lens } = lensOf(reportRun().stdout, f);
            if (!PINNED) {
                console.log('# REPORTED ' + f + ' bytecode length on ' + process.version + ' (pins are ' + PIN_KEY + ' only): ' + lens.join(','));
                return t.skip('REPORTED on ' + process.version);
            }
            assert.equal(matches, 1);
            assert.deepEqual(lens, [LENGTHS[f]], f + ': length(s) ' + lens.join(',') + ', pinned ' + LENGTHS[f]);
        });
    }
    it('[PIN v26.8.2] RED fixture (92e67fa0): getMeasure is OVER 460 -> "length(s) 464 > max 460", exit 1', { skip: pinSkip }, () => {
        const r = bb(['--max', 'getMeasure=' + CAP, '--node-version', process.version], fixDrv());
        assert.equal(r.status, 1, r.stdout + r.stderr);
        assert.match(r.stdout, /^VERDICT OVER$/m);
        const v = verdictOf(r.stdout, 'getMeasure');
        assert.equal(v.v, 'OVER');
        assert.equal(v.why, 'length(s) 464 > max 460');
    });
    it('[PIN v26.8.2] boundary control: live getMeasure --max 456 -> OVER (exit 1)', { skip: pinSkip }, () => {
        const r = bb(['--max', 'getMeasure=456', '--node-version', process.version], liveDrv());
        assert.equal(r.status, 1, r.stdout + r.stderr);
        assert.equal(verdictOf(r.stdout, 'getMeasure').v, 'OVER');
    });
    it('[PIN v26.8.2] boundary control: live getMeasure --max 457 -> WITHIN (exit 0)', { skip: pinSkip }, () => {
        const r = bb(['--max', 'getMeasure=457', '--node-version', process.version], liveDrv());
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.equal(verdictOf(r.stdout, 'getMeasure').v, 'WITHIN');
    });
});
