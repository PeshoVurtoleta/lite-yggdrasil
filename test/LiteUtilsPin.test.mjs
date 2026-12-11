// test/LiteUtilsPin.test.mjs -- pins the devDependency @zakkster/lite-utils at the exact version 1.5.0 (R-LU3):
// the sha256 + byte length of the three scripts this package adopts (bytecode-budget.sh, inlining-budget-diff.sh,
// import-audit.sh), the manifest pin (exact, dev only, never a runtime dependency), the installed package.json,
// the three npm scripts that go through the runner, the finder's version, and the main file staying free of it.
// Expected values are the literals recorded by LiteUtils U1 (SPEC-u1.md TASK 0b), not read back from the install.
// Every check is a pure predicate over a Buffer or a parsed object; each TEETH row feeds literal mutants to the
// SAME predicate and expects false. No bash is spawned. DETERMINISTIC tier. No row reads .handoff/ or a lockfile
// (package-lock.json is gitignored; CI is a fresh clone).
// A lite-utils version bump edits THIS file (VERSION, the three hashes + lengths, the npm script text).
//
// MIT (c) Zahary Shinikchiev <shinikchiev@yahoo.com>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LITE_UTILS_VERSION, LITE_UTILS_NAME, liteUtilsNodeSkip } from './tools/lite-utils.mjs';

const NAME = '@zakkster/lite-utils';
const VERSION = '1.5.0';
const BB = { file: 'bytecode-budget.sh', sha: 'deeee04c9bfc46c7a0ec366c4e4ec4e64bbfd2a4baabf34191f58c10c4588288', len: 123574 };
const IBD = { file: 'inlining-budget-diff.sh', sha: '085e4f6b589f52f9b574083695207a1931989554cd2f2c98310f1a31b004957a', len: 145610 };
const IA = { file: 'import-audit.sh', sha: 'ae5b37e7cb4f88a805e5bee9bb4750a3e33c371f711aee130e694d1464ef2cff', len: 111404 };
const SCRIPTS = {
    'bytecode-budget': 'node test/tools/lite-utils-run.mjs bytecode-budget.sh',
    'inline-budget-diff': 'node test/tools/lite-utils-run.mjs inlining-budget-diff.sh',
    'import-audit': 'node test/tools/lite-utils-run.mjs import-audit.sh',
};

// Rows that read the installed copy skip with a named reason on a node the package does not support (R-LU3).
const skip = liteUtilsNodeSkip();

const pkgUrl = (f) => new URL('../node_modules/@zakkster/lite-utils/' + f, import.meta.url);
const readScript = (s) => readFileSync(pkgUrl(s.file));
const readJson = (url) => JSON.parse(readFileSync(url, 'utf8'));

// ---- predicates (pure) ----
function pinOk(buf, want) {
    return createHash('sha256').update(buf).digest('hex') === want.sha && buf.length === want.len;
}
function manifestOk(pkg) {
    return pkg.devDependencies?.[NAME] === VERSION
        && Object.keys(pkg.dependencies ?? {}).length === 0
        && !(NAME in (pkg.peerDependencies ?? {}))
        && !(NAME in (pkg.optionalDependencies ?? {}));
}
function installedOk(p) {
    return p.name === NAME && p.version === VERSION;
}
function scriptsOk(pkg) {
    return Object.entries(SCRIPTS).every(([k, v]) => pkg.scripts?.[k] === v);
}
function mainFileOk(text) {
    return !text.includes('lite-utils')
        && !/^\s*import[\s{*"'(]/m.test(text)
        && !/\bimport\s*\(/.test(text);
}
function filesOk(pkg) {
    return Array.isArray(pkg.files) && pkg.files.every((f) => typeof f === 'string' && !/^(\.\/)?test(\/|$)/.test(f));
}

const goodManifest = () => ({ devDependencies: { [NAME]: VERSION } });
const flipMiddle = (buf) => { const c = Buffer.from(buf); c[c.length >> 1] ^= 1; return c; };
const appendNl = (buf) => Buffer.concat([buf, Buffer.from('\n')]);

for (const S of [BB, IBD, IA]) {
    test('PIN ' + S.file + ': full sha256 + byte length', { skip }, () => {
        assert.equal(pinOk(readScript(S), S), true);
    });
    test('TEETH ' + S.file + ': a flipped byte, an appended newline, a prefix-only hash or length+1 fails the pin', { skip }, () => {
        const b = readScript(S);
        assert.equal(pinOk(flipMiddle(b), S), false, 'flipped byte');
        assert.equal(pinOk(appendNl(b), S), false, 'appended \\n');
        assert.equal(pinOk(b, { ...S, sha: S.sha.slice(0, 8) + '0'.repeat(56) }), false, 'prefix-only hash');
        assert.equal(pinOk(b, { ...S, len: S.len + 1 }), false, 'length+1');
        assert.equal(pinOk(b, S), true, 'control: unmutated');
    });
    test('literal sha256 of ' + S.file + ' is 64 lowercase hex chars', () => {
        assert.match(S.sha, /^[0-9a-f]{64}$/);
    });
}

test('PIN package.json: devDependencies["@zakkster/lite-utils"] === "1.5.0", dev only', () => {
    const pkg = readJson(new URL('../package.json', import.meta.url));
    assert.equal(pkg.devDependencies[NAME], '1.5.0');
    assert.deepEqual(Object.keys(pkg.dependencies ?? {}), []);
    assert.equal(NAME in (pkg.peerDependencies ?? {}), false);
    assert.equal(NAME in (pkg.optionalDependencies ?? {}), false);
    assert.equal(manifestOk(pkg), true);
});

test('TEETH manifest predicate: ranges, wrong versions, wrong sections, missing entry rejected', () => {
    for (const v of ['^1.5.0', '~1.5.0', '>=1.5.0', '=1.5.0', 'v1.5.0', '1.4.3', '1.5.00']) {
        assert.equal(manifestOk({ devDependencies: { [NAME]: v } }), false, v);
    }
    assert.equal(manifestOk({ devDependencies: {} }), false, 'missing');
    assert.equal(manifestOk({}), false, 'no devDependencies');
    for (const sect of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
        assert.equal(manifestOk({ [sect]: { [NAME]: VERSION }, devDependencies: { [NAME]: VERSION } }), false, sect);
    }
    assert.equal(manifestOk({ dependencies: { 'left-pad': '1.3.0' }, devDependencies: { [NAME]: VERSION } }), false, 'another runtime dep');
    assert.equal(manifestOk(goodManifest()), true, 'good');
    assert.equal(manifestOk({ ...goodManifest(), dependencies: {} }), true, 'empty dependencies is fine');
});

test('PIN installed lite-utils package.json: name + version', { skip }, () => {
    const p = readJson(pkgUrl('package.json'));
    assert.deepEqual([p.name, p.version], ['@zakkster/lite-utils', '1.5.0']);
    assert.equal(installedOk(p), true);
});

test('TEETH installed predicate: other versions and names rejected', () => {
    assert.equal(installedOk({ name: NAME, version: '1.5.1' }), false);
    assert.equal(installedOk({ name: NAME, version: '1.4.3' }), false);
    assert.equal(installedOk({ name: NAME, version: '^1.5.0' }), false);
    assert.equal(installedOk({ name: '@zakkster/lite-utilz', version: VERSION }), false);
    assert.equal(installedOk({ name: NAME, version: VERSION }), true);
});

test('PIN npm scripts: exact `node test/tools/lite-utils-run.mjs <file>` text', () => {
    const pkg = readJson(new URL('../package.json', import.meta.url));
    assert.equal(pkg.scripts['bytecode-budget'], 'node test/tools/lite-utils-run.mjs bytecode-budget.sh');
    assert.equal(pkg.scripts['inline-budget-diff'], 'node test/tools/lite-utils-run.mjs inlining-budget-diff.sh');
    assert.equal(pkg.scripts['import-audit'], 'node test/tools/lite-utils-run.mjs import-audit.sh');
    assert.equal(scriptsOk(pkg), true);
});

test('TEETH scripts predicate: a direct `bash node_modules/@zakkster/lite-utils/<file>` or any drift fails', () => {
    const good = () => ({ scripts: { ...SCRIPTS } });
    assert.equal(scriptsOk(good()), true, 'control');
    for (const [k, v] of Object.entries(SCRIPTS)) {
        const file = v.split(' ').pop();
        for (const bad of ['bash node_modules/@zakkster/lite-utils/' + file, v + ' ', v + ' --x', 'node test/tools/lite-utils-run.mjs', 'node test/tools/lite-utils-run.mjs other.sh']) {
            const p = good(); p.scripts[k] = bad;
            assert.equal(scriptsOk(p), false, k + ': ' + bad);
        }
        const gone = good(); delete gone.scripts[k];
        assert.equal(scriptsOk(gone), false, k + ': missing');
    }
    assert.equal(scriptsOk({}), false, 'no scripts');
});

test('the finder LITE_UTILS_VERSION and LITE_UTILS_NAME equal the manifest pin', () => {
    const pkg = readJson(new URL('../package.json', import.meta.url));
    assert.equal(LITE_UTILS_VERSION, pkg.devDependencies[NAME]);
    assert.equal(LITE_UTILS_VERSION, '1.5.0');
    assert.equal(LITE_UTILS_NAME, NAME);
    assert.notEqual(LITE_UTILS_VERSION, '1.5.1', 'teeth: a drifted constant would differ from the pin');
});

test('PIN Yggdrasil.js: no "lite-utils" and no import statement (the tooling never reaches the shipped file)', () => {
    const text = readFileSync(new URL('../Yggdrasil.js', import.meta.url), 'utf8');
    assert.equal(mainFileOk(text), true);
});

test('TEETH main-file predicate: a literal import line or a lite-utils mention fails it', () => {
    const base = 'export const X = 1;\n';
    assert.equal(mainFileOk(base), true, 'control');
    for (const bad of [
        'import { liteUtilsScript } from "./test/tools/lite-utils.mjs";\n' + base,
        "import x from 'y';\n" + base,
        'import "side-effect";\n' + base,
        '  import * as ns from "z";\n' + base,
        'const m = await import("x");\n' + base,
        base + '// see @zakkster/lite-utils\n',
    ]) assert.equal(mainFileOk(bad), false, bad);
});

test('PIN package.json: dependencies absent or empty, files[] has no test/ path', () => {
    const pkg = readJson(new URL('../package.json', import.meta.url));
    assert.deepEqual(Object.keys(pkg.dependencies ?? {}), []);
    assert.equal(filesOk(pkg), true);
});

test('TEETH files predicate: test/, ./test/ and test/tools/... entries fail it', () => {
    assert.equal(filesOk({ files: ['Yggdrasil.js', 'LICENSE'] }), true, 'control');
    for (const bad of ['test', 'test/', 'test/tools/lite-utils.mjs', './test/x.mjs']) {
        assert.equal(filesOk({ files: ['Yggdrasil.js', bad] }), false, bad);
    }
    assert.equal(filesOk({}), false, 'no files array');
});
