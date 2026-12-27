// 브라우저가 압축한 영상과 소리 조각을 mp4 파일 하나로 묶는다(ISO/IEC 14496-12, 14, 15).
const text = (value) => [...value].map((letter) => letter.charCodeAt(0));
const u8 = (...values) => values;
const u16 = (...values) => values.flatMap((v) => [(v >> 8) & 255, v & 255]);
const u32 = (...values) => values.flatMap((v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const zeros = (count) => new Array(count).fill(0);
const box = (kind, ...parts) => {
  const body = parts.flat();
  return [...u32(body.length + 8), ...text(kind), ...body];
};
const full = (kind, flags, ...parts) => box(kind, u32(flags), ...parts);
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
const CLOCK = 90_000; // 1초를 나누는 수. 30과 60프레임이 모두 정수로 떨어진다

const PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6 };
const TRANSFERS = { bt709: 1, smpte170m: 6, "iec61966-2-1": 13 };
const MATRICES = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 };

function picture({ width, height, config }) {
  const { description, colorSpace: c } = config;
  const color = c?.primaries ? box("colr", text("nclx"), u16(PRIMARIES[c.primaries] ?? 1, TRANSFERS[c.transfer] ?? 1, MATRICES[c.matrix] ?? 1), u8(c.fullRange ? 128 : 0)) : [];
  return box("avc1", zeros(6), u16(1), zeros(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), zeros(32), u16(24, 0xffff), box("avcC", bytes(description)), color);
}

function voice({ config }) {
  const { codec, description, numberOfChannels: channels, sampleRate } = config;
  const head = [zeros(6), u16(1), zeros(8), u16(channels, 16), u32(0), u32(sampleRate * 65536)];
  if (codec === "opus") {
    const skip = description ? new DataView(buffer(description)).getUint16(10, true) : 312;
    return box("Opus", ...head, box("dOps", u8(0, channels), u16(skip), u32(sampleRate), u16(0), u8(0)));
  }
  const about = bytes(description);
  const tag = (id, body) => [id, body.length, ...body];
  const stream = tag(3, [...u16(0), 0, ...tag(4, [0x40, 0x15, 0, 0, 0, ...u32(160_000, 128_000), ...tag(5, about)]), ...tag(6, [2])]);
  return box("mp4a", ...head, full("esds", 0, stream));
}

const buffer = (source) => (ArrayBuffer.isView(source) ? source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength) : source);
const bytes = (source) => [...new Uint8Array(buffer(source))];

// 같은 값이 이어지면 [몇 번, 값]으로 줄인다
function runs(values) {
  const out = [];
  for (const value of values) {
    if (out.at(-1)?.[1] === value) out.at(-1)[0] += 1;
    else out.push([1, value]);
  }
  return u32(out.length, ...out.flat());
}

function track(id, one, offsets, seconds) {
  const { chunks, clock, width = 0, height = 0 } = one;
  const video = width > 0;
  const lasts = Math.round(seconds * clock);
  const times = chunks.map(({ timestamp }) => Math.round((timestamp / 1e6) * clock));
  const order = [...times].sort((a, b) => a - b); // 순서를 바꿔 압축했으면 푸는 순서와 보여 주는 순서가 다르다
  const gaps = order.map((time, i) => Math.max(1, (order[i + 1] ?? Math.max(lasts, time + 1)) - time));
  const total = gaps.reduce((sum, gap) => sum + gap, 0);
  const late = times.map((time, i) => time - order[i]);
  const keys = chunks.flatMap(({ type }, i) => (type === "key" ? [i + 1] : []));
  return box("trak",
    full("tkhd", 3, u32(0, 0, id, 0, Math.round(seconds * 1000), 0, 0), u16(0, 0, video ? 0 : 0x100, 0), MATRIX, u32(width * 65536, height * 65536)),
    box("mdia",
      full("mdhd", 0, u32(0, 0, clock, total), u16(0x55c4, 0)),
      full("hdlr", 0, u32(0), text(video ? "vide" : "soun"), zeros(13)),
      box("minf",
        video ? full("vmhd", 1, zeros(8)) : full("smhd", 0, zeros(4)),
        box("dinf", full("dref", 0, u32(1), full("url ", 1))),
        box("stbl",
          full("stsd", 0, u32(1), video ? picture(one) : voice(one)),
          full("stts", 0, runs(gaps)),
          late.some(Boolean) ? full("ctts", 0x01000000, runs(late)) : [],
          video ? full("stss", 0, u32(keys.length, ...keys)) : [],
          full("stsc", 0, u32(1, 1, 1, 1)),
          full("stsz", 0, u32(0, chunks.length, ...chunks.map(({ data }) => data.byteLength))),
          full("stco", 0, u32(offsets.length, ...offsets))))));
}

// video: { width, height, config, chunks }, audio: { config, chunks } 또는 null. chunks는 { type, timestamp(µs), data }
export function mp4({ video, audio, seconds }) {
  const tracks = [{ ...video, clock: CLOCK }, ...(audio ? [{ ...audio, clock: audio.config.sampleRate }] : [])];
  // 영상과 소리를 시간 순서로 섞어 담아야 받는 대로 틀 수 있다
  const queue = tracks.flatMap(({ chunks }, which) => chunks.map((chunk, i) => ({ which, i, chunk, when: chunk.timestamp }))).sort((a, b) => a.when - b.when || a.which - b.which);
  const seats = tracks.map(({ chunks }) => new Array(chunks.length).fill(0));
  // 압축이 순서를 바꿨어도 조각은 푸는 순서대로 담는다
  const next = tracks.map(() => 0);
  const list = queue.map(({ which }) => ({ which, i: next[which]++ }));
  const kind = box("ftyp", text("isom"), u32(512), text("isomiso2avc1mp41"));
  const head = () => box("moov", full("mvhd", 0, u32(0, 0, 1000, Math.round(seconds * 1000), 0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(tracks.length + 1)), ...tracks.map((one, which) => track(which + 1, one, seats[which], seconds)));
  let at = kind.length + head().length + 8; // 자리 값이 바뀌어도 머리의 길이는 같다
  const size = list.reduce((sum, { which, i }) => sum + tracks[which].chunks[i].data.byteLength, 8);
  for (const { which, i } of list) {
    seats[which][i] = at;
    at += tracks[which].chunks[i].data.byteLength;
  }
  return new Blob([new Uint8Array(kind), new Uint8Array(head()), new Uint8Array([...u32(size), ...text("mdat")]), ...list.map(({ which, i }) => tracks[which].chunks[i].data)], { type: "video/mp4" });
}
