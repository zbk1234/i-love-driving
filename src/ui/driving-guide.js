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

const CARD_DURATION = 760;
const CARD_STAGGER = 100;
const LINE_OPEN_DURATION = 480;
const LINE_CLOSE_DURATION = 780;
const IMPACT_DURATION = 360;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const ease = (value) => {
  const t = clamp(value, 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export class DrivingGuide {
  constructor(model, hudCenter) {
    this.root = document.getElementById('driving-guide');
    this.toggleButton = document.getElementById('guide-toggle');
    this.toggleState = this.toggleButton.querySelector('.guide-toggle-state');
    this.svg = this.root.querySelector('.guide-lines');
    this.heading = this.root.querySelector('.guide-heading');
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.visible = false;
    this.linePosition = 0;
    this.transition = null;
    this.animating = false;
    this.impacts = [];
    this.autoHideTimer = null;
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
      const halo = svgElement('circle', { class: 'guide-target-halo', r: '12' });
      const ring = svgElement('circle', { class: 'guide-target-ring', r: '7' });
      const dot = svgElement('circle', { class: 'guide-target-dot', r: '2.5' });
      group.append(line, flow, halo, ring, dot);
      this.svg.append(group);
      return { card, anchor: anchors[card.dataset.anchor], group, line, flow, halo, ring, dot, point: new Vector3() };
    });
    this.panels = this.entries.map((entry, index) => ({ element: entry.card, entry, stagger: index * CARD_STAGGER, position: 0 }));
    this.panels.push({ element: this.root.querySelector('.guide-footer'), stagger: 0, position: 0 });
    const observer = new ResizeObserver(() => { this.needsLayout = true; });
    observer.observe(this.root);
    observer.observe(this.toggleButton);
    for (const { element } of this.panels) observer.observe(element);
  }

  show(visible) {
    clearTimeout(this.autoHideTimer);
    this.autoHideTimer = null;
    const now = performance.now();
    this.advance(now);
    this.visible = visible;
    if (visible) this.impacts = [];
    const target = Number(visible);
    const lineDuration = Math.abs(target - this.linePosition) * (visible ? LINE_OPEN_DURATION : LINE_CLOSE_DURATION);
    let cardsEnd = 0;
    for (const panel of this.panels) {
      panel.from = panel.position;
      panel.fromOpacity = panel.position === 0 ? 0 : Number(panel.element.style.opacity);
      const duration = Math.abs(target - panel.from) * CARD_DURATION;
      panel.delay = duration > 0 ? panel.stagger + (visible ? 0 : lineDuration) : 0;
      cardsEnd = Math.max(cardsEnd, panel.delay + duration);
    }
    const lineDelay = visible ? cardsEnd : 0;
    this.transition = { startedAt: now, lineFrom: this.linePosition, lineDelay, duration: Math.max(cardsEnd, lineDelay + lineDuration) };
    this.root.hidden = false;
    this.root.inert = !visible;
    this.root.setAttribute('aria-hidden', String(!visible));
    this.toggleButton.setAttribute('aria-expanded', String(visible));
    this.toggleState.textContent = visible ? '收起' : '显示';
    this.advance(now);
    this.updateButton(now);
    this.readLayout();
    this.renderPanels();
  }

  start() {
    this.toggleButton.hidden = false;
    this.show(true);
    this.autoHideTimer = setTimeout(() => this.show(false), 5000);
  }

  advance(now) {
    if (!this.transition) return;
    const { startedAt, lineFrom, lineDelay, duration } = this.transition;
    const elapsed = this.reducedMotion.matches ? Infinity : Math.max(0, now - startedAt);
    const target = Number(this.visible);
    const direction = this.visible ? 1 : -1;
    for (const panel of this.panels) {
      const previous = panel.position;
      panel.position = panel.from + direction * clamp((elapsed - panel.delay) / CARD_DURATION, 0, Math.abs(target - panel.from));
      if (!this.visible && !this.reducedMotion.matches && panel.entry && previous > 0 && panel.position === 0) {
        this.impacts.push({ at: startedAt + panel.delay + panel.from * CARD_DURATION, side: panel.element.dataset.side });
      }
    }
    const lineDuration = this.visible ? LINE_OPEN_DURATION : LINE_CLOSE_DURATION;
    this.linePosition = lineFrom + direction * clamp((elapsed - lineDelay) / lineDuration, 0, Math.abs(target - lineFrom));
    this.animating = elapsed < duration;
  }

  updateButton(now) {
    this.impacts = this.reducedMotion.matches ? [] : this.impacts.filter(({ at }) => now - at < IMPACT_DURATION);
    let x = 0;
    let y = 0;
    for (const { at, side } of this.impacts) {
      const age = Math.max(0, now - at);
      const strength = age < 60 ? ease(age / 60) : 1 - ease((age - 60) / (IMPACT_DURATION - 60));
      x += side === 'left' ? strength * 2.4 : 0;
      y -= strength * 2.8;
    }
    this.toggleButton.style.transform = this.impacts.length ? `translate(${Math.min(4, x)}px, ${Math.max(-5, y)}px)` : 'none';
  }

  readLayout() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.svg.setAttribute('viewBox', `0 0 ${this.width} ${this.height}`);
    // Measure the untransformed layout so interrupted animations never compound their scale.
    for (const { element } of this.panels) element.style.transform = 'none';
    const buttonTransform = this.toggleButton.style.transform;
    this.toggleButton.style.transform = 'none';
    this.buttonRect = this.toggleButton.getBoundingClientRect();
    this.toggleButton.style.transform = buttonTransform;
    for (const panel of this.panels) {
      panel.rect = panel.element.getBoundingClientRect();
      if (panel.entry) {
        panel.entry.x = panel.element.dataset.side === 'left' ? panel.rect.right : panel.rect.left;
        panel.entry.y = panel.rect.top + panel.rect.height / 2;
      }
    }
    this.needsLayout = false;
  }

  renderPanels() {
    this.lineProgress = ease(this.linePosition);
    this.root.dataset.phase = this.animating ? (this.linePosition > 0 ? 'lines' : 'cards') : (this.visible ? 'open' : 'closed');
    for (const { element, entry, rect, position, from, fromOpacity } of this.panels) {
      const cards = ease(position);
      const collapsed = 1 - cards;
      if (entry) {
        const x = (this.buttonRect.left - rect.left) * collapsed;
        const y = (this.buttonRect.top - rect.top) * collapsed;
        const sx = 1 + (this.buttonRect.width / rect.width - 1) * collapsed;
        const sy = 1 + (this.buttonRect.height / rect.height - 1) * collapsed;
        element.style.transform = cards === 1 ? 'none' : `translate(${x}px, ${y}px) scale(${sx}, ${sy})`;
        element.style.borderRadius = cards === 1 ? '' : `${6 / sx}px / ${6 / sy}px`;
        const revealed = from === 1 ? 1 : ease((position - from) / (1 - from));
        element.style.opacity = this.visible ? String(fromOpacity + (1 - fromOpacity) * revealed) : '1';
      } else {
        element.style.transform = cards === 1 ? 'none' : `translateY(${(this.height - rect.top + 24) * collapsed}px)`;
        element.style.opacity = '1';
      }
      element.style.visibility = position === 0 ? 'hidden' : '';
    }
    this.heading.style.opacity = this.visible ? String(ease(this.panels[0].position)) : '1';
    for (const { group } of this.entries) {
      group.style.opacity = this.visible ? String(ease(this.lineProgress * 4)) : String(Number(this.linePosition > 0));
    }
    if (!this.visible && !this.animating) this.root.hidden = true;
  }

  update(camera, matrix, now = performance.now()) {
    if (this.root.hidden) {
      if (this.impacts.length) this.updateButton(now);
      return;
    }
    this.advance(now);
    this.updateButton(now);
    if (this.needsLayout) this.readLayout();
    this.renderPanels();
    if (this.root.hidden) return;
    for (const entry of this.entries) {
      const { card, anchor, point, group, line, flow, halo, ring, dot, x, y } = entry;
      const visible = projectGuideAnchor(anchor, matrix, camera, this.width, this.height, point);
      group.style.display = visible ? '' : 'none';
      card.classList.toggle('offscreen', !visible);
      if (!visible) continue;
      const direction = card.dataset.side === 'left' ? 1 : -1;
      const elbow = x + direction * 24;
      const length = Math.hypot(point.x - elbow, point.y - y);
      const travel = (24 + length) * this.lineProgress;
      const along = length > 0 ? clamp((travel - 24) / length, 0, 1) : 0;
      const tipX = travel <= 24 ? x + direction * travel : elbow + (point.x - elbow) * along;
      const tipY = y + (point.y - y) * along;
      const bendX = x + direction * Math.min(24, travel);
      const d = `M${x.toFixed(1)},${y.toFixed(1)} L${bendX.toFixed(1)},${y.toFixed(1)} L${tipX.toFixed(1)},${tipY.toFixed(1)}`;
      line.setAttribute('d', d);
      flow.setAttribute('d', d);
      for (const node of [halo, ring, dot]) {
        node.setAttribute('cx', tipX.toFixed(1));
        node.setAttribute('cy', tipY.toFixed(1));
      }
    }
  }
}
