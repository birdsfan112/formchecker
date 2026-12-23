# FormCheck refresh — December 2026

**Date:** 2026-12-22 (EST) · **Status:** **published 2026-12-23** at https://birdsfan112.github.io/formchecker/ (pull request #3 merged to `main`) after Scott's first iPhone test: "App works great. Much better than before." The item-by-item phone checks in §7 are still open.

Scott's brief: *"evaluate a full refresh. Better form checking, better animations, better UX. No interview, just go to town. And make sure it's secure."*

This document is both the evaluation (what was wrong) and the record of what was built. It is written to be read cold.

---

## 1. Evaluation — what the old app got wrong

The old app worked, but reading the code and testing it turned up real defects in all four areas. The ones that mattered most:

| Area | Problem found | What it looked like to a user |
|---|---|---|
| Form checking | Angles were measured on the camera picture *without un-squashing it*. The pose model reports positions as 0–1 fractions of the picture's width and height; a phone picture is not square, so every angle was off, by a different amount in portrait than in landscape. | The same body position scored differently depending on how the phone was propped. |
| Form checking | One bad camera frame could count a rep or fire a form fault. | Phantom reps; "tighten your core" when nothing was wrong. |
| Form checking | A half rep was silently ignored. | "Why didn't that count?" with no answer. |
| Form checking | The lunge "torso" check measured the *left hip* angle, which is about 90° whenever the left leg is in front. | Nagged on every good rep with the left leg forward. |
| Form checking | Pull-up "chin over the bar" fired on the way *down*; glute bridge cues misfired the same way. | Cue for a mistake you didn't make. |
| Form checking | Guided calibration compared one frame with the next, so slow reps (2–3° per frame) were never noticed. | Calibration stuck at "0/3" if you moved carefully. |
| Form checking | Timed holds announced their milestone every frame; floor exercises did not auto-start reliably. | Voice spam; standing up to tap the phone. |
| Data | Timed holds were never logged. Calibration was never saved. The Templates screen could crash. | Lost work; recalibrating every session. |
| Data | CSV export did not quote its cells. | Broken spreadsheet columns; a cell starting with `=` would run as a formula in Excel. |
| Animations | Two hand-made key poses per exercise, blended. A pipeline to extract real motion from videos existed but needed 20 more clips curated by hand; the picker needed 22 hand-generated pictures. | Stiff figures; two stalled to-do lists on Scott. |
| UX | Countdown could not be cancelled. The camera could be opened twice. No rest-screen summary. Layout assumed one orientation. | Small daily annoyances. |
| Security | Scripts loaded from a public CDN at run time, with no security policy on the page. | If the CDN (or anything between it and the phone) were ever tampered with, that code would run with camera access. |
| Security | "Laptop mode" in `start.bat` ran Python's built-in file server, which hands out **every file in the folder** — including `key.pem` and the whole `.git` history. | Anyone on the same network could download the private key. |
| Security | Saved data and imported calibration files were trusted as-is and written into the page as HTML. | A hostile file or saved value could inject content. |
| Security | Four open HIGH advisories on `yt-dlp` (video pipeline only). | — |

**Verdict:** a full refresh was justified. The architecture (single file, no backend, on-device pose model) is right and was kept. The engine, the visuals, the screens and the security posture were rebuilt on top of it.

---

## 2. What was built

### 2.1 Form checking

- **True angles.** `angle()` now corrects for the picture's shape (`frameAspect`), so a squat reads the same in portrait and landscape. See §3 for what this did to the thresholds.
- **Steadier readings.** Rep angles go through a median-of-3 filter. Each side of the body is weighted by how well the camera can see it (`sideAngle`), so a half-hidden arm no longer drags the reading around.
- **Glitch guards.** A rep must take at least 450 ms end to end and spend at least 180 ms coming back up. A form fault must persist for 300 ms before it counts.
- **Half reps are named.** Going part-way down and back up shows and says why ("Half rep — chest lower"); not fully finishing shows the lockout message.
- **Direction-aware cues.** Depth cues only fire at the right moment of the rep (`makeGoDeeper`); pull-ups need the chin over the hands to count (`downGate`).
- **Lost-tracking gate.** If the key joints are not visible, the set pauses its judgement and says which part of you is out of view, instead of guessing.
- **Calibration that sticks.** Three squats and three push-ups calibrate 8 exercises; the result is saved and restored next time. Calibration now finds the turning points of the movement (top and bottom) instead of comparing frame to frame, so slow reps work.
- **22 exercises**, each defined in one block and validated at start-up (`validateExerciseConfig`).

### 2.2 Animations

- **One drawn figure ("the rig") for everything.** A jointed, filled mannequin is drawn by code for all 22 exercises. It appears on the welcome screen, on every picker card, in the "How it moves" card before a set, and as the stand-here guide over the camera picture.
- No picture or animation files are downloaded. The old `assets/` folder and the video pipeline are no longer used by the app (see §6).
- **Smoother overlay.** The skeleton glides between camera frames instead of jumping; joints involved in a form fault are highlighted; a score flashes on each rep; a depth gauge fills as you go down.
- Respects the phone's "reduce motion" setting.

### 2.3 UX

- New welcome screen, top bar, exercise picker with category filters, and bottom sheets for log, templates and settings.
- Big rep counter and one-line feedback readable from 6–7 feet. Works in portrait and landscape.
- **Rest screen** after each set: reps, form score, depth, tempo, one thing to fix next set, a countdown ring, "+15s" and "Start Next Set". Raising a hand still starts early.
- Countdown can be cancelled. Sets are saved the moment they finish, so a refresh loses nothing.
- Settings: voice on/off, rest length, flip camera, mirror, save/load/reset calibration, clear all data (two taps).
- The screen stays awake during a workout; the camera recovers when you switch apps and come back.
- Clear messages while the pose model loads, and if the camera or model fails.

### 2.4 Security

See §4 for the full model. In short: no outside code, a strict page security policy, all saved data treated as untrusted, a local server that hands out only the app, and the open advisories closed.

---

## 3. Thresholds: what changed and what did not

Fixing the angle math changes what every number *means*. Policy used:

1. **Calibrated numbers** (rep depth and lockout for the 8 calibrated exercises) are measured from your own reps with the new math, so they adjust themselves. **Recalibrate once** after this update.
2. **Hand-tuned limits that CLAUDE.md says not to tighten** were converted so they behave on an upright phone exactly as before:

| Check | Old number | What it really meant on an upright phone (3:4 picture) | New number (true degrees) |
|---|---|---|---|
| Push-up / plank "hips dropping", "hips too high" | 145° | ≈134° | `BODY_LINE_SAG = 135` |
| Plank mild sag (silent score deduction) | 145–155° | ≈134–147° | `BODY_LINE_SAG`…`BODY_LINE_MILD = 147` |

A unit test rebuilds the old formula and proves the conversion.

*Why not keep "145"?* With true angles, 145 would fire on about 25% less sag than before. CLAUDE.md's Known Quirks say this limit is loose on purpose (baggy clothing shifts the hip landmark) and must not be tightened without a phone test. **Rejected alternative:** keep 145 and call it "stricter coaching". Rejected because it would be an untested tightening. If Scott wants stricter hip coaching, raise `BODY_LINE_SAG` toward 145 and test in normal workout clothes.

3. **Other fixed limits keep their old numbers and now mean true degrees.** The geometry is too varied to convert cleanly. On an upright phone the practical effect is small, but two are worth watching:
   - Hanging exercises, "keep arms straight" (`< 150°`): slightly *more* forgiving than before (old effective ≈157°).
   - L-sit "legs dropping" (`> 120°`): slightly *less* forgiving than before (old effective ≈128°). The L-sit had not been phone-tested yet.
4. **New checks written for this refresh** (true degrees, never phone-tested): lunge torso more than 30° off vertical; pull-up swing more than 25° off vertical.

Engine constants, all in `index.html`: `FAULT_PERSIST_MS = 300`, `MIN_RETURN_MS = 180`, `MIN_CYCLE_MS = 450`, `DIRECTION_JITTER = 0.06`, half-rep line at 50% of the range, timed-hold gap `MAX_GAP_MS = 600`, calibration `WARMUP_REVERSAL = 10`.

---

## 4. Security model

**What there is to protect:** the camera feed, the workout history in the browser's storage, and (on the laptop) the HTTPS key file. There are no accounts, no passwords and no server-side data.

| Risk | Defence | Proved by |
|---|---|---|
| Outside code running with camera access | The pose library is **self-hosted** in `vendor/mediapipe-pose/` with a checksum list. The page's security policy (CSP) allows scripts, connections, images and media from this site only. | Unit guards; browser test loads the real model with zero outside requests and zero policy violations |
| Video leaving the device | The app contains no network calls at all (`fetch`, sockets, beacons, recorders are banned by a test). The camera is opened once, video only, never the microphone. | Unit guards + browser test |
| Hostile saved data or calibration file | Everything read from storage or a file is cleaned first: known keys only, numbers clamped, lengths capped, files over 64 KB refused. The page never builds HTML from data (`innerHTML` and friends are banned by a test). | Unit tests + browser test with hostile data |
| Spreadsheet formula injection | Every CSV cell is quoted; cells starting with `= + - @` are neutralised. | Unit tests |
| Local server leaking files | `server.py` hands out a fixed list of files and nothing else — a web address is looked up in that list and is never turned into a file path. GET/HEAD only. `start.bat` no longer uses Python's file server. Laptop mode listens on this computer only. | 12 server tests + browser test |
| Weak HTTPS on the phone link | TLS 1.2 or newer; the key file is locked to your own Windows account (other accounts on the laptop cannot read it); the certificate is regenerated after 330 days. | Server tests |
| One device tying up the laptop server | A device may hold 24 connections at once, and each request gets 60 seconds. | Server tests |
| The app being loaded invisibly inside another site's page (to trick taps into wiping saved data) | The app refuses to start inside a frame. | Unit test |
| Camera left running behind another tab | The camera switches off whenever the tab or app goes to the background, and back on when it returns. | Unit test |
| Known-vulnerable dependency | `yt-dlp` floor raised to `2026.07.04` (closes GHSA-69qj-pvh9-c5wg, CVE-2026-55404, CVE-2026-50023, CVE-2026-50574). | Unit guard |
| Secrets in the repository | `*.pem` and `.env` are ignored; history was checked — no key was ever committed. | Unit guard |

**Known limits, accepted on purpose:**

- **The policy allows inline scripts** (`'unsafe-inline'`). The app is one file with its script inside it and no build step, so there is nothing to compute a script fingerprint at deploy time. The "never build HTML from data" rule is what stops injection; the policy is the second line. It blocks loading outside code and background requests to other sites; it cannot stop a page from navigating away. *Rejected alternative:* a hash-based policy — one stale hash would blank the whole app on the next deploy.
- **Shared site address — storage *and* camera permission.** On GitHub Pages every project under the same account lives at one site address (`birdsfan112.github.io`). Browsers hand out storage and remembered permissions per site address, not per project. So another of Scott's own pages there could read or write FormCheck's saved data — which is why saved data is treated as untrusted — and, if the camera was allowed "always", could open the camera without asking. Today every page at that address is Scott's own. It matters if one of them ever has an injection bug or shows outside content. *The real fix is a separate site address for FormCheck* (a custom domain, or a GitHub organization of its own) — Scott's call, roadmap Backlog 17. Until then: allow the camera "this time" rather than "always".
- **Phone mode is visible to the local network.** Anyone on the same Wi-Fi can load the app from the laptop. They get only the public app files.
- **Phone mode's certificate is home-made.** The phone shows a warning the first time, and it cannot prove it is really talking to the laptop — someone else on the same Wi-Fi could pretend to be it. Use phone mode on your own Wi-Fi only; away from home use the published site, which has a real certificate.
- **Phone mode is blocked on Scott's laptop as it is set up today.** Windows files the home Wi-Fi as a *Public* network, and its firewall lets Python accept connections on *Private* networks only. The phone address that phone mode prints therefore times out ("server stopped responding"). Found on 2026-12-23; that day's phone test ran over Tailscale instead (the laptop's Tailscale address, server on a different port because 8443 is already taken there). Nothing was changed in the firewall. Options are in roadmap Backlog 18. For everyday use the published site makes phone mode unnecessary.
- **The existing `key.pem`** in the main FormChecker folder was made before the key was locked down. It is tightened automatically the next time phone mode starts. If anyone else has an account on the laptop, delete `cert.pem` and `key.pem` once so a fresh pair is made.
- **The repository and site are public.** Nothing private is in them; keep it that way.
- **The pose library is the 2023 "legacy" MediaPipe Pose.** It is pinned and checksummed. Moving to the newer MediaPipe Tasks library is a possible later project.

**Scott's machine:** the installed `yt-dlp` is 2026.3.17, older than the new floor. Update it before using the video pipeline: `py -m pip install -U "yt-dlp[curl-cffi]"`.

---

## 5. Tests — and do they bite?

The old suite tested *copies* of the app's functions, so the app could break while the tests stayed green. The new suite runs the **real script from `index.html`**.

| Suite | Command | Count | What it is |
|---|---|---|---|
| Unit + guards | `node tests.js` | 152 | Real app code in a stand-in browser (`tests/harness.js`), driven with hand-built poses (`tests/poses.js`). Plus static security guards. About 1 second. |
| Server | `py -m unittest tests/test_server.py` | 16 | The local server: allow-list, traversal attempts, TLS, headers, key-file permissions, connection limits. |
| Browser | `npm run test:browser` | 49 | Real Chromium, served by the real `server.py`: every exercise, a full set end to end, animations, security. About 2 minutes. |
| "Do the tests bite?" | `node tests/mutation-check.js` | 34 | Breaks the app on purpose 34 different ways and confirms the tests notice each one. |

Result on 2026-12-22: all green; **34 of 34 deliberate breakages caught**. Re-run on 2026-12-23 just before publishing: all green again. The first run of the mutation check caught 27 of 31 — the four gaps were closed with new tests.

**Independent security review (2026-12-22).** A separate reviewer, given the code and not the conclusions, found no remotely exploitable bug in the app: data never reaches the page as HTML, and nothing sends anything off the device. It raised two deployment risks (the shared site address and the home-made phone-mode certificate — both now in the known limits above) and five hardening items, all applied: the frame check, camera off in the background, the Windows key-file lock, the server connection limits, and `start.bat` running from its own folder.

Two real bugs were found by writing these tests and fixed: slow calibration reps not being detected, and timed holds being announced as "Set done."

**What machine tests cannot tell you:** whether the cues feel right on a real body, in real clothes, from 6–7 feet, on an iPhone. See §7.

---

## 6. Superseded

- **Video-extraction animation pipeline** (Decision 2026-04-17) and **picker PNG rebuild** (Decision 2026-04-24): replaced by the drawn rig. Scott's "curate 20 clips" and "generate 22 PNGs" to-dos are no longer needed.
- `assets/`, `pipeline/` and their specs are left in the repository, unused by the app. Removing them is a separate clean-up (Scott's call).
- The 25 old Playwright files (mostly placeholders) were replaced by 5 real ones.
- `TESTING_SUMMARY.txt` and `TEST_REPORT.md` (reports on a 34-test suite from the first version) were deleted. `architecture-plan.md` and `formchecker-architecture-research.md` describe the old app.

---

## 7. Phone checklist for Scott

Everything below needs a real phone. Use the live site and check that Settings shows version 2026.12.22; if it does not, reload — the phone is showing an old cached page.

*2026-12-23: item 1 passed on Scott's iPhone ("App works great. Much better than before."). Items 2–10 were not reported one by one.*

1. **iPhone Safari loads it.** Camera prompt appears, then "Loading pose model…" clears within about 15 seconds. *This is the most important check* — the new security policy could only be machine-tested in Chrome.
2. **Calibrate & Start.** Three squats, three push-ups, at a normal or slow pace. Close and reopen: it should say the calibration is saved.
3. **One set each:** push-ups, squats, plank, pull-ups. Do the reps count? Does a deliberate half rep get called out? Are the cues sensible?
4. **Hip-sag cue** on push-ups and plank should feel exactly as lenient as before, in your usual clothes.
5. **Lunge and pull-up** have new torso/swing checks — do they nag?
6. **The drawn figures:** flick through all 22 picker cards. Does each one look like its exercise?
7. **Readable from 6–7 feet**, phone upright and on its side.
8. **Camera:** front camera by default; flip and mirror work in Settings.
9. **Screen stays on** during a set; switching apps and coming back resumes the camera.
10. **Rest screen:** summary makes sense; "+15s" works; raising a hand starts the next set.

---

## 8. Follow-ups noticed, not done

- A voice cue that is dropped by the one-cue-per-rep rule still uses up its 15-second cooldown, so it can be delayed longer than intended.
- Named constants for the remaining per-exercise limits (roadmap Backlog #7). `BODY_LINE_SAG` / `BODY_LINE_MILD` are the first two.
- Remove the unused `assets/` and `pipeline/` folders once Scott is happy with the drawn figures on all 22 cards (roadmap Backlog 13).
- Consider the newer MediaPipe Tasks pose library.
- Decide whether FormCheck gets its own site address (§4, known limits).
- Decide how phone mode should reach the phone on Scott's laptop: Tailscale as a proper `start.bat` choice, or one firewall rule (§4, known limits; roadmap Backlog 18).
