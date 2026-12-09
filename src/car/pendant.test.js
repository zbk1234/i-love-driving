import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CAR, PENDANT } from '../config.js';
import { createPendant } from './pendant.js';

function mirror() {
  return new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.062).translate(-0.015, 1.27, -0.225));
}

function pendant() {
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.1, 0.01).translate(0.002, 0.05, 0)));
  return createPendant(scene, mirror());
}

function direction(pendant) {
  return new THREE.Vector3(0, -1, 0).applyQuaternion(pendant.pivot.quaternion);
}

function advance(pendant, seconds, state = {}, orientation, dt = 1 / 120) {
  for (let i = 0; i < Math.round(seconds / dt); i++) pendant.update(dt, state, orientation);
  return direction(pendant);
}

test('hulu keeps its source geometry and textures, with the cord tip fixed behind the mirror', async () => {
  const file = await readFile(new URL('../../public/models/hulu.glb', import.meta.url));
  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'test-textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  const mesh = scene.getObjectByProperty('isMesh', true);
  const geometry = mesh.geometry;
  const material = mesh.material;
  const glass = mirror();
  const result = createPendant(scene, glass);
  const model = result.group.getObjectByName('hulu-model');
  assert.equal(model.getObjectById(mesh.id), mesh);
  assert.equal(mesh.geometry, geometry);
  assert.equal(mesh.material, material);
  assert.ok(material.map && material.normalMap && material.roughnessMap);
  const localBounds = new THREE.Box3().setFromObject(model);
  assert.ok(Math.abs(localBounds.max.y) < 1e-7);
  assert.ok(Math.abs(localBounds.max.y - localBounds.min.y - PENDANT.H) < 1e-7);
  assert.ok(result.group.position.y < glass.geometry.boundingBox.max.y);
  assert.ok(result.group.position.y > glass.geometry.boundingBox.min.y);
  assert.ok(result.group.position.z < glass.geometry.boundingBox.min.z - 0.07);
  assert.equal(mesh.castShadow, false);
  assert.equal(mesh.receiveShadow, true);

  const eye = new THREE.Vector3(...CAR.EYE);
  const point = new THREE.Vector3();
  const projection = new THREE.Vector3();
  const positions = geometry.getAttribute('position');
  geometry.computeBoundingBox();
  const cordStart = geometry.boundingBox.max.y - (geometry.boundingBox.max.y - geometry.boundingBox.min.y) * 0.16;
  const mirrorBounds = glass.geometry.boundingBox;
  result.group.updateMatrixWorld(true);
  let knotChecked = 0;
  for (let i = 0; i < positions.count; i += 17) {
    point.fromBufferAttribute(positions, i);
    if (point.y < geometry.boundingBox.max.y * 0.58 || point.y > geometry.boundingBox.max.y * 0.82) continue;
    point.applyMatrix4(mesh.matrixWorld);
    projection.copy(point).sub(eye).multiplyScalar((mirrorBounds.min.z - eye.z) / (point.z - eye.z)).add(eye);
    assert.ok(projection.y < mirrorBounds.min.y - 0.002);
    knotChecked++;
  }
  assert.ok(knotChecked > 0);
  let checked = 0;
  for (const state of [{}, { accel: 3 }, { accel: -8 }, { latAcc: 3 }, { latAcc: -3 }, { accel: 8, latAcc: -8 }]) {
    advance(result, 0.4, state);
    result.group.updateMatrixWorld(true);
    for (let i = 0; i < positions.count; i += 17) {
      point.fromBufferAttribute(positions, i);
      if (point.y < cordStart) continue;
      const sourceY = point.y;
      point.applyMatrix4(mesh.matrixWorld);
      assert.ok(point.z < mirrorBounds.min.z);
      projection.copy(point).sub(eye).multiplyScalar((mirrorBounds.min.z - eye.z) / (point.z - eye.z)).add(eye);
      assert.ok(projection.x >= mirrorBounds.min.x && projection.x <= mirrorBounds.max.x);
      assert.ok(projection.y <= mirrorBounds.max.y);
      if (sourceY >= geometry.boundingBox.max.y * 0.98) assert.ok(projection.y >= mirrorBounds.min.y);
      checked++;
    }
  }
  assert.ok(checked > 0);

  const cabin = new THREE.Group();
  cabin.add(result.group);
  cabin.position.set(12, 0.3, -50);
  cabin.rotation.set(0.03, -0.4, 0.02);
  cabin.updateMatrixWorld(true);
  const mount = result.pivot.getWorldPosition(new THREE.Vector3());
  advance(result, 3, { accel: 2, latAcc: -3 }, cabin.quaternion);
  cabin.updateMatrixWorld(true);
  assert.ok(result.pivot.getWorldPosition(new THREE.Vector3()).distanceTo(mount) < 1e-10);
});

test('the pendant stays still without acceleration and ignores zero time steps', () => {
  const result = pendant();
  const rest = result.pivot.quaternion.clone();
  advance(result, 10);
  assert.ok(result.pivot.quaternion.angleTo(rest) < 1e-12);
  result.update(0, { accel: 20, latAcc: 20 });
  assert.ok(result.pivot.quaternion.angleTo(rest) < 1e-12);
});

test('higher speed increases inertial response without artificial constant-speed sway', () => {
  const low = advance(pendant(), 0.2, { accel: 1, latAcc: 1, speed: 0 });
  const high = advance(pendant(), 0.2, { accel: 1, latAcc: 1, speed: 30 });
  assert.ok(high.x > low.x * 1.3);
  assert.ok(high.z > low.z * 1.3);
  const saturated = advance(pendant(), 0.2, { accel: 1, latAcc: 1, speed: 100 });
  assert.ok(high.distanceTo(saturated) < 1e-10);
  const steady = pendant();
  for (let i = 0; i < 1200; i++) steady.update(1 / 120, { speed: i % 2 ? 30 : 0 });
  assert.ok(direction(steady).angleTo(new THREE.Vector3(0, -1, 0)) < 1e-12);
});

test('small acceleration and steering inputs produce a visible response within 100 milliseconds', () => {
  const actual = advance(pendant(), 0.1, { accel: 1, latAcc: 1, speed: 30 });
  assert.ok(actual.x > 0.05);
  assert.ok(actual.z > 0.05);
});

test('acceleration swings backwards, braking swings forwards and left/right motion is symmetric', () => {
  const accelerating = advance(pendant(), 0.3, { accel: 2 });
  const braking = advance(pendant(), 0.3, { accel: -2 });
  assert.ok(accelerating.z > 0.05);
  assert.ok(braking.z < -0.05);
  assert.ok(Math.abs(accelerating.z + braking.z) < 1e-10);
  const left = advance(pendant(), 0.3, { latAcc: 3 });
  const right = advance(pendant(), 0.3, { latAcc: -3 });
  assert.ok(left.x > 0.05);
  assert.ok(right.x < -0.05);
  assert.ok(Math.abs(left.x + right.x) < 1e-10);
});

test('sustained acceleration converges to the effective gravity direction', () => {
  const actual = advance(pendant(), 12, { accel: 2, latAcc: -3 });
  const expected = new THREE.Vector3(-3 * PENDANT.INERTIA_GAIN, -9.81, 2 * PENDANT.INERTIA_GAIN).normalize();
  assert.ok(actual.angleTo(expected) < 0.002);
});

test('released pendants overshoot and settle under gravity rather than snapping to rest', () => {
  const result = pendant();
  advance(result, 0.3, { accel: 3, latAcc: 2 });
  let crossed = false;
  for (let i = 0; i < 240; i++) {
    result.update(1 / 120);
    if (direction(result).z < -0.02) crossed = true;
  }
  assert.ok(crossed);
  assert.ok(advance(result, 10).angleTo(new THREE.Vector3(0, -1, 0)) < 0.001);
});

test('gravity remains world-down while the cabin pitches and rolls', () => {
  const result = pendant();
  const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.08, 0.5, -0.06, 'YXZ'));
  const actual = advance(result, 12, {}, orientation).applyQuaternion(orientation);
  assert.ok(actual.angleTo(new THREE.Vector3(0, -1, 0)) < 0.002);
});

test('swing is frame-rate independent and stays bounded under abrupt combined acceleration', () => {
  const directions = [1 / 30, 1 / 60, 1 / 144].map((dt) => {
    const result = pendant();
    advance(result, 1, { accel: 3, latAcc: -2 }, undefined, dt);
    return advance(result, 2, {}, undefined, dt);
  });
  assert.ok(directions[0].distanceTo(directions[1]) < 0.002);
  assert.ok(directions[0].distanceTo(directions[2]) < 0.002);
  const result = pendant();
  for (let i = 0; i < 600; i++) {
    result.update(1 / 30, { accel: Math.sin(i / 9) * 100, latAcc: Math.cos(i / 7) * 100 });
    const actual = direction(result);
    assert.ok(actual.toArray().every(Number.isFinite));
    assert.ok(actual.angleTo(new THREE.Vector3(0, -1, 0)) <= PENDANT.MAX_ANGLE + 1e-7);
  }
  assert.ok(advance(result, 15).angleTo(new THREE.Vector3(0, -1, 0)) < 0.001);
});
