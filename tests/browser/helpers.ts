import { expect, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { binaryStl, box } from '../models';

export type Point = [number, number, number];
type Projector = { viewer: { project(x: number, y: number, z: number): { x: number; y: number } } };

export const slab = (size: number, z0: number, z1: number) =>
  box(size, size, z1 - z0).map((v, i) => (i % 3 === 2 ? v + z0 : v - size / 2));

export async function open(page: Page, model: ArrayLike<number>) {
  await page.goto(pathToFileURL(path.resolve('dist/index.html')).href);
  await page.locator('#file').setInputFiles({
    name: 'model.stl', mimeType: 'model/stl', buffer: Buffer.from(binaryStl(model)),
  });
  await expect(page.locator('#status')).toContainText('triangles');
  // Pure black shadows make the expected shades simple to work out.
  await setSlider(page, 'minimum', 0);
}

/** The grey level (0–255) displayed at each point on the model, or null behind the light arrow. */
export async function shades(page: Page, points: Point[]): Promise<(number | null)[]> {
  const at = await page.evaluate(
    (all) => all.map((p) => (window as unknown as Projector).viewer.project(...p)), points,
  );
  return greysAt(page, at);
}

/** The same, for positions on the page. */
export async function greysAt(page: Page, at: { x: number; y: number }[]): Promise<(number | null)[]> {
  await page.waitForTimeout(150);
  const png = (await page.locator('#view').screenshot({
    style: '#toolbar, #panels, #help, #gallery { visibility: hidden !important }',
  })).toString('base64');
  const reader = await page.context().newPage(); // a plain page to decode the image
  const greys = await reader.evaluate(async ({ png, at, width }) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const g = canvas.getContext('2d')!;
    g.drawImage(image, 0, 0);
    const scale = image.width / width; // 2 on high-density screens
    return at.map(({ x, y }) => {
      const [r, green, b] = g.getImageData(Math.floor(x * scale), Math.floor(y * scale), 1, 1).data;
      if (r > 200 && b < r - 80) return null; // the yellow arrow
      if (r !== green || green !== b) throw new Error(`not on the model: rgb ${r} ${green} ${b}`);
      return r;
    });
  }, { png, at, width: page.viewportSize()!.width });
  await reader.close();
  return greys;
}

export const near = (actual: (number | null)[], expected: number[], tolerance: number) => {
  expect(actual.filter((v) => v === null).length).toBeLessThanOrEqual(actual.length * 0.03);
  actual.forEach((v, i) => {
    if (v === null) return;
    expect(Math.abs(v - expected[i]), `point ${i}: ${v}, expected ${expected[i]}`)
      .toBeLessThanOrEqual(tolerance);
  });
};

export async function setSlider(page: Page, id: string, value: number) {
  await page.locator(`#${id}`).fill(String(value));
}
