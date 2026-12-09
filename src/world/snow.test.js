import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { ROAD } from '../config.js';
import { G } from '../core/globals.js';
import { COMMON } from '../shaders/common.js';
import { createSnow } from './snow.js';

const car = new THREE.Vector3(2, 0, -1199.8);
const forward = new THREE.Vector3(0, 0, -1);
const velocity = new THREE.Vector3(0, 0, -28);
const wind = new THREE.Vector3(0.8, 0, -0.3);
const still = new THREE.Vector3();
const mod = (n, period) => ((n % period) + period) % period;
const smoothstep = (lo, hi, x) => {
  const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};
const close = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, `${a} != ${b}`);
const cyclicClose = (a, b, period, tolerance = 1e-8) => close(mod(a - b + period / 2, period) - period / 2, 0, tolerance);

function make(t, count) {
  const snow = createSnow(count);
  t.after(() => snow.dispose());
  return snow;
}

function update(snow, dt = 1 / 60, amount = 0.9, pos = car, vel = velocity, air = wind) {
  snow.update(dt, pos, forward, vel, air, amount);
}

// Evaluate actual scalar GLSL expressions with real attributes/uniforms, rather than
// testing a separate exported approximation of the particle/shading mathematics.
function scalar(snow, name, args) {
  const expression = snow.material.vertexShader.match(new RegExp(`float ${name} = ([^;]+);`))?.[1];
  assert.ok(expression, `missing scalar expression: ${name}`);
  return new Function('sin', 'cos', 'min', 'max', 'abs', 'smoothstep', ...args, `return (${expression});`)
    .bind(null, Math.sin, Math.cos, Math.min, Math.max, Math.abs, smoothstep);
}

function sampler(snow) {
  const u = snow.material.uniforms;
  const { aSeed, aMotion, aShape } = snow.mesh.geometry.attributes;
  const fall = scalar(snow, 'fall', ['uFall', 'aMotion']);
  const flutterX = scalar(snow, 'flutterX', ['uPhase', 'aMotion', 'aShape']);
  const flutterZ = scalar(snow, 'flutterZ', ['uPhase', 'aMotion', 'aShape']);
  const fades = ['fadeX', 'fadeY', 'fadeZ'].map(name => scalar(snow, name, ['uBox', 'rel']));
  assert.match(snow.material.vertexShader, /vec3 center = uCarPos \+ vec3\(uCarFwd\.x \* 8\.0, 5\.0, uCarFwd\.y \* 8\.0\)/);
  assert.match(snow.material.vertexShader, /aSeed \* uBox \+ vec3\(uOff\.x \+ flutterX, -fall, uOff\.y \+ flutterZ\)/);
  assert.match(snow.material.vertexShader, /mod\(p - center \+ uBox \* 0\.5, uBox\) - uBox \* 0\.5/);
  return (i) => {
    const motion = { x: aMotion.getX(i), y: aMotion.getY(i), z: aMotion.getZ(i) };
    const shape = { y: aShape.getY(i) };
    const box = u.uBox.value;
    const center = [u.uCarPos.value.x + u.uCarFwd.value.x * 8, u.uCarPos.value.y + 5,
      u.uCarPos.value.z + u.uCarFwd.value.y * 8];
    const raw = [aSeed.getX(i) * box.x + u.uOff.value.x + flutterX(u.uPhase.value, motion, shape),
      aSeed.getY(i) * box.y - fall(u.uFall.value, motion),
      aSeed.getZ(i) * box.z + u.uOff.value.y + flutterZ(u.uPhase.value, motion, shape)];
    const sizes = box.toArray();
    const relative = raw.map((p, axis) => mod(p - center[axis] + sizes[axis] / 2, sizes[axis]) - sizes[axis] / 2);
    const rel = { x: relative[0], y: relative[1], z: relative[2] };
    return { position: relative.map((p, axis) => p + center[axis]), relative,
      fade: fades.reduce((alpha, fade) => alpha * fade(box, rel), 1) };
  };
}

test('snow provides the complete API, shared lighting and mirror-visible alpha-blended quads', (t) => {
  const snow = make(t);
  assert.deepEqual(Object.keys(snow).sort(), ['dispose', 'material', 'mesh', 'setCount', 'update']);
  assert.ok(snow.mesh.isMesh && snow.mesh.geometry.isInstancedBufferGeometry);
  assert.equal(snow.mesh.name, 'snow');
  assert.equal(snow.mesh.material, snow.material);
  assert.equal(snow.mesh.frustumCulled, false);
  assert.equal(snow.mesh.layers.mask, 1 << 1);
  assert.equal(snow.mesh.renderOrder, 10);
  assert.equal(snow.material.blending, THREE.NormalBlending);
  assert.equal(snow.material.transparent, true);
  assert.equal(snow.material.depthWrite, false);
  assert.equal(snow.material.depthTest, true);
  assert.equal(snow.material.side, THREE.DoubleSide);
  assert.equal(snow.mesh.geometry.attributes.position.count, 4);
  assert.deepEqual(Array.from(snow.mesh.geometry.index.array), [0, 1, 2, 0, 2, 3]);
  assert.equal(snow.mesh.geometry.attributes.aSeed.count, 6000);
  assert.equal(snow.mesh.geometry.instanceCount, 0, 'no weather before the first update');
  for (const [key, value] of Object.entries(G)) assert.equal(snow.material.uniforms[key], value, key);
  const ownShader = snow.material.vertexShader.replace(COMMON, '');
  assert.doesNotMatch(ownShader, /uniform\s+\w+\s+u(?:Snow|Rain|Meili|SkyAmb|HeadColor|PixelAngle)\b/);
  assert.equal((ownShader.match(/uniform float uAmount;/g) ?? []).length, 1);
  assert.match(ownShader, /uLampColor \* lampScatter\(head\)/);
  assert.match(ownShader, /uHeadColor \* headBeam\(head\)/);
  assert.match(ownShader, /vCol = clamp\(lit, vec3\(0\.0\), vec3\(1\.0\)\)/);
  assert.doesNotMatch(snow.material.fragmentShader, /texture\w*\s*\(|sampler2D/);
  assert.match(snow.material.fragmentShader, /fwidth\(radius\)/);
  assert.match(snow.material.fragmentShader, /vec4\(vCol, vAlpha \* opacity\)/);
});

test('seeded attributes are finite, deterministic and prefix-stable at every quality', (t) => {
  const full = make(t);
  const other = make(t);
  const small = make(t, 1600);
  for (const key of ['aSeed', 'aShape', 'aMotion']) {
    const a = full.mesh.geometry.attributes[key];
    const b = other.mesh.geometry.attributes[key];
    const c = small.mesh.geometry.attributes[key];
    assert.ok(a.isInstancedBufferAttribute);
    assert.ok(a.array instanceof Float32Array && a.array.every(Number.isFinite));
    assert.notEqual(a.array, b.array);
    assert.deepEqual(a.array, b.array);
    assert.deepEqual(a.array.subarray(0, c.array.length), c.array);
  }
  const { aSeed, aShape, aMotion } = full.mesh.geometry.attributes;
  const bands = new Set();
  for (let i = 0; i < aSeed.count; i++) {
    for (const n of [aSeed.getX(i), aSeed.getY(i), aSeed.getZ(i)]) assert.ok(n >= 0 && n < 1);
    assert.ok(aShape.getX(i) >= 0.00599 && aShape.getX(i) <= 0.02001);
    assert.ok(aShape.getY(i) >= 0 && aShape.getY(i) < Math.PI * 2);
    assert.ok(aShape.getZ(i) >= 0.69999 && aShape.getZ(i) <= 1);
    assert.ok(aShape.getW(i) >= 0 && aShape.getW(i) < 1);
    const band = aMotion.getX(i);
    assert.ok(Number.isInteger(band) && band >= 0 && band <= 15);
    assert.ok(aMotion.getY(i) >= 0.07999 && aMotion.getY(i) <= 0.28001);
    assert.ok(Number.isInteger(aMotion.getZ(i)) && aMotion.getZ(i) >= 2 && aMotion.getZ(i) <= 4);
    assert.ok(Number.isInteger(aMotion.getW(i)) && Math.abs(aMotion.getW(i)) >= 1 && Math.abs(aMotion.getW(i)) <= 3);
    bands.add(band);
  }
  assert.equal(bands.size, 16);
  // Even the light / low prefix must cover the volume, not a contiguous spatial block.
  for (const getter of ['getX', 'getY', 'getZ']) {
    const bins = new Array(8).fill(0);
    for (let i = 0; i < 400; i++) bins[Math.floor(aSeed[getter](i) * 8)]++;
    for (const n of bins) assert.ok(n > 25 && n < 80, `${getter}: ${bins}`);
  }
});

test('quality budget and weather amount control actual bounded draw populations independently', (t) => {
  const snow = make(t);
  const geo = snow.mesh.geometry;
  for (const budget of [1600, 3000, 4800, 6000]) {
    snow.setCount(budget);
    let last = -1;
    for (const amount of [0, 0.25, 0.55, 0.9]) {
      update(snow, 0, amount);
      assert.equal(geo.instanceCount, Math.floor(budget * amount));
      assert.equal(snow.material.uniforms.uAmount.value, amount);
      assert.ok(geo.instanceCount > last);
      last = geo.instanceCount;
    }
    assert.ok(Math.floor(budget * 0.9) >= Math.floor(budget * 0.25) * 3.5);
  }
  update(snow, 0, 0.55);
  snow.setCount(1600);
  assert.equal(geo.instanceCount, 880, 'changing quality preserves the current weather');
  snow.setCount(1e10);
  assert.equal(geo.instanceCount, 3300);
  for (const amount of [-1, NaN, Infinity, undefined]) {
    snow.update(0, car, forward, velocity, wind, amount);
    assert.equal(geo.instanceCount, 0);
  }
  update(snow, 0, 2);
  assert.equal(geo.instanceCount, 6000);
  for (const count of [-100, 0, NaN, Infinity]) {
    snow.setCount(count);
    assert.equal(geo.instanceCount, 0);
  }
  snow.setCount(17.6);
  assert.equal(geo.instanceCount, 18);
});

test('constructor capacities cannot allocate or draw outside the supported budget', (t) => {
  for (const [count, capacity] of [[0, 0], [-1, 0], [NaN, 0], [Infinity, 0], [3.6, 4], [1e12, 6000]]) {
    const snow = make(t, count);
    update(snow, 1, 1);
    snow.setCount(1e9);
    assert.equal(snow.mesh.geometry.attributes.aSeed.count, capacity);
    assert.equal(snow.mesh.geometry.instanceCount, capacity);
  }
});

test('amount is local and never coupled to rain, shared snow, or another particle system', (t) => {
  const a = make(t, 100);
  const b = make(t, 100);
  const savedRain = G.uRain.value;
  const savedSnow = G.uSnow?.value;
  t.after(() => {
    G.uRain.value = savedRain;
    if (G.uSnow) G.uSnow.value = savedSnow;
  });
  assert.notEqual(a.material.uniforms.uAmount, b.material.uniforms.uAmount);
  for (const weather of [0, 0.3, 1]) {
    G.uRain.value = weather;
    if (G.uSnow) G.uSnow.value = 1 - weather;
    update(a, 1, 0.25);
    update(b, 1, 0.9);
    assert.equal(a.mesh.geometry.instanceCount, 25);
    assert.equal(b.mesh.geometry.instanceCount, 90);
    assert.equal(G.uRain.value, weather);
    if (G.uSnow) assert.equal(G.uSnow.value, 1 - weather);
    for (const name of ['uOff', 'uFall', 'uStreak']) assert.deepEqual(a.material.uniforms[name].value, b.material.uniforms[name].value);
    assert.equal(a.material.uniforms.uPhase.value, b.material.uniforms.uPhase.value);
  }
  update(a, 1, 0);
  update(b, 1, 1);
  assert.deepEqual(a.material.uniforms.uFall.value, b.material.uniforms.uFall.value, 'invisible snow still advances, without restarting');
});

test('modulo drift, fall and gust integration are stable when dt is partitioned', (t) => {
  const whole = make(t, 16);
  const split = make(t, 16);
  update(whole, 600);
  for (let i = 0; i < 36000; i++) update(split, 1 / 60);
  const a = whole.material.uniforms, b = split.material.uniforms;
  cyclicClose(a.uPhase.value, b.uPhase.value, Math.PI * 2);
  cyclicClose(a.uOff.value.x, b.uOff.value.x, a.uBox.value.x);
  cyclicClose(a.uOff.value.y, b.uOff.value.y, a.uBox.value.z);
  cyclicClose(a.uFall.value.x, b.uFall.value.x, a.uBox.value.y);
  cyclicClose(a.uFall.value.y, b.uFall.value.y, a.uBox.value.y);
  for (const component of ['x', 'y', 'z']) close(a.uStreak.value[component], b.uStreak.value[component]);
});

test('all update phases remain finite and bounded after long frames and invalid dt', (t) => {
  const snow = make(t, 32);
  const u = snow.material.uniforms;
  const sample = sampler(snow);
  for (const dt of [0, 1 / 60, 3600, 1e10, Number.MAX_VALUE, -2, NaN, Infinity]) {
    const before = [u.uPhase.value, ...u.uOff.value.toArray(), ...u.uFall.value.toArray()];
    update(snow, dt);
    const phases = [u.uPhase.value, ...u.uOff.value.toArray(), ...u.uFall.value.toArray()];
    const periods = [Math.PI * 2, u.uBox.value.x, u.uBox.value.z, u.uBox.value.y, u.uBox.value.y];
    phases.forEach((value, i) => assert.ok(Number.isFinite(value) && value >= 0 && value < periods[i]));
    if (!(dt > 0 && Number.isFinite(dt))) phases.forEach((value, i) => close(value, before[i]));
    for (let i = 0; i < 32; i++) assert.ok(sample(i).position.every(Number.isFinite));
  }
});

test('each particle falls at 1–2 m/s and is continuous at both fall-phase and tumble wraps', (t) => {
  const snow = make(t, 128);
  const sample = sampler(snow);
  const u = snow.material.uniforms;
  const motion = snow.mesh.geometry.attributes.aMotion;
  const height = u.uBox.value.y;
  const checkpoints = [0, height - 0.001, height * 15 - 0.001, Math.PI * 2 / 0.35 - 0.001];
  for (const start of checkpoints) {
    u.uOff.value.set(0, 0);
    u.uFall.value.set(0, 0);
    u.uPhase.value = 0;
    update(snow, start, 1, car, still, still);
    const before = Array.from({ length: 128 }, (_, i) => sample(i));
    update(snow, 0.002, 1, car, still, still);
    for (let i = 0; i < 128; i++) {
      const after = sample(i);
      const dy = mod(before[i].position[1] - after.position[1] + height / 2, height) - height / 2;
      const speed = 1 + motion.getX(i) / 15;
      close(dy / 0.002, speed);
      for (const axis of [0, 2]) {
        const period = axis === 0 ? u.uBox.value.x : u.uBox.value.z;
        const delta = mod(after.position[axis] - before[i].position[axis] + period / 2, period) - period / 2;
        assert.ok(Math.abs(delta) < 0.003, 'flutter/gust must not jump at phase wrap');
      }
    }
  }
});

test('world-space flakes and fades survive ROAD.REBASE in either direction and do not depend on the mirror eye', (t) => {
  const snow = make(t, 128);
  const sample = sampler(snow);
  update(snow, 137, 1);
  const u = snow.material.uniforms;
  assert.equal(u.uBox.value.z, 80);
  assert.equal(ROAD.REBASE % u.uBox.value.z, 0);
  const before = Array.from({ length: 128 }, (_, i) => sample(i));
  for (const shift of [ROAD.REBASE, -ROAD.REBASE, ROAD.REBASE * 100]) {
    update(snow, 0, 1, car.clone().add(new THREE.Vector3(0, 0, shift)));
    for (let i = 0; i < 128; i++) {
      const after = sample(i);
      close(after.position[0], before[i].position[0]);
      close(after.position[1], before[i].position[1]);
      close(after.position[2] - shift, before[i].position[2]);
      close(after.fade, before[i].fade);
    }
  }
  const main = snow.material.vertexShader.slice(snow.material.vertexShader.indexOf('void main()'));
  assert.doesNotMatch(main, /cameraPosition|uOriginZ|uTime|uRain|uSnow|uReflPass/);
  assert.match(main, /viewMatrix \* vec4\(head, 1\.0\)/);
});

test('all volume faces fade continuously to zero before wrapping', (t) => {
  const snow = make(t, 1);
  const box = snow.material.uniforms.uBox.value;
  for (const [axis, name, width] of [['x', 'fadeX', 4], ['y', 'fadeY', 3], ['z', 'fadeZ', 10]]) {
    const fade = scalar(snow, name, ['uBox', 'rel']);
    for (const sign of [-1, 1]) {
      const rel = { x: 0, y: 0, z: 0 };
      rel[axis] = sign * box[axis] / 2;
      assert.equal(fade(box, rel), 0);
      rel[axis] -= sign * 0.00001;
      assert.ok(fade(box, rel) < 1e-9);
      rel[axis] = sign * (box[axis] / 2 - width / 2);
      close(fade(box, rel), 0.5);
      rel[axis] = 0;
      assert.equal(fade(box, rel), 1);
    }
  }
});

test('car exclusion covers the sloped windshield, cabin, roof and both mirror-side edges', (t) => {
  const snow = make(t, 1);
  const glass = scalar(snow, 'glassF', ['lc']);
  const distance = scalar(snow, 'cabinDistance', ['lc', 'lf', 'lr', 'glassF']);
  assert.match(snow.material.vertexShader, /alpha \*= smoothstep\(0\.08, 0\.26, cabinDistance\)/);
  const opacity = (lr, lf, y) => smoothstep(0.08, 0.26, distance({ y }, lf, lr, glass({ y })));
  for (const y of [0.4, 0.94, 1.4, 1.6]) {
    for (const lr of [-1, 0, 1]) {
      for (const lf of [-2.4, -1, glass({ y })]) assert.equal(opacity(lr, lf, y), 0);
    }
  }
  for (const lr of [-1.4, 1.4]) assert.equal(opacity(lr, -1, 1.3), 1);
  assert.equal(opacity(0, -3, 1.3), 1);
  assert.equal(opacity(0, 2, 1.3), 1);
  assert.equal(opacity(0, -1, 2), 1);
});

test('motion exposure follows vehicle velocity with hard world-space and screen-shape bounds', (t) => {
  const snow = make(t, 2);
  const u = snow.material.uniforms;
  update(snow, 0, 1, car, still, still);
  const stopped = u.uStreak.value.clone();
  close(stopped.y, -1.5 * 0.004);
  update(snow, 0, 1, car, new THREE.Vector3(0, 0, -40), still);
  assert.ok(u.uStreak.value.z > stopped.z);
  close(u.uStreak.value.length(), 0.032);
  for (const vel of [new THREE.Vector3(300, 0, 0), new THREE.Vector3(0, -400, 900), new THREE.Vector3(1e100, -1e100, 1e100)]) {
    update(snow, 0, 1, car, vel);
    assert.ok(u.uStreak.value.toArray().every(Number.isFinite));
    assert.ok(u.uStreak.value.length() <= 0.032000001);
  }
  const tail = scalar(snow, 'tail', ['trailLength', 'radius']);
  for (const radius of [0.001, 0.006, 0.02]) {
    for (const length of [0, 0.005, 0.032, 100]) {
      assert.ok(tail(length, radius) <= radius * 1.25);
      assert.ok(tail(length, radius) <= length);
    }
  }
});

test('subpixel and near-blur area coverage is finite, energy-bounded and mirror-resolution aware', (t) => {
  const snow = make(t, 1);
  const radiusFn = scalar(snow, 'radius', ['aShape', 'dist']);
  const pixelFn = scalar(snow, 'pixelRadius', ['dist', 'uPixelAngle']);
  const blurFn = scalar(snow, 'nearBlur', ['dist']);
  const drawFn = scalar(snow, 'drawRadius', ['radius', 'pixelRadius', 'nearBlur']);
  const widthFn = scalar(snow, 'width', ['drawRadius', 'tail']);
  const heightFn = scalar(snow, 'height', ['radius', 'aspect', 'pixelRadius', 'nearBlur']);
  const coverageFn = scalar(snow, 'coverage', ['radius', 'aspect', 'width', 'height']);
  for (const size of [0.006, 0.012, 0.02]) {
    for (const dist of [0, 0.7, 1.5, 4, 12, 40, 80]) {
      let lastCoverage = 1;
      const radius = radiusFn({ x: size }, dist);
      assert.ok(radius <= Math.max(dist, 0.001) * 0.0035);
      for (const pixelAngle of [0, 0.0002, 0.001, 0.004, 0.02]) {
        const pixel = pixelFn(dist, pixelAngle);
        const blur = blurFn(dist);
        const draw = drawFn(radius, pixel, blur);
        const width = widthFn(draw, radius * 1.25);
        const height = heightFn(radius, 0.7, pixel, blur);
        const coverage = coverageFn(radius, 0.7, width, height);
        assert.ok(Number.isFinite(coverage) && coverage > 0 && coverage <= lastCoverage + 1e-12);
        assert.ok(coverage * width * height <= radius * radius * 0.7 + 1e-12);
        assert.ok(width / height < 3, 'no long rain-like silhouettes');
        lastCoverage = coverage;
      }
    }
  }
});

test('updates copy inputs and reuse all geometry, attributes and uniform objects', (t) => {
  const snow = make(t, 80);
  const geo = snow.mesh.geometry;
  const attributes = Object.entries(geo.attributes).map(([name, attribute]) => [name, attribute, attribute.array, attribute.array.slice(), attribute.version]);
  const uniformObjects = Object.entries(snow.material.uniforms).map(([name, uniform]) => [name, uniform, uniform.value]);
  const pos = car.clone(), dir = forward.clone(), vel = velocity.clone(), air = wind.clone();
  const inputSnapshot = [pos.toArray(), dir.toArray(), vel.toArray(), air.toArray()];
  for (let i = 0; i < 500; i++) {
    snow.update(1 / 60, pos, dir, vel, air, (i % 4) / 4);
    snow.setCount(40 + i % 41);
  }
  assert.deepEqual([pos.toArray(), dir.toArray(), vel.toArray(), air.toArray()], inputSnapshot);
  assert.notEqual(snow.material.uniforms.uCarPos.value, pos);
  assert.notEqual(snow.material.uniforms.uCarFwd.value, dir);
  assert.equal(snow.mesh.geometry, geo);
  for (const [name, attribute, array, values, version] of attributes) {
    assert.equal(geo.attributes[name], attribute);
    assert.equal(attribute.array, array);
    assert.equal(attribute.version, version);
    assert.deepEqual(array, values);
  }
  for (const [name, uniform, value] of uniformObjects) {
    assert.equal(snow.material.uniforms[name], uniform);
    if (value && typeof value === 'object') assert.equal(uniform.value, value);
  }
  snow.update(0, pos, new THREE.Vector3(3, 10, -4), vel, air, 1);
  close(snow.material.uniforms.uCarFwd.value.length(), 1);
  snow.update(0, pos, still, vel, air, 1);
  assert.deepEqual(snow.material.uniforms.uCarFwd.value.toArray(), [0, -1]);
});

test('dispose releases owned resources exactly once and subsequent calls cannot resurrect flakes', () => {
  const snow = createSnow(16);
  const other = createSnow(16);
  let geometries = 0, materials = 0;
  snow.mesh.geometry.addEventListener('dispose', () => geometries++);
  snow.material.addEventListener('dispose', () => materials++);
  update(snow, 1, 1);
  snow.dispose();
  snow.dispose();
  snow.setCount(16);
  update(snow, 1, 1);
  assert.equal(geometries, 1);
  assert.equal(materials, 1);
  assert.equal(snow.mesh.visible, false);
  assert.equal(snow.mesh.geometry.instanceCount, 0);
  update(other, 1, 1);
  assert.equal(other.mesh.geometry.instanceCount, 16);
  assert.equal(other.material.uniforms.uSkyAmb, G.uSkyAmb);
  other.dispose();
});
