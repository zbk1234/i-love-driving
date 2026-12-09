import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { CenterScreen } from './cluster.js';

function screenFixture(t) {
  const canvases = [];
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement(tag) {
        assert.equal(tag, 'canvas');
        const calls = [];
        const methods = ['scale', 'fillRect', 'beginPath', 'moveTo', 'lineTo', 'roundRect', 'fill', 'stroke', 'save', 'translate', 'rotate', 'strokeText', 'fillText', 'restore', 'arc', 'closePath', 'drawImage'];
        const ctx = Object.fromEntries(methods.map((name) => [name, (...args) => calls.push({ name, args, fillStyle: ctx.fillStyle, strokeStyle: ctx.strokeStyle, lineWidth: ctx.lineWidth })]));
        const canvas = { getContext: () => ctx, calls };
        canvases.push(canvas);
        return canvas;
      },
    },
  });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  });
  const screen = new CenterScreen();
  t.after(() => screen.texture.dispose());
  return { screen, canvases };
}

const texts = (canvas) => canvas.calls.filter(({ name }) => name === 'fillText').map(({ args }) => args[0]);
const state = { speed: 20, auto: true, cruise: 25, wiper: 'off', highBeam: false, temp: 18 };

test('center map is a cached Beijing Shuangqiao schematic with consistent texture resolution', (t) => {
  const { screen, canvases } = screenFixture(t);
  assert.equal(canvases.length, 2);
  assert.deepEqual([screen.canvas.width, screen.canvas.height], [1080, 1188]);
  assert.deepEqual([screen.map.width, screen.map.height], [1080, 750]);
  assert.equal(screen.texture.image, screen.canvas);
  assert.equal(screen.texture.flipY, false);
  assert.equal(screen.texture.colorSpace, THREE.SRGBColorSpace);
  const labels = texts(screen.map);
  for (const label of ['双桥', '京通快速路', '朝阳路', '东五环', '双桥路', '管庄路', '广渠路', '传媒大学', '北京市朝阳区 · 双桥', '离线示意导航']) {
    assert.ok(labels.includes(label), `missing map label: ${label}`);
  }
  const mapCalls = screen.map.calls.length;
  screen.update(0, state);
  screen.update(1, state);
  assert.equal(screen.map.calls.length, mapCalls, 'static roads are not redrawn every update');
  assert.deepEqual(screen.canvas.calls.filter(({ name }) => name === 'drawImage').at(-1).args, [screen.map, 0, 0, 720, 500]);
});

test('center map uses a dark blue base, cyan roads and light labels with matching controls', (t) => {
  const { screen } = screenFixture(t);
  const background = screen.map.calls.find(({ name }) => name === 'fillRect');
  assert.equal(background.fillStyle, '#222e43');
  const roads = screen.map.calls.filter(({ name }) => name === 'stroke').map(({ strokeStyle }) => strokeStyle);
  for (const color of ['#48687d', '#4c9cb7', '#40d7d0']) assert.ok(roads.includes(color));
  const label = screen.map.calls.find(({ name, args }) => name === 'fillText' && args[0] === '双桥');
  assert.equal(label.fillStyle, '#d9e8f3');
  const outline = screen.map.calls.find(({ name, args }) => name === 'strokeText' && args[0] === '双桥');
  assert.equal(outline.strokeStyle, background.fillStyle);
  screen.update(0, state);
  const fills = screen.canvas.calls.filter(({ name }) => name === 'fill');
  assert.equal(fills[0].fillStyle, '#263f56');
  assert.equal(fills[1].fillStyle, '#30445c');
  assert.equal(screen.canvas.calls.find(({ name, args }) => name === 'fillText' && args[0] === '72').fillStyle, '#e3f3ff');
});

test('map roads and route remain thin with distinct road classes and scaled direction marks', (t) => {
  const { screen } = screenFixture(t);
  const widths = (color) => screen.map.calls.filter(({ name, strokeStyle }) => name === 'stroke' && strokeStyle === color).map(({ lineWidth }) => lineWidth);
  const streets = widths('#48687d');
  const highways = widths('#4c9cb7');
  assert.equal(streets.length, 9);
  assert.equal(highways.length, 3);
  assert.ok(Math.min(...streets) >= 1.5 && Math.max(...streets) <= 3.5);
  assert.ok(Math.min(...highways) > Math.max(...streets));
  assert.ok(Math.max(...highways) <= 5.5);
  assert.ok(Math.max(...widths('#293f56')) <= 6.3);
  assert.deepEqual(widths('#254959'), [8]);
  assert.deepEqual(widths('#299caa'), [6]);
  assert.deepEqual(widths('#40d7d0'), [4.5]);
  assert.deepEqual(widths('#e0ffff'), Array(5).fill(1.2));
});

test('center navigation keeps speed, distance, radio and vehicle information live', (t) => {
  const { screen } = screenFixture(t);
  screen.update(0, state);
  let labels = texts(screen.canvas);
  for (const label of ['2.4 公里', '京通快速路 · 通州方向', '继续直行', '72', 'FM 101.7', '巡航 90 km/h', '车外 18°C', '22.0°C']) {
    assert.ok(labels.includes(label), `missing screen label: ${label}`);
  }
  const version = screen.texture.version;
  screen.canvas.calls.length = 0;
  screen.update(0.25, state);
  assert.equal(screen.canvas.calls.length, 0);
  assert.equal(screen.texture.version, version);
  screen.update(9.75, { ...state, auto: false, wiper: 'high', highBeam: true, temp: 12 });
  labels = texts(screen.canvas);
  for (const label of ['2.2 公里', '手动驾驶', '雨刮 高速 · 远光', '车外 12°C']) assert.ok(labels.includes(label), label);
  assert.equal(screen.texture.version, version + 1);
});

test('schematic route distance switches to meters and loops without leaving the local map', (t) => {
  const { screen } = screenFixture(t);
  screen.update(75, state);
  assert.ok(texts(screen.canvas).includes('900 米'));
  screen.canvas.calls.length = 0;
  screen.update(45, state);
  assert.ok(texts(screen.canvas).includes('2.4 公里'));
  assert.ok(texts(screen.map).includes('北京市朝阳区 · 双桥'));
});
