# FormCheck — Testing Guide

Rewritten for the December 2026 refresh. Four kinds of test, fastest first.

| Command | What it checks | Time |
|---|---|---|
| `node tests.js` | The app's real code, run in a stand-in browser. Plus security guards. | ~1 s |
| `py -m unittest tests/test_server.py` | The local server (`server.py`). | ~2 s |
| `npm run test:browser` | The app in real Chromium, served by the real `server.py`. | ~2 min |
| `node tests/mutation-check.js` | Breaks the app on purpose and confirms the tests notice. | ~40 s |

Run `node tests.js` after every change. Run all four before merging.

## How the unit tests work

Think of `tests/harness.js` as a flight simulator for the app. It loads the real script out of `index.html` and gives it a fake screen, a fake clock, fake storage, a fake camera and a fake voice. Nothing is copied or re-implemented, so the tests cannot drift from the app.

```js
const { boot } = require('../harness');
const poses = require('../poses');

const app = boot();                       // a fresh app
app.startSet('squat');                    // choose an exercise and start the set
app.hold(poses.squat({ knee: 172 }), 350);   // stand for 350 ms
app.frame(poses.squat({ knee: 85 }));        // one camera frame at the bottom
app.api.state.reps;                       // the app's real state
app.spoken;                               // everything the voice said
app.text('form-feedback');                // what is on screen
```

- `tests/poses.js` builds body positions by angle (`poses.pushup({ elbow: 90, back: 130 })`).
- `tests/framework.js` is the tiny test runner (`section`, `test`, `assert…`).
- Tests live in `tests/unit/*.test.js` and are picked up automatically.
- The fake clock only moves when a test moves it (`app.advance(ms)`, `app.hold(…)`), so timing tests are exact.

## How the browser tests work

`tests/playwright/exercises/`:

| File | Covers |
|---|---|
| `app-shell.spec.ts` | Clean load, welcome screen, all 22 exercises listed, layout fits a phone. |
| `exercises.spec.ts` | Every exercise counts reps or runs its clock. |
| `workout-flow.spec.ts` | A whole set: countdown → reps → rest screen → log → export. |
| `animations.spec.ts` | The drawn figures appear and move. |
| `security.spec.ts` | Hostile saved data, the page security policy, the real pose model, the server allow-list. |

The camera is Chromium's fake camera (a black picture). The pose model is replaced by a stand-in, and tests feed the app poses from the same `tests/poses.js`. `security.spec.ts` loads the real model once.

The app calls `window.__FORMCHECK_TEST_HOOK__` at start-up if a test defined it; `_helpers.ts` uses that to reach the app's real functions as `window.__fc`.

**If Playwright says its browser is missing:** run `npx playwright install chromium`, or set `FORMCHECK_CHROMIUM` to the path of a Chrome/Chromium you already have.

## "Do the tests bite?"

`tests/mutation-check.js` holds a list of deliberate breakages — "count a rep with no glitch guard", "ask for the microphone", "load a script from a CDN". For each one it makes a broken copy of `index.html` in a temp folder, runs `node tests.js` against it, and expects a failure.

When you add an important rule to the app, add a line here that breaks it.

## Writing a test for a bug fix

1. Reproduce the bug in a unit test first (it should fail).
2. Fix `index.html`.
3. The test passes. Run the whole suite.

## What these tests cannot do

They cannot tell you whether a cue *feels* right on a real body in real clothes from 6–7 feet. Form-analysis and gesture changes still need Scott's phone. See `docs/exercise-testing-protocol.md`.
