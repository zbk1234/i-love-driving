import * as THREE from 'three';
import { PENDANT } from '../config.js';

export function createPendant(scene, mirror) {
  scene.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(scene);
  const height = bounds.max.y - bounds.min.y;
  const tipBounds = new THREE.Box3();
  const vertex = new THREE.Vector3();
  scene.traverse((object) => {
    if (!object.isMesh) return;
    const positions = object.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      vertex.fromBufferAttribute(positions, i).applyMatrix4(object.matrixWorld);
      if (vertex.y >= bounds.max.y - height * 0.02) tipBounds.expandByPoint(vertex);
    }
    object.receiveShadow = true;
    object.material.metalness = 0.08;
  });
  const tip = tipBounds.getCenter(new THREE.Vector3()).setY(bounds.max.y);
  scene.position.sub(tip);
  const model = new THREE.Group();
  model.name = 'hulu-model';
  model.scale.setScalar(PENDANT.H / height);
  model.rotation.y = PENDANT.YAW;
  model.add(scene);

  const pivot = new THREE.Group();
  pivot.name = 'hulu-swing';
  pivot.add(model);
  const group = new THREE.Group();
  group.name = 'rearview-pendant';
  mirror.geometry.computeBoundingBox();
  const mirrorBounds = mirror.geometry.boundingBox;
  group.position.set(
    (mirrorBounds.min.x + mirrorBounds.max.x) / 2,
    mirrorBounds.max.y - PENDANT.INSET,
    mirrorBounds.min.z - PENDANT.SETBACK,
  );
  group.add(pivot);

  const down = new THREE.Vector3(0, -1, 0);
  const direction = down.clone();
  const velocity = new THREE.Vector3();
  const acceleration = new THREE.Vector3();
  const force = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const inverse = new THREE.Quaternion();
  const length = PENDANT.H * 0.75;
  const cosLimit = Math.cos(PENDANT.MAX_ANGLE);
  const sinLimit = Math.sin(PENDANT.MAX_ANGLE);

  function update(dt, { accel = 0, latAcc = 0, speed = 0 } = {}, carQuaternion = group.parent?.quaternion) {
    if (dt <= 0) return;
    if (carQuaternion) inverse.copy(carQuaternion).invert();
    else inverse.identity();
    const steps = Math.ceil(dt * 240);
    const step = dt / steps;
    const blend = 1 - Math.exp(-step / PENDANT.RESPONSE);
    const gain = PENDANT.INERTIA_GAIN * (1 + PENDANT.SPEED_GAIN * THREE.MathUtils.clamp(speed / 30, 0, 1));
    for (let i = 0; i < steps; i++) {
      acceleration.x += (latAcc * gain - acceleration.x) * blend;
      acceleration.z += (accel * gain - acceleration.z) * blend;
      force.set(0, -9.81, 0).applyQuaternion(inverse).add(acceleration);
      tangent.copy(force).addScaledVector(direction, -force.dot(direction));
      velocity.addScaledVector(tangent, step / length).multiplyScalar(Math.exp(-PENDANT.DAMPING * step));
      direction.addScaledVector(velocity, step).normalize();
      velocity.addScaledVector(direction, -velocity.dot(direction));
      if (direction.y > -cosLimit) {
        const horizontal = Math.hypot(direction.x, direction.z);
        direction.set(direction.x * sinLimit / horizontal, -cosLimit, direction.z * sinLimit / horizontal);
        tangent.set(direction.x * cosLimit / sinLimit, sinLimit, direction.z * cosLimit / sinLimit);
        velocity.addScaledVector(tangent, -Math.max(0, velocity.dot(tangent)));
        velocity.addScaledVector(direction, -velocity.dot(direction));
      }
    }
    pivot.quaternion.setFromUnitVectors(down, direction);
  }

  return { group, pivot, update };
}
