import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { sphere } from '../models';
import { near, open, setSlider, shades, slab, type Point } from './helpers';

const plates = [...slab(60, 0, 2), ...slab(10, 20, 22)];

/** Points on the visible side of a sphere of radius 20, and their brightness lit from above. */
const onSphere: Point[] = [];
for (let up = -40; up <= 80; up += 2) {
  for (const around of [-1.6, -1.15, -0.7]) {
    const e = (up * Math.PI) / 180;
    onSphere.push([20 * Math.cos(e) * Math.cos(around), 20 * Math.cos(e) * Math.sin(around), 20 * Math.sin(e)]);
  }
}

test('bands split the brightness into equal steps', async ({ page }) => {
  await open(page, sphere(100, 20));
  const smooth = await shades(page, onSphere);
  expect(new Set(smooth).size).toBeGreaterThan(30);
  await expect(page.locator('#bands')).toBeDisabled();
  await page.getByLabel('Show as bands').check();
  await expect(page.locator('#bands-value')).toHaveText('3');

  for (const count of [3, 2, 4, 8]) {
    await setSlider(page, 'bands', count);
    const seen = await shades(page, onSphere);
    const levels = Array.from({ length: count }, (_, i) => (i * 255) / (count - 1));
    const distinct = [...new Set(seen)].sort((a, b) => a! - b!);
    expect(distinct, `${count} bands`).toHaveLength(count);
    near(distinct, levels, 1); // 127.5 may be shown as 127 or 128
    onSphere.forEach((p, i) => {
      const position = Math.max(0, p[2] / 20) * count;
      if (Math.abs(position - Math.round(position)) < 0.06) return; // too close to a boundary
      expect(seen[i], `${count} bands, point ${i}`).toBe(distinct[Math.min(Math.floor(position), count - 1)]);
    });
  }
  // Minimum brightness lifts the darkest band without adding or removing bands.
  await setSlider(page, 'bands', 3);
  await setSlider(page, 'minimum', 20);
  expect([...new Set(await shades(page, onSphere))].sort((a, b) => a! - b!)).toEqual([51, 153, 255]);
  await setSlider(page, 'minimum', 0);
  await page.getByLabel('Show as bands').uncheck();
  near(await shades(page, onSphere), smooth.map((v) => v!), 0);
});

test('shadows have no in-between shades at their edges in bands', async ({ page }) => {
  await open(page, plates);
  await page.getByLabel('Show as bands').check();
  await setSlider(page, 'bands', 8);
  const across: Point[] = [];
  for (let x = 4; x <= 6; x += 0.01) across.push([x, -2, 2]);
  expect(new Set(await shades(page, across))).toEqual(new Set([0, 255]));
});

test('a flat surface exactly between two bands is one even shade', async ({ page }) => {
  await open(page, slab(60, 0, 2));
  await page.getByLabel('Show as bands').check();
  await setSlider(page, 'bands', 2);
  await setSlider(page, 'elevation', 30); // exactly half brightness
  await setSlider(page, 'azimuth', 143);
  const grid: Point[] = [];
  for (let x = -29; x <= 29; x += 2) for (let y = -29; y <= 29; y += 2) grid.push([x, y, 2]);
  expect(new Set(await shades(page, grid)).size).toBe(1);
});

/** Size, corner colour, and how much of a PNG is arrow-coloured or black. */
async function inspect(page: Page, png: Buffer) {
  const reader = await page.context().newPage();
  const result = await reader.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    const { width, height } = image;
    Object.assign(canvas, { width, height });
    const g = canvas.getContext('2d')!;
    g.drawImage(image, 0, 0);
    const d = g.getImageData(0, 0, width, height).data;
    let arrows = 0;
    let white = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] > 200 && d[i + 2] < 130) arrows++; // yellow
      if (d[i] < 170 && d[i + 2] > 220) arrows++; // blue
      if (d[i] === 255 && d[i + 2] === 255) white++;
    }
    return { width, height, corner: [...d.slice(0, 4)], arrows, white };
  }, png.toString('base64'));
  await reader.close();
  return result;
}

test('saves the view as a PNG without controls or arrows', async ({ page }) => {
  const requests: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.context().setOffline(true);
  await expect(async () => open(page, plates)).toPass();
  requests.length = 0;
  const style = '#toolbar, #panels, #help { visibility: hidden !important }';
  await page.waitForTimeout(200);
  const before = await page.locator('#view').screenshot({ style });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save PNG' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('model-view.png');
  const saved = await inspect(page, readFileSync(await file.path()));
  const screen = await inspect(page, before);
  expect(screen.arrows).toBeGreaterThan(500);
  expect(saved.arrows).toBe(0);
  expect([saved.width, saved.height]).toEqual([screen.width, screen.height]);
  expect(saved.corner).toEqual([93, 107, 122, 255]);
  expect(saved.white).toBeGreaterThan(5000); // the lit plate is there
  await page.waitForTimeout(200);
  expect((await page.locator('#view').screenshot({ style })).equals(before)).toBe(true); // arrows return
  expect(requests.filter((u) => !u.startsWith('blob:'))).toEqual([]);
  expect(errors).toEqual([]);
});
