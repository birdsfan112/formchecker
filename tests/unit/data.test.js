/**
 * Data tests — calibration, workout history, export, templates, and how the app treats
 * anything it reads back from storage or from a file (never trusted, always cleaned).
 * Runs against the real code in index.html (see ../harness.js).
 */
const { section, test, assert, assertEquals, same, includes } = require('../framework');
const { boot } = require('../harness');
const poses = require('../poses');

const TODAY = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const KNOWN_KEYS = ['formcheck_sessions', 'formcheck_templates', 'formcheck_calibration', 'formcheck_prefs'];

const pu = (elbow) => poses.pushup({ elbow });
const sq = (knee) => poses.squat({ knee });
function sweep(app, make, from, to, steps = 6, stepMs = 70) {
  for (let i = 1; i <= steps; i++) app.frame(make(from + (to - from) * i / steps), stepMs);
}
function doRep(app, make, top, bottom, o = {}) {
  sweep(app, make, top, bottom, o.steps || 6, o.stepMs || 70);
  app.hold(make(bottom), 210);
  sweep(app, make, bottom, top, o.steps || 6, o.stepMs || 70);
  app.hold(make(top), 280);
}
/** Do a whole set and tap Finish. */
function doSet(app, id, make, top, bottom, reps) {
  app.startSet(id);
  app.hold(make(top), 350);
  for (let i = 0; i < reps; i++) doRep(app, make, top, bottom);
  app.click('btn-finish');
}

// ===========================================================================
section('Calibration data');

test('garbage in, standard targets out', () => {
  const { api } = boot();
  for (const bad of [null, undefined, 42, 'text', [], [1, 2], true]) {
    const { cal, accepted } = api.sanitizeCalibration(bad);
    assertEquals(accepted, 0, `nothing accepted from ${JSON.stringify(bad)}`);
    same(cal, api.defaultCalibration, 'defaults returned');
  }
});

test('keeps sane numbers, clamps wild ones, drops unknown exercises and keys', () => {
  const { api } = boot();
  const { cal, accepted } = api.sanitizeCalibration({
    pushup: { elbow_down: 95, elbow_up: 155, extra: 'ignored' },
    squat: { knee_down: -500, knee_up: 9999 },
    lunge: { knee_down: 'ninety', knee_up: NaN },
    madeup: { a: 1 },
  });
  same(cal.pushup, { elbow_down: 95, elbow_up: 155 }, 'valid values kept, extra key dropped');
  same(cal.squat, { knee_down: 20, knee_up: 179 }, 'clamped to 20°–179°');
  same(cal.lunge, api.defaultCalibration.lunge, 'non-numbers fall back to defaults');
  assert(!('madeup' in cal), 'unknown exercise dropped');
  assertEquals(accepted, 2, 'two exercises accepted');
});

test('a depth/lockout pair the wrong way round is refused (it would make reps uncountable)', () => {
  const { api } = boot();
  const d = api.defaultCalibration;
  same(api.sanitizeCalibration({ pushup: { elbow_down: 150, elbow_up: 100 } }).cal.pushup, d.pushup, 'reversed');
  same(api.sanitizeCalibration({ pushup: { elbow_down: 120, elbow_up: 125 } }).cal.pushup, d.pushup, 'too close together');
  same(api.sanitizeCalibration({ glutebridge: { hip_down: 100, hip_up: 160 } }).cal.glutebridge, d.glutebridge, 'glute bridge runs the other way');
  same(api.sanitizeCalibration({ glutebridge: { hip_down: 160, hip_up: 100 } }).cal.glutebridge, { hip_down: 160, hip_up: 100 }, 'and its correct order is accepted');
  same(api.sanitizeCalibration({ bandpullapart: { wrist_center: 0.1, wrist_spread: 9 } }).cal.bandpullapart, { wrist_center: 0.1, wrist_spread: 1.5 }, 'fractions clamp to their own range');
});

test('a booby-trapped file cannot tamper with the app (prototype pollution)', () => {
  const app = boot();
  const evil = JSON.parse('{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"pushup":{"elbow_down":95,"elbow_up":155,"__proto__":{"polluted":"yes"}}}');
  const { cal } = app.api.sanitizeCalibration(evil);
  assertEquals(app.run('({}).polluted'), undefined, 'no pollution inside the page');
  assertEquals(({}).polluted, undefined, 'nor outside');
  same(Object.keys(cal).sort(), Object.keys(app.api.defaultCalibration).sort(), 'only known exercises come out');
  same(cal.pushup, { elbow_down: 95, elbow_up: 155 }, 'the legitimate part still loads');
});

test('calibration is saved on the device and survives a reload (it used to be lost)', () => {
  const first = boot();
  first.api.getCalibration().squat.knee_down = 92;
  first.api.persistCalibration();
  const second = boot({ storage: first.savedData() });
  assertEquals(second.api.getCalibration().squat.knee_down, 92, 'restored');
  assert(second.api.state.calibratedAt > 0, 'remembers when');
  assertEquals(second.text('btn-jump-workout'), 'Start Workout', 'welcome screen leads with starting');
  assertEquals(second.text('btn-calibrate'), 'Recalibrate', 'and offers recalibrating');
  assert(second.text('cal-status').startsWith('Calibrated to your range on '), 'settings shows it');
});

test('corrupted saved data never stops the app from loading', () => {
  for (const junk of ['not json{', '[]', 'null', '{"data":5}', '{"v":2,"data":{"pushup":{"elbow_down":"x"}}}', '"<script>"']) {
    const app = boot({ storage: Object.fromEntries(KNOWN_KEYS.map(k => [k, junk])) });
    same(app.api.getCalibration(), app.api.defaultCalibration, `calibration falls back (${junk})`);
    same(app.api.loadHistory(), [], 'history is empty');
    same(app.api.loadTemplates(), [], 'templates are empty');
    assertEquals(app.api.prefs.restSec, 45, 'preferences keep their defaults');
    assertEquals(app.text('btn-jump-workout'), 'Jump to Workout', 'welcome screen renders');
  }
});

test('load a calibration file: current format', () => {
  const app = boot();
  app.click('btn-settings');
  app.chooseFile('cal-file-input', JSON.stringify({ app: 'formcheck', v: 2, savedAt: 1, data: { pushup: { elbow_down: 92, elbow_up: 158 } } }));
  assertEquals(app.api.getCalibration().pushup.elbow_down, 92, 'applied');
  assert(app.storage.data.has('formcheck_calibration'), 'and saved on this device');
  assertEquals(app.text('toast'), 'Calibration loaded', 'confirmed on screen');
  includes(app.spoken, 'Calibration loaded', 'and out loud');
});

test('load a calibration file: the older bare format still works', () => {
  const app = boot();
  app.chooseFile('cal-file-input', JSON.stringify({ squat: { knee_down: 95, knee_up: 165 } }));
  same(app.api.getCalibration().squat, { knee_down: 95, knee_up: 165 }, 'applied');
});

test('bad calibration files are refused with a clear message, and change nothing', () => {
  const app = boot();
  const cases = [
    [{ size: 70000, text: '{}' }, 'That file is too big to be a calibration file'],
    ['{ this is not json', 'Not a valid calibration file'],
    ['{"hello":"world"}', 'No usable calibration found in that file'],
    ['[1,2,3]', 'No usable calibration found in that file'],
    [{ size: 10, fail: true }, 'Could not read that file'],
  ];
  for (const [file, message] of cases) {
    app.chooseFile('cal-file-input', file);
    assertEquals(app.text('toast'), message, 'message');
    same(app.api.getCalibration(), app.api.defaultCalibration, 'calibration untouched');
    assert(!app.storage.data.has('formcheck_calibration'), 'nothing saved');
  }
});

test('welcome screen: loading a calibration file goes straight to the workout', async () => {
  const app = boot();
  app.chooseFile('welcome-cal-input', JSON.stringify({ pushup: { elbow_down: 92, elbow_up: 158 } }));
  await app.flush();
  assertEquals(app.api.state.cameraRunning, true, 'camera started');
  assertEquals(app.visible('camera-permission'), false, 'welcome screen gone');
  const refused = boot();
  refused.chooseFile('welcome-cal-input', 'nonsense');
  await refused.flush();
  assertEquals(refused.api.state.cameraRunning, false, 'a bad file does not start anything');
});

test('"Reset" goes back to the standard targets and forgets the saved ones', () => {
  const app = boot();
  app.api.getCalibration().squat.knee_down = 92;
  app.api.persistCalibration();
  app.click('btn-reset-cal');
  same(app.api.getCalibration(), app.api.defaultCalibration, 'defaults');
  assert(!app.storage.data.has('formcheck_calibration'), 'saved copy removed');
  assert(app.text('cal-status').startsWith('Using standard depth targets'), 'status updated');
});

test('"Save file" downloads the calibration as JSON', () => {
  const app = boot();
  app.click('btn-save-cal');
  assertEquals(app.downloads.length, 1, 'one download');
  const payload = JSON.parse(app.downloads[0].parts[0]);
  assertEquals(payload.app, 'formcheck', 'tagged');
  same(payload.data, app.api.defaultCalibration, 'contains the thresholds and nothing else');
});

// ===========================================================================
section('Guided calibration');

test('thresholds come from your own range: 8° above your bottom, 5° below your top', () => {
  const { api } = boot();
  same(api.computeWarmupThresholds([80, 84, 82], [170, 168]), { depthThreshold: 90, extensionThreshold: 164 }, 'typical');
  assertEquals(api.computeWarmupThresholds([], [170]), null, 'no reps measured, no result');
  same(api.computeWarmupThresholds([140], [150]), { depthThreshold: 135, extensionThreshold: 155 }, 'very shallow range is capped and kept 20° apart');
  same(api.computeWarmupThresholds([85], []), { depthThreshold: 93, extensionThreshold: null }, 'no top measured: keep the standard one');
});

test('six reps calibrate eight exercises', () => {
  const { api } = boot();
  api.applyAllCalibrationResults({
    squat: { depthThreshold: 90, extensionThreshold: 164 },
    pushup: { depthThreshold: 95, extensionThreshold: 158 },
  });
  const c = api.getCalibration();
  same(c.squat, { knee_down: 90, knee_up: 164 }, 'squat');
  same(c.lunge, { knee_down: 100, knee_up: 159 }, 'lunge: a little shallower than the squat');
  same(c.pistol, { knee_down: 80, knee_up: 164 }, 'pistol: a little deeper');
  same(c.pushup, { elbow_down: 95, elbow_up: 158 }, 'push-up');
  same(c.pullup, { elbow_top: 75, elbow_bottom: 158 }, 'pull-up');
  for (const id of ['pike', 'dip', 'row']) same(c[id], { elbow_down: 95, elbow_up: 158 }, id);
  // and the result is always something the sanitizer would accept back
  assertEquals(api.sanitizeCalibration(JSON.parse(JSON.stringify(c))).accepted, 8, 'round-trips through the sanitizer');
});

test('the whole guided calibration, done with SLOW reps (slow reps used to be missed)', async () => {
  const app = boot();
  const { api } = app;
  await app.startCamera('calibrate');
  app.advance(900);
  assertEquals(api.state.workoutState, 'warmup', 'calibration started');
  assertEquals(api.state.exercise, 'squat', 'squats first');

  const slowReps = (make, top, bottom) => {
    app.hold(make(top), 2300);                       // line up and hold still for 2 s
    assertEquals(api.state.warmupSubPhase, 'countdown', 'hold detected');
    app.hold(make(top), 3200);                       // 3-2-1
    assertEquals(api.state.warmupSubPhase, 'tracking', 'now watching reps');
    for (let i = 0; i < 3; i++) {                    // ~2.8 s down, ~2.8 s up: about 2° per frame
      sweep(app, make, top, bottom, 40);
      app.hold(make(bottom), 280);
      sweep(app, make, bottom, top, 40);
      app.hold(make(top), 280);
    }
  };
  slowReps(sq, 172, 80);
  assertEquals(api.state.exercise, 'pushup', 'then push-ups');
  app.advance(900);
  slowReps(pu, 165, 85);

  const cal = api.getCalibration();
  assertEquals(cal.squat.knee_down, 88, 'squat depth = your bottom (80°) + 8°');
  assertEquals(cal.squat.knee_up, 167, 'squat lockout = your top (172°) − 5°');
  assertEquals(cal.pushup.elbow_down, 93, 'push-up depth = 85° + 8°');
  assertEquals(cal.pushup.elbow_up, 160, 'push-up lockout = 165° − 5°');
  assert(app.storage.data.has('formcheck_calibration'), 'saved on the device');
  includes(app.spoken, 'Calibration complete', 'announced');
  app.advance(2000);
  assertEquals(api.state.workoutState, 'idle', 'back to ready');
  assertEquals(api.state.exercise, 'pushup', 'on the exercise you had selected');
  assertEquals(app.text('rep-counter'), '0', 'counter reset');
});

test('camera jitter while standing still is not mistaken for calibration reps', async () => {
  const app = boot();
  await app.startCamera('calibrate');
  app.advance(900);
  app.hold(sq(172), 2300); app.hold(sq(172), 3200);
  for (let i = 0; i < 60; i++) app.frame(sq(172 - (i % 2 ? 6 : 0) - (i % 7 === 0 ? 30 : 0)));   // ±6° wobble plus single-frame spikes
  assertEquals(app.api.state.warmupValleys.length, 0, 'no rep bottoms recorded');
  assertEquals(app.api.state.warmupCalStep, 0, 'still on the first exercise');
  assertEquals(app.api.state.exercise, 'squat', 'still waiting for real squats');
});

test('shaky tracking during slow, real calibration reps does not spoil the measurement', async () => {
  const app = boot();
  await app.startCamera('calibrate');
  app.advance(900);
  app.hold(sq(172), 2300); app.hold(sq(172), 3200);
  // About 1° of real movement per frame, with ±4° of camera wobble on top of it.
  const noise = [4, -4, 3, -3, 4, -2, -4, 2];
  let n = 0;
  const shaky = (knee) => sq(knee + noise[n++ % noise.length]);
  for (let i = 0; i < 3; i++) {
    sweep(app, shaky, 172, 80, 90);
    for (let k = 0; k < 4; k++) app.frame(shaky(80));
    sweep(app, shaky, 80, 172, 90);
    for (let k = 0; k < 4; k++) app.frame(shaky(172));
    if (i < 2) assertEquals(app.api.state.warmupReps, i + 1, `after real rep ${i + 1} the count is ${i + 1}`);
  }
  assertEquals(app.api.state.exercise, 'pushup', 'three reps were counted — no more, no fewer');
  const depth = app.api.state.warmupResults.squat.depthThreshold;
  assert(depth >= 80 && depth <= 92, `depth target ${depth}° reflects the real bottom (80°), not a wobble on the way down`);
});

test('calibration can be cancelled, and puts things back', async () => {
  const app = boot();
  app.api.selectExercise('lunge', { silent: true });
  await app.startCamera('calibrate');
  app.advance(900);
  assertEquals(app.api.state.workoutState, 'warmup', 'started');
  assertEquals(app.text('btn-cancel'), 'Cancel calibration', 'button says what it cancels');
  app.click('btn-cancel');
  assertEquals(app.api.state.workoutState, 'idle', 'stopped');
  assertEquals(app.api.state.exercise, 'lunge', 'back on the original exercise');
  same(app.api.getCalibration(), app.api.defaultCalibration, 'nothing changed');
});

// ===========================================================================
section('Workout history');

test('finishing a set logs it and saves it straight away', () => {
  const app = boot();
  doSet(app, 'pushup', pu, 165, 85, 3);
  const entry = app.api.state.log[0];
  assertEquals(entry.exercise, 'Push-ups', 'name');
  assertEquals(entry.id, 'pushup', 'id');
  assertEquals(entry.reps, 3, 'reps');
  assert(entry.avgScore >= 90 && entry.avgScore <= 100, `form score ${entry.avgScore}`);
  assert(entry.depth >= 100, `depth ${entry.depth}% of target`);
  assert(entry.tempo > 0.5 && entry.tempo < 3, `tempo ${entry.tempo}s per rep`);
  assertEquals(app.text('set-count'), '1', 'sets on screen');
  assertEquals(app.text('total-reps'), '3', 'total reps on screen');
  const saved = JSON.parse(app.storage.data.get('formcheck_sessions'));
  assertEquals(saved.length, 1, 'one session saved');
  assertEquals(saved[0].date, TODAY, 'dated today');
  assertEquals(saved[0].sets[0].reps, 3, 'with the set');
});

test("a refresh mid-workout keeps today's sets", () => {
  const first = boot();
  doSet(first, 'pushup', pu, 165, 85, 3);
  const second = boot({ storage: first.savedData() });
  assertEquals(second.text('set-count'), '1', 'sets restored');
  assertEquals(second.text('total-reps'), '3', 'reps restored');
  assertEquals(second.api.state.log.length, 1, 'log restored');
  doSet(second, 'squat', sq, 172, 85, 2);
  const saved = JSON.parse(second.storage.data.get('formcheck_sessions'));
  assertEquals(saved.length, 1, 'still one session for today');
  assertEquals(saved[0].sets.length, 2, 'now with both sets');
});

test('timed holds are logged too (plank sets used to vanish)', () => {
  const app = boot();
  app.startSet('plank');
  app.hold(poses.plank(), 12300, 100);
  app.click('btn-finish');
  const entry = app.api.state.log[0];
  assertEquals(entry.exercise, 'Plank', 'logged');
  assertEquals(entry.reps, '0:12', 'as a time');
  assertEquals(entry.secs, 12, 'with the seconds');
  assertEquals(app.text('total-reps'), '0', 'a hold adds no reps to the total');
  assertEquals(app.text('set-count'), '1', 'but it is a set');
  includes(app.spoken, '12 seconds — well done!', 'spoken summary');
  assertEquals(app.text('summary-count'), '0:12', 'summary card shows the time');
});

test('an empty set is not logged', () => {
  const app = boot();
  app.startSet('pushup');
  app.click('btn-finish');
  assertEquals(app.api.state.log.length, 0, 'nothing logged');
  assertEquals(app.text('toast'), 'No reps counted — set not logged', 'and it says so');
  assertEquals(app.api.state.workoutState, 'idle', 'back to ready');
  assertEquals(app.visible('rest-screen'), false, 'no rest timer for nothing');
});

test('storage full or blocked (private browsing): the workout carries on', () => {
  const app = boot();
  app.storage.failWrites = true;
  doSet(app, 'pushup', pu, 165, 85, 2);
  assertEquals(app.api.state.log.length, 1, 'set is still in the session');
  assertEquals(app.text('set-count'), '1', 'and on screen');
  app.click('btn-settings'); app.click('btn-voice');   // settings still work
  assertEquals(app.api.state.voiceEnabled, false, 'toggle works without storage');
});

test('saved history is cleaned on the way in', () => {
  const { api } = boot();
  same(api.sanitizeSet({ exercise: 'Push-ups', reps: 12, avgScore: 88, time: '09:15' }),
    { exercise: 'Push-ups', reps: 12, avgScore: 88, time: '09:15' }, 'a normal set passes');
  same(api.sanitizeSet({ exercise: 'Plank', reps: '1:05', avgScore: '--', time: '', secs: 65, id: 'plank' }),
    { exercise: 'Plank', reps: '1:05', avgScore: '--', time: '', id: 'plank', secs: 65 }, 'a timed hold passes');
  for (const bad of [null, 'x', {}, { exercise: '', reps: 3 }, { exercise: 'A', reps: 'lots' }, { exercise: 'A', reps: {} }, { exercise: 5, reps: 3 }, { exercise: 'A', reps: Infinity }]) {
    assertEquals(api.sanitizeSet(bad), null, `rejected: ${JSON.stringify(bad)}`);
  }
  const clipped = api.sanitizeSet({ exercise: 'x'.repeat(500), reps: 1e9, avgScore: 5000, time: 'y'.repeat(500), id: 'nope', depth: -4, extra: { nested: true } });
  assertEquals(clipped.exercise.length, 60, 'long names are cut');
  assertEquals(clipped.reps, 10000, 'absurd numbers are capped');
  assertEquals(clipped.avgScore, 100, 'scores stay 0–100');
  assertEquals(clipped.time.length, 16, 'long times are cut');
  assert(!('id' in clipped) && !('extra' in clipped), 'unknown ids and fields are dropped');
  assertEquals(clipped.depth, 0, 'negative numbers are floored');
});

test('history keeps the last 90 sessions and skips broken ones', () => {
  const { api } = boot();
  const good = (i) => ({ date: `Day ${i}`, timestamp: i, sets: [{ exercise: 'Squats', reps: i + 1, avgScore: 80, time: '' }] });
  const raw = [];
  for (let i = 0; i < 120; i++) raw.push(good(i));
  const out = api.sanitizeHistory(raw);
  assertEquals(out.length, 90, 'capped at 90');
  assertEquals(out[0].date, 'Day 30', 'oldest dropped first');
  const messy = api.sanitizeHistory([
    null, 'x', { date: 'no sets' }, { date: 'empty', sets: [] }, { date: 'bad sets', sets: [{ nope: 1 }] }, { date: 7, sets: [good(1).sets[0]] },
    { date: 'mixed', timestamp: 'yesterday', extra: true, sets: [{ exercise: 'Squats', reps: 5, avgScore: 80, time: '', junk: [1, 2] }, { broken: true }, 'nope'] },
  ]);
  same(messy, [{ date: 'mixed', timestamp: 0, sets: [{ exercise: 'Squats', reps: 5, avgScore: 80, time: '' }] }],
    'broken sessions are skipped; good sets inside a messy session are kept, cleaned');
  same(api.sanitizeHistory({ not: 'an array' }), [], 'wrong shape gives an empty history');
});

test('text from storage is shown as plain text, never as page markup', () => {
  const hostile = '<img src=x onerror=alert(1)>';
  const app = boot({ storage: {
    formcheck_sessions: JSON.stringify([{ date: 'Jan 1, 2026', timestamp: 1, sets: [{ exercise: hostile, reps: 5, avgScore: 80, time: hostile }] }]),
    formcheck_templates: JSON.stringify([{ name: hostile, exercises: ['pushup'], saved: 1 }]),
  } });
  app.click('btn-log');
  const row = app.$('history-entries').querySelector('.log-entry-exercise');
  assertEquals(row.textContent, hostile, 'the name appears as written');
  assertEquals(app.doc.querySelectorAll('img').length, 0, 'and created no image element');
  app.click('btn-templates');
  assertEquals(app.$('template-list').querySelector('.template-name').textContent, hostile, 'same for template names');
  assertEquals(app.doc.querySelectorAll('img').length, 0, 'still no image element');
});

test('an exercise called "constructor" or "__proto__" is just a name to the chart', () => {
  const { api } = boot();
  const totals = api.aggregateRepsByExercise({ sets: [
    { exercise: 'constructor', reps: 5 }, { exercise: '__proto__', reps: 3 }, { exercise: 'Squats', reps: 4 }, { exercise: 'constructor', reps: 2 },
  ] });
  assertEquals(totals.constructor, 7);
  assertEquals(totals.Squats, 4);
  assertEquals(Object.keys(totals).length, 3, 'three names, three totals');
});

// ===========================================================================
section('Export');

test('every spreadsheet cell is quoted', () => {
  const { api } = boot();
  assertEquals(api.csvCell('Apr 3, 2026'), '"Apr 3, 2026"', 'a comma inside a date no longer splits the row');
  assertEquals(api.csvCell('say "hi"'), '"say ""hi"""', 'quotes are doubled');
  assertEquals(api.csvCell(null), '""', 'empty');
  assertEquals(api.csvCell(12), '"12"', 'numbers');
});

test('cells cannot run as formulas when the file is opened in Excel or Sheets', () => {
  const { api } = boot();
  for (const start of ['=', '+', '-', '@', '\t', '\r']) {
    const cell = api.csvCell(start + 'HYPERLINK("http://evil","click")');
    assert(cell.startsWith(`"'${start}`), `a cell starting with ${JSON.stringify(start)} gets a leading apostrophe`);
  }
  assertEquals(api.csvCell('Push-ups'), '"Push-ups"', 'a dash in the middle is left alone');
});

test('CSV export: header, one row per set, hostile names defused', () => {
  const { api } = boot();
  const csv = api.buildCSVExport([
    { date: 'Apr 3, 2026', sets: [
      { exercise: 'Push-ups', reps: 12, avgScore: 88, time: '09:15' },
      { exercise: 'Plank', reps: '1:05', avgScore: '--', time: '09:20' },
      { exercise: '=cmd|calc', reps: 1, avgScore: 50, time: '' },
    ] },
  ]).split('\n');
  assertEquals(csv[0], 'Date,Exercise,Reps,"Form Score",Time', 'header');
  assertEquals(csv[1], '"Apr 3, 2026","Push-ups",12,88,"09:15"', 'numeric set');
  assertEquals(csv[2], '"Apr 3, 2026","Plank","1:05",,"09:20"', 'timed set, no score');
  assertEquals(csv[3], '"Apr 3, 2026","\'=cmd|calc",1,50,""', 'formula defused');
  assertEquals(csv.length, 4, 'row count');
});

test('export buttons download the saved history', () => {
  const app = boot();
  app.click('btn-export-csv');
  assertEquals(app.text('toast'), 'Nothing to export yet', 'nothing to export at first');
  assertEquals(app.downloads.length, 0, 'no empty file');
  doSet(app, 'pushup', pu, 165, 85, 2);
  app.click('btn-export-csv');
  app.click('btn-export-json');
  assertEquals(app.downloads.length, 2, 'two files');
  assertEquals(app.downloads[0].type, 'text/csv', 'csv');
  assert(app.downloads[0].parts[0].split('\n')[1].includes('"Push-ups",2,'), 'csv has the set');
  same(JSON.parse(app.downloads[1].parts[0]), app.api.loadHistory(), 'json is the history');
});

test('chart totals count reps per exercise and leave timed holds out', () => {
  const { api } = boot();
  same(api.aggregateRepsByExercise({ sets: [
    { exercise: 'Push-ups', reps: 10 }, { exercise: 'Squats', reps: 15 },
    { exercise: 'Push-ups', reps: 8 }, { exercise: 'Plank', reps: '0:45' }, { exercise: 'Squats', reps: 0 },
  ] }), { 'Push-ups': 18, 'Squats': 15 }, 'totals');
});

// ===========================================================================
section('Templates');

test('the Templates sheet opens (it used to crash the moment you tapped it)', () => {
  const app = boot();
  app.click('btn-templates');
  assertEquals(app.visible('template-modal'), true, 'open');
  assertEquals(app.text('template-list'), 'No saved templates yet.', 'empty state');
  assertEquals(app.$('btn-save-template').disabled, true, 'nothing to save before the first set');
  assertEquals(app.visible('template-save-hint'), true, 'and it explains why');
});

test("save today's exercises as a template, then follow it set by set", () => {
  const app = boot();
  const { api } = app;
  doSet(app, 'pushup', pu, 165, 85, 2);
  doSet(app, 'squat', sq, 172, 85, 2);
  doSet(app, 'pushup', pu, 165, 85, 2);     // a repeat does not add the exercise twice
  same(api.todaysExerciseIds(), ['pushup', 'squat'], "today's exercises, in order");

  app.click('btn-templates');
  app.click('btn-save-template');
  assertEquals(app.text('toast'), 'Give the template a name first', 'needs a name');
  app.$('template-name-input').value = '  Morning  ';
  app.click('btn-save-template');
  assertEquals(app.text('toast'), 'Template saved', 'saved');
  same(api.loadTemplates().map(t => [t.name, t.exercises]), [['Morning', ['pushup', 'squat']]], 'stored, name trimmed');

  app.$('template-list').querySelector('.btn-go').click();     // "Load"
  assertEquals(app.visible('template-modal'), false, 'sheet closes');
  assertEquals(api.state.exercise, 'pushup', 'first exercise selected');
  assertEquals(app.text('template-badge'), 'Morning: Push-ups → Squats', 'badge shows the plan');

  doSet(app, 'pushup', pu, 165, 85, 2);
  assertEquals(api.state.exercise, 'squat', 'moves on to the next exercise');
  assertEquals(app.text('rest-sub'), 'Next: Squats', 'rest screen says what is next');
  assertEquals(app.text('template-badge'), 'Morning: Squats', 'badge updates');
  doSet(app, 'squat', sq, 172, 85, 2);
  assertEquals(app.text('rest-sub'), 'Template finished — great work', 'finished');
  assertEquals(api.state.activeTemplate, null, 'template cleared');
  assertEquals(app.visible('template-badge'), false, 'badge gone');
  app.advance(46000);
  includes(app.spoken, 'Workout complete! Great job!', 'and announced after the rest');
});

test('picking a different exercise by hand steps out of the template', () => {
  const app = boot();
  app.api.saveTemplate('Legs', ['squat', 'lunge']);
  app.api.applyTemplate(app.api.loadTemplates()[0]);
  app.click('btn-exercise-picker');
  app.$('exercise-picker-grid').querySelector('[data-exercise="plank"]').click();
  assertEquals(app.api.state.activeTemplate, null, 'template dropped');
  assertEquals(app.api.state.exercise, 'plank', 'your pick wins');
});

test('templates are cleaned on the way in, renamed in place, and can be deleted', () => {
  const app = boot();
  const { api } = app;
  same(api.sanitizeTemplates([
    { name: 'ok', exercises: ['pushup', 'not-an-exercise', 7, 'squat'], saved: 5 },
    { name: '   ', exercises: ['pushup'] },
    { name: 'empty', exercises: ['nope'] },
    { name: 'x'.repeat(100), exercises: ['plank'] },
    null, 'x', { exercises: ['pushup'] },
  ]), [
    { name: 'ok', exercises: ['pushup', 'squat'], saved: 5 },
    { name: 'x'.repeat(40), exercises: ['plank'], saved: 0 },
  ], 'unknown exercises, blank names and junk dropped');
  assertEquals(api.saveTemplate('', ['pushup']), false, 'no blank names');
  assertEquals(api.saveTemplate('A', []), false, 'no empty templates');
  api.saveTemplate('A', ['pushup']);
  api.saveTemplate('A', ['squat']);
  same(api.loadTemplates().map(t => t.exercises), [['squat']], 'saving the same name replaces it');
  app.click('btn-templates');
  app.$('template-list').querySelector('.btn-ghost').click();   // "Delete"
  same(api.loadTemplates(), [], 'deleted');
  assertEquals(app.text('template-list'), 'No saved templates yet.', 'list refreshed');
});

// ===========================================================================
section('What gets stored');

test('only four known keys are ever written, and no camera or body data', () => {
  const app = boot();
  doSet(app, 'pushup', pu, 165, 85, 3);
  app.api.saveTemplate('T', app.api.todaysExerciseIds());
  app.api.persistCalibration();
  app.click('btn-settings'); app.click('btn-voice');
  const keys = [...app.storage.data.keys()].sort();
  same(keys, KNOWN_KEYS.slice().sort(), 'exactly the four documented keys');
  const everything = [...app.storage.data.values()].join('\n');
  for (const word of ['visibility', 'poseLandmarks', 'landmark', '"x":', '"y":', 'blob:', 'data:image']) {
    assert(!everything.includes(word), `saved data contains no "${word}"`);
  }
});

test('"Clear all saved data" needs two taps, then wipes everything', () => {
  const app = boot();
  doSet(app, 'pushup', pu, 165, 85, 2);
  app.api.saveTemplate('T', ['pushup']);
  app.api.persistCalibration();
  app.click('btn-settings'); app.click('btn-mirror');
  assertEquals(app.storage.data.size, 4, 'all four keys present');

  app.click('btn-clear-data');
  assertEquals(app.text('btn-clear-data'), 'Tap again to erase everything', 'first tap only arms it');
  assertEquals(app.storage.data.size, 4, 'nothing erased yet');
  app.advance(4100);
  assertEquals(app.text('btn-clear-data'), 'Clear all saved data', 'and it disarms itself after 4 seconds');

  app.click('btn-clear-data'); app.click('btn-clear-data');
  assertEquals(app.storage.data.size, 0, 'everything erased');
  assertEquals(app.text('set-count'), '0', 'counters reset');
  assertEquals(app.api.state.log.length, 0, 'session log cleared');
  assertEquals(app.text('toast'), 'All saved data cleared', 'confirmed');
});

test('settings are remembered: voice, rest length, mirror, camera side', () => {
  const first = boot();
  first.click('btn-settings');
  first.click('btn-voice');
  first.click('btn-mirror');
  first.$('rest-options').querySelector('[data-sec="90"]').click();
  first.click('btn-flip-camera');
  const second = boot({ storage: first.savedData() });
  same({ ...second.api.prefs }, { voice: false, restSec: 90, facing: 'environment', mirror: false }, 'restored');
  assertEquals(second.api.state.voiceEnabled, false, 'voice stays off');
  const tampered = boot({ storage: { formcheck_prefs: JSON.stringify({ voice: 'yes', restSec: 99999, facing: 'sideways', mirror: 1 }) } });
  same({ ...tampered.api.prefs }, { voice: true, restSec: 45, facing: 'user', mirror: true }, 'nonsense values are ignored');
});
