import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DASHBOARD_ROBOT } from '../config.js';
import { createDashboardRobot } from './robot.js';

async function loadRobot(options) {
  const file = await readFile(new URL('../../public/models/dashboard-robot.glb', import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), '');
  return createDashboardRobot(gltf.scene, options);
}

function seededRandom() {
  let state = 17;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

test('robot keeps its GLB mounting foot proportions, hierarchy and black housing material', async () => {
  const robot = await loadRobot({ random: () => 0.5 });
  assert.deepEqual(robot.group.position.toArray(), DASHBOARD_ROBOT.POS);
  assert.ok(Math.abs(robot.group.scale.x / 1.35 - 0.7) < 1e-12);
  assert.deepEqual(robot.group.scale.toArray(), Array(3).fill(DASHBOARD_ROBOT.SCALE));
  const mount = robot.group.getObjectByName('mount');
  const head = robot.group.getObjectByName('head-assembly');
  assert.notEqual(mount.parent, head);
  assert.deepEqual(mount.scale.toArray(), [1, 1, 1]);
  assert.deepEqual(mount.position.toArray(), [0, 0, 0]);
  assert.deepEqual(head.scale.toArray(), Array(3).fill(DASHBOARD_ROBOT.HEAD_SCALE));
  assert.equal(head.pivot, null);
  assert.equal(robot.group.getObjectByName('eye-left').parent, head);
  const foot = mount.getObjectByName('mount-mesh');
  assert.equal(foot.material, head.getObjectByName('root-mesh').material);
  robot.group.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(mount);
  const nativeSize = [0.054, 0.003, 0.054];
  bounds.getSize(new THREE.Vector3()).toArray().forEach((size, i) => {
    assert.ok(Math.abs(size - nativeSize[i] * DASHBOARD_ROBOT.SCALE) < 1e-7);
  });
  assert.ok(Math.abs(bounds.min.y - DASHBOARD_ROBOT.POS[1]) < 1e-7);
  const mountMatrix = mount.matrixWorld.clone();
  for (let i = 0; i < 1800; i++) robot.update(1 / 60);
  robot.group.updateMatrixWorld(true);
  assert.deepEqual(mount.matrixWorld.elements, mountMatrix.elements);
});

test('the spherical head remains slightly inset into its mounting foot at every look angle', async () => {
  const robot = await loadRobot({ random: () => 0.5 });
  const head = robot.group.getObjectByName('head-assembly');
  const housing = head.getObjectByName('root-mesh');
  const mount = robot.group.getObjectByName('mount');
  robot.group.updateMatrixWorld(true);
  const top = new THREE.Box3().setFromObject(mount, true).max.y;
  for (const pitch of [-0.3, -0.21, -0.11]) {
    for (const yaw of [-0.48, -0.16, 0.16]) {
      head.rotation.set(pitch, yaw, 0, 'YXZ');
      robot.group.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(housing, true);
      const inset = top - bounds.min.y;
      assert.ok(Math.abs(inset - DASHBOARD_ROBOT.HEAD_INSET) < 0.00004, 'the sphere must remain embedded without a gap');
      const diameter = 0.11 * DASHBOARD_ROBOT.HEAD_SCALE * DASHBOARD_ROBOT.SCALE;
      assert.ok(Math.abs(bounds.max.y - top - (diameter - DASHBOARD_ROBOT.HEAD_INSET)) < 0.00004, 'only the configured inset may enter the foot');
    }
  }
});

test('eyes blink together, fully reopen and do not move their centers', async () => {
  const robot = await loadRobot({ random: () => 0.5 });
  const eyes = ['eye-left', 'eye-right'].map((name) => robot.group.getObjectByName(name));
  const centers = eyes.map((eye) => eye.position.toArray());
  robot.update(4.5);
  robot.update(0.1);
  for (const eye of eyes) assert.equal(eye.scale.y, 0.06);
  robot.update(0.25);
  for (const eye of eyes) assert.equal(eye.scale.y, 1);
  robot.update(4.5);
  robot.update(0.1);
  for (const eye of eyes) assert.equal(eye.scale.y, 0.06);
  assert.deepEqual(eyes.map((eye) => eye.position.toArray()), centers);
  robot.update(0, 0.5);
  assert.equal(robot.group.getObjectByName('eye-left-mesh').material.emissiveIntensity, 1.2);
});

test('random head motion is slow, bounded and covers both horizontal and vertical directions', async () => {
  const robot = await loadRobot({ random: seededRandom() });
  const head = robot.group.getObjectByName('head-assembly');
  const previous = head.quaternion.clone();
  const start = previous.clone();
  robot.update(0);
  assert.deepEqual(head.quaternion.toArray(), start.toArray());
  const yaw = [], pitch = [];
  for (let i = 0; i < 60 * 180; i++) {
    robot.update(1 / 60);
    assert.ok(previous.angleTo(head.quaternion) < 0.02);
    previous.copy(head.quaternion);
    yaw.push(head.rotation.y);
    pitch.push(head.rotation.x);
  }
  assert.ok(Math.min(...yaw) < -0.3 && Math.max(...yaw) > 0.05);
  assert.ok(Math.max(...yaw) <= 0.16 && Math.min(...yaw) >= -0.48);
  assert.ok(Math.max(...pitch) - Math.min(...pitch) > 0.1);
  assert.ok(Math.min(...pitch) >= -0.3 && Math.max(...pitch) <= -0.11);
});

test('reduced motion leaves the head stationary while retaining blinks', async () => {
  const robot = await loadRobot({ random: () => 0.5, reducedMotion: true });
  const head = robot.group.getObjectByName('head-assembly');
  const initial = head.quaternion.toArray();
  robot.update(4.5);
  robot.update(0.1);
  assert.equal(robot.group.getObjectByName('eye-left').scale.y, 0.06);
  robot.update(10);
  assert.deepEqual(head.quaternion.toArray(), initial);
});
