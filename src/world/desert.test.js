import assert from 'node:assert/strict';
import test from 'node:test';
import { createDesert } from './desert.js';
import { Placer } from './materials.js';
import { roadState, setOrigin } from '../core/roadmath.js';

const terrain = (desert) => desert.group.children.filter((mesh) => mesh.name.startsWith('desert-terrain-'));
const populations = (desert) => desert.group.children.filter((mesh) => mesh.geometry.attributes.aPlant);

function anchors(desert) {
  return populations(desert).map((mesh) => {
    const data = mesh.geometry.attributes.aPlant;
    const offset = mesh.material.uniforms.uPopulationOffset.value + roadState.originZ;
    return Array.from({ length: mesh.geometry.instanceCount }, (_, i) => [
      data.getX(i), data.getY(i), data.getZ(i) + offset, data.getW(i),
    ]);
  });
}

test('desert streaming, rebasing and LOD stay bounded and deterministic', () => {
  setOrigin(0);
  const placer = new Placer();
  const desert = createDesert(placer);
  desert.update(0, { z: -1199 }, 0);
  assert.equal(terrain(desert).length, 53);
  assert.equal(placer.items.length, 1);
  for (const mesh of terrain(desert)) {
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite));
  }

  const before = anchors(desert);
  const groundBefore = terrain(desert).map((mesh) => [mesh.name, mesh.position.z]);
  setOrigin(-2400);
  desert.update(0, { z: 1201 }, 0);
  assert.deepEqual(anchors(desert), before);
  assert.deepEqual(terrain(desert).map((mesh) => [mesh.name, mesh.position.z - 2400]), groundBefore);

  const oldGeometry = terrain(desert).at(-1).geometry;
  let disposed = false;
  oldGeometry.addEventListener('dispose', () => { disposed = true; });
  for (let z = -2400; z >= -14400; z -= 400) {
    setOrigin(Math.floor(z / 2400) * 2400);
    desert.update(0, { z: z - roadState.originZ }, 0);
    assert.equal(terrain(desert).length, 53);
    for (const mesh of populations(desert)) {
      const { aPlant } = mesh.geometry.attributes;
      assert.ok(mesh.geometry.instanceCount <= aPlant.count, mesh.name);
      assert.ok(aPlant.array.subarray(0, mesh.geometry.instanceCount * 4).every(Number.isFinite), mesh.name);
    }
  }
  assert.ok(disposed);
  setOrigin(0);
  desert.update(0, { z: -1199 }, 0);
  assert.deepEqual(anchors(desert), before);

  const grassCount = () => populations(desert).filter((mesh) => mesh.name.startsWith('desert-grass'))
    .reduce((total, mesh) => total + mesh.geometry.instanceCount, 0);
  desert.setQuality('low');
  desert.update(0, { z: -1199 }, 0);
  const low = grassCount();
  desert.setQuality('ultra');
  desert.update(0, { z: -1199 }, 0);
  assert.ok(grassCount() > low);
  for (let variant = 0; variant < 3; variant++) {
    const near = desert.group.getObjectByName(`desert-cactus-${variant}-near`).geometry;
    const far = desert.group.getObjectByName(`desert-cactus-${variant}-far`).geometry;
    assert.ok(far.attributes.position.count < near.attributes.position.count / 3);
  }
  const geometries = new Set();
  const materials = new Set();
  desert.group.traverse((mesh) => {
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) materials.add(mesh.material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
});
