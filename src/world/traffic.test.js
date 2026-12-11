import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { CAR, ROAD, laneCenter, setRoadScene } from '../config.js';
import { G, TRAFFIC_LIGHTS } from '../core/globals.js';
import { roadX, roadYaw, setOrigin } from '../core/roadmath.js';
import { Traffic } from './traffic.js';
import { SPECS, PAINTS, brakeLightZ } from './vehicles.js';
import { MOTORCYCLE_SPEC } from './motorcycle.js';

const randomFrom = (seed) => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};

function fixture(t, seed = 42) {
  setRoadScene('city');
  setOrigin(0);
  const traffic = new Traffic({ random: randomFrom(seed) });
  t.after(() => {
    const geometries = new Set([traffic._emptyGeometry]);
    for (const { high, low } of traffic._geometryCache.values()) {
      geometries.add(high);
      geometries.add(low);
    }
    geometries.forEach((g) => g.dispose());
    const materials = new Set();
    traffic.group.traverse((o) => { if (o.material) materials.add(o.material); });
    materials.forEach((m) => m.dispose());
    G.uTrafficHeadCount.value = 0;
    setRoadScene('city');
    setOrigin(0);
  });
  return traffic;
}

const player = () => ({ u: laneCenter(1), z: 0, x: roadX(0) + laneCenter(1), speed: 22 });
const appearance = (c) => `${c.kind}:${c.paint}:${c.variant}`;

test('scene-weighted random traffic covers all car types without a fixed repeating order', (t) => {
  const traffic = fixture(t);
  const c = traffic.same[0];
  const kinds = new Set();
  const colours = new Set();
  let repeats = 0;
  let previous;
  for (let i = 0; i < 1500; i++) {
    traffic._randomize(c);
    kinds.add(c.kind);
    colours.add(c.paint);
    const current = appearance(c);
    if (current === previous) repeats++;
    previous = current;
    assert.equal(c.spec, SPECS[c.kind]);
    assert.ok(c.paint >= 0 && c.paint < PAINTS.length);
    assert.ok(c.variant >= 0 && c.variant < 3);
    assert.ok(c.headway >= 1.15 && c.headway <= 1.75);
  }
  assert.deepEqual([...kinds].sort(), Object.keys(SPECS).sort());
  assert.ok(colours.size >= 6);
  assert.equal(repeats, 0);
  assert.ok([...traffic._appearances.values()].every((looks) => looks.length <= 6));
});

test('random seeds reproduce fleets while different seeds change their ordering and appearance', (t) => {
  const a = fixture(t, 17);
  const b = fixture(t, 17);
  const c = fixture(t, 18);
  for (const traffic of [a, b, c]) for (const car of traffic.same) traffic._randomize(car);
  assert.deepEqual(a.same.map(appearance), b.same.map(appearance));
  assert.notDeepEqual(a.same.map(appearance), c.same.map(appearance));
});

test('rural scenes keep small vehicles and safe lane placement, desert remains sparse', (t) => {
  const traffic = fixture(t);
  const p = player();
  const cam = new THREE.Vector3(p.x, 1.2, p.z);
  for (const scene of ['city', 'anji', 'meili', 'desert', 'city']) {
    setRoadScene(scene);
    p.u = laneCenter(0);
    p.speed = ROAD.CRUISE_SPEED / 3.6;
    traffic.setScene(scene, p);
    assert.equal(traffic.same.length, scene === 'city' ? 16 : scene === 'desert' ? 4 : 5);
    assert.equal(traffic.opp.length, scene === 'city' ? 12 : scene === 'desert' ? 3 : 5);
    const allowed = scene === 'desert'
      ? ['sedan', 'suv', 'wagon', 'pickup', 'truck', 'motorcycle']
      : scene === 'city' ? Object.keys(SPECS) : ['sedan', 'suv', 'hatchback', 'wagon', 'van'];
    for (const list of [traffic.same, traffic.opp]) {
      assert.ok(list.some((c) => c.active));
      for (const c of list) assert.ok(allowed.includes(c.kind));
      for (const c of list.filter((c) => c.active)) {
        assert.ok(c.u * c.dir > 0);
        assert.ok(Math.abs(c.u) + c.spec.wid / 2 < ROAD.EDGE_OUT + 0.01);
        assert.equal(c.mesh.position.z, c.z);
        assert.ok(Math.abs(c.mesh.position.x - roadX(c.z) - c.u) < 1e-9);
        if (c.heavy && ROAD.LANES > 1) assert.ok(Math.abs(c.u) > laneCenter(0) + 1);
        if (Math.abs(c.u - p.u) < 2.2) assert.ok(Math.abs(c.z - p.z) >= 60);
      }
      const active = list.filter((c) => c.active);
      for (const c of active) for (const o of active) {
        if (c !== o && Math.abs(c.u - o.u) < 2.2) assert.ok(Math.abs(c.z - o.z) >= (c.dir > 0 ? 55 : 60));
      }
    }
    for (const c of traffic._cars) if (![...traffic.same, ...traffic.opp].includes(c)) assert.equal(c.mesh.visible, false);
    traffic.update(0, p, cam);
    assert.ok(traffic.lights.geo.instanceCount <= traffic.lights.capacity);
    assert.ok(traffic.spray.geo.instanceCount <= traffic.spray.capacity);
  }
});

test('recycled cars get a new appearance only while hidden and enter at their actual road position', (t) => {
  const traffic = fixture(t);
  const p = player();
  const c = traffic.same[0];
  traffic.reset(p);
  for (let cycle = 0; cycle < 15; cycle++) {
    assert.equal(c.active, true);
    const previous = appearance(c);
    c.z = p.z + 300;
    traffic.update(0, p, new THREE.Vector3(p.x, 1.2, p.z));
    assert.equal(c.active, false);
    assert.equal(c.mesh.visible, false);
    assert.equal(appearance(c), previous);
    for (let tries = 0; tries < 100 && !c.active; tries++) traffic._spawnSame(c, p);
    assert.equal(c.active, true);
    assert.notEqual(appearance(c), previous);
    assert.equal(c.mesh.position.z, c.z);
    assert.equal(c.mesh.rotation.y, roadYaw(c.z));
    const key = `${c.kind}:${c.paint}:${c.variant}`;
    assert.equal(c.geometries, traffic._geometryCache.get(key));
  }
});

test('detail switching preserves appearance and has distance hysteresis in both directions', (t) => {
  const traffic = fixture(t);
  const p = player();
  traffic.reset(p);
  const c = traffic.same.find((c) => c.active && c.kind !== 'motorcycle');
  const point = c.mesh.position.clone();
  const cameraAt = (d) => point.clone().add(new THREE.Vector3(d, 1, 0));
  const look = appearance(c);
  traffic._updateDetail(c, cameraAt(90));
  assert.equal(c.mesh.geometry, c.geometries.high);
  traffic._updateDetail(c, cameraAt(110));
  assert.equal(c.mesh.geometry, c.geometries.high);
  traffic._updateDetail(c, cameraAt(121));
  assert.equal(c.mesh.geometry, c.geometries.low);
  traffic._updateDetail(c, cameraAt(100));
  assert.equal(c.mesh.geometry, c.geometries.low);
  traffic._updateDetail(c, cameraAt(94));
  assert.equal(c.mesh.geometry, c.geometries.high);
  assert.equal(appearance(c), look);
  assert.ok(c.geometries.high.getAttribute('position').count > c.geometries.low.getAttribute('position').count);
  const o = traffic.opp.find((c) => c.active);
  traffic._updateDetail(o, o.mesh.position);
  assert.equal(o.mesh.geometry, o.geometries.high);
});

test('high brake light sprites stay attached to the actual rear glass or pickup cab', (t) => {
  const traffic = fixture(t);
  const p = player();
  const c = traffic.same[0];
  for (const kind of Object.keys(SPECS)) for (const dir of [1, -1]) {
    Object.assign(c, { kind, spec: SPECS[kind], active: true, brake: 1, blink: 0, dir });
    c.mesh.position.set(p.u, 0, -20);
    c.mesh.rotation.y = dir > 0 ? 0 : Math.PI;
    traffic._updateSprites(p, new THREE.Vector3(p.x, 1.2, p.z));
    assert.equal(traffic.lights.geo.instanceCount, 5);
    const pos = traffic.lights.buffers.iPos.array;
    assert.ok(Math.abs(pos[12] - p.u) < 1e-5);
    assert.ok(Math.abs(pos[13] - c.spec.top) < 1e-5);
    assert.ok(Math.abs(pos[14] - (-20 + dir * (brakeLightZ(c.spec, kind) + 0.003))) < 1e-5);
  }
});

test('headlight illumination and compact glows follow both lamp centers on curved roads', (t) => {
  const traffic = fixture(t);
  const cam = new THREE.Vector3(roadX(0) + laneCenter(0), 1.2, 0);
  const c = traffic.opp[0];
  for (const kind of Object.keys(SPECS)) for (const dir of [1, -1]) {
    Object.assign(c, { kind, spec: SPECS[kind], dir, active: true, led: true, brake: 0, blink: 0 });
    c.mesh.position.set(roadX(-25) + dir * laneCenter(0), 0, -25);
    c.mesh.rotation.y = roadYaw(-25) + (dir < 0 ? Math.PI : 0);
    traffic._updateSprites(player(), cam);
    assert.equal(G.uTrafficHeadCount.value, 1);
    assert.equal(traffic.lights.geo.instanceCount, 4);
    const pos = traffic.lights.buffers.iPos.array;
    const center = G.uTrafficHeadPos.value[0];
    assert.ok(Math.abs(center.x - (pos[3] + pos[9]) / 2) < 1e-5);
    assert.ok(Math.abs(center.y - (pos[4] + pos[10]) / 2) < 1e-5);
    assert.ok(Math.abs(center.z - (pos[5] + pos[11]) / 2) < 1e-5);
    assert.equal(center.w, c.spec.head[0]);
    const forward = G.uTrafficHeadDir.value[0];
    assert.ok(Math.abs(forward.length() - 1) < 1e-9);
    assert.ok(Math.abs(forward.x + Math.sin(c.mesh.rotation.y)) < 1e-9);
    assert.ok(Math.abs(forward.y + Math.cos(c.mesh.rotation.y)) < 1e-9);
    assert.ok(traffic.lights.buffers.iSize.array[1] < c.spec.head[1] * 1.2);
    assert.equal(traffic.lights.mesh.material.depthTest, true);
    assert.equal(traffic.lights.mesh.material.depthWrite, false);
  }
});

test('a motorcycle uses its single real front lamp position for surface illumination', (t) => {
  const traffic = fixture(t), cam = new THREE.Vector3(0, 1.2, 0);
  const c = traffic.opp[0];
  Object.assign(c, { kind: 'motorcycle', spec: MOTORCYCLE_SPEC, active: true, led: false, brake: 0, blink: 0 });
  c.mesh.position.set(-3, 0, -15);
  c.mesh.rotation.y = Math.PI;
  traffic._updateSprites(player(), cam);
  assert.equal(traffic.lights.geo.instanceCount, 2);
  assert.equal(G.uTrafficHeadCount.value, 1);
  const center = G.uTrafficHeadPos.value[0], pos = traffic.lights.buffers.iPos.array;
  assert.equal(center.w, 0);
  assert.ok(Math.abs(center.x - pos[3]) < 1e-5);
  assert.ok(Math.abs(center.y - pos[4]) < 1e-5);
  assert.ok(Math.abs(center.z - pos[5]) < 1e-5);
  assert.ok(G.uTrafficHeadColor.value[0].r > G.uTrafficHeadColor.value[0].b);
});

test('surface headlights reuse bounded nearest-car slots and clear when cars disappear', (t) => {
  const traffic = fixture(t);
  const cam = new THREE.Vector3(0, 1.2, 0);
  const slots = [...G.uTrafficHeadPos.value];
  traffic.same.forEach((c, i) => {
    Object.assign(c, { kind: 'sedan', spec: SPECS.sedan, active: true, led: true });
    c.mesh.position.set(0, 0, -(i + 1) * 5);
    c.mesh.rotation.y = Math.PI;
  });
  traffic._updateHeadlights(cam);
  assert.equal(G.uTrafficHeadCount.value, TRAFFIC_LIGHTS);
  for (let i = 0; i < TRAFFIC_LIGHTS; i++) {
    assert.equal(G.uTrafficHeadPos.value[i], slots[i]);
    assert.ok(Math.abs(slots[i].z - (-(i + 1) * 5 + SPECS.sedan.len / 2 + 0.033)) < 1e-9);
    assert.ok(G.uTrafficHeadColor.value[i].r > 0);
  }
  for (const c of traffic.same) c.active = false;
  traffic._updateHeadlights(cam);
  assert.equal(G.uTrafficHeadCount.value, 0);
});

test('headlight strength fades before the distance limit and respects sparse daylight traffic', (t) => {
  const traffic = fixture(t);
  const c = traffic.same[0], cam = new THREE.Vector3();
  Object.assign(c, { kind: 'sedan', spec: SPECS.sedan, active: true, led: true });
  c.mesh.position.set(0, 0, -90);
  traffic._updateHeadlights(cam);
  const night = G.uTrafficHeadColor.value[0].r;
  c.mesh.position.z = -120;
  traffic._updateHeadlights(cam);
  assert.ok(Math.abs(G.uTrafficHeadColor.value[0].r - night * 0.5) < 1e-9);
  c.mesh.position.z = -139;
  traffic._updateHeadlights(cam);
  assert.ok(G.uTrafficHeadColor.value[0].r < night * 0.002);
  c.mesh.position.z = -140;
  traffic._updateHeadlights(cam);
  assert.equal(G.uTrafficHeadCount.value, 0);
  c.mesh.position.z = -90;
  traffic.scene = 'desert';
  traffic._updateHeadlights(cam);
  assert.ok(Math.abs(G.uTrafficHeadColor.value[0].r - night * 0.18) < 1e-9);
});

test('cars share cached detail geometries rather than allocating a new model on every spawn', (t) => {
  const traffic = fixture(t);
  const p = player();
  traffic.reset(p);
  const a = traffic.same.find((c) => c.active);
  const b = traffic.same.find((c) => c !== a);
  Object.assign(b, { kind: a.kind, paint: a.paint, variant: a.variant, spec: a.spec });
  const count = traffic._geometryCache.size;
  traffic._show(b);
  assert.equal(b.geometries, a.geometries);
  assert.equal(b.mesh.geometry, a.geometries.low);
  assert.equal(traffic._geometryCache.size, count);
});

test('adaptive cruise, collision bounds, rebase and dynamic sprites retain valid state', (t) => {
  const traffic = fixture(t);
  const p = player();
  traffic.reset(p);
  const c = traffic.same.find((c) => c.active);
  for (const o of traffic.same) if (o !== c) { o.active = false; o.mesh.visible = false; }
  c.u = c.targetU = p.u;
  c.z = p.z - 25;
  c.v = 15;
  assert.equal(traffic.leadFor(p.u, p.z).gap, 25 - (c.spec.len + CAR.LEN) / 2);
  assert.equal(traffic.gapFree(p.u, c.z), false);
  assert.equal(traffic.collide(p.u, c.z).car, c);
  const oldZ = c.z;
  traffic.shiftZ(2400);
  p.z += 2400;
  assert.equal(c.z, oldZ + 2400);
  const rain = G.uRain.value;
  t.after(() => { G.uRain.value = rain; });
  G.uRain.value = 1;
  const cam = new THREE.Vector3(p.x, 1.2, p.z);
  for (let i = 0; i < 120; i++) traffic.update(1 / 30, p, cam);
  for (const car of [...traffic.same, ...traffic.opp].filter((car) => car.active)) {
    for (const value of [car.u, car.z, car.v, ...car.mesh.position.toArray(), car.mesh.rotation.y]) assert.ok(Number.isFinite(value));
  }
  for (const set of [traffic.lights, traffic.spray]) {
    assert.ok(set.geo.instanceCount <= set.capacity);
    for (const attr of Object.values(set.buffers)) assert.ok(attr.array.every(Number.isFinite));
  }
});
