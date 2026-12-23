/**
 * Flow tests — starting a set, the rest timer, voice rules, the camera, the picker.
 * Runs against the real code in index.html (see ../harness.js).
 */
const { section, test, assert, assertEquals, assertCloseTo, same, includes } = require('../framework');
const { boot } = require('../harness');
const poses = require('../poses');

const pu = (elbow) => poses.pushup({ elbow });
const sq = (knee) => poses.squat({ knee });
function sweep(app, make, from, to, steps = 6, stepMs = 70) {
  for (let i = 1; i <= steps; i++) app.frame(make(from + (to - from) * i / steps), stepMs);
}
function doRep(app, make, top, bottom, o = {}) {
  sweep(app, make, top, bottom, o.steps || 6);
  app.hold(make(bottom), o.holdBottom === undefined ? 210 : o.holdBottom);
  sweep(app, make, bottom, top, o.steps || 6);
  app.hold(make(top), o.holdTop === undefined ? 280 : o.holdTop);
}
function doSet(app, id, make, top, bottom, reps) {
  app.startSet(id);
  app.hold(make(top), 350);
  for (let i = 0; i < reps; i++) doRep(app, make, top, bottom);
  app.click('btn-finish');
}
async function ready(id, opts) {
  const app = boot(opts);
  await app.startCamera();
  if (id) app.api.selectExercise(id, { silent: true });
  return app;
}
const count = (list, item) => list.filter(x => x === item).length;

// ===========================================================================
section('Starting a set');

test('raise a hand for two seconds, then 3-2-1-Go', async () => {
  const app = await ready('squat');
  const hand = poses.withRaisedHand(poses.squat());
  app.hold(hand, 1000);
  assertEquals(app.api.state.workoutState, 'idle', 'one second is not enough');
  assert(/^Hold it/.test(app.text('state-message')), 'but it shows it has seen you');
  app.hold(hand, 1300);
  assertEquals(app.api.state.workoutState, 'countdown', 'two seconds starts the countdown');
  assertEquals(app.text('countdown-display'), '3', 'big 3 on screen');
  app.hold(poses.squat(), 3600);
  assertEquals(app.api.state.workoutState, 'active', 'set is live');
  for (const word of ['Starting', '3', '2', '1', 'Go']) includes(app.spoken, word, `spoke "${word}"`);
});

test('dropping the hand early starts nothing', async () => {
  const app = await ready('squat');
  for (let i = 0; i < 3; i++) {
    app.hold(poses.withRaisedHand(poses.squat()), 1500);
    app.hold(poses.squat(), 500);
  }
  assertEquals(app.api.state.workoutState, 'idle', 'three short raises do not add up');
});

test('a hand near the head with the palm away from the camera is not a start signal', async () => {
  const app = await ready('squat');
  app.hold(poses.withRaisedHand(poses.squat(), { fingers: 0.05 }), 3000);
  assertEquals(app.api.state.workoutState, 'idle', 'ignored');
});

test('floor exercises start by themselves when you hold the start position for 3 seconds', async () => {
  const startPose = {
    pushup: poses.pushup({ elbow: 165 }), plank: poses.plank(), glutebridge: poses.bridge({ hip: 100 }),
    foamroller: poses.lying(), catcow: poses.allFours(), birddog: poses.allFours(),
  };
  const app = await ready();
  const floor = Object.values(app.api.exerciseRegistry).filter(r => r.isFloor).map(r => r.id);
  same(floor.slice().sort(), Object.keys(startPose).sort(), 'every floor exercise has a test pose here');
  for (const id of floor) {
    app.api.selectExercise(id, { silent: true });
    app.hold(startPose[id], 2500);
    assertEquals(app.api.state.workoutState, 'idle', `${id}: not before 3 seconds`);
    assert(/^Starting in/.test(app.text('state-message')), `${id}: shows the wait`);
    app.hold(startPose[id], 900);
    assertEquals(app.api.state.workoutState, 'countdown', `${id}: auto-started (only push-ups and plank used to)`);
    app.api.setWorkoutState('idle');
  }
  includes(app.spoken, 'Position detected. Starting.', 'announced');
});

test('standing exercises never start by themselves', async () => {
  const app = await ready('squat');
  app.hold(poses.squat(), 6000);
  assertEquals(app.api.state.workoutState, 'idle', 'standing there is not a start signal');
});

test('getting up before the 3 seconds are over resets the auto-start', async () => {
  const app = await ready('pushup');
  app.hold(pu(165), 2000);
  app.hold(poses.squat(), 300);
  app.hold(pu(165), 2000);
  assertEquals(app.api.state.workoutState, 'idle', 'the clock started again');
});

test('Cancel during the countdown really cancels (the set used to start anyway)', async () => {
  const app = await ready('squat');
  app.click('btn-start');
  assertEquals(app.api.state.workoutState, 'countdown', 'counting down');
  assertEquals(app.visible('btn-cancel'), true, 'Cancel is offered');
  app.advance(1500);
  app.click('btn-cancel');
  assertEquals(app.api.state.workoutState, 'idle', 'cancelled');
  app.advance(6000);
  assertEquals(app.api.state.workoutState, 'idle', 'and it stays cancelled');
  assert(!app.spoken.includes('Go'), 'no "Go"');
});

test('switching exercise during the countdown cancels it too', async () => {
  const app = await ready('squat');
  app.click('btn-start');
  app.advance(1200);
  app.api.selectExercise('lunge');
  app.advance(6000);
  assertEquals(app.api.state.workoutState, 'idle', 'no ghost start on the new exercise');
});

test('pause, then resume by button or by raised hand', async () => {
  const app = await ready('squat');
  app.api.setWorkoutState('active');
  app.hold(sq(172), 350);
  doRep(app, sq, 172, 85);
  app.click('btn-pause');
  assertEquals(app.api.state.workoutState, 'paused', 'paused');
  doRep(app, sq, 172, 85);
  assertEquals(app.api.state.reps, 1, 'nothing counts while paused');
  assertEquals(app.text('btn-start'), 'Resume', 'button says Resume');
  app.click('btn-start');
  assertEquals(app.api.state.workoutState, 'active', 'resumed by button');
  app.click('btn-pause');
  app.hold(poses.withRaisedHand(poses.squat()), 2300);
  assertEquals(app.api.state.workoutState, 'active', 'resumed by hand, with no countdown');
  doRep(app, sq, 172, 85);
  assertEquals(app.api.state.reps, 2, 'and the count carries on');
});

test('the right buttons show in each state', async () => {
  const app = await ready('squat');
  const shown = () => ['btn-start', 'btn-cancel', 'btn-pause', 'btn-finish'].filter(id => app.visible(id)).join(',');
  assertEquals(shown(), 'btn-start', 'idle');
  app.click('btn-start');
  assertEquals(shown(), 'btn-cancel', 'countdown');
  app.advance(3600);
  assertEquals(shown(), 'btn-pause,btn-finish', 'active');
  app.click('btn-pause');
  assertEquals(shown(), 'btn-start,btn-finish', 'paused');
});

// ===========================================================================
section('Getting framed');

test('it tells you what is wrong with your position in plain words', async () => {
  const app = await ready('squat');
  const check = (lm) => { app.api.state.lastPositioningAligned = false; return app.api.checkPositioning(lm); };
  same(check(poses.squat()), { aligned: true, hint: 'Good position!' }, 'good');
  same(check(poses.squat({}, { hide: [27, 28] })), { aligned: false, hint: "Can't see your feet — move back" }, 'feet cut off');
  const tiny = poses.squat().map(p => ({ ...p, x: 0.5 + (p.x - 0.5) * 0.3, y: 0.5 + (p.y - 0.5) * 0.3 }));
  same(check(tiny), { aligned: false, hint: 'Step closer to the camera' }, 'too far away');
  const huge = poses.squat().map(p => ({ ...p, y: 0.5 + (p.y - 0.5) * 1.4 }));
  same(check(huge), { aligned: false, hint: 'Step back a little' }, 'too close');
  app.api.selectExercise('pushup', { silent: true });
  same(check(poses.squat()), { aligned: false, hint: 'Get into pushup position' }, 'standing when it wants a push-up');
  app.api.selectExercise('pullup', { silent: true });
  same(check(poses.frontSquat()), { aligned: false, hint: 'Grip the bar' }, 'hands not on the bar');
  assertEquals(app.api.checkPositioning(null).aligned, false, 'nobody there');
});

test('the guide does not flicker when a joint hovers at the edge of visibility', async () => {
  const app = await ready('squat');
  const withAnkles = (v) => { const lm = poses.squat(); lm[27].visibility = v; lm[28].visibility = v; return lm; };
  assertEquals(app.api.checkPositioning(withAnkles(0.40)).aligned, false, '0.40 is not enough to become aligned');
  assertEquals(app.api.checkPositioning(withAnkles(0.50)).aligned, true, '0.50 is');
  assertEquals(app.api.checkPositioning(withAnkles(0.40)).aligned, true, 'once aligned, 0.40 keeps it');
  assertEquals(app.api.checkPositioning(withAnkles(0.25)).aligned, false, 'until it really drops');
});

test('the guide turns round to face the way you are facing', async () => {
  const app = await ready('pushup');
  const headLeft = pu(165);
  const headRight = headLeft.map(p => ({ ...p, x: 1 - p.x }));
  app.frame(headLeft);
  const a = app.api.getRender().ghostFlip;
  app.frame(headRight);
  const b = app.api.getRender().ghostFlip;
  assert(a !== b, 'facing the other way flips the guide');
});

// ===========================================================================
section('Rest timer and set summary');

test('after a set: summary card, rest countdown, and a spoken "rest over"', async () => {
  const app = await ready();
  doSet(app, 'pushup', pu, 165, 85, 3);
  assertEquals(app.visible('rest-screen'), true, 'rest screen up');
  assertEquals(app.text('summary-title'), 'Set 1 complete', 'title');
  assertEquals(app.text('summary-count'), '3', 'count');
  assertEquals(app.text('summary-unit'), 'reps', 'unit');
  assertEquals(app.text('summary-exercise'), 'Push-ups', 'exercise');
  assert(/\d+%form/.test(app.text('summary-chips')) && /of target depth/.test(app.text('summary-chips')) && /per rep/.test(app.text('summary-chips')), 'form, depth and tempo chips');
  assertEquals(app.text('rest-timer'), '45', 'starts at 45 seconds');
  app.advance(10000);
  assertEquals(app.text('rest-timer'), '35', 'counts down');
  app.advance(36000);
  assertEquals(app.visible('rest-screen'), false, 'closes itself');
  includes(app.spoken, 'Rest over. Get ready.', 'and says so');
});

test('the summary names the one thing to fix', async () => {
  const app = await ready();
  const sag = (elbow) => poses.pushup({ elbow, back: 130 });
  app.startSet('pushup');
  app.hold(pu(165), 350);
  doRep(app, sag, 165, 85, { holdTop: 0 });
  doRep(app, pu, 165, 85);
  doRep(app, sag, 165, 85, { holdTop: 0 });
  app.hold(pu(165), 140);
  app.click('btn-finish');
  assert(/^Fix next set: .*\(2 of 3 reps\)$/.test(app.text('summary-tip')), `tip was: ${app.text('summary-tip')}`);
});

test('+15s adds time; "Start Next Set" skips the rest', async () => {
  const app = await ready();
  doSet(app, 'pushup', pu, 165, 85, 2);
  app.click('btn-rest-add');
  assertEquals(app.text('rest-timer'), '60', '+15 seconds');
  app.click('btn-skip-rest');
  assertEquals(app.visible('rest-screen'), false, 'rest screen closed');
  assertEquals(app.api.state.workoutState, 'countdown', 'and the next set is counting down');
  app.advance(60000);
  assert(!app.spoken.includes('Rest over. Get ready.'), 'the old rest timer does not speak later');
});

test('raising a hand during the rest starts the next set', async () => {
  const app = await ready();
  doSet(app, 'squat', sq, 172, 85, 2);
  app.hold(poses.withRaisedHand(poses.squat()), 2300);
  assertEquals(app.visible('rest-screen'), false, 'rest ended');
  assertEquals(app.api.state.workoutState, 'countdown', 'countdown started');
});

test('lying in the start position during the rest does NOT auto-start (you are resting)', async () => {
  const app = await ready();
  doSet(app, 'pushup', pu, 165, 85, 2);
  app.hold(pu(165), 5000);
  assertEquals(app.api.state.workoutState, 'idle', 'still resting');
  assertEquals(app.visible('rest-screen'), true, 'rest screen still up');
});

test('the rest length you pick in settings is used', async () => {
  const app = await ready();
  app.click('btn-settings');
  app.$('rest-options').querySelector('[data-sec="30"]').click();
  doSet(app, 'pushup', pu, 165, 85, 2);
  assertEquals(app.text('rest-timer'), '30', '30-second rest');
});

test('spoken set summary matches how the set went', () => {
  const { api } = boot();
  assertEquals(api.buildSetSummary(0, [], 'pushup'), 'Set done.', 'no reps');
  assertEquals(api.buildSetSummary(8, [95, 92, 96, 90, 94, 91, 93, 95], 'pushup'), '8 reps. Excellent form!', 'excellent');
  assertEquals(api.buildSetSummary(4, [90, 85, 70, 75], 'pushup'), '4 reps. Good form on 2 of 4.', 'good');
  assertEquals(api.buildSetSummary(4, [80, 55, 60, 50], 'pushup'), '4 reps. 1 clean rep — focus on form next set.', 'mixed');
  assertEquals(api.buildSetSummary(3, [40, 45, 50], 'pushup'), '3 reps. Form needs work — slow it down next set.', 'poor');
  assertEquals(api.buildSetSummary(0, [], 'plank'), null, 'timed holds use their own line');
});

// ===========================================================================
section('Voice');

test('voice off means silent, and the choice is remembered', async () => {
  const app = await ready();
  app.spoken.length = 0;
  app.click('btn-settings'); app.click('btn-voice');
  assertEquals(app.text('btn-voice'), 'Off', 'switch shows Off');
  doSet(app, 'pushup', pu, 165, 85, 5);
  same(app.spoken, [], 'not a word');
  assertEquals(JSON.parse(app.storage.data.get('formcheck_prefs')).voice, false, 'saved');
});

test('the same sentence is not repeated within 6 seconds', () => {
  const app = boot();
  app.api.speakForce('Keep going'); app.api.speakForce('Keep going');
  assertEquals(count(app.spoken, 'Keep going'), 1, 'said once');
  app.advance(6100);
  app.api.speakForce('Keep going');
  assertEquals(count(app.spoken, 'Keep going'), 2, 'allowed again later');
});

test('iPhone: the first touch unlocks speech with a silent utterance', () => {
  const app = boot();
  assertEquals(app.api.state.iosAudioUnlocked, false, 'locked at first');
  app.doc.dispatchEvent({ type: 'touchstart' });
  assertEquals(app.api.state.iosAudioUnlocked, true, 'unlocked');
  assertEquals(app.speech.silent, 1, 'by speaking an empty, silent utterance');
  app.doc.dispatchEvent({ type: 'touchstart' });
  assertEquals(app.speech.silent, 1, 'only once');
});

test('coming back from another app re-primes speech', async () => {
  const app = await ready();
  const before = app.speech.silent;
  app.doc.visibilityState = 'visible';
  app.doc.dispatchEvent({ type: 'visibilitychange' });
  assertEquals(app.speech.silent, before + 1, 'silent utterance sent again');
});

test('a set of ten: milestones at 5 and 10, one breathing reminder, no counting every rep aloud', async () => {
  const app = await ready();
  app.spoken.length = 0;
  app.startSet('squat');
  app.hold(sq(172), 350);
  for (let i = 0; i < 10; i++) doRep(app, sq, 172, 85, { holdTop: 900 });
  includes(app.spoken, '5! Keep going', 'milestone at 5');
  includes(app.spoken, '10 — great work', 'milestone at 10');
  assertEquals(count(app.spoken, 'Exhale on the way up'), 1, 'breathing reminder once');
  for (const n of ['1', '2', '3', '4', '6', '7', '8', '9']) assert(!app.spoken.includes(n), `does not say "${n}"`);
  assert(app.spoken.length <= 5, `ten good reps should be nearly silent, heard: ${JSON.stringify(app.spoken)}`);
});

test('racing through reps gets one "slow it down" (then a 20-second quiet period)', async () => {
  const app = await ready();
  app.spoken.length = 0;
  app.startSet('squat');
  app.hold(sq(172), 350);
  for (let i = 0; i < 8; i++) doRep(app, sq, 172, 85, { holdBottom: 140, holdTop: 70 });
  assertEquals(app.api.state.reps, 8, 'fast reps still count');
  assertEquals(count(app.spoken, 'Slow it down — control the movement'), 1, 'one tempo cue');
});

test('after your first set of an exercise the app knows it', async () => {
  const app = await ready('pushup');
  assertEquals(app.api.pastFirstSet(), false, 'first set');
  doSet(app, 'pushup', pu, 165, 85, 2);
  assertEquals(app.api.pastFirstSet(), true, 'second set');
  app.api.selectExercise('squat', { silent: true });
  assertEquals(app.api.pastFirstSet(), false, 'a different exercise starts fresh');
});

test('choosing an exercise announces it', async () => {
  const app = await ready();
  app.api.selectExercise('squat');
  includes(app.spoken, 'Ready for Squats. Raise your hand or tap Ready.', 'standing exercise: how to start');
  app.api.selectExercise('plank');
  includes(app.spoken, 'Plank', 'floor exercise: just the name');
});

// ===========================================================================
section('Camera and privacy');

test('the camera is not touched until you tap a start button', () => {
  const app = boot();
  app.advance(5000); app.runFrames(20);
  assertEquals(app.cameraRequests.length, 0, 'no camera request on page load');
  assertEquals(app.poseBox.sends, 0, 'and nothing sent to the pose model');
});

test('it asks for video only — never the microphone — and a small picture', async () => {
  const app = await ready();
  same(app.cameraRequests, [{ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } }], 'one request, front camera');
});

test('flipping the camera closes the old stream before opening the new one', async () => {
  const app = await ready();
  app.click('btn-settings'); app.click('btn-flip-camera');
  await app.flush();
  assertEquals(app.tracks.length, 2, 'two streams opened in total');
  assertEquals(app.tracks[0].readyState, 'ended', 'the first one was stopped');
  assertEquals(app.tracks[1].readyState, 'live', 'the second is live');
  assertEquals(app.cameraRequests[1].video.facingMode, 'environment', 'back camera');
  assertEquals(app.$('camera-container').classList.contains('mirrored'), false, 'back camera is not mirrored');
  assertEquals(app.text('camera-facing-label'), 'Back camera', 'label');
  app.click('btn-flip-camera');
  await app.flush();
  assertEquals(app.$('camera-container').classList.contains('mirrored'), true, 'front camera is mirrored again');
  assertEquals(app.tracks.filter(t => t.readyState === 'live').length, 1, 'never more than one live camera');
});

test('mirror can be switched off for the front camera', async () => {
  const app = await ready();
  assertEquals(app.$('camera-container').classList.contains('mirrored'), true, 'on by default');
  app.click('btn-settings'); app.click('btn-mirror');
  assertEquals(app.$('camera-container').classList.contains('mirrored'), false, 'off');
});

test('leaving the page switches the camera off; coming back switches it on', async () => {
  const app = await ready();
  app.fireWindow('pagehide');
  assertEquals(app.tracks[0].readyState, 'ended', 'camera stopped on the way out');
  app.runFrames(10);
  assertEquals(app.poseBox.sends, 0, 'no frames go to the model afterwards');
  app.fireWindow('pageshow', { persisted: true });
  await app.flush();
  assertEquals(app.tracks.length, 2, 'reopened');
  assertEquals(app.tracks[1].readyState, 'live', 'and live');
});

test('switching to another tab or app switches the camera off; coming back switches it on', async () => {
  const app = await ready();
  app.doc.visibilityState = 'hidden';
  app.doc.dispatchEvent({ type: 'visibilitychange' });
  assertEquals(app.tracks[0].readyState, 'ended', 'camera off while nobody is looking');
  app.doc.visibilityState = 'visible';
  app.doc.dispatchEvent({ type: 'visibilitychange' });
  await app.flush();
  assertEquals(app.tracks.length, 2, 'reopened');
  assertEquals(app.tracks[1].readyState, 'live', 'and live');
  assertEquals(app.cameraRequests[1].audio, false, 'still video only');
});

test('inside another site\'s frame the app refuses to start', () => {
  const framed = boot({ framed: true, storage: { formcheck_templates: JSON.stringify([{ name: 'Morning', exercises: ['squat'], saved: 1 }]) } });
  assert(!framed.api, 'the app never started');
  includes(framed.doc.body.textContent, 'does not run inside another page');
  assertEquals(framed.doc.getElementById('btn-clear-data'), null, 'no buttons left to trick anyone into tapping');
  assertEquals(framed.cameraRequests.length, 0, 'camera untouched');
  assert(framed.storage.data.has('formcheck_templates'), 'saved data untouched');
});

test('if the phone ended the camera while the app was in the background, it is reopened', async () => {
  const app = await ready();
  app.tracks[0].readyState = 'ended';
  app.doc.visibilityState = 'visible';
  app.doc.dispatchEvent({ type: 'visibilitychange' });
  await app.flush();
  assertEquals(app.tracks.length, 2, 'new stream');
  const again = await ready();
  again.doc.visibilityState = 'visible';
  again.doc.dispatchEvent({ type: 'visibilitychange' });
  await again.flush();
  assertEquals(again.tracks.length, 1, 'a camera that is still live is left alone');
});

test('camera permission denied: clear message and a retry button', async () => {
  const app = boot({ cameraDenied: true });
  await app.startCamera();
  assertEquals(app.text('loading-title'), 'Camera problem', 'title');
  assert(app.text('loading-msg').startsWith('Camera permission was denied.'), 'explains');
  assertEquals(app.visible('btn-retry-camera'), true, 'retry offered');
  assertEquals(app.api.state.cameraRunning, false, 'not running');
});

test('opened as a plain file (no HTTPS): setup steps, and the camera is never requested', async () => {
  const app = boot({ insecure: true });
  await app.startCamera();
  assertEquals(app.text('loading-title'), 'Setup needed', 'title');
  assert(app.text('loading-msg').includes('start.bat'), 'points at start.bat');
  assertEquals(app.cameraRequests.length, 0, 'no camera request');
});

test('pose model files missing: it says so instead of hanging', async () => {
  const app = boot({ noPose: true });
  await app.startCamera();
  assertEquals(app.text('loading-title'), 'Pose model missing', 'title');
  assertEquals(app.cameraRequests.length, 0, 'camera not opened for nothing');
});

test('the pose model is the lite one, loaded from this site only', () => {
  const app = boot();
  const pose = app.poseBox.instance;
  assertEquals(pose.config.locateFile('pose_landmark_lite.tflite'), 'vendor/mediapipe-pose/pose_landmark_lite.tflite', 'files come from vendor/');
  assertEquals(pose.options.modelComplexity, 0, 'lite model');
  assertEquals(pose.options.enableSegmentation, false, 'no segmentation');
});

test('one picture at a time goes to the model, at a throttled rate', async () => {
  const app = await ready();
  app.runFrames(30);                       // one second of screen refreshes
  assertEquals(app.poseBox.sends, 1, 'a second picture is not sent while the first is being processed');
  await app.flush();
  for (let i = 0; i < 30; i++) { app.runFrames(1); await app.flush(); }   // model answers instantly for a second
  assert(app.poseBox.sends >= 7 && app.poseBox.sends <= 10, `about 8 a second while setting up, got ${app.poseBox.sends - 1} more`);
  const before = app.poseBox.sends;
  app.api.setWorkoutState('active');
  for (let i = 0; i < 30; i++) { app.runFrames(1); await app.flush(); }
  const active = app.poseBox.sends - before;
  assert(active >= 13 && active <= 17, `about 15 a second during a set, got ${active}`);
});

test('nothing is sent to the model while the page is hidden', async () => {
  const app = await ready();
  app.doc.hidden = true;
  app.runFrames(30);
  assertEquals(app.poseBox.sends, 0, 'no work in the background');
});

test('if the pose model keeps failing it stops and says so', async () => {
  const app = await ready();
  app.api.setWorkoutState('active');
  app.poseBox.instance.send = () => { app.poseBox.sends++; return Promise.reject(new Error('graphics context lost')); };
  for (let i = 0; i < 40; i++) { app.runFrames(1); await app.flush(); }
  assertEquals(app.poseBox.sends, 3, 'three tries, then it gives up');
  assertEquals(app.text('model-status'), 'Pose tracking could not start — reload the page', 'tells you');
  assertEquals(app.api.state.workoutState, 'paused', 'and pauses the set rather than counting nothing');
});

test('the first answer from the model clears the "loading" note', async () => {
  const app = await ready();
  assertEquals(app.text('model-status'), 'Loading pose model…', 'loading');
  app.advance(12500);
  assert(app.text('model-status').startsWith('Still loading the pose model'), 'reassures on a slow first load');
  app.frame(poses.squat());
  assertEquals(app.text('model-status'), '', 'cleared');
});

// ===========================================================================
section('Picture geometry');

test('the camera picture is fitted without stretching, and the skeleton lands on the body', async () => {
  const app = boot({ video: [480, 640] });
  await app.startCamera('workout', { keepAspect: true });
  const r = app.api.videoRect();          // stage is 390 × 620
  same([r.x, r.y, r.w, r.h].map(Math.round), [0, 50, 390, 520], 'letterboxed: full width, bars top and bottom');
  assertCloseTo(r.w / r.h, 480 / 640, 0.001, 'same shape as the camera picture');
  assertCloseTo(app.api.getFrameAspect(), 0.75, 0.001, 'angle maths uses the real picture shape');
});

test('a wide camera picture is letterboxed the other way', async () => {
  const app = boot({ video: [1280, 720] });
  await app.startCamera('workout', { keepAspect: true });
  const r = app.api.videoRect();
  same([r.x, r.y, r.w, r.h].map(Math.round), [0, 200, 390, 219], 'bars above and below');
});

test('the skeleton and the guide are actually drawn', async () => {
  const app = await ready('squat');
  app.frame(poses.squat()); app.frame(poses.squat());
  app.runFrames(3);
  const skeleton = app.$('canvas').getContext('2d').calls;
  const guide = app.$('guide-canvas').getContext('2d').calls;
  assert(skeleton.stroke > 0 && skeleton.arc > 0, 'bones and joints on the skeleton layer');
  assert(guide.fill > 0, 'filled mannequin on the guide layer');
});

// ===========================================================================
section('Exercise picker');

test('all 22 exercises are in the picker, with working category filters', () => {
  const app = boot();
  app.click('btn-exercise-picker');
  assertEquals(app.visible('exercise-picker'), true, 'open');
  const grid = app.$('exercise-picker-grid');
  assertEquals(grid.children.length, 22, 'all exercises');
  const chips = app.$('picker-filters').children;
  same(chips.map(c => c.textContent), ['All', 'Push', 'Pull', 'Legs', 'Core', 'Mobility'], 'filter chips');
  chips[3].click();
  const legs = app.$('exercise-picker-grid').children.map(c => c.dataset.exercise);
  same(legs.slice().sort(), ['glutebridge', 'lunge', 'pistol', 'squat'], 'Legs filter');
  app.$('picker-filters').children[0].click();
  assertEquals(app.$('exercise-picker-grid').children.length, 22, 'All again');
});

test('picking a card selects the exercise and closes the sheet', () => {
  const app = boot();
  app.click('btn-exercise-picker');
  app.$('exercise-picker-grid').querySelector('[data-exercise="dip"]').click();
  assertEquals(app.api.state.exercise, 'dip', 'selected');
  assertEquals(app.text('exercise-name'), 'Dips', 'name on screen');
  assertEquals(app.visible('exercise-picker'), false, 'sheet closed');
  assertEquals(app.text('angle-hint'), app.api.exerciseRegistry.dip.hint, 'framing hint shown');
  app.click('btn-exercise-picker');
  assert(app.$('exercise-picker-grid').querySelector('[data-exercise="dip"]').classList.contains('selected'), 'and marked next time');
});

test('timed exercises show a clock instead of a rep count', () => {
  const app = boot();
  app.api.selectExercise('plank', { silent: true });
  assertEquals(app.text('rep-counter'), '0:00', 'clock');
  assertEquals(app.text('rep-label'), 'HOLD', 'label');
  app.api.selectExercise('squat', { silent: true });
  assertEquals(app.text('rep-counter'), '0', 'count');
  assertEquals(app.text('rep-label'), 'REPS', 'label');
});

test('the hidden select lists every exercise and still drives selection', () => {
  const app = boot();
  const options = app.$('exercise-select').querySelectorAll('option').map(o => o.getAttribute('value'));
  same(options.slice().sort(), Object.keys(app.api.exerciseRegistry).sort(), 'one option per exercise');
  const select = app.$('exercise-select');
  select.value = 'lunge';
  select.dispatchEvent({ type: 'change' });
  assertEquals(app.api.state.exercise, 'lunge', 'changing it selects the exercise');
});

test('sheets: one at a time, and Escape or the backdrop closes them', () => {
  const app = boot();
  const open = () => ['exercise-picker', 'log-modal', 'template-modal', 'settings-sheet'].filter(id => app.visible(id));
  app.click('btn-log');
  same(open(), ['log-modal'], 'log open');
  app.click('btn-settings');
  same(open(), ['settings-sheet'], 'opening another closes the first');
  app.doc.dispatchEvent({ type: 'keydown', key: 'Escape' });
  same(open(), [], 'Escape closes');
  app.click('btn-templates');
  app.click('sheet-backdrop');
  same(open(), [], 'tapping outside closes');
});

test('the log shows today and earlier sessions, and the chart tab draws', () => {
  const app = boot({ storage: { formcheck_sessions: JSON.stringify([
    { date: 'Jan 1, 2026', timestamp: 1, sets: [{ exercise: 'Squats', reps: 20, avgScore: 85, time: '08:00' }] },
  ]) } });
  doSet(app, 'pushup', pu, 165, 85, 2);
  app.api.stopRest();
  app.click('btn-log');
  assert(app.text('log-entries').includes('Push-ups'), "today's set listed");
  assert(/Form \d+% · depth \d+% · [\d.]+s per rep/.test(app.text('log-entries')), 'with its details');
  assert(app.text('history-entries').includes('Jan 1, 2026') && app.text('history-entries').includes('Squats'), 'earlier session listed');
  app.$('log-tabs').querySelector('[data-tab="charts"]').click();
  assert(app.$('progress-chart-canvas').getContext('2d').calls.fillRect >= 2, 'bars drawn');
  same(app.$('chart-legend').children.map(c => c.textContent).sort(), ['Push-ups', 'Squats'], 'legend');
});

test('the demo mannequin exists for every exercise and moves', () => {
  const { api } = boot();
  for (const id of Object.keys(api.exerciseRegistry)) {
    assert(api.RIG.period(id) > 0, `${id} has a loop length`);
    const frames = [0, 0.13, 0.25, 0.37].map(t => api.RIG.joints(id, t));
    for (const [name, p] of Object.entries(frames[0])) {
      assert(Number.isFinite(p.x) && Number.isFinite(p.y), `${id}: joint ${name} is a real point`);
    }
    // Wrist warm-up keeps the body still and spins the hands, which are drawn, not joints.
    if (id === 'wristwarmup') continue;
    assert(new Set(frames.map(f => JSON.stringify(f))).size > 1, `${id}: the pose changes through the loop`);
  }
});
