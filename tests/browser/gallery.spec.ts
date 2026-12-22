import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { box } from '../models';
import { greysAt, near, open, setSlider, type Point } from './helpers';

type View = 'Left' | 'Front' | 'Right' | 'Back' | 'Top';
type Handle = {
  viewer: {
    projectGallery(view: View, ...p: Point): { x: number; y: number };
    projectFront(): { x: number; y: number };
    project(...p: Point): { x: number; y: number };
  };
};
const VIEWS: View[] = ['Left', 'Front', 'Right', 'Back', 'Top'];
const at = (size: Point, min: Point) => box(...size).map((v, i) => v + min[i % 3]);
/** A 20 mm block, 30 mm tall, with a small bump on its +X side. */
const model = [...at([20, 20, 30], [-10, -10, 0]), ...at([4, 4, 4], [10, -2, 13])];

const place = (page: Page, view: View, p: Point) =>
  page.evaluate(([v, q]) => (window as unknown as Handle).viewer.projectGallery(v, ...q), [view, p] as const);
const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

/** The shade of a point on each side of the block, in the view that faces it. */
async function sides(page: Page) {
  const spots: [View, Point][] = [
    ['Left', [-10, 5, 5]], ['Front', [5, -10, 5]], ['Right', [10, 5, 5]], ['Back', [5, 10, 5]], ['Top', [5, 5, 30]],
  ];
  return greysAt(page, await Promise.all(spots.map(([view, p]) => place(page, view, p))));
}

test('shows five labelled views, each of the right side, with the same light', async ({ page }) => {
  await open(page, model);
  await press(page, 'Gallery');
  for (const view of VIEWS) await expect(page.locator('#gallery').getByText(view, { exact: true })).toBeVisible();
  near(await sides(page), [0, 0, 0, 0, 255], 1);
  await setSlider(page, 'elevation', 0);
  near(await sides(page), [0, 255, 0, 0, 0], 1);
  await setSlider(page, 'azimuth', 90);
  near(await sides(page), [0, 0, 255, 0, 0], 1);
  await setSlider(page, 'azimuth', -90);
  near(await sides(page), [255, 0, 0, 0, 0], 1);
  await setSlider(page, 'azimuth', 180);
  near(await sides(page), [0, 0, 0, 255, 0], 1);
  await page.getByLabel('Show as bands').check();
  await setSlider(page, 'azimuth', 60);
  near(await sides(page), [0, 128, 255, 0, 0], 1);
});

test('after setting the front, the front view shows that side', async ({ page }) => {
  await open(page, model);
  // Drag the arrow round to the side with the bump.
  const from = await page.evaluate(() => (window as unknown as Handle).viewer.projectFront());
  const to = await page.evaluate(() => (window as unknown as Handle).viewer.project(40, 0, 0));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2 + 60, (from.y + to.y) / 2 + 40, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await setSlider(page, 'elevation', 0);
  await press(page, 'Gallery');
  // In the front view, the bump's end is lit; it stands out to the side in the left view.
  const tip = await place(page, 'Front', [14, 0, 15]);
  const label = (await page.locator('#gallery').getByText('Front', { exact: true }).boundingBox())!;
  expect(Math.abs(tip.x - (label.x + label.width / 2))).toBeLessThan(25);
  const [lit] = await greysAt(page, [tip]);
  expect(lit).toBeGreaterThan(240);
});

test('leaves the single view as it was, and ignores the mouse meanwhile', async ({ page }) => {
  await open(page, model);
  const style = '#toolbar, #panels, #help { visibility: hidden !important }';
  await page.waitForTimeout(200);
  const before = await page.locator('#view').screenshot({ style });
  await press(page, 'Gallery');
  await expect(page.locator('#pick-base')).toBeDisabled();
  await expect(page.locator('#reset')).toBeDisabled();
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.move(500, 380, { steps: 4 });
  await page.mouse.up();
  await press(page, 'Gallery');
  await expect(page.locator('#save-pdf')).toBeHidden();
  await expect(page.locator('#pick-base')).toBeEnabled();
  await page.mouse.move(400, 5);
  await page.waitForTimeout(200);
  expect((await page.locator('#view').screenshot({ style })).equals(before)).toBe(true);
});

test('exports the same labelled sheet as PNG and PDF, offline and without controls', async ({ page }) => {
  await open(page, model);
  await page.context().setOffline(true);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await press(page, 'Gallery');
  await page.waitForTimeout(200);
  const area = { clip: { x: 0, y: 60, width: 980, height: 660 } };
  const before = await page.screenshot(area);
  const save = async (button: string) => {
    const download = page.waitForEvent('download');
    await press(page, button);
    const file = await download;
    return { name: file.suggestedFilename(), data: readFileSync(await file.path()) };
  };
  const png = await save('Save PNG');
  const pdf = await save('Save PDF');
  expect(png.name).toBe('model-gallery.png');
  expect(pdf.name).toBe('model-gallery.pdf');
  expect(requests.filter((u) => !u.startsWith('blob:'))).toEqual([]);
  await page.mouse.move(400, 5);
  await page.waitForTimeout(200);

  const text = pdf.data.toString('latin1');
  expect(text).toContain('/Count 1');
  const [, width, height, length] = /\/Width (\d+) \/Height (\d+) .*\/Length (\d+)/.exec(text)!.map(Number);
  expect([width, height]).toEqual([3508, 2480]);
  const start = text.indexOf('stream\n', text.indexOf('/FlateDecode')) + 7;
  const inPdf = inflateSync(pdf.data.subarray(start, start + length));

  const reader = await page.context().newPage();
  const result = await reader.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: image.width, height: image.height });
    const g = canvas.getContext('2d')!;
    g.drawImage(image, 0, 0);
    const { width: w, data: d } = g.getImageData(0, 0, image.width, image.height);
    const count = (x: number, y: number, cw: number, ch: number, test: (r: number, g: number, b: number) => boolean) => {
      let n = 0;
      for (let j = y; j < y + ch; j++)
        for (let i = x; i < x + cw; i++) if (test(d[(j * w + i) * 4], d[(j * w + i) * 4 + 1], d[(j * w + i) * 4 + 2])) n++;
      return n;
    };
    const W = (image.width - 140) / 3;
    const H = (image.height - 140) / 2;
    const cells = [[0, 0], [1, 0], [2, 0], [0.5, 1], [1.5, 1]].map(([x, y]) => {
      const [left, top] = [Math.round(70 + x * W), Math.round(70 + y * H)];
      return {
        label: count(left, top, Math.floor(W), 128, (r) => r > 200),
        model: count(left, top + 132, Math.floor(W), Math.floor(H) - 140, (r, gg, b) => r === gg && gg === b),
      };
    });
    const coloured = count(0, 0, w, image.height, (r, _g, b) => (r > 200 && b < 130) || (r < 170 && b > 220));
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum = (sum * 31 + d[i] * 7 + d[i + 1] * 3 + d[i + 2]) >>> 0;
    return { size: [image.width, image.height], cells, coloured, sum };
  }, png.data.toString('base64'));
  await reader.close();

  expect(result.size).toEqual([3508, 2480]);
  expect(result.coloured).toBe(0); // no arrows or highlighted buttons
  for (const cell of result.cells) {
    expect(cell.label).toBeGreaterThan(500);
    expect(cell.model).toBeGreaterThan(50_000);
  }
  let sum = 0;
  for (let i = 0; i < inPdf.length; i += 3) sum = (sum * 31 + inPdf[i] * 7 + inPdf[i + 1] * 3 + inPdf[i + 2]) >>> 0;
  expect(sum).toBe(result.sum); // the PDF holds exactly the same picture

  // Exporting leaves the screen as it was.
  expect((await page.screenshot(area)).equals(before)).toBe(true);
});
