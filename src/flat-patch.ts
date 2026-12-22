import { groupCorners, weldCorners, type CornerGroups } from './normals';

/** Triangles within this angle of the patch count as part of the same flat area. */
const TOLERANCE_DEGREES = 2;

export interface FlatPatch {
  /** Unit normal of the whole patch, weighted by area. */
  normal: [number, number, number];
  triangles: number[];
  /** The middle of the patch, weighted by area. */
  centre: [number, number, number];
}

/** Finds the flat area around a triangle. Reuse one instance: preparing it takes a moment. */
export class FlatPatchFinder {
  private readonly ids: Uint32Array;
  private readonly groups: CornerGroups;

  constructor(private readonly positions: Float32Array) {
    const { ids, count } = weldCorners(positions);
    this.ids = ids;
    this.groups = groupCorners(ids, count);
  }

  find(triangle: number): FlatPatch {
    // A tiny triangle's own direction can be imprecise, so refine it with its neighbours'.
    const first = this.grow(triangle, this.areaNormal(triangle));
    return this.grow(triangle, first.normal);
  }

  private grow(seed: number, direction: readonly number[]): FlatPatch {
    const limit = Math.cos((TOLERANCE_DEGREES * Math.PI) / 180);
    const size = Math.hypot(...direction) || 1;
    const [dx, dy, dz] = direction.map((v) => v / size);
    const seen = new Set([seed]);
    const triangles = [seed];
    const sum = this.areaNormal(seed);
    const { start, corners } = this.groups;

    for (let i = 0; i < triangles.length; i++) {
      for (let k = 0; k < 3; k++) {
        const id = this.ids[triangles[i] * 3 + k];
        for (let c = start[id]; c < start[id + 1]; c++) {
          const next = Math.floor(corners[c] / 3);
          if (seen.has(next)) continue;
          seen.add(next);
          const n = this.areaNormal(next);
          const area = Math.hypot(...n);
          if (area > 0 && n[0] * dx + n[1] * dy + n[2] * dz >= limit * area) {
            triangles.push(next);
            for (let a = 0; a < 3; a++) sum[a] += n[a];
          }
        }
      }
    }
    const length = Math.hypot(...sum) || 1;
    const normal: [number, number, number] = [sum[0] / length, sum[1] / length, sum[2] / length];
    return { normal, triangles, centre: this.centreOf(triangles) };
  }

  private centreOf(triangles: number[]): [number, number, number] {
    const centre: [number, number, number] = [0, 0, 0];
    let total = 0;
    for (const t of triangles) {
      const area = Math.hypot(...this.areaNormal(t));
      total += area;
      for (let k = 0; k < 9; k++) centre[k % 3] += (this.positions[t * 9 + k] * area) / 3;
    }
    return total > 0 ? (centre.map((v) => v / total) as [number, number, number]) : centre;
  }

  /** Normal of one triangle, with a length of twice its area. */
  private areaNormal(triangle: number): [number, number, number] {
    const p = this.positions;
    const o = triangle * 9;
    const ax = p[o + 3] - p[o];
    const ay = p[o + 4] - p[o + 1];
    const az = p[o + 5] - p[o + 2];
    const bx = p[o + 6] - p[o];
    const by = p[o + 7] - p[o + 1];
    const bz = p[o + 8] - p[o + 2];
    return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  }
}
