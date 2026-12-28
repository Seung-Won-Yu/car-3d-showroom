// 시승 소리: 녹음 파일 없이 코드로 만든다. 엔진, 전기 모터, 타이어, 바람, 고깔, 게이트.
import { clamp, nextFrame, smooth } from "./motion.js";

const STORE = "showroom:sound";
const BASE = 3000; // 엔진 소리 한 토막을 만들 때의 회전수
const CYCLES = 10; // 한 토막에 담는 엔진 사이클 수. 하나하나 조금씩 달라야 기계음처럼 들리지 않는다.
const RATE = 44100; // 미리 만들어 두는 소리의 촘촘함. 장치와 달라도 브라우저가 맞춰 준다
const NEAR = { level: 1, pitch: 1 };
const LAG = 0.045; // 소리를 바꿀 때 걸리는 시간(초)

function stored() {
  try {
    return localStorage.getItem(STORE) !== "off";
  } catch {
    return true;
  }
}

// 늘 같은 소리가 나오도록 씨앗이 정해진 난수를 쓴다.
function dice(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// 실린더가 터질 때마다 배기관이 울리는 소리를 이어 붙인다. fires: 한 사이클(두 바퀴) 안에서 터지는 때(0~1)와 세기
function engineLoop({ fires, body = [], rasp = 0, tap = 0 }) {
  const rate = RATE;
  const cycle = Math.round((rate * 120) / BASE);
  const length = cycle * CYCLES;
  const out = new Float32Array(length);
  const random = dice(911);
  // 한 번 터질 때의 울림은 모두 같아서 미리 하나만 만들어 두고 옮겨 적는다.
  const ring = Math.round(rate * 0.03);
  const hum = new Float32Array(ring);
  const hiss = new Float32Array(ring);
  for (let i = 0; i < ring; i += 1) {
    const t = i / rate;
    const rise = Math.min(1, i / 12);
    for (const [hz, level, fade] of body) hum[i] += Math.sin(t * hz * Math.PI * 2) * level * Math.exp(-t * fade) * rise;
    hum[i] += tap * Math.exp(-t * 480) * rise;
    hiss[i] = rasp * Math.exp(-t * 420) * rise;
  }
  for (let c = 0; c < CYCLES; c += 1) {
    for (const [when, force] of fires) {
      const start = Math.round((c + when + (random() - 0.5) * 0.006) * cycle);
      const loud = force * (0.86 + random() * 0.28);
      for (let i = 0; i < ring; i += 1) out[(start + i + length) % length] += loud * (hum[i] + (random() - 0.5) * hiss[i]);
    }
  }
  let peak = 0;
  for (let i = 0; i < length; i += 1) peak = Math.max(peak, Math.abs(out[i]));
  for (let i = 0; i < length; i += 1) out[i] /= peak;
  return out;
}

function noiseLoop() {
  const out = new Float32Array(RATE * 2);
  const random = dice(74);
  for (let i = 0; i < out.length; i += 1) out[i] = random() * 2 - 1;
  return out;
}

// 한 번 만든 파형은 간직한다. 한가할 때 미리 만들어 두면 출발하는 순간에는 옮겨 담기만 한다.
const waves = new Map();
function wave(name) {
  if (!waves.has(name)) waves.set(name, name === "noise" ? noiseLoop() : engineLoop(VOICES[name]));
  return waves.get(name);
}

function bufferOf(context, name) {
  const samples = wave(name);
  const buffer = context.createBuffer(1, samples.length, RATE);
  buffer.copyToChannel(samples, 0);
  return buffer;
}

const even = (count) => Array.from({ length: count }, (_, i) => [i / count, 1]);

const FIVE = [[0, 1], [0.2, 0.74], [0.4, 0.92], [0.6, 0.66], [0.8, 0.85]];

// knock: 디젤이 달달거리는 소리. 터질 때마다 늘 같은 높이의 쇳소리를 짧게 연다. whistle: 압력을 따라 올라가는 터보 소리
const VOICES = {
  // 수평 대향 6기통: 고르게 터지고 높게 울린다
  flat6: { fires: even(6), body: [[210, 1, 95], [430, 0.7, 130], [890, 0.42, 190], [1750, 0.2, 300]], rasp: 0.9, low: 520, high: 5200, gain: 0.36 },
  // V8: 왼쪽과 오른쪽 배기관이 엇갈려 터져서 두근거린다
  v8: { fires: [[0, 1], [0.125, 0.62], [0.25, 0.95], [0.375, 0.5], [0.5, 0.72], [0.625, 1], [0.75, 0.55], [0.875, 0.86]], body: [[92, 1, 55], [185, 0.8, 80], [370, 0.45, 130], [760, 0.2, 220]], rasp: 0.7, low: 320, high: 2600, gain: 0.34 },
  // 직렬 5기통 디젤: 실린더마다 세기가 달라 털털거리고 낮게 울린다
  diesel: { fires: FIVE, body: [[205, 0.8, 58], [410, 0.9, 90], [830, 0.7, 150], [1500, 0.34, 260]], rasp: 0.6, low: 560, high: 2000, gain: 0.34, knock: "clatter", whistle: 0.05 },
  clatter: { fires: FIVE, tap: 1 },
};

// 전기 모터: 속도에 맞춰 올라가는 몇 가닥의 소리. [m/s마다 올라가는 Hz, 세기, 모양]
const MOTORS = {
  sport: { tones: [[19, 0.5, "sawtooth"], [28.6, 0.34, "triangle"], [57, 0.12, "sine"], [9.5, 0.7, "triangle"]], floor: 58, cut: 1900, gain: 0.26 },
  city: { tones: [[31, 0.3, "sine"], [62.3, 0.18, "sine"], [124.8, 0.07, "sine"], [15.5, 0.24, "triangle"]], floor: 70, cut: 3400, gain: 0.32, road: 1.7 }, // 엔진 소리가 없어서 타이어와 바람 소리가 더 들린다
};

export class Sound {
  // onReady: 소리가 막 켜졌을 때 부른다. 서 있으면 다음 그리기가 없어서 한 번 더 맞춰 줘야 한다.
  // tape: 영상에 넣을 소리를 따로 구울 때 { context, voice, seconds }
  constructor(onReady, tape) {
    if (tape) {
      this.on = this.taping = true;
      this.build(tape.context);
      this.tune(tape.voice);
      this.master.gain.value = 0.8;
      this.master.gain.setTargetAtTime(0, Math.max(0, tape.seconds - 0.4), 0.1);
      return;
    }
    this.onReady = onReady;
    this.on = stored();
    this.playing = false;
    document.addEventListener("visibilitychange", () => this.settle());
  }

  set(on) {
    this.on = on;
    try {
      localStorage.setItem(STORE, on ? "on" : "off");
    } catch {
      // 이번에 고른 것만 쓴다
    }
    if (on && this.playing) this.wake();
    this.settle();
  }

  // 소리 장치를 처음 여는 데 0.2초쯤 걸려서 화면이 멈춘다. 장치 목록을 한 번 물어 두면 뒤에서 미리 열린다.
  // 권한을 묻지 않고, 받은 목록은 쓰지 않는다.
  async prepare(voice) {
    if (!this.on) return;
    if (!this.context) navigator.mediaDevices?.enumerateDevices?.().catch(() => {});
    for (const name of ["noise", voice, VOICES[voice]?.knock]) {
      await nextFrame();
      if (name === "noise" || VOICES[name]) wave(name);
    }
  }

  // 사람이 누른 순간에 불러야 브라우저가 소리를 허락한다.
  start(voice) {
    this.playing = true;
    this.voice = voice;
    if (this.on) this.wake();
    this.settle();
  }

  stop() {
    this.playing = false;
    this.settle();
  }

  wake() {
    const Context = window.AudioContext ?? window.webkitAudioContext;
    if (!Context) return;
    if (!this.context) this.build(new Context({ latencyHint: "interactive" }));
    if (this.tuned !== this.voice) this.tune(this.voice);
  }

  // 들려줄 때만 켜 둔다. 작아진 뒤에 멈춰서 툭 끊기지 않는다.
  settle() {
    if (!this.context) return;
    const heard = this.on && this.playing && !document.hidden;
    const { currentTime } = this.context;
    this.master.gain.setTargetAtTime(heard ? 0.8 : 0, currentTime, 0.06);
    clearTimeout(this.sleep);
    if (heard) this.context.resume().then(this.onReady, () => {});
    else this.sleep = setTimeout(() => this.context.suspend().catch(() => {}), 400);
  }

  build(context) {
    this.context = context;
    const node = (kind, values = {}) => {
      const made = context[`create${kind}`]();
      for (const [key, value] of Object.entries(values)) {
        if (made[key] instanceof AudioParam) made[key].value = value;
        else made[key] = value;
      }
      return made;
    };
    this.node = node;
    const press = node("DynamicsCompressor", { threshold: -14, ratio: 5, attack: 0.004, release: 0.16 });
    this.master = node("Gain", { gain: 0 });
    press.connect(this.master).connect(context.destination);
    this.bus = press;
    // 운전석에서는 유리와 문을 지나온 만큼 둔하게 들린다
    this.wall = node("BiquadFilter", { type: "lowpass", frequency: 18000, Q: 0.4 });
    this.space = node("Gain", { gain: 1 }); // 다시 볼 때 카메라에서 먼 만큼 작게 들린다
    this.wall.connect(this.space).connect(press);

    this.noise = bufferOf(context, "noise");
    const hush = (filter, values) => {
      const source = node("BufferSource", { buffer: this.noise, loop: true });
      const shape = node("BiquadFilter", { type: filter, ...values });
      const level = node("Gain", { gain: 0 });
      source.connect(shape).connect(level).connect(this.wall);
      source.start();
      return { source, shape, level };
    };
    this.road = hush("lowpass", { frequency: 260, Q: 0.5 });
    this.wind = hush("bandpass", { frequency: 700, Q: 0.4 });
    this.rough = hush("bandpass", { frequency: 150, Q: 0.8 });
    // 타이어가 우는 소리: 좁은 띠 두 개를 겹친다
    this.squeal = [[1080, 11], [1390, 14]].map(([frequency, Q]) => hush("bandpass", { frequency, Q }));
  }

  tune(voice) {
    this.engine?.stop();
    this.engine = VOICES[voice] ? this.makeEngine(voice) : this.makeMotor(MOTORS[voice]);
    this.tuned = voice;
  }

  makeEngine(name) {
    const { context, node } = this;
    const voice = VOICES[name];
    const source = node("BufferSource", { buffer: bufferOf(context, name), loop: true });
    const tone = node("BiquadFilter", { type: "lowpass", frequency: voice.low, Q: 0.7 });
    const level = node("Gain", { gain: 0 });
    const curve = Float32Array.from({ length: 513 }, (_, i) => Math.tanh(((i - 256) / 256) * 2.2));
    source.connect(node("WaveShaper", { curve })).connect(tone).connect(level).connect(this.wall);
    source.start();
    const extra = [voice.knock && this.makeKnock(voice.knock), voice.whistle && this.makeWhistle(voice.whistle)].filter(Boolean);
    return {
      play: ({ rpm, redline, load, boost }, set) => {
        const high = clamp(rpm / redline, 0, 1);
        set(source.playbackRate, rpm / BASE);
        set(tone.frequency, voice.low + (voice.high - voice.low) * (0.12 + load * 0.88) * (0.25 + high * 0.75));
        set(level.gain, voice.gain * (0.34 + load * 0.5 + high * 0.24));
        for (const part of extra) part.play({ rpm, high, load, boost }, set);
      },
      stop: () => (source.stop(), level.disconnect(), extra.forEach((part) => part.stop())),
    };
  }

  // 회전수가 낮을 때 또렷하고, 올라가면 엔진 소리에 묻힌다
  makeKnock(name) {
    const { context, node } = this;
    const source = node("BufferSource", { buffer: bufferOf(context, name), loop: true });
    const metal = node("BufferSource", { buffer: this.noise, loop: true });
    const gate = node("Gain", { gain: 0 });
    const level = node("Gain", { gain: 0 });
    for (const [frequency, Q, loud] of [[980, 4, 1], [1900, 4, 0.8], [3300, 4, 0.5]]) {
      metal.connect(node("BiquadFilter", { type: "bandpass", frequency, Q })).connect(node("Gain", { gain: loud })).connect(gate);
    }
    source.connect(gate.gain);
    gate.connect(level).connect(this.wall);
    source.start();
    metal.start();
    return {
      play: ({ rpm, high, load }, set) => {
        set(source.playbackRate, rpm / BASE);
        set(level.gain, 1.2 * (0.6 + load * 0.4) * (1 - high * 0.7));
      },
      stop: () => (source.stop(), metal.stop(), level.disconnect()),
    };
  }

  makeWhistle(loud) {
    const { node } = this;
    const string = node("Oscillator", { type: "sine", frequency: 1800 });
    const breath = node("BufferSource", { buffer: this.noise, loop: true });
    const throat = node("BiquadFilter", { type: "bandpass", frequency: 1800, Q: 2.5 });
    const level = node("Gain", { gain: 0 });
    string.connect(node("Gain", { gain: 0.16 })).connect(level);
    breath.connect(throat).connect(level).connect(this.wall);
    string.start();
    breath.start();
    return {
      play: ({ high, boost }, set) => {
        const hz = 1700 + 3300 * boost + 1500 * high;
        set(string.frequency, hz);
        set(throat.frequency, hz * 0.8);
        set(level.gain, loud * boost ** 1.6 * 2);
      },
      stop: () => (string.stop(), breath.stop(), level.disconnect()),
    };
  }

  makeMotor(voice) {
    const { context, node } = this;
    const tone = node("BiquadFilter", { type: "lowpass", frequency: voice.cut, Q: 0.5 });
    const level = node("Gain", { gain: 0 });
    tone.connect(level).connect(this.wall);
    const strings = voice.tones.map(([rise, loud, type]) => {
      const string = node("Oscillator", { type, frequency: voice.floor });
      string.connect(node("Gain", { gain: loud })).connect(tone);
      string.start(context.currentTime);
      return { string, rise };
    });
    return {
      road: voice.road,
      play: ({ speed, load, charge }, set) => {
        for (const { string, rise } of strings) set(string.frequency, voice.floor * (rise / strings[0].rise) + speed * rise);
        set(level.gain, voice.gain * smooth(speed, 0, 3) * (0.35 + Math.max(load, charge * 0.8) * 0.65));
      },
      stop: () => (strings.forEach(({ string }) => string.stop()), level.disconnect()),
    };
  }

  // 매 프레임 달리는 모습에 맞춘다. ear는 다시 볼 때 카메라에서 들리는 크기와 높이
  follow({ rpm, redline, load, boost, charge, speed, slide, off, seated, ear = NEAR }, currentTime = this.context?.currentTime) {
    if (!this.engine || (this.context.state !== "running" && !this.taping) || !this.on) return;
    const set = (param, value) => param.setTargetAtTime(value, currentTime, LAG);
    set(this.space.gain, ear.level);
    this.engine.play({ rpm: rpm * ear.pitch, redline, load, boost, charge, speed: speed * ear.pitch }, set);
    const { road = 1 } = this.engine;
    set(this.wall.frequency, seated ? 1500 : 18000);
    set(this.road.level.gain, 0.16 * road * smooth(speed, 1, 26));
    set(this.wind.level.gain, 0.05 * road * smooth(speed, 12, 36));
    set(this.rough.level.gain, off ? 0.7 * smooth(speed, 0.5, 9) : 0);
    const cry = off ? 0 : smooth(slide, 0.12, 0.75) * smooth(speed, 2, 9);
    this.squeal.forEach(({ shape, level }, i) => {
      set(level.gain, cry * (i ? 0.7 : 1.1));
      set(shape.frequency, (i ? 1390 : 1080) * (0.9 + speed * 0.006 + slide * 0.06));
    });
  }

  // 짧게 한 번 나는 소리
  strike(make) {
    if (!this.on || this.context?.state !== "running") return;
    make(this.context, this.context.currentTime);
  }

  // 고깔이나 상자, 벽에 툭 부딪히는 소리. speed는 부딪힌 빠르기, tone은 물건이 울리는 높이
  hit(speed, tone = 196) {
    this.strike((context, at) => {
      const loud = 0.35 + clamp(speed / 25, 0, 1) * 0.5;
      const puff = this.node("BufferSource", { buffer: this.noise });
      const shape = this.node("BiquadFilter", { type: "bandpass", frequency: 420 + tone, Q: 1.4 });
      const level = this.node("Gain", { gain: 0 });
      level.gain.setValueAtTime(loud, at);
      level.gain.exponentialRampToValueAtTime(0.001, at + 0.13);
      puff.connect(shape).connect(level).connect(this.bus);
      puff.start(at, Math.random(), 0.16);
      this.note(tone, at, 0.12, loud * 0.5, tone * 0.6);
    });
  }

  gate(finished) {
    this.strike((context, at) => {
      if (!finished) return this.note(988, at, 0.09, 0.07);
      [659, 880, 1319].forEach((hz, i) => this.note(hz, at + i * 0.1, 0.24, 0.11));
    });
  }

  note(hz, at, long, loud, to = hz) {
    const string = this.node("Oscillator", { type: "sine" });
    const level = this.node("Gain", { gain: 0 });
    string.frequency.setValueAtTime(hz, at);
    string.frequency.exponentialRampToValueAtTime(to, at + long);
    level.gain.setValueAtTime(0, at);
    level.gain.linearRampToValueAtTime(loud, at + 0.006);
    level.gain.exponentialRampToValueAtTime(0.0008, at + long);
    string.connect(level).connect(this.bus);
    string.start(at);
    string.stop(at + long + 0.02);
  }
}
