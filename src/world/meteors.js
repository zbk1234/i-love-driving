import * as THREE from 'three';

const MAX_METEORS = 7;
const MINUTE = 60000;
const AFTERGLOW = 0.8;
const UP = new THREE.Vector3(0, 1, 0);

export function createMeteors(random = Math.random) {
  const uniforms = {
    uMeteorCount: { value: 0 },
    uMeteorHeads: { value: Array.from({ length: MAX_METEORS }, () => new THREE.Vector4()) },
    uMeteorTangents: { value: Array.from({ length: MAX_METEORS }, () => new THREE.Vector3()) },
    uMeteorShapes: { value: Array.from({ length: MAX_METEORS }, () => new THREE.Vector4()) },
  };
  let scheduledMinute = null;
  let previousTime = null;
  let events = [];
  const between = (lo, hi) => lo + (hi - lo) * random();
  const smooth = (lo, hi, value) => {
    const t = THREE.MathUtils.clamp((value - lo) / (hi - lo), 0, 1);
    return t * t * (3 - 2 * t);
  };

  function meteor(startTime, showerDirection = null) {
    const azimuth = between(-0.3, 0.12);
    const elevation = between(0.4, 0.5);
    const start = new THREE.Vector3(
      Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation),
    );
    let tangent;
    if (showerDirection) {
      // Project one shared XY direction onto each sky tangent so forward-view tracks stay parallel.
      tangent = showerDirection.clone().addScaledVector(start, -showerDirection.dot(start)).normalize();
    } else {
      const right = new THREE.Vector3().crossVectors(start, UP).normalize();
      const down = new THREE.Vector3().crossVectors(start, right).normalize();
      tangent = right.multiplyScalar((random() < 0.5 ? -1 : 1) * between(0.55, 1))
        .addScaledVector(down, between(0.35, 0.8)).normalize();
    }
    return {
      startTime, start, tangent,
      duration: between(0.75, 1.35), angle: between(0.18, 0.32),
      tail: between(0.045, 0.085), width: between(0.00024, 0.00042),
      brightness: between(0.65, 1.25), warmth: random(), seed: between(0, Math.PI * 2),
    };
  }

  function schedule(now, date, minuteStart) {
    scheduledMinute = minuteStart;
    events = [];
    if (date.getMinutes() % 5 === 0) {
      // Do not replay a missed shower after tab suspension or entering halfway through a minute.
      if (now - minuteStart > 1000) return;
      const count = 3 + Math.floor(random() * 5);
      const direction = new THREE.Vector3(
        (random() < 0.5 ? -1 : 1) * between(0.55, 1), -between(0.35, 0.8), 0,
      ).normalize();
      let startTime = minuteStart;
      for (let i = 0; i < count; i++) {
        events.push(meteor(startTime, direction));
        startTime += between(350, 1100);
      }
    } else {
      const earliest = Math.max(minuteStart + 1500, now + 250);
      const latest = minuteStart + MINUTE - 3000;
      if (earliest <= latest) events.push(meteor(between(earliest, latest)));
    }
  }

  function update(now, enabled) {
    uniforms.uMeteorCount.value = 0;
    if (previousTime !== null && now < previousTime) {
      events = [];
      scheduledMinute = null;
    }
    previousTime = now;
    if (!enabled) {
      events = [];
      return;
    }
    const date = new Date(now);
    date.setSeconds(0, 0);
    const minuteStart = date.getTime();
    if (scheduledMinute !== minuteStart) schedule(now, date, minuteStart);
    events = events.filter(event => now < event.startTime + (event.duration + AFTERGLOW) * 1000);
    for (const event of events) {
      const age = (now - event.startTime) / 1000;
      if (age < 0) continue;
      const slot = uniforms.uMeteorCount.value++;
      const travel = event.angle * Math.min(age / event.duration, 1);
      const head = uniforms.uMeteorHeads.value[slot];
      const tangent = uniforms.uMeteorTangents.value[slot];
      tangent.copy(event.tangent).multiplyScalar(Math.cos(travel)).addScaledVector(event.start, -Math.sin(travel));
      head.set(
        event.start.x * Math.cos(travel) + event.tangent.x * Math.sin(travel),
        event.start.y * Math.cos(travel) + event.tangent.y * Math.sin(travel),
        event.start.z * Math.cos(travel) + event.tangent.z * Math.sin(travel),
        event.warmth,
      );
      const fade = Math.exp(-Math.max(0, age - event.duration) / 0.23)
        * (1 - smooth(event.duration + 0.45, event.duration + AFTERGLOW, age));
      const burn = smooth(0, 0.06, age) * (1 - smooth(event.duration * 0.76, event.duration, age));
      const flicker = 1 + 0.035 * Math.sin(age * 71 + event.seed) * Math.sin(age * 43 + event.seed);
      uniforms.uMeteorShapes.value[slot].set(
        Math.min(event.tail, travel), event.width,
        event.brightness * smooth(0, 0.08, age) * fade * flicker, burn,
      );
    }
  }

  return { uniforms, update };
}

export const METEOR_SKY = /* glsl */ `
  uniform int uMeteorCount;
  uniform vec4 uMeteorHeads[${MAX_METEORS}];
  uniform vec3 uMeteorTangents[${MAX_METEORS}];
  uniform vec4 uMeteorShapes[${MAX_METEORS}];

  vec3 meiliMeteors(vec3 d, float pixelWidth) {
    vec3 light = vec3(0.0);
    for (int i = 0; i < ${MAX_METEORS}; i++) {
      if (i >= uMeteorCount) break;
      vec3 head = uMeteorHeads[i].xyz;
      vec3 tangent = uMeteorTangents[i];
      vec4 shape = uMeteorShapes[i];
      float behind = -dot(d, tangent);
      float across = abs(dot(d, cross(head, tangent)));
      float tail = max(shape.x, 0.00001);
      float width = shape.y * mix(1.0, 0.18, clamp(behind / tail, 0.0, 1.0));
      float aa = max(pixelWidth * 0.55, width * 0.5);
      float core = 1.0 - smoothstep(max(0.0, width - aa), width + aa, across);
      core *= min(1.0, width / aa);
      float haloWidth = shape.y * 5.0;
      float halo = exp(-across * across / (haloWidth * haloWidth + aa * aa)) * 0.065;
      float trail = smoothstep(-shape.y * 2.0, 0.0, behind)
        * (1.0 - smoothstep(tail * 0.55, tail, behind)) * exp(-max(behind, 0.0) / (tail * 0.32));
      float headDistance = length(d - head);
      float headRadius = shape.y * 1.8;
      float point = 1.0 - smoothstep(max(0.0, headRadius - aa), headRadius + aa, headDistance);
      point *= min(1.0, headRadius * headRadius / (aa * aa));
      float headGlow = exp(-headDistance * headDistance / (haloWidth * haloWidth + aa * aa)) * 0.14;
      vec3 tint = mix(vec3(0.66, 0.83, 1.0), vec3(1.0, 0.87, 0.70), uMeteorHeads[i].w);
      vec3 emission = tint * (core + halo) * trail + vec3(1.0, 0.97, 0.91) * (point * 2.4 + headGlow) * shape.w;
      light += emission * shape.z * smoothstep(0.015, 0.16, d.y) * step(0.8, dot(d, head));
    }
    return light;
  }
`;
