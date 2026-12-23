/**
 * The drawn figure ("rig") that shows how each exercise moves.
 *
 * Since the December 2026 refresh the figures are drawn by code inside index.html —
 * no animation files are downloaded. These tests check that the canvases really get
 * painted in a browser, that the figure moves, and that nothing is fetched for it.
 */
import { test, expect } from '@playwright/test';
import { loadPage, waitForApp, jumpToWorkout, switchExercise, canvasHasPixels, canvasFingerprint, fingerprintsDiffer } from './_helpers';

test.describe('how-to animations', () => {
  test('welcome screen: the hero figure is drawn and moving', async ({ page }) => {
    await loadPage(page);
    await waitForApp(page);
    await expect.poll(() => canvasHasPixels(page, 'hero-canvas')).toBe(true);
    const a = await canvasFingerprint(page, 'hero-canvas');
    await page.waitForTimeout(700);
    const b = await canvasFingerprint(page, 'hero-canvas');
    expect(fingerprintsDiffer(a, b), 'hero figure changed between two looks').toBe(true);
  });

  test('before a set: the "how it moves" card is drawn and moving', async ({ page }) => {
    await loadPage(page);
    await jumpToWorkout(page);
    await switchExercise(page, 'squat');
    await expect(page.locator('#demo-card')).toBeVisible();
    await expect.poll(() => canvasHasPixels(page, 'demo-canvas')).toBe(true);
    const a = await canvasFingerprint(page, 'demo-canvas');
    await page.waitForTimeout(700);
    const b = await canvasFingerprint(page, 'demo-canvas');
    expect(fingerprintsDiffer(a, b), 'demo figure changed between two looks').toBe(true);
  });

  test('before a set: the stand-here guide is drawn over the camera picture', async ({ page }) => {
    await loadPage(page);
    await jumpToWorkout(page);
    await expect.poll(() => canvasHasPixels(page, 'guide-canvas')).toBe(true);
  });

  test('every exercise has a figure that draws without errors', async ({ page }) => {
    const problems = await loadPage(page);
    await jumpToWorkout(page);
    const result = await page.evaluate(() => {
      const fc = (window as any).__fc;
      const ids = Object.keys(fc.exerciseRegistry);
      const missing = ids.filter(id => !fc.RIG.has(id));
      const blank: string[] = [];
      for (const id of ids) {
        const c = document.createElement('canvas');
        c.width = 160; c.height = 120;
        const ctx = c.getContext('2d')!;
        fc.RIG.draw(ctx, id, 0.3, { x: 0, y: 0, w: 160, h: 120 }, {});
        const data = ctx.getImageData(0, 0, 160, 120).data;
        let painted = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) painted++;
        if (painted < 150) blank.push(`${id} (${painted}px)`);
      }
      return { count: ids.length, missing, blank };
    });
    expect(result.count).toBe(22);
    expect(result.missing, 'exercises with no figure').toEqual([]);
    expect(result.blank, 'figures that drew (almost) nothing').toEqual([]);
    expect(problems.errors).toEqual([]);
  });

  test('no animation or picture files are downloaded', async ({ page }) => {
    const requested: string[] = [];
    page.on('request', r => requested.push(new URL(r.url()).pathname));
    await loadPage(page);
    await jumpToWorkout(page);
    for (const id of ['squat', 'pushup', 'plank', 'pullup']) await switchExercise(page, id);
    await page.locator('#btn-exercise-picker').click();
    await page.waitForTimeout(300);
    expect(requested.filter(p => p.startsWith('/assets/'))).toEqual([]);
  });

  test('"reduce motion" setting: the figure holds still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loadPage(page);
    await waitForApp(page);
    await expect.poll(() => canvasHasPixels(page, 'hero-canvas')).toBe(true);
    const a = await canvasFingerprint(page, 'hero-canvas');
    await page.waitForTimeout(700);
    const b = await canvasFingerprint(page, 'hero-canvas');
    expect(fingerprintsDiffer(a, b, 8), 'hero figure should not animate').toBe(false);
  });
});
