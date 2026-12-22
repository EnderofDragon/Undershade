import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { measureExtents, modelArea, viewCamera, VIEWS } from '../../src/gallery';
import { box } from '../models';

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const none = new Vector3();
const model = box(20, 10, 40).map((v, i) => v - [10, 5, 0][i % 3]);
const sheet = { x: 5, y: 10, width: 900, height: 600 };

it('measures the model as seen from its front', () => {
  expect(measureExtents(model, identity, none, 0)).toEqual({ side: 10, depth: 5, height: 20, middle: 20 });
  const turned = measureExtents(model, identity, none, Math.PI / 2);
  expect(turned.side).toBeCloseTo(5);
  expect(turned.depth).toBeCloseTo(10);
});

it('gives each view its own space inside the sheet', () => {
  const areas = VIEWS.map((view) => modelArea(view, sheet, 30));
  for (const a of areas) {
    expect(a.x).toBeGreaterThan(sheet.x);
    expect(a.y).toBeGreaterThanOrEqual(sheet.y + 30);
    expect(a.x + a.width).toBeLessThan(sheet.x + sheet.width);
    expect(a.y + a.height).toBeLessThan(sheet.y + sheet.height);
    for (const b of areas) {
      if (a === b) continue;
      const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(apart).toBe(true);
    }
  }
});

it('fits the whole model in every view, at one scale', () => {
  const extents = measureExtents(model, identity, none, 0);
  const scales = VIEWS.map((view) => {
    const area = modelArea(view, sheet, 30);
    const camera = viewCamera(view.name, 0, extents, area);
    for (let i = 0; i < model.length; i += 3) {
      const p = new Vector3(model[i], model[i + 1], model[i + 2]).project(camera);
      for (const v of [p.x, p.y, p.z]) expect(Math.abs(v)).toBeLessThanOrEqual(1);
    }
    return area.width / (camera.right - camera.left);
  });
  for (const scale of scales) expect(scale).toBeCloseTo(scales[0], 8);
});

it.each([
  // Which way the model's right (+X), back (+Y) and top (+Z) point on the page, front at -Y.
  ['Front', [1, 0], [0, 0], [0, 1]],
  ['Back', [-1, 0], [0, 0], [0, 1]],
  ['Right', [0, 0], [1, 0], [0, 1]],
  ['Left', [0, 0], [-1, 0], [0, 1]],
  ['Top', [1, 0], [0, 1], [0, 0]],
] as const)('draws the %s view the right way round', (name, right, back, top) => {
  const expected = [right, back, top];
  const camera = viewCamera(name, 0, { side: 1, depth: 1, height: 1, middle: 0 }, { x: 0, y: 0, width: 100, height: 100 });
  [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)].forEach((axis, i) => {
    const p = axis.project(camera);
    expect(Math.round(p.x)).toBeCloseTo(expected[i][0]);
    expect(Math.round(p.y)).toBeCloseTo(expected[i][1]);
  });
});
