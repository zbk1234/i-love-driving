import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { G } from '../core/globals.js';
import { WINDOW } from '../config.js';
import { createGlassMaterial } from './glass.js';
import { PowerWindow } from './window.js';
import { Wipers } from './wipers.js';

function material(t, options) {
  const values = [G.uTime.value, G.uSnowTime.value];
  G.uTime.value = 0;
  G.uSnowTime.value = 0;
  const glass = createGlassMaterial(options);
  t.after(() => {
    [G.uTime.value, G.uSnowTime.value] = values;
    glass.dispose();
  });
  return glass;
}

function render(glass, now, snowTime) {
  G.uTime.value = now;
  G.uSnowTime.value = snowTime;
  glass.onBeforeRender();
  return glass.uniforms;
}

const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function envelope(glass, age, life, since) {
  const source = glass.fragmentShader.match(/float snowEnvelope\([^]*?return ([^;]+);/)[1];
  return new Function('smoothstep', 'age', 'life', 'since', `return ${source};`)(smoothstep, age, life, since);
}

test('glass binds shared snowfall uniforms and keeps snow optics out of rain and desert branches', (t) => {
  const glass = material(t, { wipers: true });
  for (const key of ['uSnow', 'uSnowCover', 'uSnowTime', 'uMeili', 'uRain']) assert.equal(glass.uniforms[key], G[key]);
  const shader = glass.fragmentShader;
  assert.match(shader, /uMeili > 0\.5 && \(uSnow > 0\.0001 \|\| uSnowCover > 0\.0001\)/);
  assert.ok(shader.indexOf('col = snowOnGlass') < shader.indexOf('float rain = uRain'));
  const snow = shader.slice(shader.indexOf('float snowEnvelope'), shader.indexOf('void main()'));
  assert.doesNotMatch(snow, /uLens|tDrops|tClean|dropsLayer|slideLayer/);
  assert.match(snow, /snowCrystal\(p, shape\.x\)/);
  assert.match(snow, /fwidth\(q\)/);
  assert.match(snow, /wipeSince\(g, uWpA/);
  assert.match(snow, /wipeEdge\(g, uWpB/);
  assert.match(snow, /since = min\(sealS, min\(s1, s2\)\)/);
  assert.match(snow, /return mix\(col, snowColor, opacity\)/);
  assert.ok(shader.indexOf('snowOnGlass(col') < shader.indexOf('col *= uTint'));
  assert.ok(shader.indexOf('col *= uTint') < shader.indexOf('if (uHasHud'));
});

test('snow records actual fall intervals while real time continues during melting', (t) => {
  const glass = material(t);
  const u = render(glass, 100, 0);
  assert.deepEqual(u.uSnowClock.value.toArray(), [-1, 0]);
  render(glass, 101, 1);
  render(glass, 110, 10);
  assert.deepEqual(u.uSnowClock.value.toArray(), [10, 10]);
  assert.deepEqual(u.uSnowFalls.value[0].toArray(), [0, 10]);
  const snapshot = u.uSnowFalls.value.map(v => v.toArray());
  render(glass, 110, 10);
  assert.deepEqual(u.uSnowFalls.value.map(v => v.toArray()), snapshot, 'mirrors must not duplicate intervals');
  render(glass, 125, 10);
  assert.deepEqual(u.uSnowClock.value.toArray(), [10, 25]);
  render(glass, 126, 11);
  assert.deepEqual(u.uSnowFalls.value[0].toArray(), [25, 26]);
  assert.deepEqual(u.uSnowFalls.value[1].toArray(), [0, 10]);
  const emitted = birth => u.uSnowFalls.value.some(v => birth >= v.x && birth <= v.y);
  assert.equal(emitted(5), true);
  assert.equal(emitted(18), false);
  assert.equal(emitted(25.5), true);
});

test('scene resets and fresh storms clear old snow clocks without reallocating histories', (t) => {
  const glass = material(t);
  const u = render(glass, 20, 20);
  const clock = u.uSnowClock.value;
  const falls = u.uSnowFalls.value;
  const entries = falls.slice();
  render(glass, 80, 0);
  assert.deepEqual(clock.toArray(), [-1, 0]);
  assert.ok(falls.every(v => v.x === -1e4 && v.y === -1e4));
  render(glass, 82, 2);
  assert.deepEqual(clock.toArray(), [2, 2]);
  assert.deepEqual(falls[0].toArray(), [0, 2]);
  for (let i = 0; i < 40; i++) {
    render(glass, 83 + i * 2, 2 + i);
    render(glass, 84 + i * 2, 3 + i);
  }
  assert.equal(falls.length, 16);
  assert.equal(u.uSnowClock.value, clock);
  assert.equal(u.uSnowFalls.value, falls);
  entries.forEach((entry, i) => assert.equal(falls[i], entry));
});

test('snow deposits appear after landing, melt, and cannot reappear after a later blade passage', (t) => {
  const glass = material(t);
  assert.equal(envelope(glass, 0, 32, 1e4), 0);
  assert.ok(envelope(glass, 2, 32, 1e4) > 0.9);
  assert.equal(envelope(glass, 33, 32, 1e4), 0);
  assert.equal(envelope(glass, 8, 32, 3), 0);
  assert.ok(envelope(glass, 2, 32, 3) > 0.9);
  assert.equal(envelope(glass, 25, 48, 20), 0);
});

test('auto wipers respond to snow intensity and window seal uses the same real-time clock', (t) => {
  const glass = material(t, { wipers: true });
  const wipers = new Wipers();
  t.after(() => {
    wipers.parts.forEach(({ blade, arm }) => {
      blade.geometry.dispose();
      arm.geometry.dispose();
    });
    wipers.parts[0].blade.material.dispose();
  });
  wipers.mode = 'auto';
  for (const [amount, expected] of [[0, null], [0.25, 1.15], [0.55, 1.3], [0.9, 0.82]]) {
    assert.equal(wipers._config(amount)?.dur ?? null, expected);
  }
  wipers.update(100, 0.9);
  wipers.applyTo(glass);
  assert.equal(glass.uniforms.uWipe.value.y, 0.82);
  const win = new PowerWindow(glass, new THREE.Vector3(0, -1, 0));
  win.toggle();
  win.update(WINDOW.TIME, 103.4);
  assert.equal(win.open, 1);
  assert.equal(glass.uniforms.uWin.value.w, WINDOW.TRAVEL);
  assert.ok(glass.uniforms.uSeal.value.every(value => value >= 100 - 1e-5 && value <= 103.4 + 1e-5));
  win.toggle();
  win.update(WINDOW.TIME, 106.8);
  assert.equal(win.open, 0);
  assert.equal(glass.uniforms.uWin.value.w, 0);
  assert.ok(glass.uniforms.uSeal.value.every(value => value >= 103.4 - 1e-5 && value <= 106.8 + 1e-5));
});
