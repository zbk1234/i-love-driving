import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createMeteors, METEOR_SKY } from './meteors.js';

const localTime = (minute, second = 0, millisecond = 0) => new Date(2026, 11, 10, 21, minute, second, millisecond).getTime();
const count = meteors => meteors.uniforms.uMeteorCount.value;

function collect(meteors, start, end, step = 20) {
  const appearances = [];
  let visible = 0;
  let maximum = 0;
  for (let now = start; now <= end; now += step) {
    meteors.update(now, true);
    const current = count(meteors);
    maximum = Math.max(maximum, current);
    if (current > visible) appearances.push(...Array(current - visible).fill(now));
    visible = current;
    for (let i = 0; i < current; i++) {
      const head = meteors.uniforms.uMeteorHeads.value[i];
      const tangent = meteors.uniforms.uMeteorTangents.value[i];
      const shape = meteors.uniforms.uMeteorShapes.value[i];
      const direction = new THREE.Vector3(head.x, head.y, head.z);
      assert.ok(Math.abs(direction.length() - 1) < 1e-12);
      assert.ok(Math.abs(tangent.length() - 1) < 1e-12);
      assert.ok(Math.abs(tangent.dot(direction)) < 1e-12);
      assert.ok(head.toArray().concat(tangent.toArray(), shape.toArray()).every(Number.isFinite));
      assert.ok(shape.x >= 0 && shape.x <= 0.085);
      assert.ok(shape.y >= 0.00024 && shape.y <= 0.00042);
      assert.ok(shape.z >= 0 && shape.z <= 1.3);
      assert.ok(shape.w >= 0 && shape.w <= 1);
    }
  }
  return { appearances, maximum };
}

test('ordinary local minutes contain exactly one randomly timed meteor', () => {
  for (const random of [0, 0.2, 0.5, 0.8, 0.999999]) {
    const meteors = createMeteors(() => random);
    const start = localTime(1);
    const result = collect(meteors, start, start + 59980);
    assert.equal(result.appearances.length, 1);
    assert.equal(result.maximum, 1);
    assert.ok(Math.abs(result.appearances[0] - (start + 1500 + 55500 * random)) <= 20);
    assert.equal(count(meteors), 0);
  }
});

test('five-minute local boundaries replace the single meteor with 3 to 7 staggered meteors', () => {
  for (const [random, expected] of [[0, 3], [0.2, 4], [0.5, 5], [0.7, 6], [0.999999, 7]]) {
    for (const minute of [0, 5, 10, 55, 60]) {
      const meteors = createMeteors(() => random);
      const start = localTime(minute);
      meteors.update(start - 20, true);
      const result = collect(meteors, start, start + 59980);
      assert.equal(result.appearances.length, expected);
      assert.equal(result.appearances[0], start);
      for (let i = 1; i < expected; i++) assert.ok(result.appearances[i] - result.appearances[i - 1] >= 340);
      assert.ok(result.maximum <= 7);
      assert.equal(count(meteors), 0);
    }
  }
});

test('every shower track stays parallel and moves in one direction throughout its lifetime', () => {
  for (const initialSeed of [1, 42, 12345, 98765]) {
    let seed = initialSeed;
    const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    const meteors = createMeteors(random);
    const start = localTime(5);
    const origins = new Map();
    let reference;
    for (let now = start; now < start + 10000; now += 10) {
      meteors.update(now, true);
      for (let i = 0; i < count(meteors); i++) {
        const head = meteors.uniforms.uMeteorHeads.value[i];
        const tangent = meteors.uniforms.uMeteorTangents.value[i];
        const position = new THREE.Vector2(head.x / -head.z, head.y / -head.z);
        const direction = new THREE.Vector2(
          -head.z * tangent.x + head.x * tangent.z,
          -head.z * tangent.y + head.y * tangent.z,
        ).normalize();
        reference ??= direction.clone();
        assert.ok(reference.dot(direction) > 1 - 1e-12, 'no divergence or opposite-moving streaks');
        assert.ok(direction.y < 0, 'all meteors must descend');
        if (!origins.has(head.w)) {
          origins.set(head.w, position.clone());
          assert.ok(head.y > 0.15 && head.z < -0.6);
        }
        const displacement = position.clone().sub(origins.get(head.w));
        assert.ok(Math.abs(displacement.x * reference.y - displacement.y * reference.x) < 1e-12);
        assert.ok(displacement.dot(reference) >= -1e-12);
      }
    }
    assert.ok(origins.size >= 3 && origins.size <= 7);
    const tracks = [...origins.values()].map(p => p.x * reference.y - p.y * reference.x);
    assert.ok(Math.max(...tracks) - Math.min(...tracks) > 0.02, 'parallel streaks must have distinct origins');
  }
});

test('head burns out before the thin residual trail fades naturally', () => {
  const meteors = createMeteors(() => 0.5);
  const start = localTime(1);
  const appearance = start + 29250;
  meteors.update(start, true);
  meteors.update(appearance + 400, true);
  const shape = meteors.uniforms.uMeteorShapes.value[0];
  const bright = shape.z;
  assert.ok(shape.w > 0.9 && bright > 0.7);
  const head = meteors.uniforms.uMeteorHeads.value[0].clone();
  meteors.update(appearance + 1100, true);
  assert.equal(shape.w, 0);
  assert.ok(shape.z > 0 && shape.z < bright);
  assert.ok(meteors.uniforms.uMeteorHeads.value[0].clone().sub(head).length() > 0.05);
  const stopped = meteors.uniforms.uMeteorHeads.value[0].clone();
  meteors.update(appearance + 1400, true);
  assert.ok(shape.z < bright * 0.3);
  assert.ok(meteors.uniforms.uMeteorHeads.value[0].clone().sub(stopped).length() < 1e-12);
  meteors.update(appearance + 1900, true);
  assert.equal(count(meteors), 0);
});

test('late entry and suspended tabs never replay missed showers or accumulate events', () => {
  const meteors = createMeteors(() => 0.5);
  const start = localTime(5);
  meteors.update(start + 20000, true);
  assert.equal(collect(meteors, start + 20000, start + 59980).appearances.length, 0);
  meteors.update(localTime(6), true);
  meteors.update(localTime(10, 20), true);
  assert.equal(count(meteors), 0);
  assert.equal(collect(meteors, localTime(10, 20), localTime(10, 59)).appearances.length, 0);
  const resumed = collect(meteors, localTime(11), localTime(11, 59));
  assert.equal(resumed.appearances.length, 1);
});

test('late entry into an ordinary minute schedules only a future meteor', () => {
  const meteors = createMeteors(() => 0.5);
  const start = localTime(2, 30);
  const result = collect(meteors, start, localTime(2, 59));
  assert.equal(result.appearances.length, 1);
  assert.ok(result.appearances[0] > start);
});

test('disabling on scene/day switches clears trails and does not replay the current minute', () => {
  const meteors = createMeteors(() => 0.5);
  const start = localTime(5);
  meteors.update(start, true);
  meteors.update(start + 500, true);
  assert.ok(count(meteors) > 0);
  meteors.update(start + 600, false);
  assert.equal(count(meteors), 0);
  assert.equal(collect(meteors, start + 700, start + 10000).appearances.length, 0);
  assert.equal(collect(meteors, localTime(6), localTime(6, 59)).appearances.length, 1);
});

test('inactive minutes stay empty and clock rollback resets without stale trails', () => {
  const meteors = createMeteors(() => 0.5);
  const start = localTime(5);
  for (let now = start; now < start + 120000; now += 100) {
    meteors.update(now, false);
    assert.equal(count(meteors), 0);
  }
  meteors.update(localTime(10), true);
  meteors.update(localTime(10, 1), true);
  assert.ok(count(meteors) > 0);
  meteors.update(localTime(9, 30), true);
  assert.equal(count(meteors), 0);
  assert.equal(collect(meteors, localTime(9, 30), localTime(9, 59)).appearances.length, 1);
});

test('rendering uses bounded spherical paths, pixel filtering and tapered emission', () => {
  assert.match(METEOR_SKY, /i < 7/);
  assert.match(METEOR_SKY, /if \(i >= uMeteorCount\) break/);
  assert.match(METEOR_SKY, /cross\(head, tangent\)/);
  assert.match(METEOR_SKY, /mix\(1\.0, 0\.18,/);
  assert.match(METEOR_SKY, /max\(pixelWidth \* 0\.55, width \* 0\.5\)/);
  assert.match(METEOR_SKY, /width \/ aa/);
  assert.match(METEOR_SKY, /headRadius \* headRadius \/ \(aa \* aa\)/);
  assert.match(METEOR_SKY, /step\(0\.8, dot\(d, head\)\)/);
  assert.doesNotMatch(METEOR_SKY, /uTime|cameraPosition|uOriginZ|modelMatrix/);
});
