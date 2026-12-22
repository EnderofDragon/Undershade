import {
  BufferGeometry,
  CanvasTexture,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  MeshBasicMaterial,
  DoubleSide,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  Vector2,
} from 'three';

const COLOUR = 0x8fd8ff;

function label(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#12202b';
  g.font = 'bold 54px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('FRONT', 128, 34);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A ring around the model on its base plane, with a draggable arrow towards the front. */
export class FrontMarker {
  readonly group = new Group();
  /** Larger than the arrow, so that it is easy to grab. */
  readonly handle: Mesh;
  private readonly ring: Line;
  private readonly arrow = new Group();

  constructor() {
    const circle = Array.from({ length: 129 }, (_, i) => {
      const a = (i / 128) * 2 * Math.PI;
      return new Vector2(Math.cos(a), Math.sin(a));
    });
    this.ring = new Line(
      new BufferGeometry().setFromPoints(circle),
      new LineBasicMaterial({ color: COLOUR }),
    );
    // Drawn pointing towards -Y, the front, with its tail at the origin.
    const outline = [[-0.3, 0], [0.3, 0], [0.3, -0.24], [0.5, -0.24], [0, -0.62], [-0.5, -0.24], [-0.3, -0.24]];
    const shape = new Mesh(
      new ShapeGeometry(new Shape(outline.map(([x, y]) => new Vector2(x, y)))),
      new MeshBasicMaterial({ color: COLOUR, side: DoubleSide }),
    );
    const text = new Mesh(
      new PlaneGeometry(0.56, 0.14).translate(0, -0.13, 0.004),
      new MeshBasicMaterial({ map: label(), transparent: true }),
    );
    this.handle = new Mesh(
      new PlaneGeometry(1.2, 0.9).translate(0, -0.35, 0),
      new MeshBasicMaterial({ side: DoubleSide, colorWrite: false, depthWrite: false }),
    );
    this.arrow.add(shape, text, this.handle);
    this.group.add(this.ring, this.arrow);
    this.group.visible = false;
  }

  /** `angle` is in radians anticlockwise from -Y, seen from above. */
  place(angle: number, height: number, ringRadius: number, modelRadius: number): void {
    this.group.position.z = height;
    this.group.rotation.z = angle;
    this.ring.scale.set(ringRadius, ringRadius, 1);
    this.arrow.position.y = -ringRadius;
    this.arrow.scale.setScalar(modelRadius * 0.45);
  }
}
