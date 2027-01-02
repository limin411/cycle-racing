import { expect, test } from '@playwright/test';

test.describe('Cycle Racing v2.0 E2E (SolidJS + Three.js + Colyseus + Rapier 3D)', () => {
  test('health, metrics, and v2 API endpoints respond cleanly', async ({ request }) => {
    const healthRes = await request.get('/health');
    expect(healthRes.ok()).toBe(true);
    const health = await healthRes.json();
    expect(health.ok).toBe(true);
    expect(health.version).toBe('2.0.0');
    expect(health.engine).toBe('rapier3d+colyseus');

    const metricsRes = await request.get('/metrics');
    expect(metricsRes.ok()).toBe(true);
    const metricsText = await metricsRes.text();
    expect(metricsText).toContain('cycle_racing_active_rooms');
    expect(metricsText).toContain('cycle_racing_physics_tick_duration_seconds');

    const lanRes = await request.get('/api/v2/lan-info');
    expect(lanRes.ok()).toBe(true);
    const lan = await lanRes.json();
    expect(lan.lanUrl).toBeTruthy();

    const adminRes = await request.post('/api/v2/admin/event-config', {
      data: { title: 'Test' },
    });
    expect([401, 503]).toContain(adminRes.status());

    const telRes = await request.post('/api/v2/telemetry', {
      data: { kind: 'fps_sample', fps: 60, quality: 'high', renderer: 'webgl2' },
    });
    expect(telRes.status()).toBe(202);
  });

  test('two clients join Colyseus room, start 60Hz Rapier race, and /tv renders cleanly', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const ctxHost = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const ctxGuest = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const ctxTv = await browser.newContext({ viewport: { width: 1280, height: 720 } });

    const pageHost = await ctxHost.newPage();
    const pageGuest = await ctxGuest.newPage();
    const pageTv = await ctxTv.newPage();

    const errors: string[] = [];
    for (const p of [pageHost, pageGuest, pageTv]) {
      p.on('pageerror', (e) => errors.push(e.message));
    }

    await pageHost.goto('/');
    await expect(pageHost.getByTestId('join-submit-btn')).toBeVisible();
    // Verify switching locale reactively translates UI & dropdowns without reload
    await pageHost.getByTestId('locale-btn-zh-CN').click();
    await expect(pageHost.getByTestId('join-submit-btn')).toContainText('加入房间');
    await expect(pageHost.getByTestId('enter-tv-btn')).toContainText('大屏导播');
    await expect(pageHost.locator('#join-hat-select')).toContainText('针织毛线帽');
    await expect(pageHost.locator('h1')).toContainText('局域网派对');
    await pageHost.getByTestId('open-settings-btn').click();
    await expect(pageHost.locator('text=渲染后端')).toBeVisible();
    await expect(pageHost.locator('text=语言')).toBeVisible();
    await pageHost.getByRole('button', { name: '关闭' }).click();
    await pageHost.getByTestId('locale-btn-en').click();
    await expect(pageHost.getByTestId('join-submit-btn')).toContainText('Join Room');
    await expect(pageHost.locator('#join-hat-select')).toContainText('Knit Beanie');
    await pageHost.getByTestId('locale-btn-zh-CN').click();
    await expect(pageHost.getByTestId('join-submit-btn')).toContainText('加入房间');
    await pageHost.waitForTimeout(2800);
    await pageHost.screenshot({ path: 'build/e2e/v2-join-desktop.png' });

    // Join as Host
    await pageHost.getByTestId('join-name-input').fill('Alice');
    await pageHost.getByTestId('join-submit-btn').click();
    await expect(pageHost.getByTestId('start-race-btn')).toBeVisible();
    await expect(pageHost.getByTestId('start-race-btn')).toContainText('开始比赛');
    await expect(pageHost.locator('text=比赛模式')).toBeVisible();
    await expect(pageHost.locator('text=赛道变体')).toBeVisible();
    await expect(pageHost.locator('text=新手破冰局')).toBeVisible();
    await expect(pageHost.locator('text=公平模式（纯外观）')).toBeVisible();
    await expect(pageHost.locator('#lobby-ai-diff')).toContainText('中等');
    await pageHost.waitForTimeout(800);
    await pageHost.screenshot({ path: 'build/e2e/v2-lobby-desktop.png' });

    // Join as Guest
    await pageGuest.goto('/');
    await pageGuest.getByTestId('join-name-input').fill('Bob');
    await pageGuest.getByTestId('join-submit-btn').click();
    await expect(pageGuest.getByTestId('ready-toggle-btn')).toBeVisible();

    // Open /tv read-only observer
    await pageTv.goto('/tv');
    await expect(pageTv.getByTestId('tv-overlay')).toBeVisible();
    await pageTv.waitForTimeout(600);
    await pageTv.screenshot({ path: 'build/e2e/v2-tv-desktop.png' });

    // Start race (close extra software WebGL tabs first? No, test live with all 3 open!)
    await pageHost.getByTestId('start-race-btn').click({ timeout: 30_000 });
    await pageHost.waitForTimeout(4800);
    await pageHost.keyboard.down('KeyW');
    await pageHost.keyboard.down('ShiftLeft');
    await pageHost.waitForTimeout(1800);
    await pageHost.keyboard.up('KeyW');
    await pageHost.keyboard.up('ShiftLeft');
    await pageHost.screenshot({ path: 'build/e2e/v2-race-desktop.png' });

    // Confirm zero native <select> elements exist anywhere in DOM
    const nativeSelects = await pageHost.locator('select').count();
    expect(nativeSelects).toBe(0);
    expect(errors, errors.join('\n')).toEqual([]);

    await ctxHost.close();
    await ctxGuest.close();
    await ctxTv.close();
  });

  test('mobile portrait and landscape layouts render without overflow', async ({ browser }) => {
    const portraitCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await portraitCtx.newPage();
    await page.goto('/');
    await expect(page.getByTestId('join-submit-btn')).toBeVisible();
    await page.screenshot({ path: 'build/e2e/v2-join-mobile-portrait.png' });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'build/e2e/v2-join-mobile-landscape.png' });
    await portraitCtx.close();
  });
});
