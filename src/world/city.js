import * as THREE from 'three';
import { roadState } from '../core/roadmath.js';
import { GeoBuilder, V3 } from './geo.js';
import { instancedGeo, worldMaterial } from './materials.js';
import {
  CITY_CHUNK, CITY_COLUMNS, CITY_LOTS_PER_CHUNK, CITY_PLANTS_PER_CHUNK,
  cityDistrict, cityHeight, cityPopulation,
} from './city-terrain.js';

const AHEAD = 10, BEHIND = 4;
const CHUNKS = AHEAD + BEHIND + 1;
const ROAD_SWAY = 115; // Maximum highway centreline displacement, also in culling bounds.
const QUALITY = {
  low: { building: 160, tree: 80, plants: 0.5, shrubs: 0.35, ground: 30 },
  mid: { building: 280, tree: 140, plants: 0.72, shrubs: 0.65, ground: 20 },
  high: { building: 360, tree: 180, plants: 0.9, shrubs: 0.85, ground: 15 },
  ultra: { building: 440, tree: 220, plants: 1, shrubs: 1, ground: 15 },
};

const LOD_SURFACE = /* glsl */ `
  float dither = hash21(floor(gl_FragCoord.xy));
  float nearFade = uCityLod.y > 0.0 ? smoothstep(uCityLod.x, uCityLod.y, vCityDistance) : 1.0;
  float farFade = 1.0 - smoothstep(uCityLod.z, uCityLod.w, vCityDistance);
  if (dither >= farFade || dither < 1.0 - nearFade) discard;
`;

const WINDOWS = /* glsl */ `
  float style = vSeed.y;
  vec2 q = vFacade / mix(vec2(1.9, 3.0), vec2(2.6, 3.6), style);
  vec2 id = floor(q);
  vec2 f = abs(fract(q) - 0.5);
  vec2 wsz = mix(vec2(0.52, 0.42), vec2(0.9, 0.56), style) * 0.5;
  vec2 aa = fwidth(q) * 0.75 + 1e-4;
  float win = (1.0 - smoothstep(wsz.x - aa.x, wsz.x + aa.x, f.x))
            * (1.0 - smoothstep(wsz.y - aa.y, wsz.y + aa.y, f.y));
  float litFrac = mix(0.1, 0.34, vSeed.z);
  float hw = hash21(id + vSeed.x);
  float hfloor = hash21(vec2(id.y, vSeed.x));
  float lit = mix(step(1.0 - litFrac, hw), step(0.55, hfloor) * step(0.25, hw), style);
  vec3 warm = vec3(1.0, 0.66, 0.34);
  vec3 cool = vec3(0.66, 0.82, 1.0);
  float isCool = mix(step(0.8, hash21(id * 1.31 + vSeed.x + 5.0)), step(0.35, hfloor * 1.7 - 0.2), style);
  vec3 wc = mix(warm, cool, isCool);
  float br = 0.12 + 0.9 * pow(hash21(id * 0.77 + vSeed.x + 9.0), 2.0);
  br *= 0.6 + 0.4 * smoothstep(0.0, wsz.y, f.y + 0.1 * hw);
  vec3 em = wc * win * lit * br;
  float litAvg = mix(litFrac, 0.34, style);
  vec3 avg = mix(warm, cool, mix(0.2, 0.55, style)) * litAvg * wsz.x * wsz.y * 4.0 * 0.42;
  em = mix(em, avg, smoothstep(0.35, 0.9, max(aa.x, aa.y)));
  float tone = 0.65 + 0.6 * vSeed.z;
  vec3 wall = mix(vec3(0.19, 0.185, 0.18), vec3(0.11, 0.125, 0.15), style) * tone * vCol;
  wall *= 0.75 + 0.5 * texture2D(tNoise, vec2(vFacade.x * 0.06, vFacade.y * 0.008) + vSeed.x).a;
  albedo = mix(wall, vec3(0.025, 0.032, 0.04), win * vWall);
  emissive = em * vWall * uWindowGlow * 1.7;
  gloss = 0.12 + 0.7 * win * vWall;
`;

function buildingGeometry(office, detail) {
  const b = new GeoBuilder();
  b.data(1).box(0, 0.5, 0, 1, 1, 1);
  b.box(0, 0.045, 0, 1.12, 0.09, 1.12);
  const roof = office ? 0.64 : 0.78;
  const roofHeight = office ? 0.055 : 0.035;
  b.data(0).box(0, 1 + roofHeight / 2, 0, roof, roofHeight, roof);
  if (detail) {
    // Both LODs must retain the same main body, podium and roof silhouette.
    for (const side of [-1, 1]) {
      b.box(side * 0.49, 1.008, 0, 0.02, 0.016, 1);
      b.box(0, 1.008, side * 0.49, 0.96, 0.016, 0.02);
    }
    b.color(0.78, 0.8, 0.82).box(0.36, 1.012, -0.22, 0.14, 0.024, 0.2);
    b.box(-0.36, 1.012, 0.22, 0.14, 0.024, 0.2);
  }
  return b.build();
}

function crown(b, x, y, z, rx, ry, rz, detail) {
  const rows = detail ? 5 : 3, segments = detail ? 9 : 6;
  const rings = Array.from({ length: rows + 1 }, (_, i) => {
    const latitude = -Math.PI / 2 + i * Math.PI / rows;
    return Array.from({ length: segments }, (_, j) => {
      const angle = j * Math.PI * 2 / segments;
      const r = Math.max(0.001, Math.cos(latitude));
      return V3(x + Math.cos(angle) * r * rx, y + Math.sin(latitude) * ry, z + Math.sin(angle) * r * rz);
    });
  });
  b.grid(rings, { closed: true });
}

function plantGeometry(tree, detail) {
  const b = new GeoBuilder();
  if (tree) {
    b.color(0.18, 0.135, 0.095).cyl(V3(0, 0, 0), V3(0, 8, 0), 0.24, 0.08, detail ? 7 : 4);
    if (detail) {
      for (const side of [-1, 1]) {
        b.cyl(V3(0, 4.2, 0), V3(side * 2, 7.8, 0.6), 0.1, 0.035, 5);
        b.color(0.105, 0.225, 0.115);
        crown(b, side * 1.5, 7.7, 0.4, 2.1, 2.8, 2.3, true);
      }
    }
    b.color(0.14, 0.27, 0.13);
    crown(b, 0, 8.8, 0, 3.1, 3.6, 3.2, detail);
  } else {
    b.color(0.13, 0.235, 0.1);
    if (detail) {
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        crown(b, Math.cos(a) * 0.65, 0.8, Math.sin(a) * 0.65, 0.85, 0.9, 0.85, true);
      }
    } else crown(b, 0, 0.8, 0, 1.5, 0.9, 1.5, false);
  }
  return b.build();
}

function terrainGeometry(index, step) {
  const columns = CITY_COLUMNS.length, rows = CITY_CHUNK / step + 1;
  const count = columns * rows;
  const positions = new Float32Array(count * 3), normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3), indices = [];
  for (let row = 0; row < rows; row++) {
    const z = index * CITY_CHUNK + row * step;
    for (let col = 0; col < columns; col++) {
      const u = CITY_COLUMNS[col], k = row * columns + col;
      const du = (cityHeight(u + 2, z) - cityHeight(u - 2, z)) / 4;
      const dz = (cityHeight(u, z + 2) - cityHeight(u, z - 2)) / 4;
      const n = V3(-du, 1, -dz).normalize();
      const district = cityDistrict(u, z);
      const green = Math.max(district.park, Math.min(1, Math.max(0, (Math.abs(u) - 750) / 180)));
      positions.set([u, cityHeight(u, z), row * step], k * 3);
      normals.set([n.x, n.y, n.z], k * 3);
      colors.set([0.16 - green * 0.065, 0.17 + green * 0.025, 0.165 - green * 0.07], k * 3);
      if (row < rows - 1 && col < columns - 1) {
        indices.push(k, k + columns + 1, k + 1, k, k + columns, k + columns + 1);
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
  geometry.boundingBox.min.x -= ROAD_SWAY;
  geometry.boundingBox.max.x += ROAD_SWAY;
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  return geometry;
}

export function createCity() {
  const group = new THREE.Group();
  group.name = 'city';
  const clock = { value: 0 }, viewer = { value: 0 }, offset = { value: 0 };
  const chunks = new Map(), pools = [];
  let quality = QUALITY.mid;
  let lastChunk = NaN, lastPopulation = NaN, populationOrigin = 0;

  const ground = worldMaterial({
    place: /* glsl */ `
      wp = (modelMatrix * vec4(position, 1.0)).xyz;
      wp.x += roadX(wp.z);
      wn = normalize(vec3(normal.x, normal.y, normal.z - roadDX(wp.z) * normal.x));
    `,
    surface: /* glsl */ `
      vec2 p = vec2(abs(vWp.x - roadX(vWp.z)), vWp.z + uOriginZ);
      float inGrid = step(43.0, p.x) * (1.0 - step(809.0, p.x));
      vec2 grid = vec2((p.x - 48.0) / 84.0, p.y / 60.0);
      vec2 edge = min(fract(grid), 1.0 - fract(grid)) * vec2(84.0, 60.0);
      vec2 aa = max(fwidth(p), vec2(0.02));
      float street = (1.0 - smoothstep(4.5 - max(aa.x, aa.y), 4.5 + max(aa.x, aa.y), min(edge.x, edge.y))) * inGrid;
      float sidewalk = (1.0 - smoothstep(7.0, 8.0, min(edge.x, edge.y))) * inGrid;
      albedo = mix(albedo, vec3(0.21, 0.22, 0.215), sidewalk);
      albedo = mix(albedo, vec3(0.055, 0.064, 0.073), street);
      // Filtered street centre dashes and wet asphalt below the viaduct.
      float dash = 1.0 - smoothstep(3.0 - aa.y, 3.0 + aa.y, mod(p.y, 9.0));
      float line = (1.0 - smoothstep(0.10, 0.10 + aa.x, edge.x)) * dash * street;
      albedo = mix(albedo, vec3(0.4, 0.39, 0.33), line * 0.7);
      float grain = texture2D(tNoise, vec2(vWp.x, p.y) * 0.075).a;
      albedo *= 0.82 + grain * 0.28;
      gloss = mix(0.07, 0.24 + uRain * 0.4, street);
      shin = mix(12.0, 65.0, street);
    `,
  });

  function makePool(kind, detail) {
    const building = kind === 'office' || kind === 'residential';
    const base = building ? buildingGeometry(kind === 'office', detail) : plantGeometry(kind === 'tree', detail);
    base.computeBoundingBox();
    const baseBounds = base.boundingBox.clone();
    const geometry = instancedGeo(base, 0);
    // Capacity covers every lot or garden slot, even if all chunks share one district.
    const capacity = CHUNKS * (building ? CITY_LOTS_PER_CHUNK : CITY_PLANTS_PER_CHUNK);
    for (const name of ['aAnchor', 'aSize']) {
      geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
        .setUsage(THREE.DynamicDrawUsage));
    }
    base.dispose();
    const lod = { value: new THREE.Vector4() };
    const material = worldMaterial({
      uniforms: { uCityTime: clock, uCityViewer: viewer, uCityOffset: offset, uCityLod: lod },
      vertPars: /* glsl */ `
        attribute vec4 aAnchor;
        attribute vec4 aSize;
        uniform float uCityOffset;
        uniform float uCityTime;
        uniform float uCityViewer;
        varying float vCityDistance;
        ${building ? 'varying vec2 vFacade; varying float vWall; varying vec3 vSeed;' : ''}
      `,
      place: /* glsl */ `
        float iz = aAnchor.z + uCityOffset;
        vec3 p = position * aSize.xyz;
        vec3 n = normalize(normal / aSize.xyz);
        ${building ? /* glsl */ `
          vFacade = abs(normal.x) > 0.5 ? vec2(p.z, p.y) : vec2(p.x, p.y);
          vWall = (1.0 - abs(normal.y)) * step(0.5, aData);
          vSeed = vec3(aAnchor.w * 8191.0, ${kind === 'office' ? '1.0' : '0.0'}, fract(aAnchor.w * 71.0));
        ` : /* glsl */ `
          float yaw = aAnchor.w * 6.2831853;
          mat2 spin = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw));
          p.xz = spin * p.xz;
          n.xz = spin * n.xz;
          p.x += sin(uCityTime * 0.8 + yaw + p.y * 0.7) * max(p.y, 0.0) * 0.012;
        `}
        // Bend at the ANCHOR only. A rigid tower must never shear per vertex.
        wp = vec3(roadX(iz) + aAnchor.x + p.x, aAnchor.y + p.y, iz + p.z);
        wn = n;
        vCol *= aSize.w;
        vCityDistance = length(vec2(aAnchor.x, iz - uCityViewer));
      `,
      fragPars: /* glsl */ `
        uniform vec4 uCityLod;
        varying float vCityDistance;
        ${building ? 'varying vec2 vFacade; varying float vWall; varying vec3 vSeed;' : ''}
      `,
      surface: LOD_SURFACE + (building ? WINDOWS : 'gloss = 0.035; shin = 10.0;'),
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `city-${kind}-${detail ? 'near' : 'far'}`;
    mesh.visible = false;
    group.add(mesh);
    pools.push({ kind, detail, building, mesh, lod, baseBounds, capacity });
  }

  for (const kind of ['residential', 'office', 'tree', 'shrub']) {
    makePool(kind, true);
    makePool(kind, false);
  }

  function setLods() {
    for (const pool of pools) {
      const transition = pool.building ? quality.building : pool.kind === 'tree' ? quality.tree : quality.tree * 0.6;
      const end = pool.building ? [2500, 2800] : pool.kind === 'tree' ? [680, 850] : [260, 350];
      pool.lod.value.set(...(pool.detail ? [0, 0, transition, transition + 60] : [transition, transition + 60, ...end]));
    }
  }
  setLods();

  function updateTerrain(absoluteZ) {
    const cell = Math.floor(absoluteZ / CITY_CHUNK);
    if (cell !== lastChunk) {
      const first = cell - AHEAD, last = cell + BEHIND;
      for (const [index, chunk] of chunks) {
        if (index >= first && index <= last) continue;
        group.remove(chunk.mesh);
        chunk.mesh.geometry.dispose();
        chunks.delete(index); // Release population data with its terrain.
      }
      for (let index = first; index <= last; index++) {
        const step = Math.abs((index + 0.5) * CITY_CHUNK - absoluteZ) < 800 ? quality.ground : 60;
        let chunk = chunks.get(index);
        if (!chunk) {
          const mesh = new THREE.Mesh(terrainGeometry(index, step), ground);
          mesh.name = `city-terrain-${index}`;
          group.add(mesh);
          chunk = { mesh, step, population: cityPopulation(index) };
          chunks.set(index, chunk);
        } else if (chunk.step !== step) {
          chunk.mesh.geometry.dispose();
          chunk.mesh.geometry = terrainGeometry(index, step);
          chunk.step = step;
        }
      }
      lastChunk = cell;
      lastPopulation = NaN;
    }
    for (const [index, chunk] of chunks) chunk.mesh.position.z = index * CITY_CHUNK - roadState.originZ;
  }

  function updatePopulation(absoluteZ) {
    const cell = Math.floor(absoluteZ / 24);
    if (cell !== lastPopulation) {
      populationOrigin = Math.floor(absoluteZ / CITY_CHUNK) * CITY_CHUNK;
      const entries = { residential: [], office: [], tree: [], shrub: [] };
      // Sort to make revisits independent of cache insertion order.
      for (const index of [...chunks.keys()].sort((a, b) => a - b)) {
        const { buildings, plants } = chunks.get(index).population;
        for (const item of buildings) entries[item.kind].push(item);
        for (const item of plants) {
          const density = item.kind === 'tree' ? quality.plants : quality.shrubs;
          if (item.lotId === null || item.rank < density) entries[item.kind].push(item);
        }
      }
      for (const pool of pools) {
        const { mesh, lod, building, baseBounds } = pool;
        const { aAnchor, aSize } = mesh.geometry.attributes;
        const box = new THREE.Box3();
        let count = 0;
        for (const item of entries[pool.kind]) {
          const distance = Math.hypot(item.u, item.z - absoluteZ);
          if (distance < lod.value.x - 36 || distance > lod.value.w + 36) continue;
          if (count >= pool.capacity) throw new RangeError('City population exceeded its plot budget');
          const z = item.z - populationOrigin;
          const sx = building ? item.width : item.scale;
          const sy = building ? item.height : item.scale;
          const sz = building ? item.depth : item.scale;
          aAnchor.setXYZW(count, item.u, item.y, z, item.seed);
          aSize.setXYZW(count, sx, sy, sz, item.tint);
          // Culling bounds must include road curvature, plant sway and full roofs.
          const radial = Math.hypot(Math.max(Math.abs(baseBounds.min.x), baseBounds.max.x),
            Math.max(Math.abs(baseBounds.min.z), baseBounds.max.z)) * sx + 2;
          const xExtent = building ? baseBounds.max.x * sx : radial;
          const zExtent = building ? baseBounds.max.z * sz : radial;
          box.expandByPoint(V3(item.u - xExtent - ROAD_SWAY, item.y + baseBounds.min.y * sy, z - zExtent));
          box.expandByPoint(V3(item.u + xExtent + ROAD_SWAY, item.y + baseBounds.max.y * sy, z + zExtent));
          count++;
        }
        for (const attr of [aAnchor, aSize]) {
          attr.clearUpdateRanges();
          if (count) {
            attr.addUpdateRange(0, count * 4);
            attr.needsUpdate = true;
          }
        }
        mesh.geometry.instanceCount = count;
        mesh.visible = count > 0;
        if (count) {
          // Bounds above use doubles; uploaded attributes use float32.
          box.expandByScalar(0.02);
          mesh.geometry.boundingBox = box;
          mesh.geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        }
      }
      lastPopulation = cell;
    }
    offset.value = populationOrigin - roadState.originZ;
    // Shader positions are world-space, but Three culls in model space.
    for (const pool of pools) pool.mesh.position.z = offset.value;
  }

  return {
    group,
    setQuality(key) {
      quality = QUALITY[key] || QUALITY.mid;
      setLods();
      lastChunk = NaN;
      lastPopulation = NaN;
    },
    update(dt, player, time) {
      clock.value = time;
      viewer.value = player.z;
      const absoluteZ = player.z + roadState.originZ;
      updateTerrain(absoluteZ);
      updatePopulation(absoluteZ);
    },
  };
}
