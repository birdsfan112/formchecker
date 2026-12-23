/**
 * Engine tests — angle maths, rep counting, glitch guards, half reps, form-fault timing,
 * timed holds. Everything runs against the real code in index.html (see ../harness.js).
 */
const { section, test, assert, assertEquals, assertCloseTo, assertThrows, includes } = require('../framework');
const { boot } = require('../harness');
const poses = require('../poses');

// --- helpers: drive the app with a stream of pose frames, like the camera would ---
function sweep(app, make, from, to, steps = 6, stepMs = 70) {
  for (let i = 1; i <= steps; i++) app.frame(make(from + (to - from) * i / steps), stepMs);
}
function doRep(app, make, top, bottom, o = {}) {
  const ms = o.stepMs || 70;
  sweep(app, make, top, bottom, o.steps || 6, ms);
  app.hold(make(bottom), o.holdBottom === undefined ? 210 : o.holdBottom, ms);
  sweep(app, make, bottom, top, o.steps || 6, ms);
  app.hold(make(top), o.holdTop === undefined ? 280 : o.holdTop, ms);
}
function begin(id, make, top) {
  const app = boot();
  app.startSet(id);
  app.hold(make(top), 350);
  return app;
}
const pu = (elbow) => poses.pushup({ elbow });

// ===========================================================================
section('Geometry');

test('angle() measures a right angle as 90° whatever the picture shape', () => {
  const { api } = boot();
  // An "L": 0.2 of the picture HEIGHT up, 0.2 of the picture height across.
  for (const aspect of [1, 0.75, 4 / 3, 16 / 9]) {
    api.setFrameAspect(aspect * 1000, 1000);
    const b = { x: 0.5, y: 0.5 }, a = { x: 0.5, y: 0.3 }, c = { x: 0.5 + 0.2 / aspect, y: 0.5 };
    assertCloseTo(api.angle(a, b, c), 90, 0.01, `aspect ${aspect}`);
  }
});

test('angle() of a 45° lean is 45° on an upright phone (it read ~37° before the fix)', () => {
  const { api } = boot();
  api.setFrameAspect(480, 640);
  const hip = { x: 0.5, y: 0.6 }, up = { x: 0.5, y: 0.4 };
  const shoulder = { x: 0.5 + 0.2 / 0.75, y: 0.4 };   // 0.2 heights across, 0.2 heights up
  assertCloseTo(api.angle(up, hip, shoulder), 45, 0.01, 'true angle');
  api.setFrameAspect(1000, 1000);                      // the old behaviour: treat x and y as the same ruler
  assert(api.angle(up, hip, shoulder) > 52, 'uncorrected maths gives a different (wrong) answer');
});

test('poses keep their angles on a non-square camera (builder + app agree)', () => {
  const { api } = boot();
  api.setFrameAspect(480, 640);
  const lm = poses.pushup({ elbow: 100 }, { aspect: 0.75 });
  assertCloseTo(api.sideAngle(lm, api.J.elbowL, api.J.elbowR), 100, 0.2, 'elbow angle survives the aspect squeeze');
});

test('sideAngle() trusts the side the camera can see', () => {
  const { api } = boot();
  const seen = poses.pushup({ elbow: 90 }), hidden = poses.pushup({ elbow: 170 });
  const lm = seen.map(p => ({ ...p }));
  for (const i of [12, 14, 16]) lm[i] = { ...hidden[i], visibility: 0.1 };   // far arm: a bad guess, low confidence
  for (const i of [11, 13, 15]) lm[i].visibility = 0.9;
  const measured = api.sideAngle(lm, api.J.elbowL, api.J.elbowR);
  assertCloseTo(measured, 90, 2, 'weighted toward the visible arm');
  assert(Math.abs(measured - 130) > 30, 'a plain average would have said ~130');
});

test('sideAngle() is a plain average when both sides are equally visible', () => {
  const { api } = boot();
  const a = poses.pushup({ elbow: 90 }), b = poses.pushup({ elbow: 150 });
  const lm = a.map(p => ({ ...p }));
  for (const i of [12, 14, 16]) lm[i] = { ...b[i] };
  assertCloseTo(api.sideAngle(lm, api.J.elbowL, api.J.elbowR), 120, 0.5, 'average of 90 and 150');
});

test('minSideAngle() picks the working leg and ignores a leg it cannot see', () => {
  const { api } = boot();
  const lm = poses.lunge({ knee: 100 });
  assertCloseTo(api.minSideAngle(lm, api.J.kneeL, api.J.kneeR), 100, 0.5, 'front knee');
  for (const i of [23, 25, 27]) lm[i].visibility = 0.1;   // hide the front (left) leg
  assertCloseTo(api.minSideAngle(lm, api.J.kneeL, api.J.kneeR), 114, 0.5, 'falls back to the visible leg');
});

test('torsoLean() and isFrontView()', () => {
  const { api } = boot();
  assertCloseTo(api.torsoLean(poses.squat({ knee: 172, lean: 0 })), 0, 0.1, 'upright');
  assertCloseTo(api.torsoLean(poses.squat({ knee: 100, lean: 40 })), 40, 0.1, 'leaning 40°');
  assertEquals(api.isFrontView(poses.frontSquat()), true, 'facing the camera');
  assertEquals(api.isFrontView(poses.squat()), false, 'side-on');
});

// ===========================================================================
section('Rep counting');

test('counts five clean push-ups', () => {
  const app = begin('pushup', pu, 165);
  for (let i = 0; i < 5; i++) doRep(app, pu, 165, 85);
  assertEquals(app.api.state.reps, 5, 'reps');
  assertEquals(app.text('rep-counter'), '5', 'counter on screen');
  assertEquals(app.api.state.partialReps, 0, 'no half reps');
});

test('counts very slow reps (5 seconds down, 5 seconds up)', () => {
  const app = begin('squat', (knee) => poses.squat({ knee }), 172);
  doRep(app, (knee) => poses.squat({ knee }), 172, 85, { steps: 50, stepMs: 100 });
  assertEquals(app.api.state.reps, 1, 'slow rep still counts');
});

test('the hip-sag limit matches what the old "145" really meant on an upright phone', () => {
  // The old app measured angles on the squashed 0–1 picture. Rebuild that reading here.
  const oldAngle = (a, b, c) => {
    let deg = Math.abs((Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x)) * 180 / Math.PI);
    return deg > 180 ? 360 - deg : deg;
  };
  const { api } = boot();
  api.pinFrameAspect(480 / 640);   // phone standing upright: picture is 3 wide, 4 tall
  // A horizontal body whose hips sag exactly far enough for the old app to read 145°.
  const drop = 0.3 * Math.tan(17.5 * Math.PI / 180);
  const s = { x: 0.2, y: 0.5 }, h = { x: 0.5, y: 0.5 + drop }, k = { x: 0.8, y: 0.5 };
  assertCloseTo(oldAngle(s, h, k), 145, 0.01, 'old reading');
  assertCloseTo(api.angle(s, h, k), 134.4, 0.2, 'true angle of that same body');
  // ...so the new limit (in true degrees) sits right there, not 10° stricter.
  const src = require('../harness').INDEX_HTML;
  const limit = Number(/const BODY_LINE_SAG = (\d+);/.exec(src)[1]);
  assert(Math.abs(limit - 134.4) <= 1, `BODY_LINE_SAG is ${limit}°`);
});

test('a rep is "top → depth → back to top", not just reaching depth', () => {
  const app = begin('pushup', pu, 165);
  sweep(app, pu, 165, 85);
  app.hold(pu(85), 700);
  assertEquals(app.api.state.reps, 0, 'nothing counted while still at the bottom');
  sweep(app, pu, 85, 165);
  app.hold(pu(165), 200);
  assertEquals(app.api.state.reps, 1, 'counted on the way back up');
});

test('one wild frame does not count a rep (camera glitch)', () => {
  const app = begin('pushup', pu, 165);
  app.frame(pu(60));            // a single frame "at depth"
  app.hold(pu(165), 700);
  assertEquals(app.api.state.reps, 0, 'spike ignored');
});

test('a two-frame glitch does not count either (faster than a human can move)', () => {
  const app = begin('pushup', pu, 165);
  app.frame(pu(60)); app.frame(pu(60));
  app.hold(pu(165), 700);
  assertEquals(app.api.state.reps, 0, 'bottom → top in under 180 ms is not a rep');
});

test('jitter right after a rep is not counted as a second rep', () => {
  const app = begin('pushup', pu, 165);
  doRep(app, pu, 165, 85, { holdTop: 70 });
  assertEquals(app.api.state.reps, 1, 'first rep');
  app.hold(pu(60), 210);
  app.hold(pu(165), 210);
  assertEquals(app.api.state.reps, 1, 'a second "rep" 350 ms after the first is a glitch');
  doRep(app, pu, 165, 85);
  assertEquals(app.api.state.reps, 2, 'the next real rep still counts');
});

test('each rep records how deep and how long it was', () => {
  const app = begin('pushup', pu, 165);
  doRep(app, pu, 165, 75);
  const rep = app.api.state.repDetails[0];
  assert(rep.depth > 100 && rep.depth <= 150, `depth ${rep.depth}% is past the 100% target`);
  assert(rep.ms > 600 && rep.ms < 2000, `duration ${rep.ms} ms`);
});

// ===========================================================================
section('Half reps');

test('going halfway down and back up is flagged, not counted', () => {
  const app = begin('pushup', pu, 165);
  sweep(app, pu, 165, 115);     // p ≈ 0.7 of the way to depth
  app.hold(pu(115), 140);
  sweep(app, pu, 115, 165);
  app.hold(pu(165), 140);
  assertEquals(app.api.state.reps, 0, 'not counted');
  assertEquals(app.api.state.partialReps, 1, 'flagged as a half rep');
  assertEquals(app.text('form-feedback'), 'Half rep — chest lower', 'says why on screen');
  includes(app.spoken, 'Half rep — chest lower', 'and out loud');
});

test('the half-rep message stays on screen long enough to read', () => {
  const app = begin('pushup', pu, 165);
  sweep(app, pu, 165, 115); sweep(app, pu, 115, 165);
  app.hold(pu(165), 700);
  assertEquals(app.text('form-feedback'), 'Half rep — chest lower', 'still showing 0.7 s later');
  app.hold(pu(165), 1500);
  assertEquals(app.text('form-feedback'), 'Good form', 'then back to normal');
});

test('a small wobble at the top is not a half rep', () => {
  const app = begin('pushup', pu, 165);
  sweep(app, pu, 165, 140); sweep(app, pu, 140, 165);
  app.hold(pu(165), 300);
  assertEquals(app.api.state.partialReps, 0, 'no flag for a 25° dip');
});

test('the half-rep voice cue has a cooldown (no nagging)', () => {
  const app = begin('pushup', pu, 165);
  for (let i = 0; i < 3; i++) { sweep(app, pu, 165, 115); sweep(app, pu, 115, 165); app.hold(pu(165), 280); }
  assertEquals(app.api.state.partialReps, 3, 'three half reps');
  assertEquals(app.spoken.filter(s => s === 'Half rep — chest lower').length, 1, 'spoken once in 12 s');
});

test('not locking out at the top is flagged, and the rep counts once you do', () => {
  const app = begin('pushup', pu, 165);
  sweep(app, pu, 165, 85); app.hold(pu(85), 210);
  sweep(app, pu, 85, 142);      // most of the way up, but not finished
  app.hold(pu(142), 140);
  sweep(app, pu, 142, 100);     // back down
  assertEquals(app.api.state.reps, 0, 'no rep yet');
  assertEquals(app.text('form-feedback'), 'Push all the way up', 'told to finish the rep');
  sweep(app, pu, 100, 165); app.hold(pu(165), 210);
  assertEquals(app.api.state.reps, 1, 'counts once, when locked out');
});

// ===========================================================================
section('Form faults');

test('a one-frame hip sag is ignored; a sustained one is called out', () => {
  const app = begin('pushup', pu, 165);
  app.frame(poses.pushup({ elbow: 165, back: 130 }));
  assertEquals(app.text('form-feedback'), 'Good form', 'single frame: no cue');
  app.hold(pu(165), 280);
  app.hold(poses.pushup({ elbow: 165, back: 130 }), 500);
  assertEquals(app.text('form-feedback'), 'Tighten your core', 'held for 0.5 s: cue');
  includes(app.spoken, 'Tighten your core', 'spoken');
  assert(app.api.getRender().faultJoints.length > 0, 'the body line is highlighted on the skeleton');
});

test('hips piked up is told apart from hips sagging', () => {
  const app = begin('pushup', pu, 165);
  app.hold(poses.pushup({ elbow: 165, back: 130, pike: true }), 500);
  assertEquals(app.text('form-feedback'), 'Hips too high — one straight line', 'pike cue, not the sag cue');
});

test('baggy-clothing tolerance is kept: a 150° body line is not a fault', () => {
  const app = begin('pushup', pu, 165);
  app.hold(poses.pushup({ elbow: 165, back: 140 }), 600);
  assertEquals(app.text('form-feedback'), 'Good form', '140° passes (the limit is 135°, deliberately loose)');
});

test('"Go deeper" fires when depth is only just made, not on a deep rep', () => {
  let app = begin('pushup', pu, 165);
  doRep(app, pu, 165, 96);      // threshold 100: scraped it
  assert(app.spoken.includes('Go deeper'), 'shallow rep gets the cue');
  assertEquals(app.api.state.reps, 1, 'it still counts');
  app = begin('pushup', pu, 165);
  doRep(app, pu, 165, 75);
  assert(!app.spoken.includes('Go deeper'), 'deep rep does not');
});

test('faults are tallied once per rep for the set summary', () => {
  const app = begin('pushup', pu, 165);
  const sag = (elbow) => poses.pushup({ elbow, back: 130 });
  doRep(app, sag, 165, 85, { holdTop: 0 });
  doRep(app, pu, 165, 85);
  doRep(app, sag, 165, 85, { holdTop: 0 });
  app.hold(pu(165), 140);
  const counts = app.api.state.faultCounts;
  assertEquals(counts.hipSag.reps, 2, 'sagged on 2 of 3 reps');
  const stats = app.api.buildSetStats(app.api.state.repDetails, counts, 0);
  assertEquals(stats.topFault.reps, 2, 'top fix reports 2 reps');
  assert(/core|Hips dropping/.test(stats.topFault.message), 'with the cue text');
});

test('the voice gives at most one form cue per rep', () => {
  const app = begin('squat', (knee) => poses.squat({ knee }), 172);
  // deep squat folded right over (chest on thighs): "Chest up" keeps failing for seconds
  sweep(app, (knee) => poses.squat({ knee, lean: 85 }), 172, 75);
  app.hold(poses.squat({ knee: 75, lean: 85 }), 3000);
  const cues = app.spoken.filter(s => /Chest up|Leaning forward/.test(s));
  assertEquals(cues.length, 1, 'spoken once, not every frame');
});

test('two different problems in one rep: the voice names one, the screen shows the rest', () => {
  const app = begin('pushup', pu, 165);
  const sag = (elbow) => poses.pushup({ elbow, back: 130 });
  sweep(app, sag, 165, 96, 10);          // sagging hips on the way down — spoken
  app.hold(pu(96), 210);                 // hips fixed at the bottom, but the rep is shallow
  sweep(app, pu, 96, 165);               // on the way up "Go deeper" is now the only problem
  app.hold(pu(165), 280);
  assertEquals(app.api.state.reps, 1, 'the rep counts');
  includes(app.spoken, 'Tighten your core', 'first problem is spoken');
  assert(!app.spoken.includes('Go deeper'), 'the second is not piled on top in the same rep');
  assert(app.api.state.faultCounts.goDeeper && app.api.state.faultCounts.hipSag, 'but both are in the set summary');
});

test('one spoken cue per rep: after "slow it down", a form slip in the same rep is shown but not spoken', () => {
  const app = begin('pushup', pu, 165);
  for (let i = 0; i < 3; i++) { sweep(app, pu, 165, 85); app.hold(pu(85), 210); sweep(app, pu, 85, 165); app.hold(pu(165), 280); }
  assertEquals(app.api.state.reps, 3);
  includes(app.spoken, 'Slow it down — control the movement', 'three quick reps earn the tempo cue');
  const sag = (elbow) => poses.pushup({ elbow, back: 130 });
  sweep(app, sag, 165, 85, 10);          // rep 4: hips sag, but this rep's cue is already used
  assert(!app.spoken.includes('Tighten your core'), 'no second voice cue inside the same rep');
  includes(app.text('form-feedback'), 'Tighten your core', 'the screen still shows it');
});

// ===========================================================================
section('Movements that work "upside down"');

test('glute bridge: lift → lower counts one rep', () => {
  const br = (hip) => poses.bridge({ hip });
  const app = begin('glutebridge', br, 100);
  doRep(app, br, 100, 168);
  doRep(app, br, 100, 168);
  assertEquals(app.api.state.reps, 2, 'two bridges');
});

test('glute bridge: "Drive hips higher" only when the top was barely reached (it used to fire on every rep)', () => {
  const br = (hip) => poses.bridge({ hip });
  let app = begin('glutebridge', br, 100);
  doRep(app, br, 100, 170);
  assert(!app.spoken.includes('Drive hips higher'), 'a full bridge gets no cue');
  app = begin('glutebridge', br, 100);
  doRep(app, br, 100, 153);
  assert(app.spoken.includes('Drive hips higher'), 'a low bridge does');
});

test('band pull-apart: tracks the distance between the hands', () => {
  const band = (spread) => poses.armsFront({ spread });
  const app = begin('bandpullapart', band, 0.12);
  doRep(app, band, 0.12, 0.4);
  assertEquals(app.api.state.reps, 1, 'apart and back = one rep');
  assertEquals(app.text('form-feedback'), 'Good pull!', 'its own praise line');
});

test('pull-up: bent elbows alone are not a rep — the chin must clear the hands', () => {
  const under = (elbow) => poses.hang({ elbow, chin: 'under' });
  let app = begin('pullup', under, 170);
  doRep(app, under, 170, 65, { holdBottom: 600 });
  assertEquals(app.api.state.reps, 0, 'chin under the bar: no rep');
  assert(app.spoken.includes('Get your chin over the bar'), 'and told why');
  const full = (elbow) => poses.hang({ elbow });
  app = begin('pullup', full, 170);
  doRep(app, full, 170, 65);
  assertEquals(app.api.state.reps, 1, 'chin over: counts');
  assert(!app.spoken.includes('Get your chin over the bar'), 'no chin cue on a good rep (it used to fire on the way down)');
});

// ===========================================================================
section('Timed holds');

test('plank: the clock runs while you hold and shows m:ss', () => {
  const app = boot();
  app.startSet('plank');
  app.hold(poses.plank(), 20200, 100);
  assertEquals(app.text('rep-counter'), '0:20', 'twenty seconds');
  assertCloseTo(app.api.state.holdMs, 20100, 200, 'held time');
});

test('plank: stepping out pauses the clock instead of wiping it', () => {
  const app = boot();
  app.startSet('plank');
  app.hold(poses.plank(), 10200, 100);
  app.hold(poses.squat(), 5000, 100);          // stood up
  assertEquals(app.text('form-feedback'), 'Get into plank position', 'told to get back');
  assertEquals(app.text('rep-counter'), '0:10', 'time kept');
  app.hold(poses.plank(), 5000, 100);
  assertEquals(app.text('rep-counter'), '0:15', 'and carries on from where it was');
});

test('plank: each 15-second mark is called out once', () => {
  const app = boot();
  app.startSet('plank');
  app.hold(poses.plank(), 32000, 70);
  assertEquals(app.spoken.filter(s => s === '15 seconds').length, 1, '"15 seconds" once (it used to repeat every frame of that second)');
  assertEquals(app.spoken.filter(s => s === '30 seconds').length, 1, '"30 seconds" once');
});

test('plank: a sagging hold is coached and scored down', () => {
  const app = boot();
  app.startSet('plank');
  app.hold(poses.plank({ back: 128 }), 2000, 100);
  assertEquals(app.text('form-feedback'), 'Tighten your core', 'cue');
  assert(app.api.state.formScores.slice(-1)[0] <= 70, 'score drops');
});

// ===========================================================================
section('Tracking gates');

test('standing up mid-set pauses counting', () => {
  const app = begin('pushup', pu, 165);
  app.hold(poses.squat(), 500);
  assertEquals(app.text('form-feedback'), 'Get into pushup position', 'message');
  assertEquals(app.$('rep-counter').classList.contains('count-paused'), true, 'counter dimmed');
  app.hold(pu(165), 300);
  assertEquals(app.$('rep-counter').classList.contains('count-paused'), false, 'resumes');
});

test('if the camera cannot see the working joints, it says so and counts nothing', () => {
  const app = begin('pushup', pu, 165);
  const hiddenArms = (elbow) => poses.pushup({ elbow }, { hide: [13, 14, 15, 16] });
  for (let i = 0; i < 3; i++) doRep(app, hiddenArms, 165, 70);
  assertEquals(app.api.state.reps, 0, 'no reps counted from guessed arm positions');
  assertEquals(app.text('form-feedback'), "Can't see your arms — adjust the camera", 'explains the problem');
  doRep(app, pu, 165, 85);
  assertEquals(app.api.state.reps, 1, 'counts again once the arms are visible');
});

test('one arm hidden behind the body is fine (normal for a side view)', () => {
  const side = (elbow) => poses.pushup({ elbow }, { sideVis: { left: 0.9, right: 0.1 } });
  const app = begin('pushup', side, 165);
  doRep(app, side, 165, 85);
  assertEquals(app.api.state.reps, 1, 'counts from the visible arm');
});

test('nobody in the picture: says so after a moment', () => {
  const app = begin('pushup', pu, 165);
  for (let i = 0; i < 30; i++) { app.api.onPose({}); app.advance(70); }
  assertEquals(app.text('form-feedback'), "Can't see you — step back into the picture", 'message');
});

// ===========================================================================
section('Exercise definitions');

test('all 22 exercises are registered, each with a demo animation, hint and category', () => {
  const { api } = boot();
  const ids = Object.keys(api.exerciseRegistry);
  assertEquals(ids.length, 22, 'count');
  for (const id of ids) {
    const reg = api.exerciseRegistry[id];
    assert(api.RIG.has(id), `${id} has a rig animation`);
    assert(reg.hint && reg.name && reg.outOfPositionMsg, `${id} has its texts`);
    assert(api.CATEGORIES.includes(reg.category), `${id} category`);
    assert(reg.requiredLandmarks.length >= 4, `${id} lists the landmarks it needs`);
    assertEquals(reg.view, api.RIG.view(id), `${id} view matches its animation`);
  }
});

test('hint text agrees with the demo animation (side vs front)', () => {
  const { api } = boot();
  for (const [id, reg] of Object.entries(api.exerciseRegistry)) {
    const says = /^Side view/.test(reg.hint) ? 'side' : /^Front view/.test(reg.hint) ? 'front' : null;
    if (says) assertEquals(says, reg.view, `${id}: hint says ${says} view`);
  }
});

test('leg raises ask for a side view (hip angle cannot be measured from the front)', () => {
  const { api } = boot();
  assert(/^Side view/.test(api.exerciseRegistry.legraise.hint), 'hint');
});

test('rep exercises have calibration defaults the right way round', () => {
  const { api } = boot();
  const cal = api.getCalibration();
  for (const id of ['pushup', 'squat', 'lunge', 'pike', 'dip', 'row', 'pistol', 'legraise']) {
    const [bottom, top] = Object.values(cal[id]);
    assert(bottom < top, `${id}: depth ${bottom} < lockout ${top}`);
  }
  assert(cal.glutebridge.hip_down > cal.glutebridge.hip_up, 'glute bridge is inverted on purpose');
});

test('validateExerciseConfig rejects broken definitions', () => {
  const { api } = boot();
  const good = () => ({
    id: 'x', name: 'X', category: 'push', framing: 'upright', isFloor: false, isTimed: false, hint: 'h',
    isInPosition: () => true, outOfPositionMsg: 'm',
    analysis: { trackingJoint: () => 0, calibrationKeys: { bottom: 'a', top: 'b' }, calibrationDefaults: { a: 90, b: 150 }, formChecks: [] },
  });
  api.validateExerciseConfig(good());
  const broken = (mutate) => { const c = good(); mutate(c); return () => api.validateExerciseConfig(c); };
  assertThrows(broken(c => { delete c.hint; }), 'missing field: hint', 'missing field');
  assertThrows(broken(c => { c.category = 'cardio'; }), 'unknown category', 'bad category');
  assertThrows(broken(c => { c.framing = 'sideways'; }), 'unknown framing', 'bad framing');
  assertThrows(broken(c => { c.analysis.calibrationDefaults = { a: 150, b: 90 }; }), 'must be greater', 'thresholds the wrong way round');
  assertThrows(broken(c => { c.analysis.trackingJoint = 5; }), 'trackingJoint', 'no tracking function');
  assertThrows(broken(c => { c.requiredLandmarks = [40]; }), 'out-of-range', 'landmark index');
  assertThrows(broken(c => { c.analysis.formChecks = [{ id: 'f', check: () => false }]; }), 'scoreDeduction', 'form check without a score');
});
