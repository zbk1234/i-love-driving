import * as THREE from 'three';
import { DASHBOARD_ROBOT } from '../config.js';

export function createDashboardRobot(group, { random = Math.random, reducedMotion = false } = {}) {
  const { POS, SCALE, HEAD_SCALE, HEAD_INSET } = DASHBOARD_ROBOT;
  const head = group.getObjectByName('head-assembly');
  // GLB 的 pivot 是关节注释，不是 Three.js 的容器枢轴，球心高度改由外壳半径确定。
  head.pivot = null;
  head.scale.setScalar(HEAD_SCALE);
  const eyes = ['eye-left', 'eye-right'].map((name) => group.getObjectByName(name));
  const eyeHeights = eyes.map((eye) => eye.scale.y);
  const mount = group.getObjectByName('mount');
  const mountTop = new THREE.Box3().setFromObject(mount).max.y;
  const housing = head.getObjectByName('root-mesh');
  housing.geometry.computeBoundingBox();
  head.position.y = mountTop + housing.geometry.boundingBox.max.y * HEAD_SCALE - HEAD_INSET / SCALE;
  const foot = mount.getObjectByName('mount-mesh');
  foot.material.dispose();
  foot.material = housing.material;
  group.position.set(...POS);
  group.scale.setScalar(SCALE);

  const eyeMaterials = [];
  group.traverse((mesh) => {
    if (!mesh.isMesh) return;
    mesh.castShadow = !mesh.material.transparent && mesh.material.name !== 'eyes';
    mesh.receiveShadow = mesh.material.name !== 'eyes';
    if (mesh.material.transparent) mesh.material.depthWrite = false;
    if (mesh.material.name === 'eyes') eyeMaterials.push(mesh.material);
  });

  head.rotation.reorder('YXZ');
  const restPitch = head.rotation.x;
  head.rotation.y = -0.22;
  const from = head.quaternion.clone();
  const target = head.quaternion.clone();
  const pose = new THREE.Euler(0, 0, 0, 'YXZ');
  let time = 0;
  let lookStart = 0;
  let lookDuration = 1;
  let nextLook = 1.5 + random() * 2;
  let nextBlink = 2.5 + random() * 4;
  let blinkStart = -1;

  function update(dt, gain = 1) {
    for (const material of eyeMaterials) material.emissiveIntensity = 2.4 * gain;
    if (dt <= 0) return;
    time += dt;

    if (!reducedMotion) {
      if (time >= nextLook) {
        from.copy(head.quaternion);
        pose.set(restPitch + (random() - 0.5) * 0.18, -0.16 + (random() - 0.5) * 0.64, 0);
        target.setFromEuler(pose);
        lookStart = time;
        lookDuration = 1.4 + random() * 1.2;
        nextLook = time + lookDuration + 3 + random() * 4;
      }
      const blend = THREE.MathUtils.smootherstep((time - lookStart) / lookDuration, 0, 1);
      head.quaternion.slerpQuaternions(from, target, blend);
    }

    if (blinkStart < 0 && time >= nextBlink) blinkStart = time;
    let openness = 1;
    if (blinkStart >= 0) {
      const phase = time - blinkStart;
      if (phase < 0.09) openness = 1 - THREE.MathUtils.smoothstep(phase, 0, 0.09);
      else if (phase < 0.13) openness = 0;
      else if (phase < 0.3) openness = THREE.MathUtils.smoothstep(phase, 0.13, 0.3);
      else {
        blinkStart = -1;
        nextBlink = time + 2.5 + random() * 4;
      }
    }
    eyes.forEach((eye, i) => { eye.scale.y = eyeHeights[i] * Math.max(0.06, openness); });
  }

  return { group, update };
}
