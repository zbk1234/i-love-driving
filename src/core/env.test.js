import assert from 'node:assert/strict';
import test from 'node:test';
import { Environment, RAINS, SNOWS } from './env.js';
import { G } from './globals.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

function skyWeights(env, day, night) {
  close(env.cur.skyDay, day);
  close(env.cur.skyNight, night);
  close(G.uSkyDay.value, day);
  close(G.uSkyNight.value, night);
}

test('the city defaults to night without changing other scene presets', () => {
  const env = new Environment();
  assert.equal(env.time, 'night');
  assert.equal(env.timeName, '夜晚');
  skyWeights(env, 0, 1);
  env.setScene('desert');
  skyWeights(env, 0.4, 0);
  env.setScene('anji');
  skyWeights(env, 1, 0);
  env.setScene('city');
  skyWeights(env, 0, 1);
  assert.equal(env.cycleTime(), '白天');
});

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

test('Meili defaults to clear alpenglow with its own remembered time', () => {
  const env = new Environment();
  env.triggerLightning();
  env.setScene('meili');
  assert.equal(env.sceneName, '中国云南 · 梅里雪山');
  assert.equal(env.timeName, '日照金山');
  assert.equal(env.isDry, true);
  assert.equal(G.uMeili.value, 1);
  assert.equal(G.uDesert.value, 0);
  assert.equal(G.uAnji.value, 0);
  skyWeights(env, 1, 0);
  assert.equal(G.uRain.value, 0);
  assert.equal(G.uFlash.value, 0);
  assert.equal(env._pulses.length, 0);
  assert.equal(env.rainName, '晴朗无雪');
  env.triggerLightning();
  assert.equal(env._pulses.length, 0);
  assert.ok(Math.exp(-6000 * G.uFogDensity.value) > 0.85);
  assert.equal(G.uLampColor.value.getHex(), 0);
  assert.ok(G.uSunColor.value.r > G.uSunColor.value.b * 5);
  assert.equal(env.cycleTime(), '雪山星河');
  env.update(30);
  skyWeights(env, 0, 1);
  assert.ok(G.uSunColor.value.b > G.uSunColor.value.r * 3);
  assert.equal(G.uRain.value, 0);
  env.setScene('city');
  assert.equal(env.timeName, '夜晚');
  assert.equal(G.uMeili.value, 0);
  env.cycleTime();
  env.setScene('meili');
  assert.equal(env.timeName, '雪山星河');
  assert.equal(env.time, 'day');
  env.cycleTime();
  env.update(30);
  skyWeights(env, 1, 0);
});

test('Meili honors explicit night and interpolates lighting without replacing shared uniforms', () => {
  const env = new Environment('night');
  const sun = G.uSunColor;
  const direction = G.uSunDir.value.clone();
  env.setScene('meili');
  skyWeights(env, 0, 1);
  env.cycleTime();
  env.update(0.45);
  const k = 1 - Math.exp(-0.45 / 0.9);
  skyWeights(env, k, 1 - k);
  close(G.uSunColor.value.r, 0.035 + 2.365 * k);
  assert.equal(G.uSunColor, sun);
  assert.ok(!G.uSunDir.value.equals(direction));
  for (const scene of ['anji', 'desert', 'city']) {
    env.setScene(scene);
    assert.equal(G.uMeili.value, 0);
    assert.ok(G.uSunDir.value.equals(direction));
  }
});

test('Meili cycles four independent snow levels without enabling rain or lightning', () => {
  const env = new Environment('day', 2);
  env.setScene('meili');
  assert.equal(env.snowTarget, 0);
  for (const level of [SNOWS[1], SNOWS[2], SNOWS[3], SNOWS[0]]) {
    assert.equal(env.cycleRain(), level.name);
    assert.equal(env.snowTarget, level.v);
    env.update(1.5);
    assert.equal(G.uRain.value, 0);
    assert.equal(env.rainIndex, 2);
    assert.equal(env.timeName, '日照金山');
    env.triggerLightning();
    assert.equal(env._pulses.length, 0);
  }
});

test('snow eases independently, accumulates slowly and stops emitting while melting', () => {
  const env = new Environment();
  env.setScene('meili');
  const snowUniforms = [G.uSnow, G.uSnowCover, G.uSnowTime];
  for (let i = 0; i < 3; i++) env.cycleRain();
  env.update(1.5);
  close(env.snow, 0.9 * (1 - Math.exp(-1)));
  close(env.snowCover, 0.9 * (1 - Math.exp(-1.5 / 22)));
  close(env.snowTime, 1.5);
  env.update(20.5);
  close(env.snowCover, 0.9 * (1 - Math.exp(-1)));
  close(env.snowTime, 22);
  assert.ok(G.uFogDensity.value > 0.0001);
  const cover = env.snowCover;
  const snow = env.snow;
  assert.equal(env.cycleRain(), '晴朗无雪');
  env.update(45);
  close(env.snowCover, cover * Math.exp(-1));
  close(env.snow, snow * Math.exp(-30));
  close(env.snowTime, 22);
  close(G.uSnowCover.value, env.snowCover);
  assert.deepEqual([G.uSnow, G.uSnowCover, G.uSnowTime], snowUniforms);
  env.cycleRain();
  env.update(1);
  close(env.snowTime, 23);
});

test('snow state is frame-rate independent and isolated when switching scenes', () => {
  const whole = new Environment();
  whole.setScene('meili');
  whole.cycleRain();
  whole.update(22);
  const split = new Environment();
  split.setScene('meili');
  split.cycleRain();
  for (let i = 0; i < 220; i++) split.update(0.1);
  close(split.snow, whole.snow);
  close(split.snowCover, whole.snowCover);
  close(split.snowTime, whole.snowTime);
  for (const scene of ['city', 'desert', 'anji']) {
    split.setScene(scene);
    split.update(4);
    assert.equal(split.snowTarget, 0);
    assert.equal(G.uSnow.value, 0);
    assert.equal(G.uSnowCover.value, 0);
    assert.equal(G.uSnowTime.value, 0);
  }
  split.setScene('meili');
  assert.equal(split.rainName, '小雪');
  close(split.snow, 0.25);
  close(split.snowCover, 0);
  close(split.snowTime, 0);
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
