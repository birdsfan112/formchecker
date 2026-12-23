/**
 * The page itself: does it load cleanly in a real browser, start the camera,
 * and fit on a phone screen?
 */
import { test, expect } from '@playwright/test';
import { loadPage, waitForApp, jumpToWorkout, switchExercise, getAllExerciseIds, exerciseIsTimed, textOf, cspViolations } from './_helpers';

const ALL_22 = [
  'pushup', 'squat', 'lunge', 'pistol', 'pullup', 'pike', 'dip', 'row', 'legraise', 'glutebridge', 'bandpullapart',
  'plank', 'deadhang', 'lsit', 'archhang', 'scapularpull', 'shoulderdislocate', 'hipflexor', 'wristwarmup',
  'foamroller', 'catcow', 'birddog',
];
const TIMED = ['plank', 'deadhang', 'lsit', 'archhang', 'scapularpull', 'shoulderdislocate', 'hipflexor', 'wristwarmup', 'foamroller', 'catcow', 'birddog'];

test.describe('app shell', () => {
  test('loads with no script errors, no blocked content and no outside requests', async ({ page }) => {
    const problems = await loadPage(page);
    await waitForApp(page);
    await jumpToWorkout(page);
    expect(problems.errors, 'script errors').toEqual([]);
    expect(problems.failed, 'failed requests').toEqual([]);
    expect(problems.external, 'requests to other servers').toEqual([]);
    expect(await cspViolations(page), 'security-policy violations').toEqual([]);
  });

  test('welcome screen offers the three ways in', async ({ page }) => {
    await loadPage(page);
    await waitForApp(page);
    await expect(page.locator('#btn-calibrate')).toBeVisible();
    await expect(page.locator('#btn-calibrate')).toContainText('Calibrate');
    await expect(page.locator('#btn-jump-workout')).toBeVisible();
    await expect(page.locator('#btn-welcome-load-cal')).toBeVisible();
  });

  test('all 22 exercises are present, and the timed ones are marked', async ({ page }) => {
    await loadPage(page);
    await waitForApp(page);
    const ids = await getAllExerciseIds(page);
    expect([...ids].sort()).toEqual([...ALL_22].sort());
    for (const id of ALL_22) {
      expect(await exerciseIsTimed(page, id), `${id} timed?`).toBe(TIMED.includes(id));
    }
  });

  test('starting the camera hides the welcome screen and shows a zeroed counter', async ({ page }) => {
    await loadPage(page);
    await jumpToWorkout(page);
    expect(await textOf(page, 'rep-counter')).toBe('0');
    await expect(page.locator('#btn-start')).toBeVisible();
    await expect(page.locator('#btn-pause')).toBeHidden();
  });

  test('switching exercise updates the name on screen', async ({ page }) => {
    await loadPage(page);
    await jumpToWorkout(page);
    await switchExercise(page, 'squat');
    expect(await textOf(page, 'exercise-name')).toContain('Squats');
    await switchExercise(page, 'deadhang');
    expect(await textOf(page, 'exercise-name')).toContain('Dead Hang');
    expect(await textOf(page, 'rep-counter')).toBe('0:00');
  });

  test('the exercise picker opens, filters and picks', async ({ page }) => {
    await loadPage(page);
    await jumpToWorkout(page);
    await page.locator('#btn-exercise-picker').click();
    await expect(page.locator('#exercise-picker')).toBeVisible();
    await expect(page.locator('#exercise-picker-grid [data-exercise]')).toHaveCount(22);
    await page.locator('#exercise-picker-grid [data-exercise="plank"]').click();
    await expect(page.locator('#exercise-picker')).toBeHidden();
    expect(await textOf(page, 'exercise-name')).toContain('Plank');
  });

  for (const [name, size] of [['phone upright', { width: 390, height: 844 }], ['phone on its side', { width: 844, height: 390 }], ['small phone', { width: 320, height: 568 }]] as const) {
    test(`layout fits a ${name} (${size.width}×${size.height}) — nothing off-screen`, async ({ page }) => {
      await page.setViewportSize(size);
      await loadPage(page);
      await jumpToWorkout(page);
      const fit = await page.evaluate(() => {
        const out: string[] = [];
        const vw = window.innerWidth, vh = window.innerHeight;
        if (document.documentElement.scrollWidth > vw + 1) out.push(`page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`);
        for (const id of ['rep-counter', 'btn-start', 'exercise-name', 'btn-settings', 'btn-log']) {
          const r = document.getElementById(id)!.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) out.push(`${id} has no size`);
          else if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) out.push(`${id} is off-screen`);
        }
        return out;
      });
      expect(fit).toEqual([]);
    });
  }
});
