import { describeAzimuth, PRESETS, type Light } from './lighting';
import type { Viewer } from './viewer';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Connects the light controls to the viewer. */
export function setUpLightPanel(viewer: Viewer): void {
  const elevation = element<HTMLInputElement>('elevation');
  const azimuth = element<HTMLInputElement>('azimuth');
  const minimum = element<HTMLInputElement>('minimum');
  const banded = element<HTMLInputElement>('banded');
  const bands = element<HTMLInputElement>('bands');
  const presets = [
    [element<HTMLButtonElement>('preset-above'), PRESETS.above],
    [element<HTMLButtonElement>('preset-front'), PRESETS.front45],
  ] as const;
  // A list, so that later versions can add lights. The controls edit the first one.
  const lights: Light[] = [{ ...PRESETS.above }];

  const show = () => {
    const [light] = lights;
    const above = light.elevation === 90;
    elevation.value = String(light.elevation);
    azimuth.value = String(light.azimuth);
    element('elevation-value').textContent = `${light.elevation}°`;
    element('azimuth-value').textContent = describeAzimuth(light.azimuth);
    azimuth.setAttribute('aria-valuetext', describeAzimuth(light.azimuth));
    element('above-note').hidden = !above;
    for (const [button, preset] of presets) {
      const active =
        light.elevation === preset.elevation && (above || light.azimuth === preset.azimuth);
      button.setAttribute('aria-pressed', String(active));
    }
    viewer.setLights(lights);
  };
  const showMinimum = () => {
    element('minimum-value').textContent = `${minimum.value}%`;
    viewer.setMinimumBrightness(Number(minimum.value) / 100);
  };
  const showBands = () => {
    element('bands-value').textContent = bands.value;
    bands.disabled = !banded.checked;
    viewer.setBands(banded.checked ? Number(bands.value) : 0);
  };

  elevation.addEventListener('input', () => {
    lights[0].elevation = Number(elevation.value);
    show();
  });
  azimuth.addEventListener('input', () => {
    lights[0].azimuth = Number(azimuth.value);
    show();
  });
  minimum.addEventListener('input', showMinimum);
  banded.addEventListener('change', showBands);
  bands.addEventListener('input', showBands);
  for (const [button, preset] of presets) {
    button.addEventListener('click', () => {
      lights[0] = { ...preset };
      show();
    });
  }
  show();
  showMinimum();
  showBands();
}
