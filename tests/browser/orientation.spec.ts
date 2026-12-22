import { expect, test, type Page } from '@playwright/test';
import { box, tiltedStand } from '../models';
import { near, open, setSlider, shades, slab, type Point } from './helpers';

type Handle = {
  viewer: {
    stand(x: number, y: number, z: number): Point;
    project(x: number, y: number, z: number): { x: number; y: number };
    projectFront(): { x: number; y: number };
  };
};
const stand = (page: Page, points: Point[]) =>
  page.evaluate(
    (all) => all.map((p) => {
      const { x, y, z } = (window as unknown as Handle).viewer.stand(...p) as unknown as Record<string, number>;
      return [x, y, z] as [number, number, number];
    }), points,
  );
const project = (page: Page, p: Point) =>
  page.evaluate((q) => (window as unknown as Handle).viewer.project(...q), p);
const press = (page: Page, name: string) => page.getByRole('button', { name }).click();

const tilted = tiltedStand();
const onBase = (x: number, y: number) => tilted.turn([x, y, 0]) as Point;
const corners: Point[] = [onBase(-15, -15), onBase(15, -15), onBase(15, 15), onBase(-15, 15)];
const top = tilted.turn([0, 0, 25]) as Point;

test('clicking any part of a tilted base levels the whole base, facing down', async ({ page }) => {
  await open(page, tilted.positions);
  // In a small and a large triangle, and on both sides of the base.
  for (const spot of [onBase(-14.7, -14.9), onBase(10, 12), onBase(-9, 6), onBase(13, -12)]) {
    const before = await stand(page, corners);
    expect(Math.abs(before[0][2] - before[2][2])).toBeGreaterThan(5);
    await press(page, 'Set base by clicking');
    const at = await project(page, spot);
    await page.mouse.click(at.x, at.y);
    await expect(page.locator('#pick-base')).toHaveAttribute('aria-pressed', 'false');
    const after = [...(await stand(page, corners)), ...(await stand(page, [top]))];
    const heights = after.map((p) => p[2]);
    for (const h of heights.slice(0, 4)) expect(Math.abs(h - heights[0])).toBeLessThan(0.001);
    expect(heights[4] - heights[0]).toBeCloseTo(25, 2); // the body is above the base
    await press(page, 'Undo all model changes');
  }
});

test('dragging while setting the base orbits, a miss does nothing, and Esc cancels', async ({ page }) => {
  await open(page, tilted.positions);
  const pick = page.locator('#pick-base');
  const before = await stand(page, corners);
  const view = await project(page, corners[0]);
  await pick.click();
  await page.mouse.move(640, 360);
  await page.mouse.down();
  await page.mouse.move(720, 380, { steps: 4 });
  await page.mouse.up();
  expect(await project(page, corners[0])).not.toEqual(view);
  await page.mouse.click(60, 400); // background
  await expect(pick).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#help')).toContainText('Esc to cancel');
  await page.keyboard.press('Escape');
  await expect(pick).toHaveAttribute('aria-pressed', 'false');
  expect(await stand(page, corners)).toEqual(before);
});

test('the rotation step can be read against its background', async ({ page }) => {
  await open(page, box());
  const png = (await page.locator('#step').screenshot()).toString('base64');
  const reader = await page.context().newPage();
  const { dark, bright } = await reader.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: image.width, height: image.height });
    const g = canvas.getContext('2d')!;
    g.drawImage(image, 0, 0);
    // The left part, inside the border, holds only the text and its background.
    const [w, h] = [Math.floor(image.width * 0.55), image.height];
    const d = g.getImageData(6, 6, w - 6, h - 12).data;
    let [dark, bright] = [0, 0];
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 60) dark++;
      if (d[i] > 200) bright++;
    }
    return { dark: dark / (d.length / 4), bright: bright / (d.length / 4) };
  }, png);
  await reader.close();
  expect(dark).toBeGreaterThan(0.5);
  expect(bright).toBeGreaterThan(0.02);
});

test('buttons tip and turn the model as seen from its front', async ({ page }) => {
  await open(page, box(20, 20, 20).map((v) => v - 10));
  // Where the top and front of the model end up. The viewer stands at -Y, with +X on the right.
  for (const [button, up, front] of [
    ['Tip forward', [0, -10, 0], [0, 0, -10]],
    ['Tip back', [0, 10, 0], [0, 0, 10]],
    ['Tip left', [-10, 0, 0], [0, -10, 0]],
    ['Tip right', [10, 0, 0], [0, -10, 0]],
    ['Turn left', [0, 0, 10], [-10, 0, 0]],
    ['Turn right', [0, 0, 10], [10, 0, 0]],
  ] as const) {
    await press(page, button);
    const result = await stand(page, [[0, 0, 10], [0, -10, 0]]);
    [...up, ...front].forEach((v, i) => expect(result.flat()[i], `${button} ${i}`).toBeCloseTo(v, 4));
    await press(page, 'Undo all model changes');
  }
  // Six 15° steps make a quarter turn.
  await page.locator('#step').selectOption('15');
  for (let i = 0; i < 6; i++) await press(page, 'Turn right');
  (await stand(page, [[0, -10, 0]]))[0].forEach((v, i) => expect(v).toBeCloseTo([10, 0, 0][i], 4));
});

// A post on a plate: its shadow shows where the light comes from.
const wall = box(4, 4, 20).map((v, i) => v - [2, 2, -2][i % 3]);
const post = [...slab(60, 0, 2), ...wall];

test('the light follows the front, set from the view or by dragging the arrow', async ({ page }) => {
  await open(page, post);
  await press(page, '45° from front');
  // Points 9 mm from the post's middle on each side: only the one behind it is in shadow.
  const around: Point[] = [[0, 9, 2], [9, 0, 2], [0, -9, 2]];
  near(await shades(page, around), [0, 180, 180], 1);

  // Drag the arrow from the front to the model's right-hand side. The model stays still.
  const before = await stand(page, around);
  const from = await page.evaluate(() => (window as unknown as Handle).viewer.projectFront());
  const to = await project(page, [40, 0, 0]);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2 + 60, (from.y + to.y) / 2 + 40, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  expect(await stand(page, around)).toEqual(before);
  const tip = await page.evaluate(() => (window as unknown as Handle).viewer.projectFront());
  expect(tip.x).toBeGreaterThan(from.x + 100);
  // The light now comes from +X, so the shadow falls towards -X.
  near(await shades(page, [[-9, 0, 2], [9, 0, 2], [0, -9, 2]]), [0, 180, 180], 1);

  // The view starts 24° right of the original front; the light should come from there.
  await press(page, 'Undo all model changes');
  await press(page, 'Use current view as front');
  // From here the post hides its own shadow, so look from another side.
  await page.mouse.move(500, 600);
  await page.mouse.down();
  await page.mouse.move(650, 600, { steps: 4 });
  await page.mouse.up();
  const a = Math.atan2(0.45, 1);
  near(
    await shades(page, [[-13 * Math.sin(a), 13 * Math.cos(a), 2], [0, 9 * 1.4, 2], [13, 0, 2]]),
    [0, 180, 180], 1,
  );
});

test('turning the model moves it under a fixed light', async ({ page }) => {
  await open(page, post);
  await press(page, '45° from front');
  await press(page, 'Turn right');
  // The model's old left side (-X) now faces the front.
  near(await shades(page, [[9, 0, 2], [0, 9, 2]]), [0, 180], 1);
  await setSlider(page, 'azimuth', 90);
  near(await shades(page, [[0, 9, 2], [9, 0, 2]]), [0, 180], 1);
});
