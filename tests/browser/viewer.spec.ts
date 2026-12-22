import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { asciiStl, binaryStl, box, sphere } from '../models';

const page_url = pathToFileURL(path.resolve('dist/index.html')).href;
const binary = (name = 'box.stl', data: ArrayLike<number> = box()) => ({
  name, mimeType: 'model/stl', buffer: Buffer.from(binaryStl(data)),
});
const file = (name: string, content: string) => ({
  name, mimeType: 'model/stl', buffer: Buffer.from(content),
});

/** What the canvas shows, once two consecutive captures agree. */
async function picture(page: Page): Promise<string> {
  let last = '';
  for (;;) {
    await page.waitForTimeout(100);
    const now = (await page.locator('#view').screenshot({
      style: '#toolbar, #panels, #help, #empty, #error { visibility: hidden !important }',
    })).toString('base64');
    if (now === last) return now;
    last = now;
  }
}

let problems: string[];
let requests: string[];
test.beforeEach(async ({ page, context }) => {
  problems = [];
  requests = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('request', (r) => requests.push(r.url()));
  await context.setOffline(true);
  await page.goto(page_url);
});
test.afterEach(() => {
  expect(problems).toEqual([]);
  expect(requests.filter((u) => u !== page_url && !u.startsWith('data:'))).toEqual([]);
});

test('opens from disk, loads by picker, and orbits, pans, zooms and resets', async ({ page }) => {
  const empty = await picture(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open STL' }).click();
  await (await chooser).setFiles(binary());
  await expect(page.locator('#status')).toHaveText('box.stl · 12 triangles');
  const start = await picture(page);
  expect(start).not.toBe(empty);

  const drag = async (button: 'left' | 'right') => {
    await page.mouse.move(640, 360);
    await page.mouse.down({ button });
    await page.mouse.move(760, 420, { steps: 5 });
    await page.mouse.up({ button });
  };
  for (const move of [() => drag('left'), () => drag('right'), () => page.mouse.wheel(0, -300)]) {
    await page.mouse.move(640, 360);
    await move();
    expect(await picture(page)).not.toBe(start);
    await page.getByRole('button', { name: 'Reset view' }).click();
    await page.mouse.move(640, 360);
    expect(await picture(page)).toBe(start);
  }
});

test('shows binary and ASCII versions identically', async ({ page }) => {
  const model = sphere(24, 20, 0.1);
  await page.locator('#file').setInputFiles(binary('a.stl', model));
  await expect(page.locator('#status')).toContainText('a.stl ·');
  const first = await picture(page);
  await page.locator('#file').setInputFiles(file('b.stl', asciiStl(model)));
  await expect(page.locator('#status')).toContainText('b.stl ·');
  expect(await picture(page)).toBe(first);
});

test('shows its version on the start screen', async ({ page }) => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  await expect(page.locator('#version')).toHaveText(`Version ${version}`);
});

test('starts with 10% minimum brightness', async ({ page }) => {
  await page.locator('#file').setInputFiles(binary());
  await expect(page.locator('#minimum-value')).toHaveText('10%');
  await expect(page.locator('#minimum')).toHaveValue('10');
  // Light from above leaves the box's front at the minimum: 10% of 255.
  const image = await picture(page);
  const at = await page.evaluate(() =>
    (window as unknown as { viewer: { project(x: number, y: number, z: number): { x: number; y: number } } })
      .viewer.project(10, 0, 15));
  const reader = await page.context().newPage();
  const shade = await reader.evaluate(async ({ image, at, width }) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${image}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    Object.assign(canvas, { width: picture.width, height: picture.height });
    const g = canvas.getContext('2d')!;
    g.drawImage(picture, 0, 0);
    const scale = picture.width / width;
    return [...g.getImageData(Math.floor(at.x * scale), Math.floor(at.y * scale), 1, 1).data.slice(0, 3)];
  }, { image, at, width: page.viewportSize()!.width });
  await reader.close();
  for (const channel of shade) expect(Math.abs(channel - 25.5)).toBeLessThan(1);
});

test('loads by drag and drop', async ({ page }) => {
  const drop = (names: string[]) =>
    page.evaluate(({ names, content }) => {
      const data = new DataTransfer();
      for (const n of names) data.items.add(new File([content], n));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, cancelable: true }));
    }, { names, content: asciiStl(box()) });
  await drop(['one.stl', 'two.stl']);
  await expect(page.getByRole('alert')).toContainText('one STL file at a time');
  await drop(['dropped.stl']);
  await expect(page.locator('#status')).toHaveText('dropped.stl · 12 triangles');
  await expect(page.getByRole('alert')).toBeHidden();
});

test('explains bad files and keeps the open model', async ({ page }) => {
  await page.locator('#file').setInputFiles(binary());
  await expect(page.locator('#status')).toContainText('12 triangles');
  const before = await picture(page);
  for (const [bad, message] of [
    [file('empty.stl', ''), 'empty.stl: This file is empty.'],
    [file('junk.stl', 'junk '.repeat(100)), 'not a readable STL file'],
  ] as const) {
    await page.locator('#file').setInputFiles(bad);
    await expect(page.getByRole('alert')).toContainText(message);
    await expect(page.locator('#status')).toHaveText('box.stl · 12 triangles');
  }
  await page.getByRole('button', { name: 'Dismiss error' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  expect(await picture(page)).toBe(before);
});
