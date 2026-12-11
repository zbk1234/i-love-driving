import { G } from './globals.js';
import { MEILI_SUN_DIR } from '../config.js';

export const TIMES = ['dusk', 'night', 'day'];
export const RAINS = [
  { key: 'light', name: '小雨', v: 0.28 },
  { key: 'mid', name: '中雨', v: 0.55 },
  { key: 'heavy', name: '大雨', v: 0.8 },
  { key: 'storm', name: '暴雨', v: 1.0 },
];

export const SNOWS = [
  { name: '晴朗无雪', v: 0 },
  { name: '小雪', v: 0.25 },
  { name: '中雪', v: 0.55 },
  { name: '大雪', v: 0.9 },
];

const PRESETS = {
  dusk: {
    name: '傍晚',
    skyDay: 0.3,
    skyNight: 0,
    skyTop: [0.085, 0.105, 0.15],
    fog: [0.15, 0.17, 0.205],
    skyAmb: [0.095, 0.115, 0.15],
    gndAmb: [0.028, 0.028, 0.033],
    lamp: 1.0,
    window: 1.0,
    head: 600,
    exposure: 1.05,
    bloom: 0.6,
    cabin: 1.0,
    fogK: 1.0,
    screens: 1.25,
  },
  night: {
    name: '夜晚',
    skyDay: 0,
    skyNight: 1,
    skyTop: [0.014, 0.016, 0.023],
    fog: [0.046, 0.043, 0.045],
    skyAmb: [0.02, 0.022, 0.03],
    gndAmb: [0.008, 0.008, 0.009],
    lamp: 1.0,
    window: 0.85,
    head: 600,
    exposure: 1.3,
    bloom: 0.75,
    cabin: 1.0,
    fogK: 0.85,
    screens: 0.9,
  },
  // 大雨的白天：天是铅灰色的，能见度很低，车都开着灯
  day: {
    name: '白天',
    skyDay: 1,
    skyNight: 0,
    skyTop: [0.3, 0.33, 0.37],
    fog: [0.4, 0.43, 0.46],
    skyAmb: [0.33, 0.35, 0.38],
    gndAmb: [0.1, 0.1, 0.1],
    lamp: 0.0,
    window: 0.12,
    head: 320,
    exposure: 0.92,
    bloom: 0.3,
    cabin: 2.2,
    fogK: 1.7,
    screens: 2.4,
  },
};

const DESERT = {
  name: '落日蓝调',
  skyDay: 0.4,
  skyNight: 0,
  skyTop: [0.035, 0.085, 0.23],
  fog: [0.22, 0.235, 0.36],
  skyAmb: [0.18, 0.25, 0.43],
  gndAmb: [0.075, 0.09, 0.15],
  lamp: 0,
  window: 0,
  head: 180,
  exposure: 1.08,
  bloom: 0.3,
  cabin: 1.5,
  fogK: 0.18,
  screens: 1.25,
};

const ANJI = {
  name: '多云转阴',
  skyDay: 1,
  skyNight: 0,
  skyTop: [0.25, 0.34, 0.40],
  fog: [0.43, 0.53, 0.56],
  skyAmb: [0.43, 0.53, 0.47],
  gndAmb: [0.085, 0.135, 0.078],
  lamp: 0,
  window: 0,
  head: 150,
  exposure: 1.02,
  bloom: 0.18,
  cabin: 1.65,
  fogK: 0.08,
  screens: 2.0,
};

const MEILI = {
  day: {
    name: '日照金山', skyDay: 1, skyNight: 0,
    skyTop: [0.017, 0.054, 0.24], fog: [0.053, 0.108, 0.27],
    skyAmb: [0.22, 0.29, 0.42], gndAmb: [0.1, 0.14, 0.22],
    lamp: 0, window: 0, head: 100, exposure: 1.02, bloom: 0.2,
    cabin: 1.6, fogK: 0.004, screens: 1.8,
  },
  night: {
    name: '雪山星河', skyDay: 0, skyNight: 1,
    skyTop: [0.003, 0.008, 0.026], fog: [0.018, 0.03, 0.065],
    skyAmb: [0.012, 0.021, 0.046], gndAmb: [0.004, 0.009, 0.021],
    lamp: 0, window: 0, head: 450, exposure: 1.22, bloom: 0.24,
    cabin: 1.1, fogK: 0.006, screens: 0.8,
  },
};

const LAMP_TINT = [1.0, 0.6, 0.28];
const KEYS3 = ['skyTop', 'fog', 'skyAmb', 'gndAmb'];
const KEYS1 = ['skyDay', 'skyNight', 'lamp', 'window', 'head', 'exposure', 'bloom', 'cabin', 'fogK', 'screens'];

export class Environment {
  constructor(time, rain = 2) {
    this.scene = 'city';
    this.time = TIMES.includes(time) ? time : 'night';
    this.meiliTime = time === 'night' ? 'night' : 'day';
    this.rainIndex = rain;
    this.rain = RAINS[rain].v;
    this.snowIndex = 0;
    this.snow = 0;
    this.snowCover = 0;
    this.snowTime = 0;
    this.cur = structuredClone(PRESETS[this.time]);
    this.flash = 0;
    this._pulses = [];
    this._nextFlash = 12 + Math.random() * 14;
    this.onThunder = null; // (delaySeconds, strength) => void
    this.apply();
  }

  get isDesert() {
    return this.scene === 'desert';
  }
  get isAnji() {
    return this.scene === 'anji';
  }
  get isMeili() {
    return this.scene === 'meili';
  }
  get isDry() {
    return this.isDesert || this.isMeili;
  }
  get preset() {
    return this.isDesert ? DESERT : this.isAnji ? ANJI : this.isMeili ? MEILI[this.meiliTime] : PRESETS[this.time];
  }
  get rainTarget() {
    return this.isDry ? 0 : RAINS[this.isAnji ? 0 : this.rainIndex].v;
  }
  get snowTarget() {
    return this.isMeili ? SNOWS[this.snowIndex].v : 0;
  }
  get sceneName() {
    return this.isDesert ? '美国沙漠 · 日落公路' : this.isAnji ? '中国安吉 · 竹海山路' : this.isMeili ? '中国云南 · 梅里雪山' : '雨夜城市 · 高架公路';
  }
  get timeName() {
    return this.preset.name;
  }
  get rainName() {
    return this.isMeili ? SNOWS[this.snowIndex].name : this.isDesert ? '晴朗无雨' : RAINS[this.isAnji ? 0 : this.rainIndex].name;
  }

  setScene(scene) {
    this.scene = scene;
    this.cur = structuredClone(this.preset);
    this.rain = this.rainTarget;
    this.snow = this.snowTarget;
    this.snowCover = 0;
    this.snowTime = 0;
    this.flash = 0;
    this._pulses.length = 0;
    this._nextFlash = 12 + Math.random() * 14;
    this.apply();
    return this.sceneName;
  }

  cycleTime() {
    if (this.scene === 'city') this.time = TIMES[(TIMES.indexOf(this.time) + 1) % TIMES.length];
    if (this.isMeili) this.meiliTime = this.meiliTime === 'day' ? 'night' : 'day';
    return this.timeName;
  }
  cycleRain() {
    if (this.scene === 'city') this.rainIndex = (this.rainIndex + 1) % RAINS.length;
    if (this.isMeili) {
      this.snowIndex = (this.snowIndex + 1) % SNOWS.length;
      if (this.snowTarget > 0 && this.snowCover < 1e-4 && this.snow < 0.001) this.snowTime = 0;
    }
    return this.rainName;
  }

  triggerLightning() {
    if (this.scene !== 'city') return;
    const base = 0.5 + Math.random() * 0.5;
    const n = 2 + Math.floor(Math.random() * 3);
    let t = 0;
    for (let i = 0; i < n; i++) {
      this._pulses.push({ t, a: base * (0.4 + Math.random() * 0.6), d: 0.05 + Math.random() * 0.1 });
      t += 0.06 + Math.random() * 0.16;
    }
    const ang = Math.random() * Math.PI * 2;
    G.uFlashDir.value.set(Math.cos(ang), Math.sin(ang));
    this.onThunder?.(0.9 + Math.random() * 2.6, base);
  }

  update(dt) {
    const target = this.preset;
    const k = 1 - Math.exp(-dt / 0.9);
    for (const key of KEYS3) for (let i = 0; i < 3; i++) this.cur[key][i] += (target[key][i] - this.cur[key][i]) * k;
    for (const key of KEYS1) this.cur[key] += (target[key] - this.cur[key]) * k;
    this.rain += (this.rainTarget - this.rain) * (1 - Math.exp(-dt / 2.5));
    const snowTarget = this.snowTarget;
    this.snow += (snowTarget - this.snow) * (1 - Math.exp(-dt / 1.5));
    const snowTau = snowTarget > this.snowCover ? 22 : 45;
    this.snowCover += (snowTarget - this.snowCover) * (1 - Math.exp(-dt / snowTau));
    if (snowTarget > 0) this.snowTime += dt;

    // ---- 闪电：雨够大才会有
    this._nextFlash -= dt;
    if (this._nextFlash <= 0) {
      if (this.rain > 0.6) this.triggerLightning();
      this._nextFlash = (this.rain > 0.9 ? 9 : 16) + Math.random() * 22;
    }
    let f = 0;
    for (const p of this._pulses) {
      p.t -= dt;
      if (p.t <= 0) f += p.a * Math.exp(p.t / p.d);
    }
    this._pulses = this._pulses.filter((p) => p.t > -1.2);
    this.flash = f;
    this.apply();
  }

  apply() {
    const c = this.cur;
    G.uDesert.value = this.isDesert ? 1 : 0;
    G.uAnji.value = this.isAnji ? 1 : 0;
    G.uMeili.value = this.isMeili ? 1 : 0;
    if (this.isMeili) {
      G.uSunDir.value.set(...MEILI_SUN_DIR).normalize();
      const day = c.skyDay;
      G.uSunColor.value.setRGB(0.035 + 2.365 * day, 0.065 + 0.515 * day, 0.12 - 0.085 * day);
    } else {
      G.uSunDir.value.set(-0.22, 0.018, -1).normalize();
      G.uSunColor.value.setRGB(0.9, 0.32, 0.12).multiplyScalar(this.isDesert ? 1 : 0);
    }
    G.uSkyTop.value.setRGB(...c.skyTop);
    G.uSkyDay.value = c.skyDay;
    G.uSkyNight.value = c.skyNight;
    G.uFogColor.value.setRGB(...c.fog);
    G.uSkyAmb.value.setRGB(...c.skyAmb);
    G.uGndAmb.value.setRGB(...c.gndAmb);
    G.uLampColor.value.setRGB(LAMP_TINT[0] * c.lamp, LAMP_TINT[1] * c.lamp, LAMP_TINT[2] * c.lamp);
    G.uWindowGlow.value = c.window;
    G.uRain.value = this.rain;
    G.uSnow.value = this.isMeili ? this.snow : 0;
    G.uSnowCover.value = this.isMeili ? this.snowCover : 0;
    G.uSnowTime.value = this.isMeili ? this.snowTime : 0;
    G.uFogDensity.value = 0.0036 * (0.7 + 0.95 * this.rain) * c.fogK + G.uSnow.value * 0.00014;
    G.uFlash.value = this.flash;
  }
}
