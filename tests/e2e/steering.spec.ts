import { expect, type Page, test } from '@playwright/test';

/**
 * End-to-end lane steering check (v1 feel on the Rapier server): a real browser
 * joins a real Colyseus room, holds the keyboard steering keys during a live
 * race and measures the local rider's sideways offset from the road centerline.
 *  - D / → moves the rider to the right lane, A / ← to the left lane.
 *  - Releasing the keys holds the lane (no drifting, no spinning around).
 *  - Hands-off riding keeps following the road (the rider keeps making progress).
 */

interface LaneProbe {
  id: string;
  lane: number;
  speed: number;
  steer: number;
  headingErrDeg: number;
  camDist: number;
  leanAngleDeg: number;
  forkYawDeg: number;
}

async function loadMeta(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const w = window as unknown as { __CYCLE_RACING_V2__?: any; __laneMeta?: any };
    const trackId = w.__CYCLE_RACING_V2__?.currentTrackId;
    const res = await fetch(`/assets/tracks/${trackId}/meta.json`);
    w.__laneMeta = await res.json();
  });
}

async function probe(page: Page): Promise<LaneProbe[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __CYCLE_RACING_V2__?: any; __laneMeta?: any };
    const engine = w.__CYCLE_RACING_V2__;
    const meta = w.__laneMeta;
    const poses = engine?.net?.getInterpolatedPoses(performance.now()) ?? [];
    const camPos = engine?.camera?.position;
    return poses.map((p: any) => {
      let best = 0;
      let bestD = Number.POSITIVE_INFINITY;
      meta.samples.forEach((s: any, i: number) => {
        const d = (p.x - s.pos[0]) ** 2 + (p.z - s.pos[2]) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      const s = meta.samples[best];
      const tl = Math.hypot(s.tangent[0], s.tangent[2]) || 1;
      const fx = s.tangent[0] / tl;
      const fz = s.tangent[2] / tl;
      // Screen-right = fwd x up = (-fz, 0, fx)
      const lane = (p.x - s.pos[0]) * -fz + (p.z - s.pos[2]) * fx;
      const bx = 2 * (p.qx * p.qz + p.qw * p.qy);
      const bz = 1 - 2 * (p.qx * p.qx + p.qy * p.qy);
      const err = Math.atan2(
        Math.sin(Math.atan2(bx, bz) - Math.atan2(fx, fz)),
        Math.cos(Math.atan2(bx, bz) - Math.atan2(fx, fz)),
      );
      const vis = engine?.racerVisuals?.get(p.id);
      // Compare camera against the rendered bike position from the same rAF frame
      // (avoids false lag when software WebGL pauses rAF during screenshot flushes).
      const refPos = vis?.group?.position ?? p;
      const camDist = camPos ? Math.hypot(camPos.x - refPos.x, camPos.z - refPos.z) : 0;
      return {
        id: p.id,
        lane,
        speed: p.speed,
        steer: p.steer,
        headingErrDeg: (Math.abs(err) * 180) / Math.PI,
        camDist,
        leanAngleDeg: vis ? (vis.leanAngle * 180) / Math.PI : 0,
        forkYawDeg: vis?.forkHandlebar ? (vis.forkHandlebar.rotation.y * 180) / Math.PI : 0,
      };
    });
  });
}

async function mine(page: Page, id: string): Promise<LaneProbe> {
  const me = (await probe(page)).find((p) => p.id === id);
  expect(me, 'local rider pose').toBeTruthy();
  return me!;
}

test('keyboard lane steering: auto-cruise, SOCD, visual lean/fork, camera lock, lane hold', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('/');
  await page.getByTestId('join-name-input').fill('Steer');
  await page.getByTestId('join-submit-btn').click();
  await expect(page.getByTestId('start-race-btn')).toBeVisible();
  await page.getByTestId('start-race-btn').click({ timeout: 30_000 });
  await loadMeta(page);

  // Wait for countdown + auto-cruise acceleration WITHOUT holding W.
  await page.waitForTimeout(5800);

  // Identify the local racer: the only pose echoing our steer input.
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(350);
  const echo = (await probe(page)).find((p) => p.steer < -0.5);
  await page.keyboard.up('KeyA');
  expect(echo, 'no pose echoed steer input').toBeTruthy();
  const id = echo!.id;
  await page.waitForTimeout(900);

  const start = await mine(page, id);
  await page.screenshot({ path: 'test-results/steering-straight.png' });

  // Right lane change + immediate visual lean & fork feedback screenshot.
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(260);
  const midRight = await mine(page, id);
  await page.screenshot({ path: 'test-results/steering-right-lean.png' });
  await page.waitForTimeout(340);
  await page.keyboard.up('KeyD');
  await page.waitForTimeout(300);
  const afterRight = await mine(page, id);

  await page.waitForTimeout(1000);
  const held = await mine(page, id);

  // Left lane change.
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(600);
  // SOCD last-key-wins: hold D while A is STILL held -> must flip steer to +1 and move right!
  const beforeSocd = await mine(page, id);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(250);
  const socdFlip = await mine(page, id);
  await page.waitForTimeout(650);
  const afterSocdRight = await mine(page, id);
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyA');

  // Hands-off for 2.5 s (auto-cruise ON): still riding fast, camera locked, straight heading.
  await page.waitForTimeout(2500);
  const handsOff = await mine(page, id);

  console.log(
    `LANE_E2E start=${start.lane.toFixed(2)} midRight=(lean=${midRight.leanAngleDeg.toFixed(1)}°,fork=${midRight.forkYawDeg.toFixed(1)}°,cam=${midRight.camDist.toFixed(2)}m) right=${afterRight.lane.toFixed(2)} held=${held.lane.toFixed(2)} socd=(${beforeSocd.lane.toFixed(2)}->${socdFlip.lane.toFixed(2)}->${afterSocdRight.lane.toFixed(2)},steer=${afterSocdRight.steer.toFixed(1)}) handsOff=${JSON.stringify(handsOff)}`,
  );

  // Auto-cruise works hands-off on PC.
  expect(start.speed).toBeGreaterThan(15);
  // Visual lean & fork feedback while holding right.
  expect(midRight.leanAngleDeg).toBeGreaterThan(10);
  expect(midRight.forkYawDeg).toBeLessThan(-10);
  // Track-relative chase camera stays tight behind the bike (v1 chaseBack=4.35, no 3-4m lag).
  expect(handsOff.camDist).toBeLessThan(6.5);
  expect(handsOff.camDist).toBeGreaterThan(3.0);
  // Crisp right lane change and stable hold.
  expect(afterRight.lane - start.lane).toBeGreaterThan(2.5);
  expect(Math.abs(held.lane - afterRight.lane)).toBeLessThan(1.2);
  expect(held.headingErrDeg).toBeLessThan(15);
  // Left lane change moved clearly left, and SOCD D-over-A flipped steer right and moved right.
  expect(beforeSocd.lane - held.lane).toBeLessThan(-2.5);
  expect(socdFlip.steer).toBeGreaterThan(0.5);
  expect(afterSocdRight.steer).toBeGreaterThan(0.5);
  expect(afterSocdRight.lane - socdFlip.lane).toBeGreaterThan(1.5);
  // Hands-off riding stays fast and aligned with the road.
  expect(handsOff.speed).toBeGreaterThan(15);
  expect(handsOff.headingErrDeg).toBeLessThan(20);
  expect(errors, errors.join('\n')).toEqual([]);
});
