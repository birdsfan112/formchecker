/**
 * One whole set, the way a person does it: Ready → 3-2-1 → reps → Finish → rest
 * screen → the set is in the log, survives a reload, and exports.
 */
import { test, expect } from '@playwright/test';
import { loadPage, jumpToWorkout, switchExercise, startWorkout, playFrames, holdFrames, repFrames, textOf, poses } from './_helpers';

const sq = (v: number) => poses.squat({ knee: v });

test.describe('workout flow', () => {
  test('a full set: countdown, reps, finish, rest screen, log, reload, export', async ({ page }) => {
    const problems = await loadPage(page);
    await jumpToWorkout(page);
    await switchExercise(page, 'squat');

    await startWorkout(page);   // taps Ready and waits out the real 3-2-1
    await playFrames(page, [
      ...holdFrames(sq(172), 350),
      ...repFrames(sq, 172, 85), ...repFrames(sq, 172, 85), ...repFrames(sq, 172, 85),
    ]);
    expect(await textOf(page, 'rep-counter')).toBe('3');

    await page.locator('#btn-finish').click();
    await expect(page.locator('#rest-screen')).toBeVisible();
    expect(await textOf(page, 'summary-count')).toBe('3');
    expect(await textOf(page, 'summary-exercise')).toContain('Squats');
    expect(await textOf(page, 'set-count')).toBe('1');

    // +15 s really adds time; Skip ends the rest.
    const before = Number(await textOf(page, 'rest-timer'));
    await page.locator('#btn-rest-add').click();
    expect(Number(await textOf(page, 'rest-timer'))).toBeGreaterThanOrEqual(before + 14);
    await page.locator('#btn-skip-rest').click();
    await expect(page.locator('#rest-screen')).toBeHidden();
    await page.locator('#btn-cancel').click();   // Skip starts the next countdown — cancel it
    await expect(page.locator('#btn-start')).toBeVisible();

    // The set is in today's log.
    await page.locator('#btn-log').click();
    await expect(page.locator('#log-modal')).toBeVisible();
    await expect(page.locator('#log-entries')).toContainText('Squats');

    // It exports as a CSV file whose cells are all quoted.
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-export-csv').click()]);
    expect(download.suggestedFilename()).toBe('formcheck-history.csv');
    const stream = await download.createReadStream();
    let csv = '';
    for await (const chunk of stream) csv += chunk.toString();
    expect(csv.split('\n')[1]).toContain('"Squats"');

    // And it is still there after a reload (saved the moment the set finished).
    await page.reload({ waitUntil: 'load' });
    await page.locator('#btn-jump-workout').click();
    await expect(page.locator('#loading')).toBeHidden();
    expect(await textOf(page, 'set-count')).toBe('1');
    await page.locator('#btn-log').click();
    await expect(page.locator('#log-entries')).toContainText('Squats');

    expect(problems.errors, 'script errors').toEqual([]);
  });

  test('the countdown can be cancelled', async ({ page }) => {
    await loadPage(page);
    await jumpToWorkout(page);
    await page.locator('#btn-start').click();
    await expect(page.locator('#btn-cancel')).toBeVisible();
    await page.locator('#btn-cancel').click();
    await page.waitForTimeout(4200);   // longer than the whole countdown
    await expect(page.locator('#btn-start')).toBeVisible();
    await expect(page.locator('#btn-pause')).toBeHidden();
  });

  test('finishing with no reps logs nothing', async ({ page }) => {
    await loadPage(page);
    await jumpToWorkout(page);
    await page.evaluate(() => (window as any).__fc.setWorkoutState('active'));
    await page.locator('#btn-finish').click();
    await expect(page.locator('#rest-screen')).toBeHidden();
    expect(await textOf(page, 'set-count')).toBe('0');
    expect(await page.evaluate(() => localStorage.getItem('formcheck_sessions'))).toBeNull();
  });

  test('settings: clearing data needs two taps', async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('formcheck_templates', JSON.stringify([{ name: 'Morning', exercises: ['squat', 'plank'], saved: 1 }]));
      }
    });
    await loadPage(page);
    await jumpToWorkout(page);
    await page.locator('#btn-settings').click();
    await expect(page.locator('#settings-sheet')).toBeVisible();
    await page.locator('#btn-clear-data').click();
    expect(await page.evaluate(() => localStorage.getItem('formcheck_templates'))).not.toBeNull();
    await page.locator('#btn-clear-data').click();
    expect(await page.evaluate(() => localStorage.getItem('formcheck_templates'))).toBeNull();
  });
});
