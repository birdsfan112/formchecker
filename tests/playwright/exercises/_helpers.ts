/**
 * Shared helpers for the FormCheck browser tests (Playwright).
 *
 * WHAT THESE TESTS ARE FOR
 * ------------------------
 * `node tests.js` already checks the app's logic in depth (it runs the real code from
 * index.html in a stand-in browser). The tests here check the things only a REAL
 * browser can tell you: the page loads cleanly under its security policy, the camera
 * starts, canvases actually get painted, the layout fits a phone, and a set can be
 * done end to end.
 *
 * HOW THE APP IS DRIVEN
 * ---------------------
 * - The page is served by the project's own `server.py --local` (see
 *   playwright.config.ts), so the tests also prove the server's allow-list contains
 *   every file the app needs.
 * - Camera: Chromium's fake camera (a black picture). No human in view.
 * - Pose model: by default it is replaced with a stand-in, and tests hand the app
 *   hand-built poses from tests/poses.js — the same poses the unit tests use.
 *   `loadPage(page, { realModel: true })` loads the real vendored model instead.
 * - App internals: index.html calls `window.__FORMCHECK_TEST_HOOK__` (if a test
 *   defined it) with its real functions. Here they land on `window.__fc`.
 */
import { Page, expect } from '@playwright/test';

// eslint-disable-next-line @typescript-eslint/no-var-requires
export const poses = require('../../poses');

export type Landmark = { x: number; y: number; z: number; visibility: number };

const TEST_HOOK = `
window.__FORMCHECK_TEST_HOOK__ = function (api) {
  window.__fc = api;
  api.pinFrameAspect(1);   // tests/poses.js builds poses for a square picture
};
`;

// Stand-in for the pose model: remembers the app's callback, never produces a result itself.
const POSE_STUB = `
window.Pose = class Pose {
  constructor(config) { this.config = config; window.__poseInstance = this; }
  setOptions(o) { this.options = o; }
  onResults(cb) { this._cb = cb; }
  send() { return Promise.resolve(); }
  close() {}
};
`;

export type PageProblems = { errors: string[]; csp: string[]; external: string[]; failed: string[] };

/**
 * Open the app. Returns a live list of anything that went wrong on the page:
 * script errors, security-policy violations, requests to other servers, failed requests.
 */
export async function loadPage(page: Page, opts: { realModel?: boolean } = {}): Promise<PageProblems> {
  const problems: PageProblems = { errors: [], csp: [], external: [], failed: [] };

  await page.addInitScript(TEST_HOOK);
  await page.addInitScript(`
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', e => window.__cspViolations.push(e.violatedDirective + ' ' + e.blockedURI));
  `);
  if (!opts.realModel) {
    await page.addInitScript(POSE_STUB);
    // The real pose.js would replace the stand-in, so serve an empty file in its place.
    await page.route('**/vendor/mediapipe-pose/pose.js', route =>
      route.fulfill({ contentType: 'text/javascript', body: '/* replaced by the test stand-in */' }));
  }

  page.on('pageerror', e => problems.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') problems.errors.push(m.text()); });
  page.on('requestfailed', r => problems.failed.push(r.url()));
  page.on('request', r => {
    const url = r.url();
    if (!/^(http:\/\/(localhost|127\.0\.0\.1):\d+\/|blob:|data:)/.test(url)) problems.external.push(url);
  });

  await page.goto('/', { waitUntil: 'load' });
  return problems;
}

/** Collect security-policy violations recorded inside the page. */
export async function cspViolations(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as any).__cspViolations as string[]);
}

/** The welcome screen is up: the page parsed and no script crashed on load. */
export async function waitForApp(page: Page): Promise<void> {
  await expect(page.locator('#camera-permission')).toBeVisible({ timeout: 10_000 });
}

/** Tap "Jump to Workout" / "Start Workout" and wait until the camera is running. */
export async function jumpToWorkout(page: Page): Promise<void> {
  await expect(page.locator('#camera-permission')).toBeVisible();
  await page.locator('#btn-jump-workout').click();
  await expect(page.locator('#camera-permission')).toBeHidden({ timeout: 10_000 });
  await expect(page.locator('#loading')).toBeHidden({ timeout: 10_000 });
}

/** Switch exercise through the hidden select (the same path templates and calibration use). */
export async function switchExercise(page: Page, exerciseId: string): Promise<void> {
  await page.evaluate((id) => {
    const sel = document.getElementById('exercise-select') as HTMLSelectElement;
    sel.value = id;
    sel.dispatchEvent(new Event('change'));
  }, exerciseId);
}

export async function exerciseExistsInSelect(page: Page, id: string): Promise<boolean> {
  return page.evaluate((exerciseId) => {
    const sel = document.getElementById('exercise-select') as HTMLSelectElement;
    return Array.from(sel.options).some(o => o.value === exerciseId);
  }, id);
}

/** Timed exercises carry "(timed)" in their option text. */
export async function exerciseIsTimed(page: Page, id: string): Promise<boolean> {
  return page.evaluate((exerciseId) => {
    const sel = document.getElementById('exercise-select') as HTMLSelectElement;
    const opt = Array.from(sel.options).find(o => o.value === exerciseId);
    return !!opt && opt.text.includes('(timed)');
  }, id);
}

export async function getAllExerciseIds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const sel = document.getElementById('exercise-select') as HTMLSelectElement;
    return Array.from(sel.options).map(o => o.value).filter(Boolean);
  });
}

export async function textOf(page: Page, id: string): Promise<string> {
  return page.evaluate((elId) => (document.getElementById(elId) as HTMLElement).textContent ?? '', id);
}

/** Tap Ready and wait out the 3-2-1 countdown (about 3.5 seconds). */
export async function startWorkout(page: Page): Promise<void> {
  await page.locator('#btn-start').click();
  await expect(page.locator('#btn-pause')).toBeVisible({ timeout: 8_000 });
}

/**
 * Feed the app a list of poses, one every `stepMs`, as if they came from the camera.
 * Runs inside the page so the timing is steady.
 */
export async function playFrames(page: Page, frames: Landmark[][], stepMs = 70): Promise<void> {
  await page.evaluate(async ({ frames, stepMs }) => {
    const fc = (window as any).__fc;
    for (const lm of frames) {
      fc.onPose({ poseLandmarks: lm });
      await new Promise(r => setTimeout(r, stepMs));
    }
  }, { frames, stepMs });
}

/** Frames for holding one pose for `ms`. */
export function holdFrames(lm: Landmark[], ms: number, stepMs = 70): Landmark[][] {
  return Array.from({ length: Math.ceil(ms / stepMs) }, () => lm);
}

/** Frames for one full rep: top → bottom → top, with a short pause at each end. */
export function repFrames(make: (v: number) => Landmark[], top: number, bottom: number, steps = 6): Landmark[][] {
  const frames: Landmark[][] = [];
  for (let i = 1; i <= steps; i++) frames.push(make(top + (bottom - top) * i / steps));
  frames.push(...holdFrames(make(bottom), 210));
  for (let i = 1; i <= steps; i++) frames.push(make(bottom + (top - bottom) * i / steps));
  frames.push(...holdFrames(make(top), 280));
  return frames;
}

/** True if anything at all has been painted on the canvas with this id. */
export async function canvasHasPixels(page: Page, id: string): Promise<boolean> {
  return page.evaluate((canvasId) => {
    const c = document.getElementById(canvasId) as HTMLCanvasElement;
    if (!c || c.width === 0 || c.height === 0) return false;
    const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return true;
    return false;
  }, id);
}

/** A cheap fingerprint of a canvas (32×32 downsample) for "did the picture change?" checks. */
export async function canvasFingerprint(page: Page, id: string): Promise<string> {
  return page.evaluate((canvasId) => {
    const c = document.getElementById(canvasId) as HTMLCanvasElement;
    if (!c || c.width === 0 || c.height === 0) return '';
    const tmp = document.createElement('canvas');
    tmp.width = 32; tmp.height = 32;
    const t = tmp.getContext('2d')!;
    t.imageSmoothingEnabled = false;
    t.drawImage(c, 0, 0, 32, 32);
    const data = t.getImageData(0, 0, 32, 32).data;
    let hex = '';
    for (let i = 0; i < data.length; i += 4) {
      const v = ((data[i] >> 4) << 12) | ((data[i + 1] >> 4) << 8) | ((data[i + 2] >> 4) << 4) | (data[i + 3] >> 4);
      hex += v.toString(16).padStart(4, '0');
    }
    return hex;
  }, id);
}

/** True if at least `min` characters differ — tolerant of tiny sampling jitter. */
export function fingerprintsDiffer(a: string, b: string, min = 2): boolean {
  if (!a || !b || a.length !== b.length) return a !== b;
  let diff = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && ++diff >= min) return true;
  return false;
}
