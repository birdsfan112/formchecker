## Status
| Field | Value |
|-------|-------|
| Priority | active |
| Phase | Refresh live — exercise-by-exercise phone checks |
| Updated | 2026-12-23 |
| Summary | **The full refresh is live.** Scott tested it on his iPhone on 2026-12-23 ("App works great. Much better than before.") and asked for it on GitHub Pages for sharing. Pull request [#3](https://github.com/birdsfan112/formchecker/pull/3) was merged to `main` the same day; the site is https://birdsfan112.github.io/formchecker/ (version 2026.12.22 in Settings). What changed: (1) **form checking** — angles are now measured correctly whatever way the phone is propped, single bad camera frames can no longer count a rep or a fault, half reps are called out, calibration is saved and works with slow reps; (2) **animations** — one code-drawn figure for all 22 exercises replaces the stalled video pipeline and the 22 hand-made picker pictures; (3) **UX** — new welcome screen, picker, rest screen with a set summary, settings, portrait and landscape; (4) **security** — no outside code (pose library self-hosted, strict page security policy), saved data treated as untrusted, local server hands out only the app, 4 yt-dlp advisories closed. Tests were rebuilt to run the app's real code: 152 unit, 16 server, 49 browser, and a check that breaks the app 34 ways and confirms the tests notice. An independent security review found no exploitable bug in the app; its hardening suggestions were applied. Full write-up: `docs/specs/refresh-2026-12.md`. Priority moved parked → active because Scott asked for this work on 2026-12-22; his call whether it stays active. |
| Needs Scott | (1) The detailed phone checks in Current Sprint, when convenient — the first pass was a general "works great", not item by item. (2) Recalibrate once on the live site (saved calibration is per site address). (3) Decide whether Priority stays `active`. (4) Update yt-dlp on the Lenovo before using the video pipeline again: `py -m pip install -U "yt-dlp[curl-cffi]"` (installed copy is 2026.3.17, below the new floor). (5) Decide whether to delete the now-unused `assets/` and `pipeline/` folders (Backlog 13). (6) Decide whether FormCheck should get its own site address (Backlog 17) — until then, allow the camera "this time", not "always". (7) Phone mode from the laptop is blocked by the laptop's firewall (Backlog 18) — only matters for testing unpublished changes. |
| Autonomous | Fix whatever the phone checks turn up. Backlog 13 clean-up if Scott says yes; Backlog 7 named constants once he picks a layout. |
| Blockers | None. |

<!-- STATUS BLOCK NOTE: The Status block above is read by Duet on GitHub and by every Claude session. Keep every field current, and push.
     Format must stay as a table. Do not rename fields. "None" is a valid value for any field. -->

# FormCheck — AI Fitness Form Coach

## Current Sprint

<!-- Active work only. Pre-launch checklists, QA tasks, maintenance work, and deployment prep all belong here too — not just new features. -->

### [NEXT:scott] Refresh validation — detailed phone checks (live since 2026-12-23)
*Checklist detail: `docs/specs/refresh-2026-12.md` §7. Use the live site. If Settings does not show version 2026.12.22, reload — the phone is showing an old cached page.*

- [x] iPhone Safari loads the page, camera starts, "Loading pose model…" clears — Scott, 2026-12-23, from the laptop over Tailscale: "App works great. Much better than before."
- [ ] Calibrate & Start works at a normal or slow pace, and is remembered next time
- [ ] Hip-sag cue on push-ups and plank feels as lenient as before, in usual workout clothes
- [ ] New lunge torso check and pull-up swing check do not nag
- [ ] The drawn figure looks like the exercise on all 22 picker cards
- [ ] Readable from 6–7 feet, phone upright and on its side
- [ ] Front camera by default; flip and mirror work in Settings
- [ ] Screen stays on during a set; camera resumes after switching apps
- [ ] Rest screen: summary makes sense, "+15s" works, raising a hand starts the next set
- [x] Merge the pull request and check the live site — merged 2026-12-23 at Scott's request; live site machine-checked (right version, pose model loads, nothing fetched from other sites)

### [NEXT:scott] Phone test all 22 exercises on the new engine
*Use `docs/exercise-testing-protocol.md`. The engine was rebuilt on 2026-12-22, so the ticks earned in April 2026 (arch hangs, scapular pulls and the seven mobility drills) were on the old engine and are reset here.*

- [ ] Pushup
- [ ] Squat
- [ ] Pullup
- [ ] Lunge
- [ ] Plank
- [ ] Pike push-ups
- [ ] Dips
- [ ] Dead hang
- [ ] Leg raises
- [ ] Inverted rows
- [ ] L-sit
- [ ] Pistol squat
- [ ] Glute bridge
- [ ] Arch hangs / scapular pulls
- [ ] Mobility/PT batch — shoulder dislocates, hip flexor stretch, wrist warm-up, band pull-aparts, foam roller, cat-cow, bird-dog

## Backlog

<!-- Future work, roughly priority-ordered. Not checkboxes — these aren't active yet.
     If an item needs a full spec, write the spec in docs/specs/ and link to it here. -->

~~**[SECURITY] yt-dlp — 4 HIGH advisories (GHSA-69qj-pvh9-c5wg, CVE-2026-55404, CVE-2026-50023, CVE-2026-50574)**~~ — **CLOSED 2026-12-22.** Floor in `pipeline/requirements.txt` raised to `>=2026.07.04`, the highest fix version of the four; a test guards it. The copy installed on the Lenovo still needs updating (Status → Needs Scott, the yt-dlp item).
1. **Phase 6 — Monetization & Distribution** — PWA install prompt, landing page, freemium model, user accounts, social sharing, app store wrapper (Capacitor/Ionic)
2. **Form-cue audit (post-framework)** — ✅ Audit + UNREACHABLE fixes shipped 2026-04-26 (`docs/specs/form-cue-audit-2026-04-26.md`). The 3 SUSPECT cues it left open were reworked in the 2026-12-22 refresh: pull-up "chin over the bar" now fires only when a rep reaches the top without the chin clearing the hands; lunge torso check now measures the torso (it used to measure the left hip); glute bridge depth cue is direction-aware. All three need the phone check in the Current Sprint.
3. **Dip orientation nudge** — 🅿️ **Parked 2026-04-26.** Old dip analyzer wrote `angleHint.textContent = 'Face the camera for best tracking'` every frame when `shoulderSpan < 0.10`. Dropped during framework migration (2026-04-10) to avoid adding a per-frame-side-effect hook to the framework. Restore via a small framework `onFrame(lm)` extension, or inline into dip's trackingJoint as a side effect. Re-open trigger: dip-specific tracking issue surfaces during phone-test (Sprint Step 2).
4. ~~**Step 5.7 — Multi-canonical enrichment**~~ — **Superseded 2026-12-22.** Depended on the video-extraction pipeline, which the drawn rig replaced.
5. **Post-workout feedback layer.** The 2026-12-22 refresh delivered the per-set half: a rest-screen summary after every set (reps, form score, depth, tempo, one thing to fix), per-rep scores and saved history. Still open: a post-workout dashboard (form trends, weakest points across exercises) and session-over-session comparisons. All on-device, no backend.

### Grossness audit follow-ups (2026-04-26 cross-project sweep)

*Items 6 and 8–12 were closed before the 2026-12-22 refresh; their code references describe the app as it was then.*

6. ~~**Form-check evaluation loop duplicated between `buildRepAnalyzer` and `buildTimedAnalyzer`**~~ — **CLOSED 2026-05-11.** Extracted shared `evaluateFormChecks(formChecks, configId, checkArgs, speakFn)` helper directly above the analyzer builders; both call sites now delegate. RepAnalyzer passes `[lm, angleNow, phase, goingDown, goingUp, phaseExtremum]` + `speak`; TimedAnalyzer passes `[lm, null, null, false]` + `speakForce`. Helper centralizes the try/catch + score accumulation + first-failing-cue feedback + cooldown gate. Regression test (`backlog #6: form-check eval loop appears exactly once`) reads `index.html`, strips line comments, and asserts `check.check(` appears exactly once.
7. [NEXT:scott] **Hardcoded threshold numbers across the 22 exercise configs, with thin rationale.** Started in the 2026-12-22 refresh: the push-up/plank body-line limits are now named constants with their history (`BODY_LINE_SAG`, `BODY_LINE_MILD`), and the engine's timing constants are named. Still open: the rest of the per-exercise limits. Needs Scott's design call — one named-constants table at the top of the script, or keep each limit beside its exercise.
8. ~~**`goDeeper` form check duplicated across 5+ exercise configs with identical logic.**~~ — **CLOSED 2026-05-11.** Extracted `makeGoDeeper(exerciseId, bottomKey, opts)` factory next to `evaluateFormChecks`. Defaults: `tolerance = 12`, `scoreDeduction = 15`, `message = 'Go deeper'`. Pushup/lunge/pike/dip use defaults; squat overrides `scoreDeduction: 20` and a dynamic `message` function (`pastFirstSet() ? 'Try deeper — hold a support for balance' : 'Go deeper'`). Each exercise config now calls one-line `makeGoDeeper('<id>', '<bottomKey>')`. Regression test (`backlog #8: id: 'goDeeper' appears exactly once`) asserts the literal appears once — inside the factory body.
9. ~~**Color values hardcoded in 3 separate locations.**~~ — **CLOSED 2026-05-11.** Added 10-entry `const COLORS` block near the top of the script section: `active`/`warning`/`good`/`bad`/`muted`/`light`/`exerciseDefault` hex + `skeletonActive`/`skeletonIdle`/`startGlow` rgba. Replaced every canvas `fillStyle`/`strokeStyle`, skeleton ternary, start-button `boxShadow`, and inline-HTML `style="color:..."` template string with `COLORS.<key>` references. `EXERCISE_COLORS` (per-exercise categorical chart palette) left intact — it's data, not theme. CSS custom properties in `<style>` block left intact per spec. Regression test (`backlog #9: COLORS palette literals do not appear outside COLORS/EXERCISE_COLORS`) brace-strips both definition blocks then asserts no bare palette literals remain in JS context.
10. ~~**`fetch('assets/animations/${ex}.json')` uses bare relative path; breaks on non-root deploys.**~~ — **CLOSED 2026-05-11.** Added `assetURL(path) => new URL(path, document.baseURI).href` helper above `loadTrajectory`; wrapped the single `fetch('assets/animations/${ex}.json')` call. App will now resolve correctly on both `https://site.com/` and `https://site.com/FormChecker/` (or any other subpath). Regression test (`backlog #10: no bare relative-path fetch('assets/...') calls remain`) asserts zero matches for `fetch(['"`]assets/` in JS context. Helper is in place so any future fetches just wrap their path the same way.
11. ~~**Playwright pushup spec passes vacuously**~~ — **CLOSED 2026-05-06.** Pipeline closure (`e55f357`) replaced the body with `test.todo()` so CI now surfaces the incomplete coverage instead of blessing a vacuous pass. Bigger fix (record Y4M + add real pose-detection assertions) tracked by the per-exercise pushup checkbox in Sprint Step 2.
12. ~~**Warmup calibration thresholds `< 165` and `firstPeak - 15` lack rationale**~~ — **CLOSED 2026-05-06.** Pipeline closure (`e55f357`) added inline rationale at `index.html:1995–1998`: `< 165` (excludes near-vertical poses) AND `< firstPeak - 15` (≥15° drop; jitter filter, tighter would miss slow movers). Broader fix (hoist all per-exercise constants into config JSON, named-constants table) remains as #7.

*Source: cross-project grossness audit run 2026-04-26 (see also Smart TV Calendar Backlog 15–18, ProBonofy Backlog 12–16, LegalGuard Backlog 3–7, and Claude System Backlog 28–29). Audit lens captured as `~/.claude/skills/gross-code-auditor/SKILL.md`.*

### Refresh follow-ups (2026-12-22)

13. [NEXT:scott] **Delete the unused `assets/` and `pipeline/` folders?** The app no longer reads either. Removing `pipeline/` also removes the yt-dlp dependency, so its advisories stop coming. The drawn figures are now live; do this once Scott is happy with them on all 22 cards. Scott's call.
14. **A voice cue dropped by the one-cue-per-rep rule still uses up its cooldown**, so it can be delayed longer than intended (`docs/specs/voice-architecture.md`, Known wrinkle). Small fix, but it is in the voice gating — plan first.
15. **Tighten the page security policy further.** It currently allows inline scripts because the app is one file with no build step (`docs/specs/refresh-2026-12.md` §4). Options: a script fingerprint checked by a test, or Trusted Types.
16. **Move to the newer MediaPipe Tasks pose library.** The self-hosted one is the 2023 legacy build, pinned and checksummed.
17. [NEXT:scott] **Give FormCheck its own site address?** Every GitHub Pages project under one account shares one site address, and browsers remember storage and camera permission per address. So another page at `birdsfan112.github.io` (Emotional Battle Bots is there today) could read FormCheck's saved data or, if the camera was allowed "always", open the camera. All of those pages are Scott's own; it matters only if one has an injection bug or shows outside content. Options: a custom domain for this repo, a GitHub organization of its own, or accept it. Detail: `docs/specs/refresh-2026-12.md` §4.
18. [NEXT:scott] **Phone mode from the laptop is blocked on the Lenovo.** Windows files the home Wi-Fi as a Public network, and its firewall lets Python accept connections on Private networks only, so the phone address `start.bat` prints times out ("server stopped responding"). Found 2026-12-23. The published site covers everyday use; this only matters for testing changes before they are published. Options: (a) keep using Tailscale — it worked on 2026-12-23 with the server on a different port, because 8443 is already taken on the laptop's Tailscale address; making that a proper `start.bat` choice is a small job; (b) one firewall rule for Python on port 8443 from same-Wi-Fi devices (needs admin; applies on any Public network); (c) switch the Wi-Fi to Private — rejected, it would open many other programs on the laptop to the Wi-Fi at the same time. Scott's call between (a) and (b).


## Decisions

<!-- Lightweight ADR table. Prevents re-opening settled questions.
     Status options: Accepted | Superseded | Revisit -->

| Date | Decision | Context | Status |
|------|----------|---------|--------|
| 2025-Q1 | Single HTML file — no build step | Keeps deployment dead simple; GitHub Pages auto-deploys on push to main | Accepted |
| 2025-Q1 | MediaPipe Pose over TensorFlow.js | Faster, more accurate, better mobile support | Accepted |
| 2025-Q1 | Web Speech API for audio coaching | Plays alongside music; no audio file management needed | Accepted |
| 2025-Q1 | No backend — fully client-side | Privacy-first; no data leaves the device | Accepted |
| 2025-Q2 | GitHub Pages hosting (not Vercel) | Free, auto-deploys on push to main via GitHub Actions | Accepted |
| 2026-Q1 | Data-driven exerciseRegistry | Merged exerciseMeta + exercises — adding an exercise is now one object + one `<option>` | Accepted |
| 2026-Q1 | Lite MediaPipe model (complexity 0) | Reduced thermal load ~50% on mobile; acceptable accuracy tradeoff for bodyweight exercises | Accepted |
| 2026-Q1 | Smart calibration covers multiple exercises | Squat ROM → squat + lunge; pushup ROM → pushup + pike + pullup. 6 reps calibrates all 4 rep-based exercises | Accepted |
| 2026-04-17 | Automated asset pipeline for animations + picker | Replace hand-authored 2-keyframe lerp + 7-shared-SVG picker with MediaPipe-extraction pipeline. YouTube allowed as source (coordinates not pixels). 60-frame loops. Minimalist silhouette picker via `imagegen`. ROM baseline as bonus output. | Superseded 2026-12-22 (drawn rig — see refresh decision below) |
| 2026-04-24 | Picker silhouette format flip: SVG → manual web-UI PNG (all 22) | Hand-coded geometric SVG worked for 17 cards but couldn't hit iconicity at 70×62 for the 5 audit-target exercises (dips, inverted rows, glute bridge, hip flexor, foam roller). Replacing only the 5 in the new style would leave a mixed picker; redoing all 22 keeps grid coherence. **Generation method pivoted 2026-04-26** from API-batch to manual web-UI workflow (ChatGPT/Gemini/DALL-E) after Pollinations Flux failed dip calibration (4 attempts, wrong pose) and free icon libraries showed insufficient coverage. PNG files at `assets/silhouettes/<id>.png`, drop `EXERCISE_SVGS`/`getSvgKey`. Specs: `docs/specs/picker-png-rebuild.md` + `docs/specs/picker-png-prompts.md`. | Superseded 2026-12-22 (drawn rig — see refresh decision below) |
| 2026-12-22 | Code-drawn figure ("rig") for all animations and picker cards | One jointed mannequin drawn by code for all 22 exercises: welcome screen, picker, "how it moves" card, start-position guide. No picture or animation files. Replaces the video-extraction pipeline (2 of 22 clips done) and the 22 hand-generated picker PNGs (0 of 22 done), both stalled on manual work. Rejected: finishing the pipeline — more manual curation for a result that still needed per-clip review. | Accepted (published 2026-12-23 after Scott's phone test; card-by-card look still open in Current Sprint) |
| 2026-12-22 | Self-host the pose library; strict page security policy; no outside code or network calls | Scripts used to load from a public CDN at run time with camera access. Now in `vendor/mediapipe-pose/` with checksums; tests ban outside URLs, network calls and HTML-from-data. Cost: 18 MB in the repository. Inline scripts stay allowed (single file, no build step) — Backlog 15. | Accepted |
| 2026-12-22 | Angles corrected for picture shape; hip-sag limits converted, other fixed limits keep their numbers | The old math measured angles on an un-squashed picture. Push-up/plank hip-sag "145/155" really meant about 135/147 true degrees on an upright phone, so those were converted to keep the phone-tested leniency. Rejected: keeping 145 as true degrees — an untested tightening of a limit CLAUDE.md says not to tighten. Detail: `docs/specs/refresh-2026-12.md` §3. | Accepted (published 2026-12-23; the hip-sag feel check still open in Current Sprint) |
| 2026-12-22 | Calibration is saved, and covers 8 exercises | Three squats + three push-ups now set squat, lunge, pistol, push-up, pull-up, pike, dip and row, and the result is remembered between sessions. Extends the 2026-Q1 smart-calibration decision. | Accepted |
| 2026-12-22 | Tests run the app's real code; a mutation check proves they bite | The old 293 tests ran copies of the app's functions and could stay green while the app broke. `tests/harness.js` runs the real script; `tests/mutation-check.js` breaks the app on purpose 34 ways. | Accepted |
| 2026-12-22 | Local server hands out a fixed list of files | `start.bat` laptop mode used Python's file server, which shared the whole folder including `key.pem` and `.git`. `server.py` now serves only the app's files in both modes. | Accepted |
| 2026-12-23 | Publish the refresh on GitHub Pages | Scott tested it on his iPhone ("App works great. Much better than before.") and asked for it on GitHub Pages for sharing, as before. Pull request #3 merged to `main`; the site address is unchanged. The shared-site-address limit (Backlog 17) is accepted for now. | Accepted |


## Reference Docs

<!-- Only include files that are genuinely referenced session-to-session. -->

- [`docs/specs/refresh-2026-12.md`](docs/specs/refresh-2026-12.md) — the December 2026 refresh: evaluation, what changed, threshold policy, security model, phone checklist
- [`docs/specs/architecture-map.md`](docs/specs/architecture-map.md) — where everything lives in `index.html`
- [`docs/specs/voice-architecture.md`](docs/specs/voice-architecture.md) — voice gating layers and cooldowns
- [`docs/playwright-harness-guide.md`](docs/playwright-harness-guide.md) — testing guide (unit, server, browser, mutation check)
- [`docs/exercise-testing-protocol.md`](docs/exercise-testing-protocol.md) — 9-step phone testing checklist per exercise
- [`docs/specs/exercise-framework-spec.md`](docs/specs/exercise-framework-spec.md) — framework refactor spec (2026-04; the framework's shape survives the refresh)
- [`docs/specs/form-cue-audit-2026-04-26.md`](docs/specs/form-cue-audit-2026-04-26.md) — form-cue audit findings
- [`docs/session-log-archive.md`](docs/session-log-archive.md) and [`docs/roadmap-archive.md`](docs/roadmap-archive.md) — session history
- Superseded 2026-12-22, kept for history: `docs/specs/animation-paradigm-evaluation.md`, `docs/specs/animation-pipeline-implementation.md`, `docs/specs/exercise-signature-schema.md`, `docs/specs/picker-png-rebuild.md`, `docs/specs/picker-png-prompts.md`, `docs/specs/picker-svg-audit-fix.md`, `docs/specs/visual-polish-sprint.md`, `docs/refactor-audit-2026-04-10.md`
