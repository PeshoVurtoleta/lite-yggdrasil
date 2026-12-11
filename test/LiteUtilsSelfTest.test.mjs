// test/LiteUtilsSelfTest.test.mjs -- the pinned lite-utils 1.5.0 scripts' own --self-test, run THROUGH the runner
// (`node test/tools/lite-utils-run.mjs <file> --self-test`), plus the fail-closed ibd argument rows and the real
// import-audit runs (LiteUtils U1, SPEC-u1.md ASSERTIONS A4 and Addendum A4).
// Expected counts are the ok-line counts recorded in SPEC-u1.md TASK 0b: bytecode-budget 69, inlining-budget-diff
// 113, import-audit 81. The self-test rows run on every node >= 22 (A4: import-audit --self-test runs 0 real node
// spawns, so it is not limited to node 24 / 26 / 27); only the REAL import-audit rows skip off node 24 / 26 / 27.
// selfTestFails is a pure judge; its teeth row feeds ten canned results to it (no bash).
// DETERMINISTIC tier: no timing is read. No row reads .handoff/ or a lockfile.
//
// MIT (c) Zahary Shinikchiev <shinikchiev@yahoo.com>
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { liteUtilsNodeSkip, importAuditNodeSkip } from './tools/lite-utils.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RUNNER = join(ROOT, 'test', 'tools', 'lite-utils-run.mjs');
const BB = { file: 'bytecode-budget.sh', n: 69 };
const IBD = { file: 'inlining-budget-diff.sh', n: 113 };
const IA = { file: 'import-audit.sh', n: 81 };
const NV = 'VERDICT NO-VERDICT';

const posix = process.platform === 'win32' ? 'bash script: POSIX hosts only' : false;
const skip = posix || liteUtilsNodeSkip();
const skipReal = skip || importAuditNodeSkip();

const made = [];
function mkTmp() {
    const d = mkdtempSync(join(tmpdir(), 'lu-st-'));
    made.push(d);
    return d;
}
after(() => {
    for (const d of made) {
        rmSync(d, { recursive: true, force: true });
        assert.equal(existsSync(d), false, 'temp dir left behind: ' + d);
    }
});

function runner(args, timeout = 240000) {
    return spawnSync(process.execPath, [RUNNER, ...args], { encoding: 'utf8', timeout, killSignal: 'SIGKILL', cwd: ROOT });
}

// Pure judge of one --self-test result r (the spawnSync shape: error, signal, status, stdout). Returns the code of
// (an ok line is `ok` + whitespace: bytecode-budget prints 3 spaces, import-audit 1) every broken clause in the fixed order SPAWN, SIGNAL, EXIT, FAIL, COUNT, LAST; [] = spawned, not killed, exit 0,
// no FAIL line, exactly n ok lines, and the exact last line.
function selfTestFails(r, n) {
    const lines = (typeof r.stdout === 'string' ? r.stdout : '').split('\n');
    const nonEmpty = lines.filter((l) => l !== '');
    const fails = [];
    if (r.error != null) fails.push('SPAWN');
    if (r.signal != null) fails.push('SIGNAL');
    if (r.status !== 0) fails.push('EXIT');
    if (lines.some((l) => l.startsWith('FAIL '))) fails.push('FAIL');
    if (lines.filter((l) => /^ok\s/.test(l)).length !== n) fails.push('COUNT');
    if (nonEmpty[nonEmpty.length - 1] !== `self-test: ${n} check(s) ok`) fails.push('LAST');
    return fails;
}

test('selfTestFails judge has teeth: ten canned results give the exact failure codes (no bash)', () => {
    for (const n of [69, 113, 81]) {
        const ok = (k) => 'ok   canned check\n'.repeat(k);
        const sum = (k) => `self-test: ${k} check(s) ok\n`;
        const CASES = [
            ['good', { status: 0, signal: null, stdout: ok(n) + sum(n) }, []],
            ['n - 1 ok lines', { status: 0, signal: null, stdout: ok(n - 1) + sum(n - 1) }, ['COUNT', 'LAST']],
            ['n + 1 ok lines', { status: 0, signal: null, stdout: ok(n + 1) + sum(n + 1) }, ['COUNT', 'LAST']],
            ['an old last line', { status: 0, signal: null, stdout: ok(n) + 'self-test: all checks passed\n' }, ['LAST']],
            ['a FAIL line, exit 1', { status: 1, signal: null, stdout: ok(n) + 'FAIL canned check\nself-test: 1 check(s) FAILED\n' }, ['EXIT', 'FAIL', 'LAST']],
            ['exit 127, empty stdout', { status: 127, signal: null, stdout: '' }, ['EXIT', 'COUNT', 'LAST']],
            ['exit 0, empty stdout', { status: 0, signal: null, stdout: '' }, ['COUNT', 'LAST']],
            ['killed by SIGKILL', { status: null, signal: 'SIGKILL', stdout: ok(n) + sum(n) }, ['SIGNAL', 'EXIT']],
            ['spawn error, no stdout', { error: new Error('spawnSync ENOENT'), status: null, signal: null, stdout: null }, ['SPAWN', 'EXIT', 'COUNT', 'LAST']],
            ['the summary line is not the last line', { status: 0, signal: null, stdout: ok(n) + sum(n) + 'late line\n' }, ['LAST']],
        ];
        assert.equal(CASES.length, 10);
        // import-audit prints one-space ok lines; they count the same, and a bare 'okay' line does not
        assert.deepEqual(selfTestFails({ status: 0, signal: null, stdout: 'ok canned check\n'.repeat(n) + sum(n) }, n), []);
        assert.deepEqual(selfTestFails({ status: 0, signal: null, stdout: 'okay\n'.repeat(n) + sum(n) }, n), ['COUNT']);
        assert.deepEqual(CASES.map(([name, r]) => [name, selfTestFails(r, n)]), CASES.map(([name, , want]) => [name, want]), 'n=' + n);
    }
});

for (const S of [BB, IBD, IA]) {
    test(S.file + ' --self-test through the runner: exit 0, exactly ' + S.n + ' ok lines, last `self-test: ' + S.n + ' check(s) ok`', { skip, timeout: 300000 }, () => {
        const r = runner([S.file, '--self-test']);
        const f = selfTestFails(r, S.n);
        assert.deepEqual(f, [], f.join(',') + '\n' + r.stdout + r.stderr);
        assert.equal(r.stderr.includes(NV), false, 'the runner added no NO-VERDICT line');
    });
}

// ---- inlining-budget-diff through the runner: fail-closed argument rows ----------------------------------------
test('ibd through the runner: no DRIVER, one DRIVER (two are required), --self-test plus an extra argument, --fn twice -> exit 2', { skip, timeout: 120000 }, () => {
    const d = mkTmp();
    const drv = join(d, 'drv.mjs');
    const drv2 = join(d, 'drv2.mjs');
    writeFileSync(drv, 'export const m0 = () => 1;\nm0();\n');
    writeFileSync(drv2, 'export const m0 = () => 2;\nm0();\n');
    const base = ['--tiers', 'turbo', '--no-bytecode', '--fn', 'm0'];
    const ROWS = [
        ['no DRIVER', [...base, '--out', join(d, 'o1')]],
        ['one DRIVER', [...base, '--out', join(d, 'o2'), drv]],
        ['one DRIVER, no options', [drv]],
        ['three DRIVERs', [...base, '--out', join(d, 'o3'), drv, drv2, drv]],
        ['--self-test plus a positional argument', ['--self-test', drv]],
        ['--self-test plus an option', ['--self-test', '--runs', '2']],
        ['--self-test plus --fn', ['--self-test', '--fn', 'm0']],
        ['--fn twice', ['--fn', 'm0', '--fn', 'm1', '--tiers', 'turbo', '--no-bytecode', '--out', join(d, 'o4'), drv, drv2]],
        ['--fn twice, = spelling', ['--fn=m0', '--fn=m1', '--tiers', 'turbo', '--no-bytecode', '--out', join(d, 'o5'), drv, drv2]],
    ];
    for (const [label, args] of ROWS) {
        const r = runner([IBD.file, ...args], 100000);
        assert.equal(r.status, 2, label + ': exit code\n' + r.stdout + r.stderr);
        assert.equal(r.signal, null, label);
        assert.equal((r.stdout + r.stderr).includes('NO-VERDICT'), true, label + ': names NO-VERDICT\n' + r.stdout + r.stderr);
        assert.equal(r.stdout.split('\n').some((l) => /^ok /.test(l)), false, label + ': no self-test ran');
    }
});

// ---- import-audit: real runs (node 24 / 26 / 27 only; the tool refuses any other major) ---------------------------
test('import-audit on Yggdrasil.js: VERDICT CLEAN, exit 0', { skip: skipReal, timeout: 300000 }, () => {
    const r = runner([IA.file, join(ROOT, 'Yggdrasil.js')]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok((r.stdout + r.stderr).includes('VERDICT CLEAN'), r.stdout + r.stderr);
    assert.equal((r.stdout + r.stderr).includes('VERDICT DIRTY'), false);
});

test('import-audit on a module that sets globalThis.__ygLeak = 1: VERDICT DIRTY, exit 1 (control for the CLEAN row)', { skip: skipReal, timeout: 300000 }, () => {
    const d = mkTmp();
    const m = join(d, 'leak.mjs');
    writeFileSync(m, 'globalThis.__ygLeak = 1;\nexport const x = 1;\n');
    const r = runner([IA.file, m]);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const all = r.stdout + r.stderr;
    assert.ok(all.includes('VERDICT DIRTY'), all);
    assert.ok(all.includes('__ygLeak'), 'the finding names the leaked global\n' + all);
});

test('import-audit through the runner with no MODULE: exit 2 NO-VERDICT, not a verdict from nothing', { skip, timeout: 60000 }, () => {
    const r = runner([IA.file]);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.ok((r.stdout + r.stderr).includes('NO-VERDICT'), r.stdout + r.stderr);
});
