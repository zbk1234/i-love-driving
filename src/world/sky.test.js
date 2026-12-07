import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createSky } from './sky.js';
import { G } from '../core/globals.js';
import { COMMON } from '../shaders/common.js';

function dispose(sky) {
  sky.geometry.dispose();
  sky.material.dispose();
}

test('sky keeps its mesh API, shared environment uniforms and opaque far-depth behavior', () => {
  const sky = createSky();
  assert.ok(sky.isMesh);
  assert.equal(sky.name, 'sky');
  assert.equal(sky.frustumCulled, false);
  assert.equal(sky.renderOrder, 100);
  assert.equal(sky.material.side, THREE.BackSide);
  assert.equal(sky.material.transparent, false);
  assert.equal(sky.material.depthTest, true);
  assert.equal(sky.material.depthWrite, false);
  for (const key of ['uSkyDay', 'uSkyNight', 'uSkyTop', 'uRain', 'uSunDir', 'uReflPass', 'tNoise']) {
    assert.equal(sky.material.uniforms[key], G[key]);
  }
  const { vertexShader, fragmentShader } = sky.material;
  assert.match(vertexShader, /mat3\(viewMatrix\) \* position/);
  assert.doesNotMatch(vertexShader, /cameraPosition|modelMatrix|modelViewMatrix/);
  assert.match(vertexShader, /gl_Position\.z = gl_Position\.w \* 0\.999999/);
  assert.doesNotMatch(fragmentShader, /\bdiscard\b/);
  assert.match(fragmentShader, /vec4\(lowerHaze\(col, h, 0\.75\), 1\.0\)/);
  assert.match(fragmentShader, /vec4\(lowerHaze\(col, h, 0\.68\), 1\.0\)/);
  assert.match(fragmentShader, /gl_FragColor = vec4\(col, 1\.0\)/);
  dispose(sky);
});

test('sky-only declarations and per-material quality do not alter COMMON or shared uniforms', () => {
  const sky = createSky();
  const other = createSky();
  for (const name of ['uSkyDay', 'uSkyNight', 'uSkyDetail']) {
    assert.doesNotMatch(COMMON, new RegExp(`uniform float ${name};`));
    assert.equal(sky.material.fragmentShader.match(new RegExp(`uniform float ${name};`, 'g')).length, 1);
  }
  assert.equal(sky.material.uniforms.uSkyDetail.value, 2);
  assert.notEqual(sky.material.uniforms.uSkyDetail, other.material.uniforms.uSkyDetail);
  sky.material.uniforms.uSkyDetail.value = 0;
  assert.equal(other.material.uniforms.uSkyDetail.value, 2);
  for (const threshold of ['0\\.5', '1\\.5']) {
    const branches = sky.material.fragmentShader.match(new RegExp(`if \\(uSkyDetail > ${threshold}\\) \\{[^}]*\\}`, 'g'));
    assert.equal(branches.length, 2, 'both cloud mass and wisps must skip optional octaves');
    for (const branch of branches) assert.match(branch, /texture2D\(tNoise,/);
  }
  dispose(sky);
  dispose(other);
});

test('cloud projection is finite at horizon and zenith and smoothstep edges stay ordered', () => {
  const sky = createSky();
  const shader = sky.material.fragmentShader;
  assert.match(shader, /return d\.xz \/ \(1\.0 \+ max\(d\.y, 0\.0\)\)/);
  assert.doesNotMatch(shader, /normalize\(d\.xz/);
  const plane = ([x, y, z]) => [x / (1 + Math.max(y, 0)), z / (1 + Math.max(y, 0))];
  for (let latitude = 0; latitude <= 32; latitude++) {
    const a = latitude * Math.PI / 32;
    for (let longitude = 0; longitude < 32; longitude++) {
      const b = longitude * Math.PI / 16;
      const projected = plane([Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]);
      assert.ok(projected.every(Number.isFinite));
      assert.ok(Math.hypot(...projected) <= 1 + 1e-12);
    }
  }
  assert.deepEqual(plane([0, 1, 0]), [0, 0]);
  assert.ok(Math.abs(plane([1, 1e-7, 0])[0] - plane([1, -1e-7, 0])[0]) < 2e-7);
  for (const [, lower, upper] of shader.matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)) {
    assert.ok(Number(lower) < Number(upper), `unordered smoothstep(${lower}, ${upper})`);
  }
  dispose(sky);
});

test('celestial features are filtered, stable and hidden by rain and thick city clouds', () => {
  const sky = createSky();
  const shader = sky.material.fragmentShader;
  assert.match(shader, /fwidth\(distanceToDisc\)/);
  assert.match(shader, /length\(fwidth\(d\)\)/);
  assert.match(shader, /radius \* radius \/ \(pixelWidth \* pixelWidth\)/);
  const stars = shader.slice(shader.indexOf('float sparseStars'), shader.indexOf('vec3 lowerHaze'));
  assert.doesNotMatch(stars, /uTime/);
  assert.match(stars, /i < 12/);
  assert.match(shader, /rainClear = 1\.0 - smoothstep\(0\.30, 0\.52, uRain\)/);
  assert.match(shader, /cloudGap = 1\.0 - smoothstep\(0\.04, 0\.32, cover\)/);
  assert.match(shader, /nightVisibility = uSkyNight \* rainClear \* cloudGap/);
  assert.match(shader, /col \+= celestial \* nightVisibility/);
  assert.match(shader, /dot\(d\.xz, uFlashDir\)/);
  assert.match(shader, /sunDir = normalize\(uSunDir\)/);
  const sunRadius = Number(shader.match(/celestialDisc\(d, sunDir, ([\d.]+)\)/)[1]);
  assert.ok(sunRadius >= 0.004 && sunRadius <= 0.01, 'sun must remain a small angular disc');
  assert.doesNotMatch(shader, /sin\(uTime|cos\(uTime/);
  dispose(sky);
});
