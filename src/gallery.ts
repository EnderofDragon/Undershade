import { OrthographicCamera, Vector3 } from 'three';

const UP = new Vector3(0, 0, 1);

/**
 * The gallery's views and where each sits, as fractions of the sheet.
 * Left and right are as seen when facing the front, like the light's direction.
 */
export const VIEWS = [
  { name: 'Left', x: 0, y: 0 },
  { name: 'Front', x: 1 / 3, y: 0 },
  { name: 'Right', x: 2 / 3, y: 0 },
  { name: 'Back', x: 1 / 6, y: 1 / 2 },
  { name: 'Top', x: 1 / 2, y: 1 / 2 },
] as const;
export type ViewName = (typeof VIEWS)[number]['name'];
export const CELL = { width: 1 / 3, height: 1 / 2 };

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How far the model reaches from its vertical axis and middle height, seen from its front. */
export interface Extents {
  side: number;
  depth: number;
  height: number;
  /** The height of the model's middle. */
  middle: number;
}

/** The part of a view's cell that shows the model, below its label. */
export function modelArea(view: (typeof VIEWS)[number], sheet: Rect, label: number): Rect {
  const gap = label * 0.3;
  return {
    x: sheet.x + view.x * sheet.width + gap,
    y: sheet.y + view.y * sheet.height + label,
    width: Math.max(1, CELL.width * sheet.width - 2 * gap),
    height: Math.max(1, CELL.height * sheet.height - label - gap),
  };
}

export function measureExtents(
  positions: ArrayLike<number>,
  rotation: readonly number[],
  offset: Vector3,
  front: number,
): Extents {
  const m = rotation;
  const [sin, cos] = [Math.sin(front), Math.cos(front)];
  let side = 0;
  let depth = 0;
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const [px, py, pz] = [positions[i], positions[i + 1], positions[i + 2]];
    const x = m[0] * px + m[4] * py + m[8] * pz + offset.x;
    const y = m[1] * px + m[5] * py + m[9] * pz + offset.y;
    const z = m[2] * px + m[6] * py + m[10] * pz;
    const s = Math.abs(x * cos + y * sin);
    const d = Math.abs(x * sin - y * cos);
    if (s > side) side = s;
    if (d > depth) depth = d;
    if (z < low) low = z;
    if (z > high) high = z;
  }
  return { side, depth, height: (high - low) / 2, middle: (high + low) / 2 };
}

/** A camera for one view. Every view uses the same scale, so that sizes can be compared. */
export function viewCamera(name: ViewName, front: number, extents: Extents, area: Rect): OrthographicCamera {
  const { side, depth, height, middle } = extents;
  const perPixel =
    1.04 *
    Math.max(
      (2 * Math.max(side, depth)) / area.width,
      (2 * Math.max(height, depth)) / area.height,
      1e-9,
    );
  const halfWidth = (area.width * perPixel) / 2;
  const halfHeight = (area.height * perPixel) / 2;
  const reach = 1.1 * Math.hypot(side, depth, height) || 1;
  const camera = new OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, 0, 2 * reach);

  const toFront = new Vector3(Math.sin(front), -Math.cos(front), 0);
  const toRight = new Vector3(Math.cos(front), Math.sin(front), 0);
  const from = {
    Front: toFront,
    Back: toFront.clone().negate(),
    Right: toRight,
    Left: toRight.clone().negate(),
    Top: UP,
  }[name];
  // Seen from above, the front is at the bottom of the picture.
  camera.up.copy(name === 'Top' ? toFront.clone().negate() : UP);
  camera.position.copy(from).multiplyScalar(reach).add(new Vector3(0, 0, middle));
  camera.lookAt(0, 0, middle);
  camera.updateMatrixWorld();
  return camera;
}
