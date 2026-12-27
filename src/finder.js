// 사진과 영상이 함께 쓰는 틀: 찍을 네모를 화면에 놓고, 다 된 것을 보여 주고, 저장하거나 보낸다.
import { $, FONT } from "./dom.js";

// 그림에 글자를 새기는 붓. 크기는 짧은 변의 100분의 1(unit)로 잰다
export function inker(pen, width, height) {
  const unit = Math.min(width, height) / 100;
  // from에서 가장 어둡고 to에서 사라지는 그늘. 밝은 배경에서도 글자가 읽힌다
  const shade = (from, to) => {
    const wash = pen.createLinearGradient(0, from, 0, to);
    wash.addColorStop(0, "rgb(8 10 12 / 0.5)");
    wash.addColorStop(1, "rgb(8 10 12 / 0)");
    pen.fillStyle = wash;
    pen.fillRect(0, Math.min(from, to), width, Math.abs(to - from));
  };
  const style = (size, weight, align, alpha) => Object.assign(pen, { fillStyle: "#fff", font: `${weight} ${unit * size}px ${FONT}`, textAlign: align, globalAlpha: alpha });
  const write = (text, x, y, size, weight, { align = "left", alpha = 1 } = {}) => {
    style(size, weight, align, alpha);
    pen.fillText(text, x, y);
    pen.globalAlpha = 1;
    return pen.measureText(text).width;
  };
  // 바뀌는 숫자. 1처럼 좁은 숫자가 끼어도 옆의 글자가 흔들리지 않게 숫자마다 같은 너비를 준다. 차지한 너비를 돌려준다
  const count = (text, x, y, size, weight, { align = "left" } = {}) => {
    style(size, weight, "center", 1);
    const cell = pen.measureText("0").width;
    const widths = [...text].map((letter) => (letter === "." ? pen.measureText(letter).width : cell));
    const total = widths.reduce((sum, wide) => sum + wide, 0);
    let at = align === "right" ? x - total : x;
    [...text].forEach((letter, i) => {
      pen.fillText(letter, at + widths[i] / 2, y);
      at += widths[i];
    });
    return total;
  };
  return { unit, shade, write, count };
}

export class Finder {
  constructor() {
    this.file = null;
    this.els = { frame: $("#finder"), print: $("#print"), image: $("#print img"), video: $("#print video"), aims: $("#aims"), kept: $("#kept"), save: $("#kept-save"), send: $("#kept-send"), again: $("#kept-again"), note: $("#kept-note") };
    this.els.save.addEventListener("click", () => this.save());
    this.els.send.addEventListener("click", () => this.send());
    this.els.again.addEventListener("click", () => this.onAgain());
  }

  // 네모의 모양을 고르는 라디오. 고르면 [가로, 세로] 비를 넘긴다
  shapes(group, onPick) {
    $(group).addEventListener("change", (event) => onPick(event.target.value.split(":").map(Number)));
  }

  // area는 글자가 가리지 않는 곳. 고르는 판의 위와 옆 가운데 네모가 더 크게 잡히는 쪽에 두고, 글자가 서는 양옆 선(edge)을 넘지 않는다
  fit({ width, height, top, bottom, panel, edge }, [w, h], gap) {
    const places = [{ left: edge, wide: width - edge * 2, high: height - top - bottom - gap }, { left: panel, wide: width - panel - edge, high: height - top - gap }];
    for (const place of places) place.scale = Math.min(place.wide / w, place.high / h);
    const { left, wide, high, scale } = places[0].scale > places[1].scale ? places[0] : places[1];
    const crop = { width: Math.round(w * scale), height: Math.round(h * scale) };
    crop.x = Math.round(left + (wide - crop.width) / 2);
    crop.y = Math.round(top + (high - crop.height) / 2);
    this.crop = crop;
    for (const el of [this.els.frame, this.els.print]) Object.assign(el.style, { left: `${crop.x}px`, top: `${crop.y}px`, width: `${crop.width}px`, height: `${crop.height}px` });
    return { width, height, top: crop.y, bottom: height - crop.y - crop.height, side: (width - crop.width) / 2, slide: (width - crop.width) / 2 - crop.x };
  }

  // 만드는 중. share는 다 된 비율이고 null이면 끝
  progress(share) {
    const { frame } = this.els;
    if (share === null) delete frame.dataset.busy;
    else frame.dataset.busy = "true";
    frame.style.setProperty("--done", share ?? 0);
  }

  say(text) {
    this.els.note.textContent = text;
  }

  // 다 된 것을 네모 안에 보여 준다
  async show(blob, name) {
    const { els } = this;
    const file = new File([blob], name, { type: blob.type });
    const url = URL.createObjectURL(file);
    const moving = blob.type.startsWith("video");
    const el = moving ? els.video : els.image;
    const mine = (this.opening = {});
    el.src = url;
    if (moving) {
      // 소리가 있는 영상을 저절로 틀지 못하게 막는 브라우저에서는 소리를 끄고 튼다
      el.muted = false;
      await el.play().catch(() => ((el.muted = true), el.play())).catch(() => {});
    } else {
      await el.decode().catch((error) => {
        if (mine === this.opening) throw error;
      });
    }
    if (mine !== this.opening) return URL.revokeObjectURL(url); // 그사이 닫았다
    Object.assign(this, { file, url });
    els.image.hidden = moving;
    els.video.hidden = !moving;
    els.again.textContent = moving ? "다시 고르기" : "다시 찍기";
    els.send.hidden = !navigator.canShare?.({ files: [file] });
    els.print.hidden = els.kept.hidden = false;
    els.aims.hidden = true;
    this.say("");
    els.save.focus({ preventScroll: true });
  }

  hide() {
    const { els } = this;
    if (this.file) URL.revokeObjectURL(this.url);
    this.file = this.opening = null;
    els.video.pause();
    for (const el of [els.image, els.video]) el.removeAttribute("src");
    els.video.load(); // 마지막 장면까지 놓아준다
    els.print.hidden = els.kept.hidden = true;
    els.aims.hidden = false;
    this.say("");
  }

  save() {
    Object.assign(document.createElement("a"), { href: this.url, download: this.file.name }).click();
    this.say(this.file.type.startsWith("video") ? "영상을 저장했어요." : "사진을 저장했어요.");
  }

  async send() {
    try {
      await navigator.share({ files: [this.file] });
    } catch (error) {
      if (error.name !== "AbortError") this.save();
    }
  }
}
