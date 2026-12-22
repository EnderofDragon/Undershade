import { expect, test, type Page } from '@playwright/test';
import { box } from '../models';
import { open, setSlider, shades, slab, type Point } from './helpers';

const at = (size: Point, min: Point) => box(...size).map((v, i) => v + min[i % 3]);
/** A figure on a base, holding a spear that sticks out 70 mm to one side. */
const spearman = [
  ...slab(24, 0, 3),
  ...at([8, 6, 30], [-4, -3, 3]),
  ...at([80, 2, 2], [-6, -6, 24]),
];

type Handle = {
  viewer: {
    stand(...p: Point): { x: number; y: number; z: number };
    project(...p: Point): { x: number; y: number };
  };
};
const stand = (page: Page, p: Point) =>
  page.evaluate((q) => {
    const { x, y, z } = (window as unknown as Handle).viewer.stand(...q);
    return { x, y, z };
  }, p);
const click = async (page: Page, p: Point) => {
  const { x, y } = await page.evaluate((q) => (window as unknown as Handle).viewer.project(...q), p);
  await page.mouse.click(x, y);
};
const press = (page: Page, name: string) => page.getByRole('button', { name }).click();
const offAxis = ({ x, y }: { x: number; y: number }) => Math.hypot(x, y);

test('clicking the figure centres on it, changes no shade, and can be undone', async ({ page }) => {
  await open(page, spearman);
  await setSlider(page, 'elevation', 60);
  await setSlider(page, 'azimuth', -30);
  const feet: Point = [0, 0, 0];
  expect(offAxis(await stand(page, feet))).toBeGreaterThan(20); // the spear pulls the centre away
  const spots: Point[] = [[10, -10, 3], [-10, -10, 3], [10, 10, 3], [0, -3, 15], [2, -3, 30], [40, -6, 25], [6, 6, 3]];
  const before = await shades(page, spots);
  expect(new Set(before).size).toBeGreaterThanOrEqual(3); // lit tops, dimmer fronts and shadow
  expect(before.at(-1)).toBe(0);

  await press(page, 'Set centre by clicking');
  await expect(page.locator('#help')).toContainText('body or head');
  await click(page, [2, -3, 15]);
  await expect(page.locator('#pick-centre')).toHaveAttribute('aria-pressed', 'false');
  // Front to back, it finds the exact middle of the 6 mm deep body, not its surface.
  // Side to side, the slanted line of sight may put it slightly off.
  const centred = await stand(page, feet);
  expect(Math.abs(centred.y)).toBeLessThan(0.01);
  expect(Math.abs(centred.x)).toBeLessThan(2.5);
  expect(await shades(page, spots)).toEqual(before);

  // The figure stays centred while the model is turned.
  await press(page, 'Turn right');
  expect(offAxis(await stand(page, feet))).toBeCloseTo(offAxis(centred), 4);
  await press(page, 'Undo all model changes');
  expect(offAxis(await stand(page, feet))).toBeGreaterThan(20);
});

test('the whole model stays in view after centring', async ({ page }) => {
  await open(page, spearman);
  await press(page, 'Set centre by clicking');
  await click(page, [0, -3, 15]);
  for (const p of [[74, -5, 25], [-12, -12, 0], [-12, 12, 0], [0, 0, 33]] as Point[]) {
    const { x, y } = await page.evaluate((q) => (window as unknown as Handle).viewer.project(...q), p);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(1280);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(720);
  }
});

test('setting the base also centres on the base', async ({ page }) => {
  await open(page, spearman);
  // Look from underneath.
  await page.mouse.move(400, 500);
  await page.mouse.down();
  await page.mouse.move(400, 400, { steps: 4 });
  await page.mouse.up();
  await press(page, 'Set base by clicking');
  await click(page, [7, -8, 0]);
  await expect(page.locator('#pick-base')).toHaveAttribute('aria-pressed', 'false');
  const base = await stand(page, [0, 0, 0]);
  expect(offAxis(base)).toBeLessThan(0.01);
  expect((await stand(page, [0, 0, 33])).z - base.z).toBeCloseTo(33, 3);
});

test('only one kind of click is active at a time', async ({ page }) => {
  await open(page, spearman);
  await press(page, 'Set base by clicking');
  await press(page, 'Set centre by clicking');
  await expect(page.locator('#pick-base')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#pick-centre')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('#pick-centre')).toHaveAttribute('aria-pressed', 'false');
});
