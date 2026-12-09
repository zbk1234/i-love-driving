import { Vector3 } from 'three';
import { CAR, WIPERS } from '../config.js';
import { glassPoint } from '../car/glass.js';

export function projectGuideAnchor(anchor, matrix, camera, width, height, out) {
  out.copy(anchor).applyMatrix4(matrix).applyMatrix4(camera.matrixWorldInverse);
  if (out.z >= -camera.near) return false;
  out.applyMatrix4(camera.projectionMatrix);
  if (out.z < -1 || out.z > 1 || Math.abs(out.x) > 1 || Math.abs(out.y) > 1) return false;
  out.set((out.x + 1) * width / 2, (1 - out.y) * height / 2, out.z);
  return true;
}

function center(geometry) {
  geometry.computeBoundingBox();
  return geometry.boundingBox.getCenter(new Vector3());
}

export class DrivingGuide {
  constructor(model, hudCenter) {
    this.root = document.getElementById('driving-guide');
    this.toggleButton = document.getElementById('guide-toggle');
    this.toggleState = this.toggleButton.querySelector('.guide-toggle-state');
    this.svg = this.root.querySelector('.guide-lines');
    this.visible = false;
    this.needsLayout = true;
    const anchors = {
      wheel: new Vector3(...CAR.WHEEL_C),
      window: center(model.glass.find((part) => part.side === 'left' && part.movable).geometry),
      wipers: glassPoint(...WIPERS[0].pivot),
      hud: hudCenter.clone(),
      lights: new Vector3(CAR.EYE[0], 0.3, -12),
      stereo: center(model.screens.center),
    };
    const svgElement = (tag, attributes) => {
      const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
      for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
      return node;
    };
    this.entries = [...this.root.querySelectorAll('[data-anchor]')].map((card) => {
      const group = svgElement('g', {});
      const line = svgElement('path', { class: 'guide-line' });
      const flow = svgElement('path', { class: 'guide-line-flow' });
      const ring = svgElement('circle', { class: 'guide-target-ring', r: '7' });
      const dot = svgElement('circle', { class: 'guide-target-dot', r: '2.5' });
      group.append(line, flow, ring, dot);
      this.svg.append(group);
      return { card, anchor: anchors[card.dataset.anchor], group, line, flow, ring, dot, point: new Vector3() };
    });
    const observer = new ResizeObserver(() => { this.needsLayout = true; });
    observer.observe(this.root);
    for (const { card } of this.entries) observer.observe(card);
  }

  show(visible) {
    this.visible = visible;
    this.root.hidden = !visible;
    this.toggleButton.setAttribute('aria-expanded', String(visible));
    this.toggleState.textContent = visible ? '收起' : '显示';
    this.needsLayout = true;
  }

  start() {
    this.toggleButton.hidden = false;
    this.show(true);
  }

  update(camera, matrix) {
    if (!this.visible) return;
    if (this.needsLayout) {
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.svg.setAttribute('viewBox', `0 0 ${this.width} ${this.height}`);
      for (const entry of this.entries) {
        const rect = entry.card.getBoundingClientRect();
        entry.x = entry.card.dataset.side === 'left' ? rect.right : rect.left;
        entry.y = rect.top + rect.height / 2;
      }
      this.needsLayout = false;
    }
    for (const entry of this.entries) {
      const { card, anchor, point, group, line, flow, ring, dot, x, y } = entry;
      const visible = projectGuideAnchor(anchor, matrix, camera, this.width, this.height, point);
      group.style.display = visible ? '' : 'none';
      card.classList.toggle('offscreen', !visible);
      if (!visible) continue;
      const elbow = x + (card.dataset.side === 'left' ? 24 : -24);
      const d = `M${x.toFixed(1)},${y.toFixed(1)} L${elbow.toFixed(1)},${y.toFixed(1)} L${point.x.toFixed(1)},${point.y.toFixed(1)}`;
      line.setAttribute('d', d);
      flow.setAttribute('d', d);
      for (const node of [ring, dot]) {
        node.setAttribute('cx', point.x.toFixed(1));
        node.setAttribute('cy', point.y.toFixed(1));
      }
    }
  }
}
