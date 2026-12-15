import * as THREE from 'three';
import { CAR } from '../config.js';
import { worldMaterial, PLACE_MODEL } from '../world/materials.js';

// 无人机视角：车顶上空的一台跟拍相机，加一份完整的车身外景模型。
// 驾驶位看到的外壳（exterior.js）只留了从车窗里看得见的那几条三角形，这里画的是整车——
// 车漆、饰条、车灯、车窗、车轮，外加一块贴地的假阴影（外景没有实时阴影，车底没有它就像浮在路上）。
// 模型和阴影都放在图层 2：只有主相机看得见，后视镜和路面倒影里没有自车。

const EXTERIOR_NODE = /^(Body|Door|Wheel|handle|Rod)/;
// 材质名 → 表面参数。颜色照搬车模；车窗和镜片换成深色镜面（这个视角不画车内）
const SURFACES = {
  body: { paint: 1, gloss: 1, shin: 420 },
  black_matt: { gloss: 0.1, shin: 30 },
  black_shiny: { gloss: 0.9, shin: 300 },
  chrome_d: { gloss: 0.85, shin: 260 },
  chrome: { gloss: 0.9, shin: 320 },
  silver: { gloss: 0.7, shin: 180 },
  white: { gloss: 0.2, shin: 40, retro: 0.5 }, // 车牌
  Tire: { gloss: 0.08, shin: 30 },
  rims: { gloss: 0.6, shin: 160 },
  brakedisk: { gloss: 0.5, shin: 120 },
  Mirror: { color: [0.05, 0.055, 0.06], gloss: 1, shin: 700 },
  d_glass: { color: [0.012, 0.014, 0.016], gloss: 1, shin: 600 },
  vd_glass: { color: [0.01, 0.012, 0.014], gloss: 1, shin: 600 },
};
const HEAD_EMISSIVE = 3.2;
const TAIL_EMISSIVE = 1.3;
const BRAKE_EMISSIVE = 6.0;

const _v = new THREE.Vector3();
const toColor = (c) => (c.isColor ? c.clone() : new THREE.Color(...c));

function surfaceMaterial({ color, paint = 0, gloss, shin, retro = 0, map = null, emissive = 0 }) {
  return worldMaterial({
    place: `${PLACE_MODEL} vLp = position;`,
    vertPars: 'varying vec3 vLp;',
    fragPars: 'varying vec3 vLp; uniform vec3 uColor; uniform vec4 uSurf; uniform float uEmis; uniform float uUseMap; uniform sampler2D tMap;',
    uniforms: {
      uColor: { value: toColor(color) },
      uSurf: { value: new THREE.Vector4(gloss, shin, retro, paint) },
      uEmis: { value: emissive },
      uUseMap: { value: map ? 1 : 0 },
      tMap: { value: map },
    },
    surface: /* glsl */ `
      albedo = uColor;
      gloss = uSurf.x;
      shin = uSurf.y;
      retro = uSurf.z;
      if (uSurf.w > 0.5) {
        // 车漆上密密的小水珠：用噪声扰动法线，路灯扫过时会闪
        vec2 bn = texture2D(tNoise, vLp.xz * 5.0).rg - 0.5;
        vec2 bn2 = texture2D(tNoise, vLp.xz * 1.3 + 0.4).rg - 0.5;
        N = normalize(N + vec3(bn.x + bn2.x * 0.5, 0.0, bn.y + bn2.y * 0.5) * 0.22 * uRain);
      }
      if (uUseMap > 0.5) {
        // 车灯：贴图里红色是尾灯、白色是大灯、橙色是转向灯，亮的部分直接发光
        vec3 t = texture2D(tMap, vUv).rgb;
        albedo = t * 0.35;
        emissive = t * uEmis;
      }
    `,
  });
}

export function createDroneExterior(model) {
  const group = new THREE.Group();
  group.name = 'drone-exterior';
  const materials = new Map();
  const materialFor = (name, src) => {
    if (!materials.has(name)) {
      const spec = SURFACES[name];
      materials.set(name, surfaceMaterial({ ...spec, color: spec.color ?? src.color }));
    }
    return materials.get(name);
  };
  const addMesh = (geometry, material, parent = group) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.layers.set(2);
    parent.add(mesh);
    return mesh;
  };

  // ---- 车身：车漆、饰条、底盘、车灯
  const tail = [];
  for (const part of model.body) {
    if (!EXTERIOR_NODE.test(part.node)) continue;
    if (part.name === 'Light') {
      part.geometry.computeBoundingBox();
      const front = part.geometry.boundingBox.getCenter(_v).z < 0;
      const material = surfaceMaterial({
        color: part.material.color, gloss: 0.9, shin: 200, map: part.material.map,
        emissive: front ? HEAD_EMISSIVE : TAIL_EMISSIVE,
      });
      addMesh(part.geometry, material);
      if (!front) tail.push(material);
      continue;
    }
    if (!SURFACES[part.name]) continue; // 内饰和灯罩：这个视角不画
    addMesh(part.geometry, materialFor(part.name, part.material));
  }

  // ---- 车窗（车模里单独分出来的那几块）
  for (const { geometry } of model.glass) addMesh(geometry, materialFor('d_glass'));

  // ---- 车轮：同轴的零件跟着转，偏心的（卡钳之类）只跟着前轮转向
  const wheels = [];
  const axles = new Map();
  for (const part of model.roadWheels) {
    const key = part.node.match(/^Wheel(Fr|Rear)(Left|Right)/)?.[0];
    if (!key) continue;
    if (!axles.has(key)) axles.set(key, []);
    axles.get(key).push(part);
  }
  for (const [key, parts] of axles) {
    const tire = parts.find((p) => p.name === 'Tire');
    if (!tire) continue;
    tire.geometry.computeBoundingBox();
    const center = tire.geometry.boundingBox.getCenter(new THREE.Vector3());
    const radius = (tire.geometry.boundingBox.max.y - tire.geometry.boundingBox.min.y) / 2;
    const steer = new THREE.Group();
    steer.position.copy(center);
    const spin = new THREE.Group();
    steer.add(spin);
    group.add(steer);
    for (const part of parts) {
      if (!SURFACES[part.name]) continue;
      part.geometry.computeBoundingBox();
      const c = part.geometry.boundingBox.getCenter(_v);
      const concentric = Math.hypot(c.y - center.y, c.z - center.z) < 0.08;
      part.geometry.translate(-center.x, -center.y, -center.z);
      addMesh(part.geometry, materialFor(part.name, part.material), concentric ? spin : steer);
    }
    wheels.push({ steer, spin, radius, front: key.startsWith('WheelFr') });
  }

  // ---- 车底的假阴影：圆角矩形，中间实、四周虚
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(CAR.WID + 1.1, CAR.LEN + 1.1).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vec2 q = abs(vUv - 0.5) * 2.0;
          vec2 d = smoothstep(1.0, 0.45, q);
          gl_FragColor = vec4(0.0, 0.0, 0.0, 0.5 * d.x * d.y);
        }
      `,
      transparent: true,
      depthWrite: false,
    }),
  );
  shadow.frustumCulled = false;
  shadow.layers.set(2);
  shadow.renderOrder = 1;

  return {
    group,
    shadow,
    setVisible(on) {
      group.visible = on;
      shadow.visible = on;
    },
    update(dt, vehicle) {
      for (const w of wheels) {
        w.spin.rotation.x = (w.spin.rotation.x - (vehicle.speed * dt) / w.radius) % (Math.PI * 2);
        if (w.front) w.steer.rotation.y = vehicle.steer;
      }
      shadow.position.set(vehicle.x, 0.03, vehicle.z);
      shadow.rotation.y = vehicle.yaw;
    },
    setBrake(on) {
      for (const m of tail) m.uniforms.uEmis.value = on ? BRAKE_EMISSIVE : TAIL_EMISSIVE;
    },
  };
}

// 跟拍相机：从车顶升起，悬在车后上方；航向慢慢跟上车头，过弯时像真无人机一样甩到车尾后面。
// 只用航向、高度这些标量做平滑，所以浮动原点把世界挪走时不会跳。
export class DroneCamera {
  constructor(camera, input) {
    this.camera = camera;
    this.input = input;
    this.active = false;
    this.lift = 0; // 起飞进度 0..1
    this.yaw = 0;
    this.orbit = 0; // 鼠标带来的环绕角
    this.climb = 0; // 鼠标带来的高度偏移
    this.look0 = { x: 0, y: 0 };
    this.time = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  setActive(on, yaw) {
    if (on === this.active) return;
    this.active = on;
    if (!on) return;
    this.lift = 0;
    this.yaw = yaw;
    this.orbit = 0;
    this.climb = 0;
    // 以按下时的鼠标位置为基准，进来时镜头在车后正中
    this.look0.x = this.input.look.x;
    this.look0.y = this.input.look.y;
  }

  update(dt, vehicle) {
    if (!this.active) return;
    this.time += dt;
    this.lift = Math.min(1, this.lift + dt / 1.9);
    const k = THREE.MathUtils.smootherstep(this.lift, 0, 1);
    // 鼠标移出窗口时 Input 会把 look 清零：以它为新的基准，镜头回到车后正中，而不是被甩到一边
    if (this.input.pointerOut) this.look0.x = this.look0.y = 0;
    let d = vehicle.yaw - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * (1 - Math.exp(-dt / 0.5));
    const ease = 1 - Math.exp(-dt / 0.3);
    const ox = THREE.MathUtils.clamp((this.input.look.x - this.look0.x) * 2.0, -2.1, 2.1);
    const oy = THREE.MathUtils.clamp(this.input.look.y - this.look0.y, -1, 1) * 2.6;
    this.orbit += (ox - this.orbit) * ease;
    this.climb += (oy - this.climb) * ease;

    const yaw = this.yaw + this.orbit;
    const back = 2.2 + (6.5 - 2.2) * k;
    const height = 2.7 + (6.5 - 2.7) * k + this.climb;
    const bob = this.reducedMotion ? 0 : Math.sin(this.time * 0.8) * 0.07 + Math.sin(this.time * 0.47 + 1.3) * 0.05;
    const sway = this.reducedMotion ? 0 : Math.sin(this.time * 0.31) * 0.12;
    const s = Math.sin(yaw);
    const c = Math.cos(yaw);
    this.camera.position.set(vehicle.x + s * back + c * sway, Math.max(1.2, height + bob), vehicle.z + c * back - s * sway);
    this.camera.lookAt(vehicle.x - s * 0.8, 0.9, vehicle.z - c * 0.8);
    this.camera.updateMatrixWorld();
  }
}
