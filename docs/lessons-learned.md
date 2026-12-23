# Lessons Learned
# Running log of surprises, wrong assumptions, and corrections.
# Update at the end of every session. Read at the start of every session.

---

## How to Use This Doc

At the end of each session, Claude will ask: "What surprised us today?"
Log it here. Over time this becomes the project's institutional memory —
the things that tripped you up once and shouldn't trip you up again.

---

## Log

### 2026-12-22 — Full refresh (engine, rig, UX, security)

**What we assumed:**
> 293 green tests meant the app's logic was protected.

**What was actually true:**
> The old tests ran hand-made *copies* of the app's functions. The app could break while the copies stayed green. Rebuilding the suite to run the real script found two real bugs straight away (slow calibration reps never detected; timed holds announced as "Set done.").

**What we changed:**
> Tests now run the real code (`tests/harness.js`). A "do the tests bite?" check (`tests/mutation-check.js`) breaks the app on purpose and confirms the tests notice.

**Also learned:**
> - **Angles were wrong all along.** The pose model reports 0–1 fractions of the picture; a phone picture is not square. Every hand-tuned number was tuned on a squashed picture. Fixing the math means converting the numbers that matter (hip sag "145" was really ≈135° on an upright phone).
> - **Python's built-in file server shares the whole folder** — including `key.pem` and `.git`. Never use `python -m http.server` in a folder with secrets.
> - **Frame-to-frame comparisons miss slow movement.** Find the turning points (highest and lowest) instead.
> - **A test runner that calls `process.exit()` right after printing can hang on Windows.** Set `process.exitCode` and let Node finish.

### [Date] — [Session Topic]

**What we assumed:**
> e.g. "The invisible barrier was caused by a nearby building."

**What was actually true:**
> e.g. "It was an elevated platform geometry above the walkable surface."

**How we found out:**
> e.g. "Added print statements to log player Y position and found it was being blocked at height, not horizontal position."

**What to watch for next time:**
> e.g. "When debugging collision/barrier issues in Roblox, always check geometry on all three axes before assuming horizontal obstruction."

**Should this update a reference doc?**
> e.g. "Yes — added to assumptions-surfacing.md under 'Common Assumption Traps: In Code'"

---

### 2026-04-24 — Archived from CLAUDE.md during compaction

**ngrok needs HTTP upstream, not HTTPS.** When ngrok proxies to a local HTTPS server, it gets confused. Point ngrok at the HTTP port (8080) and let ngrok handle TLS termination.

**Phone screen recordings are the best debug tool.** When tuning thresholds that show debug overlays, have Scott screen-record on his phone rather than memorizing numbers at 6 feet. Extract frames with ffmpeg (`fps=1/5` gives one frame per 5 seconds) and read the debug text from still images. More reliable than verbal reports. (Full workflow: `docs/debug-video-workflow.md`.)

---

[Add new entries above this line, newest first]

---

## Patterns (Claude fills this in periodically)
> Once 3+ similar lessons appear, Claude should surface the pattern and suggest
> adding it to the relevant reference doc as a standing rule.

| Pattern Noticed | Relevant Doc to Update | Done? |
|---|---|---|
| | | |

---

## Checklist Review Prompt (for Claude)
At the end of each session, ask Scott:
> "Anything surprise us today that we should log here? And do any of the patterns
> in this doc suggest we should update one of the other reference docs?"
