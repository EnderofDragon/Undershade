import { expect, it } from 'vitest';
import { describeAzimuth, lightDirection, PRESETS } from '../../src/lighting';

const h = Math.SQRT1_2;
it.each([
  ['directly above', PRESETS.above, [0, 0, 1]],
  ['45° from the front', PRESETS.front45, [0, -h, h]],
  ['level, from the right', { elevation: 0, azimuth: 90 }, [1, 0, 0]],
  ['level, from the left', { elevation: 0, azimuth: -90 }, [-1, 0, 0]],
  ['level, from the back', { elevation: 0, azimuth: 180 }, [0, 1, 0]],
])('points towards a light %s', (_name, light, expected) => {
  lightDirection(light).forEach((v, i) => expect(v).toBeCloseTo(expected[i], 10));
});

it('describes directions', () => {
  expect([0, 30, -30, 180, -180].map(describeAzimuth)).toEqual(
    ['Front', '30° right', '30° left', 'Back', 'Back'],
  );
});
