import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  Plane,
  Quaternion,
  Raycaster,
  Scene,
  Sphere,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createArrow, placeArrow } from './arrow';
import { FlatPatchFinder } from './flat-patch';
import { FrontMarker } from './front-marker';
import { measureExtents, modelArea, viewCamera, VIEWS, type Extents, type Rect, type ViewName } from './gallery';
import { lightDirection, type Light } from './lighting';
import { PrimerLighting } from './primer';

const BACKGROUND = '#5d6b7a';
/** The gallery sheet: A4 landscape at 300 dots per inch. */
const SHEET = { width: 3508, height: 2480, margin: 70, label: 130 };
/** Height of the gallery's labels on screen, in pixels. */
const SCREEN_LABEL = 30;

const UP = new Vector3(0, 0, 1);
/** From the model towards the camera, when the front faces -Y. */
const START_DIRECTION = new Vector3(0.45, -1, 0.35).normalize();
/** A press that moves further than this, in pixels, is a drag and not a click. */
const CLICK_DISTANCE = 4;

/** Tips and turns are named as seen when facing the model's front. */
export type Turn = 'forward' | 'back' | 'left' | 'right' | 'spin-left' | 'spin-right';

/** What a click on the model sets. */
export type Picking = 'base' | 'centre' | null;

/** The angle of a horizontal direction, in radians anticlockwise from -Y. */
const headingOf = (x: number, y: number) => Math.atan2(x, -y);

/** Copies the canvas at once, so it may be redrawn straight after the call. */
export async function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!png) throw new Error('The browser could not create the picture.');
  return png;
}

export class Viewer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(35, 1, 0.1, 1000);
  private readonly controls: OrbitControls;
  private readonly primer: PrimerLighting;
  private readonly arrow = createArrow();
  private readonly marker = new FrontMarker();
  private readonly raycaster = new Raycaster();
  private lights: readonly Light[] = [];
  /** Turns the model from the file's coordinates to standing upright, Z up. */
  private readonly orientation = new Quaternion();
  /** Where the front is, in radians anticlockwise from -Y. Lights are measured from it. */
  private front = 0;
  /**
   * The point, in the centred model's own coordinates, that stands on the vertical axis.
   * The light arrow, front ring and orbiting all use that axis. Shading does not depend on it.
   */
  private readonly pivot = new Vector3();
  private lowest = 0;
  /** Distance from the middle of the view to the furthest part of the model. */
  private span = 1;
  private reach = 1;
  private patches: FlatPatchFinder | null = null;
  private pressed: { x: number; y: number } | null = null;
  /** The front's angle minus the pointer's while the arrow is dragged. */
  private grab: number | null = null;
  /** The page element that the gallery fills, or null for the single view. */
  private galleryFrame: HTMLElement | null = null;
  private extents: Extents | null = null;
  picking: Picking = null;
  onPickingChange: (picking: Picking) => void = () => {};
  private mesh: Mesh | null = null;
  private readonly centre = new Vector3();
  private readonly half = new Vector3(1, 1, 1);
  private radius = 1;
  private frame = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.primer = new PrimerLighting(this.renderer);
    this.scene.background = new Color(BACKGROUND);
    this.camera.up.copy(UP);
    this.arrow.visible = false;
    this.scene.add(this.arrow, this.marker.group);

    // Before the orbit controls, so that dragging the front arrow does not also orbit.
    canvas.addEventListener('pointerdown', this.pointerDown, { capture: true });
    canvas.addEventListener('pointermove', this.pointerMove, { capture: true });
    canvas.addEventListener('pointerup', this.pointerUp, { capture: true });
    canvas.addEventListener('pointercancel', this.pointerCancel, { capture: true });

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enabled = false;
    this.controls.addEventListener('change', this.requestRender);
    canvas.addEventListener('webglcontextrestored', () => {
      this.primer.invalidate();
      this.requestRender();
    });
    new ResizeObserver(this.resize).observe(canvas);
    this.resize();
  }

  /** Positions are moved in place so that the model is centred on the origin. */
  setModel(positions: Float32Array, normals: Float32Array): void {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(normals, 3));
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const { x, y, z } = box.getCenter(this.centre);
    box.getSize(this.half).multiplyScalar(0.5);
    this.radius = this.half.length() || 1;
    geometry.boundingSphere = new Sphere(new Vector3(), this.radius);
    geometry.boundingBox = null;
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] -= x;
      positions[i + 1] -= y;
      positions[i + 2] -= z;
    }

    if (this.mesh) {
      this.scene.remove(this.mesh);
      this.mesh.geometry.dispose();
    }
    this.mesh = new Mesh(geometry, this.primer.material);
    this.scene.add(this.mesh);
    this.primer.setGeometry(geometry, this.half);
    this.patches = null;
    this.setPicking(null);
    this.orientation.identity();
    this.pivot.set(0, 0, 0);
    this.front = 0;
    this.orientationChanged();
    this.controls.enabled = !this.inGallery;
    this.controls.minDistance = this.radius * 0.05;
    this.controls.maxDistance = this.radius * 30;
    this.resetView();
  }

  setLights(lights: readonly Light[]): void {
    this.lights = lights;
    this.updateLights();
  }

  /** Rotates the model where it stands. The front arrow and the light stay put. */
  turn(turn: Turn, degrees: number): void {
    const front = this.frontDirection();
    const right = front.clone().cross(UP).negate();
    const [axis, sign] = {
      forward: [right, 1],
      back: [right, -1],
      left: [front, 1],
      right: [front, -1],
      'spin-left': [UP, -1],
      'spin-right': [UP, 1],
    }[turn] as [Vector3, number];
    const step = new Quaternion().setFromAxisAngle(axis, (sign * degrees * Math.PI) / 180);
    this.orientation.premultiply(step).normalize();
    this.orientationChanged();
  }

  /** Puts back the file's own orientation and centre, with the front facing -Y. */
  resetOrientation(): void {
    this.setPicking(null);
    this.orientation.identity();
    this.pivot.set(0, 0, 0);
    this.front = 0;
    this.orientationChanged();
    this.resetView();
  }

  useViewAsFront(): void {
    const from = this.camera.position.clone().sub(this.controls.target);
    this.setFront(headingOf(from.x, from.y));
  }

  /** Chooses what the next click on the model sets, or null for nothing. */
  setPicking(picking: Picking): void {
    if (picking === this.picking) return;
    this.picking = picking;
    this.canvas.style.cursor = picking ? 'crosshair' : '';
    this.onPickingChange(picking);
  }

  /** The brightness, from 0 to 1, of surfaces that no light reaches. */
  setMinimumBrightness(value: number): void {
    this.primer.setMinimum(value);
    this.requestRender();
  }

  /** The number of distinct shades, or 0 for a smooth gradient. */
  setBands(count: number): void {
    this.primer.setBands(count);
    this.requestRender();
  }

  /** The current view as a PNG, without the light and front arrows. */
  async savePng(): Promise<Blob> {
    const png = this.withoutArrows(() => {
      this.render();
      return canvasToPng(this.canvas);
    });
    this.render(); // before the browser shows the picture without arrows
    return png;
  }

  get inGallery(): boolean {
    return this.galleryFrame !== null;
  }

  /** Shows all five views inside the given element, or the single view for null. */
  setGallery(frame: HTMLElement | null): void {
    this.setPicking(null);
    this.galleryFrame = frame;
    this.controls.enabled = !frame && Boolean(this.mesh);
    this.requestRender();
  }

  /** The gallery as a labelled sheet. */
  drawSheet(): HTMLCanvasElement {
    const { width, height, margin, label } = SHEET;
    const sheet = document.createElement('canvas');
    Object.assign(sheet, { width, height });
    const g = sheet.getContext('2d')!;
    g.fillStyle = BACKGROUND;
    g.fillRect(0, 0, width, height);
    g.fillStyle = '#ffffff';
    g.font = '600 64px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const inside = { x: margin, y: margin, width: width - 2 * margin, height: height - 2 * margin };
    this.primer.update();
    this.withoutArrows(() => {
      for (const view of VIEWS) {
        const cell = modelArea(view, inside, label);
        const area = { ...cell, width: Math.round(cell.width), height: Math.round(cell.height) };
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(area.width, area.height, false);
        this.renderer.setScissorTest(false);
        this.renderer.setViewport(0, 0, area.width, area.height);
        this.renderer.render(this.scene, this.galleryCamera(view.name, area));
        g.drawImage(this.canvas, Math.round(area.x), Math.round(area.y));
        g.fillText(view.name, area.x + area.width / 2, area.y - label / 2);
      }
    });
    this.resize(); // back to the screen's size and picture
    return sheet;
  }
  resetView(): void {
    this.lookFrom(START_DIRECTION.clone().applyAxisAngle(UP, this.front));
  }

  /** Shows the whole model from the given direction. */
  private lookFrom(direction: Vector3): void {
    // Fit the model and light arrow in the narrower of the two fields of view.
    const vertical = (this.camera.fov * Math.PI) / 360;
    const horizontal = Math.atan(Math.tan(vertical) * this.camera.aspect);
    const distance = (this.span * 1.25) / Math.sin(Math.min(vertical, horizontal));
    this.controls.target.set(0, 0, 0);
    this.camera.position.copy(direction).multiplyScalar(distance);
    this.controls.update();
    this.requestRender();
  }

  /** Where a point given in the STL file's coordinates stands once the model is turned. */
  stand(x: number, y: number, z: number): Vector3 {
    return new Vector3(x, y, z).sub(this.centre).applyQuaternion(this.orientation).add(this.offset());
  }

  /** Where a point given in the STL file's coordinates appears, in page pixels. */
  project(x: number, y: number, z: number): { x: number; y: number } {
    return this.toPage(this.stand(x, y, z));
  }

  /** Where the tip of the front arrow appears, in page pixels. */
  projectFront(): { x: number; y: number } {
    return this.toPage(this.marker.handle.localToWorld(new Vector3(0, -0.5, 0)));
  }

  /** Where a point given in the STL file's coordinates appears in a gallery view. */
  projectGallery(name: ViewName, x: number, y: number, z: number): { x: number; y: number } {
    const area = this.screenArea(VIEWS.find((view) => view.name === name)!);
    const p = this.stand(x, y, z).project(this.galleryCamera(name, area));
    return { x: area.x + ((p.x + 1) / 2) * area.width, y: area.y + ((1 - p.y) / 2) * area.height };
  }

  private toPage(point: Vector3): { x: number; y: number } {
    this.camera.updateMatrixWorld();
    const p = point.project(this.camera);
    return {
      x: ((p.x + 1) / 2) * this.canvas.clientWidth,
      y: ((1 - p.y) / 2) * this.canvas.clientHeight,
    };
  }

  render(): void {
    this.primer.update();
    if (this.galleryFrame && this.mesh) {
      this.renderGallery();
      return;
    }
    this.renderer.setScissorTest(false);
    this.renderer.setViewport(0, 0, this.canvas.clientWidth || 1, this.canvas.clientHeight || 1);
    // Tight depth limits around the model avoid flickering surfaces.
    const distance = this.camera.position.length();
    const reach = this.span * 1.8; // the arrows extend beyond the model
    this.camera.near = Math.max(distance - reach, this.radius * 0.002);
    this.camera.far = distance + reach;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  private renderGallery(): void {
    const height = this.canvas.clientHeight;
    this.withoutArrows(() => {
      this.renderer.setScissorTest(false);
      this.renderer.setClearColor(BACKGROUND);
      this.renderer.clear();
      this.renderer.setScissorTest(true);
      for (const view of VIEWS) {
        const area = this.screenArea(view);
        const box = [area.x, height - area.y - area.height, area.width, area.height] as const;
        this.renderer.setViewport(...box);
        this.renderer.setScissor(...box);
        this.renderer.render(this.scene, this.galleryCamera(view.name, area));
      }
    });
  }

  private screenArea(view: (typeof VIEWS)[number]): Rect {
    return modelArea(view, this.galleryFrame!.getBoundingClientRect(), SCREEN_LABEL);
  }

  private galleryCamera(name: ViewName, area: Rect) {
    this.extents ??= measureExtents(
      this.mesh!.geometry.getAttribute('position').array,
      new Matrix4().makeRotationFromQuaternion(this.orientation).elements,
      this.offset(),
      this.front,
    );
    return viewCamera(name, this.front, this.extents, area);
  }

  private withoutArrows<T>(draw: () => T): T {
    const helpers = [this.arrow, this.marker.group];
    const shown = helpers.map((helper) => helper.visible);
    try {
      for (const helper of helpers) helper.visible = false;
      return draw();
    } finally {
      helpers.forEach((helper, i) => (helper.visible = shown[i]));
    }
  }

  /** Moves the model sideways so that its pivot stands on the vertical axis. */
  private offset(): Vector3 {
    return this.pivot.clone().applyQuaternion(this.orientation).negate().setZ(0);
  }

  private frontDirection(): Vector3 {
    return new Vector3(Math.sin(this.front), -Math.cos(this.front), 0);
  }

  private setFront(angle: number): void {
    this.front = angle;
    this.extents = null;
    this.placeMarker();
    this.updateLights();
  }

  private orientationChanged(): void {
    if (!this.mesh) return;
    this.extents = null;
    this.mesh.quaternion.copy(this.orientation);
    const offset = this.offset();
    this.mesh.position.copy(offset);
    // Find the height of the base plane and how far the model extends.
    const m = this.mesh.matrix.makeRotationFromQuaternion(this.orientation).elements;
    const p = this.mesh.geometry.getAttribute('position').array;
    let lowest = Infinity;
    let highest = -Infinity;
    let span = 0;
    for (let i = 0; i < p.length; i += 3) {
      const x = m[0] * p[i] + m[4] * p[i + 1] + m[8] * p[i + 2] + offset.x;
      const y = m[1] * p[i] + m[5] * p[i + 1] + m[9] * p[i + 2] + offset.y;
      const z = m[2] * p[i] + m[6] * p[i + 1] + m[10] * p[i + 2];
      if (z < lowest) lowest = z;
      if (z > highest) highest = z;
      const r = x * x + y * y + z * z;
      if (r > span) span = r;
    }
    this.lowest = lowest;
    this.span = Math.max(this.radius, Math.sqrt(span));
    // The ring goes around the model's foot only, ignoring anything held out above it.
    const foot = lowest + (highest - lowest) * 0.1;
    let reach = 0;
    for (let i = 0; i < p.length; i += 3) {
      if (m[2] * p[i] + m[6] * p[i + 1] + m[10] * p[i + 2] > foot) continue;
      const x = m[0] * p[i] + m[4] * p[i + 1] + m[8] * p[i + 2] + offset.x;
      const y = m[1] * p[i] + m[5] * p[i + 1] + m[9] * p[i + 2] + offset.y;
      const r = x * x + y * y;
      if (r > reach) reach = r;
    }
    this.reach = Math.max(Math.sqrt(reach), this.radius * 0.3);
    this.placeMarker();
    this.updateLights();
  }

  private placeMarker(): void {
    this.marker.group.visible = Boolean(this.mesh);
    this.marker.place(this.front, this.lowest, this.reach + this.radius * 0.06, this.radius);
    this.requestRender();
  }

  private updateLights(): void {
    const toModel = this.orientation.clone().invert();
    const directions = this.lights.map((light) =>
      new Vector3(...lightDirection(light)).applyAxisAngle(UP, this.front),
    );
    const inModel = directions.map((d) => d.clone().applyQuaternion(toModel));
    this.primer.setLights(inModel);
    this.arrow.visible = Boolean(this.mesh && directions.length);
    if (directions.length) {
      const { x, y, z } = inModel[0];
      const edge =
        Math.abs(x) * this.half.x + Math.abs(y) * this.half.y + Math.abs(z) * this.half.z +
        directions[0].dot(this.offset());
      placeArrow(this.arrow, directions[0], edge, this.radius);
    }
    this.requestRender();
  }

  private aim(event: PointerEvent): void {
    const box = this.canvas.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * 2 - 1;
    const y = 1 - ((event.clientY - box.top) / box.height) * 2;
    this.scene.updateMatrixWorld();
    this.raycaster.setFromCamera(new Vector2(x, y), this.camera);
  }

  /** The pointer's angle around the model on the base plane, or null if it misses the plane. */
  private pointerHeading(event: PointerEvent): number | null {
    this.aim(event);
    const plane = new Plane(UP, -this.lowest);
    const point = this.raycaster.ray.intersectPlane(plane, new Vector3());
    return point && headingOf(point.x, point.y);
  }

  private overFrontArrow(event: PointerEvent, checkModel: boolean): boolean {
    if (!this.mesh || this.picking || this.inGallery) return false;
    this.aim(event);
    const [arrow] = this.raycaster.intersectObject(this.marker.handle);
    if (!arrow || !checkModel) return Boolean(arrow);
    const [model] = this.raycaster.intersectObject(this.mesh);
    return !model || model.distance > arrow.distance;
  }

  private readonly pointerDown = (event: PointerEvent): void => {
    this.pressed = event.button === 0 && event.isPrimary ? { x: event.clientX, y: event.clientY } : null;
    if (!this.pressed || !this.overFrontArrow(event, true)) return;
    const heading = this.pointerHeading(event);
    if (heading === null) return;
    this.grab = this.front - heading;
    this.canvas.setPointerCapture(event.pointerId);
    this.canvas.style.cursor = 'grabbing';
    event.stopImmediatePropagation();
  };

  private readonly pointerMove = (event: PointerEvent): void => {
    if (this.grab !== null) {
      const heading = this.pointerHeading(event);
      if (heading !== null) this.setFront(heading + this.grab);
      event.stopImmediatePropagation();
    } else if (event.buttons === 0 && !this.picking) {
      this.canvas.style.cursor = this.overFrontArrow(event, false) ? 'grab' : '';
    }
  };

  private readonly pointerUp = (event: PointerEvent): void => {
    if (this.grab !== null) {
      this.pointerCancel();
      event.stopImmediatePropagation();
      return;
    }
    const from = this.pressed;
    this.pressed = null;
    if (!from || !this.picking) return;
    if (Math.hypot(event.clientX - from.x, event.clientY - from.y) > CLICK_DISTANCE) return;
    if (this.picking === 'base') this.setBaseAt(event);
    else this.setCentreAt(event);
  };

  private readonly pointerCancel = (): void => {
    this.grab = null;
    this.pressed = null;
    this.canvas.style.cursor = this.picking ? 'crosshair' : '';
  };

  private setBaseAt(event: PointerEvent): void {
    if (!this.mesh) return;
    this.aim(event);
    const [hit] = this.raycaster.intersectObject(this.mesh);
    if (hit?.faceIndex == null) return; // missed: let the user try again
    const positions = this.mesh.geometry.getAttribute('position').array as Float32Array;
    this.patches ??= new FlatPatchFinder(positions);
    const patch = this.patches.find(hit.faceIndex);
    const normal = new Vector3(...patch.normal);
    normal.applyQuaternion(this.orientation);
    // Use the side that was clicked, even if the file has it inside out.
    if (normal.dot(this.raycaster.ray.direction) > 0) normal.negate();
    const level = new Quaternion().setFromUnitVectors(normal, UP.clone().negate());
    this.orientation.premultiply(level).normalize();
    this.pivot.set(...patch.centre);
    this.setPicking(null);
    this.orientationChanged();
    this.resetView();
  }

  private setCentreAt(event: PointerEvent): void {
    if (!this.mesh) return;
    this.aim(event);
    const hits = this.raycaster.intersectObject(this.mesh);
    if (!hits.length) return; // missed: let the user try again
    // Aim for the middle of the part that was clicked, not its surface: halfway to where
    // the line of sight comes out again.
    const { direction } = this.raycaster.ray;
    const exit = hits.find(
      ({ face }) => face && face.normal.clone().applyQuaternion(this.orientation).dot(direction) > 0,
    );
    const middle = hits[0].point.clone().lerp((exit ?? hits[0]).point, 0.5);
    this.pivot.copy(this.mesh.worldToLocal(middle));
    const from = this.camera.position.clone().sub(this.controls.target).normalize();
    this.setPicking(null);
    this.orientationChanged();
    this.lookFrom(from);
  }

  private readonly requestRender = (): void => {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  };

  private readonly resize = (): void => {
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.render(); // at once, because resizing clears the canvas
  };
}
