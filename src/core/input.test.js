import assert from 'node:assert/strict';
import test from 'node:test';
import { Input } from './input.js';

test('menu input leaves browser navigation intact and activates only when driving starts', (t) => {
  const previousWindow = globalThis.window, previousDocument = globalThis.document;
  globalThis.window = Object.assign(new EventTarget(), { innerWidth: 1000, innerHeight: 500 });
  globalThis.document = new EventTarget();
  t.after(() => {
    if (previousWindow) globalThis.window = previousWindow;
    else delete globalThis.window;
    if (previousDocument) globalThis.document = previousDocument;
    else delete globalThis.document;
  });
  const input = new Input({ enabled: false });
  const presses = [];
  input.onPress = (code) => presses.push(code);
  const dispatch = (type, properties) => {
    const event = Object.assign(new Event(type, { cancelable: true }), properties);
    window.dispatchEvent(event);
    return event;
  };

  for (const code of ['Tab', 'Space', 'Enter', 'ArrowLeft', 'ArrowUp', 'KeyB', 'KeyQ']) {
    assert.equal(dispatch('keydown', { code }).defaultPrevented, false);
  }
  dispatch('mousemove', { clientX: 1000, clientY: 0 });
  dispatch('touchmove', { touches: [{ clientX: 0, clientY: 500 }] });
  assert.equal(input.keys.size, 0);
  assert.deepEqual(presses, []);
  assert.deepEqual(input.look, { x: 0, y: 0 });
  assert.equal(input.throttle, 0);
  assert.equal(input.brake, 0);
  assert.equal(input.steer, 0);

  input.enabled = true;
  assert.equal(dispatch('keydown', { code: 'ArrowUp' }).defaultPrevented, true);
  assert.equal(input.throttle, 1);
  dispatch('keydown', { code: 'ArrowUp', repeat: true });
  assert.deepEqual(presses, ['ArrowUp']);
  dispatch('keydown', { code: 'KeyA' });
  assert.equal(input.steer, 1);
  dispatch('keydown', { code: 'Space' });
  assert.equal(input.brake, 1);
  dispatch('keyup', { code: 'ArrowUp' });
  assert.equal(input.throttle, 0);
  dispatch('mousemove', { clientX: 1000, clientY: 0 });
  assert.deepEqual(input.look, { x: 1, y: 1 });
  dispatch('touchend', {});
  assert.deepEqual(input.look, { x: 0, y: 0 });
  dispatch('blur', {});
  assert.equal(input.keys.size, 0);
  assert.equal(new Input().enabled, true);
});
