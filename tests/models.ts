/** Test models, as 9 numbers per triangle. */
export function box(sx = 20, sy = 10, sz = 30): number[] {
  const p = (i: number) => [i & 1 ? sx : 0, i & 2 ? sy : 0, i & 4 ? sz : 0];
  const quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
  return quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap(p));
}

/** A sphere with optional ripples; 4 × rings² − 4 × rings triangles. */
export function sphere(rings: number, radius = 20, ripple = 0): Float32Array {
  const segments = rings * 2;
  const out = new Float32Array((2 * segments * rings - 2 * segments) * 9);
  let o = 0;
  const put = (i: number, j: number) => {
    const t = (i / rings) * Math.PI;
    const a = ((j % segments) / segments) * 2 * Math.PI;
    const pole = i === 0 || i === rings;
    const s = pole ? 0 : Math.sin(t);
    const r = radius * (1 + ripple * Math.sin(9 * t) * (pole ? 0 : Math.sin(12 * a)));
    out[o++] = r * s * Math.cos(a) + 0; // + 0 avoids -0, which toExponential loses
    out[o++] = r * s * Math.sin(a) + 0;
    out[o++] = r * Math.cos(t) + 0;
  };
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      if (i > 0) { put(i, j); put(i + 1, j); put(i, j + 1); }
      if (i < rings - 1) { put(i, j + 1); put(i + 1, j); put(i + 1, j + 1); }
    }
  }
  return out;
}

export function binaryStl(positions: ArrayLike<number>, header = 'test'): ArrayBuffer {
  const count = positions.length / 9;
  const buffer = new ArrayBuffer(84 + count * 50);
  new Uint8Array(buffer).set(new TextEncoder().encode(header).subarray(0, 80));
  const view = new DataView(buffer);
  view.setUint32(80, count, true);
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < 9; k++) view.setFloat32(96 + t * 50 + k * 4, positions[t * 9 + k], true);
  }
  return buffer;
}

export function asciiStl(positions: ArrayLike<number>, name = 'test'): string {
  const lines = [`solid ${name}`];
  for (let t = 0; t < positions.length; t += 9) {
    lines.push('facet normal 0 0 0', 'outer loop');
    for (let k = 0; k < 9; k += 3) {
      const xyz = [0, 1, 2].map((a) => Math.fround(positions[t + k + a]).toExponential(8));
      lines.push(`vertex ${xyz.join(' ')}`);
    }
    lines.push('endloop', 'endfacet');
  }
  lines.push(`endsolid ${name}`);
  return lines.join('\n');
}

/**
 * A box on a base divided into uneven triangles, tilted so that the base faces the
 * starting view. The base's triangles come first.
 */
export function tiltedStand() {
  const cells = 6;
  const size = 30;
  const at = (i: number) => size * (i / cells) ** 1.5 - size / 2;
  const base: number[] = [];
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const [x0, x1, y0, y1] = [at(i), at(i + 1), at(j), at(j + 1)];
      base.push(x0, y0, 0, x1, y1, 0, x1, y0, 0, x0, y0, 0, x0, y1, 0, x1, y1, 0); // faces down
    }
  }
  const body = box(12, 8, 25).map((v, i) => v - [6, 4, -0.5][i % 3]);
  // Tip back 70° around X, then 20° around Y.
  const [a, b] = [(-70 * Math.PI) / 180, (20 * Math.PI) / 180];
  const turn = ([x, y, z]: number[]) => {
    const [y1, z1] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
    return [x * Math.cos(b) + z1 * Math.sin(b), y1, -x * Math.sin(b) + z1 * Math.cos(b)];
  };
  const upright = [...base, ...body];
  const positions = new Float32Array(upright.length);
  for (let i = 0; i < upright.length; i += 3) positions.set(turn(upright.slice(i, i + 3)), i);
  return { positions, baseTriangles: base.length / 9, down: turn([0, 0, -1]), turn };
}
