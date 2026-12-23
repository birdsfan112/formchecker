#!/usr/bin/env node

/**
 * FormCheck test suite.  Run:  node tests.js   (add --quiet to list failures only)
 *
 * Two kinds of test live here:
 *   1. Unit tests in tests/unit/*.test.js. They run the REAL code from index.html
 *      through tests/harness.js (a stand-in browser), so a bug in the app cannot hide
 *      behind a hand-copied test version of the function.
 *   2. Static guards below: they read the files on disk and check rules that must
 *      keep holding (no duplicated patterns, security policy present, vendored model
 *      files unchanged, ...).
 *
 * Real-device behaviour (camera, voice, the pose model on a phone) is NOT covered
 * here — see docs/specs/refresh-2026-12.md for the phone checklist.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { section, test, assert, assertEquals, run } = require('./tests/framework');

// ----- unit tests (each file registers its own tests) -----
const unitDir = path.join(__dirname, 'tests', 'unit');
for (const file of fs.readdirSync(unitDir).filter(f => f.endsWith('.test.js')).sort()) {
  require(path.join(unitDir, file));
}

// ===== STATIC-ANALYSIS GUARDS =====
const INDEX_SRC = require('./tests/harness').INDEX_HTML;   // the same file the unit tests run

// The JS region only (between <script> and </script>), minus comment-only lines, so
// CSS colours and comments describing an old pattern are not false positives.
function jsRegion(src) {
  const start = src.indexOf('<script>');
  const end   = src.lastIndexOf('</script>');
  if (start < 0 || end < 0) throw new Error('Could not locate <script> region in index.html');
  return src.slice(start, end)
    .split('\n')
    .filter(line => !/^\s*\/\//.test(line))
    .join('\n');
}

// Remove a `const NAME = { ... };` block (brace-counted, so nested objects are fine).
function stripConstBlock(js, varName) {
  const decl = `const ${varName} = {`;
  const i = js.indexOf(decl);
  if (i < 0) return js;
  let depth = 0;
  for (let j = i + decl.length - 1; j < js.length; j++) {
    if (js[j] === '{') depth++;
    else if (js[j] === '}') {
      depth--;
      if (depth === 0) {
        let end = j + 1;
        while (end < js.length && /[\s;]/.test(js[end])) end++;
        return js.slice(0, i) + js.slice(end);
      }
    }
  }
  return js;
}

section('Static guards');

test('backlog #6: form-check eval loop appears exactly once (in evaluateFormChecks helper)', () => {
  const matches = jsRegion(INDEX_SRC).match(/check\.check\(/g) || [];
  assertEquals(matches.length, 1,
    `Expected exactly one call to check.check( — duplication has reappeared (${matches.length} matches). Restore the evaluateFormChecks helper.`);
});

test('backlog #8: id: \'goDeeper\' appears exactly once (in makeGoDeeper factory)', () => {
  const matches = jsRegion(INDEX_SRC).match(/id:\s*['"]goDeeper['"]/g) || [];
  assertEquals(matches.length, 1,
    `Expected exactly one inline 'goDeeper' id literal — inline duplication has reappeared (${matches.length} matches). Use makeGoDeeper().`);
});

test('backlog #9: COLORS palette literals do not appear outside COLORS/EXERCISE_COLORS', () => {
  let js = jsRegion(INDEX_SRC);
  js = stripConstBlock(js, 'COLORS');
  js = stripConstBlock(js, 'EXERCISE_COLORS');
  const palette = [
    `'#4ade80'`, `'#fbbf24'`, `'#60a5fa'`, `'#fb923c'`,
    `'#8899aa'`, `'#eee'`, `'#888'`,
    `'rgba(74, 222, 128, 0.7)'`,
    `'rgba(74, 222, 128, 0.35)'`,
  ];
  for (const literal of palette) {
    assert(!js.includes(literal),
      `Bare palette literal ${literal} found outside the COLORS / EXERCISE_COLORS definitions — add a COLORS.<key> entry and use it.`);
  }
});

test('backlog #10: no bare relative-path fetch(\'assets/...\') calls remain', () => {
  const bare = jsRegion(INDEX_SRC).match(/fetch\(\s*['"`]assets\//g) || [];
  assertEquals(bare.length, 0, `Bare fetch('assets/...') call found (${bare.length}).`);
});

test('the demo mannequin draws only with colours it is handed (no colour literals inside RIG)', () => {
  const js = jsRegion(INDEX_SRC);
  const start = js.indexOf('const RIG = (() => {');
  const end = js.indexOf('})();', start);
  assert(start > 0 && end > start, 'RIG block found');
  const rig = js.slice(start, end);
  assert(!/#[0-9a-fA-F]{3,8}\b/.test(rig) && !/rgba?\(/.test(rig), 'no hex or rgb() colour literals in the rig');
});

// ===== SECURITY GUARDS =====
section('Security guards');

test('the page declares a strict Content-Security-Policy', () => {
  const m = INDEX_SRC.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert(m, 'CSP meta tag present');
  const csp = m[1];
  for (const needed of ["default-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'none'"]) {
    assert(csp.includes(needed), `CSP has ${needed}`);
  }
  assert(!/'unsafe-eval'/.test(csp.replace(/'wasm-unsafe-eval'/g, '')), "CSP must not allow 'unsafe-eval' (only 'wasm-unsafe-eval' for the pose model)");
  assert(!/https?:/.test(csp), 'CSP allows no outside hosts');
  assert(INDEX_SRC.indexOf('Content-Security-Policy') < INDEX_SRC.indexOf('<style>'), 'CSP comes before any style or script');
});

test('the page loads nothing from other servers (no CDN, no fonts, no trackers)', () => {
  const urls = INDEX_SRC.match(/https?:\/\/[^\s"'<>)]+/g) || [];
  assertEquals(urls.length, 0, `index.html should contain no http(s) URLs at all, found: ${urls.slice(0, 3).join(', ')}`);
  const scripts = INDEX_SRC.match(/<script[^>]*\bsrc="([^"]+)"/g) || [];
  assertEquals(scripts.length, 1, 'exactly one external script tag');
  assert(scripts[0].includes('src="vendor/mediapipe-pose/pose.js"'), 'and it is the vendored pose model');
});

test('no HTML-string injection points in the app code', () => {
  const js = jsRegion(INDEX_SRC);
  for (const risky of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function', 'setTimeout(\'', 'setTimeout("']) {
    assert(!js.includes(risky), `"${risky}" must not be used — build elements with el()/textContent instead`);
  }
});

test('the app never sends data anywhere (no fetch / XHR / beacon / WebSocket in app code)', () => {
  const js = jsRegion(INDEX_SRC);
  for (const api of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'RTCPeerConnection', 'MediaRecorder']) {
    assert(!js.includes(api), `"${api}" found — the privacy promise is that video and data stay on the device`);
  }
});

test('the camera is requested without the microphone', () => {
  const js = jsRegion(INDEX_SRC);
  const calls = js.match(/getUserMedia\(\{[^}]*\}/g) || [];
  assertEquals(calls.length, 1, 'one getUserMedia call site');
  assert(/audio:\s*false/.test(calls[0]), 'audio: false');
});

test('vendored pose model files match their recorded checksums', () => {
  const dir = path.join(__dirname, 'vendor', 'mediapipe-pose');
  const sums = fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8').trim().split(/\r?\n/);
  assert(sums.length >= 9, 'checksum list present');
  const listed = new Set();
  for (const line of sums) {
    const [hash, name] = line.trim().split(/\s+\*?/);
    listed.add(name);
    const actual = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex');
    assertEquals(actual, hash, `${name} has been modified`);
  }
  for (const name of fs.readdirSync(dir)) {
    if (name === 'SHA256SUMS' || name === 'README.md') continue;
    assert(listed.has(name), `${name} is in vendor/ but not in SHA256SUMS`);
  }
});

test('certificates and keys stay out of git', () => {
  const ignore = fs.readFileSync(path.join(__dirname, '.gitignore'), 'utf8');
  assert(/^\*\.pem$/m.test(ignore), '*.pem is git-ignored');
  assert(/^\.env$/m.test(ignore), '.env is git-ignored');
});

test('the local server serves from an allow-list, and start.bat always uses it', () => {
  const py = fs.readFileSync(path.join(__dirname, 'server.py'), 'utf8');
  assert(/^ALLOWED_FILES = \{/m.test(py), 'server.py has an ALLOWED_FILES allow-list');
  assert(!py.includes('SimpleHTTPRequestHandler'), 'server.py must not use SimpleHTTPRequestHandler (it shares the whole folder)');
  const bat = fs.readFileSync(path.join(__dirname, 'start.bat'), 'utf8');
  const commands = bat.split(/\r?\n/).filter(line => !/^\s*(::|echo\b|rem\b)/i.test(line)).join('\n');
  assert(!/-m\s+http\.server/.test(commands), 'start.bat must not run "python -m http.server" (it shares the whole folder, private key included)');
  assert(/server\.py %MODE%/.test(commands), 'start.bat runs server.py in both modes');
  // behaviour itself is tested in tests/test_server.py (py -m unittest tests/test_server.py)
});

test('pipeline dependency floors include the yt-dlp security fixes', () => {
  const req = fs.readFileSync(path.join(__dirname, 'pipeline', 'requirements.txt'), 'utf8');
  const m = req.match(/^yt-dlp(?:\[[^\]]*\])?\s*>=\s*(\d+)\.(\d+)\.(\d+)/m);
  assert(m, 'yt-dlp has a minimum version');
  const v = Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
  assert(v >= 20260704, `yt-dlp floor ${m[1]}.${m[2]}.${m[3]} must be at least 2026.7.4`);
});

run('FormCheck — Test Suite');
