import assert from 'node:assert/strict';
import test from 'node:test';
import { createAnji } from './anji.js';
import { Placer } from './materials.js';
import { setRoadScene } from '../config.js';
import { roadState, setOrigin } from '../core/roadmath.js';
import { ANJI_BAMBOO_VARIANTS, ANJI_TREE_VARIANTS, ANJI_CHUNK, anjiPopulation } from './anji-terrain.js';
import { LIGHTING } from '../shaders/common.js';

const terrains = (scene) => scene.group.children.filter((mesh) => mesh.name.startsWith('anji-terrain-'));
const populations = (scene) => scene.group.children.filter((mesh) => mesh.geometry.attributes.aPlant);
const anchors = (scene) => populations(scene).map((mesh) => {
  const data = mesh.geometry.attributes.aPlant;
  const offset = mesh.material.uniforms.uPopulationOffset.value + roadState.originZ;
  return Array.from({ length: mesh.geometry.instanceCount }, (_, i) =>
    [data.getX(i), data.getY(i), data.getZ(i) + offset, data.getW(i)]);
});

test('Anji streaming, origin rebasing, scene switching and density stay bounded', (t) => {
  const previousDocument = globalThis.document;
  const context = {
    beginPath() {}, moveTo() {}, quadraticCurveTo() {}, stroke() {}, fill() {}, ellipse() {},
    fillRect() {}, strokeRect() {}, fillText() {},
  };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  t.after(() => {
    if (previousDocument) globalThis.document = previousDocument;
    else delete globalThis.document;
    setRoadScene('city');
    setOrigin(0);
  });
  setRoadScene('anji');
  setOrigin(0);
  const placer = new Placer();
  const scene = createAnji(placer);
  scene.update(0, { z: -1199 }, 0);
  assert.equal(terrains(scene).length, 25);
  assert.equal(placer.items.length, 4);
  const stoneMaterials = new Set(scene.group.children.filter((mesh) =>
    mesh.name.startsWith('anji-terrain-') || mesh.name.startsWith('anji-rock-')).map((mesh) => mesh.material));
  for (const material of stoneMaterials) {
    assert.doesNotMatch(material.fragmentShader, /cross\(dFdx|inout vec3 N|anjiFracture/);
    assert.match(material.fragmentShader, /anjiWetStone\(vWp, N, albedo, gloss, shin\)/);
  }
  for (const mesh of terrains(scene)) {
    assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite));
  }
  const center = Math.floor(-1199 / ANJI_CHUNK);
  const plants = Array.from({ length: 13 }, (_, i) => anjiPopulation(center - 6 + i)).flat();
  let previous = new Set();
  for (const [quality, density, range, forestRange] of [
    ['low', 0.68, 440, 1000], ['mid', 0.84, 560, 1300], ['high', 0.94, 700, 1550], ['ultra', 1, 840, 1650],
  ]) {
    scene.setQuality(quality);
    scene.update(0, { z: -1199 }, 0);
    const selected = new Set();
    let farBefore = 0, farAfter = 0;
    for (const mesh of populations(scene)) {
      const [, kind, variant] = mesh.name.split('-');
      const { aPlant, aShape } = mesh.geometry.attributes;
      const lod = mesh.material.uniforms.uAnjiLod.value;
      const offset = mesh.material.uniforms.uPopulationOffset.value;
      const expectedProtected = new Set(), actualProtected = new Set();
      for (const plant of plants) {
        if (plant.kind !== kind || plant.variant !== Number(variant)
          || (kind !== 'rock' && plant.qualitySeed > density)) continue;
        const distance = Math.hypot(plant.u, plant.z + 1199);
        if (distance < lod.x - 20 || distance > lod.w + 20
          || (kind === 'tree' && distance > forestRange + 20)) continue;
        if (kind === 'bamboo' && plant.u < 0 && distance > 300) farBefore++;
        if (kind !== 'bamboo' || plant.u > 0 || distance <= 200) {
          expectedProtected.add(`${Math.fround(plant.u)},${Math.fround(plant.z - offset)}`);
        }
      }
      for (let i = 0; i < mesh.geometry.instanceCount; i++) {
        const u = aPlant.getX(i), z = aPlant.getZ(i);
        const distance = Math.hypot(u, z + offset + 1199);
        const cutoff = aShape.getW(i);
        const id = `${u},${z}`;
        selected.add(`${mesh.name}:${id}`);
        if (kind === 'bamboo' && u < 0) {
          assert.ok(cutoff >= 280 && cutoff <= range);
          assert.ok(distance <= cutoff + 20.001, 'fully faded distant plants are not submitted');
          if (distance > 300) farAfter++;
        } else if (kind === 'tree') {
          assert.equal(cutoff, forestRange);
          assert.ok(distance <= cutoff + 20.001);
        } else assert.equal(cutoff, 0, 'right bamboo, rocks and shrubs keep their existing LOD');
        if (kind !== 'bamboo' || u > 0 || distance <= 200) actualProtected.add(id);
      }
      assert.deepEqual(actualProtected, expectedProtected, 'near scenery and right-side populations stay unchanged');
      assert.match(mesh.material.vertexShader, /vAnjiCullDistance = aShape\.w/);
      assert.match(mesh.material.fragmentShader, /smoothstep\(vAnjiCullDistance - 80\.0, vAnjiCullDistance, vPlantDistance\)/);
    }
    assert.ok([...previous].every((id) => selected.has(id)), 'higher quality retains lower-quality plants');
    assert.ok(farAfter < farBefore * 0.25, `${quality}: ${farAfter}/${farBefore} distant left instances`);
    t.diagnostic(`${quality} distant left bamboo: ${farBefore} -> ${farAfter} submitted instances`);
    previous = selected;
  }
  scene.setQuality('mid');
  scene.update(0, { z: -1199 }, 0);
  const before = anchors(scene);
  const beforeGround = terrains(scene).map((mesh) => [mesh.name, mesh.position.z]);
  const versions = populations(scene).map((mesh) => Object.values(mesh.geometry.attributes).map((attribute) => attribute.version));
  scene.update(0, { z: -1198 }, 0);
  assert.deepEqual(populations(scene).map((mesh) => Object.values(mesh.geometry.attributes).map((attribute) => attribute.version)), versions,
    'stationary and sub-cell motion reuse all instance buffers');
  scene.update(0, { z: -1199 }, 0);
  setOrigin(-2400);
  scene.update(0, { z: 1201 }, 0);
  assert.deepEqual(anchors(scene), before);
  assert.deepEqual(terrains(scene).map((mesh) => [mesh.name, mesh.position.z - 2400]), beforeGround);
  let disposed = false;
  terrains(scene).at(-1).geometry.addEventListener('dispose', () => { disposed = true; });
  for (let z = -2400; z >= -19200; z -= 800) {
    setOrigin(Math.floor(z / 2400) * 2400);
    scene.update(0, { z: z - roadState.originZ }, 0);
    assert.equal(terrains(scene).length, 25);
    for (const mesh of populations(scene)) {
      for (const key of ['aPlant', 'aShape', 'aSlope', 'aWidth']) {
        const attribute = mesh.geometry.attributes[key];
        assert.ok(mesh.geometry.instanceCount <= attribute.count);
        assert.ok(attribute.array.subarray(0, mesh.geometry.instanceCount * attribute.itemSize).every(Number.isFinite));
      }
    }
  }
  assert.ok(disposed);
  setRoadScene('city');
  setOrigin(0);
  setRoadScene('anji');
  setOrigin(0);
  scene.update(0, { z: -1199 }, 0);
  assert.deepEqual(anchors(scene), before);
  const count = () => populations(scene).reduce((sum, mesh) => sum + mesh.geometry.instanceCount, 0);
  scene.setQuality('low');
  scene.update(0, { z: -1199 }, 0);
  const low = count();
  scene.setQuality('ultra');
  scene.update(0, { z: -1199 }, 0);
  assert.ok(count() > low * 1.2);
  assert.equal(ANJI_BAMBOO_VARIANTS, 6);
  assert.equal(populations(scene).length, (ANJI_BAMBOO_VARIANTS + ANJI_TREE_VARIANTS) * 3 + 7);
  const heights = [];
  for (let variant = 0; variant < ANJI_BAMBOO_VARIANTS; variant++) {
    const near = scene.group.getObjectByName(`anji-bamboo-${variant}-near`).geometry;
    const middle = scene.group.getObjectByName(`anji-bamboo-${variant}-middle`).geometry;
    const far = scene.group.getObjectByName(`anji-bamboo-${variant}-far`).geometry;
    assert.ok(far.attributes.position.count < near.attributes.position.count / 3);
    const bounds = [];
    for (const geometry of [near, middle, far]) {
      const { position, normal, uv, aData } = geometry.attributes;
      assert.ok(position.array.every(Number.isFinite));
      assert.ok(normal.array.every(Number.isFinite));
      assert.ok(uv.array.every((value) => value >= 0 && value <= 1));
      const atlasCells = new Set();
      for (let i = 0; i < position.count; i++) {
        assert.ok(Math.hypot(position.getX(i), position.getZ(i)) < 5.7, 'canopy fits its clearance radius including sway');
        assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < 1e-5);
        if (aData.getX(i) % 1 > 0.8 && uv.getX(i) % 0.5 === 0 && uv.getY(i) % 0.5 === 0) {
          atlasCells.add(`${uv.getX(i)},${uv.getY(i)}`);
        }
      }
      assert.ok(atlasCells.size >= (geometry === far ? 4 : 8), 'LOD uses its canopy atlas tiles');
      geometry.computeBoundingBox();
      bounds.push(geometry.boundingBox.max.y);
    }
    assert.ok(Math.max(...bounds) - Math.min(...bounds) < 0.1, 'LOD keeps the same culm height');
    heights.push(bounds[0]);
  }
  assert.equal(new Set(heights).size, ANJI_BAMBOO_VARIANTS);
  assert.ok(Math.max(...heights) - Math.min(...heights) > 6, 'young and mature culms differ in height');
  for (let variant = 0; variant < ANJI_TREE_VARIANTS; variant++) {
    const near = scene.group.getObjectByName(`anji-tree-${variant}-near`).geometry;
    const far = scene.group.getObjectByName(`anji-tree-${variant}-far`).geometry;
    assert.ok(far.attributes.position.count < near.attributes.position.count / 4);
    for (const label of ['near', 'middle', 'far']) {
      const { position, normal, uv } = scene.group.getObjectByName(`anji-tree-${variant}-${label}`).geometry.attributes;
      assert.ok(position.array.every(Number.isFinite));
      assert.ok(normal.array.every(Number.isFinite));
      assert.ok(uv.array.every((value) => value >= 0 && value <= 1));
      for (let i = 0; i < position.count; i++) {
        assert.ok(Math.hypot(position.getX(i), position.getZ(i)) < 5.7, 'mixed forest fits its shared clearance radius');
        assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < 1e-5);
      }
    }
  }
  scene.setQuality('high');
  for (const z of [0, -200, -600, -1200]) {
    scene.update(0, { z: z - roadState.originZ }, 0);
    const triangles = populations(scene).reduce((sum, mesh) => sum + mesh.geometry.instanceCount * mesh.geometry.attributes.position.count / 3, 0);
    assert.ok(triangles < 3_600_000, `mixed forest exceeds the per-pass geometry budget at ${z}: ${triangles}`);
    t.diagnostic(`high-quality mixed forest at ${z} m: ${triangles} triangles/pass`);
  }
  const geometry = new Set(), materials = new Set(), textures = new Set();
  scene.group.traverse((mesh) => {
    if (mesh.geometry) geometry.add(mesh.geometry);
    if (mesh.material) {
      materials.add(mesh.material);
      for (const uniform of Object.values(mesh.material.uniforms)) if (uniform.value?.isTexture) textures.add(uniform.value);
    }
  });
  for (const resource of [...geometry, ...materials, ...textures]) resource.dispose();
});

test('Anji valley mist is distant, height-layered and anchored in absolute coordinates', () => {
  assert.match(LIGHTING, /if \(uAnji > 0\.5\) \{/);
  assert.match(LIGHTING, /smoothstep\(140\.0, 650\.0, dist\)/);
  assert.match(LIGHTING, /samplePoint\.z \+ uOriginZ/);
  assert.match(LIGHTING, /samplePoint\.y - bankHeight/);
  assert.match(LIGHTING, /exp\(-layer \* layer\)/);
  assert.match(LIGHTING, /float opticalDepth = dist \* uFogDensity/);
  assert.match(LIGHTING, /float T = exp\(-opticalDepth\)/);
  assert.doesNotMatch(LIGHTING, /uTime|dFdx|dFdy/);
});
