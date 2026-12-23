/**
 * Every exercise, in a real browser: clean reps count, clean holds run the clock.
 *
 * The poses come from tests/poses.js — the same hand-built poses the unit tests use.
 * The unit tests (node tests.js) cover the fine print: half reps, form faults, glitches.
 * This file proves the whole chain works in a real browser for all 22 exercises.
 */
import { test, expect } from '@playwright/test';
import { loadPage, jumpToWorkout, playFrames, holdFrames, repFrames, textOf, poses, Landmark } from './_helpers';

type Rep = { id: string; make: (v: number) => Landmark[]; top: number; bottom: number };

const REP_EXERCISES: Rep[] = [
  { id: 'pushup',        make: v => poses.pushup({ elbow: v }),     top: 165,  bottom: 85 },
  { id: 'squat',         make: v => poses.squat({ knee: v }),       top: 172,  bottom: 85 },
  { id: 'lunge',         make: v => poses.lunge({ knee: v }),       top: 170,  bottom: 95 },
  { id: 'pistol',        make: v => poses.pistol({ knee: v }),      top: 170,  bottom: 70 },
  { id: 'pullup',        make: v => poses.hang({ elbow: v }),       top: 170,  bottom: 65 },
  { id: 'pike',          make: v => poses.pike({ elbow: v }),       top: 160,  bottom: 80 },
  { id: 'dip',           make: v => poses.dip({ elbow: v }),        top: 165,  bottom: 80 },
  { id: 'row',           make: v => poses.row({ elbow: v }),        top: 165,  bottom: 80 },
  { id: 'legraise',      make: v => poses.legraise({ hip: v }),     top: 172,  bottom: 95 },
  { id: 'glutebridge',   make: v => poses.bridge({ hip: v }),       top: 100,  bottom: 168 },   // "upside down": the work is the extension
  { id: 'bandpullapart', make: v => poses.armsFront({ spread: v }), top: 0.12, bottom: 0.4 },
];

const TIMED_EXERCISES: { id: string; pose: () => Landmark[] }[] = [
  { id: 'plank',             pose: () => poses.plank() },
  { id: 'deadhang',          pose: () => poses.hang() },
  { id: 'lsit',              pose: () => poses.lsit() },
  { id: 'archhang',          pose: () => poses.hang() },
  { id: 'scapularpull',      pose: () => poses.hang({ shrug: true }) },
  { id: 'shoulderdislocate', pose: () => poses.armsFront({ spread: 0.5 }) },
  { id: 'hipflexor',         pose: () => poses.halfKneel() },
  { id: 'wristwarmup',       pose: () => poses.armsFront() },
  { id: 'foamroller',        pose: () => poses.lying() },
  { id: 'catcow',            pose: () => poses.allFours() },
  { id: 'birddog',           pose: () => poses.allFours() },
];

async function beginSet(page: import('@playwright/test').Page, id: string) {
  await loadPage(page);
  await jumpToWorkout(page);
  // Skip the 3-2-1 here; the countdown itself is covered in workout-flow.spec.ts.
  await page.evaluate((exerciseId) => {
    const fc = (window as any).__fc;
    fc.selectExercise(exerciseId, { silent: true });
    fc.setWorkoutState('active');
  }, id);
  await expect(page.locator('#btn-pause')).toBeVisible();
}

test.describe('rep exercises — two clean reps count as two', () => {
  for (const ex of REP_EXERCISES) {
    test(ex.id, async ({ page }) => {
      await beginSet(page, ex.id);
      const frames = [
        ...holdFrames(ex.make(ex.top), 350),
        ...repFrames(ex.make, ex.top, ex.bottom),
        ...repFrames(ex.make, ex.top, ex.bottom),
      ];
      await playFrames(page, frames);
      expect(await textOf(page, 'rep-counter')).toBe('2');
    });
  }

  test('a half rep is not counted, and the screen says so', async ({ page }) => {
    await beginSet(page, 'squat');
    const sq = (v: number) => poses.squat({ knee: v });
    await playFrames(page, [...holdFrames(sq(172), 350), ...repFrames(sq, 172, 125)]);
    expect(await textOf(page, 'rep-counter')).toBe('0');
    expect((await textOf(page, 'form-feedback')).toLowerCase()).toContain('half rep');
  });

  test('pull-up: no rep unless the chin clears the bar', async ({ page }) => {
    await beginSet(page, 'pullup');
    const low = (v: number) => poses.hang({ elbow: v, chin: 'under' });
    await playFrames(page, [...holdFrames(low(170), 350), ...repFrames(low, 170, 65)]);
    expect(await textOf(page, 'rep-counter')).toBe('0');
  });
});

test.describe('timed exercises — holding the position runs the clock', () => {
  for (const ex of TIMED_EXERCISES) {
    test(ex.id, async ({ page }) => {
      await beginSet(page, ex.id);
      await playFrames(page, holdFrames(ex.pose(), 3300, 100), 100);
      expect(await textOf(page, 'rep-counter')).toMatch(/^0:0[34]$/);
    });
  }

  test('the clock stops when you leave the position', async ({ page }) => {
    await beginSet(page, 'plank');
    await playFrames(page, holdFrames(poses.plank(), 2300, 100), 100);
    const held = await textOf(page, 'rep-counter');
    await playFrames(page, holdFrames(poses.squat({ knee: 172 }), 2500, 100), 100);   // stood up
    const after = await textOf(page, 'rep-counter');
    const secs = (t: string) => Number(t.split(':')[1]);
    expect(secs(after) - secs(held)).toBeLessThanOrEqual(1);
  });
});
