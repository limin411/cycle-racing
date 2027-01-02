import { expect, test } from '@playwright/test';

/**
 * Regression: the Gundam mobile suit is orbital-track exclusive.
 * - Non-space tracks never offer it (and never deploy it).
 * - The space track auto-deploys it for every racer and the race is playable.
 */
test('gundam is only available/deployed on the space track', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  await page.getByTestId('join-name-input').fill('Amuro');
  await page.getByTestId('join-submit-btn').click();
  await expect(page.getByTestId('start-race-btn')).toBeVisible();

  // Terrestrial lobby: no Gundam option.
  await page.locator('#lobby-vehicle-select').click();
  const bikeOptions = await page.locator('[role=option]').allTextContents();
  expect(bikeOptions.length).toBeGreaterThan(3);
  expect(bikeOptions.join('|')).not.toMatch(/Gundam|高达|高達/);
  await page.keyboard.press('Escape');
  await page.locator('#lobby-vehicle-select').click(); // close

  // Space lobby: selection locked to the Gundam.
  await page.locator('#lobby-track-select').click();
  await page.locator('[role=option]').filter({ hasText: /Orbital|轨道|軌道/ }).first().click();
  await expect(page.locator('#lobby-vehicle-select')).toContainText(/Gundam|高达|高達/);
  await expect(page.locator('#lobby-vehicle-select')).toBeDisabled();

  await page.getByTestId('start-race-btn').click();
  await page.waitForTimeout(6000);
  const racers = await page.evaluate(() => {
    const e: any = (window as any).__CYCLE_RACING_V2__;
    return e.net.getInterpolatedPoses(performance.now()).map((p: any) => p.vehicleId);
  });
  expect(racers.length).toBeGreaterThan(0);
  expect(racers.every((v: string) => v === 'gundam_ms')).toBe(true);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('forged gundam preference on a terrestrial track deploys a bike', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/');
  await page.getByTestId('join-name-input').fill('Forger');
  await page.getByTestId('join-submit-btn').click();
  await expect(page.getByTestId('start-race-btn')).toBeVisible();
  await page.evaluate(() => {
    const e: any = (window as any).__CYCLE_RACING_V2__;
    e.net.sendProfilePatch({ vehicleId: 'gundam_ms' });
  });
  await page.waitForTimeout(500);
  await page.getByTestId('start-race-btn').click();
  await page.waitForTimeout(6000);
  const racers = await page.evaluate(() => {
    const e: any = (window as any).__CYCLE_RACING_V2__;
    return e.net.getInterpolatedPoses(performance.now()).map((p: any) => p.vehicleId);
  });
  expect(racers.length).toBeGreaterThan(0);
  expect(racers).not.toContain('gundam_ms');
});
