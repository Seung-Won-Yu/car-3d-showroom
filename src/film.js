// 다시 보기를 영상 파일로 만든다. 화면을 녹화하지 않고 한 장씩 그려서 넣으므로, 느린 기기에서도 끊기지 않는 영상이 나온다.
import { $, handheld } from "./dom.js";
import { inker } from "./finder.js";
import { mp4 } from "./mp4.js";
import { Sound } from "./sound.js";

const RATE = 48_000;
const CODECS = ["avc1.64002a", "avc1.4d002a", "avc1.42002a", "avc1.640028"];
// 셔터가 열린 동안(한 장의 반)을 여러 번 나눠 그려 겹치면 빠른 것이 흐른다. steps: 한 장을 나누는 수, open: 그중 그리는 수
const DESK = { fps: 60, steps: 14, open: 7, bitrate: 12e6 };
const PHONE = { fps: 30, steps: 12, open: 6, bitrate: 8e6 };
const PICK = { lead: 2, wheel: 1.6, crane: 2, seat: 1.8 }; // 짧은 영상에 한 번씩 넣는 장면과 길이(초)

export const filmable = () => Boolean(window.VideoEncoder && window.VideoFrame);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 화면을 멈춰 세우지 않고 다음 일로 넘어간다. 다른 탭에 가 있어도 이어진다
const breathe = () => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => (port1.close(), resolve());
  port2.postMessage(0);
});

// 짧은 영상: 출발, 가장 빠르게 지나가는 길가, 서로 다른 장면들, 결승선
function highlights(replay) {
  const { shots, ran, end } = replay;
  const middle = shots.slice(1, -1);
  const sides = middle.filter(({ kind }) => kind === "side").sort((a, b) => replay.paceAt(b.to - 1.2) - replay.paceAt(a.to - 1.2)).slice(0, 2);
  const others = Object.keys(PICK).map((kind) => middle.find((shot) => shot.kind === kind && shot.to - shot.from > PICK[kind] + 0.3)).filter(Boolean);
  const cuts = [...sides.map(({ from, to }) => ({ from: Math.max(from, to - 2.2), to })), ...others.map(({ kind, from }) => ({ from: from + 0.2, to: from + 0.2 + PICK[kind] }))];
  return [{ from: 0.3, to: 2.4 }, ...cuts.sort((a, b) => a.from - b.from), { from: shots.at(-1).from + 0.2, to: Math.min(end, ran + 1) }];
}

export class Film {
  constructor(stage, player, finder, lens) {
    Object.assign(this, { stage, player, finder, lens });
    this.on = false;
    this.shape = [9, 16];
    this.go = $("#film-go");
    this.picks = [$("#film-shape"), $("#film-long")];
    finder.shapes("#film-shape", (shape) => {
      this.shape = shape;
      this.onShape();
    });
    stage.renderer.domElement.addEventListener("webglcontextlost", () => (this.broken = new Error("그림판을 잃었습니다")));
    this.go.addEventListener("click", () => (this.making ? this.cancel() : this.make()));
  }

  open(subject) {
    this.on = true;
    this.subject = subject;
    this.finder.hide();
    this.finder.onAgain = () => this.again();
    this.player.toggle(true);
  }

  close() {
    this.on = false;
    this.cancel();
    this.finder.hide();
    this.player.replay.window = null;
  }

  // 미리 보기는 네모 안에 맞춘 구도로 틀어 둔다
  fit(frame, gap) {
    const out = this.finder.fit(frame, this.shape, gap);
    this.player.replay.window = { ...this.finder.crop, full: frame };
    this.monitor(this.making);
    return out;
  }

  // 만드는 동안에는 그림판을 네모 자리에 옮겨서, 지금 그리는 장면이 그 안에 보인다
  monitor(on) {
    const { x, y, width, height } = this.finder.crop;
    this.stage.renderer.domElement.style.cssText = on ? `left: ${x}px; top: ${y}px; width: ${width}px; height: ${height}px` : "";
  }

  again() {
    this.finder.hide();
    this.player.toggle(true);
    this.go.focus({ preventScroll: true });
  }

  // 압축하던 것도 바로 그만둔다. 기다리던 곳에서는 오류가 나고 make가 정리한다
  cancel() {
    this.stopped = true;
    this.quit?.();
    this.shut();
  }

  shut() {
    if (this.picture && this.picture.encoder.state !== "closed") this.picture.encoder.close();
    this.picture = null;
  }

  // 만드는 동안에는 모양과 길이를 바꾸지 못한다
  busy(on) {
    this.making = on;
    this.go.textContent = on ? "그만두기" : "만들기";
    for (const pick of this.picks) pick.disabled = on;
  }

  // 기기가 압축할 수 있는 가장 좋은 것을 고른다. 1080을 못 하면 720으로 낮춘다
  async encoder([w, h], { fps, bitrate: full }) {
    for (const short of [1080, 720]) {
      const [width, height] = [w, h].map((side) => Math.round((side * short) / Math.min(w, h) / 2) * 2);
      const bitrate = Math.round(full * Math.min(1, (width * height) / (1080 * 1920)));
      for (const codec of CODECS) {
        const config = { codec, width, height, framerate: fps, bitrate, avc: { format: "avc" } };
        const { supported } = await VideoEncoder.isConfigSupported(config).catch(() => ({}));
        if (!supported) continue;
        const out = { width, height, chunks: [] };
        out.encoder = new VideoEncoder({ output: (chunk, meta) => this.store(out, chunk, meta), error: (error) => (this.broken = error) });
        out.encoder.configure(config);
        return out;
      }
    }
    throw new Error("이 브라우저는 mp4 영상을 만들지 못합니다");
  }

  store(out, chunk, meta) {
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    out.config = { ...out.config, ...meta?.decoderConfig };
    out.chunks.push({ type: chunk.type, timestamp: chunk.timestamp, data });
  }

  // 소리를 못 만들면 null. 그래도 영상은 남긴다
  async voice(tape) {
    if (!tape || !window.AudioEncoder) return null;
    let broken = false;
    const samples = await tape.context.startRendering();
    for (const codec of ["mp4a.40.2", "opus"]) {
      const config = { codec, sampleRate: RATE, numberOfChannels: 1, bitrate: 128_000 };
      const { supported } = await AudioEncoder.isConfigSupported(config).catch(() => ({}));
      if (!supported) continue;
      const out = { chunks: [], config };
      const encoder = new AudioEncoder({ output: (chunk, meta) => this.store(out, chunk, meta), error: () => (broken = true) });
      encoder.configure(config);
      const wave = samples.getChannelData(0);
      for (let at = 0; at < wave.length; at += RATE / 10) {
        const part = wave.slice(at, at + RATE / 10);
        const data = new AudioData({ format: "f32-planar", sampleRate: RATE, numberOfFrames: part.length, numberOfChannels: 1, timestamp: Math.round((at / RATE) * 1e6), data: part });
        encoder.encode(data);
        data.close();
      }
      await encoder.flush();
      encoder.close();
      return !broken && (out.config.description || codec === "opus") ? out : null;
    }
    return null;
  }

  // 그만두었으면 true. 만들다 잘못된 것이 있으면 오류를 낸다
  get over() {
    if (!this.stopped && this.broken) throw this.broken;
    return this.stopped;
  }

  async make() {
    if (this.making) return;
    const { stage, player, finder } = this;
    const { replay } = player;
    const back = { time: replay.time, look: replay.look, slow: replay.slow };
    this.busy(true);
    this.stopped = false;
    this.broken = null;
    const quit = new Promise((resolve) => (this.quit = resolve));
    finder.say("");
    finder.progress(0);
    player.quiet(true);
    stage.filming = true;
    const sheet = document.createElement("canvas");
    try {
      const way = handheld.matches ? PHONE : DESK;
      const picture = (this.picture = await this.encoder(this.shape, way));
      if (this.over) return;
      const { width, height } = Object.assign(sheet, { width: picture.width, height: picture.height });
      const { cuts, total } = this.script(way.fps, { width, height });
      const seconds = total / way.fps;
      const tape = window.OfflineAudioContext ? new Sound(null, { context: new OfflineAudioContext(1, Math.ceil(seconds * RATE), RATE), voice: stage.car.spec.engine.voice, seconds }) : null;
      const pen = sheet.getContext("2d", { alpha: false });
      let count = 0;
      for (const { from, frames } of cuts) {
        replay.seek(from);
        replay.playing = true;
        replay.step(0);
        for (let i = 0; i < frames; i += 1) {
          if (this.over) return;
          this.expose(way, count / way.fps, width, height);
          pen.drawImage(stage.renderer.domElement, 0, 0, width, height);
          this.letter(pen, width, height, Math.min(1, (total - count) / (way.fps * 0.35)));
          tape?.follow(replay.heard, count / way.fps);
          await this.encode(sheet, count, way.fps, i === 0);
          count += 1;
          this.report(count / total);
          await breathe();
        }
      }
      await picture.encoder.flush();
      const audio = await Promise.race([this.voice(tape).catch(() => null), quit]);
      if (this.over) return;
      await finder.show(mp4({ video: picture, audio, seconds }), `${this.subject.file}.mp4`);
      if (tape && !audio) finder.say("이 브라우저에서는 소리 없이 만들어요.");
    } catch (error) {
      if (this.stopped) return;
      console.error(error);
      finder.say("영상을 만들지 못했어요. 다른 브라우저에서 열어 보세요.");
    } finally {
      sheet.width = sheet.height = 0;
      this.restore(back);
    }
  }

  // 무엇을 몇 장 찍을지 정하고, 다시 보기와 그림판을 영상의 크기로 맞춘다
  script(fps, size) {
    const { replay } = this.player;
    const { renderer } = this.stage;
    const short = $("#film-long input:checked").value === "short";
    replay.slow = false;
    if (short) replay.look = "tv";
    replay.window = null;
    replay.frame = { ...size, top: 0, bottom: 0 };
    this.monitor(true);
    renderer.setPixelRatio(1);
    renderer.setSize(size.width, size.height, false);
    Object.assign(this.lens, { radius: 0, nudge: null });
    const cuts = (short ? highlights(replay) : [{ from: 0, to: replay.end }]).map(({ from, to }) => ({ from, frames: replay.lengthOf(from, to, 1 / fps) }));
    return { cuts, total: cuts.reduce((sum, { frames }) => sum + frames, 0) };
  }

  // 한 장을 찍는다. 셔터가 열린 동안만 그리고, 나머지 동안에는 시간만 흐른다
  expose({ fps, steps, open }, now, width, height) {
    const { lens, stage } = this;
    const { replay } = this.player;
    lens.begin(width, height, { x: 0, y: 0, width, height }, open);
    for (let k = 0; k < steps; k += 1) {
      replay.playing = true; // 끝에 닿으면 저절로 멈추지만 영상은 남은 장을 마저 그린다
      replay.step(1 / fps / steps);
      if (k >= open) continue;
      if (!k) {
        stage.light();
        stage.car.gauges.show(replay.dash, { seated: stage.inside, now: now * 1000 });
        stage.rear.draw(stage.scene, stage.car, stage.camera, stage.inside);
      }
      const { x, y, z } = replay.home;
      lens.focus.set(x, y + 0.6, z);
      lens.expose(1);
    }
    lens.develop();
  }

  // 압축할 것이 밀리면 기다린다
  async encode(sheet, count, fps, first) {
    const { encoder } = this.picture;
    const image = new VideoFrame(sheet, { timestamp: Math.round((count / fps) * 1e6), duration: Math.round(1e6 / fps) });
    encoder.encode(image, { keyFrame: first || count % (fps * 2) === 0 });
    image.close();
    while (encoder.encodeQueueSize > 6 && !this.broken && !this.stopped) await wait(2);
  }

  report(share) {
    if (performance.now() - (this.told ?? 0) < 60) return;
    this.told = performance.now();
    this.finder.progress(share * 0.97);
    this.go.textContent = `그만두기 ${Math.round(share * 97)}%`;
  }

  // 만들기 전으로 되돌린다
  restore({ time, look, slow }) {
    const { stage, player, finder } = this;
    const { replay } = player;
    this.shut();
    this.lens.dispose();
    Object.assign(replay, { frame: null, look, slow });
    this.busy(false);
    this.monitor(false);
    finder.progress(null);
    stage.filming = false;
    stage.ratio = 0; // 그림판을 화면 크기로 되돌린다
    if (this.on) this.onShape();
    if (player.on) {
      replay.seek(time);
      player.quiet(false);
      player.toggle(this.on && !finder.file);
    }
    stage.wake();
  }

  // 달린 시간과 속도, 차 이름, 모델을 만든 사람(CC BY)
  letter(pen, width, height, light) {
    const { replay } = this.player;
    const { unit, shade, write, count } = inker(pen, width, height);
    const edge = unit * 5;
    const [top, low] = [edge + unit * 7, height - edge];
    const right = width - edge;
    shade(0, unit * 24);
    shade(height, height - unit * 18);
    const wide = count(replay.total.toFixed(1), edge, top, 9, 600);
    write("초", edge + wide + unit * 1.2, top, 3.4, 400);
    const kmh = write("km/h", right, top, 3.4, 400, { align: "right" });
    count(String(Math.round(replay.speed * 3.6)), right - kmh - unit * 1.2, top, 9, 600, { align: "right" });
    write(this.subject.name, edge, low, 3.6, 600);
    write(`3D 모델 ${this.subject.credit}, CC BY 4.0`, right, low, 2.2, 400, { align: "right", alpha: 0.86 });
    if (light < 1) {
      pen.fillStyle = `rgb(0 0 0 / ${1 - light})`;
      pen.fillRect(0, 0, width, height);
    }
  }
}
