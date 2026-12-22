/**
 * Times loading and orbiting a 1-million-triangle model on this computer's graphics card.
 * A 12-triangle box shows the browser's own overhead. Use --headed for a real window.
 */
import { chromium } from '@playwright/test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { asciiStl, binaryStl, box, sphere } from '../tests/models.ts';

const folder = mkdtempSync(path.join(tmpdir(), 'zenithal-'));
const browser = await chromium.launch({
  channel: 'chromium',
  headless: !process.argv.includes('--headed'),
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'],
});
try {
  const model = sphere(502, 20, 0.08);
  console.log(`${model.length / 9} triangles`);
  writeFileSync(path.join(folder, 'binary.stl'), new Uint8Array(binaryStl(model)));
  writeFileSync(path.join(folder, 'ascii.stl'), asciiStl(model));
  writeFileSync(path.join(folder, 'box.stl'), new Uint8Array(binaryStl(box())));
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(pathToFileURL(path.resolve('dist/index.html')).href);
  console.log(
    await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2')!;
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown graphics card';
    }),
  );
  for (const name of ['box.stl', 'binary.stl', 'ascii.stl']) {
    const start = performance.now();
    await page.locator('#file').setInputFiles(path.join(folder, name));
    await page.waitForFunction(
      (n) => document.getElementById('status')!.textContent!.startsWith(`${n} ·`), name,
    );
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));
    console.log(`${name}: loaded and shown in ${((performance.now() - start) / 1000).toFixed(2)} s`);
    // Move the pointer every frame, so that each frame redraws the model.
    const gaps = await page.evaluate(async () => {
      const canvas = document.getElementById('view')!;
      const gl = (canvas as HTMLCanvasElement).getContext('webgl2')!;
      const send = (type: string, x: number, on: EventTarget = canvas) =>
        on.dispatchEvent(new PointerEvent(type, {
          pointerId: 1, pointerType: 'mouse', button: type === 'pointermove' ? -1 : 0,
          buttons: 1, clientX: x, clientY: 500, bubbles: true,
        }));
      canvas.setPointerCapture = canvas.releasePointerCapture = () => {};
      send('pointerdown', 500);
      const times: number[] = [];
      const pixel = new Uint8Array(4);
      for (let i = 0; i < 240; i++) {
        times.push(await new Promise<number>((done) => requestAnimationFrame(done)));
        send('pointermove', 500 + i * 3);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // wait for the graphics card
      }
      send('pointerup', 1400);
      return times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
    });
    const mean = gaps.reduce((a, b) => a + b) / gaps.length;
    const slow = gaps[Math.floor(gaps.length * 0.95)];
    // Change the light, redraw, and wait for the graphics card to finish.
    const lightChange = () => page.evaluate(() => {
      const gl = (document.getElementById('view') as HTMLCanvasElement).getContext('webgl2')!;
      const slider = document.getElementById('elevation') as HTMLInputElement;
      const pixel = new Uint8Array(4);
      const times: number[] = [];
      for (let i = 0; i < 20; i++) {
        const start = performance.now();
        slider.value = String(30 + i);
        slider.dispatchEvent(new Event('input'));
        (window as unknown as { viewer: { render(): void } }).viewer.render();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        times.push(performance.now() - start);
      }
      return Math.max(...times);
    });
    console.log(`  light change: ${(await lightChange()).toFixed(1)} ms at worst`);
    await page.locator('#gallery-toggle').click();
    console.log(`  light change in the gallery: ${(await lightChange()).toFixed(1)} ms at worst`);
    for (const button of ['#save', '#save-pdf']) {
      const start = performance.now();
      const download = page.waitForEvent('download');
      await page.locator(button).click();
      await (await download).path();
      console.log(`  ${button === '#save' ? 'PNG' : 'PDF'} sheet: ${((performance.now() - start) / 1000).toFixed(2)} s`);
    }
    await page.locator('#gallery-toggle').click();
    const time = (selector: string) =>
      page.evaluate((q) => {
        const start = performance.now();
        document.querySelector<HTMLButtonElement>(q)!.click();
        return performance.now() - start;
      }, selector);
    console.log(`  tip the model: ${(await time('[data-turn=forward]')).toFixed(0)} ms`);
    await page.locator('#pick-base').click();
    const click = await page.evaluate(() => {
      const canvas = document.getElementById('view')!;
      const at = { clientX: 960, clientY: 540, button: 0, isPrimary: true, pointerId: 1 };
      canvas.dispatchEvent(new PointerEvent('pointerdown', at));
      const start = performance.now();
      canvas.dispatchEvent(new PointerEvent('pointerup', at));
      return performance.now() - start;
    });
    console.log(`  set base by clicking: ${click.toFixed(0)} ms`);
    console.log(`  orbit at 1920×1080: ${(1000 / mean).toFixed(0)} fps, 95% of frames within ${slow.toFixed(1)} ms`);
  }
} finally {
  await browser.close();
  rmSync(folder, { recursive: true, force: true }); // only the files made above
}
