# FormCheck — Architecture Map

Where things live in `index.html` (rewritten for the December 2026 refresh — see `refresh-2026-12.md`).

**File order:** security policy + CSS → HTML → one `<script src>` for the self-hosted pose library → the app script (everything inside one `window.addEventListener('load', …)` block).

Sections in the app script are marked `// ===== NAME =====`. Search for the name; line numbers drift.

## Sections, in order

| Section | What is in it |
|---|---|
| `STATE` | `const state = {…}` — everything about the current workout. `APP_VERSION` sits just above it. |
| `COLORS` | `COLORS` and `EXERCISE_COLORS`. The only place colour values may appear (a test enforces it). |
| `SMALL UTILITIES` | `clamp`, `median`, `fmtClock`, and `store` (the wrapper around the browser's saved data — every read and write goes through it). |
| `GEOMETRY` | `angle()` (corrects for picture shape via `frameAspect`), `setFrameAspect`, `vis`, `triVis`, `sideAngle` (weights each body side by visibility), `torsoLean`, `isFrontView`, joint tables `J` and `BODY`. |
| `MANNEQUIN RIG` | `RIG` — the drawn figure for all 22 exercises: `RIG.draw(ctx, id, t, rect, style)`, `RIG.joints`, `RIG.period`. No colour values inside. |
| `EXERCISE REGISTRY` / `EXERCISE FRAMEWORK` | `exerciseRegistry`, `addExercise`, `validateExerciseConfig`, `evaluateFormChecks`, `makeGoDeeper`, `buildRepAnalyzer`, `buildTimedAnalyzer`. Engine constants (`FAULT_PERSIST_MS`, `MIN_RETURN_MS`, `MIN_CYCLE_MS`, `DIRECTION_JITTER`) live here. |
| `CALIBRATION` | `defaultCalibration`, `sanitizeCalibration`, `persistCalibration`, `restoreCalibration`, `resetCalibration`, file import. |
| `EXERCISE CONFIGS` | The 22 `addExercise({…})` blocks, plus shared helpers (`hipDrop`, `bodyLineAngle`, `BODY_LINE_SAG`, `BODY_LINE_MILD`, `standingInPosition`, `hangingInPosition`). |
| `DOM` / `PREFERENCES` | Element lookups; `prefs` (voice, rest length, camera facing, mirror). |
| `VOICE` | `speak`, `speakForce`, `cueShouldFire`, `pastFirstSet`, iOS audio unlock. See `voice-architecture.md`. |
| `ON-SCREEN MESSAGES` | `showFeedback`, `clearFeedback`, `toast`. |
| `WARMUP CALIBRATION` | Guided calibration: `startWarmupCalibration`, `analyzeWarmup` (turning-point detector), `computeWarmupThresholds`, `applyAllCalibrationResults`. |
| `PERSISTENCE` / `EXPORT` / `PROGRESS CHART` / `TEMPLATES` | Storage wrapper `store`, `sanitizeSet`, `sanitizeHistory`, `saveCurrentSession`, `csvCell`, `buildCSVExport`, chart drawing, `sanitizeTemplates`. |
| `FRAME POSITIONING AUTO-DETECT` | `checkPositioning` — is the person lined up with the guide? |
| `GESTURE DETECTION` | `isRaisedPalm`, `detectPalmGesture` (raise a hand to start). |
| `AUTO-START FOR FLOOR EXERCISES` | `detectAutoStart` — hold the start position 3 seconds. |
| `POSITION VALIDATION` | `isInPosition`, `lostTrackingPart`. |
| `WORKOUT STATE MACHINE` | `setWorkoutState(idle / countdown / active / paused / warmup)`, `startCountdown`. |
| `SET SUMMARY` … `REST PERIOD + SET SUMMARY` | `buildSetSummary`, `buildSetStats`, `resetSetState`, `selectExercise`, `finishSet`, `startRestPeriod`, `stopRest`. |
| `SHEETS` … `SETTINGS SHEET` | Bottom sheets: exercise picker, workout log, templates, settings. |
| `STAGE GEOMETRY` | `videoRect()` — where the camera picture sits inside the screen (letterboxed). |
| `SKELETON OVERLAY` / `START-POSITION GUIDE` / `DEMO + WELCOME ANIMATIONS` / `RENDER LOOP` | Everything drawn on the canvases. |
| `POSE PIPELINE` | `onPose(results)` — the one entry point for every camera frame. |
| `POSE MODEL` / `CAMERA` | Loading the model, `openStream()`, `frameLoop` (time-throttled), failure handling. |
| `WELCOME SCREEN` / `KEEP THE SCREEN ON` / `BACKGROUNDING RECOVERY` / `STARTUP` | App start, wake lock, coming back from another app. |
| `TEST HOOK` | Hands the real functions to automated tests. Does nothing unless a test defines `window.__FORMCHECK_TEST_HOOK__` first. |

## One camera frame, start to finish

`frameLoop` → pose model → `onPose(results)` → (idle) `checkPositioning` + `detectPalmGesture` / `detectAutoStart` · (active) `lostTrackingPart` → `isInPosition` → the exercise's analyzer → `evaluateFormChecks` → `showFeedback` / `speak`.

## Other files

| File | Purpose |
|---|---|
| `vendor/mediapipe-pose/` | The self-hosted pose library and model, with `SHA256SUMS`. Never edit by hand. |
| `server.py`, `start.bat` | Local server. Hands out only the app's own files. |
| `tests.js`, `tests/` | Tests. See `docs/playwright-harness-guide.md`. |
| `.nojekyll` | Tells GitHub Pages to serve files as they are. |
| `assets/`, `pipeline/` | Left over from the old animation pipeline. Not used by the app. |
