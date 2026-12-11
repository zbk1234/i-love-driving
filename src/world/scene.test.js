import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { ROAD, laneCenter, setRoadScene } from '../config.js';
import { Environment } from '../core/env.js';
import { G } from '../core/globals.js';
import { roadX, roadState, setOrigin } from '../core/roadmath.js';
import { Vehicle } from '../car/vehicle.js';
import { createGlassMaterial } from '../car/glass.js';
import { Traffic } from './traffic.js';
import { createRoad } from './road.js';
import { Placer } from './materials.js';

test('Meili road profile, vehicle placement and clear-weather traffic survive scene changes', (t) => {
  t.after(() => { setRoadScene('city'); setOrigin(0); new Environment(); });
  setRoadScene('city');
  setOrigin(0);
  const highway = structuredClone(ROAD);
  const env = new Environment();
  const player = new Vehicle();
  const traffic = new Traffic();
  const camera = new THREE.Vector3(0, 1.2, 0);
  for (const scene of ['anji', 'meili', 'desert', 'meili', 'city']) {
    setRoadScene(scene);
    setOrigin(roadState.originZ);
    player.resetRoad();
    env.setScene(scene);
    traffic.setScene(scene, player);
    if (scene === 'meili') {
      assert.equal(ROAD.LANES, 1);
      assert.equal(ROAD.EDGE_OUT, 3.65);
      assert.equal(ROAD.HALF_W, 5.6);
      assert.equal(player.cruise * 3.6, 45);
      assert.ok(Math.abs(player.u - laneCenter(0)) < 1e-10);
      assert.equal(traffic.same.length, 5);
      assert.equal(traffic.opp.length, 5);
      assert.ok(traffic.same.some((c) => c.active));
      assert.ok(traffic.opp.some((c) => c.active));
      for (const c of traffic.same.filter((c) => c.active)) {
        assert.ok(c.vDes >= 9.5 && c.vDes <= 13.5);
        assert.ok(c.u > 0 && c.u < ROAD.EDGE_OUT);
        assert.ok(!c.heavy && c.kind !== 'motorcycle');
      }
      for (const c of traffic.opp.filter((c) => c.active)) {
        assert.ok(c.v >= 9 && c.v <= 13);
        assert.ok(c.u < 0 && c.u > -ROAD.EDGE_OUT);
      }
      traffic.update(0, player, camera);
      assert.equal(traffic.spray.geo.instanceCount, 0);
      const x = roadX(-1199);
      setOrigin(-2400);
      assert.ok(Math.abs(roadX(1201) - x) < 1e-10);
      setOrigin(0);
    }
    for (const c of [...traffic.citySame, ...traffic.cityOpp, ...traffic.desertSame, ...traffic.desertOpp, ...traffic.anjiSame, ...traffic.anjiOpp]) {
      if (!traffic.same.includes(c) && !traffic.opp.includes(c)) assert.equal(c.mesh.visible, false);
    }
  }
  assert.deepEqual(ROAD, highway);
  const geometries = new Set(), materials = new Set();
  traffic.group.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material) materials.add(object.material);
  });
  geometries.add(traffic._emptyGeometry);
  for (const { high, low } of traffic._geometryCache.values()) {
    geometries.add(high);
    geometries.add(low);
  }
  geometries.forEach((g) => g.dispose());
  materials.forEach((m) => m.dispose());
});

test('snow shoulders and clear glass share the scene flag without wet-road fallthrough', () => {
  const glass = createGlassMaterial();
  const road = createRoad(new Placer());
  assert.equal(glass.uniforms.uMeili, G.uMeili);
  assert.equal(road.material.uniforms.uMeili, G.uMeili);
  assert.match(glass.fragmentShader, /if \(uDesert > 0\.5 \|\| uMeili > 0\.5\)/);
  const dryBranch = road.material.fragmentShader.split('if (uMeili > 0.5) {')[1].split('// ---- 积水')[0];
  assert.match(dryBranch, /vec2\(u, P\.z \+ uOriginZ\)/);
  assert.match(dryBranch, /stones/);
  assert.match(dryBranch, /pores/);
  assert.match(dryBranch, /wheelWear/);
  assert.match(dryBranch, /brokenSnow/);
  assert.match(dryBranch, /shoulderNoise\(vec2\(sign\(u\)/);
  assert.match(dryBranch, /snowColor/);
  assert.match(dryBranch, /dirtySnow/);
  assert.match(dryBranch, /fwidth\(ground\)/);
  assert.match(dryBranch, /return;/);
  assert.doesNotMatch(dryBranch, /tRefl|ripples\(/);
  glass.dispose();
  road.mesh.geometry.dispose();
  road.material.dispose();
});
