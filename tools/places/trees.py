"""길가에 심을 나무와 풀을 만들어 그림 한 장(trees.webp)으로 찍는다.
사용: Blender -b --factory-startup --python tools/places/trees.py -- 저장할폴더 길이름
가지와 잎을 하나하나 만든 모델을 옆에서 찍으므로, 화면에서는 네모 한 장으로도 숲처럼 보인다."""
import math
import os
import sys

import bpy
import numpy as np

OUT, PLACE = sys.argv[sys.argv.index("--") + 1:][:2]
WORK = bpy.app.tempdir
TAU = math.tau
UP = np.array([0.0, 0.0, 1.0])


def unit(v):
    return v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))


class Leaves:
    """세모 잎을 모아 한 덩어리로 만든다."""

    def __init__(self, seed):
        self.rng = np.random.default_rng(seed)
        self.corners, self.colors = [], []

    # at에서 way로 뻗는 길이 long, 너비 wide의 잎
    def add(self, at, way, long, wide, color):
        n = len(at)
        way = unit(way)
        side = unit(np.cross(way, unit(self.rng.normal(size=(n, 3))))) * np.reshape(wide, (-1, 1)) / 2
        tip = at + way * np.reshape(long, (-1, 1))
        self.corners.append(np.stack([at - side, at + side, tip], 1))
        self.colors.append(np.repeat(np.clip(color, 0, 1)[:, None], 3, 1))

    # 점들을 잇는 가지. 끝으로 갈수록 가늘다. tail은 끝의 굵기 비율
    def stem(self, points, thick, color, tail=0.15):
        points = np.asarray(points, float)
        ways = np.diff(points, axis=0)
        ways = [unit(unit(ways[max(0, j - 1)]) + unit(ways[min(len(ways) - 1, j)])) for j in range(len(points))]  # 마디에서 앞뒤 고리가 맞물리게 한다
        rings = []
        for j, (at, way) in enumerate(zip(points, ways)):
            x = unit(np.cross(way, [0.3, 0.9, 0.2]))
            y = np.cross(way, x)
            rings.append([at + (math.cos(t) * x + math.sin(t) * y) * thick * (1 - (1 - tail) * j / (len(points) - 1)) for t in np.arange(5) * TAU / 5])
        for low, high in zip(rings[:-1], rings[1:]):
            for i in range(5):
                a, b, c, d = low[i], low[(i + 1) % 5], high[(i + 1) % 5], high[i]
                for tri in ([a, b, c], [a, c, d]):
                    self.corners.append(np.array([tri]))
                    self.colors.append(np.tile(np.asarray(color, float), (1, 3, 1)))

    def build(self):
        corners = np.concatenate(self.corners).reshape(-1, 3)
        colors = np.concatenate(self.colors).reshape(-1, 3)
        count = len(corners) // 3
        mesh = bpy.data.meshes.new("leaves")
        mesh.vertices.add(count * 3)
        mesh.vertices.foreach_set("co", corners.astype(np.float32).ravel())
        mesh.loops.add(count * 3)
        mesh.loops.foreach_set("vertex_index", np.arange(count * 3, dtype=np.int32))
        mesh.polygons.add(count)
        mesh.polygons.foreach_set("loop_start", np.arange(count, dtype=np.int32) * 3)
        mesh.update()
        layer = mesh.color_attributes.new("tint", "FLOAT_COLOR", "POINT")
        layer.data.foreach_set("color", np.concatenate([colors, np.ones((len(colors), 1))], 1).astype(np.float32).ravel())
        return bpy.data.objects.new("leaves", mesh)


# 뾰족한 나무. 층층이 돌려난 가지마다 잔가지와 바늘잎을 붙인다.
def conifer(seed, *, reach, start, whorls, dense, inner, outer, sag, needle=0.024, bark=(0.055, 0.04, 0.03)):
    leaves = Leaves(seed)
    rng = leaves.rng
    lean = rng.normal(0, 0.006, 2)
    trunk = lambda t: np.array([lean[0] * math.sin(t * 5), lean[1] * math.sin(t * 4 + 1), t])
    leaves.stem([trunk(t) for t in np.linspace(0, 1, 9)], 0.017, bark)
    inner, outer = np.array(inner), np.array(outer)
    for w in range(whorls):
        t = start + (0.985 - start) * (w / (whorls - 1)) ** 0.92
        full = reach * (1 - t) ** 0.8 * min(1, 0.55 + (t - start) * 4) * min(1, (1 - t) * 9 + 0.12) + 0.004
        spin = rng.uniform(0, TAU)
        for k in range(rng.integers(6, 9)):
            if rng.random() < 0.08:
                continue
            around = spin + k * TAU / 7 + rng.normal(0, 0.2)
            long = full * rng.uniform(0.66, 1.12)
            out = np.array([math.cos(around), math.sin(around), 0])
            rise = 0.35 * t - sag * (1 - t) + rng.normal(0, 0.06)
            s = np.linspace(0, 1, 6)[:, None]
            path = trunk(t) + out * long * s + UP * long * (rise * s - 0.22 * sag * s ** 2 + 0.16 * s ** 3)
            leaves.stem(path, 0.0035 * (1 - t) + 0.0012, bark)
            twigs = max(4, int(long * dense))
            u = rng.uniform(0.12, 1, twigs)
            base = np.stack([np.interp(u, s[:, 0], path[:, j]) for j in range(3)], 1)
            hand = rng.choice([-1, 1], twigs)[:, None]
            side = np.cross(out, UP) * hand
            way = unit(out * 0.75 + side * rng.uniform(0.5, 1.1, (twigs, 1)) + UP * rng.normal(-0.12, 0.16, (twigs, 1)))
            reachy = long * 0.36 * (1.12 - u) + 0.014
            fine = needle * min(1, max(0.3, long / 0.085))
            for j in range(10):
                v = (j + rng.random(twigs)) / 10
                at = base + way * (reachy * v)[:, None]
                fan = unit(way * 0.9 + rng.normal(0, 0.55, (twigs, 3)) + UP * 0.12)
                edge = np.clip(u * 0.7 + v * 0.45, 0, 1)[:, None]
                shade = inner + (outer - inner) * edge ** 1.5
                leaves.add(at, fan, fine * rng.uniform(0.7, 1.3, twigs), fine * 0.2, shade * rng.uniform(0.7, 1.3, (twigs, 1)))
    return leaves.build()


# 둥근 나무. 갈라지며 뻗은 가지 끝에 잎 뭉치를 단다.
def broadleaf(seed, colors, *, wide=0.19, clumps=250, each=430, size=0.0088):
    leaves = Leaves(seed)
    rng = leaves.rng
    bark = (0.06, 0.05, 0.042)
    fork = np.array([0.012, 0, 0.3])
    leaves.stem([[0, 0, 0], [0.006, 0.004, 0.15], fork], 0.02, bark)
    colors = np.array(colors)
    for _ in range(clumps):
        way = unit(rng.normal(size=3) * [1, 1, 0.9])
        r = rng.uniform(0.55, 1) ** 0.5
        middle = np.array([0, 0, 0.62]) + way * r * [wide, wide, 0.3] * (1 + 0.16 * math.sin(way[0] * 7 + way[2] * 5))
        if middle[2] < 0.24:
            continue
        bend = (fork + middle) / 2 + rng.normal(0, 0.02, 3) + UP * 0.03
        leaves.stem([fork, bend, middle], 0.006, bark)
        at = middle + rng.normal(size=(each, 3)) * [0.028, 0.028, 0.02]
        tint = colors[rng.integers(len(colors))] * rng.uniform(0.75, 1.25)
        leaves.add(at, rng.normal(size=(each, 3)) + [0, 0, -0.4], size * rng.uniform(0.6, 1.3, each), size * 0.8, tint * rng.uniform(0.72, 1.3, (each, 1)))
    return leaves.build()


# 억새 한 포기. 가는 잎 위로 밝은 이삭이 한쪽으로 눕는다.
def silvergrass(seed):
    leaves = Leaves(seed)
    rng = leaves.rng
    for _ in range(300):
        foot = np.append(rng.normal(0, 0.075, 2), 0)
        way = np.append(rng.normal(0, 0.34, 2), 1)
        long = rng.uniform(0.28, 0.72)
        s = np.linspace(0, 1, 7)[:, None]
        path = foot + way * long * s + np.append(way[:2] * 0.9 + [0.1, 0], -0.32) * long * s ** 2.4
        tint = np.array([0.26, 0.22, 0.09]) * rng.uniform(0.6, 1.35) + np.array([0.0, 0.02, 0.0])
        leaves.stem(path, 0.0036, tint)
    for _ in range(58):
        foot = np.append(rng.normal(0, 0.06, 2), 0)
        way = np.append(rng.normal(0, 0.15, 2) + [0.05, 0], 1)
        long = rng.uniform(0.6, 0.86)
        s = np.linspace(0, 1, 8)[:, None]
        path = foot + way * long * s + np.array([0.16, 0, -0.05]) * s ** 3
        leaves.stem(path, 0.0022, (0.36, 0.29, 0.15))
        n = 200
        u = rng.uniform(0.74, 1.0, n)
        at = np.stack([np.interp(u, s[:, 0], path[:, j]) for j in range(3)], 1)
        fan = rng.normal(0, 0.4, (n, 3)) + [0.75, 0, 0.55]
        leaves.add(at, fan, rng.uniform(0.03, 0.07, n) * (1.15 - (u - 0.74) * 2.2), 0.0028, np.array([0.66, 0.57, 0.45]) * rng.uniform(0.75, 1.2, (n, 1)))
    return leaves.build()


# 길섶의 마른 풀과 낮은 덤불
def scrub(seed):
    leaves = Leaves(seed)
    rng = leaves.rng
    for _ in range(620):
        foot = np.array([rng.normal(0, 0.17), rng.normal(0, 0.1), 0])
        way = np.append(rng.normal(0, 0.5, 2), 1)
        long = rng.uniform(0.12, 0.5) * math.exp(-(foot[0] / 0.3) ** 2)
        s = np.linspace(0, 1, 5)[:, None]
        path = foot + way * long * s + np.append(way[:2] * 0.6, -0.3) * long * s ** 2
        tint = np.array([[0.2, 0.17, 0.06], [0.13, 0.14, 0.05], [0.3, 0.22, 0.1]][rng.integers(3)])
        leaves.stem(path, 0.0042, tint * rng.uniform(0.6, 1.3))
    for _ in range(26):
        middle = np.array([rng.normal(0, 0.17), rng.normal(0, 0.1), rng.uniform(0.08, 0.3)])
        n = 170
        tint = np.array([[0.1, 0.12, 0.045], [0.27, 0.1, 0.035], [0.18, 0.14, 0.05]][rng.integers(3)])
        leaves.add(middle + rng.normal(size=(n, 3)) * [0.06, 0.05, 0.05], rng.normal(size=(n, 3)) + [0, 0, 0.5], rng.uniform(0.012, 0.026, n), 0.01, tint * rng.uniform(0.7, 1.4, (n, 1)))
    return leaves.build()


# 갈라지며 뻗는 가지. 끝자리와 그 방향을 ends에 모은다
def bough(leaves, at, way, long, thick, depth, bark, ends, *, spread=0.6, lift=0.25, shrink=0.72, forks=(2, 3)):
    rng = leaves.rng
    way = unit(way)
    drift = rng.normal(0, 0.16, 3)
    s = np.linspace(0, 1, 6)[:, None]
    path = at + way * long * s + drift * long * s ** 2 + UP * lift * long * s ** 2 * 0.5
    leaves.stem(path, thick, np.array(bark) * rng.uniform(0.85, 1.1), 0.62 if depth else 0.2)
    tip, onward = path[-1], unit(path[-1] - path[-2])
    if depth == 0:
        ends.append((tip, onward))
        return
    if depth <= 2:
        ends.append(((path[2] + path[3]) / 2, onward))
    for _ in range(rng.integers(forks[0], forks[1] + 1)):
        bough(leaves, tip, onward + rng.normal(0, spread, 3) + UP * lift * 0.6, long * shrink * rng.uniform(0.8, 1.15), thick * 0.62, depth - 1, bark, ends, spread=spread, lift=lift, shrink=shrink, forks=forks)


# 잎 뭉치를 가지 끝에 단 나무. hang이면 잎이 아래로 늘어진다. flat이면 층이 진 납작한 뭉치가 된다
def crowned(seed, *, start, bark, colors, thick=0.018, first=0.24, depth=4, trunks=1, each=150, clump=0.045, leaf=(0.02, 0.006), hang=0.0, flat=1.0, half=0.3, straight=False, **more):
    leaves = Leaves(seed)
    rng = leaves.rng
    ends = []
    for k in range(trunks):
        way = UP + np.append(rng.normal(0, 0.1 if trunks == 1 else 0.38, 2), 0) * (not straight)
        foot = np.append(rng.normal(0, 0.004 if trunks == 1 else 0.02, 2), 0)
        low = foot + unit(way) * start
        if start > 0:
            leaves.stem([foot, (foot + low) / 2 + np.append(rng.normal(0, 0.01, 2), 0) * (not straight), low + unit(way) * 0.012 * straight], thick * 1.3, bark, 0.77)
        bough(leaves, low, way, first, thick, depth, bark, ends, **more)
    colors = np.array(colors)
    if each:
        for tip, way in ends:
            n = int(each * rng.uniform(0.5, 1.3))
            at = tip + rng.normal(size=(n, 3)) * clump * [1, 1, flat] + way * clump * 0.4
            tint = colors[rng.integers(len(colors))] * rng.uniform(0.75, 1.25)
            shade = 0.72 + 0.4 * np.clip((at[:, 2] - tip[2]) / clump / max(flat, 0.3) * 0.5 + 0.5, 0, 1)
            leaves.add(at, rng.normal(size=(n, 3)) + [0, 0, -hang], leaf[0] * rng.uniform(0.6, 1.4, n), leaf[1], tint * (shade * rng.uniform(0.75, 1.25, n))[:, None])
    # 그림에 꽉 차게 키를 맞추고, 한쪽으로 기운 만큼 당겨 세운다(straight면 줄기는 곧게 두고 위로 갈수록 많이). half는 그림 너비의 절반
    all_ = np.concatenate([c.reshape(-1, 3) for c in leaves.corners])
    high = all_[:, 2].max() / 0.985
    power = 3 if straight else 1
    lean = (all_[:, 0] * all_[:, 2] ** power).sum() / (all_[:, 2] ** (power * 2)).sum()
    wide = np.abs(all_[:, 0] - lean * all_[:, 2] ** power).max() / high
    for c in leaves.corners:
        c[..., 0] -= lean * c[..., 2] ** power
        c /= high
        c[..., 0] *= min(1, half * 0.98 / wide)
    return leaves.build()


# 둥글게 퍼진 가시 풀 한 포기
def tussock(seed, tints, *, count=1500, wide=0.42, high=0.62, droop=0.35, blade=0.0038, lean=0.62):
    leaves = Leaves(seed)
    rng = leaves.rng
    tints = np.array(tints)
    for _ in range(count):
        foot = np.append(rng.normal(0, wide * 0.2, 2), 0)
        way = np.append(rng.normal(0, lean, 2), 1)
        long = rng.uniform(0.4, 1) * high
        s = np.linspace(0, 1, 5)[:, None]
        path = foot + unit(way) * long * s + np.append(way[:2] * 0.25, -droop) * long * s ** 2.2
        leaves.stem(np.maximum(path, [-9, -9, 0]), blade, tints[rng.integers(len(tints))] * rng.uniform(0.55, 1.3))
    return leaves.build()


# 낮은 덤불. 꽃 색을 주면 둥근 꽃송이를 단다
def bush(seed, tints, *, wide=0.4, high=0.6, clumps=90, each=240, leaf=(0.022, 0.013), blooms=(), count=0):
    leaves = Leaves(seed)
    rng = leaves.rng
    tints = np.array(tints)
    for _ in range(clumps):
        way = unit(rng.normal(size=3) * [1, 1, 0.8])
        r = rng.uniform(0.35, 1) ** 0.5
        middle = np.array([way[0] * r * wide, way[1] * r * wide * 0.7, high * (0.42 + 0.5 * way[2] * r)])
        if middle[2] < 0.03:
            continue
        leaves.stem([[middle[0] * 0.2, middle[1] * 0.2, 0], middle * [0.7, 0.7, 0.6], middle], 0.004, (0.09, 0.07, 0.05))
        at = middle + rng.normal(size=(each, 3)) * [0.05, 0.05, 0.04]
        tint = tints[rng.integers(len(tints))] * rng.uniform(0.7, 1.25)
        leaves.add(np.maximum(at, [-9, -9, 0.004]), rng.normal(size=(each, 3)) + [0, 0, 0.5], leaf[0] * rng.uniform(0.6, 1.4, each), leaf[1], tint * rng.uniform(0.65, 1.3, (each, 1)))
    for _ in range(count):
        way = unit(rng.normal(size=3) * [1, 1, 0.9] + [0, -0.7, 0.3])
        middle = np.array([way[0] * wide * 1.04, way[1] * wide * 0.8, max(0.1, high * (0.42 + 0.54 * way[2]))])
        tint = np.array(blooms)[rng.integers(len(blooms))] * rng.uniform(0.8, 1.15)
        out = unit(rng.normal(size=(260, 3)))
        leaves.add(middle + out * 0.046, out + rng.normal(0, 0.7, (260, 3)), 0.016, 0.015, tint * rng.uniform(0.75, 1.2, (260, 1)))
    return leaves.build()


PINE = dict(inner=(0.012, 0.018, 0.012), outer=(0.075, 0.1, 0.045))
FIR = dict(inner=(0.011, 0.018, 0.014), outer=(0.055, 0.085, 0.052))
LARCH = dict(inner=(0.13, 0.066, 0.016), outer=(0.56, 0.31, 0.07))
GUM = [(0.16, 0.175, 0.07), (0.2, 0.2, 0.09), (0.12, 0.145, 0.06)]
MULGA = [(0.13, 0.135, 0.085), (0.17, 0.16, 0.1), (0.1, 0.11, 0.07)]
SHORE = [(0.028, 0.055, 0.03), (0.045, 0.078, 0.036), (0.068, 0.1, 0.045)]
ELM = [(0.075, 0.125, 0.045), (0.1, 0.155, 0.055), (0.13, 0.17, 0.06)]
# 길마다 [왼쪽, 아래, 너비, 높이, 만드는 것]. 차례와 자리는 그 길의 src 파일에 있는 SHEET와 같다
SHEETS = {
    "pass": [
        (0, 0, 384, 1024, lambda: conifer(3, reach=0.2, start=0.1, whorls=44, dense=170, sag=0.42, **FIR)),
        (384, 0, 384, 1024, lambda: conifer(8, reach=0.185, start=0.2, whorls=34, dense=150, sag=0.2, **PINE)),
        (768, 0, 384, 1024, lambda: conifer(21, reach=0.18, start=0.14, whorls=36, dense=105, sag=0.3, needle=0.02, **LARCH)),
        (1152, 0, 512, 1024, lambda: broadleaf(5, [(0.36, 0.085, 0.02), (0.44, 0.16, 0.03), (0.25, 0.06, 0.02), (0.46, 0.25, 0.05)])),
        (1664, 512, 384, 512, lambda: silvergrass(11)),
        (1664, 0, 384, 512, lambda: scrub(13)),
    ],
    # 유칼립투스, 말라 죽은 나무, 아카시아, 덤불, 가시 풀
    "dust": [
        (0, 0, 640, 1024, lambda: crowned(6, start=0.14, first=0.2, depth=5, thick=0.017, bark=(0.6, 0.55, 0.47), colors=GUM, each=120, clump=0.026, leaf=(0.021, 0.0045), hang=1.0, spread=0.52, lift=0.24, half=0.312)),
        (640, 0, 448, 1024, lambda: crowned(31, start=0.12, first=0.24, depth=5, thick=0.019, bark=(0.2, 0.165, 0.135), colors=GUM, each=0, spread=0.6, lift=0.2, shrink=0.7, half=0.218)),
        (1088, 0, 448, 512, lambda: crowned(14, start=0.0, first=0.3, depth=4, trunks=5, thick=0.014, bark=(0.13, 0.1, 0.08), colors=MULGA, each=110, clump=0.045, flat=0.6, leaf=(0.026, 0.0045), hang=-0.4, spread=0.46, lift=0.08, half=0.437)),
        (1088, 512, 448, 512, lambda: bush(9, [(0.2, 0.2, 0.14), (0.26, 0.24, 0.17), (0.15, 0.16, 0.1)], wide=0.33, high=0.8)),
        (1536, 512, 512, 512, lambda: tussock(12, [(0.42, 0.33, 0.15), (0.34, 0.3, 0.14), (0.52, 0.41, 0.2), (0.24, 0.24, 0.11)], wide=0.44, high=0.8)),
        (1536, 0, 512, 512, lambda: tussock(17, [(0.6, 0.47, 0.24), (0.5, 0.38, 0.18), (0.66, 0.54, 0.31)], count=420, wide=0.5, high=0.95, droop=0.2, blade=0.003)),
    ],
    # 가로수 두 가지, 화단의 덤불 두 가지
    "city": [
        (0, 0, 640, 1024, lambda: crowned(6, start=0.24, first=0.13, depth=4, thick=0.013, bark=(0.1, 0.09, 0.08), colors=ELM, each=170, clump=0.03, leaf=(0.0105, 0.0042), hang=0.4, spread=0.56, lift=0.3, forks=(3, 4), half=0.312, straight=True)),
        (640, 0, 640, 1024, lambda: crowned(12, start=0.26, first=0.13, depth=4, thick=0.013, bark=(0.095, 0.085, 0.075), colors=ELM, each=170, clump=0.03, leaf=(0.0105, 0.0042), hang=0.4, spread=0.46, lift=0.36, forks=(3, 4), half=0.312, straight=True)),
        (1280, 512, 768, 512, lambda: bush(9, [(0.07, 0.11, 0.045), (0.1, 0.14, 0.055)], wide=0.66, high=0.62, clumps=150)),
        (1280, 0, 768, 512, lambda: bush(19, [(0.06, 0.1, 0.045), (0.09, 0.13, 0.06)], wide=0.66, high=0.7, clumps=140, blooms=[(0.75, 0.2, 0.3), (0.8, 0.6, 0.62)], count=26)),
    ],
    # 바닷가의 소나무 둘, 마당의 나무, 수국, 풀, 마른 갈대
    "coast": [
        (0, 0, 640, 1024, lambda: crowned(8, start=0.22, first=0.2, depth=5, thick=0.017, bark=(0.12, 0.075, 0.05), colors=SHORE, each=210, clump=0.034, flat=0.42, leaf=(0.017, 0.0026), hang=-0.3, spread=0.66, lift=0.12, half=0.312)),
        (640, 0, 640, 1024, lambda: crowned(27, start=0.3, first=0.2, depth=5, thick=0.015, bark=(0.13, 0.08, 0.055), colors=SHORE, each=210, clump=0.034, flat=0.42, leaf=(0.017, 0.0026), hang=-0.3, spread=0.7, lift=0.14, half=0.312)),
        (1280, 0, 384, 512, lambda: crowned(15, start=0.12, first=0.2, depth=5, thick=0.016, bark=(0.1, 0.085, 0.07), colors=ELM, each=130, clump=0.05, leaf=(0.021, 0.013), spread=0.56, lift=0.16, half=0.375)),
        (1280, 512, 384, 512, lambda: bush(4, [(0.06, 0.12, 0.045), (0.09, 0.16, 0.06)], wide=0.33, high=0.78, clumps=110, blooms=[(0.2, 0.3, 0.75), (0.36, 0.3, 0.72), (0.7, 0.36, 0.55), (0.42, 0.55, 0.85)], count=30)),
        (1664, 512, 384, 512, lambda: tussock(12, [(0.13, 0.21, 0.06), (0.17, 0.25, 0.08), (0.22, 0.27, 0.1), (0.1, 0.16, 0.05)], wide=0.2, high=0.8, droop=0.2, lean=0.25)),
        (1664, 0, 384, 512, lambda: tussock(21, [(0.42, 0.38, 0.2), (0.3, 0.32, 0.14), (0.5, 0.44, 0.26)], count=520, wide=0.2, high=0.97, droop=0.12, blade=0.0034, lean=0.23)),
    ],
}


def setup():
    scene = bpy.context.scene
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = device.type == "METAL"
    scene.cycles.device = "GPU"
    scene.cycles.samples = 96
    scene.render.film_transparent = True
    scene.view_settings.view_transform = "Standard"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.86, 0.93, 1, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 1.25
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 1.9
    sun.data.color = (1, 0.94, 0.85)
    sun.data.angle = 0.5
    sun.rotation_euler = (math.radians(38), math.radians(14), 0)
    scene.collection.objects.link(sun)
    camera = bpy.data.objects.new("eye", bpy.data.cameras.new("eye"))
    camera.data.type = "ORTHO"
    camera.rotation_euler = (math.pi / 2, 0, 0)
    scene.collection.objects.link(camera)
    scene.camera = camera
    skin = bpy.data.materials.new("skin")
    skin.use_nodes = True
    tree = skin.node_tree
    tint = tree.nodes.new("ShaderNodeVertexColor")
    tint.layer_name = "tint"
    shade = tree.nodes["Principled BSDF"]
    shade.inputs["Roughness"].default_value = 0.85
    shade.inputs["Specular IOR Level"].default_value = 0.15
    tree.links.new(tint.outputs[0], shade.inputs["Base Color"])
    return scene, camera, skin


def shoot(scene, camera, skin, wide, high, thing):
    scene.collection.objects.link(thing)
    thing.data.materials.append(skin)
    camera.data.ortho_scale = max(1, wide / high) * 1.02
    camera.location = (0, -5, 0.505)
    scene.render.resolution_x, scene.render.resolution_y = wide, high
    scene.render.filepath = os.path.join(WORK, "tile.png")
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(scene.render.filepath)
    image.alpha_mode = "CHANNEL_PACKED"
    pixels = np.array(image.pixels, dtype=np.float32).reshape(high, wide, 4)
    bpy.data.images.remove(image)
    bpy.data.objects.remove(thing)
    return pixels


# 잎 가장자리가 검게 번지지 않도록 빈 곳까지 둘레의 색을 펴 바른다.
def spread(pixels):
    color, weight = pixels[..., :3] * pixels[..., 3:], pixels[..., 3:].copy()
    result, known = pixels[..., :3].copy(), pixels[..., 3] > 0.5
    for _ in range(9):
        color = sum(np.roll(color, s, a) for s, a in ((1, 0), (-1, 0), (1, 1), (-1, 1))) + color
        weight = sum(np.roll(weight, s, a) for s, a in ((1, 0), (-1, 0), (1, 1), (-1, 1))) + weight
        seen = (weight[..., 0] > 1e-4) & ~known
        result[seen] = (color / np.maximum(weight, 1e-6))[seen]
        known |= seen
        color, weight = color / 5, weight / 5
    result[~known] = pixels[..., :3][pixels[..., 3] > 0.5].mean(0)
    return np.concatenate([result, pixels[..., 3:]], -1)


scene, camera, skin = setup()
sheet = np.zeros((1024, 2048, 4), np.float32)
for x, low, wide, high, make in SHEETS[PLACE]:
    sheet[low:low + high, x:x + wide] = spread(shoot(scene, camera, skin, wide, high, make()))
image = bpy.data.images.new("trees", 2048, 1024, alpha=True)
image.alpha_mode = "CHANNEL_PACKED"
image.pixels.foreach_set(sheet.ravel())
os.makedirs(OUT, exist_ok=True)
image.filepath_raw = os.path.join(OUT, "trees.webp")
image.file_format = "WEBP"
image.save(quality=82)
print("trees", os.path.getsize(image.filepath_raw))
