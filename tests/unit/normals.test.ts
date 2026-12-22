import { expect, it } from 'vitest';
import { computeNormals, weldCorners } from '../../src/normals';
import { box, sphere } from '../models';

it('finds the distinct corners', () => {
  expect(weldCorners(new Float32Array(box())).count).toBe(8);
  expect(weldCorners(new Float32Array([0, 0, 0, -0, 0, -0, 1, 0, 0])).count).toBe(2);
});

it('keeps the edges of a box crisp and faces outwards', () => {
  const positions = new Float32Array(box(20, 10, 30));
  const normals = computeNormals(positions);
  const half = [10, 5, 15];
  for (let c = 0; c < positions.length; c += 3) {
    const n = [...normals.subarray(c, c + 3)];
    const axis = n.findIndex((v) => Math.abs(v) > 0.999);
    expect(axis).toBeGreaterThanOrEqual(0);
    expect(Math.sign(n[axis])).toBe(Math.sign(positions[c + axis] - half[axis]));
  }
});

it('smooths a sphere', () => {
  const positions = sphere(24, 20);
  const normals = computeNormals(positions);
  let worst = 1;
  for (let c = 0; c < positions.length; c += 3) {
    let dot = 0;
    for (let k = 0; k < 3; k++) dot += (normals[c + k] * positions[c + k]) / 20;
    worst = Math.min(worst, dot);
  }
  expect(worst).toBeGreaterThan(0.999);
});

it('gives triangles with no area a zero normal, never NaN', () => {
  const normals = computeNormals(new Float32Array([0, 0, 0, 0, 0, 0, 1, 1, 1]));
  expect([...normals]).toEqual(Array(9).fill(0));
});
