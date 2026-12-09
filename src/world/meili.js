import * as THREE from 'three';
import { roadState } from '../core/roadmath.js';
import { shared } from '../core/globals.js';
import { COMMON, LIGHTING } from '../shaders/common.js';
import { GeoBuilder, V3 } from './geo.js';
import { worldMaterial, instancedGeo } from './materials.js';
import {
  MEILI_CHUNK, MEILI_QUALITY, meiliQuality, meiliTerrainStep, meiliPopulation,
  createMeiliTerrainGeometry, createMeiliMassifGeometry,
} from './meili-terrain.js';

const TAU = Math.PI * 2;
const POOL_CAPACITY = Object.freeze({ tree: 1024, bank: 256, post: 256 });
const NOISE = /* glsl */ `
  float meiliNoise(vec2 p) {
    vec2 cell = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(cell), hash21(cell + vec2(1.0, 0.0)), f.x),
      mix(hash21(cell + vec2(0.0, 1.0)), hash21(cell + vec2(1.0)), f.x), f.y);
  }
`;
// These are shared uniforms, but are intentionally not declared in COMMON.
const DAYLIGHT = 'uniform float uSkyDay;';
const DAY_NIGHT = DAYLIGHT + '\nuniform float uSkyNight;';

function finish(builder) {
  const geometry = builder.build();
  geometry.computeBoundingBox();
  return geometry;
}

export function createMeiliConiferGeometry(variant = 0) {
  const b = new GeoBuilder();
  const height = [8.6, 7.1, 10.2][variant % 3];
  const tiers = [6, 5, 7][variant % 3];
  b.data(0).color(0.14, 0.105, 0.085)
    .cyl(V3(0, -0.15, 0), V3(0.08, height, -0.035), 0.17, 0.025, 7, true, true);
  for (let tier = 0; tier < tiers; tier++) {
    const fraction = tier / tiers;
    const y = 0.8 + fraction * (height - 1.3);
    const radius = (1.85 - fraction * 1.45) * (variant === 1 ? 1.07 : 1);
    const phase = tier * 1.87 + variant * 0.72;
    const ring = (r, h, lift) => Array.from({ length: 9 }, (_, j) => {
      const a = j * TAU / 9 + phase;
      const uneven = 0.82 + 0.12 * Math.sin(j * 7.13 + tier * 4.8 + variant);
      return V3(Math.cos(a) * radius * r * uneven + fraction * 0.08,
        y + h + lift * Math.sin(j * 2.73 + tier), Math.sin(a) * radius * r * uneven);
    });
    const lower = ring(1, 0, 0.15);
    const shoulder = ring(0.72, 0.48, 0.09);
    const crown = ring(0.07, 1.8 - fraction * 0.4, 0.025);
    b.data(1).color(0.055 + fraction * 0.025, 0.115 + fraction * 0.025, 0.105 + fraction * 0.025);
    b.grid([lower, shoulder, crown], { closed: true });
    // Broken snow cushions on the upper branch surfaces, with dark needles below.
    b.data(2).color(0.72, 0.83, 0.91);
    for (let j = 0; j < 9; j++) {
      if ((j + tier * 2 + variant) % 4 === 0) continue;
      const next = (j + 1) % 9;
      const outerA = shoulder[j].clone().lerp(lower[j], 0.42); outerA.y += 0.04;
      const outerB = shoulder[next].clone().lerp(lower[next], 0.3); outerB.y += 0.04;
      const innerA = crown[j].clone(); innerA.y += 0.035;
      const innerB = crown[next].clone(); innerB.y += 0.035;
      b.quad(outerA, innerA, innerB, outerB);
    }
  }
  return finish(b);
}

export function createMeiliBankGeometry() {
  const b = new GeoBuilder();
  const rings = [0, 0.16, 0.34, 0.53, 0.72, 0.87, 0.96, 1].map((t) => Array.from({ length: 17 }, (_, j) => {
    const a = j * TAU / 17;
    const shape = 0.78 + 0.12 * Math.sin(a * 3 + 0.4) + 0.06 * Math.sin(a * 7 + 0.9);
    const r = Math.max(0.015, Math.cos(t * Math.PI / 2));
    const bulge = Math.sin(t * Math.PI);
    return V3(Math.cos(a) * r * 2.1 * shape + t * 0.32,
      -0.16 + t * 0.93 + bulge * (0.11 * Math.sin(a * 2 + 0.7) + 0.045 * Math.sin(a * 5 + t * 4)),
      Math.sin(a) * r * 1.1 * shape - t * 0.12);
  }));
  b.color(0.74, 0.84, 0.94).grid(rings, { closed: true });
  b.fan(rings[rings.length - 1], true);
  return finish(b);
}

export function createMeiliPostGeometry() {
  const b = new GeoBuilder();
  b.data(0).color(0.7, 0.75, 0.78).box(0, 0.49, 0, 0.13, 1.12, 0.095);
  b.color(0.036, 0.047, 0.057).box(0, 0.83, 0, 0.139, 0.24, 0.102);
  // Reflective, not self-luminous: there are no road lamps in this valley.
  b.data(1).color(0.96, 0.49, 0.095).box(0, 0.85, 0.055, 0.082, 0.14, 0.014);
  b.color(0.85, 0.91, 0.98).box(0, 0.85, -0.055, 0.082, 0.14, 0.014);
  return finish(b);
}

function valleyMaterial() {
  return worldMaterial({
    place: /* glsl */ `
      wp = (modelMatrix * vec4(position, 1.0)).xyz;
      wp.x += roadX(wp.z);
      wn = normalize(vec3(normal.x, normal.y, normal.z - roadDX(wp.z) * normal.x));
    `,
    fragPars: NOISE + DAYLIGHT,
    surface: /* glsl */ `
      vec2 p = vec2(vWp.x, vWp.z + uOriginZ);
      float drift = meiliNoise(p * vec2(0.047, 0.025));
      float wind = sin(dot(p, vec2(1.7, 0.4)) + drift * 7.0);
      float aa = exp(-length(fwidth(p * vec2(1.7, 0.4))));
      vec4 crust = texture2D(tNoise, p / vec2(1.3, 2.8) + 0.63);
      albedo *= 0.83 + drift * 0.22 + wind * aa * 0.028 + (crust.a - 0.5) * 0.1;
      float grit = hash21(floor(p * 32.0)) - 0.5;
      albedo *= 1.0 + grit * 0.08 * (1.0 - smoothstep(0.025, 0.12, length(fwidth(p))));
      float shoulderEdge = 7.1 + meiliNoise(p * vec2(0.25, 0.07)) * 1.5;
      float gravel = (1.0 - smoothstep(6.0, shoulderEdge, abs(vWp.x - roadX(vWp.z))))
        * smoothstep(0.34, 0.72, meiliNoise(p * vec2(1.8, 0.9)));
      albedo = mix(albedo, vec3(0.21, 0.25, 0.29), gravel * 0.46);
      N = normalize(N + vec3(crust.r - 0.5, 0.0, crust.g - 0.5) * 0.18);
      // Low winter sun is occluded by the valley walls. Cancel only its direct
      // diffuse component; keep shared ambient, headlamps and nighttime lighting.
      emissive -= albedo * uSunColor * max(dot(N, uSunDir), 0.0) * 0.92 * uSkyDay;
      gloss = 0.006;
      shin = 18.0;
    `,
  });
}

function massifMaterial() {
  return worldMaterial({
    vertPars: 'varying vec3 vMeiliLocal;',
    place: /* glsl */ `
      vMeiliLocal = position;
      wp = (modelMatrix * vec4(position, 1.0)).xyz;
      wn = normalize(mat3(modelMatrix) * normal);
    `,
    fragPars: NOISE + DAY_NIGHT + /* glsl */ `
      varying vec3 vMeiliLocal;
      vec2 mountainGrain(vec3 p, vec3 n) {
        vec3 w = pow(abs(n), vec3(3.0));
        w /= w.x + w.y + w.z;
        return texture2D(tNoise, p.yz + vec2(0.27, 0.58)).ba * w.x
          + texture2D(tNoise, p.zx + vec2(0.73, 0.11)).ba * w.y
          + texture2D(tNoise, p.xy + vec2(0.39, 0.81)).ba * w.z;
      }
    `,
    surface: /* glsl */ `
      vec3 p = vMeiliLocal;
      vec3 q = vec3(p.x + p.z * 0.41, p.y + p.x * 0.27 - p.z * 0.21, p.z - p.x * 0.37);
      vec2 fracture = mountainGrain(q * 0.0042, N);
      vec2 grit = mountainGrain((q + vec3(0.0, fracture.x * 43.0, 0.0)) * 0.015, N);
      float layerAxis = dot(p, vec3(0.39, 0.88, -0.24)) + 36.0 * (fracture.x - 0.5);
      float bed = meiliNoise(vec2(layerAxis * 0.033, (p.x + p.z * 0.52) * 0.0085));
      float parting = smoothstep(0.55, 0.82, bed) * smoothstep(0.26, 0.65, fracture.x);
      float cleftAxis = p.x - p.y * 0.26 + p.z * 0.46 + 58.0 * (fracture.y - 0.5);
      float cleft = meiliNoise(vec2(cleftAxis * 0.023, (p.y + p.z * 0.24) * 0.006));
      float steep = 1.0 - smoothstep(0.31, 0.79, N.y);
      float seams = smoothstep(0.50, 0.79, cleft) * steep;
      float nearRidge = smoothstep(-3470.0, -3220.0, p.z) * (1.0 - smoothstep(220.0, 390.0, p.y));
      float snowField = vData + (fracture.x - 0.5) * 0.33 + (fracture.y - 0.5) * 0.25
        + (grit.x - 0.5) * 0.14 - parting * 0.13 - seams * 0.35 - nearRidge * 0.33;
      float snow = smoothstep(0.47, 0.71, snowField);
      float ice = steep * smoothstep(0.46, 0.71, fracture.x);
      vec3 rock = albedo * (0.65 + fracture.y * 0.67 + grit.y * 0.42 - parting * 0.34 - seams * 0.24);
      vec3 powder = mix(vec3(0.82, 0.88, 0.95), vec3(0.49, 0.61, 0.73), ice * 0.48);
      albedo = mix(rock, powder * (0.86 + fracture.y * 0.24), snow);

      float bump = fracture.y * mix(5.8, 2.1, snow) + grit.y * mix(2.3, 1.1, snow)
        - (parting * 2.6 + seams * 5.2) * (1.0 - snow);
      vec3 along = dFdx(p), across = dFdy(p);
      vec3 rx = cross(across, N), ry = cross(N, along);
      float det = dot(along, rx);
      N = normalize(max(abs(det), 0.001) * N - sign(det) * (rx * dFdx(bump) + ry * dFdy(bump)));

      float sunlight = max(dot(N, uSunDir), 0.0);
      float clearSun = smoothstep(0.06, 0.91, vEmis) * (1.0 - nearRidge * 0.96);
      float altitude = smoothstep(112.0, 440.0, p.y + (fracture.x - 0.5) * 75.0);
      float grazing = smoothstep(0.0, 0.34, sunlight);
      float upperFace = smoothstep(530.0, 1500.0, p.y);
      vec3 skyFill = vec3(0.012, 0.035, 0.168) * (0.61 + 0.39 * N.y) * (1.0 - nearRidge * 0.82);
      vec3 dawnTint = mix(vec3(1.19, 1.09, 1.22), vec3(1.16, 1.57, 2.16), upperFace);
      vec3 sunrise = uSunColor * dawnTint * (sunlight + grazing * 0.075);
      vec3 bounce = vec3(0.148, 0.036, 0.007) * grazing * (1.0 - clearSun) * (1.0 - nearRidge);
      vec3 sharedAmbient = mix(uGndAmb, uSkyAmb, N.y * 0.5 + 0.5);
      albedo *= 1.0 - 0.42 * uSkyNight;
      emissive += albedo * (skyFill + (sunrise * clearSun + bounce) * altitude - sharedAmbient - uSunColor * sunlight) * uSkyDay;
      emissive += vec3(0.002, 0.0045, 0.009) * uSkyNight;
      gloss = 0.0;
      shin = 12.0;
    `,
  });
}

function createSummitClouds() {
  const geometry = new THREE.PlaneGeometry(2600, 1000);
  geometry.translate(133, 1590, -4420);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared(), uMeiliCloudSeed: { value: Math.random() * 100 }, uMeiliCloudDetail: { value: 6 } },
    vertexShader: /* glsl */ `
      varying vec2 vCloudUv;
      varying vec3 vWp;
      void main() {
        vCloudUv = uv * 2.0 - 1.0;
        vWp = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      ${LIGHTING}
      ${NOISE}
      ${DAY_NIGHT}
      uniform float uMeiliCloudSeed;
      uniform float uMeiliCloudDetail;
      varying vec2 vCloudUv;
      varying vec3 vWp;
      void main() {
        vec2 p = vCloudUv;
        float time = uTime * 0.002;
        float mass = 0.0;
        float lighting = 0.0;
        for (int i = 0; i < 6; i++) {
          if (float(i) >= uMeiliCloudDetail) break;
          vec2 seed = hash22(vec2(float(i) * 7.13, uMeiliCloudSeed + 0.37));
          vec2 center = vec2(mix(-0.66, 0.66, seed.x), mix(-0.23, 0.5, seed.y));
          if (i == 0) center = vec2(-0.035, 0.035);
          center.x += (meiliNoise(vec2(time + seed.x * 23.0, seed.y * 19.0)) - 0.5) * 0.44;
          center.y += (meiliNoise(vec2(seed.x * 31.0, time * 0.7 + seed.y * 17.0)) - 0.5) * 0.12;
          vec2 size = vec2(0.2 + seed.y * 0.19, 0.12 + seed.x * 0.12);
          vec2 local = (p - center) / size;
          vec2 flow = vec2(time * 0.8, -time * 0.23) + seed * 41.0;
          float folds = meiliNoise(local * 1.8 + flow);
          float detail = meiliNoise(local * 4.1 - flow * 0.6);
          float radius = length(local) + (folds - 0.5) * 0.45;
          float envelope = 1.0 - smoothstep(0.2, 1.0, radius);
          float density = smoothstep(0.24, 0.68, folds * 0.72 + detail * 0.28);
          float presence = 0.22 + 0.78 * meiliNoise(vec2(seed.x * 17.0 + time * 0.6, seed.y * 29.0));
          float cloud = envelope * density * presence * (0.2 + seed.y * 0.13);
          mass += cloud;
          lighting += cloud * (0.45 + 0.55 * folds);
        }
        float fringe = 1.0 - smoothstep(0.76, 0.98, max(abs(p.x), abs(p.y)));
        float veilNoise = meiliNoise(p * vec2(3.7, 7.0) + vec2(time * 0.35, -time * 0.12) + uMeiliCloudSeed);
        float veil = exp(-p.x * p.x * 3.8 - pow((p.y + 0.18) * 4.7, 2.0))
          * smoothstep(0.34, 0.69, veilNoise) * 0.065;
        float alpha = min(0.36, 1.0 - exp(-mass - veil)) * fringe;
        if (alpha < 0.002) discard;
        float light = lighting / max(mass, 0.001);
        float day = clamp(uSkyDay, 0.0, 1.0);
        vec3 dawn = mix(vec3(0.49, 0.6, 0.76), vec3(0.96, 0.8, 0.63), light * 0.72);
        vec3 night = vec3(0.027, 0.041, 0.073) * (0.8 + 0.2 * clamp(uSkyNight, 0.0, 1.0));
        vec3 color = mix(night, dawn, day);
        gl_FragColor = vec4(applyFog(color, vWp), alpha);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'meili-summit-clouds';
  mesh.renderOrder = 5;
  return mesh;
}

function populationMaterial(kind, offset, viewerZ, radius) {
  return worldMaterial({
    uniforms: { uMeiliPopulationOffset: offset, uMeiliViewerZ: viewerZ, uMeiliRadius: radius },
    vertPars: /* glsl */ `
      attribute vec4 aPlant;
      attribute vec2 aShape;
      uniform float uMeiliPopulationOffset;
      uniform float uMeiliViewerZ;
      varying float vMeiliDistance;
    `,
    place: /* glsl */ `
      float iz = aPlant.z + uMeiliPopulationOffset;
      float cs = cos(aShape.x), sn = sin(aShape.x);
      vec3 p = position * aPlant.w;
      vec3 n = normal;
      ${kind === 'bank' ? `
        vec2 bankSeed = vec2(aPlant.x, iz + uOriginZ);
        vec3 stretch = vec3(0.78 + hash21(bankSeed + 2.7) * 0.22,
          0.65 + hash21(bankSeed + 7.1) * 0.45, 0.72 + hash21(bankSeed + 13.4) * 0.28);
        p *= stretch;
        n = normalize(n / stretch);
      ` : ''}
      p.xz = mat2(cs, -sn, sn, cs) * p.xz;
      n.xz = mat2(cs, -sn, sn, cs) * n.xz;
      float z = iz + p.z;
      wp = vec3(roadX(z) + aPlant.x + p.x, aPlant.y + p.y, z);
      wn = normalize(vec3(n.x, n.y, n.z - roadDX(z) * n.x));
      vCol *= aShape.y;
      vMeiliDistance = length(vec2(aPlant.x, iz - uMeiliViewerZ));
    `,
    fragPars: DAYLIGHT + /* glsl */ `
      uniform float uMeiliRadius;
      varying float vMeiliDistance;
    `,
    surface: /* glsl */ `
      float fade = 1.0 - smoothstep(uMeiliRadius * 0.76, uMeiliRadius, vMeiliDistance);
      if (hash21(floor(gl_FragCoord.xy)) >= fade) discard;
      ${kind === 'bank' ? `
        vec2 ground = vec2(vWp.x, vWp.z + uOriginZ);
        vec4 crust = texture2D(tNoise, ground / vec2(1.3, 2.8) + 0.63);
        albedo *= 0.86 + crust.a * 0.22;
        N = normalize(N + vec3(crust.r - 0.5, 0.0, crust.g - 0.5) * 0.18);
      ` : ''}
      emissive -= albedo * uSunColor * max(dot(N, uSunDir), 0.0) * 0.9 * uSkyDay;
      gloss = 0.008;
      shin = 12.0;
      ${kind === 'post' ? 'retro = vData * 0.85;' : ''}
    `,
  });
}

/** Lazy, self-contained THREE.Group. placer is accepted for the common scene API;
 * absolute-coordinate streaming needs no Placer registrations or rebase callbacks. */
export function createMeili(placer) {
  void placer;
  const group = new THREE.Group();
  group.name = 'meili';
  const chunks = new Map();
  const active = [];
  const pools = [];
  const materials = [];
  const viewerZ = { value: 0 }, populationOffset = { value: 0 };
  const treeRadius = { value: 1120 }, bankRadius = { value: 650 }, postRadius = { value: 850 };
  let qualityKey = 'high', quality = meiliQuality(qualityKey);
  let initialized = false, disposed = false, dirty = true;
  let lastCell = NaN, lastOrigin = NaN, populationOrigin = 0;
  let groundMaterial, mountain, mountainQuality, summitClouds;
  const stats = group.userData.meili = {
    initialized: false, quality: qualityKey, chunks: 0, terrainVertices: 0, massifVertices: 0,
    activeVertices: 0, instances: 0, poolCapacity: 0, overflow: 0, geometryDisposals: 0, rebuilds: 0,
  };

  function disposeGeometry(geometry) {
    geometry.dispose();
    stats.geometryDisposals++;
  }

  function addPool(kind, variant, base, material) {
    const capacity = POOL_CAPACITY[kind];
    const geometry = instancedGeo(base, 0);
    // The non-rendered source only supplies attributes; the instance geometry owns
    // their GPU lifetime from here on (no invisible cached source meshes).
    base.dispose();
    const plants = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
      .setUsage(THREE.DynamicDrawUsage);
    const shapes = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2)
      .setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPlant', plants);
    geometry.setAttribute('aShape', shapes);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `meili-${kind}-${variant}`;
    // Instanced positions are authored in the vertex shader, not the base bounds.
    mesh.frustumCulled = false;
    group.add(mesh);
    pools.push({ mesh, plants, shapes, capacity, count: 0 });
    stats.poolCapacity += capacity;
  }

  function initialize() {
    groundMaterial = valleyMaterial();
    const mountainMaterial = massifMaterial();
    const treeMaterial = populationMaterial('tree', populationOffset, viewerZ, treeRadius);
    const bankMaterial = populationMaterial('bank', populationOffset, viewerZ, bankRadius);
    const postMaterial = populationMaterial('post', populationOffset, viewerZ, postRadius);
    materials.push(groundMaterial, mountainMaterial, treeMaterial, bankMaterial, postMaterial);
    mountain = new THREE.Mesh(createMeiliMassifGeometry(qualityKey), mountainMaterial);
    mountain.name = 'meili-massif';
    group.add(mountain);
    summitClouds = createSummitClouds();
    group.add(summitClouds);
    materials.push(summitClouds.material);
    mountainQuality = quality;
    for (let variant = 0; variant < 3; variant++) {
      addPool('tree', variant, createMeiliConiferGeometry(variant), treeMaterial);
    }
    addPool('bank', 0, createMeiliBankGeometry(), bankMaterial);
    addPool('post', 0, createMeiliPostGeometry(), postMaterial);
    initialized = stats.initialized = true;
  }

  function rebuild(absoluteZ, cell) {
    const first = cell - quality.ahead, last = cell + quality.behind;
    for (const [index, chunk] of chunks) {
      if (index >= first && index <= last) continue;
      group.remove(chunk.mesh);
      disposeGeometry(chunk.mesh.geometry);
      chunks.delete(index);
    }
    if (mountainQuality !== quality) {
      disposeGeometry(mountain.geometry);
      mountain.geometry = createMeiliMassifGeometry(qualityKey);
      mountainQuality = quality;
    }
    active.length = 0;
    const populationChunks = Math.ceil(Math.max(quality.radius, postRadius.value) / MEILI_CHUNK) + 1;
    stats.terrainVertices = 0;
    for (let index = first; index <= last; index++) {
      const step = meiliTerrainStep(index - cell, quality);
      let chunk = chunks.get(index);
      if (!chunk) {
        const mesh = new THREE.Mesh(createMeiliTerrainGeometry(index, step), groundMaterial);
        mesh.name = `meili-terrain-${index}`;
        group.add(mesh);
        chunk = { index, mesh, step, population: null };
        chunks.set(index, chunk);
      } else if (chunk.step !== step) {
        disposeGeometry(chunk.mesh.geometry);
        chunk.mesh.geometry = createMeiliTerrainGeometry(index, step);
        chunk.step = step;
        chunk.population = null;
      }
      if (Math.abs(index - cell) <= populationChunks) {
        if (!chunk.population) chunk.population = meiliPopulation(index, step);
      } else chunk.population = null;
      chunk.mesh.position.z = index * MEILI_CHUNK - roadState.originZ;
      active.push(chunk);
      stats.terrainVertices += chunk.mesh.geometry.attributes.position.count;
    }
    treeRadius.value = quality.radius;
    summitClouds.material.uniforms.uMeiliCloudDetail.value = qualityKey === 'low' ? 4 : qualityKey === 'mid' ? 5 : 6;
    populationOrigin = cell * MEILI_CHUNK;
    for (let i = 0; i < pools.length; i++) pools[i].count = 0;
    stats.overflow = 0;
    for (let i = 0; i < active.length; i++) {
      const plants = active[i].population;
      if (!plants) continue;
      for (let j = 0; j < plants.length; j++) {
        const plant = plants[j];
        if (plant.kind === 'tree' && plant.lodSeed > quality.density) continue;
        const radius = plant.kind === 'tree' ? treeRadius.value
          : plant.kind === 'bank' ? bankRadius.value : postRadius.value;
        if (Math.hypot(plant.u, plant.z - absoluteZ) > radius + MEILI_CHUNK) continue;
        const pool = pools[plant.kind === 'tree' ? plant.variant : plant.kind === 'bank' ? 3 : 4];
        if (pool.count === pool.capacity) { stats.overflow++; continue; }
        pool.plants.setXYZW(pool.count, plant.u, plant.y, plant.z - populationOrigin, plant.scale);
        pool.shapes.setXY(pool.count, plant.yaw, plant.tint);
        pool.count++;
      }
    }
    stats.instances = 0;
    for (let i = 0; i < pools.length; i++) {
      const pool = pools[i];
      pool.mesh.geometry.instanceCount = pool.count;
      pool.mesh.visible = pool.count > 0;
      for (const attribute of [pool.plants, pool.shapes]) {
        attribute.clearUpdateRanges();
        if (pool.count) {
          attribute.addUpdateRange(0, pool.count * attribute.itemSize);
          attribute.needsUpdate = true;
        }
      }
      stats.instances += pool.count;
    }
    stats.chunks = active.length;
    stats.massifVertices = mountain.geometry.attributes.position.count;
    stats.activeVertices = stats.terrainVertices + stats.massifVertices;
    stats.quality = qualityKey;
    stats.rebuilds++;
    lastCell = cell;
    lastOrigin = roadState.originZ;
    dirty = false;
  }

  group.setQuality = (key) => {
    if (disposed) return;
    const nextKey = Object.hasOwn(MEILI_QUALITY, key) ? key : 'high';
    if (qualityKey === nextKey) return;
    qualityKey = nextKey;
    quality = meiliQuality(key);
    dirty = true;
  };

  group.update = (dt, vehicle, time) => {
    if (disposed || !group.visible) return;
    if (!initialized) initialize();
    const absoluteZ = vehicle.z + roadState.originZ;
    const cell = Math.floor(absoluteZ / MEILI_CHUNK);
    if (dirty || cell !== lastCell) rebuild(absoluteZ, cell);
    if (lastOrigin !== roadState.originZ) {
      for (let i = 0; i < active.length; i++) {
        const chunk = active[i];
        chunk.mesh.position.z = chunk.index * MEILI_CHUNK - roadState.originZ;
      }
      lastOrigin = roadState.originZ;
    }
    viewerZ.value = vehicle.z;
    populationOffset.value = populationOrigin - roadState.originZ;
    // Fixed x, continuous z: no chunk snapping, texture swimming, or floating-origin
    // discontinuities. This is a real depth-tested mesh in both render passes.
    mountain.position.z = vehicle.z;
    summitClouds.position.z = vehicle.z;
  };

  group.dispose = () => {
    if (disposed) return;
    disposed = true;
    for (let i = 0; i < active.length; i++) disposeGeometry(active[i].mesh.geometry);
    for (let i = 0; i < pools.length; i++) disposeGeometry(pools[i].mesh.geometry);
    if (mountain) disposeGeometry(mountain.geometry);
    if (summitClouds) disposeGeometry(summitClouds.geometry);
    for (let i = 0; i < materials.length; i++) materials[i].dispose();
    chunks.clear();
    active.length = pools.length = materials.length = 0;
    group.clear();
    stats.chunks = stats.terrainVertices = stats.massifVertices = stats.activeVertices = stats.instances = stats.poolCapacity = 0;
  };
  return group;
}
