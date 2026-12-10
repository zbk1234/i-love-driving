import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CAR, DASHBOARD_DOG, DASHBOARD_ROBOT, PASSENGER_DOG } from '../config.js';
import { placeDashboardDog, createPassengerDog, createPassengerDogBreathing } from './model.js';
import { createCabin } from './cabin.js';

function assertPlacement(group) {
  const normalized = group.clone();
  normalized.position.set(0, 0, 0);
  normalized.rotation.set(0, 0, 0);
  const localBounds = new THREE.Box3().setFromObject(normalized, true);
  const center = localBounds.getCenter(new THREE.Vector3());
  assert.ok(Math.abs(localBounds.max.y - localBounds.min.y - DASHBOARD_DOG.H) < 1e-7);
  assert.ok(Math.abs(localBounds.min.y) < 1e-7);
  assert.ok(Math.abs(center.x) < 1e-7);
  assert.ok(Math.abs(center.z) < 1e-7);
  assert.deepEqual(group.position.toArray(), DASHBOARD_DOG.POS);
  assert.equal(group.rotation.y, DASHBOARD_DOG.YAW);
  group.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(group, true);
  assert.ok(Math.abs(bounds.min.y - DASHBOARD_DOG.POS[1]) < 1e-7);
  return bounds;
}

async function loadDog() {
  const file = await readFile(new URL('../../public/models/dogLeft.glb', import.meta.url));
  const loader = new GLTFLoader();
  loader.register(() => ({
    name: 'test-textures',
    loadTexture: () => Promise.resolve(new THREE.Texture()),
  }));
  const { scene } = await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  return scene;
}

test('dashboard dog keeps its source model and sits to the right of the robot', async () => {
  const scene = await loadDog();
  let mesh;
  scene.traverse((o) => { if (o.isMesh) mesh = o; });
  const geometry = mesh.geometry;
  const material = mesh.material;
  const group = placeDashboardDog(scene);
  const bounds = assertPlacement(group);
  assert.equal(group.getObjectById(mesh.id), mesh);
  assert.equal(mesh.geometry, geometry);
  assert.equal(mesh.material, material);
  assert.ok(material.map);
  assert.ok(material.normalMap);
  assert.ok(bounds.min.x > DASHBOARD_ROBOT.POS[0] + 0.055 * DASHBOARD_ROBOT.HEAD_SCALE * DASHBOARD_ROBOT.SCALE);
  assert.ok(Math.abs(group.position.x - 0.34) < 1e-7);
  const driverDirection = new THREE.Vector3(...CAR.EYE).sub(group.position).setY(0).normalize();
  const dogFacing = new THREE.Vector3(0, 0, 1).applyQuaternion(group.quaternion);
  assert.ok(dogFacing.dot(driverDirection) > 0.9999);
});

test('passenger dog shares the dashboard asset at realistic size and faces the driver', async () => {
  const dashboard = placeDashboardDog(await loadDog());
  dashboard.updateMatrix();
  const originalTransform = dashboard.matrix.clone();
  const passenger = createPassengerDog(dashboard);
  assert.notEqual(passenger, dashboard);
  assert.notEqual(passenger.children[0], dashboard.children[0]);
  assert.equal(passenger.name, 'passenger-dog');
  assert.deepEqual(passenger.position.toArray(), PASSENGER_DOG.POS);
  assert.equal(passenger.rotation.x, PASSENGER_DOG.PITCH);
  assert.equal(passenger.rotation.y, PASSENGER_DOG.YAW);
  const meshes = (group) => {
    const result = [];
    group.traverse((o) => { if (o.isMesh) result.push(o); });
    return result;
  };
  const originals = meshes(dashboard);
  meshes(passenger).forEach((mesh, i) => {
    assert.notEqual(mesh, originals[i]);
    assert.equal(mesh.geometry, originals[i].geometry);
    assert.equal(mesh.material, originals[i].material);
  });
  const normalized = passenger.clone();
  normalized.position.set(0, 0, 0);
  normalized.rotation.set(0, 0, 0);
  const size = new THREE.Box3().setFromObject(normalized, true).getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.y - PASSENGER_DOG.H) < 1e-7);
  assert.ok(size.x > 0.58 && size.x < 0.65);
  assert.ok(size.z > 0.35 && size.z < 0.42);
  const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(passenger.quaternion);
  assert.ok(facing.dot(new THREE.Vector3(-1, 0, 0)) > 0.9999);
  assertPlacement(dashboard);
  assert.deepEqual(dashboard.matrix.elements, originalTransform.elements);
  const cabin = new THREE.Group();
  cabin.add(dashboard, passenger);
  cabin.position.set(12, 0.4, -30);
  cabin.rotation.set(0.03, -0.4, 0.02);
  cabin.updateMatrixWorld(true);
  const expected = cabin.localToWorld(new THREE.Vector3(...PASSENGER_DOG.POS));
  assert.ok(passenger.getWorldPosition(new THREE.Vector3()).distanceTo(expected) < 1e-10);
});

test('passenger dog breathes gently from its base without moving the dashboard dog', async () => {
  const dashboard = placeDashboardDog(await loadDog());
  dashboard.updateMatrix();
  const dashboardTransform = dashboard.matrix.clone();
  const passenger = createPassengerDog(dashboard);
  const restScale = passenger.scale.clone();
  const position = passenger.position.clone();
  const rotation = passenger.quaternion.clone();
  const breathing = createPassengerDogBreathing(passenger);
  assert.equal(breathing.group, passenger);
  breathing.update(0);
  assert.deepEqual(passenger.scale.toArray(), restScale.toArray());
  breathing.update(1.4);
  assert.ok(Math.abs(passenger.scale.y / restScale.y - 1.025) < 1e-12);
  assert.ok(Math.abs(passenger.scale.z / restScale.z - 1.012) < 1e-12);
  const normalized = passenger.clone();
  normalized.position.set(0, 0, 0);
  normalized.rotation.set(0, 0, 0);
  const bounds = new THREE.Box3().setFromObject(normalized, true);
  assert.ok(Math.abs(bounds.min.y) < 1e-7);
  assert.ok(Math.abs(bounds.max.y - PASSENGER_DOG.H * 1.025) < 1e-7);
  breathing.update(1);
  assert.ok(Math.abs(passenger.scale.y / restScale.y - 1.0125) < 1e-12);
  breathing.update(1);
  assert.ok(passenger.scale.distanceTo(restScale) < 1e-12);
  breathing.update(0.2);
  assert.ok(passenger.scale.distanceTo(restScale) < 1e-12);
  breathing.update(0.2);
  assert.ok(passenger.scale.distanceTo(restScale) < 1e-12);
  breathing.update(1.4);
  assert.ok(Math.abs(passenger.scale.y / restScale.y - 1.025) < 1e-12);
  assert.equal(passenger.scale.x, restScale.x);
  assert.deepEqual(passenger.position.toArray(), position.toArray());
  assert.deepEqual(passenger.quaternion.toArray(), rotation.toArray());
  dashboard.updateMatrix();
  assert.deepEqual(dashboard.matrix.elements, dashboardTransform.elements);
});

test('passenger dog breathing is bounded and independent of frame rate', () => {
  const coarse = new THREE.Group();
  coarse.scale.set(0.4, 0.45, 0.5);
  const fine = coarse.clone();
  const coarseBreathing = createPassengerDogBreathing(coarse);
  const fineBreathing = createPassengerDogBreathing(fine);
  coarseBreathing.update(16.12);
  for (let i = 0; i < 1200; i++) {
    fineBreathing.update(16.12 / 1200);
    assert.ok(fine.scale.y >= 0.45 && fine.scale.y <= 0.45 * 1.025);
    assert.ok(fine.scale.z >= 0.5 && fine.scale.z <= 0.5 * 1.012);
    assert.equal(fine.scale.x, 0.4);
  }
  assert.ok(coarse.scale.distanceTo(fine.scale) < 1e-12);
  const heldScale = fine.scale.clone();
  fineBreathing.update(0);
  assert.deepEqual(fine.scale.toArray(), heldScale.toArray());
});

test('passenger dog stays still when reduced motion is requested', () => {
  const group = new THREE.Group();
  group.scale.setScalar(0.45);
  const restScale = group.scale.clone();
  const breathing = createPassengerDogBreathing(group, { reducedMotion: true });
  for (const dt of [0, 0.7, 0.7, 2.4, 100]) {
    breathing.update(dt);
    assert.deepEqual(group.scale.toArray(), restScale.toArray());
  }
});

test('dashboard dog placement normalizes an offset model and follows its cabin parent', () => {
  const scene = new THREE.Group();
  const geometry = new THREE.BoxGeometry(3, 2, 1).translate(5, 4, -6);
  scene.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
  scene.position.set(-2, 1, 3);
  scene.rotation.y = 0.3;
  const group = placeDashboardDog(scene);
  assertPlacement(group);
  const cabin = new THREE.Group();
  cabin.add(group);
  cabin.position.set(12, 0.4, -30);
  cabin.rotation.set(0.03, -0.4, 0.02);
  cabin.updateMatrixWorld(true);
  const expected = cabin.localToWorld(new THREE.Vector3(...DASHBOARD_DOG.POS));
  assert.ok(group.getWorldPosition(new THREE.Vector3()).distanceTo(expected) < 1e-10);
});

test('front door skins seal the cabin without covering the side windows', async (t) => {
  for (const [key, value] of Object.entries({
    window: { matchMedia: () => ({ matches: true }) },
    document: {
      createElement: () => ({
        getContext: () => Object.fromEntries(
          ['scale', 'fillRect', 'beginPath', 'moveTo', 'lineTo', 'roundRect', 'fill', 'stroke', 'save', 'translate', 'rotate', 'strokeText', 'fillText', 'restore', 'arc', 'closePath', 'drawImage'].map((name) => [name, () => {}]),
        ),
      }),
    },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'test-textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const [car, robot] = await Promise.all([CAR.MODEL, DASHBOARD_ROBOT.MODEL].map(async (path) => {
    const file = await readFile(new URL(`../../public/${path}`, import.meta.url));
    return (await loader.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '')).scene;
  }));
  car.rotation.y = Math.PI;
  car.position.set(0, 0.301, -1.195);
  car.updateMatrixWorld(true);
  const windows = new Map([
    ['Body010', 'front'], ['DoorFrLeft002', 'left'], ['DoorFrRight002', 'right'],
    ['DoorRearLeft001', 'left'], ['DoorRearRight001', 'right'], ['Body020', 'side'], ['DoorBack012', 'rear'],
  ]);
  const model = {
    body: [], wheel: [], screens: {}, glass: [], robot, dog: new THREE.Group(), passengerDog: new THREE.Group(),
    can: { geometry: new THREE.BoxGeometry(0.01, 0.01, 0.01).translate(0, -10, 0), material: new THREE.MeshStandardMaterial() },
  };
  car.traverse((o) => {
    if (!o.isMesh) return;
    const node = o.parent === car ? o.name : o.parent.name;
    if (node.startsWith('Wheel')) return;
    const geometry = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (windows.has(node)) model.glass.push({ geometry, side: windows.get(node), movable: node === 'DoorFrLeft002' });
    else if (!['Mirror', 'Display'].includes(o.material.name)) model.body.push({ geometry, material: o.material, name: o.material.name, node });
  });
  const cabin = createCabin(model);
  cabin.group.updateMatrixWorld(true);
  const skins = ['DoorFrLeft015', 'DoorFrRight014'].map((name) => cabin.group.getObjectByName(name));
  const opaque = cabin.group.children.filter((o) => o.isMesh && o.renderOrder === 0);

  await t.test('both doors retain their complete original geometry with opaque dark double-sided materials', () => {
    for (const skin of skins) {
      assert.ok(skin);
      const source = model.body.find((part) => part.node === skin.name && part.name === 'body');
      assert.equal(skin.geometry, source.geometry);
      assert.equal(skin.geometry.index.count / 3, 5655);
      assert.notEqual(skin.material, source.material);
      assert.equal(skin.material.side, THREE.DoubleSide);
      assert.equal(skin.material.transparent, false);
      assert.equal(skin.material.depthWrite, true);
      assert.equal(skin.material.map, null);
      assert.equal(skin.material.color.getHex(), 0x202326);
      assert.equal(skin.castShadow, false);
      assert.equal(skin.receiveShadow, true);
      assert.ok(skin.geometry.getAttribute('color'));
    }
    assert.equal(skins[0].material, skins[1].material);
    for (const part of model.body.filter((part) => part.name === 'body' && !skins.some((skin) => skin.name === part.node))) {
      assert.ok(!opaque.some((mesh) => mesh.geometry === part.geometry));
    }
  });

  await t.test('rays through both door-to-pillar seams stop at the door instead of reaching the exterior', () => {
    for (const [i, side] of [-1, 1].entries()) {
      const origin = new THREE.Vector3(side * 0.395, 1.18, 0.17);
      const direction = new THREE.Vector3(side * 0.825, 0.985, 0.165).sub(origin).normalize();
      const ray = new THREE.Raycaster(origin, direction);
      assert.equal(ray.intersectObjects(opaque.filter((mesh) => !skins.includes(mesh)), false).length, 0);
      assert.equal(ray.intersectObjects(opaque, false)[0]?.object, skins[i]);
    }
  });

  await t.test('side windows remain above the backing and only the driver window can lower', () => {
    for (const [i, side] of [-1, 1].entries()) {
      const origin = new THREE.Vector3(...CAR.EYE);
      const direction = new THREE.Vector3(side * 0.76, 1.2, -0.15).sub(origin).normalize();
      const ray = new THREE.Raycaster(origin, direction);
      assert.equal(ray.intersectObjects(skins, false).length, 0);
      const glass = cabin.group.children.find((mesh) => mesh.material === cabin.glass[i === 0 ? 'left' : 'right']);
      assert.ok(ray.intersectObject(glass, false).length > 0);
      const movable = glass.geometry.getAttribute('aWin').array;
      assert.equal(movable.some((value) => value === 1), i === 0);
    }
  });
});
