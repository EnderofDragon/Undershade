/** Edges sharper than this stay crisp; gentler ones are smoothed. */
export const CREASE_ANGLE_DEGREES = 40;

/** Beyond this many triangles at one point, smoothing it would be too slow. */
const MAX_SHARED = 2000;

/** Gives every corner the index of its distinct position. */
export function weldCorners(positions: Float32Array): { ids: Uint32Array; count: number } {
  const corners = positions.length / 3;
  const bits = new Uint32Array(positions.buffer, positions.byteOffset, positions.length);
  let size = 16;
  while (size < corners * 2) size *= 2;
  const mask = size - 1;
  const table = new Int32Array(size).fill(-1); // first corner at each position
  const ids = new Uint32Array(corners);
  let count = 0;

  for (let c = 0; c < corners; c++) {
    const o = c * 3;
    // -0 and 0 are the same place but have different bits.
    const x = bits[o] === 0x80000000 ? 0 : bits[o];
    const y = bits[o + 1] === 0x80000000 ? 0 : bits[o + 1];
    const z = bits[o + 2] === 0x80000000 ? 0 : bits[o + 2];
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
    h = (h ^ (h >>> 15)) & mask;
    for (;;) {
      const other = table[h];
      if (other < 0) {
        table[h] = c;
        ids[c] = count++;
        break;
      }
      const p = other * 3;
      if (
        positions[p] === positions[o] &&
        positions[p + 1] === positions[o + 1] &&
        positions[p + 2] === positions[o + 2]
      ) {
        ids[c] = ids[other];
        break;
      }
      h = (h + 1) & mask;
    }
  }
  return { ids, count };
}

export interface CornerGroups {
  /** Corners at position `id` are corners[start[id]] up to corners[start[id + 1]]. */
  start: Uint32Array;
  corners: Uint32Array;
}

/** Lists the corners that share each distinct position. */
export function groupCorners(ids: Uint32Array, count: number): CornerGroups {
  const start = new Uint32Array(count + 1);
  for (let c = 0; c < ids.length; c++) start[ids[c] + 1]++;
  for (let v = 0; v < count; v++) start[v + 1] += start[v];
  const next = start.slice(0, count);
  const corners = new Uint32Array(ids.length);
  for (let c = 0; c < ids.length; c++) corners[next[ids[c]]++] = c;
  return { start, corners };
}

/** One unit normal per corner, smoothed across edges gentler than the crease angle. */
export function computeNormals(
  positions: Float32Array,
  creaseDegrees = CREASE_ANGLE_DEGREES,
): Float32Array {
  const corners = positions.length / 3;
  const faces = corners / 3;
  const face = new Float32Array(faces * 3);
  const weight = new Float32Array(corners); // the triangle's angle at each corner

  for (let f = 0; f < faces; f++) {
    const o = f * 9;
    const abx = positions[o + 3] - positions[o];
    const aby = positions[o + 4] - positions[o + 1];
    const abz = positions[o + 5] - positions[o + 2];
    const acx = positions[o + 6] - positions[o];
    const acy = positions[o + 7] - positions[o + 1];
    const acz = positions[o + 8] - positions[o + 2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const area = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (area === 0) continue; // a sliver with no direction: leave it at zero
    face[f * 3] = nx / area;
    face[f * 3 + 1] = ny / area;
    face[f * 3 + 2] = nz / area;
    const ab2 = abx * abx + aby * aby + abz * abz;
    const ac2 = acx * acx + acy * acy + acz * acz;
    const dot = abx * acx + aby * acy + abz * acz;
    const a = Math.atan2(area, dot);
    const bAngle = Math.atan2(area, ab2 - dot);
    weight[f * 3] = a;
    weight[f * 3 + 1] = bAngle;
    weight[f * 3 + 2] = Math.atan2(area, ac2 - dot);
  }

  const { ids, count } = weldCorners(positions);
  const { start, corners: shared } = groupCorners(ids, count);

  const limit = Math.cos((creaseDegrees * Math.PI) / 180);
  const out = new Float32Array(positions.length);
  for (let c = 0; c < corners; c++) {
    const f = ((c / 3) | 0) * 3;
    const fx = face[f];
    const fy = face[f + 1];
    const fz = face[f + 2];
    let x = fx;
    let y = fy;
    let z = fz;
    const from = start[ids[c]];
    const to = start[ids[c] + 1];
    if (to - from <= MAX_SHARED) {
      x = y = z = 0;
      for (let k = from; k < to; k++) {
        const d = shared[k];
        const g = ((d / 3) | 0) * 3;
        if (fx * face[g] + fy * face[g + 1] + fz * face[g + 2] >= limit) {
          x += face[g] * weight[d];
          y += face[g + 1] * weight[d];
          z += face[g + 2] * weight[d];
        }
      }
    }
    const length = Math.sqrt(x * x + y * y + z * z);
    if (length > 0) {
      out[c * 3] = x / length;
      out[c * 3 + 1] = y / length;
      out[c * 3 + 2] = z / length;
    }
  }
  return out;
}
