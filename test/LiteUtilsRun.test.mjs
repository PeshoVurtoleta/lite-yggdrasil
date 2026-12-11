// test/LiteUtilsRun.test.mjs -- the lite-utils finder (test/tools/lite-utils.mjs) and the fail-closed runner
// (test/tools/lite-utils-run.mjs), exercised in TEMP ROOTS that hold a copy of both tools plus a stub
// node_modules/@zakkster/lite-utils/{package.json, <script>} (LiteUtils U1, SPEC-u1.md ASSERTIONS A2).
// Expected values come from the SPEC: every refusal exits 2 and ends stderr with `VERDICT NO-VERDICT`; a stub that
// exits 0 / 1 / 2 passes through unchanged; --path prints the realpath-based absolute script path, exit 0.
// The stubs are shell one-liners; no real lite-utils script runs here (test/LiteUtilsSelfTest.test.mjs does that).
// Every temp dir is removed in a finally block, and an `after` hook asserts none is left.
// LU_TOOLS_DIR (env, test-only) points the temp roots at another directory holding lite-utils.mjs and
// lite-utils-run.mjs: the revert checks run these rows against a mutated copy of the runner.
//
// MIT (c) Zahary Shinikchiev <shinikchiev@yahoo.com>
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { liteUtilsScript, liteUtilsDir, liteUtilsNodeSkip, importAuditNodeSkip, LITE_UTILS_VERSION, LITE_UTILS_NAME } from './tools/lite-utils.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOLS = process.env.LU_TOOLS_DIR || join(HERE, 'tools');
const BB = 'bytecode-budget.sh';
const IBD = 'inlining-budget-diff.sh';
const IA = 'import-audit.sh';
const WIRED = [BB, IBD, IA];
const NOT_WIRED = {
    'deopt-diff.sh': 'R-LU2',
    'allocation-diff.sh': 'R-LU5',
    'alloc-per-op.mjs': 'R-LU5',
    'code-size-diff.sh': 'R-LU5',
    'shape-diff.sh': 'R-LU5',
    'ic-diff.sh': 'R-LU5',
    'suite-run.sh': 'R-LU4',
};
const GOOD_PKG = { name: '@zakkster/lite-utils', version: '1.5.0' };
const NV = 'VERDICT NO-VERDICT';
const skip = process.platform === 'win32' ? 'bash stubs: POSIX hosts only' : false;

const made = [];
function mkTmp() {
    const r = mkdtempSync(join(tmpdir(), 'lu-run-'));
    made.push(r);
    return r;
}
// A temp root: both tools copied to <root>/test/tools, stubs under node_modules (unless noDir). Returns the root.
function mkRoot({ pkg = GOOD_PKG, pkgRaw = null, scripts = {}, noDir = false } = {}) {
    const r = mkTmp();
    mkdirSync(join(r, 'test', 'tools'), { recursive: true });
    for (const f of ['lite-utils.mjs', 'lite-utils-run.mjs']) copyFileSync(join(TOOLS, f), join(r, 'test', 'tools', f));
    if (noDir) return r;
    const d = liteUtilsDir(r);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'package.json'), pkgRaw !== null ? pkgRaw : JSON.stringify(pkg));
    for (const [k, v] of Object.entries(scripts)) writeFileSync(join(d, k), v);
    return r;
}
function cleanup(r) { rmSync(r, { recursive: true, force: true }); }
function rowWith(opts, fn) {
    const r = mkRoot(opts);
    try { return fn(r); } finally { cleanup(r); }
}
function runIn(r, args, env) {
    const p = spawnSync(process.execPath, [join(r, 'test', 'tools', 'lite-utils-run.mjs'), ...args],
        { encoding: 'utf8', env: env || process.env, timeout: 30000, killSignal: 'SIGKILL' });
    const lines = (p.stderr || '').split('\n').filter((l) => l !== '');
    return { code: p.status, signal: p.signal, last: lines[lines.length - 1], out: p.stdout, err: p.stderr };
}
function expectNoVerdict(o, label) {
    assert.equal(o.code, 2, label + ': exit code\n' + o.err);
    assert.equal(o.last, NV, label + ': last stderr line\n' + o.err);
}
const stubExit = { [BB]: 'exit "${1:-0}"\n' };

after(() => {
    for (const r of made) assert.equal(existsSync(r), false, 'temp dir left behind: ' + r);
});

test('spec lists equal the runner registry (read from its source)', () => {
    const src = readFileSync(join(TOOLS, 'lite-utils-run.mjs'), 'utf8');
    const a = src.indexOf('const NOT_WIRED = {');
    assert.ok(a >= 0, 'NOT_WIRED registry not found in the runner source');
    const block = src.slice(a, src.indexOf('};', a));
    assert.deepEqual([...block.matchAll(/^\s+'([^']+)':/gm)].map((m) => m[1]).sort(), Object.keys(NOT_WIRED).sort());
    assert.ok(src.includes('const WIRED = ' + JSON.stringify(WIRED).replace(/"/g, "'").replace(/,/g, ', ') + ';'));
});

// ---- argument refusals ------------------------------------------------------------------------
test('runner: no args, -x, --path with 0 or 2 FILEs, unknown FILE, __proto__ each exit 2 + VERDICT NO-VERDICT', { skip }, () => {
    rowWith({ scripts: stubExit }, (r) => {
        for (const [label, args] of [
            ['no args', []],
            ['-x', ['-x']],
            ['--path, 0 FILEs', ['--path']],
            ['--path, 2 FILEs', ['--path', BB, IBD]],
            ['unknown FILE', ['nope.sh']],
            ['__proto__', ['__proto__']],
            ['constructor', ['constructor']],
            ['../bytecode-budget.sh', ['../' + BB]],
            ['absolute path FILE', [join(r, 'node_modules', '@zakkster', 'lite-utils', BB)]],
        ]) expectNoVerdict(runIn(r, args), label);
    });
});

test('runner: an unknown FILE gets a did-you-mean naming the nearest wired file', { skip }, () => {
    rowWith({ scripts: stubExit }, (r) => {
        const o = runIn(r, ['bytecode-budget.s']);
        expectNoVerdict(o, 'near miss');
        assert.match(o.err, /did you mean bytecode-budget\.sh\?/);
    });
});

for (const [file, rule] of Object.entries(NOT_WIRED)) {
    test('runner: not-wired ' + file + ' exits 2 with its own reason (' + rule + '), even with a stub present', { skip }, () => {
        rowWith({ scripts: { [file]: 'exit 0\n', ...stubExit } }, (r) => {
            const o = runIn(r, [file]);
            expectNoVerdict(o, file);
            assert.ok(o.err.includes(file), 'reason names the file\n' + o.err);
            assert.ok(o.err.includes(rule), 'reason cites ' + rule + '\n' + o.err);
            for (const other of Object.keys(NOT_WIRED)) {
                if (other !== file) assert.ok(!o.err.includes(other + ' is'), 'reason is not ' + other + "'s\n" + o.err);
            }
            expectNoVerdict(runIn(r, ['--path', file]), '--path ' + file);
        });
    });
}

// ---- lookup refusals (through the runner) -------------------------------------------------------
test('runner: missing lite-utils dir, malformed / array package.json, wrong name each exit 2 + VERDICT NO-VERDICT', { skip }, () => {
    const cases = [
        ['missing dir', { noDir: true }],
        ['malformed package.json', { pkgRaw: '{', scripts: stubExit }],
        ['empty package.json', { pkgRaw: '', scripts: stubExit }],
        ['array package.json', { pkgRaw: '[]', scripts: stubExit }],
        ['null package.json', { pkgRaw: 'null', scripts: stubExit }],
        ['wrong name', { pkg: { name: '@zakkster/lite-utilz', version: '1.5.0' }, scripts: stubExit }],
        ['no name', { pkg: { version: '1.5.0' }, scripts: stubExit }],
    ];
    for (const [label, opts] of cases) rowWith(opts, (r) => expectNoVerdict(runIn(r, [BB]), label));
});

test('runner: versions 1.5.1, ^1.5.0, 1.4.3 (and 1.5.00, v1.5.0, 1.5.0-x, a number) exit 2 + VERDICT NO-VERDICT', { skip }, () => {
    for (const v of ['1.5.1', '^1.5.0', '1.4.3', '1.5.00', 'v1.5.0', '1.5.0-x', 150]) {
        rowWith({ pkg: { name: '@zakkster/lite-utils', version: v }, scripts: stubExit }, (r) => {
            const o = runIn(r, [BB]);
            expectNoVerdict(o, 'version ' + v);
            assert.match(o.err, /want exactly 1\.5\.0/);
            expectNoVerdict(runIn(r, ['--path', BB]), '--path version ' + v);
        });
    }
});

test('runner: FILE missing in the package (wired but no stub) exits 2 + VERDICT NO-VERDICT', { skip }, () => {
    rowWith({ scripts: stubExit }, (r) => {
        for (const f of [IBD, IA]) {
            const o = runIn(r, [f]);
            expectNoVerdict(o, f);
            assert.match(o.err, /script missing/);
        }
    });
});

test('runner: no bash on PATH exits 2 + VERDICT NO-VERDICT', { skip }, () => {
    rowWith({ scripts: stubExit }, (r) => {
        expectNoVerdict(runIn(r, [BB, '0'], { ...process.env, PATH: join(r, 'no-such-dir') }), 'no bash');
    });
});

// ---- the script's own exit codes ------------------------------------------------------------------
test('runner: a stub exiting 3, 127 or 255 is NO-VERDICT (exit 2), never passed through', { skip }, () => {
    rowWith({ scripts: stubExit }, (r) => {
        for (const c of ['3', '127', '255', '126']) {
            const o = runIn(r, [BB, c]);
            expectNoVerdict(o, 'stub exit ' + c);
            assert.match(o.err, new RegExp('exited ' + c + ' \\(not a verdict\\)'));
        }
    });
});

test('runner: a stub that SIGKILLs itself is NO-VERDICT (exit 2)', { skip }, () => {
    rowWith({ scripts: { [BB]: 'kill -KILL $$\n' } }, (r) => {
        const o = runIn(r, [BB]);
        expectNoVerdict(o, 'kill -KILL');
        assert.match(o.err, /killed by SIGKILL/);
    });
});

test('runner: a stub exiting 0 / 1 / 2 passes through unchanged (no runner verdict text added)', { skip }, () => {
    rowWith({ scripts: stubExit }, (r) => {
        for (const c of [0, 1, 2]) {
            const o = runIn(r, [BB, String(c)]);
            assert.equal(o.code, c, 'stub exit ' + c + '\n' + o.err);
            assert.equal(o.err.includes('lite-utils-run:'), false, 'no wrapper message on a verdict exit ' + c);
            assert.equal(o.err.includes(NV), false, 'no wrapper VERDICT line on a verdict exit ' + c);
        }
    });
});

test('runner: ARGS reach the script and the script stdout is inherited', { skip }, () => {
    rowWith({ scripts: { [BB]: 'printf "%s|" "$@"; echo\nexit 0\n' } }, (r) => {
        const o = runIn(r, [BB, 'a', '--self-test', 'b c']);
        assert.equal(o.code, 0, o.err);
        assert.equal(o.out, 'a|--self-test|b c|\n');
    });
});

test('runner: --path prints the absolute realpath-based script path, exit 0, for each wired file', { skip }, () => {
    rowWith({ scripts: { [BB]: 'exit 0\n', [IBD]: 'exit 0\n', [IA]: 'exit 0\n' } }, (r) => {
        for (const f of WIRED) {
            const o = runIn(r, ['--path', f]);
            const want = join(realpathSync(r), 'node_modules', '@zakkster', 'lite-utils', f);
            assert.equal(o.code, 0, f + '\n' + o.err);
            assert.equal(o.out, want + '\n', f);
            assert.equal(o.err, '', f + ': nothing on stderr');
        }
    });
});

// ---- signals ---------------------------------------------------------------------------------------
// The 6 s ceiling = GRACE_MS 3000 + REAP_MS 2000 + 1 s slack: a contract ceiling, not a timing statistic.
test('runner: SIGTERM while a TERM-trapping stub runs -> exit 2 within 6 s, last line VERDICT NO-VERDICT, group gone (ESRCH)', { skip, timeout: 40000 }, async () => {
    const r = mkRoot({ scripts: { [BB]: 'echo $$ > "$0.pid"\ntrap "" TERM\nsleep 30 &\nsleep 30\n' } });
    let pgid = 0;
    try {
        const pidFile = join(liteUtilsDir(r), BB + '.pid');
        const c = spawn(process.execPath, [join(r, 'test', 'tools', 'lite-utils-run.mjs'), BB], { stdio: ['ignore', 'ignore', 'pipe'] });
        let err = '';
        c.stderr.on('data', (b) => { err += b; });
        const closed = new Promise((res) => c.on('close', (code, sig) => res({ code, sig })));
        const t0 = Date.now();
        while (!existsSync(pidFile) || readFileSync(pidFile, 'utf8').trim() === '') {
            if (Date.now() - t0 > 10000) { c.kill('SIGKILL'); assert.fail('stub never started'); }
            await new Promise((res) => setTimeout(res, 25));
        }
        pgid = Number(readFileSync(pidFile, 'utf8').trim());
        assert.ok(pgid > 1, 'stub pid');
        assert.doesNotThrow(() => process.kill(-pgid, 0), 'the group exists before the signal');
        await new Promise((res) => setTimeout(res, 200));   // let the trap and the sleeps start
        const t1 = Date.now();
        c.kill('SIGTERM');
        const hard = setTimeout(() => c.kill('SIGKILL'), 15000);
        const { code } = await closed;
        clearTimeout(hard);
        const ms = Date.now() - t1;
        const lines = err.split('\n').filter((l) => l !== '');
        assert.equal(code, 2, err);
        assert.equal(lines[lines.length - 1], NV, err);
        assert.ok(ms < 6000, 'exit within 6 s, took ' + ms + ' ms');
        assert.match(err, /got SIGTERM/);
        let code2 = '';
        try { process.kill(-pgid, 0); code2 = 'ALIVE'; } catch (e) { code2 = e.code; }
        assert.equal(code2, 'ESRCH', 'the stub process group is gone');
    } finally {
        if (pgid > 1) { try { process.kill(-pgid, 'SIGKILL'); } catch { /* gone */ } }
        cleanup(r);
    }
});

// ---- finder: liteUtilsScript direct --------------------------------------------------------------------
test('finder: liteUtilsScript returns {ok:true,path} for a good root, a bare file name only', { skip }, () => {
    rowWith({ scripts: stubExit }, (r) => {
        const s = liteUtilsScript(r, BB);
        assert.deepEqual(s, { ok: true, path: join(r, 'node_modules', '@zakkster', 'lite-utils', BB) });
        assert.equal(liteUtilsDir(r), join(r, 'node_modules', '@zakkster', 'lite-utils'));
    });
});

test('finder: every {ok:false} why, with its exact text', { skip }, () => {
    const D = (r) => liteUtilsDir(r);
    const PJ = (r) => join(D(r), 'package.json');
    rowWith({ noDir: true }, (r) => {
        assert.deepEqual(liteUtilsScript(r, BB), { ok: false, why: 'lite-utils missing: ' + D(r) });
    });
    for (const raw of ['{', '[]', 'null', '"str"', '7']) {
        rowWith({ pkgRaw: raw, scripts: stubExit }, (r) => {
            assert.deepEqual(liteUtilsScript(r, BB), { ok: false, why: 'lite-utils package.json unreadable: ' + PJ(r) }, raw);
        });
    }
    rowWith({ pkg: { name: '@zakkster/lite-utilz', version: '1.5.0' }, scripts: stubExit }, (r) => {
        assert.deepEqual(liteUtilsScript(r, BB), { ok: false, why: 'lite-utils package.json names @zakkster/lite-utilz, want @zakkster/lite-utils' });
    });
    rowWith({ pkg: { version: '1.5.0' }, scripts: stubExit }, (r) => {
        assert.deepEqual(liteUtilsScript(r, BB), { ok: false, why: 'lite-utils package.json names undefined, want @zakkster/lite-utils' });
    });
    for (const v of ['1.5.1', '^1.5.0', '1.4.3']) {
        rowWith({ pkg: { name: '@zakkster/lite-utils', version: v }, scripts: stubExit }, (r) => {
            assert.deepEqual(liteUtilsScript(r, BB), { ok: false, why: 'lite-utils version ' + v + ' at ' + D(r) + ', want exactly 1.5.0' }, v);
        });
    }
    rowWith({ scripts: stubExit }, (r) => {
        assert.deepEqual(liteUtilsScript(r, IA), { ok: false, why: 'lite-utils script missing: ' + join(D(r), IA) });
        for (const bad of ['../' + BB, 'a/b.sh', '', '.hidden', '-x', 'sub/..', BB + '/', 'x\ny', '__proto__']) {
            const s = liteUtilsScript(r, bad);
            assert.equal(s.ok, false, JSON.stringify(bad));
            assert.match(s.why, /^lite-utils script missing: /, JSON.stringify(bad));
        }
        // a directory in place of the script is not a file
        mkdirSync(join(D(r), 'adir.sh'));
        assert.match(liteUtilsScript(r, 'adir.sh').why, /^lite-utils script missing: /);
    });
});

test('finder: a non-absolute or non-string root, or a non-string file, is refused and never resolved against the cwd', () => {
    assert.deepEqual(liteUtilsScript('rel/root', BB), { ok: false, why: 'lite-utils missing: root "rel/root" is not an absolute path' });
    assert.deepEqual(liteUtilsScript('', BB), { ok: false, why: 'lite-utils missing: root "" is not an absolute path' });
    assert.deepEqual(liteUtilsScript(undefined, BB), { ok: false, why: 'lite-utils missing: root undefined is not an absolute path' });
    assert.deepEqual(liteUtilsScript(42, BB), { ok: false, why: 'lite-utils missing: root number is not an absolute path' });
    assert.deepEqual(liteUtilsScript(null, BB), { ok: false, why: 'lite-utils missing: root object is not an absolute path' });
    const r = tmpdir();
    assert.deepEqual(liteUtilsScript(r, undefined), { ok: false, why: 'lite-utils script missing: file is a undefined' });
    assert.deepEqual(liteUtilsScript(r, 7), { ok: false, why: 'lite-utils script missing: file is a number' });
    assert.deepEqual(liteUtilsScript(r, null), { ok: false, why: 'lite-utils script missing: file is a object' });
});

test('finder: a symlinked package dir is followed (npm link), a hoisted copy above the root is not', { skip }, () => {
    const real = mkTmp();
    const root = mkTmp();
    try {
        writeFileSync(join(real, 'package.json'), JSON.stringify(GOOD_PKG));
        writeFileSync(join(real, BB), 'exit 0\n');
        mkdirSync(join(root, 'node_modules', '@zakkster'), { recursive: true });
        // symlinkSync via spawn of ln keeps this file free of extra imports
        assert.equal(spawnSync('ln', ['-s', real, liteUtilsDir(root)]).status, 0);
        assert.equal(liteUtilsScript(root, BB).ok, true, 'symlink followed');
        // no walk-up: a good copy in <root>/node_modules does not satisfy a nested root
        const nested = join(root, 'sub');
        mkdirSync(nested);
        assert.equal(liteUtilsScript(nested, BB).ok, false, 'no walk-up');
    } finally {
        cleanup(real); cleanup(root);
    }
});

// ---- node-support predicates (pure) -------------------------------------------------------------------------
test('liteUtilsNodeSkip: false on node >= 22, a named reason below it, fail closed on garbage', () => {
    for (const v of ['v22.0.0', 'v22.99.1', 'v24.1.0', 'v26.8.2', 'v27.0.0', 'v100.0.0']) assert.equal(liteUtilsNodeSkip(v), false, v);
    for (const v of ['v21.9.9', 'v20.1.0', 'v18.20.4', 'v0.12.0']) {
        assert.equal(liteUtilsNodeSkip(v), 'lite-utils 1.5.0 needs node >= 22 (engines), running ' + v, v);
    }
    for (const v of ['26.8.2', 'node 26', '', 'v26', 'vx.1.2', null, 26, {}]) {
        assert.equal(typeof liteUtilsNodeSkip(v), 'string', 'garbage ' + String(v));
        assert.match(liteUtilsNodeSkip(v), /^lite-utils 1\.5\.0 needs node >= 22 \(engines\), running /);
    }
    assert.equal(liteUtilsNodeSkip(), liteUtilsNodeSkip(process.version), 'default is process.version');
    assert.equal(LITE_UTILS_VERSION, '1.5.0');
    assert.equal(LITE_UTILS_NAME, '@zakkster/lite-utils');
});

test('importAuditNodeSkip: false on node 24 / 26 / 27 only, a named reason otherwise, fail closed on garbage', () => {
    for (const v of ['v24.0.0', 'v24.11.1', 'v26.8.2', 'v27.0.0']) assert.equal(importAuditNodeSkip(v), false, v);
    for (const v of ['v22.12.0', 'v23.5.0', 'v25.1.0', 'v28.0.0', 'v20.0.0', 'v124.0.0']) {
        assert.equal(importAuditNodeSkip(v), 'import-audit runs on node 24 / 26 / 27 only, running ' + v, v);
    }
    for (const v of ['26.8.2', '', 'v26', null, 26]) {
        assert.equal(typeof importAuditNodeSkip(v), 'string', 'garbage ' + String(v));
    }
    assert.equal(importAuditNodeSkip(), importAuditNodeSkip(process.version), 'default is process.version');
});
