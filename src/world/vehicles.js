import { GeoBuilder, V3 } from './geo.js';

const GLASS_C = [0.02, 0.025, 0.03];
const RUBBER = [0.015, 0.016, 0.019];
const METAL = [0.38, 0.4, 0.43];
const RED = [1, 0.04, 0.02];
const WHITE = [1, 0.95, 0.86];
const AMBER = [1, 0.32, 0.025];
const CARGO = [[0.4, 0.41, 0.4], [0.12, 0.18, 0.28], [0.36, 0.1, 0.08]];

export const PAINTS = [
  [0.55, 0.56, 0.57],
  [0.66, 0.66, 0.65],
  [0.02, 0.02, 0.025],
  [0.22, 0.23, 0.25],
  [0.04, 0.07, 0.17],
  [0.32, 0.03, 0.03],
  [0.42, 0.43, 0.45],
  [0.1, 0.11, 0.12],
  [0.82, 0.83, 0.8],
  [0.035, 0.13, 0.095],
  [0.45, 0.36, 0.23],
  [0.12, 0.24, 0.36],
];

// 每个截面站点：[沿车长位置 t(-1 车头..1 车尾), 半宽系数, 底部高度, 腰线高度, 车顶高度]
// tail: 尾灯 [x0, x1, y0, y1]；head: 大灯 [x, y]；pillars: B/C 柱位置；mirror: 外后视镜 [t, y]
export const SPECS = {
  sedan: {
    len: 4.7, wid: 1.82, tumble: 0.8, glassTop: 0.85, wheelR: 0.32, axles: [-0.6, 0.58],
    tail: [0.38, 0.72, 0.7, 0.84], head: [0.62, 0.66], top: 1.3, pillars: [0.16], mirror: [-0.3, 0.98],
    st: [
      [-1.0, 0.78, 0.38, 0.62, 0.62], [-0.96, 0.9, 0.24, 0.7, 0.7], [-0.8, 0.98, 0.2, 0.78, 0.78],
      [-0.42, 1.0, 0.2, 0.9, 0.9], [-0.36, 1.0, 0.2, 0.91, 0.99], [-0.1, 1.0, 0.2, 0.93, 1.4],
      [0.22, 1.0, 0.2, 0.94, 1.44], [0.42, 1.0, 0.2, 0.95, 1.38], [0.68, 1.0, 0.2, 0.97, 1.04],
      [0.74, 0.99, 0.2, 0.98, 0.98], [0.96, 0.92, 0.26, 0.96, 0.96], [1.0, 0.8, 0.42, 0.88, 0.88],
    ],
  },
  suv: {
    len: 4.75, wid: 1.9, tumble: 0.82, glassTop: 0.85, wheelR: 0.36, axles: [-0.6, 0.6],
    tail: [0.45, 0.78, 0.86, 1.0], head: [0.64, 0.8], top: 1.55, pillars: [0.1, 0.52], mirror: [-0.32, 1.14],
    st: [
      [-1.0, 0.8, 0.45, 0.75, 0.75], [-0.96, 0.92, 0.3, 0.86, 0.86], [-0.75, 0.99, 0.26, 0.98, 0.98],
      [-0.44, 1.0, 0.26, 1.06, 1.06], [-0.38, 1.0, 0.26, 1.07, 1.16], [-0.14, 1.0, 0.26, 1.08, 1.64],
      [0.3, 1.0, 0.26, 1.1, 1.68], [0.78, 1.0, 0.26, 1.12, 1.62], [0.95, 0.97, 0.28, 1.14, 1.3],
      [0.99, 0.94, 0.34, 1.1, 1.12], [1.0, 0.86, 0.5, 1.0, 1.0],
    ],
  },
  van: {
    len: 5.1, wid: 1.95, tumble: 0.9, glassTop: 0.8, wheelR: 0.34, axles: [-0.62, 0.6],
    tail: [0.74, 0.9, 0.9, 1.3], head: [0.66, 0.78], top: 1.75, rearGlass: [0.66, 1.25, 1.7], pillars: [-0.15, 0.4], mirror: [-0.55, 1.2],
    st: [
      [-1.0, 0.82, 0.45, 0.8, 0.8], [-0.95, 0.94, 0.28, 0.95, 0.95], [-0.72, 1.0, 0.25, 1.08, 1.12],
      [-0.48, 1.0, 0.25, 1.1, 1.8], [0.0, 1.0, 0.25, 1.12, 1.92], [0.9, 1.0, 0.25, 1.14, 1.9],
      [1.0, 0.97, 0.32, 1.14, 1.84],
    ],
  },
  bus: {
    len: 11.5, wid: 2.5, tumble: 0.97, glassTop: 0.8, wheelR: 0.5, axles: [-0.56, 0.52],
    tail: [0.85, 1.1, 0.8, 1.05], head: [0.9, 0.75], top: 2.9, rearGlass: [0.95, 1.9, 2.6], frontGlass: [1.0, 1.35, 2.5],
    mirror: [-0.94, 2.05],
    pillars: [-0.72, -0.48, -0.24, 0, 0.24, 0.48, 0.72],
    st: [
      [-1.0, 0.96, 0.4, 1.25, 3.0], [-0.98, 1.0, 0.32, 1.25, 3.1], [0.98, 1.0, 0.32, 1.25, 3.1],
      [1.0, 0.97, 0.4, 1.25, 3.02],
    ],
  },
  truck: {
    len: 10.6, wid: 2.5, tumble: 0.97, glassTop: 0.6, wheelR: 0.5,
    axles: [-1 + 2 * 1.35 / 10.6, 1 - 2 * 2.85 / 10.6, 1 - 2 * 1.5 / 10.6],
    tail: [0.85, 1.15, 0.85, 1.02], head: [0.9, 0.85], top: 3.8, mirror: [-0.89, 2.03],
    frontGlass: [1.075, 1.6, 2.42],
    st: [[-1, 0.95, 0.6, 1.5, 2.7], [-1 + 0.23 / 10.6, 0.98, 0.45, 1.5, 2.85],
      [-1 + 4.6 / 10.6, 0.98, 0.45, 1.5, 2.85]],
  },
  hatchback: {
    len: 4.05, wid: 1.76, tumble: 0.82, glassTop: 0.86, wheelR: 0.3, axles: [-0.63, 0.59],
    tail: [0.53, 0.75, 0.83, 1.04], head: [0.6, 0.66], top: 1.43, pillars: [0.13, 0.57], mirror: [-0.3, 1.02],
    st: [
      [-1, 0.84, 0.34, 0.7, 0.7], [-0.94, 0.96, 0.22, 0.79, 0.79], [-0.48, 1, 0.2, 0.89, 0.89],
      [-0.36, 1, 0.2, 0.92, 1.05], [-0.08, 1, 0.2, 0.93, 1.47], [0.37, 1, 0.2, 0.95, 1.5],
      [0.67, 0.99, 0.2, 0.97, 1.46], [0.94, 0.96, 0.25, 1, 1.12], [1, 0.89, 0.36, 0.99, 1.02],
    ],
  },
  wagon: {
    len: 4.95, wid: 1.84, tumble: 0.81, glassTop: 0.86, wheelR: 0.33, axles: [-0.61, 0.59],
    tail: [0.56, 0.8, 0.84, 1.05], head: [0.64, 0.69], top: 1.42, pillars: [0.12, 0.52], mirror: [-0.33, 1.01],
    st: [
      [-1, 0.83, 0.36, 0.7, 0.7], [-0.94, 0.97, 0.23, 0.81, 0.81], [-0.44, 1, 0.21, 0.94, 0.94],
      [-0.36, 1, 0.21, 0.95, 1.04], [-0.1, 1, 0.21, 0.96, 1.48], [0.34, 1, 0.21, 0.97, 1.5],
      [0.79, 1, 0.21, 1, 1.49], [0.96, 0.97, 0.26, 1.02, 1.18], [1, 0.89, 0.37, 1, 1.03],
    ],
  },
  coupe: {
    len: 4.55, wid: 1.86, tumble: 0.76, glassTop: 0.87, wheelR: 0.31, axles: [-0.61, 0.61],
    tail: [0.37, 0.77, 0.7, 0.81], head: [0.66, 0.63], top: 1.16, pillars: [0.26], mirror: [-0.23, 0.95],
    st: [
      [-1, 0.83, 0.3, 0.66, 0.66], [-0.93, 0.96, 0.19, 0.77, 0.77], [-0.5, 1, 0.18, 0.87, 0.87],
      [-0.31, 1, 0.18, 0.88, 0.94], [-0.05, 1, 0.18, 0.89, 1.29], [0.23, 1, 0.18, 0.9, 1.31],
      [0.45, 1, 0.18, 0.92, 1.19], [0.74, 1, 0.18, 0.93, 0.96], [0.95, 0.96, 0.23, 0.89, 0.89],
      [1, 0.87, 0.34, 0.83, 0.83],
    ],
  },
  pickup: {
    len: 5.35, wid: 1.98, tumble: 0.86, glassTop: 0.84, wheelR: 0.39, axles: [-0.63, 0.61],
    tail: [0.68, 0.9, 0.87, 1.1], head: [0.68, 0.8], top: 1.7, pillars: [-0.07], mirror: [-0.4, 1.19],
    bedStart: 0.16, bedFloor: 0.92, bedTop: 1.23,
    st: [
      [-1, 0.84, 0.42, 0.86, 0.86], [-0.95, 0.96, 0.28, 0.99, 0.99], [-0.48, 1, 0.27, 1.1, 1.1],
      [-0.4, 1, 0.27, 1.12, 1.26], [-0.21, 1, 0.27, 1.13, 1.81], [0.04, 1, 0.27, 1.14, 1.83],
      [0.12, 1, 0.27, 1.14, 1.79],
    ],
  },
};

function rowAt(st, t) {
  if (t <= st[0][0]) return [t, ...st[0].slice(1)];
  for (let i = 1; i < st.length; i++) {
    if (t <= st[i][0]) {
      const a = st[i - 1], c = st[i], k = (t - a[0]) / (c[0] - a[0]);
      return a.map((v, j) => j === 0 ? t : v + (c[j] - v) * k);
    }
  }
  return [t, ...st.at(-1).slice(1)];
}

function archHeight(s, t, bot) {
  const radius = s.wheelR + 0.09;
  for (const axle of s.axles) {
    const dz = Math.abs((t - axle) * s.len / 2);
    if (dz <= radius + 1e-8) bot = Math.max(bot, s.wheelR + Math.sqrt(Math.max(0, radius * radius - dz * dz)));
  }
  return bot;
}

function stations(s, source = s.st, pillars = s.pillars || []) {
  const ts = new Set(source.map(r => r[0]));
  const add = t => { if (t > source[0][0] && t < source.at(-1)[0]) ts.add(t); };
  for (const t of pillars) { add(t - 0.018); add(t + 0.018); }
  for (const axle of s.axles) {
    const radius = s.wheelR + 0.09;
    for (let i = 0; i <= 12; i++) add(axle + 2 * radius * Math.cos(i * Math.PI / 12) / s.len);
    add(axle - 2 * (radius + 0.003) / s.len);
    add(axle + 2 * (radius + 0.003) / s.len);
  }
  return [...ts].sort((a, c) => a - c).filter((t, i, all) => i === 0 || t - all[i - 1] > 1e-8).map(t => rowAt(source, t));
}

function ringPoints(z, w, bot, belt, roof, tumble, glassTop) {
  const cabin = roof - belt > 0.08;
  const bevel = Math.min(0.1, Math.max(0.005, (belt - 0.1 - bot) * 0.45));
  const right = [[0, bot], [w * 0.86, bot], [w, bot + bevel], [w, belt - 0.1], [w * 0.975, belt]];
  if (cabin) right.push([w * (tumble + 0.03), belt + (roof - belt) * glassTop], [w * (tumble - 0.06), roof], [0, roof + 0.025]);
  else right.push([w * 0.9, belt + 0.012], [w * 0.55, belt + 0.03], [0, belt + 0.04]);
  return [...right, ...right.slice(1, 7).reverse().map(([x, y]) => [-x, y])].map(([x, y]) => V3(x, y, z));
}

function trim(b, a, c, w = 0.018) {
  if (a.distanceToSquared(c) > 1e-10) b.beam(a, c, w, w);
}

function loftBody(b, s, paint, detail) {
  const st = stations(s);
  // The lower shell rises around each wheel: clearance is geometry, not a disc covering a solid panel.
  const rings = st.map(([t, wf, bot, belt, roof]) => ringPoints(t * s.len / 2, s.wid * wf / 2,
    archHeight(s, t, bot), belt, roof, s.tumble, s.glassTop));
  const cabin = st.map(r => r[4] - r[3] > 0.08);
  const glass = st.slice(0, -1).map((r, i) => {
    const slope = Math.abs(st[i + 1][4] - r[4]) / ((st[i + 1][0] - r[0]) * s.len / 2);
    const pillar = (s.pillars || []).some(t => r[0] >= t - 0.018001 && st[i + 1][0] <= t + 0.018001);
    return Array.from({ length: 14 }, (_, j) => (cabin[i] && cabin[i + 1] && !pillar && (j === 4 || j === 9))
      || ((cabin[i] || cabin[i + 1]) && j >= 5 && j <= 8 && slope > 0.35));
  });
  for (let j = 0; j < 14; j++) {
    const j2 = (j + 1) % 14;
    const mid = i => V3().addVectors(rings[i][j], rings[i][j2]).multiplyScalar(0.5);
    const normals = rings.map((ring, i) => {
      const along = mid(Math.min(i + 1, rings.length - 1)).sub(mid(Math.max(0, i - 1)));
      const n = V3().subVectors(ring[j2], ring[j]).cross(along);
      return n.lengthSq() < 1e-12 ? V3(0, 1, 0) : n.normalize();
    });
    for (let i = 0; i < rings.length - 1; i++) {
      b.color(...(glass[i][j] ? GLASS_C : paint)).data(glass[i][j] ? 1 : 0).emis(0);
      for (const [ri, rj] of [[i, j], [i, j2], [i + 1, j2], [i, j], [i + 1, j2], [i + 1, j]]) {
        const p = rings[ri][rj];
        b.vert(p, normals[ri], (st[ri][0] + 1) / 2, p.y / 4);
      }
      if (detail && glass[i][j]) {
        b.color(...RUBBER).data(3);
        const offset = p => p.clone().addScaledVector(normals[i], 0.004);
        if (!glass[i][(j + 13) % 14]) trim(b, offset(rings[i][j]), offset(rings[i + 1][j]));
        if (!glass[i][j2]) trim(b, offset(rings[i][j2]), offset(rings[i + 1][j2]));
        if (!glass[i - 1]?.[j]) trim(b, offset(rings[i][j]), offset(rings[i][j2]));
        if (!glass[i + 1]?.[j]) trim(b, offset(rings[i + 1][j]), offset(rings[i + 1][j2]));
      }
    }
  }
  b.color(...paint).data(0).emis(0).fan(rings[0], true).fan(rings.at(-1));
}

function face(b, x0, x1, y0, y1, z, direction = 1) {
  const a = V3(x0, y0, z), c = V3(x1, y0, z), d = V3(x1, y1, z), e = V3(x0, y1, z);
  if (direction > 0) b.quad(a, c, d, e);
  else b.quad(c, a, e, d);
}

function bevelBox(b, x, y, z, width, height, depth, bevel = 0.025) {
  const hx = width / 2, hz = depth / 2, c = Math.min(bevel, hx * 0.4, hz * 0.4);
  const outline = [[-hx + c, -hz], [hx - c, -hz], [hx, -hz + c], [hx, hz - c],
    [hx - c, hz], [-hx + c, hz], [-hx, hz - c], [-hx, -hz + c]];
  const lo = outline.map(([a, d]) => V3(x + a, y - height / 2, z + d));
  const hi = outline.map(([a, d]) => V3(x + a, y + height / 2, z + d));
  for (let i = 0; i < 8; i++) b.quad(lo[i], hi[i], hi[(i + 1) % 8], lo[(i + 1) % 8]);
  b.fan(lo).fan(hi, true);
}

function disc(b, x, y, z, radius, side, segments = 24, inner = 0) {
  const n = V3(side, 0, 0), center = V3(x, y, z);
  const point = (r, a) => V3(x, y + Math.sin(a) * r, z + Math.cos(a) * r);
  for (let i = 0; i < segments; i++) {
    const a = side * i * Math.PI * 2 / segments, c = side * (i + 1) * Math.PI * 2 / segments;
    const outerA = point(radius, a), outerC = point(radius, c);
    if (inner > 0) {
      const innerA = point(inner, a), innerC = point(inner, c);
      for (const p of [innerA, outerA, outerC, innerA, outerC, innerC]) b.vert(p, n);
    } else for (const p of [center, outerA, outerC]) b.vert(p, n);
  }
}

function tire(b, outer, y, z, r, width, side, detail) {
  const profile = [[-width + 0.014, 0.66], [-width, 0.8], [-width + 0.025, 0.96], [-width + 0.065, 1],
    [-0.065, 1], [-0.025, 0.96], [0, 0.8], [-0.014, 0.66]];
  const seg = detail ? 24 : 16;
  const points = profile.map(([dx, rr]) => Array.from({ length: seg }, (_, i) => {
    const a = i * Math.PI * 2 / seg;
    return V3(side * (outer + dx), y + Math.sin(a) * rr * r, z + Math.cos(a) * rr * r);
  }));
  b.color(...RUBBER).data(3).emis(0).grid(points, { closed: true, flip: side < 0 });
}

function addWheels(b, s, variant, detail, heavy = false) {
  const hw = s.wid / 2, r = s.wheelR;
  for (let axle = 0; axle < s.axles.length; axle++) {
    const z = s.axles[axle] * s.len / 2;
    b.color(...RUBBER).data(3).emis(0).cyl(V3(-hw + 0.22, r, z), V3(hw - 0.22, r, z), r * 0.11, r * 0.11, 8);
    for (const side of [-1, 1]) {
      const outer = hw - 0.03, dual = heavy && axle > 0;
      tire(b, outer, r, z, r, dual && !detail ? 0.57 : heavy ? 0.27 : 0.23, side, detail);
      // At distance one wide tread preserves the dual-wheel envelope.
      if (dual && detail) tire(b, outer - 0.3, r, z, r, 0.27, side, detail);
      if (!detail) {
        b.color(...METAL).data(0);
        disc(b, side * (outer - 0.016), r, z, r * 0.65, side, 16);
        continue;
      }
      b.color(0.16, 0.17, 0.19).data(0);
      disc(b, side * (outer - 0.056), r, z, r * 0.53, side);
      b.color(0.25, 0.09, 0.045).box(side * (outer - 0.044), r + r * 0.18, z - r * 0.36, 0.04, r * 0.4, r * 0.2);
      b.color(...METAL);
      disc(b, side * (outer - 0.013), r, z, r * 0.66, side, 24, r * 0.57);
      const spokes = 5 + variant;
      for (let i = 0; i < spokes; i++) {
        const a = (i + variant * 0.18) * Math.PI * 2 / spokes;
        trim(b, V3(side * (outer - 0.025), r + Math.sin(a) * r * 0.16, z + Math.cos(a) * r * 0.16),
          V3(side * (outer - 0.025), r + Math.sin(a + 0.12 * variant) * r * 0.59, z + Math.cos(a + 0.12 * variant) * r * 0.59), r * 0.095);
      }
      b.cyl(V3(side * (outer - 0.04), r, z), V3(side * (outer - 0.006), r, z), r * 0.17, r * 0.17, 12, true, true);
      b.color(0.08, 0.09, 0.1);
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 2 / 5;
        disc(b, side * (outer - 0.005), r + Math.sin(a) * r * 0.115, z + Math.cos(a) * r * 0.115, r * 0.023, side, 6);
      }
    }
  }
}

export function brakeLightZ(s, kind) {
  if (kind === 'pickup') return s.st.at(-1)[0] * s.len / 2 + 0.016;
  if (kind === 'truck' || s.st.at(-1)[4] >= s.top) return s.len / 2 + 0.016;
  for (let i = s.st.length - 2; i >= 0; i--) {
    const a = s.st[i], c = s.st[i + 1];
    if (a[4] + 0.025 >= s.top && c[4] + 0.025 <= s.top) {
      const k = (a[4] + 0.025 - s.top) / (a[4] - c[4]);
      return (a[0] + (c[0] - a[0]) * k) * s.len / 2 + 0.016;
    }
  }
  return s.len / 2 + 0.016;
}

function addLights(b, s, kind, variant, detail, paint) {
  const zf = -s.len / 2 - 0.012, zr = s.len / 2 + 0.012;
  const [hx, hy] = s.head, [tx0, tx1, ty0, ty1] = s.tail;
  const tailY = (ty0 + ty1) / 2, tw = tx1 - tx0, th = ty1 - ty0;
  const rearPlateY = Math.max(ty0 - 0.3, 0.42) + 0.07;
  b.color(...paint).data(0).emis(0);
  bevelBox(b, 0, hy - 0.17, zf + 0.032, s.wid * 0.9, 0.16, 0.12);
  bevelBox(b, 0, rearPlateY - 0.12, zr - 0.032, s.wid * 0.91, 0.15, 0.12);
  b.color(...RUBBER).data(3);
  for (const side of [-1, 1]) b.box(side * (tx0 + tx1) / 2, tailY, zr - 0.025, tw + 0.035, th + 0.04, 0.055);
  face(b, -hx + 0.2, hx - 0.2, hy - 0.12, hy + (kind === 'truck' ? 0.54 : 0.07), zf - 0.002, -1);
  if (detail) {
    b.color(...METAL).data(0);
    const gh = kind === 'truck' ? 0.6 : 0.15;
    for (let i = 0; i < 4 + variant; i++) {
      const k = (i + 0.5) / (4 + variant);
      if (variant === 1) face(b, (2 * k - 1) * (hx - 0.23) - 0.012, (2 * k - 1) * (hx - 0.23) + 0.012,
        hy - 0.1, hy - 0.1 + gh, zf - 0.005, -1);
      else face(b, -hx + 0.23, hx - 0.23, hy - 0.1 + k * gh, hy - 0.091 + k * gh, zf - 0.005, -1);
    }
  }
  for (const side of [-1, 1]) {
    const x = side * hx, tx = side * (tx0 + tx1) / 2;
    b.color(...RUBBER).data(3).emis(0);
    bevelBox(b, x, hy, zf + 0.008, 0.29, 0.15, 0.055, 0.012);
    if (!detail) {
      b.color(...WHITE).data(0).emis(2.5);
      const height = [0.045, 0.03, 0.04][variant];
      face(b, x - 0.13, x + 0.13, hy - height, hy + height, zf - 0.021, -1);
    } else {
      b.color(...WHITE).data(0).emis(2.5);
      if (variant === 0) {
        for (const dx of [-0.067, 0.067]) face(b, x + dx - 0.046, x + dx + 0.046, hy - 0.042, hy + 0.042, zf - 0.021, -1);
      } else if (variant === 1) {
        for (const dy of [-0.031, 0.031]) face(b, x - 0.12, x + 0.12, hy + dy - 0.012, hy + dy + 0.012, zf - 0.021, -1);
      } else {
        for (const dx of [-0.067, 0.067]) {
          const ring = Array.from({ length: 12 }, (_, i) => {
            const a = -i * Math.PI * 2 / 12;
            return V3(x + dx + Math.cos(a) * 0.043, hy + Math.sin(a) * 0.043, zf - 0.021);
          });
          b.fan(ring);
        }
      }
      b.color(...AMBER).emis(0.8);
      face(b, x + side * 0.122 - 0.007, x + side * 0.122 + 0.007, hy - 0.045, hy + 0.045, zf - 0.022, -1);
    }
    b.color(...RED).data(0).emis(1);
    if (!detail && variant === 0) face(b, tx - tw / 2, tx + tw / 2, ty0, ty1, zr + 0.006);
    else if (variant === 0) {
      for (const dy of [-th * 0.3, th * 0.3]) face(b, tx - tw / 2, tx + tw / 2, tailY + dy - th * 0.16, tailY + dy + th * 0.16, zr + 0.006);
    } else if (variant === 1) {
      face(b, tx - tw / 2, tx + tw / 2, ty0, ty0 + th * 0.2, zr + 0.006);
      face(b, tx - tw / 2, tx + tw / 2, ty1 - th * 0.2, ty1, zr + 0.006);
      for (const dx of [-tw * 0.4, tw * 0.4]) face(b, tx + dx - tw * 0.1, tx + dx + tw * 0.1, ty0 + th * 0.2, ty1 - th * 0.2, zr + 0.006);
    } else {
      for (const dx of [-tw * 0.3, tw * 0.3]) face(b, tx + dx - tw * 0.16, tx + dx + tw * 0.16, ty0, ty1, zr + 0.006);
      face(b, tx - tw * 0.14, tx + tw * 0.14, tailY - th * 0.12, tailY + th * 0.12, zr + 0.006);
    }
    if (detail) {
      b.color(...WHITE).emis(0.28);
      face(b, tx - tw * 0.12, tx + tw * 0.12, tailY - th * 0.1, tailY + th * 0.1, zr + 0.008);
      b.color(...AMBER).emis(0.65);
      face(b, tx + side * tw * 0.39 - tw * 0.07, tx + side * tw * 0.39 + tw * 0.07,
        tailY - th * 0.12, tailY + th * 0.12, zr + 0.009);
    }
  }
  const bz = brakeLightZ(s, kind);
  b.color(...RUBBER).data(3).emis(0).box(0, s.top, bz - 0.018, 0.28, 0.065, 0.04);
  b.color(...RED).data(0).emis(1.2);
  face(b, -0.12, 0.12, s.top - 0.018, s.top + 0.018, bz + 0.003);
  b.color(0.03, 0.08, 0.42).data(2).emis(0);
  for (const [z, y, dir] of [[zf - 0.014, Math.max(0.32, hy - 0.26), -1], [zr + 0.014, rearPlateY, 1]]) {
    face(b, -0.22, 0.22, y - 0.07, y + 0.07, z, dir);
    if (detail) {
      b.color(0.82, 0.86, 0.93);
      for (let i = 0; i < 6; i++) face(b, -0.16 + i * 0.056, -0.136 + i * 0.056, y - 0.035, y + 0.035, z + dir * 0.001, dir);
      b.color(0.03, 0.08, 0.42);
    }
  }
  b.data(0).emis(0);
}

function surfacePoint(s, t, y, side, offset = 0.006) {
  const [, wf, bot, belt, roof] = rowAt(s.st, t);
  const ring = ringPoints(t * s.len / 2, s.wid * wf / 2, bot, belt, roof, s.tumble, s.glassTop);
  let x = ring[2].x;
  for (let j = 2; j < 6; j++) {
    if (y >= ring[j].y && y <= ring[j + 1].y) {
      const k = (y - ring[j].y) / Math.max(1e-6, ring[j + 1].y - ring[j].y);
      x = ring[j].x + (ring[j + 1].x - ring[j].x) * k;
      break;
    }
  }
  return V3(side * (x + offset), y, t * s.len / 2);
}

function addMirrors(b, s, paint, detail, heavy) {
  const [t, y] = s.mirror, hw = s.wid / 2, z = t * s.len / 2;
  for (const side of [-1, 1]) {
    b.color(...RUBBER).data(3).emis(0);
    trim(b, surfacePoint(s, t, y - 0.04, side, 0), V3(side * (hw + 0.16), y, z), heavy ? 0.035 : 0.025);
    b.color(...paint).data(0);
    bevelBox(b, side * (hw + 0.18), y, z, 0.22, heavy ? 0.32 : 0.14, 0.16);
    b.color(...GLASS_C).data(1);
    const mx = side * (hw + 0.18);
    face(b, mx - 0.09, mx + 0.09, y - (heavy ? 0.13 : 0.05), y + (heavy ? 0.13 : 0.05), z + 0.082);
    if (detail && heavy) {
      b.color(...RUBBER).data(3);
      trim(b, surfacePoint(s, t, y + 0.32, side, 0), V3(side * (hw + 0.16), y + 0.12, z), 0.026);
      bevelBox(b, mx, y - 0.27, z, 0.18, 0.13, 0.12);
      b.color(...GLASS_C).data(1);
      face(b, mx - 0.07, mx + 0.07, y - 0.31, y - 0.23, z + 0.062);
    }
  }
}

function addEndGlass(b, s, detail) {
  for (const [spec, z, dir] of [[s.frontGlass, -s.len / 2 - 0.006, -1], [s.rearGlass, s.len / 2 + 0.006, 1]]) {
    if (!spec) continue;
    const [x, y0, y1] = spec;
    b.color(...GLASS_C).data(1).emis(0);
    face(b, -x, x, y0, y1, z, dir);
    if (detail) {
      b.color(...RUBBER).data(3);
      const points = [V3(-x, y0, z), V3(x, y0, z), V3(x, y1, z), V3(-x, y1, z)];
      for (let i = 0; i < 4; i++) trim(b, points[i], points[(i + 1) % 4], 0.025);
      trim(b, V3(-x * 0.65, y0 + 0.04, z + dir * 0.007), V3(-x * 0.1, y0 + 0.13, z + dir * 0.007), 0.018);
    }
  }
}

function addArches(b, s, kind, paint) {
  b.color(...(['suv', 'pickup'].includes(kind) ? RUBBER : paint)).data(['suv', 'pickup'].includes(kind) ? 3 : 0).emis(0);
  const radius = s.wheelR + 0.09;
  for (const axle of s.axles) for (const side of [-1, 1]) {
    const points = [];
    for (let i = 0; i <= 12; i++) {
      const a = i * Math.PI / 12, t = axle + 2 * radius * Math.cos(a) / s.len;
      const wf = kind === 'pickup' && t > s.bedStart ? rowAt([[s.bedStart, 1], [0.95, 1], [1, 0.93]], t)[1] : rowAt(s.st, t)[1];
      const x = side * (s.wid * wf / 2 + 0.004), y = s.wheelR + radius * Math.sin(a);
      points.push([V3(x, y, t * s.len / 2), V3(x, y + 0.025, t * s.len / 2 + 0.025 * Math.cos(a))]);
    }
    for (let i = 0; i < 12; i++) {
      const [a, c] = points[i], [d, e] = points[i + 1];
      if (side > 0) b.quad(a, c, e, d);
      else b.quad(c, a, d, e);
    }
  }
}

function addDoors(b, s, kind) {
  const layouts = {
    sedan: [[-0.34, 0.14], [0.18, 0.61]], hatchback: [[-0.34, 0.11], [0.15, 0.59]],
    wagon: [[-0.34, 0.1], [0.14, 0.59]], suv: [[-0.36, 0.08], [0.12, 0.61]],
    coupe: [[-0.29, 0.28]], pickup: [[-0.39, -0.09], [-0.05, 0.105]],
    van: [[-0.55, -0.17], [-0.12, 0.76]], truck: [[-0.93, -0.61]],
  };
  for (const side of [-1, 1]) for (const [start, end] of layouts[kind] || []) {
    const ts = [start, ...stations(s).map(r => r[0]).filter(t => t > start && t < end), end];
    const lower = t => Math.max(rowAt(s.st, t)[2] + 0.08, archHeight(s, t, 0) + 0.035);
    const upper = t => rowAt(s.st, t)[3] - 0.045;
    b.color(0.035, 0.038, 0.043).data(3).emis(0);
    for (let i = 0; i < ts.length - 1; i++) {
      trim(b, surfacePoint(s, ts[i], lower(ts[i]), side), surfacePoint(s, ts[i + 1], lower(ts[i + 1]), side), 0.009);
      trim(b, surfacePoint(s, ts[i], upper(ts[i]), side), surfacePoint(s, ts[i + 1], upper(ts[i + 1]), side), 0.009);
    }
    for (const t of [start, end]) trim(b, surfacePoint(s, t, lower(t), side), surfacePoint(s, t, upper(t), side), 0.009);
    const t = end - Math.min(0.09, (end - start) * 0.22), y = rowAt(s.st, t)[3] - 0.13;
    const p = surfacePoint(s, t, y, side, 0.014);
    b.color(...METAL).data(0).box(p.x, p.y, p.z, 0.025, 0.034, 0.145);
  }
  if (kind === 'van') {
    for (const side of [-1, 1]) {
      b.color(...METAL).data(0);
      trim(b, surfacePoint(s, -0.1, 1.02, side, 0.012), surfacePoint(s, 0.79, 1.02, side, 0.012), 0.023);
    }
    b.color(...RUBBER).data(3);
    trim(b, V3(0, 0.58, s.len / 2 + 0.017), V3(0, 1.82, s.len / 2 + 0.017), 0.014);
  }
}

function roofY(s, t) {
  return rowAt(s.st, t)[4] + 0.025 * (1 - 0.65 / (s.tumble - 0.06));
}

function addRoofRails(b, s, variant, detail) {
  for (const side of [-1, 1]) {
    const x = side * s.wid * 0.325;
    b.color(...RUBBER).data(3).emis(0);
    for (const t of [-0.08, 0.3, 0.64]) b.box(x, roofY(s, t) + 0.03, t * s.len / 2, 0.07, 0.06, 0.12);
    b.color(...METAL).data(0);
    trim(b, V3(x, roofY(s, -0.08) + 0.07, -0.08 * s.len / 2), V3(x, roofY(s, 0.64) + 0.07, 0.64 * s.len / 2), 0.035);
  }
  if (variant === 1) for (const t of [0, 0.52]) {
    b.color(...RUBBER).data(3);
    trim(b, V3(-s.wid * 0.34, roofY(s, t) + 0.09, t * s.len / 2), V3(s.wid * 0.34, roofY(s, t) + 0.09, t * s.len / 2), 0.045);
  }
  if (detail) {
    b.color(...RUBBER).data(3);
    bevelBox(b, 0, roofY(s, 0.6) + 0.035, s.len * 0.3, 0.07, 0.065, 0.16);
  }
}

function addPickupBed(b, s, paint, detail, variant) {
  const source = [[s.bedStart, 1, 0.27, s.bedTop, s.bedTop], [0.95, 1, 0.27, s.bedTop, s.bedTop],
    [1, 0.93, 0.37, s.bedTop - 0.03, s.bedTop - 0.03]];
  const st = stations(s, source, []), hw = s.wid / 2;
  for (const side of [-1, 1]) for (let i = 0; i < st.length - 1; i++) {
    const a = st[i], c = st[i + 1], za = a[0] * s.len / 2, zc = c[0] * s.len / 2;
    const xa = side * hw * a[1], xc = side * hw * c[1];
    const ya = archHeight(s, a[0], a[2]), yc = archHeight(s, c[0], c[2]);
    const outward = (p, q, r, u) => side > 0 ? b.quad(p, q, r, u) : b.quad(q, p, u, r);
    b.color(...paint).data(0).emis(0);
    outward(V3(xa, ya, za), V3(xa, a[3], za), V3(xc, c[3], zc), V3(xc, yc, zc));
    b.quad(V3(xa, a[3], za), V3(xa - side * 0.105, a[3], za), V3(xc - side * 0.105, c[3], zc), V3(xc, c[3], zc));
    b.color(0.065, 0.07, 0.075).data(3);
    outward(V3(xa - side * 0.105, a[3], za), V3(xa - side * 0.105, s.bedFloor, za),
      V3(xc - side * 0.105, s.bedFloor, zc), V3(xc - side * 0.105, c[3], zc));
  }
  const z0 = s.bedStart * s.len / 2, z1 = s.len / 2;
  b.color(0.065, 0.07, 0.075).data(3).box(0, s.bedFloor - 0.025, (z0 + z1) / 2, s.wid - 0.23, 0.05, z1 - z0 - 0.1);
  b.color(...paint).data(0).box(0, (s.bedFloor + s.bedTop) / 2, z0 + 0.035, s.wid - 0.16, s.bedTop - s.bedFloor, 0.07);
  b.box(0, 0.98, z1 - 0.055, s.wid * 0.93, 0.44, 0.11);
  b.color(...GLASS_C).data(1);
  face(b, -hw * 0.64, hw * 0.64, 1.21, 1.65, s.st.at(-1)[0] * s.len / 2 + 0.007);
  if (variant === 2) {
    b.color(...METAL).data(0);
    for (const side of [-1, 1]) trim(b, V3(side * (hw - 0.07), s.bedTop, z0 + 0.12), V3(side * (hw - 0.07), 1.61, z0 + 0.12), 0.05);
    trim(b, V3(-hw + 0.07, 1.61, z0 + 0.12), V3(hw - 0.07, 1.61, z0 + 0.12), 0.05);
  }
  if (!detail) return;
  b.color(...RUBBER).data(3);
  for (let i = 0; i < 8; i++) b.box(-hw + 0.2 + i * (s.wid - 0.4) / 7, s.bedFloor + 0.006, (z0 + z1) / 2, 0.016, 0.012, z1 - z0 - 0.2);
  for (const side of [-1, 1]) trim(b, V3(side * hw * 0.85, 0.8, z1 + 0.004), V3(side * hw * 0.85, 1.17, z1 + 0.004), 0.012);
  b.color(...METAL).data(0).box(0, 1.1, z1 + 0.005, 0.18, 0.04, 0.02);
  for (const side of [-1, 1]) for (const z of [z0 + 0.2, z1 - 0.2]) b.box(side * (hw - 0.14), s.bedTop - 0.05, z, 0.025, 0.04, 0.055);
}

function addBus(b, s, detail, variant) {
  b.color(0.17, 0.18, 0.19).data(0).emis(0);
  bevelBox(b, 0, 3.24, -0.6, 1.5, 0.23, 2.6, 0.12);
  b.color(...RUBBER).data(3);
  face(b, -0.8, 0.8, 2.7, 2.9, -s.len / 2 - 0.009, -1);
  for (const t of [-0.81, 0.15]) {
    const z = t * s.len / 2;
    const p = (dz, y) => surfacePoint(s, t + 2 * dz / s.len, y, 1, 0.009);
    b.color(...GLASS_C).data(1);
    b.quad(p(-0.43, 0.58), p(-0.43, 2.65), p(0.43, 2.65), p(0.43, 0.58));
    b.color(...RUBBER).data(3);
    trim(b, p(0, 0.58), p(0, 2.65), 0.022);
    if (!detail) continue;
    for (const dz of [-0.45, 0.45]) trim(b, p(dz, 0.4), p(dz, 2.68), 0.025);
    for (const y of [0.4, 1.25, 2.68]) trim(b, p(-0.45, y), p(0.45, y), 0.025);
    const handle = p(0.06, 1.2);
    b.color(...METAL).data(0).box(handle.x + 0.008, handle.y, handle.z, 0.025, 0.2, 0.025);
    b.color(...RUBBER).data(3).box(s.wid / 2 - 0.1, 0.38, z, 0.24, 0.08, 0.83);
  }
  if (!detail) return;
  b.color(...RUBBER).data(3);
  for (let i = 0; i < 8; i++) b.box(0, 3.36, -1.6 + i * 0.28, 1.3, 0.012, 0.055);
  for (const side of [-1, 1]) {
    b.color(...METAL).data(0).box(side * (s.wid / 2 + 0.004), 1.18, 0, 0.02, 0.035, s.len * 0.93);
    b.color(...RUBBER).data(3);
    for (let i = 0; i < 7; i++) b.box(side * (s.wid / 2 + 0.006), 0.66 + i * 0.05, s.len * 0.36, 0.018, 0.017, 0.9 + variant * 0.07);
  }
}

function addTruck(b, s, detail, variant) {
  const z0 = -s.len / 2 + 2.55, z1 = s.len / 2 - 0.025, hw = s.wid / 2;
  b.color(...CARGO[variant]).data(4).emis(0).box(0, 2.45, (z0 + z1) / 2, s.wid, 2.7, z1 - z0);
  for (const side of [-1, 1]) b.box(side * (hw / 2), 2.45, s.len / 2 - 0.013, hw - 0.018, 2.58, 0.024);
  b.color(...RUBBER).data(3).box(0, 0.62, s.len / 2 - 0.05, s.wid * 0.92, 0.12, 0.1);
  for (const axle of s.axles.slice(1)) for (const side of [-1, 1]) {
    const z = axle * s.len / 2, radius = s.wheelR + 0.075;
    const p = (i, x, extra = 0) => {
      const a = i * Math.PI / 12;
      return V3(side * x, s.wheelR + Math.sin(a) * (radius + extra), z + Math.cos(a) * (radius + extra));
    };
    b.color(...RUBBER).data(3);
    for (let i = 0; i < 12; i++) {
      b.quad(p(i, hw - 0.14), p(i, hw + 0.008), p(i + 1, hw + 0.008), p(i + 1, hw - 0.14));
      b.quad(p(i, hw + 0.008), p(i, hw + 0.008, 0.025), p(i + 1, hw + 0.008, 0.025), p(i + 1, hw + 0.008));
    }
    b.color(...METAL).data(0);
    trim(b, V3(side * (hw - 0.11), 1.06, z), V3(side * (hw - 0.11), 1.14, z), 0.04);
  }
  for (let i = 0; i < 8; i++) {
    b.color(...(i % 2 ? [0.85, 0.85, 0.85] : [0.8, 0.06, 0.05])).data(2);
    face(b, -hw + i * s.wid / 8, -hw + (i + 1) * s.wid / 8, 1.12, 1.22, s.len / 2 + 0.006);
  }
  b.color(...RED).data(0).emis(0.8);
  for (const side of [-1, 1]) b.box(side * (hw - 0.12), 3.74, s.len / 2 + 0.006, 0.14, 0.06, 0.02);
  b.emis(0);
  if (!detail) return;
  b.color(...METAL).data(0);
  for (const x of [-hw + 0.03, 0, hw - 0.03]) trim(b, V3(x, 1.12, s.len / 2 + 0.01), V3(x, 3.77, s.len / 2 + 0.01), 0.027);
  for (const side of [-1, 1]) {
    for (const y of [1.42, 2.3, 3.4]) b.box(side * (hw - 0.075), y, s.len / 2 + 0.018, 0.12, 0.09, 0.035);
    for (const x of [side * 0.27, side * 0.81]) {
      trim(b, V3(x, 1.3, s.len / 2 + 0.025), V3(x, 3.57, s.len / 2 + 0.025), 0.028);
      b.box(x + side * 0.045, 1.57, s.len / 2 + 0.033, 0.13, 0.035, 0.035);
    }
    for (const y of [1.13, 3.77]) trim(b, V3(side * (hw + 0.005), y, z0), V3(side * (hw + 0.005), y, z1), 0.035);
    for (let i = 0; i < 10; i++) {
      b.color(...(i % 2 ? [0.85, 0.85, 0.85] : [0.8, 0.06, 0.05])).data(2);
      b.box(side * (hw + 0.006), 1.2, z0 + (i + 0.5) * (z1 - z0) / 10, 0.015, 0.065, (z1 - z0) / 10 - 0.01);
    }
    b.color(...METAL).data(0);
  }
}

export function buildVehicle(kind, paint = PAINTS[0], { variant = 0, detail = true } = {}) {
  const s = SPECS[kind];
  if (!s) throw new RangeError(`Unknown vehicle kind: ${kind}`);
  variant = Number.isFinite(variant) ? ((Math.trunc(variant) % 3) + 3) % 3 : 0;
  const b = new GeoBuilder(), heavy = kind === 'truck' || kind === 'bus';
  loftBody(b, s, paint, detail);
  b.color(...RUBBER).data(3).emis(0).box(0, s.wheelR + 0.035, 0, s.wid * 0.42, 0.16, s.len * 0.86);
  if (kind === 'pickup') addPickupBed(b, s, paint, detail, variant);
  if (kind === 'truck') addTruck(b, s, detail, variant);
  if (kind === 'bus') addBus(b, s, detail, variant);
  if (kind === 'wagon' || kind === 'suv') addRoofRails(b, s, variant, detail);
  addEndGlass(b, s, detail);
  addMirrors(b, s, paint, detail, heavy);
  addWheels(b, s, variant, detail, kind === 'truck');
  addLights(b, s, kind, variant, detail, paint);
  if (detail) {
    addArches(b, s, kind, paint);
    addDoors(b, s, kind);
  }
  return b.build();
}
