# FormCheck — Voice Coaching Architecture

The voice uses layered gating so it never talks over itself. Do not bypass these layers — if something "needs" to speak every frame, it's a bug.

## The layers

Every spoken line passes through `speak(text, force)`. In order:

1. **Voice switch.** Nothing is spoken when voice is off (`state.voiceEnabled`, set from Settings).
2. **One cue per rep.** `speak()` stays silent if a cue was already spoken this rep (`state.spokenThisRep`). The flag resets when a rep is counted, when a half rep ends, and when a set starts. `speakForce()` skips this layer only.
3. **No echo.** The same sentence is never spoken twice within 6 seconds — this applies to `speakForce()` too.
4. **Per-cue cooldown.** Before calling `speak`, form cues ask `cueShouldFire(cueKey, ms)`. All form cues of one exercise share one key (`<exercise>-form`) unless a check sets its own `cue.key`, so two different problems in a row do not turn into a lecture.

A form fault must also **last 300 ms** before it counts at all (`FAULT_PERSIST_MS`) — that is the engine, not the voice, but it is why one bad camera frame never speaks.

## Which function to use

- **`speak(text)`** — form coaching during a rep: form faults, "half rep", "push all the way up", "slow it down".
- **`speakForce(text)`** — things the user must always hear: countdown, rep-count milestones, "Paused", set summaries, rest over, calibration steps, "I can't see your …", and timed-hold coaching (a hold has no reps to gate on).

## Cooldowns in use

| Cue | Cooldown |
|---|---|
| Most form cues | 15 s |
| Plank form cues | 20 s |
| A few quick-to-fix cues on holds and mobility drills | 8–12 s |
| Half rep / lockout | 12 s each |
| "Slow it down" (three quick reps) | 20 s |
| "I can't see your …" | 20 s |

## Regression tips gate

Suggestions like "try knees down or incline" are gated behind `pastFirstSet()` — they only appear after at least one logged set of that exercise. Don't remove this gate.

## iOS

Safari only allows speech after a tap. `unlockIOSAudio()` speaks a silent line on the first touch or click. Don't remove it.

## Adding a new cue

- Put it on a form check as `cue: { message, cooldown }`. The framework handles the gating.
- Give it `cue.key` only if it must not share a cooldown with the exercise's other form cues.
- Add a unit test in `tests/unit/` that does the bad movement and checks what was spoken (`app.spoken`).

## Known wrinkle

A cue that is dropped by layer 2 has already used up its cooldown in layer 4, so it can be delayed longer than intended. Listed as a follow-up in `refresh-2026-12.md`.
