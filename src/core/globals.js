import * as THREE from 'three';

export const TRAFFIC_LIGHTS = 8;

// 所有外景材质共享的 uniform。材质里直接引用这些对象，改一处全部生效。
export const G = {
  uTime: { value: 0 },
  uRoadPh: { value: new THREE.Vector4() },
  uRoadCurve: { value: new THREE.Vector4(90, 0.002, 25, 0.0057) },
  uRoadSize: { value: new THREE.Vector4(3.75, 1, 12.25, 15.3) },
  uOriginZ: { value: 0 },

  uFogColor: { value: new THREE.Color(0.16, 0.18, 0.215) },
  uFogDensity: { value: 0.0045 },
  uSkyTop: { value: new THREE.Color(0.1, 0.125, 0.17) },
  // Independent daylight / night visibility weights.
  uSkyDay: { value: 0.3 },
  uSkyNight: { value: 0 },
  uSkyAmb: { value: new THREE.Color(0.1, 0.12, 0.155) },
  uGndAmb: { value: new THREE.Color(0.03, 0.03, 0.035) },

  uDesert: { value: 0 },
  uAnji: { value: 0 },
  uMeili: { value: 0 },
  uSunDir: { value: new THREE.Vector3(-0.22, 0.018, -1).normalize() },
  uSunColor: { value: new THREE.Color(0, 0, 0) },
  uLampColor: { value: new THREE.Color(1.0, 0.6, 0.28) },
  uWindowGlow: { value: 1 },

  uHeadPos: { value: new THREE.Vector3() },
  uHeadDir: { value: new THREE.Vector3(0, 0, -1) },
  uHeadColor: { value: new THREE.Color(0, 0, 0) },
  uHighBeam: { value: 0 },

  uTrafficHeadCount: { value: 0 },
  uTrafficHeadPos: { value: Array.from({ length: TRAFFIC_LIGHTS }, () => new THREE.Vector4()) },
  uTrafficHeadDir: { value: Array.from({ length: TRAFFIC_LIGHTS }, () => new THREE.Vector2(0, -1)) },
  uTrafficHeadColor: { value: Array.from({ length: TRAFFIC_LIGHTS }, () => new THREE.Color(0, 0, 0)) },

  uFlash: { value: 0 },
  uFlashDir: { value: new THREE.Vector2(1, 0) },

  uReflPass: { value: 0 },
  uRain: { value: 0.7 },
  uSnow: { value: 0 },
  uSnowCover: { value: 0 },
  uSnowTime: { value: 0 },
  uPixelAngle: { value: 0.001 },

  tNoise: { value: null },
};

export const shared = () => ({ ...G });
