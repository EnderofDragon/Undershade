/** A distant light: parallel rays, so only its direction matters. */
export interface Light {
  /** Degrees above horizontal: 0 is level with the model, 90 is directly above. */
  elevation: number;
  /** Degrees around the model: 0 is the front, positive is to the right as you face the front. */
  azimuth: number;
}

export const PRESETS = {
  above: { elevation: 90, azimuth: 0 },
  front45: { elevation: 45, azimuth: 0 },
} satisfies Record<string, Light>;

/** Unit vector from the model towards the light. Z is up and the front faces -Y. */
export function lightDirection({ elevation, azimuth }: Light): [number, number, number] {
  const e = (elevation * Math.PI) / 180;
  const a = (azimuth * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)];
}

export function describeAzimuth(azimuth: number): string {
  if (azimuth === 0) return 'Front';
  if (Math.abs(azimuth) === 180) return 'Back';
  return `${Math.abs(azimuth)}° ${azimuth > 0 ? 'right' : 'left'}`;
}
