import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { MEILI_SUN_DIR } from '../config.js';
import {
  MEILI_CHUNK, MEILI_COLUMNS, MEILI_CLEARANCE, MEILI_GROUND_Y, MEILI_QUALITY,
  MEILI_MASSIF_BOUNDS, meiliQuality, meiliTerrainStep, meiliHeight, meiliSurface,
  meiliPopulation, meiliMountainHeight, meiliSnowCover,
  createMeiliTerrainGeometry, createMeiliMassifGeometry,
} from './meili-terrain.js';

function validGeometry(geometry) {
  const count = geometry.attributes.position.count;
  for (const attribute of Object.values(geometry.attributes)) {
    assert.equal(attribute.count, count);
    assert.ok(attribute.array.every(Number.isFinite));
  }
  for (const index of geometry.index.array) assert.ok(index >= 0 && index < count);
  const { normal, position } = geometry.attributes;
  const point = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < 1e-6);
    point.fromBufferAttribute(position, i);
    assert.ok(geometry.boundingBox.containsPoint(point));
    assert.ok(point.distanceTo(geometry.boundingSphere.center) <= geometry.boundingSphere.radius + 1e-7);
  }
}

test('snow valley is deterministic, nonuniform, and safely below the complete asphalt corridor', () => {
  assert.ok(Object.isFrozen(MEILI_COLUMNS));
  for (let i = 1; i < MEILI_COLUMNS.length; i++) assert.ok(MEILI_COLUMNS[i] > MEILI_COLUMNS[i - 1]);
  assert.ok(MEILI_COLUMNS.includes(5.6) && MEILI_COLUMNS.includes(6.2));
  assert.ok(MEILI_COLUMNS.includes(6.8) && MEILI_COLUMNS.includes(7.8));
  const outerHeights = [];
  for (const z of [-1000023.4, -19731, -240, -0.001, 0, 13.3, 249, 3189, 1000023.4]) {
    for (let u = -MEILI_CLEARANCE; u <= MEILI_CLEARANCE; u += 0.1) {
      assert.equal(meiliHeight(u, z), MEILI_GROUND_Y);
      for (const step of [4, 6, 8, 12, 24, 60]) {
        assert.ok(Math.abs(meiliSurface(u, z, step) - MEILI_GROUND_Y) < 1e-10);
      }
    }
    for (const u of MEILI_COLUMNS) {
      const h = meiliHeight(u, z);
      assert.equal(h, meiliHeight(u, z));
      assert.ok(Number.isFinite(h) && h >= MEILI_GROUND_Y && h < 440);
      if (Math.abs(u) <= 9) assert.ok(h < 0.6, 'snow banks must not obstruct the vista');
    }
    assert.ok(meiliHeight(60, z) < 10);
    assert.ok(meiliHeight(-60, z) < 10);
    assert.ok(meiliHeight(1400, z) > 40);
    outerHeights.push(meiliHeight(1400, z));
  }
  assert.ok(Math.max(...outerHeights) - Math.min(...outerHeights) > 35);
  assert.throws(() => createMeiliTerrainGeometry(0, 7), RangeError);
  assert.throws(() => meiliSurface(0, 0, 0), RangeError);
});

test('roadside drifts vary independently in height, spacing and coverage on both sides', () => {
  for (const side of [-1, 1]) {
    const heights = Array.from({ length: 160 }, (_, i) => meiliHeight(side * 8.5, i * 4));
    assert.ok(Math.max(...heights) - Math.min(...heights) > 0.25);
    assert.ok(heights.every((h) => h >= MEILI_GROUND_Y && h < 0.6));
    const banks = Array.from({ length: 8 }, (_, i) => meiliPopulation(i)).flat()
      .filter((p) => p.kind === 'bank' && Math.sign(p.u) === side).sort((a, b) => a.z - b.z);
    assert.ok(banks.length > 45 && banks.length < 110);
    assert.ok(Math.max(...banks.map((p) => Math.abs(p.u))) - Math.min(...banks.map((p) => Math.abs(p.u))) > 3.5);
    const gaps = banks.slice(1).map((p, i) => p.z - banks[i].z);
    assert.ok(Math.min(...gaps) < 14 && Math.max(...gaps) > 40);
  }
  const left = Array.from({ length: 60 }, (_, i) => meiliHeight(-8.5, i * 4));
  const right = Array.from({ length: 60 }, (_, i) => meiliHeight(8.5, i * 4));
  assert.ok(left.some((h, i) => Math.abs(h - right[i]) > 0.15));
});

test('roots match actual rendered triangles on both sides of their diagonals at every terrain LOD', () => {
  for (const step of [4, 6, 8, 12, 24, 60]) {
    for (const z0 of [-2 * MEILI_CHUNK, -MEILI_CHUNK, 0, 10 * MEILI_CHUNK]) {
      for (let col = 0; col < MEILI_COLUMNS.length - 1; col++) {
        const left = MEILI_COLUMNS[col], right = MEILI_COLUMNS[col + 1];
        for (const [tx, tz] of [[0.21, 0.76], [0.86, 0.34], [0.5, 0.5]]) {
          const a = meiliHeight(left, z0), b = meiliHeight(right, z0);
          const c = meiliHeight(right, z0 + step), d = meiliHeight(left, z0 + step);
          const expected = tz <= tx ? (1 - tx) * a + (tx - tz) * b + tz * c
            : (1 - tz) * a + tx * c + (tz - tx) * d;
          const actual = meiliSurface(left + tx * (right - left), z0 + tz * step, step);
          assert.ok(Math.abs(expected - actual) < 1e-8);
        }
      }
    }
  }
});

test('terrain mesh heights, normals and colors join exactly across mixed-resolution chunk seams', () => {
  for (const index of [-84, -2, -1, 0, 13, 4167]) {
    for (const [leftStep, rightStep] of [[4, 60], [24, 6], [8, 12]]) {
      const a = createMeiliTerrainGeometry(index, leftStep);
      const b = createMeiliTerrainGeometry(index + 1, rightStep);
      validGeometry(a);
      validGeometry(b);
      const row = a.attributes.position.count - MEILI_COLUMNS.length;
      for (let col = 0; col < MEILI_COLUMNS.length; col++) {
        assert.equal(a.attributes.position.getX(row + col), b.attributes.position.getX(col));
        assert.equal(a.attributes.position.getY(row + col), b.attributes.position.getY(col));
        assert.equal(a.attributes.position.getZ(row + col), MEILI_CHUNK);
        assert.equal(b.attributes.position.getZ(col), 0);
        for (const name of ['normal', 'aColor']) {
          for (let component = 0; component < 3; component++) {
            assert.equal(a.attributes[name].array[(row + col) * 3 + component], b.attributes[name].array[col * 3 + component]);
          }
        }
        const u = MEILI_COLUMNS[col];
        if (Math.abs(u) <= MEILI_CLEARANCE) assert.ok(a.attributes.position.getY(row + col) < -0.08);
        assert.ok(Math.abs(meiliHeight(u, (index + 1) * MEILI_CHUNK - 1e-5)
          - meiliHeight(u, (index + 1) * MEILI_CHUNK + 1e-5)) < 0.001);
      }
      a.dispose(); b.dispose();
    }
  }
});

test('bounded sparse conifer groves, snow banks and reflector posts stay off the road', () => {
  const counts = [];
  for (let index = -30; index <= 30; index++) {
    const plants = meiliPopulation(index, 12);
    assert.deepEqual(plants, meiliPopulation(index, 12));
    assert.ok(plants.length >= 12 && plants.length < 180);
    const trees = plants.filter((p) => p.kind === 'tree');
    counts.push(trees.length);
    assert.equal(plants.filter((p) => p.kind === 'post').length, 12);
    for (const p of plants) {
      assert.ok(p.z >= index * MEILI_CHUNK && p.z < (index + 1) * MEILI_CHUNK);
      assert.ok(Number.isFinite(p.u) && Number.isFinite(p.y) && Number.isFinite(p.yaw));
      assert.ok(p.lodSeed >= 0 && p.lodSeed < 1);
      const burial = p.kind === 'bank' ? 0.24 : 0.06;
      assert.ok(Math.abs(p.y + burial - meiliSurface(p.u, p.z, 12)) < 1e-9);
      const radius = p.kind === 'tree' ? 2.2 : p.kind === 'bank' ? 2.1 : 0.15;
      assert.ok(Math.abs(p.u) - radius * p.scale > MEILI_CLEARANCE);
      if (p.kind === 'tree') {
        assert.ok(Math.abs(p.u) > 28 && Math.abs(p.u) < 660);
        assert.ok(p.scale >= 0.7 && p.scale < 1.4 && p.variant >= 0 && p.variant < 3);
      }
    }
    let previous = [];
    for (const q of Object.values(MEILI_QUALITY)) {
      const selected = trees.filter((p) => p.lodSeed <= q.density);
      assert.ok(previous.every((p) => selected.includes(p)));
      previous = selected;
    }
    assert.equal(previous.length, trees.length);
  }
  assert.ok(Math.max(...counts) - Math.min(...counts) > 20, 'retain open stretches between groves');
});

test('every mountain tier is true 3D, has finite rich normals, exposed gullies and irregular snowfields', (t) => {
  let previousCount = 0;
  const diagnostics = [];
  for (const key of Object.keys(MEILI_QUALITY)) {
    const geometry = createMeiliMassifGeometry(key);
    validGeometry(geometry);
    const { position, normal, aData, aEmis } = geometry.attributes;
    const { columns, rows } = geometry.userData;
    assert.ok(position.count > previousCount);
    previousCount = position.count;
    const centerX = Math.floor(columns / 2);
    const centerZ = Math.floor(rows / 2) * columns;
    assert.ok(position.getX(centerX + 1) - position.getX(centerX) < (position.getX(1) - position.getX(0)) * 0.4);
    assert.ok(position.getZ(centerZ + columns) - position.getZ(centerZ) < (position.getZ(columns) - position.getZ(0)) * 0.6);
    let high = 0, steep = 0, bare = 0, snow = 0;
    const sectors = new Set();
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      assert.ok(aData.getX(i) >= 0 && aData.getX(i) <= 1);
      assert.ok(aEmis.getX(i) >= 0 && aEmis.getX(i) <= 1);
      assert.ok(Math.abs(meiliMountainHeight(x, z) - y) < 0.015);
      if (y < 700) continue;
      high++;
      if (normal.getY(i) < 0.5) steep++;
      if (aData.getX(i) <= 0.50) bare++;
      if (aData.getX(i) >= 0.74) snow++;
      sectors.add(`${Math.round(normal.getX(i) * 10)},${Math.round(normal.getZ(i) * 10)}`);
    }
    assert.ok(steep > high * 0.3);
    assert.ok(bare > high * 0.07 && snow > high * 0.4 && snow < high * 0.65);
    assert.ok(sectors.size > 110, 'many real face orientations even on low LOD, not flat billboard normals');
    const bounds = geometry.boundingBox;
    assert.ok(bounds.max.y > 1650 && bounds.max.y < 1850);
    assert.ok(bounds.max.z < -2500 && bounds.min.z < -7000);
    assert.ok(bounds.max.x - bounds.min.x > 12000);
    diagnostics.push(`${key}: ${position.count} massif vertices, summit ${bounds.max.y.toFixed(1)} m`);
    geometry.dispose();
  }
  assert.equal(meiliMountainHeight(MEILI_MASSIF_BOUNDS.minX, -4500), -24);
  assert.equal(meiliMountainHeight(0, MEILI_MASSIF_BOUNDS.maxZ), -24);
  assert.ok(meiliSnowCover(0, -4600, 1500, 0.8) > meiliSnowCover(0, -4600, 400, 0.8));
  assert.ok(meiliSnowCover(0, -4600, 900, 0.8) > meiliSnowCover(0, -4600, 900, 0.15));
  assert.ok(meiliSnowCover(0, -4600, 900, 0.5, 0.8) > meiliSnowCover(0, -4600, 900, 0.5, -0.8));
  t.diagnostic(diagnostics.join('; '));
});

test('the summit and descending right shoulder have distinct relief in depth', () => {
  const peak = meiliMountainHeight(133, -4800);
  assert.ok(peak > meiliMountainHeight(133, -5100) + 250);
  assert.ok(peak > meiliMountainHeight(133, -4500) + 250);
  const shoulder = meiliMountainHeight(554, -4210);
  const apron = meiliMountainHeight(352, -3970);
  assert.ok(peak > shoulder + 600 && shoulder > apron + 100);
  assert.ok(shoulder > meiliMountainHeight(1004, -4210) + 180);
  assert.ok(apron > meiliMountainHeight(1002, -3970) + 200);
});

test('both triangulation directions reduce stair-steps on the oblique main ridge at every quality', () => {
  for (const quality of Object.keys(MEILI_QUALITY)) {
    const geometry = createMeiliMassifGeometry(quality);
    const { columns, rows } = geometry.userData;
    const { position } = geometry.attributes;
    const indices = geometry.index.array;
    let meshError = 0, fixedError = 0, alternateError = 0;
    for (let row = 0; row < rows - 1; row++) {
      for (let col = 0; col < columns - 1; col++) {
        const a = row * columns + col, b = a + 1, d = a + columns, c = d + 1;
        const x = (position.getX(a) + position.getX(b)) * 0.5;
        const z = (position.getZ(a) + position.getZ(d)) * 0.5;
        if (x < -1250 || x > -350 || z < -4900 || z > -4100) continue;
        const center = meiliMountainHeight(x, z);
        const ac = Math.abs(center - (position.getY(a) + position.getY(c)) * 0.5);
        const bd = Math.abs(center - (position.getY(b) + position.getY(d)) * 0.5);
        const diagonal = indices[(row * (columns - 1) + col) * 6 + 1];
        assert.ok(diagonal === c || diagonal === d);
        meshError += diagonal === c ? ac : bd;
        fixedError += ac;
        alternateError += bd;
      }
    }
    assert.ok(meshError < fixedError * 0.5 && meshError < alternateError, quality);
    geometry.dispose();
  }
});

test('terrain shadow distinguishes sun-facing slopes with and without an obstructed light path', () => {
  const geometry = createMeiliMassifGeometry('high');
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  const sun = new THREE.Vector3(...MEILI_SUN_DIR).normalize();
  const point = new THREE.Vector3(), facing = new THREE.Vector3();
  const { position, normal, aEmis } = geometry.attributes;
  let exposed, shadowed;
  for (let i = 0; i < position.count && (!exposed || !shadowed); i++) {
    point.fromBufferAttribute(position, i);
    if (Math.abs(point.x) > 1100 || point.z < -4900 || facing.fromBufferAttribute(normal, i).dot(sun) < 0.3) continue;
    if (!exposed && point.y > 1370 && aEmis.getX(i) > 0.99) exposed = point.clone();
    if (!shadowed && point.y > 760 && aEmis.getX(i) < 0.08) shadowed = point.clone();
  }
  assert.ok(exposed && shadowed);
  const ray = new THREE.Raycaster(undefined, sun, 30, 1550);
  for (const [point, blocked] of [[exposed, false], [shadowed, true]]) {
    ray.ray.origin.copy(point).y += 25;
    assert.equal(ray.intersectObject(mesh).length > 0, blocked);
  }
  material.dispose();
  geometry.dispose();
});

test('every LOD preserves the dominant summit, long left ascent and broken right shoulder', () => {
  const landmarks = [
    [330, 290, 16], [474, 340, 16], [585, 237, 18], [669, 139, 12],
    [698, 152, 14], [744, 230, 23], [790, 255, 19], [857, 275, 17],
    [949, 350, 17], [973, 341, 17],
  ];
  const focal = 4800 / 3.9, horizon = 139 + 1745 / 3.9;
  for (const quality of Object.keys(MEILI_QUALITY)) {
    const geometry = createMeiliMassifGeometry(quality);
    const { position } = geometry.attributes;
    const skyline = landmarks.map(() => Infinity);
    let apexX, apexY = Infinity;
    for (let i = 0; i < position.count; i++) {
      const scale = focal / -position.getZ(i);
      const x = 635 + position.getX(i) * scale;
      const y = horizon - (position.getY(i) - 1.4) * scale;
      if (y < apexY) { apexY = y; apexX = x; }
      for (let j = 0; j < landmarks.length; j++) {
        if (Math.abs(x - landmarks[j][0]) <= 9) skyline[j] = Math.min(skyline[j], y);
      }
    }
    assert.ok(Math.abs(apexX - 669) < 12, quality);
    for (let j = 0; j < landmarks.length; j++) {
      const [x, y, tolerance] = landmarks[j];
      assert.ok(Math.abs(skyline[j] - y) < tolerance, `${quality}: skyline at ${x} is ${skyline[j]}`);
    }
    assert.ok(skyline[0] < skyline[1] - 33 && skyline[2] < skyline[1] - 85);
    assert.ok(skyline[7] < skyline[8] - 45 && Math.abs(skyline[9] - skyline[8]) < 13);
    geometry.dispose();
  }
});

test('the front face catches sunlight below the summit while the right apron stays in shade', () => {
  const mesh = new THREE.Mesh(createMeiliMassifGeometry('high'));
  const { aEmis } = mesh.geometry.attributes;
  const ray = new THREE.Raycaster();
  const eye = new THREE.Vector3(0, 1.4, 0);
  const sun = new THREE.Vector3(...MEILI_SUN_DIR).normalize();
  const focal = 4800 / 3.9, horizon = 139 + 1745 / 3.9;
  for (const y of [430, 460]) {
    for (const x of [660, 720, 760, 885, 932, 990]) {
      ray.set(eye, new THREE.Vector3((x - 635) / focal, (horizon - y) / focal, -1).normalize());
      const [hit] = ray.intersectObject(mesh);
      assert.ok(hit);
      const { face: { a, b, c }, barycoord: w, normal } = hit;
      const visibility = aEmis.getX(a) * w.x + aEmis.getX(b) * w.y + aEmis.getX(c) * w.z;
      const light = Math.max(0, normal.normalize().dot(sun)) * visibility;
      assert.ok(x <= 760 ? light > 0.25 : light < 0.18, `direct light at ${x},${y}: ${light}`);
    }
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
});

test('quality tiers bound all active valley plus massif geometry below 160k vertices', () => {
  let previous = 0;
  for (const [key, q] of Object.entries(MEILI_QUALITY)) {
    let terrainCount = 0;
    for (let offset = -q.ahead; offset <= q.behind; offset++) {
      const step = meiliTerrainStep(offset, q);
      assert.equal(MEILI_CHUNK % step, 0);
      terrainCount += (MEILI_CHUNK / step + 1) * MEILI_COLUMNS.length;
    }
    const massif = createMeiliMassifGeometry(key);
    const count = terrainCount + massif.attributes.position.count;
    assert.ok(count < 160000 && count > previous);
    assert.ok(q.ahead + q.behind + 1 <= 43);
    previous = count;
    massif.dispose();
  }
  assert.equal(meiliQuality('missing'), MEILI_QUALITY.high);
  assert.equal(meiliQuality('toString'), MEILI_QUALITY.high);
  assert.ok(Object.isFrozen(MEILI_QUALITY) && Object.isFrozen(MEILI_QUALITY.ultra));
});
