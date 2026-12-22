import { expect, test } from '@playwright/test';
import { sphere } from '../models';
import { near, open, setSlider, shades, slab, type Point } from './helpers';

const plates = [...slab(60, 0, 2), ...slab(10, 20, 22)];

test('a sphere lit from above fades from white at the top to black below its equator', async ({ page }) => {
  await open(page, sphere(100, 20));
  const points: Point[] = [];
  // Towards the camera, from below the equator almost to the top.
  for (let up = -50; up <= 80; up += 5) {
    for (const around of [-1.6, -1.15, -0.7]) {
      const e = (up * Math.PI) / 180;
      points.push([20 * Math.cos(e) * Math.cos(around), 20 * Math.cos(e) * Math.sin(around), 20 * Math.sin(e)]);
    }
  }
  near(await shades(page, points), points.map((p) => Math.max(0, p[2] / 20) * 255), 5);
});

test('a plate casts a matching shadow on the plate below', async ({ page }) => {
  await open(page, plates);
  const on = (...xy: [number, number][]) => xy.map(([x, y]): Point => [x, y, 2]);
  // Directly above: the shadow is the 10 × 10 square underneath.
  near(
    await shades(page, on([0, 0], [4.6, 4.6], [-4.6, 4.6], [5.4, 0], [0, 5.4], [-5.4, 0], [20, 20], [-25, -25])),
    [0, 0, 0, 255, 255, 255, 255, 255], 1,
  );
  // 45° from the front: it moves back by the gap's height, to y = 13 … 25.
  await page.getByRole('button', { name: '45° from front' }).click();
  near(
    await shades(page, on([0, 0], [0, 12.6], [0, 13.4], [4.6, 19], [5.4, 19], [0, 24.6], [0, 25.4])),
    [180, 180, 0, 0, 180, 0, 180], 1,
  );
  // From the right, it falls to the left.
  await setSlider(page, 'azimuth', 90);
  near(await shades(page, on([-19, 0], [0, 19], [19, 0])), [0, 180, 180], 1);
});

test('flat, tilted light leaves no speckles', async ({ page }) => {
  await open(page, slab(60, 0, 2));
  const grid: Point[] = [];
  for (let x = -29; x <= 29; x += 2) for (let y = -29; y <= 29; y += 2) grid.push([x, y, 2]);
  for (const elevation of [3, 20, 60]) {
    await setSlider(page, 'elevation', elevation);
    await setSlider(page, 'azimuth', 37);
    const expected = Math.sin((elevation * Math.PI) / 180) * 255;
    near(await shades(page, grid), grid.map(() => expected), 1);
  }
});

test('orbiting leaves every shade unchanged', async ({ page }) => {
  await open(page, [...sphere(100, 9)].map((v, i) => (i % 3 === 2 ? v + 12 : v)).concat(slab(50, 0, 2)));
  await setSlider(page, 'elevation', 50);
  await setSlider(page, 'azimuth', -60);
  const points: Point[] = [];
  for (let x = -23; x <= 23; x += 3) for (const y of [-23, -20, -17, -14]) points.push([x, y, 2]);
  for (let e = 0.3; e < 1.4; e += 0.1) points.push([9 * Math.cos(e) * 0.38, -9 * Math.cos(e) * 0.925, 12 + 9 * Math.sin(e)]);
  const before = await shades(page, points);
  expect(new Set(before).size).toBeGreaterThan(5);
  await page.mouse.move(600, 500);
  await page.mouse.down();
  await page.mouse.move(680, 560, { steps: 4 });
  await page.mouse.up();
  const after = await shades(page, points);
  // Edge smoothing may shift a sample that lies on a shadow's edge.
  const changed = after.filter((v, i) => v === null || before[i] === null || Math.abs(v - before[i]!) > 4).length;
  expect(changed).toBeLessThanOrEqual(2);
});

test('controls show the angles, and minimum brightness lifts the shadows', async ({ page }) => {
  await open(page, plates);
  const above = page.getByRole('button', { name: 'Directly above' });
  const front = page.getByRole('button', { name: '45° from front' });
  await expect(above).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#elevation-value')).toHaveText('90°');
  await expect(page.locator('#above-note')).toBeVisible();
  await front.click();
  await expect(front).toHaveAttribute('aria-pressed', 'true');
  await expect(above).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#elevation-value')).toHaveText('45°');
  await expect(page.locator('#azimuth-value')).toHaveText('Front');
  await expect(page.locator('#above-note')).toBeHidden();
  await setSlider(page, 'azimuth', -30);
  await expect(page.locator('#azimuth-value')).toHaveText('30° left');
  await above.click();
  await setSlider(page, 'minimum', 20);
  near(await shades(page, [[0, 0, 2], [20, 20, 2]]), [51, 255], 1);
});
