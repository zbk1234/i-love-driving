import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { G, shared, TRAFFIC_LIGHTS } from '../core/globals.js';
import { LIGHTING } from './common.js';
import { createRoad } from '../world/road.js';

const trafficUniforms = ['uTrafficHeadCount', 'uTrafficHeadPos', 'uTrafficHeadDir', 'uTrafficHeadColor'];

test('traffic lighting defaults to zero active lamps and initializes both shader outputs before the loop', () => {
  assert.equal(G.uTrafficHeadCount.value, 0);
  const traffic = LIGHTING.split('void trafficLight(')[1].split('// 路灯的漫反射')[0];
  assert.match(traffic, /diff = vec3\(0\.0\);\s+spec = vec3\(0\.0\);\s+for/);
  assert.match(traffic, new RegExp(`for \\(int i = 0; i < ${TRAFFIC_LIGHTS}; i\\+\\+\\)`));
  assert.match(traffic, /if \(i >= uTrafficHeadCount\) break;/);
  assert.match(LIGHTING, /uniform int uTrafficHeadCount;/);
});

test('traffic uniform arrays have eight independent, shared slots with matching shader capacities', () => {
  assert.equal(TRAFFIC_LIGHTS, 8);
  const uniforms = shared();
  for (const name of trafficUniforms) assert.equal(uniforms[name], G[name]);
  for (const [name, type, glsl] of [
    ['uTrafficHeadPos', THREE.Vector4, 'vec4'],
    ['uTrafficHeadDir', THREE.Vector2, 'vec2'],
    ['uTrafficHeadColor', THREE.Color, 'vec3'],
  ]) {
    const slots = G[name].value;
    assert.equal(slots.length, TRAFFIC_LIGHTS);
    assert.equal(new Set(slots).size, TRAFFIC_LIGHTS);
    assert.ok(slots.every((slot) => slot instanceof type));
    assert.equal(uniforms[name].value, slots);
    assert.match(LIGHTING, new RegExp(`uniform ${glsl} ${name}\\[${TRAFFIC_LIGHTS}\\];`));
  }
  assert.ok(G.uTrafficHeadColor.value.every((color) => color.r === 0 && color.g === 0 && color.b === 0));
});

test('traffic shader retains soft beam boundaries and safe vertical and half-vector expressions', () => {
  const traffic = LIGHTING.split('void trafficLight(')[1].split('// 路灯的漫反射')[0];
  assert.match(traffic, /vec2\(lateral - pos\.w, lateral \+ pos\.w\) \/ beamWidth/);
  assert.match(traffic, /float beamWidth = 0\.55 \+ 0\.095 \* f;/);
  assert.match(traffic, /if \(f <= 0\.5 \|\| f >= 58\.0\) continue;/);
  assert.match(traffic, /0\.28 \* exp\(-lateral \* lateral \/ \(scatterWidth \* scatterWidth\)\)/);
  assert.match(traffic, /smoothstep\(0\.5, 2\.5, f\)/);
  assert.match(traffic, /1\.0 - smoothstep\(32\.0, 58\.0, f\)/);
  assert.match(traffic, /1\.0 - smoothstep\(-0\.025, 0\.015, slope\)/);
  assert.match(traffic, /exp\(-verticalSlope \* verticalSlope\)/);
  assert.match(traffic, /halfDir \/ max\(length\(halfDir\), 1e-4\)/);
});

test('shared surface lighting applies traffic diffuse and restrained gloss without changing the player beam call', () => {
  const surface = LIGHTING.split('vec3 shadeSurface(')[1].split('vec3 applyFog(')[0];
  assert.match(surface, /trafficLight\(P, N, V, shin, td, ts\);/);
  assert.match(surface, /albedo \* \(amb \+ ld \+ td \+ sunlight/);
  assert.match(surface, /gloss \* \(ls \+ ts \* 0\.35\)/);
  assert.match(surface, /float hb = headBeam\(P\);/);
});

test('wet road integrates traffic light with markings and puddle gloss while dry branches use shadeSurface', () => {
  const road = createRoad({ add() {} });
  try {
    for (const name of trafficUniforms) assert.equal(road.material.uniforms[name], G[name]);
    const shader = road.material.fragmentShader;
    assert.ok(shader.includes(LIGHTING));
    const main = shader.split('void main() {')[1];
    const desert = main.split('if (uDesert > 0.5) {')[1].split('if (uMeili > 0.5) {')[0];
    const meili = main.split('if (uMeili > 0.5) {')[1].split('// ---- 积水')[0];
    for (const branch of [desert, meili]) {
      assert.match(branch, /vec3 col = shadeSurface\(albedo, N, V, P,/);
      assert.match(branch, /return;/);
      assert.doesNotMatch(branch, /texture2D\(tRefl|trafficLight\(/);
    }
    const wet = main.split('// ---- 漫反射')[1];
    assert.match(wet, /trafficLight\(P, vec3\(0\.0, 1\.0, 0\.0\), V, 20\.0, td, ts\);/);
    assert.match(wet, /albedo \* \(amb \+ ld \+ td \+/);
    assert.match(wet, /paint \* mark \* td \* 0\.08/);
    assert.match(wet, /col = col \* \(1\.0 - Fw\) \+ refl \* Fw;/);
    assert.match(wet, /col \+= ts \* \(0\.008 \+ 0\.024 \* puddle\) \* \(0\.25 \+ 0\.75 \* uRain\)/);
    assert.match(wet, /float hb = headBeam\(P\);/);
  } finally {
    road.mesh.geometry.dispose();
    road.material.dispose();
  }
});
