import assert from 'node:assert/strict';
import test from 'node:test';
import { Environment, RAINS } from './env.js';
import { G } from './globals.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

function skyWeights(env, day, night) {
  close(env.cur.skyDay, day);
  close(env.cur.skyNight, night);
  close(G.uSkyDay.value, day);
  close(G.uSkyNight.value, night);
}

test('each manual city preset has explicit daylight and night weights', () => {
  for (const [time, day, night] of [['dusk', 0.3, 0], ['night', 0, 1], ['day', 1, 0]]) {
    const env = new Environment(time, 0);
    skyWeights(env, day, night);
    env._nextFlash = Infinity;
    env.update(3600);
    assert.equal(env.time, time, 'elapsed time must not advance the manual preset');
    skyWeights(env, day, night);
  }
});

test('manual time changes interpolate both sky weights with existing environment easing', () => {
  const env = new Environment('dusk', 0);
  const dayUniform = G.uSkyDay;
  const nightUniform = G.uSkyNight;
  env.cycleTime();
  assert.equal(env.time, 'night');
  skyWeights(env, 0.3, 0);
  env.update(0);
  skyWeights(env, 0.3, 0);
  const k = 1 - Math.exp(-0.45 / 0.9);
  env.update(0.45);
  skyWeights(env, 0.3 * (1 - k), k);

  const before = { day: env.cur.skyDay, night: env.cur.skyNight };
  env.cycleTime();
  assert.equal(env.time, 'day');
  env.update(0.45);
  skyWeights(env, before.day + (1 - before.day) * k, before.night * (1 - k));
  assert.equal(G.uSkyDay, dayUniform, 'shared uniform objects must not be replaced');
  assert.equal(G.uSkyNight, nightUniform);
  env.update(30);
  skyWeights(env, 1, 0);
});

test('sky interpolation is frame-rate independent and rain does not select time of day', () => {
  const single = new Environment('night', 0);
  single.cycleTime();
  single.update(0.9);
  const expected = { day: single.cur.skyDay, night: single.cur.skyNight };
  const split = new Environment('night', 0);
  split.cycleTime();
  for (let i = 0; i < 9; i++) split.update(0.1);
  skyWeights(split, expected.day, expected.night);

  const rainy = new Environment('night', 0);
  rainy.cycleRain();
  rainy.update(0.5);
  skyWeights(rainy, 0, 1);
  assert.ok(G.uRain.value > RAINS[0].v && G.uRain.value < RAINS[1].v);
});

test('Anji keeps foreground and mid-distance greenery clear before layered distant mist', () => {
  const env = new Environment('day', 0);
  const cityDensity = G.uFogDensity.value;
  env.setScene('anji');
  const density = G.uFogDensity.value;
  assert.ok(Math.exp(-140 * density) > 0.95);
  assert.ok(Math.exp(-500 * density) > 0.85);
  assert.ok(density < cityDensity / 3);
  env.setScene('desert');
  close(G.uFogDensity.value, 0.0036 * 0.7 * 0.18);
  env.setScene('city');
  close(G.uFogDensity.value, cityDensity);
});

test('scene changes reset sky weights without leaking night, lightning or desert lighting', () => {
  const env = new Environment('night', 3);
  const sunDirection = G.uSunDir.value.clone();
  env.triggerLightning();
  assert.ok(env._pulses.length > 0);
  env.setScene('anji');
  skyWeights(env, 1, 0);
  assert.equal(G.uAnji.value, 1);
  assert.equal(G.uDesert.value, 0);
  assert.equal(G.uRain.value, RAINS[0].v);
  assert.equal(G.uFlash.value, 0);
  assert.equal(env._pulses.length, 0);
  assert.deepEqual(G.uSunColor.value.toArray(), [0, 0, 0]);
  env.cycleTime();
  env.cycleRain();
  assert.equal(env.time, 'night');
  assert.equal(env.rainIndex, 3);
  env.update(2);
  skyWeights(env, 1, 0);

  env.setScene('desert');
  skyWeights(env, 0.4, 0);
  assert.equal(G.uAnji.value, 0);
  assert.equal(G.uDesert.value, 1);
  assert.equal(G.uRain.value, 0);
  assert.deepEqual(G.uSunColor.value.toArray(), [0.9, 0.32, 0.12]);
  assert.ok(G.uSunDir.value.equals(sunDirection));
  env.cycleTime();
  env.update(2);
  skyWeights(env, 0.4, 0);

  env.setScene('city');
  skyWeights(env, 0, 1);
  assert.equal(G.uAnji.value, 0);
  assert.equal(G.uDesert.value, 0);
  assert.equal(G.uRain.value, RAINS[3].v);
  assert.deepEqual(G.uSunColor.value.toArray(), [0, 0, 0]);
  assert.equal(G.uFlash.value, 0);
});
