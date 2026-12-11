import * as THREE from 'three';
import { GeoBuilder, V3 } from './geo.js';
import { worldMaterial, instancedGeo, PLACE_STRIP, PLACE_INSTANCED } from './materials.js';
import { roadState } from '../core/roadmath.js';
import { ANJI_CHUNK, ANJI_COLUMNS, ANJI_ROW_STEP, ANJI_BAMBOO_VARIANTS, ANJI_TREE_VARIANTS, anjiHeight, anjiHabitat, anjiPopulation } from './anji-terrain.js';

const TAU = Math.PI * 2;
const BAMBOO_FORMS = [
  [9.8, 0.46, 0.046, 0.45, 0.26, 0.90],
  [12.4, 0.52, 0.065, 0.85, 0.34, 1.05],
  [15.8, 0.60, 0.082, 1.05, 0.42, 1.10],
  [17.1, 0.65, 0.096, 1.55, 0.48, 1.12],
  [14.2, 0.57, 0.071, 1.90, 0.30, 1.00],
  [16.5, 0.62, 0.087, 0.70, 0.38, 1.08],
];
const NOISE = `
  float anjiNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
  }
`;
const ROCK_MATERIAL = `
  ${NOISE}
  float anjiStoneNoise(vec3 p, vec3 weights) {
    return dot(vec3(anjiNoise(p.zy), anjiNoise(p.xz + 13.7), anjiNoise(p.xy + 31.3)), weights);
  }
  void anjiWetStone(vec3 P, vec3 N, out vec3 stone, out float gloss, out float shin) {
    vec3 p = vec3(P.x - roadX(P.z), P.y, P.z + uOriginZ);
    vec3 weights = pow(abs(N), vec3(4.0));
    weights /= max(dot(weights, vec3(1.0)), 0.0001);
    vec3 warp = vec3(anjiNoise(p.zy * 0.035), anjiNoise(p.xz * 0.045 + 8.3), anjiNoise(p.xy * 0.04 + 19.1));
    vec3 q = p + (warp - 0.5) * 11.0;
    float patches = anjiStoneNoise(q * 0.12, weights);
    float grain = anjiStoneNoise(q * 0.75, weights);
    float detail = 1.0 - smoothstep(0.08, 0.55, length(fwidth(p)));
    float grit = mix(0.5, anjiStoneNoise(q * 4.1, weights), detail);
    float strata = anjiStoneNoise(q * vec3(0.16, 0.85, 0.16), weights);
    float seams = (1.0 - smoothstep(0.18, 0.30, strata)) * smoothstep(0.27, 0.64, patches);
    float damp = anjiNoise(vec2(p.z * 0.07 + warp.x, p.y * 0.13 + p.x * 0.03));
    float moss = smoothstep(0.43, 0.72, patches * 0.55 + damp * 0.45)
      * (0.25 + 0.75 * smoothstep(0.15, 0.85, N.y));
    stone = mix(vec3(0.14, 0.155, 0.145), vec3(0.32, 0.30, 0.255), patches);
    stone *= (0.78 + grain * 0.31 + grit * 0.16) * (1.0 - seams * 0.30);
    float wet = (0.35 + 0.4 * uRain) * damp;
    stone *= 1.0 - wet * 0.20;
    vec3 mossColor = mix(vec3(0.055, 0.09, 0.026), vec3(0.12, 0.19, 0.058), grain);
    stone = mix(stone, mossColor, moss * 0.80);
    gloss = mix(0.065 + wet * 0.065, 0.035, moss);
    shin = 24.0;
  }
`;
const FOLIAGE_SURFACE = `
  float part = fract(vData);
  if (part > 0.8) {
    vec4 leaves = part > 0.9 ? texture2D(tAnjiCanopy, vUv) : texture2D(tAnjiLeaves, vUv);
    if (leaves.a < 0.38) discard;
    albedo *= leaves.rgb;
    albedo *= 0.82 + 0.18 * smoothstep(-0.2, 0.8, N.y);
    gloss = 0.055;
    shin = 30.0;
  } else if (part > 0.6) {
    float midrib = 1.0 - smoothstep(0.015, 0.065 + fwidth(vUv.x), abs(vUv.x - 0.5));
    albedo *= 0.86 + 0.14 * sin(vUv.y * 3.141593);
    albedo += vec3(0.025, 0.039, 0.009) * midrib;
    gloss = 0.11 + 0.06 * uRain;
    shin = 48.0;
  } else {
    float ring = abs(fract(vAnjiHeight / vAnjiInternode + 0.5) - 0.5);
    float aa = min(0.12, fwidth(vAnjiHeight / vAnjiInternode));
    float node = 1.0 - smoothstep(0.018, 0.047 + aa, ring);
    if (part < 0.1) {
      float fibers = sin(vAnjiHeight * 5.3 + vWn.x * 63.0 + vWn.z * 47.0);
      float detail = 1.0 - smoothstep(35.0, 90.0, vPlantDistance);
      albedo *= 0.93 + 0.055 * fibers * detail;
      float wax = (1.0 - smoothstep(0.04, 0.14 + aa, ring)) * (1.0 - node);
      albedo = mix(albedo, vec3(0.35, 0.41, 0.24), wax * 0.24);
      albedo = mix(albedo, vec3(0.30, 0.36, 0.15), node * 0.68);
    }
    gloss = part < 0.3 ? 0.13 : 0.05;
    shin = 32.0;
  }
`;

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let n = Math.imul(state ^ (state >>> 15), state | 1);
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

function blade(b, base, direction, length, halfWidth, twist, folded) {
  const axis = direction.clone().normalize();
  const side = V3().crossVectors(axis, V3(Math.sin(twist), 1, Math.cos(twist) * 0.4)).normalize();
  const normal = V3().crossVectors(side, axis).normalize();
  const tip = base.clone().addScaledVector(axis, length).addScaledVector(normal, -length * 0.10);
  const middle = base.clone().addScaledVector(axis, length * 0.39);
  const left = middle.clone().addScaledVector(side, halfWidth);
  const right = middle.clone().addScaledVector(side, -halfWidth);
  if (folded) {
    const rib = middle.clone().addScaledVector(normal, halfWidth * 0.32);
    const points = [base, left, tip, right];
    const uv = [[0.5, 0], [0, 0.39], [0.5, 1], [1, 0.39]];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const n = V3().subVectors(points[j], points[i]).cross(V3().subVectors(rib, points[i])).normalize();
      b.vert(points[i], n, ...uv[i]);
      b.vert(points[j], n, ...uv[j]);
      b.vert(rib, n, 0.5, 0.39);
    }
  } else {
    b.vert(base, normal, 0.5, 0);
    b.vert(left, normal, 0, 0.39);
    b.vert(tip, normal, 0.5, 1);
    b.vert(base, normal, 0.5, 0);
    b.vert(tip, normal, 0.5, 1);
    b.vert(right, normal, 1, 0.39);
  }
}

function leafSprayTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  for (let spray = 0; spray < 4; spray++) {
    const rng = random(7619 + spray * 1237);
    const ox = (spray % 2) * 512, oy = Math.floor(spray / 2) * 256;
    const curve = (spray - 1.5) * 11;
    ctx.strokeStyle = '#879568';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(ox + 14, oy + 128);
    ctx.quadraticCurveTo(ox + 240, oy + 128 + curve, ox + 490, oy + 132);
    ctx.stroke();
    const count = 24 + spray * 3;
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const x = 30 + t * 385;
      const y = 128 + 2 * curve * t * (1 - t);
      const side = i % 2 ? -1 : 1;
      const reach = (46 + rng() * 52) * (1 - 0.28 * t);
      const tipX = x + 34 + rng() * 49;
      const tipY = y + side * reach;
      const width = 6 + rng() * 6;
      const shade = Math.floor(173 + rng() * 73);
      ctx.fillStyle = `rgb(${shade},${Math.min(255, shade + 6)},${shade - 12})`;
      ctx.beginPath();
      ctx.moveTo(ox + x, oy + y);
      ctx.quadraticCurveTo(ox + x + 13 - width, oy + y + side * reach * 0.67, ox + tipX, oy + tipY);
      ctx.quadraticCurveTo(ox + x + 37 + width, oy + y + side * reach * 0.30, ox + x, oy + y);
      ctx.fill();
      ctx.strokeStyle = `rgba(233,240,193,${0.17 + rng() * 0.12})`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(ox + x, oy + y);
      ctx.quadraticCurveTo(ox + x + 28, oy + y + side * reach * 0.48, ox + tipX, oy + tipY);
      ctx.stroke();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

function canopyTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  for (let cell = 0; cell < 4; cell++) {
    const rng = random(23567 + cell * 1973);
    const ox = (cell % 2) * 512, oy = Math.floor(cell / 2) * 512;
    const bamboo = cell < 2;
    const lobes = Array.from({ length: bamboo ? 17 : 11 }, (_, i) => {
      const t = i / (bamboo ? 16 : 10);
      const angle = i * 2.39996 + rng() * 0.7;
      return bamboo
        ? [256 + Math.sin(angle) * (35 + 120 * Math.sin(t * Math.PI)), 38 + t * 414, 30 + 42 * Math.sin(t * Math.PI), 14 + rng() * 16]
        : [256 + Math.cos(angle) * (60 + rng() * 65), 256 + Math.sin(angle) * (55 + rng() * 80), 50 + rng() * 43, 40 + rng() * 36];
    });
    for (const [cx, cy, rx, ry] of lobes) {
      for (let leaf = 0; leaf < (bamboo ? 115 : 180); leaf++) {
        const angle = rng() * TAU, radius = Math.sqrt(rng());
        const x = cx + Math.cos(angle) * rx * radius;
        const y = cy + Math.sin(angle) * ry * radius;
        const shade = Math.floor(145 + rng() * 105);
        ctx.fillStyle = `rgb(${shade - 8},${shade},${shade - 25})`;
        ctx.beginPath();
        ctx.ellipse(ox + x, oy + y, bamboo ? 8 + rng() * 8 : 4 + rng() * 6,
          bamboo ? 1.4 + rng() * 1.3 : 2.5 + rng() * 3, angle * 0.45 - 0.7, 0, TAU);
        ctx.fill();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

function treeGeometry(detail) {
  const b = new GeoBuilder();
  for (let tree = 0; tree < ANJI_TREE_VARIANTS; tree++) {
    const rng = random(33703 + tree * 1699);
    const height = [12.8, 17.4, 10.6][tree];
    const spread = [2.6, 2.9, 3.1][tree];
    const lean = V3((rng() - 0.5) * 1.4, 0, (rng() - 0.5) * 1.2);
    const stem = (t) => lean.clone().multiplyScalar(t * t).add(V3(0, height * t, 0));
    const segments = detail === 0 ? 5 : 3;
    b.data(tree + 0.42).color(0.115, 0.135, 0.082);
    for (let i = 0; i < segments; i++) {
      const t = i / segments * 0.82, next = (i + 1) / segments * 0.82;
      b.cyl(stem(t), stem(next), 0.17 * (1 - t) + 0.015, 0.17 * (1 - next) + 0.015,
        detail === 0 ? 6 : 3, i === 0);
    }
    for (let branch = 0; branch < 11; branch++) {
      const angle = branch * 2.39996 + rng() * 0.85;
      const t = 0.48 + branch / 11 * 0.43;
      const reach = spread * Math.sqrt(Math.max(0.1, 1 - ((t - 0.62) / 0.44) ** 2)) * (0.55 + rng() * 0.45);
      const center = stem(t).add(V3(Math.cos(angle) * reach, (rng() - 0.5) * 0.9, Math.sin(angle) * reach));
      if (detail === 0) {
        b.data(tree + 0.42).color(0.13, 0.15, 0.09);
        const root = stem(t - 0.18);
        const elbow = root.clone().lerp(center, 0.62).add(V3(0, 0.18, 0));
        b.cyl(root, elbow, 0.055, 0.022, 4);
        b.cyl(elbow, center, 0.022, 0.007, 3);
      }
      const width = 1.3 + rng() * 0.5;
      const lift = 1.35 + rng() * 0.6;
      const color = 0.8 + rng() * 0.4;
      if (detail === 2 && branch % 3 !== 0 && branch !== 10) continue;
      b.data(tree + 0.95).color(0.095 * color, (0.23 + tree * 0.018) * color, 0.054 * color);
      const x = (branch % 2) * 0.5;
      const uv = [[x, 0], [x + 0.5, 0], [x + 0.5, 0.5], [x, 0.5]];
      for (let plane = 0; plane < (detail === 0 ? 3 : 2); plane++) {
        const rotation = angle + plane * Math.PI / 2;
        const side = V3(Math.cos(rotation), 0, Math.sin(rotation)).multiplyScalar(width * (detail === 2 ? 1.15 : 1));
        const up = plane === 2 ? V3(-Math.sin(rotation) * lift, lift * 0.28, Math.cos(rotation) * lift)
          : V3(Math.sin(rotation) * lift * 0.18, lift, -Math.cos(rotation) * lift * 0.18);
        b.quad(center.clone().sub(side).sub(up), center.clone().add(side).sub(up),
          center.clone().add(side).add(up), center.clone().sub(side).add(up), uv);
      }
    }
  }
  return b.build();
}

function bambooGeometry(detail, plants) {
  const b = new GeoBuilder();
  for (let plant = 0; plant < plants; plant++) {
    const [targetHeight, internode, radius, bend, crown, spread] = BAMBOO_FORMS[plant];
    const rng = random(9163 + plant * 179);
    const internodes = Math.round(targetHeight / internode);
    const height = internodes * internode;
    const lean = rng() * TAU;
    const stem = (t) => V3(Math.cos(lean) * bend * t * t, height * t,
      Math.sin(lean) * bend * t * t + Math.sin(t * 4.0) * 0.09);
    const girth = (t) => radius * (1 - 0.85 * t ** 1.5);
    const segments = detail === 0 ? internodes : detail === 1 ? 7 : 4;
    const sides = detail === 0 ? 6 : detail === 1 ? 4 : 3;
    const age = plant / (plants - 1);
    for (let i = 0; i < segments; i++) {
      const t = i / segments, t1 = (i + 1) / segments;
      b.data(plant).color(0.17 + age * 0.09 + t * 0.035, 0.29 + age * 0.065, 0.075 + age * 0.055);
      b.cyl(stem(t), stem(t1), girth(t), girth(t1), sides, i === 0, i === segments - 1);
      if (detail === 0 && i > 0 && height * t < 3.5) {
        b.data(plant + 0.22).color(0.34, 0.40, 0.19);
        b.cyl(stem(t - 0.001), stem(t + 0.001), girth(t) * 1.13, girth(t) * 1.10, sides);
      }
    }
    const firstNode = Math.ceil(crown * internodes);
    if (detail === 3) {
      const base = stem(firstNode / internodes);
      const top = stem(1);
      const x = (plant % 2) * 0.5;
      b.data(plant + 0.95).color(0.15 + age * 0.025, 0.32 + age * 0.025, 0.065);
      for (let plane = 0; plane < 3; plane++) {
        const angle = lean + plane * Math.PI / 3;
        const wing = V3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(2.9 * spread);
        b.quad(base.clone().sub(wing), base.clone().add(wing), top.clone().add(wing), top.clone().sub(wing),
          [[x, 0.5], [x + 0.5, 0.5], [x + 0.5, 1], [x, 1]]);
      }
      continue;
    }
    const branches = Math.min(13, internodes - firstNode - 1);
    for (let branch = 0; branch < branches; branch++) {
      // Per-branch seeds keep the crown identical across geometry LODs.
      const branchRandom = random(19661 + plant * 971 + branch * 173);
      const node = firstNode + Math.floor(branch * (internodes - firstNode - 1) / branches);
      const t = node / internodes;
      const angle = lean + branch * (Math.PI + 0.31) + (branchRandom() - 0.5) * 0.75;
      const reach = (1.15 + branchRandom() * 0.72) * spread * (1 - 0.7 * ((t - 0.61) / 0.5) ** 2);
      const lift = 0.45 + branchRandom() * 0.4;
      const droop = 0.7 + branchRandom() * 0.5;
      const start = stem(t);
      const out = V3(Math.cos(angle), 0, Math.sin(angle));
      const across = V3(-out.z, 0, out.x);
      const branchPoint = (s) => start.clone().addScaledVector(out, reach * s)
        .add(V3(0, lift * s - droop * s * s, 0));
      b.data(plant + 0.42).color(0.23, 0.30, 0.11);
      const steps = detail === 0 ? 3 : detail === 1 ? 1 : 0;
      for (let k = 0; k < steps; k++) {
        b.cyl(branchPoint(k / steps), branchPoint((k + 1) / steps),
          0.019 * (1 - k / steps) + 0.002, 0.019 * (1 - (k + 1) / steps) + 0.002, 3);
      }
      for (let twig = 0; twig < 3; twig++) {
        const leafRandom = random(41351 + plant * 619 + branch * 43 + twig * 2917);
        const root = branchPoint(0.36 + twig * 0.27);
        const sign = twig % 2 ? -1 : 1;
        const length = 0.40 + leafRandom() * 0.38;
        const direction = out.clone().multiplyScalar(0.63).addScaledVector(across, sign * 0.64).normalize();
        const twigPoint = (s) => root.clone().addScaledVector(direction, length * s)
          .add(V3(0, 0.12 * s - 0.38 * s * s, 0));
        if (detail === 0) {
          b.data(plant + 0.42).color(0.25, 0.31, 0.12);
          b.cyl(root, twigPoint(0.55), 0.007, 0.004, 3);
          b.cyl(twigPoint(0.55), twigPoint(1), 0.004, 0.001, 3);
        }
        const sprayRoot = twigPoint(0.12);
        const sprayTip = sprayRoot.clone().addScaledVector(direction, (1.35 + leafRandom() * 0.5) * spread);
        sprayTip.y -= 0.35 + leafRandom() * 0.55;
        const sprayMid = sprayRoot.clone().lerp(sprayTip, 0.52).add(V3(0, 0.13, 0));
        const wing = across.clone().multiplyScalar(0.52 * spread)
          .add(V3(0, (leafRandom() - 0.5) * 0.55, 0));
        const atlas = (plant + branch + twig) % 4;
        const x = (atlas % 2) * 0.5, y = Math.floor(atlas / 2) * 0.5;
        b.data(plant + 0.87).color(0.16 + leafRandom() * 0.055, 0.32 + leafRandom() * 0.10, 0.064 + age * 0.025);
        b.quad(sprayRoot.clone().sub(wing), sprayMid.clone().sub(wing), sprayMid.clone().add(wing),
          sprayRoot.clone().add(wing), [[x, y], [x + 0.26, y], [x + 0.26, y + 0.5], [x, y + 0.5]]);
        b.quad(sprayMid.clone().sub(wing), sprayTip.clone().sub(wing), sprayTip.clone().add(wing),
          sprayMid.clone().add(wing), [[x + 0.26, y], [x + 0.5, y], [x + 0.5, y + 0.5], [x + 0.26, y + 0.5]]);
        if (detail !== 0) continue;
        for (let leaf = 0; leaf < 2; leaf++) {
          const s = 0.32 + leaf * 0.3;
          const dir = direction.clone().multiplyScalar(0.40)
            .addScaledVector(across, (leaf % 2 ? -1 : 1) * (0.65 + leafRandom() * 0.22));
          dir.y = -0.15 - s * 0.55 + leafRandom() * 0.26;
          const tint = 0.80 + leafRandom() * 0.34;
          b.data(plant + 0.72).color(0.17 * tint, 0.33 * tint, 0.075 * tint);
          blade(b, twigPoint(s), dir, 0.25 + leafRandom() * 0.22, 0.018 + leafRandom() * 0.012,
            angle + leaf * 0.9, true);
        }
      }
    }
  }
  return b.build();
}

function undergrowthGeometry() {
  const b = new GeoBuilder();
  const rng = random(5041);
  for (let plant = 0; plant < 4; plant++) {
    for (let branch = 0; branch < 5; branch++) {
      const angle = branch * TAU / 5 + rng() * 0.45;
      const out = V3(Math.cos(angle), 0, Math.sin(angle));
      const across = V3(-out.z, 0, out.x);
      const reach = 0.34 + rng() * 0.22;
      const height = 1.35 + rng() * 0.60;
      const point = (t) => out.clone().multiplyScalar(reach * t * t)
        .add(V3(0, height * t - 0.18 * t * t, 0));
      b.data(plant + 0.42).color(0.20, 0.26, 0.085);
      b.cyl(point(0), point(0.55), 0.014, 0.008, 3);
      b.cyl(point(0.55), point(1), 0.008, 0.002, 3);
      for (let leaf = 1; leaf <= 4; leaf++) {
        const t = 0.25 + leaf * 0.14;
        for (const side of [-1, 1]) {
          b.data(plant + 0.72).color(0.12 + rng() * 0.055, 0.26 + rng() * 0.09, 0.058);
          const dir = across.clone().multiplyScalar(side * 0.68).addScaledVector(out, 0.48);
          dir.y = 0.32 - t * 0.30;
          blade(b, point(t), dir, 0.35 + rng() * 0.18, 0.085 + rng() * 0.035, angle, false);
        }
      }
      b.data(plant + 0.72).color(0.19, 0.32, 0.082);
      blade(b, point(0.90), out.clone().multiplyScalar(0.45).add(V3(0, 1, 0)),
        0.34, 0.078, angle, false);
    }
  }
  return b.build();
}

function terrainGeometry(index, step) {
  const columns = ANJI_COLUMNS.length;
  const rows = ANJI_CHUNK / step + 1;
  const count = columns * rows;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const indices = [];
  for (let row = 0; row < rows; row++) {
    const z = index * ANJI_CHUNK + row * step;
    for (let col = 0; col < columns; col++) {
      const u = ANJI_COLUMNS[col];
      const k = row * columns + col;
      const habitat = anjiHabitat(u, z);
      const normal = V3(-habitat.du, 1, -habitat.dz).normalize();
      positions.set([u, anjiHeight(u, z), row * step], k * 3);
      normals.set([normal.x, normal.y, normal.z], k * 3);
      colors.set([0.10 + habitat.rock * 0.12, 0.19 + habitat.moisture * 0.06, 0.075 + habitat.rock * 0.08], k * 3);
      if (row < rows - 1 && col < columns - 1) {
        const a = k, b = k + 1, c = k + columns + 1, d = k + columns;
        indices.push(a, c, b, a, d, c);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aEmis', new THREE.BufferAttribute(new Float32Array(count), 1));
  geometry.setAttribute('aData', new THREE.BufferAttribute(new Float32Array(count), 1));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  geometry.computeBoundingBox();
  geometry.boundingBox.min.x -= 59;
  geometry.boundingBox.max.x += 59;
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

function splitVariants(geometry, count) {
  const result = Array.from({ length: count }, () => new THREE.BufferGeometry());
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const data = Array.from({ length: count }, () => []);
    for (let i = 0; i < attribute.count; i++) {
      const variant = Math.floor(geometry.attributes.aData.getX(i));
      for (let j = 0; j < attribute.itemSize; j++) data[variant].push(attribute.array[i * attribute.itemSize + j]);
    }
    result.forEach((g, i) => g.setAttribute(name, new THREE.Float32BufferAttribute(data[i], attribute.itemSize)));
  }
  geometry.dispose();
  return result;
}

function boulderGeometry() {
  const b = new GeoBuilder();
  const rng = random(28031);
  const triangle = (a, c, d) => {
    const n = V3().subVectors(c, a).cross(V3().subVectors(d, a)).normalize();
    b.vert(a, n);
    b.vert(c, n);
    b.vert(d, n);
  };
  for (let rock = 0; rock < 3; rock++) {
    b.data(rock).color(0.31, 0.33, 0.30);
    const angles = Array.from({ length: 7 }, (_, i) => i * TAU / 7 + (rng() - 0.5) * 0.25);
    const rings = [-0.48, 0.37, 0.94].map((y, layer) => angles.map((angle) => {
      const radius = (layer === 2 ? 0.60 : 0.88) + rng() * 0.25;
      return V3(Math.cos(angle) * radius + layer * 0.08, y + rng() * 0.13,
        Math.sin(angle) * radius * (0.85 + rock * 0.10) - layer * 0.07);
    }));
    for (let i = 0; i < 7; i++) {
      const j = (i + 1) % 7;
      for (let layer = 0; layer < 2; layer++) {
        triangle(rings[layer][i], rings[layer + 1][i], rings[layer + 1][j]);
        triangle(rings[layer][i], rings[layer + 1][j], rings[layer][j]);
      }
      triangle(rings[2][i], V3(0.18, 1.12, -0.12), rings[2][j]);
      triangle(rings[0][i], rings[0][j], V3(0, -0.48, 0));
    }
  }
  return b.build();
}

function railGeometry() {
  const b = new GeoBuilder();
  const profile = [[0.54, 0.065], [0.59, 0.015], [0.69, 0.075], [0.79, 0.015], [0.84, 0.065]];
  for (const side of [-1, 1]) {
    for (let z = 0; z > -4000; z -= 4) {
      for (let i = 0; i < profile.length - 1; i++) {
        const [y0, x0] = profile[i];
        const [y1, x1] = profile[i + 1];
        const shade = i % 2 ? 0.76 : 0.89;
        b.color(0.43 * shade, 0.47 * shade, 0.47 * shade);
        b.quad(V3(side * (4.49 + x0), y0, z), V3(side * (4.49 + x0), y0, z - 4),
          V3(side * (4.49 + x1), y1, z - 4), V3(side * (4.49 + x1), y1, z));
      }
    }
  }
  return b.build();
}

function roadsideGeometry(reflectors) {
  const b = new GeoBuilder();
  for (const side of [-1, 1]) {
    const u = side * (reflectors ? 4.96 : 4.64);
    if (reflectors) {
      b.data(0).color(0.70, 0.73, 0.68).box(u, 0.46, 0, 0.12, 1.08, 0.10);
      b.color(0.065, 0.075, 0.067).box(u, 0.80, 0, 0.126, 0.21, 0.106);
      for (const face of [-1, 1]) {
        b.data(1).color(...(face === side ? [0.78, 0.26, 0.055] : [0.82, 0.85, 0.74]));
        b.box(u, 0.81, face * 0.056, 0.075, 0.115, 0.008);
      }
    } else {
      b.color(0.26, 0.29, 0.27).box(u, 0.34, 0, 0.08, 0.89, 0.065);
      b.color(0.39, 0.42, 0.40).box(side * 4.58, 0.68, 0, 0.10, 0.09, 0.07);
    }
  }
  return b.build();
}

function signTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');
  const font = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
  ctx.fillStyle = '#224d40';
  ctx.fillRect(0, 0, 512, 384);
  ctx.strokeStyle = '#dfe6d6';
  ctx.lineWidth = 8;
  ctx.strokeRect(14, 14, 484, 356);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#eef0df';
  ctx.font = `600 112px ${font}`;
  ctx.fillText('安吉', 256, 102);
  ctx.font = `500 55px ${font}`;
  ctx.fillText('竹海山路', 256, 206);
  ctx.fillStyle = '#e0d8a3';
  ctx.font = `500 48px ${font}`;
  ctx.fillText('慢行', 256, 306);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function signGeometry() {
  const b = new GeoBuilder();
  b.color(0.32, 0.35, 0.32).cyl(V3(0, -0.10, 0), V3(0, 2.35, 0), 0.055, 0.05, 7, true, true);
  b.color(0.22, 0.26, 0.23).box(0, 2.25, 0, 1.76, 1.34, 0.065);
  b.data(1).color(1, 1, 1);
  b.quad(V3(-0.86, 1.60, 0.035), V3(0.86, 1.60, 0.035), V3(0.86, 2.90, 0.035), V3(-0.86, 2.90, 0.035));
  b.quad(V3(0.86, 1.60, -0.035), V3(-0.86, 1.60, -0.035), V3(-0.86, 2.90, -0.035), V3(0.86, 2.90, -0.035));
  return b.build();
}

export function createAnji(placer) {
  const group = new THREE.Group();
  group.name = 'anji';
  const add = (name, geometry, material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  };

  const ground = worldMaterial({
    place: `
      wp = (modelMatrix * vec4(position, 1.0)).xyz;
      wp.x += roadX(wp.z);
      wn = normalize(vec3(normal.x, normal.y, normal.z - roadDX(wp.z) * normal.x));
    `,
    fragPars: ROCK_MATERIAL,
    surface: `
      float u = vWp.x - roadX(vWp.z);
      float az = vWp.z + uOriginZ;
      vec2 p = vec2(u, az);
      float patches = anjiNoise(p * vec2(0.09, 0.055));
      float fine = anjiNoise(p * 0.83 + vWp.y * 0.13);
      float woodland = anjiNoise(p * vec2(0.017, 0.011) + anjiNoise(p * 0.004) * 2.5);
      float crowns = anjiNoise(p * vec2(0.21, 0.16) + woodland * 4.0);
      float resolved = 1.0 - smoothstep(0.5, 3.0, length(fwidth(p)));
      vec3 forest = mix(vec3(0.045, 0.12, 0.042), vec3(0.14, 0.29, 0.085), woodland);
      forest *= 0.78 + 0.42 * mix(0.5, crowns, resolved);
      if (u < 0.0) {
        float meadow = anjiNoise(p * vec2(0.014, 0.009) + anjiNoise(p * 0.004) * 3.0);
        vec3 greenery = mix(forest, vec3(0.16, 0.32, 0.085), meadow * 0.38);
        float cover = smoothstep(0.42, 0.88, N.y) * smoothstep(8.0, 35.0, -u);
        albedo = mix(vec3(0.12, 0.15, 0.075), greenery, 0.45 + cover * 0.55);
        albedo *= 0.86 + patches * 0.22;
        float litter = pow(anjiNoise(p * vec2(5.5, 1.5)), 7.0);
        float visible = 1.0 - smoothstep(0.06, 0.6, length(fwidth(p)));
        albedo += vec3(0.10, 0.08, 0.02) * litter * visible * (1.0 - cover);
        albedo *= 0.9 + 0.15 * fine;
        gloss = 0.045;
        shin = 28.0;
      } else {
        // Geometry normals stay finite at silhouettes and reflection clipping edges.
        anjiWetStone(vWp, N, albedo, gloss, shin);
        float cover = smoothstep(0.24, 0.74, N.y) * smoothstep(8.0, 22.0, u)
          * (0.84 + patches * 0.16);
        albedo = mix(albedo, forest, cover);
        float shoulder = 1.0 - smoothstep(5.6, 8.5, u);
        albedo = mix(albedo, vec3(0.17, 0.17, 0.13) * (0.8 + fine * 0.3), shoulder);
        gloss = mix(gloss, 0.055, max(cover, shoulder));
      }
    `,
  });
  const leavesTexture = leafSprayTexture();
  const crownsTexture = canopyTexture();
  const populationOffset = { value: 0 };
  const viewerZ = { value: 0 };
  const pools = [];
  const chunks = new Map();
  let lastChunk = NaN;
  let lastPopulation = NaN;
  let populationOrigin = 0;
  let detail = 0.84;
  let leftBambooRange = 560;
  let forestRange = 1300;

  function population(kind, geometry, variant, label, lod) {
    const rock = kind === 'rock';
    const material = worldMaterial({
      uniforms: {
        tAnjiLeaves: { value: leavesTexture }, tAnjiCanopy: { value: crownsTexture }, uPopulationOffset: populationOffset,
        uAnjiViewerZ: viewerZ, uAnjiLod: { value: new THREE.Vector4(...lod) },
      },
      vertPars: `
        attribute vec4 aPlant;
        attribute vec4 aShape;
        attribute vec2 aSlope;
        attribute float aWidth;
        uniform float uPopulationOffset;
        uniform float uAnjiViewerZ;
        varying float vPlantDistance;
        varying float vAnjiHeight;
        varying float vAnjiInternode;
        varying float vAnjiCullDistance;
      `,
      place: `
        float iz = aPlant.z + uPopulationOffset;
        vec3 p = vec3(position.x * aWidth, position.y, position.z * aWidth) * aPlant.w;
        vec3 n = normalize(vec3(normal.x / aWidth, normal.y, normal.z / aWidth));
        float cs = cos(aShape.x), sn = sin(aShape.x);
        p.xz = mat2(cs, -sn, sn, cs) * p.xz;
        n.xz = mat2(cs, -sn, sn, cs) * n.xz;
        ${rock ? `
          float skirt = 1.0 - smoothstep(0.0, 0.9, position.y);
          p.y += dot(aSlope, p.xz) * skirt - 0.12;
        ` : `
          float flexibility = ${kind === 'bamboo' ? '0.00045' : kind === 'tree' ? '0.00016' : '0.024'};
          float wave = sin(uTime * 0.55 + aShape.z);
          float sway = flexibility * p.y * p.y;
          p.x += wave * sway;
          p.z += cos(uTime * 0.43 + aShape.z) * sway * 0.38;
          n.y -= n.x * wave * flexibility * 2.0 * p.y;
        `}
        float z = iz + p.z;
        wp = vec3(roadX(z) + aPlant.x + p.x, aPlant.y + p.y, z);
        wn = normalize(vec3(n.x, n.y, n.z - roadDX(z) * n.x));
        vCol *= aShape.y;
        vCol.rb *= vec2(0.86 + 0.22 * sin(aShape.z), 0.92 + 0.16 * cos(aShape.z));
        vPlantDistance = length(vec2(aPlant.x, iz - uAnjiViewerZ));
        vAnjiHeight = position.y;
        vAnjiCullDistance = aShape.w;
        vAnjiInternode = ${kind === 'bamboo' ? BAMBOO_FORMS[variant][1].toFixed(3) : '0.61'};
      `,
      fragPars: `
        uniform sampler2D tAnjiLeaves;
        uniform sampler2D tAnjiCanopy;
        uniform vec4 uAnjiLod;
        varying float vPlantDistance;
        varying float vAnjiHeight;
        varying float vAnjiInternode;
        varying float vAnjiCullDistance;
        ${rock ? ROCK_MATERIAL : ''}
      `,
      surface: `
        float grain = hash21(floor(gl_FragCoord.xy));
        float nearFade = uAnjiLod.y > 0.0 ? smoothstep(uAnjiLod.x, uAnjiLod.y, vPlantDistance) : 1.0;
        float farFade = 1.0 - smoothstep(uAnjiLod.z, uAnjiLod.w, vPlantDistance);
        if (vAnjiCullDistance > 0.0) {
          farFade *= 1.0 - smoothstep(vAnjiCullDistance - 80.0, vAnjiCullDistance, vPlantDistance);
        }
        if (grain >= farFade || grain < 1.0 - nearFade) discard;
        ${rock ? `
          anjiWetStone(vWp, N, albedo, gloss, shin);
        ` : FOLIAGE_SURFACE}
      `,
    });
    const instanced = instancedGeo(geometry, 0);
    for (const [name, size] of [['aPlant', 4], ['aShape', 4], ['aSlope', 2], ['aWidth', 1]]) {
      instanced.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(8192 * size), size)
        .setUsage(THREE.DynamicDrawUsage));
    }
    const mesh = add(`anji-${kind}-${variant}-${label}`, instanced, material);
    pools.push({ kind, variant, lod, mesh });
  }

  for (const [level, label, lod] of [
    [0, 'near', [0, 0, 40, 65]],
    [1, 'middle', [40, 65, 170, 240]],
    [3, 'far', [170, 240, 1000, 1200]],
  ]) {
    splitVariants(bambooGeometry(level, ANJI_BAMBOO_VARIANTS), ANJI_BAMBOO_VARIANTS).forEach((geometry, variant) => {
      population('bamboo', geometry, variant, label, lod);
    });
  }
  for (const [level, label, lod] of [
    [0, 'near', [0, 0, 55, 85]],
    [1, 'middle', [55, 85, 240, 320]],
    [2, 'far', [240, 320, 1450, 1650]],
  ]) {
    splitVariants(treeGeometry(level), ANJI_TREE_VARIANTS).forEach((geometry, variant) => {
      population('tree', geometry, variant, label, lod);
    });
  }
  splitVariants(undergrowthGeometry(), 4).forEach((geometry, variant) => {
    population('shrub', geometry, variant, 'near', [0, 0, 105, 150]);
  });
  splitVariants(boulderGeometry(), 3).forEach((geometry, variant) => {
    population('rock', geometry, variant, 'near', [0, 0, 260, 380]);
  });

  function updateTerrain(absoluteZ) {
    const cell = Math.floor(absoluteZ / ANJI_CHUNK);
    if (cell !== lastChunk) {
      for (const [index, chunk] of chunks) {
        if (index >= cell - 16 && index <= cell + 8) continue;
        group.remove(chunk.mesh);
        chunk.mesh.geometry.dispose();
        chunks.delete(index);
      }
      for (let index = cell - 16; index <= cell + 8; index++) {
        const distance = Math.abs(index - cell);
        const step = distance <= 7 ? ANJI_ROW_STEP : 20;
        let chunk = chunks.get(index);
        if (!chunk) {
          const mesh = new THREE.Mesh(terrainGeometry(index, step), ground);
          mesh.name = `anji-terrain-${index}`;
          group.add(mesh);
          chunk = { mesh, step, plants: null };
          chunks.set(index, chunk);
        } else if (chunk.step !== step) {
          chunk.mesh.geometry.dispose();
          chunk.mesh.geometry = terrainGeometry(index, step);
          chunk.step = step;
        }
        if (distance <= 6 && !chunk.plants) chunk.plants = anjiPopulation(index);
        if (distance > 7) chunk.plants = null;
      }
      lastChunk = cell;
      lastPopulation = NaN;
    }
    for (const [index, chunk] of chunks) chunk.mesh.position.z = index * ANJI_CHUNK - roadState.originZ;
  }

  function updatePopulation(absoluteZ) {
    const cell = Math.floor(absoluteZ / 16);
    if (cell !== lastPopulation) {
      populationOrigin = Math.floor(absoluteZ / ANJI_CHUNK) * ANJI_CHUNK;
      const entries = new Map();
      for (const chunk of chunks.values()) {
        for (const plant of chunk.plants || []) {
          if (plant.kind !== 'rock' && plant.qualitySeed > detail) continue;
          const key = `${plant.kind}-${plant.variant}`;
          if (!entries.has(key)) entries.set(key, []);
          entries.get(key).push(plant);
        }
      }
      for (const { kind, variant, lod, mesh } of pools) {
        const { aPlant, aShape, aSlope, aWidth } = mesh.geometry.attributes;
        let count = 0;
        for (const plant of entries.get(`${kind}-${variant}`) || []) {
          const distance = Math.hypot(plant.u, plant.z - absoluteZ);
          const drawDistance = kind === 'tree' ? forestRange : kind === 'bamboo' && plant.u < 0
            ? 280 + (leftBambooRange - 280) * plant.lodSeed ** 3 : 0;
          // Keep a 20 m margin for the 16 m population refresh; the shader fades out first.
          if (distance < lod[0] - 20 || distance > lod[3] + 20
            || (drawDistance > 0 && distance > drawDistance + 20)) continue;
          if (count === aPlant.count) break;
          aPlant.setXYZW(count, plant.u, plant.y, plant.z - populationOrigin, plant.scale);
          aShape.setXYZW(count, plant.yaw, plant.tint, plant.phase, drawDistance);
          aSlope.setXY(count, plant.du, plant.dz);
          aWidth.setX(count, plant.width);
          count++;
        }
        for (const attribute of [aPlant, aShape, aSlope, aWidth]) {
          attribute.clearUpdateRanges();
          if (count) {
            attribute.addUpdateRange(0, count * attribute.itemSize);
            attribute.needsUpdate = true;
          }
        }
        mesh.geometry.instanceCount = count;
        mesh.visible = count > 0;
      }
      lastPopulation = cell;
    }
    populationOffset.value = populationOrigin - roadState.originZ;
  }

  const rails = placer.add(worldMaterial({
    place: `${PLACE_STRIP}\nwn = normalize(vec3(normal.x, normal.y, normal.z - roadDX(wz) * normal.x));`,
    surface: `
      float az = vWp.z + uOriginZ;
      float wear = hash21(vec2(floor(az * 6.0), floor(vWp.y * 30.0)));
      albedo *= 0.94 + wear * 0.06;
      gloss = 0.36;
      shin = 64.0;
    `,
  }), 4, 200);
  add('anji-w-beam-guardrails', railGeometry(), rails);

  const roadsidePlace = `
    float iz = uBaseZ - float(gl_InstanceID) * uSpacing;
    float wz = iz + position.z;
    wp = vec3(roadX(wz) + position.x, position.y, wz);
    wn = normalize(vec3(normal.x, normal.y, normal.z - roadDX(wz) * normal.x));
  `;
  for (const reflectors of [false, true]) {
    const spacing = reflectors ? 40 : 8;
    const material = placer.add(worldMaterial({
      place: roadsidePlace,
      surface: 'gloss = 0.22; shin = 40.0; retro = vData * 0.85;',
    }), spacing, Math.ceil(800 / spacing));
    add(reflectors ? 'anji-reflector-posts' : 'anji-guardrail-posts',
      instancedGeo(roadsideGeometry(reflectors), Math.ceil(4000 / spacing) + 2), material);
  }

  const signs = placer.add(worldMaterial({
    uniforms: { tAnjiSign: { value: signTexture() }, uInstU: { value: -6.1 } },
    place: PLACE_INSTANCED,
    fragPars: 'uniform sampler2D tAnjiSign;',
    surface: `
      if (vData > 0.5) {
        albedo = texture2D(tAnjiSign, vUv).rgb;
        retro = 0.42;
      }
      gloss = 0.13;
      shin = 32.0;
    `,
  }), 1200, 1);
  add('anji-bamboo-road-signs', instancedGeo(signGeometry(), 5), signs);

  return {
    group,
    setQuality(key) {
      detail = { low: 0.68, mid: 0.84, high: 0.94, ultra: 1 }[key];
      leftBambooRange = { low: 440, mid: 560, high: 700, ultra: 840 }[key];
      forestRange = { low: 1000, mid: 1300, high: 1550, ultra: 1650 }[key];
      lastPopulation = NaN;
    },
    update(dt, player) {
      viewerZ.value = player.z;
      const absoluteZ = player.z + roadState.originZ;
      updateTerrain(absoluteZ);
      updatePopulation(absoluteZ);
    },
  };
}
