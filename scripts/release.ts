/** Collects the files to attach to a GitHub release: the built page and a simple test model. */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { binaryStl, box, sphere } from '../tests/models.ts';

type Triple = [number, number, number];
const ellipsoid = (centre: Triple, size: Triple, ripple = 0) =>
  [...sphere(40, 1, ripple)].map((v, i) => v * size[i % 3] + centre[i % 3]);

/** A figure on a base, holding a long spear out to one side. */
const figure = [
  ...box(26, 26, 3).map((v, i) => (i % 3 === 2 ? v : v - 13)),
  ...ellipsoid([-4, 0, 11], [2.6, 2.8, 9]),
  ...ellipsoid([4, 0, 11], [2.6, 2.8, 9]),
  ...ellipsoid([0, 0, 25], [7, 4.5, 9], 0.05),
  ...ellipsoid([0, -1, 37], [3.6, 4, 4.6]),
  ...ellipsoid([-8.5, -2, 25], [2, 2.4, 7.5]),
  ...ellipsoid([8.5, -5, 28], [2, 6, 2.2]),
  ...ellipsoid([28, -10, 28], [42, 0.7, 0.7]),
];

mkdirSync('release', { recursive: true });
copyFileSync('dist/index.html', 'release/undershade.html');
writeFileSync('release/test-figure.stl', new Uint8Array(binaryStl(figure, 'Undershade test figure')));
console.log('Created release/undershade.html and release/test-figure.stl');
