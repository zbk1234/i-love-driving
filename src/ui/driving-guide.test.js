import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { DrivingGuide, projectGuideAnchor } from './driving-guide.js';

function camera() {
  const value = new PerspectiveCamera(60, 2, 0.1, 100);
  value.updateMatrixWorld();
  return value;
}

test('guide projects local anchors into viewport CSS pixels', () => {
  const point = new Vector3();
  assert.equal(projectGuideAnchor(new Vector3(0, 0, -2), new Matrix4(), camera(), 1000, 500, point), true);
  assert.equal(point.x, 500);
  assert.equal(point.y, 250);
  assert.equal(projectGuideAnchor(new Vector3(0, 0, -2), new Matrix4(), camera(), 400, 800, point), true);
  assert.equal(point.x, 200);
  assert.equal(point.y, 400);
});

test('guide follows cabin translation and camera movement', () => {
  const eye = camera();
  eye.position.set(5, 2, -30);
  eye.updateMatrixWorld();
  const matrix = new Matrix4().makeTranslation(5, 2, -30);
  const point = new Vector3();
  const anchor = new Vector3(0, 0, -2);
  assert.equal(projectGuideAnchor(anchor, matrix, eye, 1000, 500, point), true);
  assert.ok(Math.abs(point.x - 500) < 1e-8);
  assert.ok(Math.abs(point.y - 250) < 1e-8);
  eye.rotation.y = 0.2;
  eye.updateMatrixWorld();
  assert.equal(projectGuideAnchor(anchor, matrix, eye, 1000, 500, point), true);
  assert.ok(point.x > 500);
  assert.deepEqual(anchor.toArray(), [0, 0, -2]);
});

test('guide does not draw misleading lines to anchors outside the camera frustum', () => {
  const eye = camera();
  for (const anchor of [[0, 0, 2], [0, 0, -0.01], [0, 0, -200], [20, 0, -2], [0, 20, -2]]) {
    assert.equal(projectGuideAnchor(new Vector3(...anchor), new Matrix4(), eye, 1000, 500, new Vector3()), false);
  }
});

function guideFixture(t, reduced = false) {
  const element = (left = 20, top = 100, width = 200, height = 100) => ({
    style: {}, dataset: {}, attributes: {}, children: [], hidden: true,
    classList: { toggle() {} },
    setAttribute(name, value) { this.attributes[name] = value; },
    append(...nodes) { this.children.push(...nodes); },
    getBoundingClientRect() { return { left, top, width, height, right: left + width }; },
  });
  const cards = ['wipers', 'window', 'wheel', 'hud', 'lights', 'stereo'].map((anchor, i) => {
    const card = element(i < 3 ? 20 : 780, 100 + i % 3 * 110);
    card.dataset = { anchor, side: i < 3 ? 'left' : 'right' };
    return card;
  });
  const root = element();
  const parts = { '.guide-lines': element(), '.guide-heading': element(), '.guide-footer': element(200, 440, 600, 50) };
  root.querySelector = (selector) => parts[selector];
  root.querySelectorAll = () => cards;
  const button = element(820, 24, 160, 42);
  const state = element();
  button.querySelector = () => state;
  const motion = { matches: reduced };
  let resize;
  const globals = {
    document: {
      getElementById: (id) => id === 'driving-guide' ? root : button,
      createElementNS: () => element(),
    },
    window: { innerWidth: 1000, innerHeight: 500, matchMedia: () => motion },
    ResizeObserver: class {
      constructor(callback) { resize = callback; }
      observe() {}
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const geometry = new BoxGeometry();
  t.after(() => geometry.dispose());
  const guide = new DrivingGuide({ glass: [{ side: 'left', movable: true, geometry }], screens: { center: geometry } }, new Vector3());
  for (const entry of guide.entries) entry.anchor.set(0, 0, -2);
  const eye = camera();
  const matrix = new Matrix4();
  return {
    guide, root, button, motion,
    resize: () => resize(),
    tick(ms) {
      now += ms;
      t.mock.timers.tick(ms);
      guide.update(eye, matrix, now);
    },
  };
}

test('guide staggers cards down the left column then the right at 100ms intervals before extending lines', (t) => {
  const { guide, root, button, tick } = guideFixture(t);
  guide.start();
  assert.equal(button.hidden, false);
  assert.equal(root.hidden, false);
  assert.equal(button.attributes['aria-expanded'], 'true');
  const cards = guide.panels.filter(({ entry }) => entry);
  assert.deepEqual(cards.map(({ element }) => element.dataset.anchor), ['wipers', 'window', 'wheel', 'hud', 'lights', 'stereo']);
  for (const { element, rect } of cards) {
    const values = element.style.transform.match(/-?\d+(?:\.\d+)?/g).map(Number);
    assert.equal(rect.left + values[0], 820);
    assert.equal(rect.top + values[1], 24);
    assert.ok(Math.abs(rect.width * values[2] - 160) < 1e-8);
    assert.ok(Math.abs(rect.height * values[3] - 42) < 1e-8);
    assert.equal(element.style.opacity, '0');
    assert.equal(element.style.visibility, 'hidden');
  }
  for (let i = 0; i < cards.length; i++) {
    tick(i === 0 ? 50 : 100);
    assert.ok(cards[i].position > 0);
    for (let j = i + 1; j < cards.length; j++) assert.equal(cards[j].position, 0);
    assert.equal(guide.lineProgress, 0);
    assert.equal(root.dataset.phase, 'cards');
  }
  tick(710);
  for (const { element } of guide.panels) assert.equal(element.style.transform, 'none');
  assert.equal(guide.lineProgress, 0);
  tick(240);
  assert.equal(root.dataset.phase, 'lines');
  assert.equal(guide.lineProgress, 0.5);
  const { halo, ring, dot, line, flow, group } = guide.entries[0];
  assert.equal(halo.attributes.cx, dot.attributes.cx);
  assert.equal(halo.attributes.cy, dot.attributes.cy);
  assert.ok(group.children.indexOf(halo) < group.children.indexOf(ring));
  assert.equal(ring.attributes.cx, dot.attributes.cx);
  assert.equal(ring.attributes.cy, dot.attributes.cy);
  assert.ok(line.attributes.d.endsWith(`L${dot.attributes.cx},${dot.attributes.cy}`));
  assert.equal(line.attributes.d, flow.attributes.d);
  tick(240);
  assert.equal(root.dataset.phase, 'open');
  assert.equal(dot.attributes.cx, '500.0');
  assert.equal(dot.attributes.cy, '250.0');
});

test('guide waits five seconds, retracts lines over 780ms, then staggers opaque cards in the same order', (t) => {
  const { guide, root, button, tick } = guideFixture(t);
  guide.start();
  tick(4999);
  assert.equal(guide.visible, true);
  tick(1);
  assert.equal(guide.visible, false);
  assert.equal(root.hidden, false);
  assert.equal(button.attributes['aria-expanded'], 'false');
  tick(390);
  assert.equal(guide.lineProgress, 0.5);
  for (const { position } of guide.panels) assert.equal(position, 1);
  tick(390);
  assert.equal(guide.lineProgress, 0);
  for (const { halo, dot, x, y, group } of guide.entries) {
    assert.equal(dot.attributes.cx, x.toFixed(1));
    assert.equal(dot.attributes.cy, y.toFixed(1));
    assert.equal(halo.attributes.cx, dot.attributes.cx);
    assert.equal(halo.attributes.cy, dot.attributes.cy);
    assert.equal(group.style.opacity, '0');
  }
  const cards = guide.panels.filter(({ entry }) => entry);
  for (let i = 0; i < cards.length; i++) {
    tick(i === 0 ? 50 : 100);
    assert.ok(cards[i].position < 1);
    for (let j = i + 1; j < cards.length; j++) assert.equal(cards[j].position, 1);
    for (const { element } of guide.panels) assert.equal(element.style.opacity, '1');
    assert.equal(root.hidden, false);
  }
  assert.equal(cards[0].element.style.visibility, '');
  tick(710);
  assert.equal(cards[0].element.style.visibility, 'hidden');
  assert.equal(root.hidden, true);
  assert.equal(root.dataset.phase, 'closed');
});

test('the footer slides below the viewport without scaling or fading and returns from below', (t) => {
  const { guide, root, tick } = guideFixture(t);
  const footer = guide.panels.at(-1);
  guide.show(true);
  assert.equal(footer.element.style.transform, 'translateY(84px)');
  assert.equal(footer.element.style.opacity, '1');
  tick(1740);
  guide.show(false);
  tick(780 + 380);
  assert.equal(footer.element.style.transform, 'translateY(42px)');
  assert.equal(footer.element.style.opacity, '1');
  tick(380);
  assert.equal(footer.element.style.transform, 'translateY(84px)');
  assert.equal(footer.element.style.visibility, 'hidden');
  assert.equal(root.hidden, false);
  guide.show(true);
  tick(380);
  assert.equal(footer.element.style.transform, 'translateY(42px)');
  assert.equal(footer.element.style.visibility, '');
});

test('manual reopening cancels the initial auto-hide timer', (t) => {
  const { guide, root, tick } = guideFixture(t);
  guide.start();
  tick(1740);
  guide.show(false);
  tick(2040);
  assert.equal(root.hidden, true);
  guide.show(true);
  tick(10000);
  assert.equal(guide.visible, true);
  assert.equal(root.dataset.phase, 'open');
});

test('guide preserves every panel position when reversing a staggered transition', (t) => {
  const { guide, tick } = guideFixture(t);
  guide.show(true);
  tick(400);
  const transforms = guide.panels.map(({ element }) => element.style.transform);
  guide.show(false);
  assert.deepEqual(guide.panels.map(({ element }) => element.style.transform), transforms);
  tick(120);
  assert.ok(Math.abs(guide.panels[0].position - 280 / 760) < 1e-12);
  guide.show(true);
  tick(3000);
  assert.equal(guide.root.dataset.phase, 'open');
  guide.show(false);
  tick(390);
  const progress = guide.lineProgress;
  guide.show(true);
  assert.equal(guide.lineProgress, progress);
  tick(240);
  assert.equal(guide.root.dataset.phase, 'open');
  assert.equal(guide.lineProgress, 1);
});

test('reversing after only some cards have closed waits for them to return before showing lines', (t) => {
  const { guide, tick } = guideFixture(t);
  guide.show(true);
  tick(1740);
  guide.show(false);
  tick(780 + 900);
  const transforms = guide.panels.map(({ element }) => element.style.transform);
  guide.show(true);
  assert.deepEqual(guide.panels.map(({ element }) => element.style.transform), transforms);
  tick(400);
  assert.equal(guide.lineProgress, 0);
  tick(3000);
  assert.equal(guide.root.dataset.phase, 'open');
  for (const { element } of guide.panels) assert.equal(element.style.visibility, '');
});

test('guide remeasures the button and footer exit when layout changes during a transition', (t) => {
  const { guide, button, tick, resize } = guideFixture(t);
  guide.show(true);
  tick(380);
  const positions = guide.panels.map(({ position }) => position);
  button.getBoundingClientRect = () => ({ left: 660, top: 16, width: 140, height: 42 });
  window.innerHeight = 800;
  resize();
  tick(0);
  assert.deepEqual(guide.panels.map(({ position }) => position), positions);
  assert.equal(guide.buttonRect.left, 660);
  assert.equal(guide.panels[0].element.style.transform, 'translate(320px, -42px) scale(0.85, 0.71)');
  assert.equal(guide.panels.at(-1).element.style.transform, 'translateY(192px)');
});

test('guide skips spatial animation for reduced motion while keeping auto-hide', (t) => {
  const { guide, root, tick } = guideFixture(t, true);
  guide.start();
  assert.equal(root.dataset.phase, 'open');
  tick(5000);
  assert.equal(root.hidden, true);
  guide.show(true);
  assert.equal(root.dataset.phase, 'open');
  guide.show(false);
  assert.equal(root.hidden, true);
});

test('cards push the button only on arrival and the final impact settles after the guide is hidden', (t) => {
  const { guide, button, root, tick } = guideFixture(t);
  guide.show(true);
  tick(1740);
  assert.equal(button.style.transform, 'none');
  guide.show(false);
  tick(780 + 759);
  assert.equal(guide.impacts.length, 0);
  assert.equal(button.style.transform, 'none');
  tick(1);
  assert.equal(guide.impacts.length, 1);
  assert.equal(guide.impacts[0].side, 'left');
  tick(60);
  assert.equal(button.style.transform, 'translate(2.4px, -2.8px)');
  tick(40);
  assert.equal(guide.impacts.length, 2);
  tick(100);
  assert.equal(guide.impacts.length, 3);
  tick(100);
  assert.equal(guide.impacts.at(-1).side, 'right');
  tick(200);
  assert.equal(root.hidden, true);
  tick(60);
  assert.ok(guide.impacts.every(({ side }) => side === 'right'));
  const [x, y] = button.style.transform.match(/-?\d+(?:\.\d+)?/g).map(Number);
  assert.equal(x, 0);
  assert.ok(y < 0 && y >= -5);
  tick(300);
  assert.equal(button.style.transform, 'none');
  assert.equal(guide.impacts.length, 0);
});

test('button impacts are bounded and layout measurements ignore the temporary displacement', (t) => {
  const { guide, button, tick, resize } = guideFixture(t);
  guide.show(true);
  tick(1740);
  guide.show(false);
  tick(780 + 760 + 60);
  const transform = button.style.transform;
  button.getBoundingClientRect = () => {
    assert.equal(button.style.transform, 'none');
    return { left: 820, top: 24, width: 160, height: 42 };
  };
  resize();
  tick(0);
  assert.equal(guide.buttonRect.left, 820);
  assert.equal(guide.buttonRect.top, 24);
  assert.equal(button.style.transform, transform);
  for (let i = 0; i < 80; i++) {
    tick(10);
    if (button.style.transform === 'none') continue;
    const [x, y] = button.style.transform.match(/-?\d+(?:\.\d+)?/g).map(Number);
    assert.ok(x >= 0 && x <= 4 && y <= 0 && y >= -5);
  }
  assert.equal(button.style.transform, 'none');
});

test('reopening or reduced motion cancels active button impacts', (t) => {
  const { guide, button, motion, tick } = guideFixture(t);
  guide.show(true);
  tick(1740);
  guide.show(false);
  tick(1600);
  assert.notEqual(button.style.transform, 'none');
  guide.show(true);
  assert.equal(button.style.transform, 'none');
  assert.equal(guide.impacts.length, 0);
  tick(1740);
  guide.show(false);
  tick(1600);
  motion.matches = true;
  tick(0);
  assert.equal(button.style.transform, 'none');
  assert.equal(guide.impacts.length, 0);
});

test('a delayed frame does not replay impacts that have already settled', (t) => {
  const { guide, button, tick } = guideFixture(t);
  guide.show(true);
  tick(1740);
  guide.show(false);
  tick(10000);
  assert.equal(button.style.transform, 'none');
  assert.equal(guide.impacts.length, 0);
});

test('guide still suppresses offscreen targets while animating', (t) => {
  const { guide, tick } = guideFixture(t);
  guide.show(true);
  guide.entries[0].anchor.set(0, 0, 2);
  tick(2000);
  assert.equal(guide.entries[0].group.style.display, 'none');
  assert.equal(guide.entries[1].group.style.display, '');
});
