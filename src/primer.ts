import {
  BufferGeometry,
  DepthTexture,
  DoubleSide,
  LessEqualCompare,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

const SHADOW_MAP_SIZE = 4096;

const vertexShader = /* glsl */ `
  varying vec3 vPosition;
  varying vec3 vNormal;
  void main() {
    vPosition = position;
    vNormal = normal;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * Averages 3 × 3 shadow map samples to smooth shadow edges. Written out in full because
 * some graphics drivers do not reliably support reading textures inside a loop.
 */
const samples = [-1, 0, 1]
  .flatMap((x) => [-1, 0, 1].map((y) => `vec2(${x}, ${y})`))
  .map((offset) => `lit += texture(map, vec3(p.xy + ${offset} * pixel, p.z));`)
  .join('\n');

/** GLSL cannot loop over shadow maps, so each light gets its own lines. */
const fragmentShader = (lights: number) => {
  const each = (line: (i: number) => string) =>
    Array.from({ length: lights }, (_, i) => line(i)).join('\n');
  return /* glsl */ `
  uniform float minimum;
  uniform float bands; // 0 for a smooth gradient
  ${each((i) => `
  uniform vec3 direction${i};
  uniform float texel${i};
  uniform mat4 shadowMatrix${i};
  uniform sampler2DShadow shadowMap${i};`)}
  varying vec3 vPosition;
  varying vec3 vNormal;

  float brightness(vec3 normal, vec3 direction, float texel, mat4 matrix, sampler2DShadow map) {
    float facing = max(0.0, dot(normal, direction));
    // Start just off the surface, further at grazing angles, so it does not shadow itself.
    float slope = sqrt(max(0.0, 1.0 - facing * facing));
    vec3 from = vPosition + normal * texel * (0.5 + 2.5 * slope);
    vec3 p = (matrix * vec4(from, 1.0)).xyz;
    vec2 pixel = 1.0 / vec2(textureSize(map, 0));
    float lit = 0.0;
    ${samples}
    lit /= 9.0;
    // Bands need hard shadow edges: a soft edge would show as a thin line of in-between shades.
    return facing * (bands > 0.0 ? step(0.5, lit) : lit);
  }

  void main() {
    // Each side of a surface is lit separately, which also handles inside-out triangles.
    vec3 normal = normalize(gl_FrontFacing ? vNormal : -vNormal);
    float shade = 0.0;
    ${each((i) => `shade += brightness(normal, direction${i}, texel${i}, shadowMatrix${i}, shadowMap${i});`)}
    shade = min(shade, 1.0);
    if (bands > 0.0) {
      // Equal steps of brightness, shown as evenly spaced shades from black to white.
      // The small offset stops a flat surface exactly on a boundary from looking speckled.
      shade = min(floor(shade * bands + 0.001), bands - 1.0) / (bands - 1.0);
    }
    // Written straight to the screen: half as direct is displayed as 50% grey.
    gl_FragColor = vec4(vec3(mix(minimum, 1.0, shade)), 1.0);
  }
`;
};

interface Shadow {
  target: WebGLRenderTarget;
  matrix: Matrix4;
}

/**
 * Simulates spray primer. The shade depends only on the model and the lights:
 * shadow maps are drawn from the lights' viewpoint and reused while the camera moves.
 * Everything here uses the model's own coordinates, however the model is turned.
 */
export class PrimerLighting {
  readonly material = new ShaderMaterial({ side: DoubleSide, vertexShader });
  private readonly shadowScene = new Scene();
  private readonly shadowMaterial = new MeshBasicMaterial({ side: DoubleSide, colorWrite: false });
  private readonly camera = new OrthographicCamera();
  private readonly size: number;
  private shadows: Shadow[] = [];
  private directions: Vector3[] = [];
  private half = new Vector3(1, 1, 1);
  private stale = true;

  constructor(private readonly renderer: WebGLRenderer) {
    this.size = Math.min(SHADOW_MAP_SIZE, renderer.capabilities.maxTextureSize);
    this.camera.matrixAutoUpdate = false;
    this.material.uniforms.minimum = { value: 0 };
    this.material.uniforms.bands = { value: 0 };
  }

  /** The geometry must be centred on the origin; `half` is half its size on each axis. */
  setGeometry(geometry: BufferGeometry, half: Vector3): void {
    this.shadowScene.clear();
    this.shadowScene.add(new Mesh(geometry, this.shadowMaterial));
    this.half.copy(half);
    this.stale = true;
  }

  /** Unit vectors towards each light, in the model's own coordinates. */
  setLights(directions: Vector3[]): void {
    this.directions = directions;
    if (directions.length !== this.shadows.length) this.rebuild();
    this.stale = true;
  }

  setMinimum(value: number): void {
    this.material.uniforms.minimum.value = value;
  }

  /** The number of distinct shades, or 0 for a smooth gradient. */
  setBands(count: number): void {
    this.material.uniforms.bands.value = count;
  }

  invalidate(): void {
    this.stale = true;
  }

  /** Redraws the shadow maps, but only if the model or a light has changed. */
  update(): void {
    if (!this.stale) return;
    this.stale = false;
    this.directions.forEach((direction, i) => this.drawShadow(i, direction));
    this.renderer.setRenderTarget(null);
  }

  private rebuild(): void {
    for (const { target } of this.shadows) target.dispose();
    this.shadows = this.directions.map((_, i) => {
      const depthTexture = new DepthTexture(this.size, this.size, UnsignedIntType);
      depthTexture.compareFunction = LessEqualCompare;
      depthTexture.minFilter = depthTexture.magFilter = LinearFilter;
      const target = new WebGLRenderTarget(this.size, this.size, {
        depthTexture,
        format: RedFormat,
        generateMipmaps: false,
      });
      const matrix = new Matrix4();
      Object.assign(this.material.uniforms, {
        [`direction${i}`]: { value: new Vector3() },
        [`texel${i}`]: { value: 0 },
        [`shadowMatrix${i}`]: { value: matrix },
        [`shadowMap${i}`]: { value: depthTexture },
      });
      return { target, matrix };
    });
    this.material.fragmentShader = fragmentShader(this.directions.length);
    this.material.needsUpdate = true;
  }

  private drawShadow(i: number, direction: Vector3): void {
    const { target, matrix } = this.shadows[i];
    // Fit the light's view tightly around the model to use the map's full resolution.
    const side = Math.abs(direction.z) > 0.99 ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1);
    const x = side.cross(direction).normalize();
    const y = direction.clone().cross(x);
    const extent = (axis: Vector3) =>
      Math.abs(axis.x) * this.half.x + Math.abs(axis.y) * this.half.y + Math.abs(axis.z) * this.half.z;
    const padding = 1 + 8 / this.size;
    const width = (extent(x) || 1e-6) * padding;
    const height = (extent(y) || 1e-6) * padding;
    const texel = (2 * Math.max(width, height)) / this.size;
    const depth = extent(direction) + 4 * texel;

    const camera = this.camera;
    camera.left = -width;
    camera.right = width;
    camera.top = height;
    camera.bottom = -height;
    camera.near = 0;
    camera.far = 2 * depth;
    camera.updateProjectionMatrix();
    camera.matrix.makeBasis(x, y, direction).setPosition(direction.clone().multiplyScalar(depth));
    camera.updateMatrixWorld(true);

    this.renderer.setRenderTarget(target);
    this.renderer.clear();
    this.renderer.render(this.shadowScene, camera);

    matrix
      .makeScale(0.5, 0.5, 0.5)
      .setPosition(0.5, 0.5, 0.5)
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
    this.material.uniforms[`direction${i}`].value.copy(direction);
    this.material.uniforms[`texel${i}`].value = texel;
  }
}
