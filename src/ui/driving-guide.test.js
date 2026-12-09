import test from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { projectGuideAnchor } from './driving-guide.js';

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
