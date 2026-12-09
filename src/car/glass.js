import * as THREE from 'three';
import { GLASS, WIPERS, WINDOW } from '../config.js';
import { G } from '../core/globals.js';

// 车窗上的雨。玻璃是真实的 3D 网格（取自车模），水珠固定在「玻璃坐标」里，所以转头时水珠是贴在玻璃上的。
// 做法：外景先渲染成一张图（tScene），玻璃网格按屏幕坐标去采这张图——
//   · 水珠 = 一个小透镜：把采样点往反方向推很远，于是每颗水珠里都有一幅缩小、上下颠倒的外景
//   · 水膜 = 模糊：在清晰图和两级模糊图之间插值
//   · 雨刮 = 时间函数：解析地算出每个像素「距上次被刮过了几秒」，只显示这之后才落下的水珠

const clamp01 = (v) => Math.min(1, Math.max(0, v));
// 电动车窗「各高度上次被密封条刮过的时刻」分成多少段记录（段与段之间线性插值）
export const SEAL_N = 48;
const SNOW_HISTORY_N = 16;

function snowClockUniforms() {
  const clock = new THREE.Vector2(-1, 0);
  const falls = Array.from({ length: SNOW_HISTORY_N }, () => new THREE.Vector2(-1e4, -1e4));
  let previousTime = null;
  let previousSnow = 0;
  let origin = 0;
  let falling = false;
  return {
    uniforms: { uSnowClock: { value: clock }, uSnowFalls: { value: falls } },
    update() {
      const now = G.uTime.value;
      const snow = G.uSnowTime.value;
      if (now === previousTime && snow === previousSnow) return;
      if (previousTime === null || now < previousTime || snow < previousSnow) {
        origin = now - snow;
        previousSnow = 0;
        previousTime = now - snow;
        falling = false;
        clock.x = -1;
        for (const interval of falls) interval.set(-1e4, -1e4);
      }
      const delta = Math.max(0, snow - previousSnow);
      const elapsed = now - origin;
      clock.y = elapsed;
      if (delta > 0) {
        // 保存实际降雪时段，停雪后仍用真实秒数融化、判断刮刷，不让旧雪重新出现。
        if (!falling || delta < now - previousTime - 1e-4) {
          for (let i = SNOW_HISTORY_N - 1; i > 0; i--) falls[i].copy(falls[i - 1]);
          falls[0].set(Math.max(0, elapsed - delta), elapsed);
        } else falls[0].y = elapsed;
        clock.x = elapsed;
      }
      falling = delta > 0;
      previousTime = now;
      previousSnow = snow;
    },
  };
}

// 前挡曲面（对车模风挡的拟合）：玻璃坐标 (gx, gy) → 车体局部坐标
export function glassPoint(gx, gy, out = new THREE.Vector3()) {
  const t = gy / GLASS.H;
  const y = GLASS.Y0 + GLASS.DY * t + GLASS.BULGE * Math.sin(Math.PI * clamp01(t));
  const z = GLASS.Z0 + GLASS.DZ * t + GLASS.SWEEP * (gx / GLASS.W0) ** 2;
  return out.set(gx, y, z);
}

// 反过来：风挡上的一个点 → 玻璃坐标。先扣掉两侧的后掠，再投影到中线的斜面方向上
function windshieldCoords(x, y, z) {
  const zc = z - GLASS.SWEEP * (x / GLASS.W0) ** 2;
  const t = ((y - GLASS.Y0) * GLASS.DY + (zc - GLASS.Z0) * GLASS.DZ) / (GLASS.DY ** 2 + GLASS.DZ ** 2);
  return [x, t * GLASS.H];
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
// 朝车外的法线
export function glassNormal(gx, gy, out = new THREE.Vector3()) {
  glassPoint(gx + 0.01, gy, _a).sub(glassPoint(gx - 0.01, gy, _b));
  const du = _a.clone();
  glassPoint(gx, gy + 0.01, _a).sub(glassPoint(gx, gy - 0.01, _b));
  return out.crossVectors(_a, du).normalize();
}

// 按车模部件把玻璃网格（车体局部坐标）分成 前 / 左 / 右 / 后 四组，
// 并给每个顶点算出玻璃坐标 aG：x 永远指向「从车内看」的屏幕右侧，y 沿玻璃向上，单位米。
// 左前门玻璃的顶点另有 aWin = 1（能升降），它沿玻璃斜面向下的方向记在 left.userData.down。
export function createGlassGeometries(source) {
  const groups = { front: [], left: [], right: [], rear: [] };
  const movable = { front: [], left: [], right: [], rear: [] };
  const nSum = { front: new THREE.Vector3(), left: new THREE.Vector3(), right: new THREE.Vector3(), rear: new THREE.Vector3() };
  const n = new THREE.Vector3();
  for (const part of source) {
    const pos = part.geometry.attributes.position;
    const index = part.geometry.index;
    const triCount = (index ? index.count : pos.count) / 3;
    for (let i = 0; i < triCount; i++) {
      const ia = index ? index.getX(i * 3) : i * 3;
      const ib = index ? index.getX(i * 3 + 1) : i * 3 + 1;
      const ic = index ? index.getX(i * 3 + 2) : i * 3 + 2;
      _a.fromBufferAttribute(pos, ia);
      _b.fromBufferAttribute(pos, ib);
      _c.fromBufferAttribute(pos, ic);
      n.subVectors(_b, _a).cross(_c.clone().sub(_a));
      if (n.lengthSq() < 1e-24) continue;
      // 倒角法线会偏向前后方，归属必须跟随整块玻璃；仅共用网格的后三角窗按左右拆分。
      const key = part.side === 'side' ? (_a.x + _b.x + _c.x < 0 ? 'left' : 'right') : part.side;
      groups[key].push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, _c.x, _c.y, _c.z);
      const win = part.movable ? 1 : 0;
      movable[key].push(win, win, win);
      if (n.y < 0) n.negate(); // 车窗都朝上倾，统一成朝外的那一面
      nSum[key].add(n);
    }
  }

  const out = {};
  for (const key of Object.keys(groups)) {
    const p = groups[key];
    const g = new Float32Array((p.length / 3) * 2);
    const win = new Float32Array(movable[key]);
    // 沿玻璃向上的距离 = 高度差 / 玻璃的倾斜程度
    const ny = nSum[key].normalize().y;
    const rise = Math.sqrt(Math.max(1 - ny * ny, 1e-4));
    let yMin = Infinity;
    for (let i = 1; i < p.length; i += 3) yMin = Math.min(yMin, p[i]);
    for (let i = 0, j = 0; i < p.length; i += 3, j += 2) {
      const x = p[i];
      const y = p[i + 1];
      const z = p[i + 2];
      if (key === 'front') {
        const w = windshieldCoords(x, y, z);
        g[j] = w[0];
        g[j + 1] = w[1];
      } else {
        g[j] = key === 'left' ? -z : key === 'right' ? z : -x;
        g[j + 1] = (y - yMin) / rise;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute('aG', new THREE.BufferAttribute(g, 2));
    geo.setAttribute('aWin', new THREE.BufferAttribute(win, 1));
    // 玻璃面内、指向正下方的那个方向：沿它移动 d 米，玻璃坐标 gy 正好减少 d
    geo.userData.down = nSum[key].clone().multiplyScalar(ny).sub(new THREE.Vector3(0, 1, 0)).normalize();
    out[key] = geo;
  }
  return out;
}

export function applyGlassCaustics(material, uniforms) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      uniform mat4 uCabinInverse;
      varying vec3 vCausticPosition;
    `).replace('#include <project_vertex>', `
      #include <project_vertex>
      vCausticPosition = (uCabinInverse * modelMatrix * vec4(transformed, 1.0)).xyz;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', /* glsl */ `
      #include <common>
      uniform float uDesert;
      uniform vec3 uCausticLocal;
      uniform vec3 uCausticDir;
      varying vec3 vCausticPosition;

      float glassCaustic() {
        if (uDesert < 0.5 || uCausticLocal.z > -0.1) return 0.0;
        vec3 p = vCausticPosition;
        vec3 n = vec3(0.0, -${GLASS.DZ.toFixed(4)}, ${GLASS.DY.toFixed(4)});
        vec3 base = vec3(0.0, ${GLASS.Y0.toFixed(4)}, ${GLASS.Z0.toFixed(4)});
        float incidence = dot(uCausticLocal, n);
        if (incidence > -0.08) return 0.0;
        float ray = dot(base - p, n) / incidence;
        for (int j = 0; j < 2; j++) {
          vec3 hit = p + uCausticLocal * ray;
          float sweep = ${GLASS.SWEEP.toFixed(4)} * pow(hit.x / ${GLASS.W0.toFixed(4)}, 2.0);
          float curve = dot(hit - base, n) - ${GLASS.DY.toFixed(4)} * sweep;
          float slope = dot(uCausticLocal, n) - ${GLASS.DY.toFixed(4)} * 2.0 * ${GLASS.SWEEP.toFixed(4)} * hit.x * uCausticLocal.x / ${(GLASS.W0 ** 2).toFixed(4)};
          ray -= curve / slope;
        }
        if (ray <= 0.0 || ray > 3.0) return 0.0;
        vec3 hit = p + uCausticLocal * ray;
        float t = (hit.y - ${GLASS.Y0.toFixed(4)}) / ${GLASS.DY.toFixed(4)};
        float width = mix(${GLASS.W0.toFixed(4)}, ${GLASS.W1.toFixed(4)}, clamp(t, 0.0, 1.0));
        vec2 uv = vec2(hit.x / width, t);
        float aperture = smoothstep(0.0, 0.025, t) * (1.0 - smoothstep(0.96, 1.0, t));
        aperture *= 1.0 - smoothstep(0.93, 1.0, abs(uv.x));
        float bend = uv.y + 0.12 * uv.x * uv.x;
        float phase = bend * 23.0 + 1.1 * sin(uv.x * 4.5) + 0.35 * sin(uv.x * 11.0);
        float footprint = max(fwidth(phase), 0.015);
        float fold = abs(sin(phase));
        float ribbon = 1.0 - smoothstep(0.035, 0.14 + footprint, fold);
        float edge = exp(-pow((bend - 0.075) / (0.018 + fwidth(bend)), 2.0));
        float focus = (ribbon * 5.5 + edge * 3.2) * (1.0 - smoothstep(0.35, 1.2, footprint));
        return focus * aperture;
      }
    `);
    // 折射聚光使用独立的窗框阴影，不能沿用贴地夕光的遮挡。
    const lights = THREE.ShaderChunk.lights_fragment_begin.replace(
      'getDirectionalLightInfo( directionalLight, directLight );',
      `getDirectionalLightInfo( directionalLight, directLight );
       if (uDesert > 0.5 && dot(directLight.direction, normalize(mat3(viewMatrix) * uCausticDir)) > 0.999) directLight.color *= glassCaustic();`,
    );
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', lights);
  };
  material.customProgramCacheKey = () => 'glass-caustics';
}

const FRAG = /* glsl */ `
#define SEAL_N ${SEAL_N}
#define SEAL_H ${WINDOW.TRAVEL.toFixed(4)}
uniform sampler2D tScene;
uniform sampler2D tBlurA;
uniform sampler2D tBlurB;
uniform sampler2D tNoise;
uniform vec2 uRes;
uniform float uTime;
uniform float uRain;
uniform float uDesert;
uniform float uMeili;
uniform float uSnow;
uniform float uSnowCover;
uniform float uSnowTime;
uniform vec2 uSnowClock;
uniform vec2 uSnowFalls[${SNOW_HISTORY_N}];
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec4 uSlideA;     // 滑动水珠层 A：方向.xy、累计相位、权重
uniform vec4 uSlideB;
uniform vec2 uSlideSign;  // 两层当前的运动方向（决定水痕拖在哪一侧）
uniform vec3 uWipe;       // 当前刮刷周期已过时间、单次刮刷时长、与上一周期的间隔
uniform float uHasWipers;
uniform vec4 uWpA;        // 雨刮轴心.xy、刮片内外半径
uniform vec4 uWpB;
uniform vec4 uWpAng;      // 两支雨刮的起止角
uniform float uEdgeFlow;  // 刮片外沿水埂上的水受到的向下的力（负数是被气流顶着往上，见 dropsim.js 的 edgeFlow）
uniform vec3 uTint;
uniform float uLens;
uniform float uWet;       // 水膜厚度系数：前挡 1，侧窗薄一些
uniform vec3 uSkyAmb;
uniform float uFlash;
uniform float uSim;        // 是否有水珠模拟（dropsim.js）
uniform sampler2D tDrops;  // 模拟出来的大水珠：xy = 水珠内归一化位置 × 遮罩，a = 遮罩
uniform sampler2D tClean;  // 最近一次被滑过的水珠「洗干净」的时刻
uniform vec4 uSimRect;     // 模拟覆盖的玻璃坐标范围：x0, y0, 1/宽, 1/高
uniform vec4 uWin;         // 电动车窗：下降方向.xyz（车体坐标）、已降下的距离
uniform vec2 uSill;        // 门槛密封条：gy = x + y·gx
uniform float uSeal[SEAL_N]; // 玻璃上各高度（0 ~ SEAL_H）最近一次经过密封条的时刻
uniform float uHasHud;     // 前挡 HUD（hud.js）：投在玻璃内表面上的角色画面
uniform sampler2D tHud;    // 预乘 alpha
uniform vec4 uHudRect;     // HUD 占的玻璃坐标范围：x0, y0, 1/宽, 1/高
uniform float uHud;        // HUD 亮度（0 = 关）
varying vec2 vG;
varying float vWin;
varying vec3 vGlassWorld;

float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash21(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec2 hash22(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.xx + p3.yz) * p3.zy); }

// 雨刮。返回该点距上次被刮过的秒数，另外给出刮片带来的两样东西：
//   bead  = 被刮片聚拢起来的水（刮片前面推着走的水脊、刮片外端甩在玻璃上的弧形水线），
//           格式和水珠一样：xy 是归一化的表面坡度方向，z 是遮罩
//   smear = 刚刮过的地方残留的极薄条纹造成的折射偏移（沿刮片扫过的弧线方向排列，零点几秒就流平）
//   arc   = bead 是外端甩出的那条弧形水线（它留在玻璃上，会被另一支刮片刮走）时为 1
float wipeSince(vec2 g, vec4 wp, vec2 ang, out vec3 bead, out vec2 smear, out float arc) {
  bead = vec3(0.0);
  smear = vec2(0.0);
  arc = 0.0;
  vec2 d = g - wp.xy;
  float r = length(d);
  float f = (atan(d.y, d.x) - ang.x) / (ang.y - ang.x);
  if (r < wp.z || r > wp.w || f < 0.0 || f > 1.0) return 1e4;
  float D = uWipe.y;
  float tau = uWipe.x;
  // 刮片角度随时间走 (1-cos)/2：上行经过 f 的时刻 tu，回程经过的时刻 td
  float tu = D * acos(clamp(1.0 - 2.0 * f, -1.0, 1.0)) / 6.2831853;
  float td = D - tu;
  float s;
  if (tau >= td) s = tau - td;
  else if (tau >= tu) s = tau - tu;
  else s = tau + uWipe.z - td;
  s = max(s, 0.0);

  vec2 er = d / r;                 // 径向（沿刮片）
  vec2 et = vec2(-er.y, er.x);     // 切向（刮片前进 / 后退的方向）

  // ---- 水脊：刮片前面推着一道圆鼓鼓的水，粗细沿刮片不均匀，还在不停地抖
  if (tau < D) {
    float a = 0.5 - 0.5 * cos(6.2831853 * tau / D);
    float dir = tau < 0.5 * D ? 1.0 : -1.0;
    float ahead = (f - a) * dir * (ang.y - ang.x) * r;
    float w = 0.0105 * (0.75 + 0.45 * sin(r * 61.0 + tau * 9.0) * sin(r * 23.0 - 1.3));
    // 刮片本身有一定宽度：它压着的地方没有水，水脊从它的前缘开始
    float k = (ahead - 0.007) / w;
    if (k > 0.0 && k < 1.0) bead = vec3(et * dir * cos(3.14159 * k) * 0.92, sin(3.14159 * k));
    if (ahead > -0.009 && ahead < 0.007) s = 0.0;
  }

  // ---- 外端水线：刮片甩到最外圈的水留成一条弧，几秒内断成一颗颗水珠再流走
  float e = (wp.w - r) / 0.0055;
  if (e < 1.0 && s < 9.0) {
    float n = 0.5 + 0.5 * sin(f * 131.0 + 4.0 * sin(f * 37.0));
    float keep = smoothstep(s * 0.11, s * 0.11 + 0.12, n);
    float m = sin(3.14159 * e) * keep;
    if (m > bead.z) {
      bead = vec3(-er * cos(3.14159 * e) * 0.9, m);
      arc = 1.0;
    }
  }

  // ---- 刮后的细条纹
  float lines = sin(r * 4100.0 + 3.0 * sin(r * 310.0)) * 0.6 + sin(r * 1730.0 + 1.7) * 0.4;
  smear = er * lines * 0.0045 * exp(-s / 0.4);
  return s;
}

// 刮片在外端停住、掉头时，前面推着的那道水脊被留在了扫过范围的边上：一条贴着边界的水埂，
// 越往刮片外端水越多，几秒内越来越细、断成一串水珠（堆得最多的那些由 dropsim 拽着淌走）。
// st = 距上次掉头过了几秒；返回格式和 bead 一样
vec3 wipeEdge(vec2 g, vec4 wp, vec2 ang, out float st) {
  st = 1e4;
  vec2 d = g - wp.xy;
  float r = length(d);
  if (r < wp.z || r > wp.w) return vec3(0.0);
  float q = (atan(d.y, d.x) - ang.y) * r; // 离扫过范围外沿的距离（米），>0 在外侧
  if (q < 0.0 || q > 0.03) return vec3(0.0);
  float D = uWipe.y;
  st = uWipe.x >= 0.5 * D ? uWipe.x - 0.5 * D : uWipe.x + uWipe.z - 0.5 * D;
  if (st > 7.0) return vec3(0.0);
  // 掉头那一刻和水脊一样粗（接得上），然后水往下淌、水埂慢慢变细
  float w = 0.0105 * (0.75 + 0.45 * sin(r * 61.0 + D * 4.5) * sin(r * 23.0 - 1.3));
  w *= mix(0.75, 1.15, (r - wp.z) / (wp.w - wp.z)) * (1.0 - 0.7 * smoothstep(0.4, 6.0, st));
  // 顺着水埂淌下去的水：一个个鼓包沿边缘往下走（外沿几乎是竖的，往下 = r 变小），
  // 速度和方向跟模拟里水埂上的水珠一致：高速时被气流顶着往上
  float pr = (r + 0.05 * st * clamp(uEdgeFlow, -1.2, 1.2)) / 0.05;
  float lump = exp(-pow((fract(pr) - 0.5) * 4.5, 2.0)) * step(0.45, hash11(floor(pr) + D)) * smoothstep(0.1, 0.6, st);
  w *= 1.0 + 0.7 * lump;
  float k = (q - 0.007) / w;
  if (k <= 0.0 || k >= 1.0) return vec3(0.0);
  // 断成水珠：细的地方先断开，剩下一颗颗越来越稀；往下淌的鼓包要比水埂本身留得久
  float n = 0.5 + 0.5 * sin(r * 260.0 + 5.0 * sin(r * 41.0));
  float keep = max(smoothstep(st * 0.14 - 0.15, st * 0.14, n), lump) * (1.0 - smoothstep(4.5, 7.0, st));
  vec2 er = d / r;
  return vec3(vec2(-er.y, er.x) * cos(3.14159 * k) * 0.92, sin(3.14159 * k) * keep);
}

// 电动车窗。门槛上的密封条就是一根不动的水平刮片：玻璃升降时从它下面穿过，水全被刮掉。
// h = 这一点离玻璃下沿的高度，返回它距上次被刮过的秒数（经过的时刻由 window.js 逐段记录）
float sealSince(float h) {
  float k = clamp(h / SEAL_H, 0.0, 1.0) * float(SEAL_N - 1);
  int i = int(k);
  float t = mix(uSeal[i], uSeal[min(i + 1, SEAL_N - 1)], fract(k));
  return max(uTime - t, 0.0);
}

// 密封条刮过后的竖向水痕。胶条不是处处一样贴紧，漏过去的水拉成一道道竖直的细水线，
// 几秒内断成一串串小水珠、再慢慢干掉；刚刮过的一两秒里整片玻璃还带着极薄的竖纹（smear）。
// 返回格式和水珠一样：(归一化位置.xy × 遮罩, 遮罩)
vec3 sealStreaks(vec2 g, float s, out vec2 smear) {
  float lines = sin(g.x * 3900.0 + 3.0 * sin(g.x * 290.0)) * 0.6 + sin(g.x * 1650.0 + 1.7) * 0.4;
  smear = vec2(lines * 0.004 * exp(-s / 1.5), 0.0);
  float q = g.x / 0.009;
  float col = floor(q);
  float h = hash11(col * 7.31 + 3.0);
  float life = mix(6.0, 16.0, hash11(col * 1.93 + 5.0));
  if (h > 0.4 || s > life) return vec3(0.0);
  // 水线不是笔直的，也时断时续
  float n = sin(g.y * 33.0 + h * 50.0) * 0.6 + sin(g.y * 87.0 + h * 21.0) * 0.4;
  if (n < -0.35 + h) return vec3(0.0);
  float c = (hash11(col * 2.71) - 0.5) * 0.3 + 0.06 * sin(g.y * 21.0 + h * 40.0) + 0.025 * sin(g.y * 67.0 + h * 13.0);
  // 断成水珠：沿线周期性地鼓起和变细，时间越久变细的地方越细，最后只剩一颗颗小珠
  float ph = 6.2831853 * (g.y / 0.0055 + h * 7.0);
  float br = smoothstep(0.5, 5.0, s);
  float w = mix(0.07, 0.15, hash11(col * 5.3 + 1.0)) * mix(1.0, (0.5 + 0.5 * cos(ph)) * 1.5, br);
  w *= 1.0 - smoothstep(life * 0.5, life, s);
  float dx = (fract(q) - 0.5 - c) / max(w, 1e-3);
  float m = smoothstep(1.0, 0.75, abs(dx)) * step(0.004, w);
  return vec3(vec2(dx, -sin(ph) * 0.5 * br) * m, m * 0.9);
}

// 静止水珠。每格最多一颗，寿命到了原地换一颗；只有「出生晚于上次刮刷」的才画出来。
// 为了不露出格子的痕迹：每层的格子转一个不同的角度、水珠大小连续分布（小的多大的少）、
// 轮廓不是正圆（一头大一头小，大水珠被重力拉长）。
// cs = 这一层格子的旋转 (cos, sin)。返回 (水珠内归一化位置.xy × 遮罩, 遮罩)
vec3 dropsLayer(vec2 g, vec2 cs, float cell, float life, float since, float density, float seed) {
  vec2 q = vec2(cs.x * g.x - cs.y * g.y, cs.y * g.x + cs.x * g.y) / cell;
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  float h = hash21(id + seed);
  float tt = uTime / life + h;
  float n = floor(tt);
  float age = (tt - n) * life;
  if (age > since) return vec3(0.0); // 刚刮过的区域绝大多数格子在这里就返回了
  vec2 rnd = hash22(id + n * 17.13 + seed);
  if (rnd.x > density) return vec3(0.0);
  vec2 sh = hash22(id * 1.37 + n * 5.1 + seed) - 0.5;
  float size = rnd.y * rnd.y;                       // 偏向小水珠
  float R = mix(0.07, 0.25, size) * (0.55 + 0.45 * smoothstep(0.0, life * 0.5, age));
  R *= smoothstep(0.0, 0.05, age) * (1.0 + 0.4 * exp(-age * 16.0)); // 砸上来的瞬间略微摊开
  R *= smoothstep(life, life - 0.25, age);
  vec2 c = sh * (0.9 - 3.2 * R);                    // 小水珠在格子里可以挪得更远
  vec2 e = f - c;
  vec2 d = vec2(cs.x * e.x + cs.y * e.y, -cs.y * e.x + cs.x * e.y) / max(R, 1e-4); // 转回玻璃坐标
  d.y *= 1.0 - 0.22 * size;                         // 大水珠被重力拉长
  d *= 1.0 + dot(d, sh) * 0.5 + d.x * d.y * (rnd.x - 0.5) * 0.6; // 不规则的轮廓
  float m = smoothstep(1.0, 0.84, dot(d, d));
  return vec3(d * m, m);
}

// 滑动水珠：按列排布，主水珠沿 sl.xy 方向一顿一顿地走，身后拖一条渐细的水痕和几颗残留小水珠。
// 返回 (透镜偏移.xy, 遮罩, 水痕清除量)
vec4 slideLayer(vec2 g, vec3 sl, float sgn, float since, float rain, float seed) {
  if (since < 0.9) return vec4(0.0); // 水珠至少要攒 0.9 秒才会开始往下淌
  vec2 ey = sl.xy;
  vec2 ex = vec2(ey.y, -ey.x);
  vec2 q = vec2(dot(g, ex), dot(g, ey)) / 0.034;
  const float CH = 5.0;
  float col = floor(q.x);
  float h1 = hash11(col * 3.17 + seed);
  float ph = sl.z * mix(0.55, 1.5, h1) + h1 * 31.0;
  ph += 0.12 * sin(ph * 6.2831853 + h1 * 6.0);
  float yy = q.y / CH - ph;
  float row = floor(yy);
  float fy = yy - row;
  vec2 rnd = hash22(vec2(col, row) + seed);
  if (rnd.x > 0.22 + 0.5 * rain) return vec4(0.0);
  float form = mix(0.9, 3.5, rnd.y);
  float grown = smoothstep(form, form + 0.6, since);
  if (grown <= 0.0) return vec4(0.0);
  float wig = (sin(q.y * 0.9 + h1 * 40.0) * 0.6 + sin(q.y * 2.3 + h1 * 17.0) * 0.4) * 0.22;
  float dx = fract(q.x) - 0.5 - wig;
  float along = (fy - 0.5) * CH;        // 沿运动方向相对主水珠的位置
  float behind = -along * sgn;          // >0 在水珠身后
  float R = mix(0.16, 0.26, rnd.y) * grown;
  vec2 dl = vec2(dx, along * (behind > 0.0 ? 0.55 : 1.0)) / max(R, 1e-4);
  float m = smoothstep(1.0, 0.8, dot(dl, dl));
  float tl = clamp(behind / (CH * 0.5), 0.0, 1.0);
  float tw = R * 0.5 * (1.0 - tl);
  float tm = smoothstep(tw, tw * 0.4, abs(dx)) * step(0.0, behind) * (1.0 - tl) * grown;
  float by = fract(q.y * 1.7 + h1 * 5.0) - 0.5;
  vec2 bd = vec2(dx, by / 1.7) / max(R * 0.38 * (1.0 - tl), 1e-4);
  float bm = smoothstep(1.0, 0.7, dot(bd, bd)) * step(0.0, behind) * step(tl, 0.98);
  vec2 offL = dl * m + bd * bm * (1.0 - m);
  return vec4(ex * offL.x + ey * offL.y, max(m, bm * 0.85), max(tm, m));
}

float snowEnvelope(float age, float life, float since) {
  return smoothstep(0.0, 0.65, age) * (1.0 - smoothstep(life * 0.60, life, age))
    * smoothstep(0.0, 0.12, since - age);
}

float snowBirth(float stamp, float life, float phase) {
  return floor((stamp - phase) / life) * life + phase;
}

float snowEmitted(float birth) {
  if (birth < 0.0 || uSnowTime <= 0.0) return 0.0;
  for (int i = 0; i < ${SNOW_HISTORY_N}; i++) {
    if (birth >= uSnowFalls[i].x && birth <= uSnowFalls[i].y) return 1.0;
  }
  return 0.0;
}

float snowSegment(vec2 p, vec2 a, vec2 b) {
  vec2 v = b - a;
  return length(p - a - v * clamp(dot(p - a, v) / dot(v, v), 0.0, 1.0));
}

float snowCrystal(vec2 p, float seed) {
  float theta = atan(p.y, p.x) + seed * 6.2831853;
  float arm = floor((theta + 0.5235988) / 1.0471976);
  float angle = mod(theta + 0.5235988, 1.0471976) - 0.5235988;
  vec2 q = length(p) * vec2(cos(angle), abs(sin(angle)));
  float tip = 0.84 + 0.16 * hash11(arm + seed * 71.0);
  float width = 0.035 + 0.027 * seed;
  float d = snowSegment(q, vec2(0.0), vec2(tip, 0.0)) - width;
  d = min(d, snowSegment(q, vec2(0.32, 0.0), vec2(0.58, 0.24)) - width * 0.72);
  d = min(d, snowSegment(q, vec2(0.59, 0.0), vec2(0.81, 0.18)) - width * 0.58);
  d = min(d, snowSegment(q, vec2(0.46, 0.13), vec2(0.49, 0.24)) - width * 0.45);
  return min(d, length(p) - 0.17);
}

// 三个错向尺度；晶枝和湿雪团都是玻璃上的漫反射遮挡，不是雨珠透镜。
vec4 snowLayer(vec2 g, vec2 cs, float cell, float life, float seed, float since, float edge, float clustered) {
  vec2 q = vec2(cs.x * g.x - cs.y * g.y, cs.y * g.x + cs.x * g.y) / cell;
  vec2 id = floor(q);
  float footprint = length(fwidth(q));
  float h = hash21(id + seed);
  life *= 0.82 + 0.36 * h + 0.24 * edge;
  float phase = hash21(id * 1.71 + seed) * life;
  float birth = snowBirth(uSnowClock.x, life, phase);
  float age = uSnowClock.y - birth;
  float envelope = snowEnvelope(age, life, since);
  if (envelope <= 0.0 || snowEmitted(birth) < 0.5) return vec4(0.0);
  float event = floor((birth - phase) / life + 0.5);
  vec2 rnd = hash22(id + event * 17.13 + seed);
  vec2 shape = hash22(id * 1.37 + event * 5.1 + seed);
  float cover = clamp(uSnowCover / 0.9, 0.0, 1.0);
  float snow = clamp(uSnow / 0.9, 0.0, 1.0);
  float density = 0.035 + 0.65 * cover + 0.12 * snow + 0.17 * edge * cover;
  float keep = smoothstep(rnd.x - 0.09, rnd.x + 0.09, density);
  float strength = keep * envelope * smoothstep(0.0, 0.10, cover + snow * 0.35);
  if (strength <= 0.0) return vec4(0.0);
  float settle = smoothstep(0.0, 2.8, age);
  float radius = mix(0.13, 0.32, shape.x) * (0.55 + 0.53 * cover + 0.14 * edge * cover);
  radius *= mix(0.48, 1.0, settle) * mix(0.40, 1.0, sqrt(envelope));
  vec2 p = (fract(q) - 0.5 - (shape - 0.5) * 0.34) / max(radius, 0.001);
  float angle = shape.y * 6.2831853;
  p = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * p;
  float aa = min(0.3, footprint / max(radius, 0.001));
  float theta = atan(p.y, p.x);
  float lobes = 0.60 + 0.09 * sin(theta * 3.0 + h * 13.0) + 0.085 * sin(theta * 5.0 - h * 9.0);
  lobes += 0.035 * sin(theta * 11.0 + shape.y * 17.0);
  float clump = length(p * vec2(1.0, 0.87)) - lobes;
  float crystal = snowCrystal(p, shape.x);
  float wet = clustered * (0.55 + 0.45 * shape.y);
  float distance = mix(crystal, min(crystal, clump), wet);
  float feather = 0.025 + 0.06 * wet + aa;
  float solid = 1.0 - smoothstep(-feather, feather, distance);
  float halo = (1.0 - smoothstep(0.03, 0.17 + aa, distance)) * (1.0 - solid);
  halo *= smoothstep(0.08, 0.65, age / life) * strength;
  vec2 boundary = vec2(sin(theta * 3.0 + h * 31.0), cos(theta * 5.0 + h * 17.0));
  return vec4(solid * strength * mix(0.93, 0.86, wet), halo, boundary * halo * 0.00010);
}

vec3 snowOnGlass(vec3 col, vec2 g, vec2 suv, float sealS) {
  float since = sealS;
  float ridge = 0.0;
  if (uHasWipers > 0.5) {
    vec3 b1, b2;
    vec2 m1, m2;
    float a1, a2;
    float s1 = wipeSince(g, uWpA, uWpAng.xy, b1, m1, a1);
    float s2 = wipeSince(g, uWpB, uWpAng.zw, b2, m2, a2);
    since = min(sealS, min(s1, s2));
    float t1, t2;
    vec3 e1 = wipeEdge(g, uWpA, uWpAng.xy, t1);
    vec3 e2 = wipeEdge(g, uWpB, uWpAng.zw, t2);
    if (s2 < t1 || sealS < t1) e1 = vec3(0.0);
    if (s1 < t2 || sealS < t2) e2 = vec3(0.0);
    if (a1 > 0.5 && s2 < s1) b1 = vec3(0.0);
    if (a2 > 0.5 && s1 < s2) b2 = vec3(0.0);
    ridge = max(max(e1.z, e2.z), max(b1.z, b2.z) * 0.65);
    ridge *= smoothstep(0.0, 0.08, sealS);
  }
  float margin = max(g.y, 0.0);
  if (vWin > 0.5) margin = max(g.y - uSill.x - uSill.y * g.x, 0.0);
  if (uHasWipers > 0.5) {
    float width = mix(${GLASS.W0.toFixed(4)}, ${GLASS.W1.toFixed(4)}, clamp(g.y / ${GLASS.H.toFixed(4)}, 0.0, 1.0));
    margin = min(min(g.y, ${GLASS.H.toFixed(4)} - g.y), width - abs(g.x));
  }
  float edge = 1.0 - smoothstep(0.012, 0.080, margin);
  vec4 small = snowLayer(g, vec2(0.955, 0.296), 0.019, 32.0, 113.0, since, edge, 0.15);
  vec4 medium = snowLayer(g + 0.37, vec2(0.454, 0.891), 0.043, 48.0, 137.0, since, edge, 0.45);
  vec4 large = snowLayer(g + 0.71, vec2(-0.416, 0.909), 0.087, 67.0, 159.0, since, edge, 1.0);
  float opacity = 1.0 - (1.0 - small.x) * (1.0 - medium.x) * (1.0 - large.x);
  float slush = ridge * clamp(uSnowCover / 0.9, 0.0, 1.0) * 0.32;
  opacity = min(0.94, max(opacity, slush));
  float halo = min(1.0, small.y + medium.y + large.y);
  vec2 boundary = (small.zw + medium.zw + large.zw) * vec2(uRes.y / uRes.x, 1.0);
  vec3 water = texture2D(tScene, clamp(suv + boundary, vec2(0.001), vec2(0.999))).rgb;
  col = mix(col, water, halo * 0.14 * (1.0 - opacity));
  vec3 env = texture2D(tBlurA, suv).rgb;
  vec3 light = uSkyAmb * vec3(1.65, 1.73, 1.88) + uSunColor * 0.12 + env * 0.17;
  vec3 snowColor = min(light, vec3(1.3)) * vec3(0.91, 0.97, 1.0);
  col = mix(col, snowColor, halo * 0.055 * (1.0 - opacity));
  return mix(col, snowColor, opacity);
}

void main() {
  vec2 g = vG;
  vec2 suv = gl_FragCoord.xy / uRes;

  // ---- 电动车窗：降进车门里的那部分不画；升起来的玻璃刚被密封条从下往上刮过一遍
  float sealS = 1e4;
  if (vWin > 0.5) {
    float h = g.y - uSill.x - uSill.y * g.x;
    if (uWin.w > 0.0 && h < uWin.w) discard;
    sealS = sealSince(h);
  }

  vec3 col;
  if (uDesert > 0.5 || uMeili > 0.5) {
    vec2 grain = texture2D(tNoise, g * 3.5).rg - 0.5;
    vec2 refracted = clamp(suv + grain * 0.00045, vec2(0.001), vec2(0.999));
    col = texture2D(tScene, refracted).rgb;
    vec3 ray = normalize(vGlassWorld - cameraPosition);
    float sunDist = length(ray - uSunDir);
    float glow = exp(-sunDist * sunDist / 0.018);
    float curve = g.y + 0.06 * g.x * g.x;
    float glint = exp(-pow((curve - 0.13) / 0.014, 2.0));
    col += uSunColor * glow * (0.055 + glint * 0.32);
    vec3 ghost = texture2D(tScene, clamp(refracted + vec2(0.0012, 0.002), vec2(0.001), vec2(0.999))).rgb;
    col += max(ghost - vec3(1.0), vec3(0.0)) * 0.025;
    if (uMeili > 0.5 && (uSnow > 0.0001 || uSnowCover > 0.0001)) col = snowOnGlass(col, g, suv, sealS);
  } else {
  float since = sealS;
  vec3 bead = vec3(0.0);
  vec2 smear = vec2(0.0);
  if (uHasWipers > 0.5) {
    vec3 b1;
    vec3 b2;
    vec2 m1;
    vec2 m2;
    float a1;
    float a2;
    float s1 = wipeSince(g, uWpA, uWpAng.xy, b1, m1, a1);
    float s2 = wipeSince(g, uWpB, uWpAng.zw, b2, m2, a2);
    // 外端水线留下之后又被另一支刮片扫过的就没了（主驾那条弧的下半段落在副驾的扫形里）
    if (a1 > 0.5 && s2 < s1) b1 = vec3(0.0);
    if (a2 > 0.5 && s1 < s2) b2 = vec3(0.0);
    since = min(since, min(s1, s2));
    bead = b1.z > b2.z ? b1 : b2;
    smear = s1 < s2 ? m1 : m2;
    // 外沿留下的水埂；留下之后又被另一支刮片扫过的就没了（副驾那支的外沿落在主驾的扫形里）
    float t1;
    float t2;
    vec3 e1 = wipeEdge(g, uWpA, uWpAng.xy, t1);
    vec3 e2 = wipeEdge(g, uWpB, uWpAng.zw, t2);
    if (s2 < t1) e1 = vec3(0.0);
    if (s1 < t2) e2 = vec3(0.0);
    vec3 e = e1.z > e2.z ? e1 : e2;
    if (e.z > bead.z) bead = e;
  }
  float rain = uRain;
  vec4 nf = texture2D(tNoise, g * 7.0);

  // ---- 模拟的大水珠。它们滑过的地方算作「刚洗过」，和雨刮刮过是一回事
  bool sim = false;
  vec4 S = vec4(0.0);
  if (uSim > 0.5) {
    vec2 sg = (g - uSimRect.xy) * uSimRect.zw;
    if (sg.x > 0.0 && sg.x < 1.0 && sg.y > 0.0 && sg.y < 1.0) {
      sim = true;
      S = texture2D(tDrops, sg);
      float ct = texture2D(tClean, sg).r;
      if (ct > 0.0) since = min(since, max(uTime - ct, 0.0));
    }
  }
  // 水珠成片：有的地方密，有的地方稀
  float patchy = 0.5 + 1.0 * nf.b;

  // ---- 由小到大的静止水珠。有模拟时只留细的三层，最大的那些交给模拟
  vec3 acc = vec3(0.0);
  vec3 L = dropsLayer(g, vec2(0.955, 0.296), 0.0034, 2.6, since, (0.22 + 0.6 * rain) * patchy, 11.0);
  acc = mix(acc, L, L.z);
  L = dropsLayer(g + 0.37, vec2(0.454, 0.891), 0.0068, 5.0, since, (0.2 + 0.55 * rain) * patchy, 23.0);
  acc = mix(acc, L, L.z);
  L = dropsLayer(g + 0.71, vec2(-0.416, 0.909), 0.0125, 9.0, since, (0.14 + 0.5 * rain) * patchy, 37.0);
  acc = mix(acc, L, L.z);
  float trail = 0.0;
  if (sim) {
    acc.xy = acc.xy * (1.0 - S.a) + S.xy;
    acc.z = max(acc.z, S.a);
  } else {
  L = dropsLayer(g + 0.13, vec2(-0.857, 0.516), 0.024, 15.0, since, (0.06 + 0.4 * rain) * patchy, 59.0);
  acc = mix(acc, L, L.z);

  // ---- 滑动水珠
  if (uSlideA.w > 0.01) {
    vec4 Sl = slideLayer(g, uSlideA.xyz, uSlideSign.x, since, rain, 51.0);
    float w = Sl.z * uSlideA.w;
    acc.xy = mix(acc.xy, Sl.xy, w);
    acc.z = max(acc.z, w);
    trail = max(trail, Sl.w * uSlideA.w);
  }
  if (uSlideB.w > 0.01) {
    vec4 Sl = slideLayer(g + 0.53, uSlideB.xyz, uSlideSign.y, since, rain, 77.0);
    float w = Sl.z * uSlideB.w;
    acc.xy = mix(acc.xy, Sl.xy, w);
    acc.z = max(acc.z, w);
    trail = max(trail, Sl.w * uSlideB.w);
  }
  }

  // ---- 密封条留下的竖向水痕
  if (sealS < 16.0) {
    vec2 sm;
    vec3 st = sealStreaks(g, sealS, sm);
    acc.xy = mix(acc.xy, st.xy, st.z);
    acc.z = max(acc.z, st.z);
    smear += sm;
  }

  // ---- 雨刮聚拢的水盖在最上面
  acc.xy = mix(acc.xy, bead.xy * bead.z, bead.z);
  acc.z = max(acc.z, bead.z);

  // ---- 水膜：刮过之后几秒内重新糊上；水珠本身和水痕处是清晰的
  float film = rain * smoothstep(0.0, 2.6, since) * uWet;
  float blur = film * (0.5 + 0.4 * nf.b) * (1.0 - 0.85 * trail);
  blur = mix(blur, 0.05, acc.z);
  blur = max(blur, length(smear) * 40.0);

  // ---- 折射。水珠是球冠：越靠边表面越陡，偏移越大，所以边缘一圈窄窄的地方压进了很大一片外景
  float dd = min(dot(acc.xy, acc.xy), 1.0);
  vec2 off = acc.xy * (uLens * 0.8 * inversesqrt(max(1.0 - 0.82 * dd, 0.14)));
  off += (nf.rg - 0.5) * 0.012 * film * (1.0 - acc.z);
  off += smear * (1.0 - acc.z);

  vec2 uv2 = suv - off * vec2(uRes.y / uRes.x, 1.0);
  float b2 = clamp(blur * 2.0, 0.0, 2.0);
  if (b2 < 0.02) col = texture2D(tScene, uv2).rgb;
  else if (b2 < 1.0) col = mix(texture2D(tScene, uv2).rgb, texture2D(tBlurA, uv2).rgb, b2);
  else col = mix(texture2D(tBlurA, uv2).rgb, texture2D(tBlurB, uv2).rgb, b2 - 1.0);

  // ---- 水珠表面的光
  if (acc.z > 0.01) {
    vec2 nd = acc.xy * inversesqrt(dd + 1e-5);
    float rim = acc.z * smoothstep(0.5, 0.97, dd);
    // 边缘很陡，光几乎折不过来：一圈细细的暗边
    col *= 1.0 - 0.6 * rim;
    // 掠射角的菲涅耳反射：边缘映出周围的光（路灯的橙色、车灯的白色）和天空
    float fres = rim * rim;
    vec3 env = texture2D(tBlurB, suv + nd * vec2(uRes.y / uRes.x, 1.0) * 0.12).rgb;
    col += (env * 0.55 + uSkyAmb * (0.25 + 0.35 * nd.y) * (1.0 + uFlash * 10.0)) * fres;
    // 朝天的那一侧有一小点锐利的高光
    float glint = acc.z * smoothstep(0.9, 0.99, dot(nd, vec2(-0.45, 0.89))) * smoothstep(0.25, 0.45, dd) * smoothstep(0.85, 0.6, dd);
    col += (uSkyAmb * (1.0 + uFlash * 10.0) + env * 0.5) * glint * 2.2;
  }

  }
  col *= uTint;

  // ---- HUD：光从玻璃内表面反射进眼睛，不经过外面的水珠、也不被玻璃染色，叠在最上面。
  // 画面覆盖的地方稍微压暗一点外景（否则白天几乎看不见）；外表面再反射一次，在上方留一道很淡的重影
  if (uHasHud > 0.5 && uHud > 0.001) {
    vec2 hu = (g - uHudRect.xy) * uHudRect.zw;
    if (hu.x > 0.0 && hu.x < 1.0 && hu.y > 0.0 && hu.y < 1.04) {
      vec4 h = hu.y < 1.0 ? texture2D(tHud, hu) : vec4(0.0);
      vec4 h2 = hu.y > 0.012 ? texture2D(tHud, hu - vec2(0.0, 0.012)) : vec4(0.0);
      float k = min(uHud, 1.0);
      col = col * (1.0 - 0.45 * h.a * k) + (h.rgb + 0.12 * h2.rgb) * uHud;
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createGlassMaterial({ wipers = false, tint = [0.86, 0.9, 0.88], lens = 0.1, wet = 1 } = {}) {
  const [wa, wb] = WIPERS;
  const snowClock = snowClockUniforms();
  const material = new THREE.ShaderMaterial({
    uniforms: {
      tScene: { value: null },
      tBlurA: { value: null },
      tBlurB: { value: null },
      tNoise: G.tNoise,
      uRes: { value: new THREE.Vector2(1, 1) },
      uTime: G.uTime,
      uRain: G.uRain,
      uDesert: G.uDesert,
      uMeili: G.uMeili,
      uSnow: G.uSnow,
      uSnowCover: G.uSnowCover,
      uSnowTime: G.uSnowTime,
      ...snowClock.uniforms,
      uSunDir: G.uSunDir,
      uSunColor: G.uSunColor,
      uSlideA: { value: new THREE.Vector4(0, -1, 0, 1) },
      uSlideB: { value: new THREE.Vector4(1, 0, 0, 0) },
      uSlideSign: { value: new THREE.Vector2(1, 1) },
      uWipe: { value: new THREE.Vector3(1e3, 1.2, 1e3) },
      uHasWipers: { value: wipers ? 1 : 0 },
      uWpA: { value: new THREE.Vector4(wa.pivot[0], wa.pivot[1], wa.rIn, wa.rOut) },
      uWpB: { value: new THREE.Vector4(wb.pivot[0], wb.pivot[1], wb.rIn, wb.rOut) },
      uWpAng: { value: new THREE.Vector4(wa.a0, wa.a1, wb.a0, wb.a1) },
      uEdgeFlow: { value: 1 },
      uTint: { value: new THREE.Color(...tint) },
      uLens: { value: lens },
      uWet: { value: wet },
      uSkyAmb: G.uSkyAmb,
      uFlash: G.uFlash,
      uSim: { value: 0 },
      tDrops: { value: null },
      tClean: { value: null },
      uSimRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      uWin: { value: new THREE.Vector4(0, -1, 0, 0) },
      uSill: { value: new THREE.Vector2(...WINDOW.SILL) },
      uSeal: { value: new Float32Array(SEAL_N).fill(-1e4) },
      uHasHud: { value: 0 },
      tHud: { value: null },
      uHudRect: { value: new THREE.Vector4(0, 0, 1, 1) },
      uHud: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec2 aG;
      attribute float aWin;
      uniform vec4 uWin;
      varying vec2 vG;
      varying float vWin;
      varying vec3 vGlassWorld;
      void main() {
        vG = aG;
        vWin = aWin;
        vec3 p = position + uWin.xyz * (uWin.w * aWin);
        vGlassWorld = (modelMatrix * vec4(p, 1.0)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: FRAG,
    side: THREE.DoubleSide,
  });
  material.onBeforeRender = snowClock.update;
  return material;
}
