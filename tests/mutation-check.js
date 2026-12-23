#!/usr/bin/env node
/**
 * Do the tests bite?
 *
 * Breaks the app on purpose, one small change at a time, and checks that `node tests.js`
 * notices each one. A change the suite does NOT notice is a hole in the tests.
 *
 *   node tests/mutation-check.js
 *
 * index.html itself is never touched: each broken copy is written to the system temp
 * folder and the suite is pointed at it with the FORMCHECK_INDEX variable.
 * Takes a minute or so. Not part of the normal test run.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const original = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// [what breaks, text to find (must occur exactly once), replacement]
const MUTATIONS = [
  // --- form checking ---
  ['angles ignore the picture shape', `Math.atan2(c.y - b.y, (c.x - b.x) * frameAspect)`, `Math.atan2(c.y - b.y, (c.x - b.x))`],
  ['glitch guard off: instant bottom-to-top counts', `const MIN_RETURN_MS    = 180;`, `const MIN_RETURN_MS    = 0;`],
  ['glitch guard off: back-to-back reps count', `const MIN_CYCLE_MS     = 450;`, `const MIN_CYCLE_MS     = 0;`],
  ['half reps never flagged', `const PARTIAL_AT       = 0.5;`, `const PARTIAL_AT       = 5;`],
  ['hip-sag limit tightened past the phone-tested value', `const BODY_LINE_SAG = 135;`, `const BODY_LINE_SAG = 145;`],
  ['one bad frame is enough for a form fault', `const FAULT_PERSIST_MS = 300;`, `const FAULT_PERSIST_MS = 0;`],
  ['lost-tracking gate off', `if (best >= 0.3) return null;`, `if (best >= 0) return null;`],
  ['pull-up counts without the chin clearing', `function chinAboveHands(lm) { return lm[0].y < avgY(lm, 15, 16); }`, `function chinAboveHands(lm) { return true; }`],
  ['timed hold never pauses', `const MAX_GAP_MS = 600;`, `const MAX_GAP_MS = 6e9;`],
  ['calibration counts jitter as reps', `const WARMUP_REVERSAL = 10;`, `const WARMUP_REVERSAL = 1;`],
  ['calibration: single wild frames not smoothed', `const primaryAngle = median(state.warmupRecent);`, `const primaryAngle = state.warmupRecent[state.warmupRecent.length - 1];`],
  ['guide flickers: no hysteresis', `const visThreshold = state.lastPositioningAligned ? 0.30 : 0.45;`, `const visThreshold = 0.45;`],
  // --- flow ---
  ['cancelled countdown still starts the set', `if (newState !== 'countdown') clearCountdownTimers();`, ``],
  ['timed holds are not logged', `const logged = isTimed ? holdSecs >= 1 : state.reps > 0;`, `const logged = state.reps > 0;`],
  ['auto-start fires during the rest', `if (!state.isResting) detectAutoStart(lm);`, `detectAutoStart(lm);`],
  ['hand raise triggers instantly', `    if (elapsed > 2000) {`, `    if (elapsed > 0) {`],
  ['auto-start triggers instantly', `    if (elapsed > 3000) {`, `    if (elapsed > 0) {`],
  // --- voice ---
  ['voice ignores the off switch', `  if (!state.voiceEnabled) return;`, ``],
  ['voice: no once-per-rep gate', `  if (!force && state.spokenThisRep) return;`, ``],
  ['voice: same line repeats', `  if (text === state.lastSpokenText && now - state.lastSpokenTime < 6000) return;`, ``],
  // --- data safety ---
  ['calibration values not clamped', `cand[key] = def[key] > 2 ? clamp(v, 20, 179) : clamp(v, 0.02, 1.5);`, `cand[key] = v;`],
  ['reversed calibration pairs accepted', `if (Math.sign(gap) !== Math.sign(defGap) || Math.abs(gap) < minGap) continue;`, ``],
  ['oversized calibration files accepted', `if (file.size > CAL_FILE_MAX_BYTES) {`, `if (false) {`],
  ['CSV formula guard off', `if (/^[=+\\-@\\t\\r]/.test(s)) s = "'" + s;`, ``],
  ['history sets not cleaned', `const sets = s.sets.slice(0, 300).map(sanitizeSet).filter(Boolean);`, `const sets = s.sets.slice(0, 300);`],
  ['clear-data fires on the first tap', `if (!btn.classList.contains('armed')) {`, `if (false) {`],
  // --- camera and privacy ---
  ['microphone requested', `    audio: false,`, `    audio: true,`],
  ['camera left on behind another tab', `    stopStream();
    return;
  }
`, `    return;
  }
`],
  ['runs inside another site\'s frame', `if (window.top !== window.self) {`, `if (false) {`],
  ['frames sent while the page is hidden', `if (poseBusy || document.hidden || video.readyState < 2) return;`, `if (poseBusy || video.readyState < 2) return;`],
  ['overlapping frames sent to the model', `  if (poseBusy || document.hidden || video.readyState < 2) return;\n  lastSendAt = ts;\n  poseBusy = true;`, `  if (document.hidden || video.readyState < 2) return;\n  lastSendAt = ts;\n  poseBusy = true;`],
  ['a CDN script sneaks back in', `<script src="vendor/mediapipe-pose/pose.js"></script>`, `<script src="https://cdn.jsdelivr.net/npm/@mediapipe/pose/pose.js"></script>`],
  ['CSP loosened', `object-src 'none'`, `object-src *`],
  ['innerHTML used', `  $('summary-title').textContent = s.title;`, `  $('summary-title').innerHTML = s.title;`],
];

const tmp = path.join(os.tmpdir(), `formcheck-mutant-${process.pid}.html`);
let caught = 0;
const missed = [], broken = [];

for (const [name, find, replacement] of MUTATIONS) {
  const occurrences = original.split(find).length - 1;
  if (occurrences !== 1) { broken.push(`${name} (pattern found ${occurrences} times — update this script)`); continue; }
  fs.writeFileSync(tmp, original.replace(find, () => replacement));
  const run = spawnSync(process.execPath, [path.join(root, 'tests.js'), '--quiet'], {
    env: { ...process.env, FORMCHECK_INDEX: tmp }, encoding: 'utf8', timeout: 30000,
  });
  if (run.status === 0) { missed.push(name); console.log(`✗ NOT NOTICED  ${name}`); }
  else if (run.error) { caught++; console.log(`✓ noticed      ${name}  (the suite hung and was stopped — that counts)`); }
  else { caught++; console.log(`✓ noticed      ${name}`); }
}
try { fs.unlinkSync(tmp); } catch (e) { /* already gone */ }

console.log(`\n${caught} of ${MUTATIONS.length} deliberate breakages were noticed by the tests.`);
if (broken.length) console.log(`\nOut-of-date patterns:\n  ${broken.join('\n  ')}`);
if (missed.length) console.log(`\nHoles in the tests:\n  ${missed.join('\n  ')}`);
process.exit(missed.length || broken.length ? 1 : 0);
