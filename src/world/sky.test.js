import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createSky } from './sky.js';
import { G } from '../core/globals.js';
import { COMMON } from '../shaders/common.js';
import { METEOR_SKY } from './meteors.js';
import { readFileSync } from 'node:fs';

function dispose(sky) {
  sky.geometry.dispose();
  sky.material.dispose();
}

function shaderBlock(shader, marker) {
  const start = shader.indexOf(marker);
  assert.ok(start >= 0, `missing shader block: ${marker}`);
  const open = shader.indexOf('{', start);
  let depth = 1;
  for (let end = open + 1; end < shader.length; end++) {
    if (shader[end] === '{') depth++;
    if (shader[end] === '}' && --depth === 0) return shader.slice(open + 1, end);
  }
  assert.fail(`unterminated shader block: ${marker}`);
}

const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value));
const smoothstep = (lo, hi, value) => {
  const t = clamp((value - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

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
  for (const key of ['uMeili', 'uSkyDay', 'uSkyNight', 'uSkyTop', 'uFogColor', 'uRain', 'uSunDir', 'uSunColor', 'uPixelAngle', 'uReflPass', 'tNoise']) {
    assert.ok(G[key], `missing shared uniform: ${key}`);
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
  for (const name of ['cloudMass', 'highWisps']) {
    const cloud = shaderBlock(sky.material.fragmentShader, `${name}(vec2 p)`);
    for (const threshold of [0.5, 1.5]) {
      assert.match(shaderBlock(cloud, `if (uSkyDetail > ${threshold})`), /texture2D\(tNoise,/);
    }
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

test('Meili exits before existing weather and consumes, but never redeclares, the shared scene flag', () => {
  const sky = createSky();
  try {
    assert.equal(sky.material.uniforms.uMeili, G.uMeili);
    const shader = sky.material.fragmentShader;
    assert.equal(COMMON.match(/uniform float uMeili;/g).length, 1);
    assert.equal(shader.match(/uniform float uMeili;/g).length, 1);
    assert.doesNotMatch(shader.replace(COMMON, ''), /uniform float uMeili;/);
    const branch = shaderBlock(shader, 'if (uMeili > 0.5)');
    const main = shaderBlock(shader, 'void main()');
    const index = main.indexOf('if (uMeili > 0.5)');
    for (const marker of ['highWisps(plane)', 'if (uDesert > 0.5)', 'cloudMass(plane)', 'if (uAnji > 0.5)']) {
      assert.ok(index < main.indexOf(marker), `Meili must exit before ${marker}`);
    }
    assert.match(branch, /gl_FragColor = vec4\(lowerHaze\(col, h, 0\.65\), 1\.0\);\s*return;/);
    assert.doesNotMatch(branch, /uRain|uFlash|cloudMass|highWisps|sparseStars|moonDir/);
    assert.match(branch, /mix\(uFogColor, uSkyTop,/);
    assert.match(branch, /sunDir = normalize\(uSunDir\)/);
    assert.match(branch, /col \+= uSunColor .* dayWeight;/);
    assert.match(branch, /thinCloud \* 0\.16 \* dayWeight/);
    assert.equal((main.match(/meiliNightSky\(/g) ?? []).length, 1, 'no stars leak into the old scenes');
  } finally {
    dispose(sky);
  }
});

test('Meili night visibility follows clamped day/night weights with a continuous horizon fade', () => {
  const sky = createSky();
  const branch = shaderBlock(sky.material.fragmentShader, 'if (uMeili > 0.5)');
  const dayExpression = branch.match(/float dayWeight = ([^;]+);/)[1];
  const nightExpression = branch.match(/float nightWeight = ([^;]+);/)[1];
  // Evaluate the actual shader scalar expressions, not an independent copy of the blend.
  const weight = new Function('uSkyDay', 'uSkyNight', 'clamp', `const dayWeight = ${dayExpression}; return ${nightExpression};`);
  assert.equal(weight(1, 0, clamp), 0);
  assert.equal(weight(0, 1, clamp), 1);
  assert.equal(weight(1, 1, clamp), 0, 'daylight must extinguish stars');
  assert.equal(weight(0, 0, clamp), 0);
  assert.equal(weight(0.5, 0.5, clamp), 0.25);
  assert.equal(weight(-1, 2, clamp), 1);
  assert.equal(weight(2, -1, clamp), 0);
  let previous = 0;
  for (let i = 0; i <= 100; i++) {
    const t = i / 100;
    const value = weight(1 - t, t, clamp);
    assert.ok(value >= previous && value <= 1);
    assert.ok(value - previous <= 0.02, 'no binary night switch during interpolation');
    previous = value;
  }
  const night = shaderBlock(branch, 'if (nightWeight > 0.0)');
  assert.match(night, /max\(pixelWidth, max\(uPixelAngle, 0\.00005\)\)/);
  assert.match(night, /meiliNightSky\(d, plane, meiliPixelWidth\) \* nightWeight \* smoothstep\(0\.015, 0\.16, h\)/);
  assert.equal(smoothstep(0.015, 0.16, 0), 0);
  assert.equal(smoothstep(0.015, 0.16, 0.3), 1);
  dispose(sky);
});

test('Meili galaxy uses a stable spherical frame crossing the forward cockpit view, including at low quality', () => {
  const sky = createSky();
  const shader = sky.material.fragmentShader;
  const night = shaderBlock(shader, 'vec3 meiliNightSky');
  const helpers = shader.slice(shader.indexOf('float meiliHash'), shader.indexOf('float sparseStars'));
  assert.doesNotMatch(helpers, /uTime|cameraPosition|uOriginZ|uRoadPh|uHeadPos|atan\(|acos\(|asin\(/);
  assert.match(night, /vec3 q = vec3\(dot\(d, tangent\), dot\(d, normal\), dot\(d, coreDir\)\)/);
  const axis = name => {
    const values = night.match(new RegExp(`vec3 ${name} = normalize\\(vec3\\(([^)]+)\\)\\)`))[1];
    return new THREE.Vector3(...values.split(',').map(Number)).normalize();
  };
  const normal = axis('normal');
  const core = axis('coreDir');
  const tangent = new THREE.Vector3().crossVectors(normal, core).normalize();
  assert.ok(Math.abs(normal.dot(core)) < 1e-12, 'galactic frame must be orthonormal');
  const elevation = Math.atan2(normal.z, normal.y) * 180 / Math.PI;
  assert.ok(elevation > 12 && elevation < 27, `forward crossing too high/low: ${elevation}`);
  assert.ok(Math.abs(normal.x / normal.y) > 0.4, 'galaxy must be visibly tilted');
  assert.ok(core.z < -0.85 && core.y > Math.sin(12 * Math.PI / 180) && core.y < Math.sin(30 * Math.PI / 180));
  const front = new THREE.Vector3(0, normal.z / normal.y, -1).normalize();
  assert.ok(Math.abs(front.dot(normal)) < 1e-12);
  assert.ok(front.dot(core) > 0.97, 'warm core must be in front, not behind the driver');
  for (const x of [-0.35, 0, 0.35]) {
    const y = (normal.z - normal.x * x) / normal.y;
    const d = new THREE.Vector3(x, y, -1).normalize();
    assert.ok(Math.abs(d.dot(normal)) < 1e-12);
    assert.ok(d.y > 0.08 && d.y < 0.6, 'diagonal arc stays above the forward mountains');
  }
  for (let latitude = 0; latitude <= 32; latitude++) {
    for (let longitude = 0; longitude < 32; longitude++) {
      const a = latitude * Math.PI / 32;
      const b = longitude * Math.PI / 16;
      const d = new THREE.Vector3(Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b));
      const q = new THREE.Vector3(d.dot(tangent), d.dot(normal), d.dot(core));
      assert.ok(q.toArray().every(Number.isFinite));
      assert.ok(Math.abs(q.lengthSq() - 1) < 1e-12, 'no seam or singularity at poles/horizon');
    }
  }
  const grain = shaderBlock(shader, 'vec2 meiliGrain');
  assert.equal(grain.match(/\.ba\b/g).length, 3);
  assert.doesNotMatch(grain, /\.rg(?:ba|b)?\b/);
  const base = night.replace(/if \(uSkyDetail > [\d.]+\) \{[^}]*\}/g, '');
  assert.equal(base.match(/meiliNoise\(/g).length, 2);
  for (const feature of ['band', 'core', 'dust', 'nebula', 'meiliStarLayer']) assert.ok(base.includes(feature));
  assert.doesNotMatch(base, /meiliGrain\(/);
  for (const threshold of ['0\\.5', '1\\.5']) {
    const optional = night.match(new RegExp(`if \\(uSkyDetail > ${threshold}\\) \\{[^}]*\\}`, 'g'));
    assert.equal(optional.length, 2, 'quality skips both extra nebula detail and a star layer');
    assert.match(optional[0], /meiliGrain\(/);
    assert.match(optional[1], /meiliStarLayer\(/);
  }
  dispose(sky);
});

test('meteors share the sky depth and appear only in the Meili night branch', () => {
  const sky = createSky();
  const other = createSky();
  try {
    assert.equal(typeof sky.updateMeteors, 'function');
    assert.ok(sky.material.fragmentShader.includes(METEOR_SKY));
    for (const name of ['uMeteorHeads', 'uMeteorTangents', 'uMeteorShapes']) {
      assert.equal(sky.material.uniforms[name].value.length, 7);
      assert.notEqual(sky.material.uniforms[name].value, other.material.uniforms[name].value);
    }
    const main = shaderBlock(sky.material.fragmentShader, 'void main()');
    const branch = shaderBlock(main, 'if (uMeili > 0.5)');
    const night = shaderBlock(branch, 'if (nightWeight > 0.0)');
    assert.equal((main.match(/meiliMeteors\(/g) ?? []).length, 1);
    assert.match(night, /if \(uMeteorCount > 0\) col \+= meiliMeteors\(d, meiliPixelWidth\) \* nightWeight/);
    assert.ok(branch.indexOf('meiliMeteors(') < branch.indexOf('float snowVeil'), 'snow veil must attenuate meteor light');
    const now = new Date(2026, 11, 10, 21, 5).getTime();
    sky.updateMeteors(now, true);
    assert.equal(sky.material.uniforms.uMeteorCount.value, 1);
    sky.updateMeteors(now + 100, false);
    assert.equal(sky.material.uniforms.uMeteorCount.value, 0);
    assert.equal(other.material.uniforms.uMeteorCount.value, 0);
    const source = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
    assert.match(source, /sky\.updateMeteors\(Date\.now\(\), env\.isMeili && env\.meiliTime === 'night'\)/);
    assert.ok(source.indexOf('env.update(dt)') < source.indexOf('sky.updateMeteors(Date.now()'));
  } finally {
    dispose(sky);
    dispose(other);
  }
});

test('Meili stars use bounded hashed neighborhoods and angular filtering for low-res/mirror targets', () => {
  const sky = createSky();
  const shader = sky.material.fragmentShader;
  const stars = shaderBlock(shader, 'vec3 meiliStarLayer');
  assert.match(stars, /hash21\(id \+ seed\)/);
  assert.match(stars, /hash22\(id \+ seed \+ 19\.7\)/);
  assert.match(stars, /for \(int y = -1; y <= 1; y\+\+\)/);
  assert.match(stars, /for \(int x = -1; x <= 1; x\+\+\)/);
  assert.equal(stars.match(/for \(/g).length, 2, 'at most nine cells per layer');
  assert.match(stars, /cellFootprint = pixelWidth \* scale \* \(1\.0 \+ dot\(plane, plane\)\) \* 0\.5/);
  assert.match(stars, /1\.0 - smoothstep\(0\.35, 0\.72, cellFootprint\)/);
  assert.match(stars, /max\(pixelWidth, r \* 0\.5\)/);
  assert.match(stars, /r \* r \/ \(filterWidth \* filterWidth\)/);
  assert.match(stars, /smoothstep\(coverage - 0\.01, coverage \+ 0\.01, pick\)/);
  assert.match(stars, /vec3 axis = vec3\(2\.0 \* p\.x, 1\.0 - p2, 2\.0 \* p\.y\) \/ \(1\.0 \+ p2\)/);
  for (const p of [[0, 0], [1, 0], [0, -1], [0.4, -0.6]]) {
    const p2 = p[0] ** 2 + p[1] ** 2;
    const d = [2 * p[0], 1 - p2, 2 * p[1]].map(v => v / (1 + p2));
    assert.ok(Math.abs(Math.hypot(...d) - 1) < 1e-12);
    assert.ok(Math.abs(d[0] / (1 + d[1]) - p[0]) < 1e-12);
    assert.ok(Math.abs(d[2] / (1 + d[1]) - p[1]) < 1e-12);
  }
  const layers = [...shaderBlock(shader, 'vec3 meiliNightSky').matchAll(/meiliStarLayer\(d, plane, pixelWidth, ([\d.]+), ([\d.]+),/g)];
  assert.equal(layers.length, 3, 'low/medium/high budgets are 9/18/27 cells, not hundreds');
  for (const [, scaleText, radiusText] of layers) {
    const scale = Number(scaleText);
    const radius = Number(radiusText);
    for (const planeLengthSq of [0, 0.5, 1]) {
      let previous = 1;
      for (const pixelWidth of [0.00005, 0.0005, 0.001, 0.002, 0.004, 0.01, 0.05]) {
        const footprint = pixelWidth * scale * (1 + planeLengthSq) * 0.5;
        const resolved = 1 - smoothstep(0.35, 0.72, footprint);
        const filtered = Math.min(1, radius ** 2 / Math.max(pixelWidth, radius * 0.5) ** 2) * resolved;
        assert.ok(Number.isFinite(filtered) && filtered >= 0 && filtered <= previous);
        previous = filtered;
      }
      assert.equal(previous, 0, 'unresolved cells must fade out instead of crawling');
    }
  }
  dispose(sky);
});
