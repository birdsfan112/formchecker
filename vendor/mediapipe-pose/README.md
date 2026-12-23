# vendor/mediapipe-pose

The pose-tracking model FormCheck runs in the browser. These files are an unmodified copy of
Google's MediaPipe Pose web package, kept inside this repo so the app loads **nothing** from
other servers.

| | |
|---|---|
| Package | `@mediapipe/pose` on npm |
| Version | `0.5.1675469404` |
| Licence | Apache-2.0 (Google LLC) |
| Tarball integrity (npm registry) | `sha512-DFZsNWTsSphRIZppnUCuunzBiHP2FdJXR9ehc7mMi4KG+oPaOH0Em3d6kr7Py+TSyTXC1doH88KcF28k2sBxsQ==` |
| Copied in | 2026-12-22 |

## Why it is vendored

Before December 2026 the page pulled these files from a public CDN (jsdelivr) on every visit,
with no integrity check. Whoever controls that CDN — or anyone who tampers with it — could have
swapped in different code, and that code would have run on a page that has the camera open.
Keeping a fixed copy here removes that risk and lets the page run under a strict
Content-Security-Policy that allows scripts from this site only. It also means the app keeps
working if the CDN is down or blocked.

## What is here

Only what the "lite" model needs (`modelComplexity: 0` in `index.html`):

- `pose.js` — the loader the page's script tag points at
- `pose_solution_packed_assets_loader.js`, `pose_solution_packed_assets.data` — packed graph assets
- `pose_solution_simd_wasm_bin.js` / `.wasm` — the engine (fast path, used by every current phone)
- `pose_solution_wasm_bin.js` / `.wasm` — the engine (fallback for browsers without SIMD)
- `pose_landmark_lite.tflite` — the model weights
- `pose_web.binarypb` — the processing graph
- `SHA256SUMS` — checksum of every file above

The "full" and "heavy" model files are deliberately left out. If `modelComplexity` is ever
raised, the matching `.tflite` file has to be added here, to `SHA256SUMS`, and to the
allow-list in `server.py`.

## Checking the files

`node tests.js` recomputes every checksum and fails if a file changed, is missing, or was
added without being listed. To check by hand:

```
cd vendor/mediapipe-pose
sha256sum -c SHA256SUMS
```

## Updating to a newer version

1. `npm pack @mediapipe/pose@<version>` in a scratch folder (not in this repo).
2. Compare the tarball's `sha512` with `npm view @mediapipe/pose@<version> dist.integrity`.
3. Copy the files listed above over these ones, and regenerate `SHA256SUMS`
   (`sha256sum pose* > SHA256SUMS`).
4. Update the version and integrity lines in this file.
5. Run `node tests.js`, then the phone checklist in `docs/specs/refresh-2026-12.md` — a new
   model build can shift landmark behaviour.

Do not hand-edit any file in this folder.
