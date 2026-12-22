import { expect, it } from 'vitest';
import { FlatPatchFinder } from '../../src/flat-patch';
import { box, sphere } from '../models';
import { tiltedStand } from '../models';

it('finds the whole flat side of a box from either triangle', () => {
  const finder = new FlatPatchFinder(new Float32Array(box()));
  for (let side = 0; side < 6; side++) {
    for (const triangle of [side * 2, side * 2 + 1]) {
      expect(finder.find(triangle).triangles.sort((a, b) => a - b)).toEqual([side * 2, side * 2 + 1]);
    }
  }
});

it('finds the same base from every triangle of a tilted, finely divided base', () => {
  const { positions, baseTriangles, down } = tiltedStand();
  const finder = new FlatPatchFinder(positions);
  for (let t = 0; t < baseTriangles; t++) {
    const patch = finder.find(t);
    expect(patch.triangles).toHaveLength(baseTriangles);
    patch.normal.forEach((v, i) => expect(v).toBeCloseTo(down[i], 5));
  }
});

it('stays local on a curved surface', () => {
  const positions = sphere(60, 20);
  expect(new FlatPatchFinder(positions).find(5000).triangles.length).toBeLessThan(20);
});
