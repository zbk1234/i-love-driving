import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { G } from '../core/globals.js';
import { roadState, setOrigin } from '../core/roadmath.js';
import { Placer } from './materials.js';
import { createMeili, createMeiliConiferGeometry, createMeiliBankGeometry, createMeiliPostGeometry } from './meili.js';
import { MEILI_CHUNK, MEILI_CLEARANCE, MEILI_QUALITY, meiliSurface } from './meili-terrain.js';

const terrain = (scene) => scene.children.filter((m) => m.name.startsWith('meili-terrain-'));
const pools = (scene) => scene.children.filter((m) => m.geometry?.attributes.aPlant);
const massif = (scene) => scene.getObjectByName('meili-massif');

function anchors(scene) {
  return pools(scene).map((mesh) => {
    const { aPlant, aShape } = mesh.geometry.attributes;
    const offset = mesh.material.uniforms.uMeiliPopulationOffset.value + roadState.originZ;
    return Array.from({ length: mesh.geometry.instanceCount }, (_, i) => [
      aPlant.getX(i), aPlant.getY(i), aPlant.getZ(i) + offset, aPlant.getW(i), aShape.getX(i), aShape.getY(i),
    ]);
  });
}

function preserveOrigin(t) {
  const previous = roadState.originZ;
  t.after(() => setOrigin(previous));
  setOrigin(0);
}

test('scene is a lazy THREE.Group with the requested API and no Placer registrations', (t) => {
  preserveOrigin(t);
  const placer = new Placer();
  const scene = createMeili(placer);
  t.after(() => scene.dispose());
  assert.ok(scene instanceof THREE.Group);
  assert.equal(scene.name, 'meili');
  assert.equal(typeof scene.update, 'function');
  assert.equal(typeof scene.setQuality, 'function');
  assert.equal(scene.children.length, 0);
  scene.setQuality('low');
  scene.visible = false;
  scene.update(0, { z: -31 }, 0);
  assert.equal(scene.children.length, 0);
  scene.visible = true;
  scene.update(0, { z: -31 }, 0);
  assert.equal(placer.items.length, 0);
  assert.equal(scene.userData.meili.quality, 'low');
  assert.equal(terrain(scene).length, 34);
  assert.ok(massif(scene).isMesh && massif(scene).geometry.index);
  for (const mesh of scene.children) {
    assert.ok(mesh.isMesh && mesh.material.isShaderMaterial);
    assert.equal(mesh.material.uniforms.uSkyDay, G.uSkyDay);
    assert.equal(mesh.material.uniforms.uSkyNight, G.uSkyNight);
    assert.equal(mesh.material.uniforms.uSunColor, G.uSunColor);
    assert.equal(mesh.material.uniforms.uReflPass, G.uReflPass);
    assert.equal((mesh.material.fragmentShader.match(/uniform float uSkyDay;/g) || []).length, 1);
    assert.equal((mesh.material.fragmentShader.match(/uniform float uSkyNight;/g) || []).length,
      ['meili-massif', 'meili-summit-clouds'].includes(mesh.name) ? 1 : 0);
    assert.ok(mesh.layers.isEnabled(0), 'world geometry must remain in the reflection-visible layer');
  }
});

test('stationary frames and origin rebases reuse all geometry and instance buffers without rebuilding', (t) => {
  preserveOrigin(t);
  const scene = createMeili();
  t.after(() => scene.dispose());
  scene.update(0, { z: -1199 }, 0);
  const before = anchors(scene);
  const ground = terrain(scene).map((m) => [m.name, m.position.z]);
  const geometry = scene.children.map((m) => m.geometry);
  const versions = pools(scene).map((m) => [m.geometry.attributes.aPlant.version, m.geometry.attributes.aShape.version]);
  const rebuilds = scene.userData.meili.rebuilds;
  const mountainZ = massif(scene).position.z;
  for (let i = 0; i < 100; i++) scene.update(0.016, { z: -1199 + i * 0.001 }, i * 0.016);
  assert.deepEqual(scene.children.map((m) => m.geometry), geometry);
  assert.deepEqual(pools(scene).map((m) => [m.geometry.attributes.aPlant.version, m.geometry.attributes.aShape.version]), versions);
  assert.equal(scene.userData.meili.rebuilds, rebuilds);
  assert.equal(massif(scene).position.z, -1199 + 99 * 0.001);
  setOrigin(-2400);
  scene.update(0, { z: 1201 }, 0);
  assert.deepEqual(anchors(scene), before);
  assert.deepEqual(terrain(scene).map((m) => [m.name, m.position.z + roadState.originZ]), ground);
  assert.deepEqual(scene.children.map((m) => m.geometry), geometry);
  assert.equal(scene.userData.meili.rebuilds, rebuilds);
  assert.equal(massif(scene).position.z + roadState.originZ, mountainZ);
  assert.equal(massif(scene).position.x, 0);
});

test('massif moves continuously through chunk boundaries and stays anchored in both world and reflection views', (t) => {
  preserveOrigin(t);
  const scene = createMeili();
  scene.setQuality('mid');
  t.after(() => scene.dispose());
  scene.update(0, { z: -1199.999 }, 0);
  const mountain = massif(scene), geometry = mountain.geometry;
  const before = mountain.position.z;
  scene.update(0, { z: -1200.001 }, 0);
  assert.equal(mountain.geometry, geometry);
  assert.ok(Math.abs(mountain.position.z - before + 0.002) < 1e-10);
  assert.equal(mountain.position.x, 0);
  assert.ok(!mountain.material.transparent && mountain.material.depthTest && mountain.material.depthWrite);
  scene.updateMatrixWorld(true);
  const target = new THREE.Vector3(130, 1430, -4780 + mountain.position.z);
  const ray = new THREE.Raycaster();
  for (const eyeY of [1.4, -1.4]) {
    const origin = new THREE.Vector3(0, eyeY, mountain.position.z);
    ray.set(origin, target.clone().sub(origin).normalize());
    const hits = ray.intersectObject(mountain);
    assert.ok(hits.length > 0, 'actual triangles must intersect normal and reflected viewing rays');
    assert.ok(hits[0].point.y > 900);
    assert.ok(hits[0].distance > 3000 && hits[0].distance < 6500);
  }
  const frustum = new THREE.Frustum();
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 12000);
  camera.position.set(0, 1.4, mountain.position.z);
  camera.lookAt(0, 1.4, mountain.position.z - 1);
  camera.updateMatrixWorld(true);
  frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  assert.ok(frustum.intersectsObject(mountain));
});

test('summit clouds gently occlude only the upper mountain with depth-tested, bounded transparency', (t) => {
  preserveOrigin(t);
  const scene = createMeili();
  t.after(() => scene.dispose());
  scene.update(0, { z: -1199 }, 0);
  scene.updateMatrixWorld(true);
  const clouds = scene.getObjectByName('meili-summit-clouds');
  const { geometry, material } = clouds;
  assert.ok(clouds.isMesh && clouds.layers.isEnabled(0));
  assert.ok(material.transparent && material.depthTest && !material.depthWrite);
  assert.equal(material.blending, THREE.NormalBlending);
  assert.ok(clouds.renderOrder < 10);
  assert.equal(geometry.attributes.position.count, 4);
  for (const attribute of Object.values(geometry.attributes)) assert.ok(attribute.array.every(Number.isFinite));
  const bounds = geometry.boundingBox;
  assert.ok(bounds.min.y > 1000 && bounds.max.y < 2300);
  assert.ok(bounds.min.x < -1100 && bounds.max.x > 1400);
  assert.ok(bounds.min.z > -4800 && bounds.max.z < -4000);
  assert.equal(material.uniforms.uTime, G.uTime);
  assert.equal(material.uniforms.uSkyDay, G.uSkyDay);
  assert.equal(material.uniforms.uSkyNight, G.uSkyNight);
  assert.ok(material.uniforms.uMeiliCloudSeed.value >= 0 && material.uniforms.uMeiliCloudSeed.value < 100);
  assert.match(material.fragmentShader, /min\(0\.36, 1\.0 - exp\(-mass - veil\)\)/);
  assert.match(material.fragmentShader, /uTime \* 0\.002/);
  assert.match(material.fragmentShader, /float presence/);
  assert.match(material.fragmentShader, /smoothstep\(0\.76, 0\.98/);
  const target = new THREE.Vector3(133, 1715, -4800 + clouds.position.z);
  for (const y of [1.4, -1.4]) {
    const origin = new THREE.Vector3(0, y, clouds.position.z);
    const ray = new THREE.Raycaster(origin, target.clone().sub(origin).normalize());
    const hits = ray.intersectObject(clouds);
    assert.equal(hits.length, 1);
    assert.ok(hits[0].distance < origin.distanceTo(target));
  }
});

test('summit cloud seed and buffers survive motion, hidden scenes, quality changes and rebases', (t) => {
  preserveOrigin(t);
  const scene = createMeili();
  t.after(() => scene.dispose());
  scene.update(0, { z: -1199 }, 0);
  const clouds = scene.getObjectByName('meili-summit-clouds');
  const { geometry, material } = clouds;
  const seed = material.uniforms.uMeiliCloudSeed.value;
  for (const [key, detail] of [['low', 4], ['mid', 5], ['high', 6], ['ultra', 6]]) {
    scene.setQuality(key);
    scene.update(1 / 60, { z: -1200.001 }, 30);
    assert.equal(clouds.geometry, geometry);
    assert.equal(clouds.material, material);
    assert.equal(clouds.position.z, massif(scene).position.z);
    assert.equal(material.uniforms.uMeiliCloudDetail.value, detail);
    assert.equal(material.uniforms.uMeiliCloudSeed.value, seed);
  }
  setOrigin(-2400);
  scene.update(0, { z: 1199.999 }, 30);
  assert.ok(Math.abs(clouds.position.z + roadState.originZ + 1200.001) < 1e-9);
  assert.equal(material.uniforms.uMeiliCloudSeed.value, seed);
  scene.visible = false;
  scene.update(10, { z: 8000 }, 40);
  assert.equal(clouds.position.z, 1199.999);
  scene.visible = true;
  scene.update(0, { z: 8000 }, 40);
  assert.equal(clouds.position.z, massif(scene).position.z);
  assert.equal(clouds.geometry, geometry);
  assert.equal(material.uniforms.uMeiliCloudSeed.value, seed);
});

test('every rendered population is finite, rooted on its current terrain LOD, and outside the asphalt', (t) => {
  preserveOrigin(t);
  const scene = createMeili();
  t.after(() => scene.dispose());
  scene.setQuality('ultra');
  scene.update(0, { z: -718.7 }, 0);
  const surfaces = new Map(terrain(scene).map((mesh) => [mesh.geometry.userData.index, mesh.geometry.userData.step]));
  for (const mesh of pools(scene)) {
    const geometry = mesh.geometry;
    const { aPlant, aShape, position } = geometry.attributes;
    const offset = mesh.material.uniforms.uMeiliPopulationOffset.value + roadState.originZ;
    assert.ok(geometry.instanceCount <= aPlant.count);
    assert.ok(aPlant.array.subarray(0, geometry.instanceCount * 4).every(Number.isFinite));
    assert.ok(aShape.array.subarray(0, geometry.instanceCount * 2).every(Number.isFinite));
    let radius = 0;
    for (let j = 0; j < position.count; j++) radius = Math.max(radius, Math.hypot(position.getX(j), position.getZ(j)));
    for (let i = 0; i < geometry.instanceCount; i++) {
      const u = aPlant.getX(i), z = aPlant.getZ(i) + offset;
      const scale = aPlant.getW(i);
      assert.ok(Math.abs(u) - radius * scale > MEILI_CLEARANCE);
      const step = surfaces.get(Math.floor(z / MEILI_CHUNK));
      assert.ok(step > 0);
      const burial = mesh.name.includes('-bank-') ? 0.24 : 0.06;
      assert.ok(Math.abs(aPlant.getY(i) + burial - meiliSurface(u, z, step)) < 0.0005);
    }
  }
  assert.equal(scene.userData.meili.overflow, 0);
});

test('streaming across long drives/teleports is bounded, disposes evictions and regenerates deterministic scenery', (t) => {
  preserveOrigin(t);
  const scene = createMeili();
  scene.setQuality('low');
  t.after(() => scene.dispose());
  scene.update(0, { z: -1199 }, 0);
  const initial = anchors(scene);
  const old = terrain(scene).map((m) => m.geometry);
  let disposed = 0;
  for (const g of old) g.addEventListener('dispose', () => disposed++);
  const mountainGeometry = massif(scene).geometry;
  const vertexCount = scene.userData.meili.activeVertices;
  for (const absoluteZ of [-14400, -28800, -48000, -1000239, 71377, 19200, -1199]) {
    setOrigin(Math.floor(absoluteZ / 2400) * 2400);
    scene.update(0, { z: absoluteZ - roadState.originZ }, 0);
    assert.equal(terrain(scene).length, 34);
    assert.equal(scene.userData.meili.activeVertices, vertexCount);
    assert.equal(scene.userData.meili.overflow, 0);
    assert.equal(massif(scene).geometry, mountainGeometry);
    assert.ok(scene.userData.meili.instances <= scene.userData.meili.poolCapacity);
    for (const mesh of terrain(scene)) {
      assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
      assert.equal(mesh.position.z + roadState.originZ, mesh.geometry.userData.index * MEILI_CHUNK);
    }
  }
  assert.equal(disposed, old.length);
  assert.deepEqual(anchors(scene), initial);
});

test('all quality tiers change actual geometry/density, dispose replacements, and retain the vertex budget', (t) => {
  preserveOrigin(t);
  const scene = createMeili();
  t.after(() => scene.dispose());
  let previousVertices = 0, previousTrees = 0;
  const counts = [];
  for (const key of Object.keys(MEILI_QUALITY)) {
    const previousMountain = massif(scene)?.geometry;
    let disposed = false;
    previousMountain?.addEventListener('dispose', () => { disposed = true; });
    scene.setQuality(key);
    scene.update(0, { z: -1199 }, 0);
    const stats = scene.userData.meili;
    const q = MEILI_QUALITY[key];
    assert.equal(stats.quality, key);
    assert.equal(stats.chunks, q.ahead + q.behind + 1);
    assert.ok(stats.activeVertices > previousVertices && stats.activeVertices < 160000);
    assert.equal(stats.activeVertices, terrain(scene).reduce((sum, m) => sum + m.geometry.attributes.position.count, 0)
      + massif(scene).geometry.attributes.position.count);
    const trees = pools(scene).filter((m) => m.name.startsWith('meili-tree-'))
      .reduce((sum, m) => sum + m.geometry.instanceCount, 0);
    assert.ok(trees > previousTrees);
    previousVertices = stats.activeVertices;
    previousTrees = trees;
    assert.equal(stats.overflow, 0);
    if (previousMountain) assert.ok(disposed);
    const current = scene.children.map((m) => m.geometry);
    const rebuilds = stats.rebuilds;
    scene.setQuality(key);
    scene.update(0, { z: -1199 }, 0);
    assert.equal(stats.rebuilds, rebuilds);
    assert.deepEqual(scene.children.map((m) => m.geometry), current);
    counts.push(`${key}: ${stats.activeVertices} terrain/massif vertices, ${trees} trees`);
  }
  scene.setQuality('toString');
  scene.update(0, { z: -1199 }, 0);
  assert.equal(scene.userData.meili.quality, 'high');
  t.diagnostic(counts.join('; '));
});

test('disposal releases every retained geometry and shared material exactly once', (t) => {
  preserveOrigin(t);
  const uninitialized = createMeili();
  uninitialized.dispose();
  uninitialized.update(0, { z: 0 }, 0);
  assert.equal(uninitialized.children.length, 0);
  const scene = createMeili();
  scene.update(0, { z: 0 }, 0);
  const geometries = new Set(scene.children.map((mesh) => mesh.geometry));
  const materials = new Set(scene.children.map((mesh) => mesh.material));
  const events = new Map([...geometries, ...materials].map((resource) => [resource, 0]));
  for (const resource of events.keys()) resource.addEventListener('dispose', () => events.set(resource, events.get(resource) + 1));
  scene.dispose();
  scene.dispose();
  scene.setQuality('ultra');
  scene.update(0, { z: -12000 }, 0);
  assert.equal(scene.children.length, 0);
  assert.equal(scene.userData.meili.chunks, 0);
  assert.equal(scene.userData.meili.activeVertices, 0);
  for (const count of events.values()) assert.equal(count, 1);
});

test('procedural conifers have broken snow whorls, and all prop geometry has finite normals and bounds', () => {
  const geometries = [0, 1, 2].map(createMeiliConiferGeometry);
  geometries.push(createMeiliBankGeometry(), createMeiliPostGeometry());
  for (const g of geometries) {
    for (const a of Object.values(g.attributes)) assert.ok(a.array.every(Number.isFinite));
    assert.ok(g.boundingBox && Number.isFinite(g.boundingSphere.radius));
    const n = g.attributes.normal;
    for (let i = 0; i < n.count; i++) assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-6);
  }
  for (const g of geometries.slice(0, 3)) {
    const { aData, aColor } = g.attributes;
    assert.deepEqual(new Set(aData.array), new Set([0, 1, 2]));
    assert.ok(g.boundingBox.max.y > 7 && g.boundingBox.max.y < 12);
    let snow = 0, needles = 0;
    for (let i = 0; i < aData.count; i++) {
      if (aData.getX(i) === 2) { snow++; assert.ok(aColor.getZ(i) > 0.8); }
      if (aData.getX(i) === 1) { needles++; assert.ok(aColor.getZ(i) < 0.2); }
    }
    assert.ok(snow > 100 && needles > snow);
  }
  for (const g of geometries) g.dispose();
});
