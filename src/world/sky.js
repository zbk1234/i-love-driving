import * as THREE from 'three';
import { shared } from '../core/globals.js';
import { COMMON } from '../shaders/common.js';
import { createMeteors, METEOR_SKY } from './meteors.js';

export function createSky() {
  const meteors = createMeteors();
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...shared(),
      ...meteors.uniforms,
      // Runtime float: 0 = low, 1 = medium, 2 = high/ultra. No shader rebuild.
      uSkyDetail: { value: 2 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        // Ignore translation so driving, rebasing and reflections cannot shift the sky.
        vec3 viewDir = mat3(viewMatrix) * position;
        gl_Position = projectionMatrix * vec4(viewDir * 2500.0, 1.0);
        gl_Position.z = gl_Position.w * 0.999999;
      }
    `,
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform float uSkyDay;
      uniform float uSkyNight;
      uniform float uSkyDetail;
      varying vec3 vDir;

      // Stereographic projection avoids seams and singularities at the horizon and zenith.
      vec2 skyPlane(vec3 d) {
        return d.xz / (1.0 + max(d.y, 0.0));
      }

      // Only BA contain density noise; RG encode surface normals.
      vec3 cloudMass(vec2 p) {
        vec2 drift = uTime * vec2(0.00026, 0.00009);
        vec2 uv = p * 0.72 + vec2(0.17, 0.43) + drift;
        float broad = texture2D(tNoise, uv).b;
        float folds = texture2D(tNoise, uv * 1.93 + vec2(0.31, 0.67) - drift * 0.22).b;
        float density = broad * 0.76 + folds * 0.24;
        float litSide = texture2D(tNoise, uv + vec2(-0.035, -0.018)).b;
        if (uSkyDetail > 0.5) {
          density += (texture2D(tNoise, uv * 3.1 + vec2(0.47, 0.13)).a - 0.5) * 0.12;
        }
        if (uSkyDetail > 1.5) {
          density += (texture2D(tNoise, uv * 5.7 - vec2(0.23, 0.41)).a - 0.5) * 0.045;
        }
        return vec3(clamp(density, 0.0, 1.0), folds, clamp((broad - litSide) * 5.0, 0.0, 1.0));
      }

      float highWisps(vec2 p) {
        vec2 stretched = mat2(0.96, -0.28, 0.28, 0.96) * p;
        vec2 uv = stretched * vec2(0.38, 2.3) + vec2(0.62, 0.24);
        uv += uTime * vec2(0.00012, 0.000035);
        float veil = texture2D(tNoise, uv).b;
        if (uSkyDetail > 0.5) {
          veil += (texture2D(tNoise, uv * 2.17 + vec2(0.19, 0.52)).a - 0.5) * 0.16;
        }
        if (uSkyDetail > 1.5) {
          veil += (texture2D(tNoise, uv * 4.3).a - 0.5) * 0.05;
        }
        return smoothstep(0.43, 0.72, veil);
      }

      float celestialDisc(vec3 d, vec3 axis, float radius) {
        float distanceToDisc = length(d - axis);
        float aa = max(fwidth(distanceToDisc), 0.00004);
        return 1.0 - smoothstep(max(0.0, radius - aa), radius + aa, distanceToDisc);
      }

      // Seamless 3D value noise in a fixed celestial frame, never in car/world position.
      float meiliHash(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      float meiliNoise(vec3 p) {
        vec3 cell = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(meiliHash(cell), meiliHash(cell + vec3(1.0, 0.0, 0.0)), f.x),
              mix(meiliHash(cell + vec3(0.0, 1.0, 0.0)), meiliHash(cell + vec3(1.0, 1.0, 0.0)), f.x), f.y),
          mix(mix(meiliHash(cell + vec3(0.0, 0.0, 1.0)), meiliHash(cell + vec3(1.0, 0.0, 1.0)), f.x),
              mix(meiliHash(cell + vec3(0.0, 1.0, 1.0)), meiliHash(cell + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
      }

      // Triplanar BA detail has neither longitude seams nor polar stretching. RG are normals.
      vec2 meiliGrain(vec3 q, float scale) {
        vec3 weights = q * q; // q is unit length, so these weights sum to one.
        return texture2D(tNoise, q.yz * scale + vec2(0.13, 0.47)).ba * weights.x
          + texture2D(tNoise, q.zx * scale + vec2(0.61, 0.23)).ba * weights.y
          + texture2D(tNoise, q.xy * scale + vec2(0.37, 0.79)).ba * weights.z;
      }

      // Nine local cells per layer, not a loop over the entire star catalogue.
      vec3 meiliStarLayer(vec3 d, vec2 plane, float pixelWidth, float scale, float radius, float seed, float coverage) {
        float cellFootprint = pixelWidth * scale * (1.0 + dot(plane, plane)) * 0.5;
        float resolved = 1.0 - smoothstep(0.35, 0.72, cellFootprint);
        if (resolved <= 0.0) return vec3(0.0);
        vec2 cell = floor(plane * scale);
        vec3 stars = vec3(0.0);
        for (int y = -1; y <= 1; y++) {
          for (int x = -1; x <= 1; x++) {
            vec2 id = cell + vec2(float(x), float(y));
            float pick = hash21(id + seed);
            float selected = 1.0 - smoothstep(coverage - 0.01, coverage + 0.01, pick);
            if (selected > 0.0) {
              vec2 p = (id + hash22(id + seed + 19.7)) / scale;
              float p2 = dot(p, p);
              vec3 axis = vec3(2.0 * p.x, 1.0 - p2, 2.0 * p.y) / (1.0 + p2);
              float r = radius * mix(0.55, 1.0, hash21(id + seed + 43.1));
              float filterWidth = max(pixelWidth, r * 0.5);
              float point = 1.0 - smoothstep(max(0.0, r - filterWidth), r + filterWidth, length(d - axis));
              point *= min(1.0, r * r / (filterWidth * filterWidth));
              vec3 tint = mix(vec3(0.59, 0.76, 1.0), vec3(1.0, 0.82, 0.62), hash21(id + seed + 91.3));
              stars += tint * point * selected * mix(0.22, 0.78, hash21(id + seed + 7.5));
            }
          }
        }
        return stars * resolved;
      }

      vec3 meiliNightSky(vec3 d, vec2 plane, float pixelWidth) {
        // The tilted great circle crosses -Z at 19 degrees elevation; its core is at 22.
        // A driver sees it above the forward peaks, not just through a roof/rear window.
        vec3 normal = normalize(vec3(-0.52, 0.80, 0.28));
        vec3 coreDir = normalize(vec3(0.10, 0.415, -1.0));
        vec3 tangent = normalize(cross(normal, coreDir));
        vec3 q = vec3(dot(d, tangent), dot(d, normal), dot(d, coreDir));
        float broad = meiliNoise(q * 5.5 + vec3(3.1, 7.4, 1.8));
        float folds = meiliNoise(q * 19.0 + vec3(broad * 1.3, 4.2, 9.7));
        float filament = folds;
        if (uSkyDetail > 0.5) {
          vec2 grain = meiliGrain(q, 1.7);
          filament += (grain.x - 0.5) * 0.30 + (grain.y - 0.5) * 0.18;
        }
        if (uSkyDetail > 1.5) {
          float fine = meiliNoise(q * 61.0 + vec3(folds * 1.3, 12.8, 5.4));
          filament += (fine - 0.5) * 0.48 + (meiliGrain(q, 12.6).y - 0.5) * 0.24;
        }
        filament = clamp(filament, 0.0, 1.0);
        float latitude = q.y + (broad - 0.5) * 0.055;
        float width = mix(0.065, 0.16, broad);
        float band = exp(-latitude * latitude / (width * width));
        float halo = exp(-q.y * q.y / 0.09);
        float core = pow(max(q.z, 0.0), 14.0);
        float knots = smoothstep(0.18, 0.86, broad * 0.65 + filament * 0.35);
        // Uneven, bifurcated extinction lanes break up the glow instead of a neon stripe.
        float dustOffset = latitude + (folds - 0.5) * 0.065 + (filament - folds) * 0.045 + 0.022;
        float dust = (1.0 - smoothstep(0.012, 0.050 + 0.024 * broad, abs(dustOffset)))
          * (0.35 + 0.65 * smoothstep(0.26, 0.73, filament));
        dust += (1.0 - smoothstep(0.008, 0.026, abs(latitude - 0.068 - (broad - 0.5) * 0.03)))
          * smoothstep(0.40, 0.70, folds) * 0.3;
        dust = clamp(dust, 0.0, 0.94);
        vec3 nebula = mix(vec3(0.022, 0.065, 0.100), vec3(0.088, 0.048, 0.115), smoothstep(0.25, 0.75, folds));
        vec3 light = nebula * band * (0.24 + 0.95 * knots);
        light += vec3(0.17, 0.139, 0.094) * core * band * (0.25 + 0.75 * filament);
        light *= 1.0 - 0.88 * dust;
        light += vec3(0.005, 0.009, 0.019) * halo * (0.35 + 0.65 * broad);
        vec3 stars = meiliStarLayer(d, plane, pixelWidth, 80.0, 0.0016, 17.0, 0.065);
        if (uSkyDetail > 0.5) {
          stars += meiliStarLayer(d, plane, pixelWidth, 160.0, 0.00085, 53.0, 0.055 + band * 0.10) * 0.58;
        }
        if (uSkyDetail > 1.5) {
          stars += meiliStarLayer(d, plane, pixelWidth, 280.0, 0.0005, 97.0, 0.07 + band * 0.18) * 0.40;
        }
        return light + stars * (1.0 - 0.65 * dust * band);
      }

      // Pixel-area attenuation prevents subpixel stars flickering in low-res reflections.
      float sparseStars(vec3 d, float pixelWidth) {
        float stars = 0.0;
        for (int i = 0; i < 12; i++) {
          float index = float(i);
          float height = 0.23 + 0.72 * (index + 0.5) / 12.0;
          float angle = index * 2.399963;
          float ring = sqrt(1.0 - height * height);
          vec3 axis = vec3(cos(angle) * ring, height, sin(angle) * ring);
          float radius = mix(0.0008, 0.0012, hash11(index + 17.0));
          float distanceToStar = length(d - axis);
          float star = 1.0 - smoothstep(max(0.0, radius - pixelWidth), radius + pixelWidth, distanceToStar);
          star *= min(1.0, radius * radius / (pixelWidth * pixelWidth));
          stars += star * mix(0.28, 0.5, hash11(index + 41.0));
        }
        return stars;
      }

      ${METEOR_SKY}

      vec3 lowerHaze(vec3 col, float h, float groundScale) {
        return mix(uFogColor * groundScale, col, smoothstep(-0.20, -0.015, h));
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec2 plane = skyPlane(d);
        float pixelWidth = max(length(fwidth(d)), 0.00005);

        // COMMON owns uMeili. Exit before any city/Anji weather or drifting cloud mass.
        if (uMeili > 0.5) {
          float dayWeight = clamp(uSkyDay, 0.0, 1.0);
          float nightWeight = clamp(uSkyNight, 0.0, 1.0) * (1.0 - dayWeight);
          vec3 col = mix(uFogColor, uSkyTop, smoothstep(-0.012, 0.60, h));
          if (dayWeight > 0.001) {
            vec3 sunDir = normalize(uSunDir);
            float sunDist = length(d - sunDir);
            float sunFacing = max(dot(d, sunDir), 0.0);
            // Dry, high-altitude air: a small sun and restrained, localized scattering.
            col += uSunColor * (0.022 * pow(sunFacing, 16.0) + 0.045 * exp(-sunDist * sunDist / 0.003)) * dayWeight;
            float disc = celestialDisc(d, sunDir, 0.0047) * smoothstep(-0.003, 0.003, h);
            col += uSunColor * disc * 0.85 * dayWeight;
            vec2 cirrusUV = plane * vec2(0.55, 2.7) + vec2(0.24, 0.61);
            float veil = texture2D(tNoise, cirrusUV).b;
            float thinCloud = smoothstep(0.66, 0.86, veil) * (0.65 + 0.35 * texture2D(tNoise, cirrusUV * 2.1).a);
            vec3 warmCloud = mix(vec3(0.56, 0.65, 0.75), vec3(1.0, 0.79, 0.52), pow(sunFacing, 3.0));
            col = mix(col, warmCloud, thinCloud * 0.16 * dayWeight * smoothstep(0.05, 0.30, h));
          }
          if (nightWeight > 0.0) {
            // Include the actual render target's angular pixel size (mirrors and low quality).
            float meiliPixelWidth = max(pixelWidth, max(uPixelAngle, 0.00005));
            col += meiliNightSky(d, plane, meiliPixelWidth) * nightWeight * smoothstep(0.015, 0.16, h);
            if (uMeteorCount > 0) col += meiliMeteors(d, meiliPixelWidth) * nightWeight;
          }
          float snowVeil = clamp(uSnow / 0.9, 0.0, 1.0) * 0.60;
          col = mix(col, uFogColor * (0.8 + 0.25 * dayWeight), snowVeil);
          gl_FragColor = vec4(lowerHaze(col, h, 0.65), 1.0);
          return;
        }

        float wisps = highWisps(plane);

        if (uDesert > 0.5) {
          vec3 sunDir = normalize(uSunDir);
          float sunDist = length(d - sunDir);
          float forwardScatter = pow(max(dot(d, sunDir), 0.0), 8.0);
          float duskBand = exp(-pow((h - 0.015) / 0.09, 2.0));
          vec3 col = mix(uFogColor, uSkyTop, smoothstep(-0.018, 0.42, h));
          col += vec3(0.20, 0.046, 0.008) * duskBand * (0.2 + 0.8 * forwardScatter) * (0.7 + 0.3 * uSkyDay);
          col += vec3(0.16, 0.055, 0.017) * exp(-sunDist * sunDist / 0.012);
          col += vec3(0.06, 0.025, 0.008) * exp(-sunDist * sunDist / 0.001);
          // Small, filtered orange sun, using exactly the lighting's fixed direction.
          float disc = celestialDisc(d, sunDir, 0.0065) * smoothstep(-0.003, 0.003, h);
          vec3 sun = mix(vec3(1.25, 0.30, 0.055), vec3(1.65, 0.64, 0.19), smoothstep(0.0, 0.08, h));
          col = mix(col, sun, disc);
          float cirrusLight = pow(max(dot(d, sunDir), 0.0), 3.0);
          vec3 cirrus = mix(vec3(0.15, 0.17, 0.28), vec3(0.60, 0.34, 0.24), cirrusLight);
          col = mix(col, cirrus, wisps * 0.38 * smoothstep(0.008, 0.10, h));
          gl_FragColor = vec4(lowerHaze(col, h, 0.75), 1.0);
          return;
        }

        vec3 mass = cloudMass(plane);
        float thickness = smoothstep(0.30, 0.78, mass.x);
        if (uAnji > 0.5) {
          // Moist, cool openings, never a clear blue sky or a hard sunlight disc.
          float diffuseLight = pow(max(dot(d, normalize(vec3(-0.4, 0.6, -1.0))), 0.0), 5.0);
          vec3 opening = mix(uSkyTop, uFogColor, 0.18);
          opening += vec3(0.095, 0.105, 0.10) * diffuseLight * uSkyDay;
          vec3 col = mix(opening, uFogColor * 1.03, wisps * 0.28);
          float cover = smoothstep(0.28, 0.68, mass.x);
          vec3 cloud = mix(uFogColor * 1.12, uSkyTop * 0.83, thickness);
          cloud *= 0.94 + 0.12 * mass.y;
          float edge = (1.0 - cover) * (0.35 + 0.65 * mass.z);
          cloud += vec3(0.09, 0.10, 0.105) * edge * (0.45 + 0.55 * diffuseLight) * uSkyDay;
          col = mix(col, cloud, cover * 0.92);
          col = mix(uFogColor, col, smoothstep(-0.008, 0.50, h));
          gl_FragColor = vec4(lowerHaze(col, h, 0.68), 1.0);
          return;
        }

        float storm = smoothstep(0.25, 0.95, uRain);
        float cover = smoothstep(mix(0.38, 0.20, storm), mix(0.64, 0.45, storm), mass.x);
        vec3 col = uSkyTop * (1.06 + 0.10 * uSkyDay);
        col = mix(col, mix(uSkyTop, uFogColor * 0.85, uSkyDay), wisps * 0.24);

        // Both dense cloud and moderate/heavy rain extinguish celestial features.
        float rainClear = 1.0 - smoothstep(0.30, 0.52, uRain);
        float cloudGap = 1.0 - smoothstep(0.04, 0.32, cover);
        float nightVisibility = uSkyNight * rainClear * cloudGap * (1.0 - 0.85 * wisps);
        nightVisibility *= smoothstep(0.07, 0.22, h);
        if (uSkyNight > 0.001 && uRain < 0.52) {
          vec3 moonDir = normalize(vec3(-0.38, 0.48, -0.8));
          float moonDist = length(d - moonDir);
          float moon = celestialDisc(d, moonDir, 0.008);
          float phase = mix(0.45, 0.8, smoothstep(-0.008, 0.008, dot(d - moonDir, vec3(0.9, 0.0, -0.4))));
          vec3 celestial = vec3(0.28, 0.30, 0.33) * moon * phase;
          celestial += vec3(0.007, 0.008, 0.010) * exp(-moonDist * moonDist / 0.0018);
          celestial += vec3(0.86, 0.91, 1.0) * sparseStars(d, pixelWidth);
          col += celestial * nightVisibility;
        }

        // Thick masses have darker undersides; sloping, thin edges catch skylight.
        vec3 cloud = mix(uSkyTop * (1.15 + 0.25 * uSkyDay), uSkyTop * (0.56 - 0.08 * storm), thickness);
        cloud *= 0.92 + 0.14 * mass.y;
        float edge = (1.0 - cover) * (0.3 + 0.7 * mass.z);
        cloud += mix(vec3(0.018, 0.021, 0.028), vec3(0.14, 0.15, 0.16), uSkyDay) * edge;
        col = mix(col, cloud, cover);
        col = mix(uFogColor, col, smoothstep(-0.012, 0.28, h));
        float urbanHaze = exp(-max(h, 0.0) * 7.0) * smoothstep(0.0, 0.05, h);
        col += vec3(0.052, 0.023, 0.011) * urbanHaze * (0.18 + 0.82 * uSkyNight) * (1.0 - uSkyDay);
        col = lowerHaze(col, h, 0.6);

        // Leave d.xz unnormalized to keep lightning finite at the zenith.
        float toward = clamp(0.5 + 0.5 * dot(d.xz, uFlashDir), 0.0, 1.0);
        float fl = uFlash * (0.25 + 1.75 * cover * cover) * smoothstep(-0.15, 0.35, h) * (0.35 + 0.65 * toward * toward);
        col += vec3(0.72, 0.8, 1.0) * fl * 2.2 + uFogColor * uFlash * 4.0;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material);
  mesh.name = 'sky';
  mesh.updateMeteors = meteors.update;
  mesh.frustumCulled = false;
  mesh.renderOrder = 100; // Keep opaque-geometry depth rejection, including reflections.
  return mesh;
}
