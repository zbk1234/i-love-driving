import * as THREE from 'three';
import { shared } from '../core/globals.js';
import { COMMON, LIGHTING } from '../shaders/common.js';

const MAX_COUNT = 6000;
const TAU = Math.PI * 2;
const PHASE_RATE = 0.35;
const PHASE_PERIOD = TAU / PHASE_RATE;
const wrap = (value, period) => ((value % period) + period) % period;
const finite = (value) => Number.isFinite(value) ? value : 0;
const boundedCount = (value, limit) => Math.min(limit, Math.max(0, Math.round(finite(value))));
const boundedWind = (value) => Math.max(-12, Math.min(12, finite(value))) * 0.16;

// Reduce time before multiplying, including after a suspended tab / very long drive.
function advance(offset, velocity, dt, period) {
  if (velocity === 0) return offset;
  return wrap(offset + velocity * (dt % (period / Math.abs(velocity))), period);
}

export function createSnow(count = 6000) {
  const capacity = boundedCount(count, MAX_COUNT);
  // 80 divides ROAD.REBASE (2400): the lattice survives an origin shift unchanged.
  const box = new THREE.Vector3(32, 18, 80);
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    -1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0,
  ], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);

  const seeds = new Float32Array(capacity * 3);
  const shapes = new Float32Array(capacity * 4);
  const motions = new Float32Array(capacity * 4);
  let state = 0x534e4f57;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) / 16777216;
  };
  for (let i = 0; i < capacity; i++) {
    seeds[i * 3] = random();
    seeds[i * 3 + 1] = random();
    seeds[i * 3 + 2] = random();
    shapes[i * 4] = 0.006 + 0.014 * random() ** 2; // radius, mostly small flakes
    shapes[i * 4 + 1] = random() * TAU;
    shapes[i * 4 + 2] = 0.7 + 0.3 * random(); // tumbling aspect ratio
    shapes[i * 4 + 3] = random(); // crystalline -> fluffy
    motions[i * 4] = Math.floor(random() * 16); // 16 individual fall speeds, 1–2 m/s
    motions[i * 4 + 1] = 0.08 + 0.2 * random(); // flutter amplitude, metres
    motions[i * 4 + 2] = 2 + Math.floor(random() * 3); // integer harmonics survive phase wrap
    motions[i * 4 + 3] = (random() < 0.5 ? -1 : 1) * (1 + Math.floor(random() * 3));
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
  geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shapes, 4));
  geo.setAttribute('aMotion', new THREE.InstancedBufferAttribute(motions, 4));
  geo.instanceCount = 0;

  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...shared(),
      uBox: { value: box },
      uOff: { value: new THREE.Vector2() },
      // Two independently wrapped displacements; integer bands keep both wraps continuous.
      uFall: { value: new THREE.Vector2() },
      uPhase: { value: 0 },
      uStreak: { value: new THREE.Vector3() },
      uCarPos: { value: new THREE.Vector3() },
      uCarFwd: { value: new THREE.Vector2(0, -1) },
      uAmount: { value: 0 },
    },
    vertexShader: /* glsl */ `
      ${COMMON}
      ${LIGHTING}
      attribute vec3 aSeed;
      attribute vec4 aShape;
      attribute vec4 aMotion;
      uniform vec3 uBox;
      uniform vec2 uOff;
      uniform vec2 uFall;
      uniform float uPhase;
      uniform vec3 uStreak;
      uniform vec3 uCarPos;
      uniform vec2 uCarFwd;
      uniform float uAmount;
      varying vec2 vUv;
      varying vec3 vShape;
      varying vec3 vCol;
      varying float vAlpha;

      void main() {
        // Car-anchored, not eye-anchored: side/rear mirrors see the same flakes.
        vec3 center = uCarPos + vec3(uCarFwd.x * 8.0, 5.0, uCarFwd.y * 8.0);
        float fall = uFall.x + aMotion.x * uFall.y;
        float flutterX = aMotion.y * sin(uPhase * aMotion.z + aShape.y);
        float flutterZ = aMotion.y * 0.7 * cos(uPhase * (aMotion.z + 1.0) + aShape.y * 1.7);
        vec3 p = aSeed * uBox + vec3(uOff.x + flutterX, -fall, uOff.y + flutterZ);
        vec3 rel = mod(p - center + uBox * 0.5, uBox) - uBox * 0.5;
        vec3 head = center + rel;
        vec4 view = viewMatrix * vec4(head, 1.0);
        float dist = length(view.xyz);

        // Fade all six faces BEFORE a flake wraps, rather than popping at a volume edge.
        float fadeX = smoothstep(0.0, 4.0, uBox.x * 0.5 - abs(rel.x));
        float fadeY = smoothstep(0.0, 3.0, uBox.y * 0.5 - abs(rel.y));
        float fadeZ = smoothstep(0.0, 10.0, uBox.z * 0.5 - abs(rel.z));
        float alpha = fadeX * fadeY * fadeZ * min(1.0, uAmount * 20.0);
        alpha *= smoothstep(0.65, 2.0, dist) * exp(-dist * uFogDensity * 1.4);

        // Expand the same sloped windshield/cabin used by rain by the full flake support.
        vec3 lc = head - uCarPos;
        float lf = dot(lc.xz, uCarFwd);
        float lr = dot(lc.xz, vec2(-uCarFwd.y, uCarFwd.x));
        float glassF = 1.05 - (lc.y - 0.94) * 1.74;
        float cabinDistance = max(max(abs(lr) - 1.05, -2.45 - lf), max((lf - glassF) / 2.01, lc.y - 1.65));
        alpha *= smoothstep(0.08, 0.26, cabinDistance);

        float tumble = aShape.y + uPhase * aMotion.w;
        float aspect = aShape.z * (0.82 + 0.18 * abs(cos(tumble)));
        float nearBlur = 1.0 - smoothstep(1.0, 4.0, dist);
        // Angular cap prevents oversized foreground flakes. Enlarge subpixel flakes only
        // with matching AREA coverage loss, also at the mirrors' lower resolution.
        float radius = min(aShape.x, max(dist, 0.001) * 0.0035);
        float pixelRadius = max(dist, 0.001) * max(uPixelAngle, 0.00001) * 0.7;
        float drawRadius = max(radius, pixelRadius) * (1.0 + nearBlur * 0.45);
        vec2 trail = (viewMatrix * vec4(uStreak, 0.0)).xy;
        float trailLength = length(trail);
        vec2 axis = trailLength > 0.00001 ? trail / trailLength : vec2(1.0, 0.0);
        float tail = min(trailLength, radius * 1.25);
        float width = drawRadius + tail * 0.5;
        float height = max(radius * aspect, pixelRadius) * (1.0 + nearBlur * 0.45);
        float coverage = min(1.0, radius * radius * aspect / (width * height));
        view.xy += axis * (position.x * width - tail * 0.5) + vec2(-axis.y, axis.x) * position.y * height;
        gl_Position = projectionMatrix * view;
        if (alpha <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

        vec3 lit = uSkyAmb * (1.8 + uFlash * 5.0) + uSunColor * 0.18
          + uLampColor * lampScatter(head) * 0.45 + uHeadColor * headBeam(head) * 0.3;
        vCol = clamp(lit, vec3(0.0), vec3(1.0));
        vAlpha = alpha * coverage * 0.86;
        vUv = position.xy;
        vShape = vec3(tumble, aShape.w, nearBlur);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vShape;
      varying vec3 vCol;
      varying float vAlpha;
      void main() {
        float c = cos(vShape.x), s = sin(vShape.x);
        vec2 q = vec2(c * vUv.x - s * vUv.y, s * vUv.x + c * vUv.y);
        float angle = atan(q.y, q.x + 0.00001);
        float radius = length(q);
        float crystal = 0.78 + 0.10 * cos(angle * 6.0) + 0.035 * sin(angle * 11.0 + vShape.x);
        float fluffy = 0.80 + 0.065 * sin(angle * 3.0 + vShape.x) + 0.045 * cos(angle * 5.0);
        float edge = mix(crystal, fluffy, vShape.y);
        float feather = max(fwidth(radius) * 0.75, 0.10 + vShape.y * 0.12 + vShape.z * 0.14);
        float opacity = 1.0 - smoothstep(edge - feather, min(1.0, edge + feather * 0.4), radius);
        gl_FragColor = vec4(vCol, vAlpha * opacity);
      }
    `,
    blending: THREE.NormalBlending,
    depthWrite: false,
    depthTest: true,
    transparent: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'snow';
  mesh.frustumCulled = false;
  mesh.layers.set(1); // Main view and mirrors, like rain; not the road reflection pass.
  mesh.renderOrder = 10;

  const uniforms = material.uniforms;
  const off = uniforms.uOff.value;
  const fall = uniforms.uFall.value;
  const streak = uniforms.uStreak.value;
  let budget = capacity;
  let disposed = false;

  return {
    mesh,
    material,
    setCount(n) {
      if (disposed) return;
      budget = boundedCount(n, capacity);
      geo.instanceCount = Math.floor(budget * uniforms.uAmount.value);
    },
    update(dt, carPos, carFwd, carVel, wind, amount) {
      if (disposed) return;
      const step = Math.max(0, finite(dt));
      const oldPhase = uniforms.uPhase.value;
      const phase = wrap(oldPhase + (step % PHASE_PERIOD) * PHASE_RATE, TAU);
      const wx = boundedWind(wind.x);
      const wz = boundedWind(wind.z);
      // Exact integrals of gentle periodic gusts: splitting a frame does not change drift.
      const gustX = 0.22 / PHASE_RATE * (Math.cos(oldPhase) - Math.cos(phase));
      const gustZ = 0.16 / (2 * PHASE_RATE) * (Math.sin(phase * 2) - Math.sin(oldPhase * 2));
      off.x = wrap(advance(off.x, wx, step, box.x) + gustX, box.x);
      off.y = wrap(advance(off.y, wz, step, box.z) + gustZ, box.z);
      fall.x = advance(fall.x, 1, step, box.y);
      fall.y = advance(fall.y, 1 / 15, step, box.y);
      uniforms.uPhase.value = phase;

      streak.set(wx + 0.22 * Math.sin(phase) - finite(carVel.x), -1.5 - finite(carVel.y),
        wz + 0.16 * Math.cos(phase * 2) - finite(carVel.z));
      // Short exposure and a hard bound: never turn flakes into rain/speed lines.
      const speed = Math.hypot(streak.x, streak.y, streak.z);
      streak.multiplyScalar(speed > 0 ? Math.min(0.004, 0.032 / speed) : 0);
      uniforms.uCarPos.value.set(finite(carPos.x), finite(carPos.y), finite(carPos.z));
      const fx = finite(carFwd.x), fz = finite(carFwd.z);
      const forwardLength = Math.hypot(fx, fz);
      uniforms.uCarFwd.value.set(forwardLength > 0 ? fx / forwardLength : 0, forwardLength > 0 ? fz / forwardLength : -1);
      uniforms.uAmount.value = Math.max(0, Math.min(1, finite(amount)));
      // Random prefixes are uniform, so weather changes population, not size, speed or wind.
      geo.instanceCount = Math.floor(budget * uniforms.uAmount.value);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      geo.instanceCount = 0;
      mesh.visible = false;
      geo.dispose();
      material.dispose();
    },
  };
}
