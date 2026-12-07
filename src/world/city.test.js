import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createCity } from './city.js';
import { CITY_COLUMNS, cityHeight } from './city-terrain.js';
import { ROAD, setRoadScene } from '../config.js';
import { G } from '../core/globals.js';
import { roadState, roadX, setOrigin } from '../core/roadmath.js';

const terrain = (city) => city.group.children.filter((mesh) => mesh.name.startsWith('city-terrain-'));
const pools = (city) => city.group.children.filter((mesh) => mesh.geometry.attributes.aAnchor);
const buildings = (city) => pools(city).filter((m) => /city-(residential|office)-/.test(m.name));

function dispose(city) {
  const materials = new Set();
  for (const mesh of city.group.children) {
    mesh.geometry.dispose();
    materials.add(mesh.material);
  }
  for (const material of materials) material.dispose();
}

function snapshot(city, meshes = pools(city)) {
  return meshes.map((mesh) => {
    const { aAnchor, aSize } = mesh.geometry.attributes;
    const absoluteOffset = mesh.material.uniforms.uCityOffset.value + roadState.originZ;
    return [mesh.name, Array.from({ length: mesh.geometry.instanceCount }, (_, i) => [
      aAnchor.getX(i), aAnchor.getY(i), aAnchor.getZ(i) + absoluteOffset, aAnchor.getW(i),
      aSize.getX(i), aSize.getY(i), aSize.getZ(i), aSize.getW(i),
    ])];
  });
}

function uniqueAnchors(city, meshes) {
  return new Set(snapshot(city, meshes).flatMap(([, entries]) => entries.map((entry) => JSON.stringify(entry))));
}

function finitePools(city) {
  for (const mesh of pools(city)) {
    const { aAnchor, aSize } = mesh.geometry.attributes;
    assert.equal(aAnchor.usage, THREE.DynamicDrawUsage);
    assert.equal(aSize.usage, THREE.DynamicDrawUsage);
    assert.ok(mesh.geometry.instanceCount <= aAnchor.count, mesh.name);
    assert.equal(aAnchor.count, aSize.count);
    for (const attr of [aAnchor, aSize]) {
      assert.ok(attr.array.subarray(0, mesh.geometry.instanceCount * 4).every(Number.isFinite));
    }
    assert.equal(mesh.visible, mesh.geometry.instanceCount > 0);
    if (mesh.visible) {
      assert.ok(Number.isFinite(mesh.geometry.boundingSphere.radius));
      assert.ok(mesh.frustumCulled);
    }
  }
}

test('createCity API defers chunks and shares world lighting/weather without a Placer', () => {
  setOrigin(0);
  const city = createCity();
  try {
    assert.deepEqual(Object.keys(city).sort(), ['group', 'setQuality', 'update']);
    assert.equal(city.group.name, 'city');
    assert.equal(terrain(city).length, 0);
    assert.equal(pools(city).length, 8);
    city.setQuality('high');
    city.update(0, { z: -719 }, 12.5);
    assert.equal(terrain(city).length, 15);
    assert.equal(city.group.children.length, 23);
    const indices = terrain(city).map((m) => Number(m.name.slice('city-terrain-'.length)));
    assert.equal(Math.min(...indices), -13);
    assert.equal(Math.max(...indices), 1);
    for (const mesh of city.group.children) {
      for (const key of ['uRain', 'uOriginZ', 'uFogColor', 'uWindowGlow', 'uRoadCurve']) {
        assert.equal(mesh.material.uniforms[key], G[key]);
      }
    }
    for (const mesh of pools(city)) assert.equal(mesh.material.uniforms.uCityTime.value, 12.5);
    finitePools(city);
  } finally { dispose(city); }
});

test('origin rebasing changes only transforms/uniforms, not population or buffer uploads', () => {
  setOrigin(0);
  const city = createCity();
  try {
    city.update(0, { z: -1199 }, 0);
    const before = snapshot(city);
    const groundBefore = terrain(city).map((m) => [m.name, m.position.z]);
    const attributes = pools(city).map((m) => [m.geometry.attributes.aAnchor, m.geometry.attributes.aAnchor.version]);
    setOrigin(-2400);
    city.update(0, { z: 1201 }, 1);
    assert.deepEqual(snapshot(city), before);
    assert.deepEqual(terrain(city).map((m) => [m.name, m.position.z - 2400]), groundBefore);
    pools(city).forEach((m, i) => {
      assert.equal(m.geometry.attributes.aAnchor, attributes[i][0]);
      assert.equal(m.geometry.attributes.aAnchor.version, attributes[i][1]);
      assert.equal(m.position.z, m.material.uniforms.uCityOffset.value);
    });
    city.update(1 / 60, { z: 1200 }, 1.016);
    pools(city).forEach((m, i) => assert.equal(m.geometry.attributes.aAnchor.version, attributes[i][1]));
    finitePools(city);
  } finally { dispose(city); setOrigin(0); }
});

test('long forward/reverse travel and teleports bound all meshes/instances and dispose evictions', (t) => {
  setOrigin(0);
  const city = createCity();
  try {
    city.update(0, { z: -719 }, 0);
    const before = snapshot(city);
    let disposed = 0, tracked = 0;
    const watched = new Set();
    const watch = () => {
      for (const mesh of terrain(city)) {
        if (watched.has(mesh.geometry)) continue;
        watched.add(mesh.geometry);
        tracked++;
        mesh.geometry.addEventListener('dispose', () => { disposed++; });
      }
    };
    watch();
    const poolGeometry = pools(city).map((m) => m.geometry);
    const capacity = pools(city).map((m) => m.geometry.attributes.aAnchor.count);
    const route = [];
    for (let z = -960; z >= -24000; z -= 480) route.push(z);
    for (let z = -24000; z <= 24000; z += 2400) route.push(z);
    route.push(1e7, -1e7, -719);
    let peak = 0;
    for (const z of route) {
      setOrigin(Math.floor(z / 2400) * 2400);
      city.update(0, { z: z - roadState.originZ }, 0);
      assert.equal(terrain(city).length, 15);
      assert.equal(city.group.children.length, 23);
      assert.equal(new Set(terrain(city).map((m) => m.name)).size, 15);
      pools(city).forEach((m, i) => {
        assert.equal(m.geometry, poolGeometry[i]);
        assert.equal(m.geometry.attributes.aAnchor.count, capacity[i]);
      });
      watch();
      assert.equal(tracked - disposed, 15);
      finitePools(city);
      peak = Math.max(peak, pools(city).reduce((n, m) => n + m.geometry.instanceCount, 0));
    }
    assert.deepEqual(snapshot(city), before);
    assert.ok(disposed > 100);
    t.diagnostic(`15 cached chunks, 8 fixed pools; ${disposed} geometries disposed; peak ${peak} submitted instances`);
  } finally { dispose(city); setOrigin(0); }
});

test('quality uses cheaper proxies and stable plant subsets without losing the base skyline', () => {
  setOrigin(0);
  const city = createCity();
  try {
    city.setQuality('low');
    city.update(0, { z: -719 }, 0);
    const lowSkyline = uniqueAnchors(city, buildings(city));
    const lowPlants = uniqueAnchors(city, pools(city).filter((m) => /city-(tree|shrub)-/.test(m.name)));
    const lowGroundVertices = terrain(city).reduce((n, m) => n + m.geometry.attributes.position.count, 0);
    const lowDetail = buildings(city).filter((m) => m.name.endsWith('near'))
      .reduce((n, m) => n + m.geometry.instanceCount, 0);
    const lowSnapshot = snapshot(city);
    let replaced = 0;
    for (const mesh of terrain(city)) mesh.geometry.addEventListener('dispose', () => { replaced++; });
    city.setQuality('ultra');
    city.update(0, { z: -719 }, 0);
    const highSkyline = uniqueAnchors(city, buildings(city));
    const highPlants = uniqueAnchors(city, pools(city).filter((m) => /city-(tree|shrub)-/.test(m.name)));
    assert.deepEqual(lowSkyline, highSkyline);
    assert.ok(lowSkyline.size > 100);
    for (const plant of lowPlants) assert.ok(highPlants.has(plant));
    assert.ok(highPlants.size > lowPlants.size);
    assert.ok(terrain(city).reduce((n, m) => n + m.geometry.attributes.position.count, 0) > lowGroundVertices);
    assert.ok(buildings(city).filter((m) => m.name.endsWith('near'))
      .reduce((n, m) => n + m.geometry.instanceCount, 0) > lowDetail);
    assert.ok(replaced > 0);
    for (const kind of ['residential', 'office', 'tree', 'shrub']) {
      const near = city.group.getObjectByName(`city-${kind}-near`);
      const far = city.group.getObjectByName(`city-${kind}-far`);
      assert.ok(far.geometry.attributes.position.count < near.geometry.attributes.position.count / 2);
      const nl = near.material.uniforms.uCityLod.value, fl = far.material.uniforms.uCityLod.value;
      assert.equal(nl.z, fl.x);
      assert.equal(nl.w, fl.y);
    }
    for (const key of ['mid', 'high', 'low']) {
      city.setQuality(key);
      city.update(0, { z: -719 }, 0);
      finitePools(city);
    }
    assert.deepEqual(snapshot(city), lowSnapshot);
    city.setQuality('unknown');
    city.update(0, { z: -719 }, 0);
    assert.equal(city.group.getObjectByName('city-office-near').material.uniforms.uCityLod.value.z, 280);
  } finally { dispose(city); }
});

test('mixed terrain LODs share exact edge heights/normals and conservative bounds', () => {
  setOrigin(0);
  const city = createCity();
  try {
    city.update(0, { z: -1199 }, 0);
    const tiles = terrain(city).sort((a, b) => a.position.z - b.position.z);
    for (let i = 0; i < tiles.length; i++) {
      const mesh = tiles[i], { position, normal } = mesh.geometry.attributes;
      assert.ok(position.array.every(Number.isFinite));
      assert.ok(normal.array.every(Number.isFinite));
      assert.ok(mesh.geometry.boundingBox.min.x <= -2015 && mesh.geometry.boundingBox.max.x >= 2015);
      for (let vertex = 0; vertex < position.count; vertex++) {
        const expected = cityHeight(position.getX(vertex), mesh.position.z + position.getZ(vertex));
        assert.ok(Math.abs(position.getY(vertex) - expected) < 2e-6);
      }
      if (i === tiles.length - 1) continue;
      const next = tiles[i + 1].geometry.attributes;
      for (let col = 0; col < CITY_COLUMNS.length; col++) {
        const end = position.count - CITY_COLUMNS.length + col;
        assert.equal(position.getX(end), next.position.getX(col));
        assert.equal(position.getY(end), next.position.getY(col));
        assert.equal(normal.getX(end), next.normal.getX(col));
        assert.equal(normal.getY(end), next.normal.getY(col));
        assert.equal(normal.getZ(end), next.normal.getZ(col));
      }
    }
  } finally { dispose(city); }
});

test('rigid buildings follow only the anchor and culling includes full transformed roofs', () => {
  setRoadScene('city');
  setOrigin(-7200);
  const city = createCity();
  try {
    city.update(0, { z: 1201 }, 0);
    for (const mesh of buildings(city)) {
      assert.ok(mesh.material.vertexShader.includes('roadX(iz) + aAnchor.x + p.x'));
      assert.ok(!mesh.material.vertexShader.includes('roadDX(iz)'));
      const { aAnchor, aSize, position } = mesh.geometry.attributes;
      const box = mesh.geometry.boundingBox;
      for (let i = 0; i < mesh.geometry.instanceCount; i++) {
        const z = aAnchor.getZ(i) + mesh.position.z;
        for (let vertex = 0; vertex < position.count; vertex++) {
          const point = new THREE.Vector3(
            roadX(z) + aAnchor.getX(i) + position.getX(vertex) * aSize.getX(i),
            aAnchor.getY(i) + position.getY(vertex) * aSize.getY(i),
            aAnchor.getZ(i) + position.getZ(vertex) * aSize.getZ(i),
          );
          assert.ok(box.containsPoint(point));
        }
      }
    }
  } finally { dispose(city); setOrigin(0); }
});

test('independent city instances survive hidden scene switches, quality changes and rebases', () => {
  const previous = { ...ROAD };
  setOrigin(0);
  const first = createCity(), second = createCity();
  try {
    first.update(0, { z: -719 }, 0);
    second.update(0, { z: -719 }, 0);
    const before = snapshot(first);
    assert.deepEqual(snapshot(second), before);
    const sharedUniforms = { rain: G.uRain.value, origin: G.uOriginZ.value, curve: G.uRoadCurve.value.toArray() };
    first.group.visible = false;
    setRoadScene('anji');
    setOrigin(-2400);
    second.setQuality('low');
    second.update(0, { z: -300 }, 5);
    assert.equal(first.group.getObjectByName('city-office-near').material.uniforms.uCityLod.value.z, 280);
    assert.equal(first.group.getObjectByName('city-office-near').material.uniforms.uCityTime.value, 0);
    setRoadScene('city');
    first.group.visible = true;
    first.update(0, { z: 1681 }, 6);
    assert.deepEqual(snapshot(first), before);
    assert.deepEqual({ rain: G.uRain.value, origin: G.uOriginZ.value, curve: G.uRoadCurve.value.toArray() }, sharedUniforms);
    finitePools(first);
    finitePools(second);
  } finally {
    dispose(first); dispose(second);
    Object.assign(ROAD, previous);
    setOrigin(0);
  }
});
