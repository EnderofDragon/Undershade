import { ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three';

/** An arrow pointing the way the light travels. Its tip is at the group's origin. */
export function createArrow(): Group {
  const material = new MeshBasicMaterial({ color: 0xffd166 });
  const head = new Mesh(new ConeGeometry(0.16, 0.4, 24).rotateX(Math.PI).translate(0, 0.2, 0), material);
  const shaft = new Mesh(new CylinderGeometry(0.05, 0.05, 0.6, 16).translate(0, 0.7, 0), material);
  return new Group().add(head, shaft);
}

/** Places the arrow just beyond `edge`, on the side the light comes from. */
export function placeArrow(arrow: Group, direction: Vector3, edge: number, radius: number): void {
  arrow.position.copy(direction).multiplyScalar(edge + radius * 0.05);
  arrow.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), direction);
  arrow.scale.setScalar(radius * 0.25);
}
