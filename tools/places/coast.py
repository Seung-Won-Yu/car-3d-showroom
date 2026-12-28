"""바닷가 마을의 땅을 만든다: 언덕을 따라 층층이 선 집, 방파제와 등대, 매어 둔 고깃배.
사용: Blender -b --factory-startup --python tools/places/coast.py -- 길.json 저장할폴더 (land.sh가 부른다)"""
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np

from ground import EDGE, LENGTH, Ground, beside, plan, road_height, smooth, survey
from solid import Solid

PINE, LEAN, TREE, FLOWER, GRASS, REED = range(6)
SUN = [-0.66, math.tan(math.radians(37)) * 0.83, 0.5]
SEA = -2.0  # 물 높이. src/coast.js의 SEA와 같다
WALL = 4.6  # 길 양옆의 담이 선 자리. src/coast.js의 WALL과 같다
HARBOR = (498, 98)  # 방파제를 따라가는 구간(출발선을 지나 이어진다)
land = Ground(1202, SUN, (-150, 220, -220, 250), {PINE: ("round", 0.3), LEAN: ("round", 0.3), TREE: ("round", 0.36)})
rng, fbm = land.rng, land.fbm
quay = lambda spot: ((np.asarray(spot) % LENGTH) > HARBOR[0]) | ((np.asarray(spot) % LENGTH) < HARBOR[1])

# ---- 바닷가의 선: 마을 앞은 방파제 길을 따라가고, 양쪽 끝은 바다 쪽으로 뻗은 곶이다
_front = np.array([beside(s, -(WALL + 0.62)) for s in np.concatenate([np.arange(HARBOR[0] + 2, LENGTH, 3), np.arange(0, HARBOR[1] - 2, 3)])]).astype(float)
_order = np.argsort(_front[:, 1])
SHORE_Z = np.concatenate([[-400, -260, -190, -150, -125, -108], _front[_order, 1], [_front[_order[-1], 1] + 14, 128, 150, 185, 240, 400]])
SHORE_X = np.concatenate([[-190, -120, -76, -42, -20, -7], _front[_order, 0], [_front[_order[-1], 0] - 1.5, -20, -34, -62, -104, -190]])
shore = lambda z: np.interp(z, SHORE_Z, SHORE_X)


def bare(x, z, away, across, spot, base):
    """집터를 고르기 전의 땅"""
    road = road_height(spot)
    hill = 40 * smooth(x, 92, 205) + 24 * smooth(z, 128, 215) * smooth(x, -70, 30) + 17 * smooth(-z, 122, 200) * smooth(x, -70, 20)
    inland = base + hill * smooth(away, 8, 60) + (fbm(x, z, 60, 3) * 7 + fbm(x + 40, z, 15, 3) * 1.5) * smooth(away, 16, 60)
    ground = road + (inland - road) * smooth(away, WALL + 0.2, 17)
    # 바다로 내려가는 비탈: 마을 앞은 옹벽이라 바로 깊고, 곶은 바위와 모래로 천천히 잠긴다
    out = shore(z) - x
    front = smooth(z, -92, -78) * smooth(z, 104, 92)
    steep = smooth(out, -0.25, 0.9)
    rocky = np.clip((out + 24) / 40, 0, 1) ** 0.8 + fbm(x, z, 11, 3) * 0.24 * smooth(out, -26, -4)
    down = steep * front + np.clip(rocky, 0, 1) * smooth(out, -26, -2) * (1 - front)
    deep = SEA - 2.6 - np.clip(out, 0, 60) * 0.05
    return ground + (deep - ground) * np.clip(down, 0, 1)


# ---- 집터 고르기
class Site:
    def __init__(self, x, z, turn, w, d, floor, kind):
        self.x, self.z, self.turn, self.w, self.d, self.floor, self.kind = float(x), float(z), float(turn), w, d, floor, kind

    def outside(self, x, z):
        """집 둘레까지의 거리. 안이면 음수"""
        dx, dz = x - self.x, z - self.z
        a = np.abs(dx * math.cos(self.turn) - dz * math.sin(self.turn)) - self.w / 2
        b = np.abs(dx * math.sin(self.turn) + dz * math.cos(self.turn)) - self.d / 2
        return np.hypot(np.maximum(a, 0), np.maximum(b, 0)) + np.minimum(np.maximum(a, b), 0)

    def rim(self):
        u = np.array([(a, b) for a in (-1, -0.5, 0, 0.5, 1) for b in (-1, 0, 1)])
        c, s = math.cos(self.turn), math.sin(self.turn)
        return self.x + u[:, 0] * self.w / 2 * c + u[:, 1] * self.d / 2 * s, self.z - u[:, 0] * self.w / 2 * s + u[:, 1] * self.d / 2 * c


sites = []


def ground_at(x, z):
    x, z = np.atleast_1d(np.asarray(x, float)), np.atleast_1d(np.asarray(z, float))
    away, across, spot, other, base = survey(x, z)
    return bare(x, z, away, across, spot, base), away


def fits(site, gap):
    x, z = site.rim()
    if (x - shore(z)).min() < 3 or ground_at(x, z)[1].min() < WALL + 1.0:
        return False
    return all(other.outside(x, z).min() > gap and site.outside(*other.rim()).min() > gap for other in sites)


# 길가의 집: 길을 보고 선다. 바다 쪽 내리막에서는 지붕이 눈높이보다 낮은 집만 두어 바다가 보이게 한다
for side in (1, -1):
    spot = 3.0
    while spot < LENGTH - 6:
        w, d = rng.uniform(7.2, 10.5), rng.uniform(5.6, 7.2)
        x, z, turn = beside(spot, side * (WALL + 0.4 + rng.uniform(0.9, 3.0) + d / 2))
        road, soil = float(road_height(spot % LENGTH)), float(ground_at(x, z)[0][0])
        two = rng.random() < (0.55 if quay(spot) else 0.26)
        lower = soil < road - 0.9
        site = Site(x, z, turn - side * math.pi / 2, w, d, soil + 0.2 if lower else min(soil + 0.25, road + 2.4), "flat" if two or rng.random() < 0.25 else "gable")
        site.high = 2 if two and not lower else 1
        if (lower and soil > road - 3.1 and rng.random() < 0.75) or rng.random() < 0.13 or not fits(site, 1.5):
            spot += 2.0
            continue
        sites.append(site)
        spot += w + rng.uniform(1.6, 5.0)
# 차를 세워 두는 출발선 옆의 집은 차를 둘러보는 카메라가 들어가지 않게 뒤로 물린다
for site in sites:
    if 0 < site.x < 14 and 0 < site.z < 16:
        site.x = max(site.x, 9.2 + site.d / 2)
        site.floor = float(ground_at(site.x, site.z)[0][0]) + 0.25
beside_road = len(sites)
# 언덕의 집: 바다를 보고 선다
for _ in range(2600):
    if len(sites) > 96:
        break
    x, z = rng.uniform(8, 128), rng.uniform(-128, 150)
    soil, away = ground_at(x, z)
    if away[0] > 46 or soil[0] < 0.4:
        continue
    turn = -math.pi / 2 + rng.normal(0, 0.16) + (0.5 if z > 90 else 0)
    site = Site(x, z, turn, rng.uniform(6.8, 9.6), rng.uniform(5.4, 6.8), float(soil[0]) + 0.3, "flat" if rng.random() < 0.34 else "gable")
    site.high = 2 if site.kind == "flat" and rng.random() < 0.4 else 1
    if fits(site, 2.6):
        sites.append(site)


def shape(x, z, away, across, spot, other, base):
    ground = bare(x, z, away, across, spot, base)
    for site in sites:
        near = (np.abs(x - site.x) < 11) & (np.abs(z - site.z) < 11)
        if near.any():
            w = 1 - smooth(site.outside(x[near], z[near]), 0.7, 3.0)
            w = w * smooth(away[near], WALL + 0.1, WALL + 1.3)
            ground[near] = ground[near] * (1 - w) + (site.floor - 0.12) * w
    return ground


land.lay(shape)
level = lambda x, z: float(land.level(x, z)[0])

# ---- 물건. 재질 번호는 src/coast.js의 THING과 같다: 0 회벽, 1 돌담, 2 기와, 4 창과 등(색이 밝으면 밤에 켜진다), 5 콘크리트, 6 칠한 쇠,
# 7 등대의 등, 8 초록 옥상, 9 그림을 그린 방파제 벽. 11~13은 물에 떠서 흔들린다: 11 배의 칠, 12 배의 창, 13 집어등
things = Solid()
wires, lamps, halos = [], [], []
WHITES = [(0.68, 0.66, 0.60), (0.70, 0.70, 0.69), (0.64, 0.58, 0.46), (0.44, 0.58, 0.64), (0.68, 0.48, 0.40), (0.52, 0.62, 0.50), (0.70, 0.58, 0.32)]
ROOFS = [(0.045, 0.16, 0.40), (0.045, 0.16, 0.40), (0.50, 0.125, 0.045), (0.36, 0.085, 0.05), (0.10, 0.11, 0.125), (0.04, 0.24, 0.27), (0.58, 0.20, 0.06)]
CEMENT, STONE, FRAME, WOOD = (0.44, 0.43, 0.40), (0.30, 0.285, 0.26), (0.66, 0.66, 0.64), (0.24, 0.15, 0.085)


def glass(r):
    """켜 둔 창이면 밝은 색"""
    if r.random() < 0.42:
        return (0.02, 0.025, 0.03)
    return ((0.95, 0.62, 0.28), (0.9, 0.7, 0.42), (0.72, 0.78, 0.8))[int(r.choice([0, 0, 1, 2]))]


def window(r, face, along, up, wide, high, w, d, y, door=False):
    """face는 f 앞, b 뒤, l 왼쪽(+x), r 오른쪽 벽"""
    s = {"f": 1, "b": -1, "l": 1, "r": -1}[face]
    if not door:
        bar(face, along, up, high, w, d, y)
    paint = (0.10, 0.13, 0.15) if door else glass(r)
    if face in "fb":
        z = d / 2 * s
        for grow, out, color, kind in ((0.08, 0.03, FRAME, 0), (0, 0.05, paint, 4)):
            a, b, q = along - (wide / 2 + grow) * s, along + (wide / 2 + grow) * s, z + out * s
            things.quad([a, y + up - grow, q], [b, y + up - grow, q], [b, y + up + high + grow, q], [a, y + up + high + grow, q], color, kind, 9)
    else:
        x = w / 2 * s
        for grow, out, color, kind in ((0.08, 0.03, FRAME, 0), (0, 0.05, paint, 4)):
            a, b, q = along + (wide / 2 + grow) * s, along - (wide / 2 + grow) * s, x + out * s
            things.quad([q, y + up - grow, a], [q, y + up - grow, b], [q, y + up + high + grow, b], [q, y + up + high + grow, a], color, kind, 9)


def bar(face, along, up, high, w, d, y):
    """미닫이창 가운데의 살"""
    s = {"f": 1, "b": -1, "l": 1, "r": -1}[face]
    out = ((d if face in "fb" else w) / 2 + 0.065) * s
    at = (lambda a, h: [along + a * s, y + up + h, out]) if face in "fb" else (lambda a, h: [out, y + up + h, along - a * s])
    things.quad(at(-0.035, 0), at(0.035, 0), at(0.035, high), at(-0.035, high), FRAME, 0, 9)


def openings(r, w, d, floors):
    for k in range(floors):
        y = k * 2.8 + 0.1
        front = [-w * 0.3, w * 0.3] if k == 0 else [-w * 0.27, w * 0.27]
        for a in front:
            window(r, "f", a, 0.85 if k else 0.55, min(2.1, w * 0.26), 1.25 if k else 1.65, w, d, y)
        if k == 0:
            window(r, "f", 0, 0.02, 1.0, 2.1, w, d, y, door=True)
        for face, reach in (("l", d), ("r", d), ("b", w)):
            if r.random() < 0.8:
                window(r, face, r.uniform(-0.2, 0.2) * reach, 0.95, 1.2, 1.05, w, d, y)


def roof(w, d, y, paint, hip, pitch):
    """기와지붕. hip이면 네 쪽으로 기운다"""
    a, b, over = w / 2 + 0.45, d / 2 + 0.55, 0.13
    top, ridge = y + b * pitch, (a - b * 0.75 if hip else a)
    low = [[-a, y - over, b], [a, y - over, b], [a, y - over, -b], [-a, y - over, -b]]
    left, right = [ridge, top, 0], [-ridge, top, 0]
    things.quad(low[0], low[1], left, right, paint, 2, 3)
    things.quad(low[2], low[3], right, left, paint, 2, 3)
    if hip:
        things.quad(low[1], low[2], left, left, paint, 2, 3)
        things.quad(low[3], low[0], right, right, paint, 2, 3)
    drop = np.array([0, 0.12, 0])
    for p, q in zip(low, low[1:] + low[:1]):  # 처마의 두께
        things.quad(np.array(p) - drop, np.array(q) - drop, q, p, np.array(paint) * 0.6, 0, 9)
    things.quad(*(np.array(p) - drop for p in low[::-1]), (0.34, 0.32, 0.29), 0, 9)
    things.tube([right, left], 0.11, np.array(paint) * 0.7, sides=6)
    return top


def tank(x, y, z, paint):
    things.lathe([x, y, z], [[0.62, 0], [0.66, 0.5], [0.62, 1.0], [0.62, 1.0], [0.3, 1.22], [0.3, 1.22], [0.3, 1.32], [0.3, 1.32], [0, 1.32]], paint, 6, 12)


def house(site, seed):
    r = np.random.default_rng(seed)
    w, d, floors = site.w, site.d, site.high
    wall = np.array(WHITES[r.integers(len(WHITES))]) * r.uniform(0.9, 1.04)
    things.place(site.x, site.floor, site.z, site.turn)
    things.box([0, -3.2, 0], [w + 0.5, 3.3, d + 0.5], CEMENT if r.random() < 0.5 else STONE, 5 if r.random() < 0.5 else 1, skip="u", cut=3)
    high = floors * 2.8 + 0.1
    things.box([0, 0.1, 0], [w, high, d], wall, 0, skip="tu", cut=2.6)
    openings(r, w, d, floors)
    if site.kind == "gable":
        hip = r.random() < 0.55
        paint = np.array(ROOFS[r.integers(len(ROOFS))]) * r.uniform(0.85, 1.12)
        pitch = r.uniform(0.42, 0.56)
        roof(w, d, high + 0.1, paint, hip, pitch)
        if not hip:
            for s in (1, -1):
                peak = [w / 2 * s, high + 0.1 + d / 2 * pitch, 0]
                things.quad([w / 2 * s, high + 0.05, d / 2 * s], [w / 2 * s, high + 0.05, -d / 2 * s], peak, peak, wall, 0, 9)
        if r.random() < 0.5:  # 앞에 덧댄 처마
            things.quad([-w * 0.42, 2.25, d / 2 + 1.5], [w * 0.42, 2.25, d / 2 + 1.5], [w * 0.42, 2.62, d / 2], [-w * 0.42, 2.62, d / 2], paint * 0.9, 2, 3)
            things.quad([w * 0.42, 2.2, d / 2 + 1.5], [-w * 0.42, 2.2, d / 2 + 1.5], [-w * 0.42, 2.57, d / 2], [w * 0.42, 2.57, d / 2], (0.3, 0.29, 0.27), 0, 3)
            for a in (-w * 0.4, w * 0.4):
                things.tube([[a, 0, d / 2 + 1.42], [a, 2.25, d / 2 + 1.42]], 0.045, FRAME, 6, 5, False)
    else:
        top = high + 0.1
        things.quad([-w / 2, top - 0.02, d / 2], [w / 2, top - 0.02, d / 2], [w / 2, top - 0.02, -d / 2], [-w / 2, top - 0.02, -d / 2], (0.045, 0.27, 0.13), 8, 2.6)
        for at, size in (([0, top - 0.05, d / 2 - 0.08], [w, 0.5, 0.16]), ([0, top - 0.05, -d / 2 + 0.08], [w, 0.5, 0.16]), ([w / 2 - 0.08, top - 0.05, 0], [0.16, 0.5, d - 0.32]), ([-w / 2 + 0.08, top - 0.05, 0], [0.16, 0.5, d - 0.32])):
            things.box(at, size, wall * 0.95, 0, skip="u", cut=4)
        a, b = w * r.uniform(-0.34, 0.34), -d * 0.24
        things.box([a, top, b], [1.5, 0.35, 1.5], CEMENT, 5, skip="u", cut=9)
        tank(a, top + 0.35, b, (0.03, 0.14, 0.42) if r.random() < 0.6 else (0.72, 0.47, 0.03))
        if r.random() < 0.6:  # 옥상에 널어 둔 빨래
            y, z = top + 1.75, d * 0.18
            for s in (-1, 1):
                things.tube([[w * 0.36 * s, top, z], [w * 0.36 * s, y, z]], 0.03, FRAME, 6, 5, False)
            along = -w * 0.32
            while along < w * 0.27:
                wide, tall = r.uniform(0.45, 0.95), r.uniform(0.6, 1.15)
                paint = ((0.82, 0.82, 0.8), (0.75, 0.2, 0.16), (0.2, 0.36, 0.62), (0.84, 0.7, 0.3), (0.8, 0.8, 0.82))[r.integers(5)]
                for s in (1, -1):
                    p = [[along, y - tall, z], [along + wide, y - tall, z], [along + wide, y, z], [along, y, z]]
                    things.quad(*(p if s > 0 else [p[1], p[0], p[3], p[2]]), paint, 0, 9)
                along += wide + r.uniform(0.1, 0.4)
        if floors == 2:  # 벽에 붙여 쌓은 바깥 계단
            a, front = w / 2 + 0.5, d / 2 - 0.4
            count = 10
            rise, tread = 2.85 / count, (d - 2.2) / count
            for k in range(count):
                things.box([a, -0.6, front - (k + 0.5) * tread], [1.0, 0.6 + (k + 1) * rise, tread + 0.004], CEMENT, 5, skip="uf" if k == 0 else "u", cut=3)
            back = front - count * tread
            things.box([a, -0.6, (back - d / 2) / 2], [1.0, 3.45, back + d / 2], CEMENT, 5, skip="u", cut=3)
            rail = [[w / 2 + 0.94, rise + 0.9, front - 0.1], [w / 2 + 0.94, 3.75, back], [w / 2 + 0.94, 3.75, -d / 2 + 0.06], [w / 2 + 0.1, 3.75, -d / 2 + 0.06]]
            things.tube(rail, 0.03, FRAME, 6, 5, False)
            for x_, top, low, z_ in ((rail[0][0], rail[0][1], rise, front - 0.1), (rail[0][0], (rail[0][1] + 3.75) / 2, 2.85 * 0.5, (front + back) / 2), (rail[0][0], 3.75, 2.85, back), (rail[0][0], 3.75, 2.85, -d / 2 + 0.06)):
                things.tube([[x_, low, z_], [x_, top, z_]], 0.026, FRAME, 6, 5, False)


for i, site in enumerate(sites):
    house(site, 7000 + i)

# ---- 길 양옆의 담. 땅이 높으면 돌로 쌓은 옹벽, 낮으면 난간, 비슷하면 낮은 담이다
STEP = 1.5
spots = np.linspace(0, LENGTH, round(LENGTH / STEP) + 1)[:-1]


def band(sel, side, near, far, paint, kind, low, high, foot):
    """길을 따라 선 담. low와 high는 길에서 잰 높이(줄마다 달라도 된다), foot은 바깥쪽이 내려가는 깊이"""
    lane = road_height(spots[sel])
    line = lambda across: np.stack(beside(spots[sel], side * across)[:2], 1)
    a, b = line(near), line(far)
    up = lambda p, y: np.stack([p[:, 0], y, p[:, 1]], 1)
    high = np.broadcast_to(high, len(sel))
    rows = [(up(a, lane + low), up(a, lane + high)), (up(a, lane + high), up(b, lane + high)), (up(b, lane + high), up(b, lane + foot))]
    for low_, high_ in rows:
        grid = np.stack([low_, high_])
        things.sheet(grid if side > 0 else grid[:, ::-1], paint, kind)


def runs(kind):
    """같은 값이 이어지는 구간들. 끝이 이웃과 맞닿게 하나씩 더한다"""
    n = len(kind)
    first = next((i for i in range(n) if kind[i] != kind[i - 1]), 0)
    i = 0
    while i < n:
        j = i
        while j < n and kind[(first + j) % n] == kind[(first + i) % n]:
            j += 1
        yield kind[(first + i) % n], np.arange(first + i, first + j + 1) % n
        i = j


things.place()
for side in (1, -1):
    x, z, _ = beside(spots, side * 9.5)
    rise = np.convolve(np.pad(land.level(x, z) - road_height(spots), 6, "wrap"), np.ones(13) / 13, "valid")
    kind = np.where(rise < -0.9, "rail", np.where(rise > 0.9, "stone", "low")).astype(object)
    if side < 0:
        kind[quay(spots)] = "sea"
    for name, sel in runs(kind):
        if name == "sea":
            band(sel, side, WALL, WALL + 0.42, (0.80, 0.80, 0.77), 9, -0.3, 0.72, SEA - 3.5)
        elif name == "stone":
            band(sel, side, WALL, WALL + 0.5, STONE, 1, -0.3, np.clip(rise[sel] * 0.95, 0.8, 2.5), -0.4)
        elif name == "low":
            band(sel, side, WALL, WALL + 0.3, WHITES[int(rng.integers(3))], 0, -0.3, 0.78, -0.8)
        else:
            band(sel, side, WALL, WALL + 0.35, CEMENT, 5, -0.3, 0.16, -2.6)
            lane = road_height(spots[sel])
            x, z, _ = beside(spots[sel], side * (WALL + 0.17))
            for up in (0.55, 0.98):
                things.tube(np.stack([x, lane + up, z], 1), 0.035, FRAME, 6, 5, False)
            for a, y, b in zip(x[::2], lane[::2], z[::2]):
                things.tube([[a, y + 0.1, b], [a, y + 1.0, b]], 0.045, FRAME, 6, 6, False)

# ---- 전봇대와 가로등
POLES = 19
tops = []
for k in range(POLES):
    spot = LENGTH * (k + 0.5) / POLES  # 차를 세워 두는 출발선은 두 기둥의 한가운데다
    x, z, turn = (float(v) for v in beside(spot, WALL + 0.72))
    y = level(x, z)
    road = float(road_height(spot % LENGTH))
    things.place(x, y - 0.5, z, turn, tilt=(rng.normal(0, 0.012), rng.normal(0, 0.012)))
    high = road - y + 8.3
    things.tube([[0, 0, 0], [0, high * 0.5, 0], [0, high, 0]], [0.17, 0.145, 0.115], (0.50, 0.49, 0.47), 5, 8)
    things.box([0, high - 0.55, 0.13], [1.7, 0.11, 0.09], (0.3, 0.3, 0.3), 6, cut=9)
    if k % 3 == 1:
        things.lathe([0.42, high - 2.1, 0.0], [[0.24, 0], [0.24, 0.75], [0.24, 0.75], [0, 0.8]], (0.42, 0.43, 0.42), 6, 10)
    tops.append([[x + math.cos(turn) * a, road + 7.86, z - math.sin(turn) * a] for a in (-0.7, 0, 0.7)] + [[x, road + 6.4, z]])


def lamp(x, y, z, turn, arm, road):
    """길 위로 뻗은 가로등"""
    things.place(x, y, z, turn)
    things.tube([[0, 0, 0], [arm * 0.5, 0.32, 0], [arm, 0.4, 0]], 0.035, FRAME, 6, 5, False)
    things.box([arm * 1.12, 0.33, 0], [0.62, 0.1, 0.24], (0.36, 0.37, 0.38), 6, cut=9)
    things.quad([arm * 1.12 - 0.26, 0.325, -0.1], [arm * 1.12 + 0.26, 0.325, -0.1], [arm * 1.12 + 0.26, 0.325, 0.1], [arm * 1.12 - 0.26, 0.325, 0.1], (1.0, 0.8, 0.5), 4, 9)
    a, b = x + math.cos(turn) * arm * 1.12, z - math.sin(turn) * arm * 1.12
    lamps.append([a, b, road, 1.0])
    halos.append([a, y + 0.3, b, 2.2, 0])


for k in range(POLES):
    spot = LENGTH * (k + 0.5) / POLES
    if quay(spot):
        continue
    x, z, turn = (float(v) for v in beside(spot, WALL + 0.72))
    lamp(x, float(road_height(spot % LENGTH)) + 5.3, z, turn, -1.7, float(road_height(spot % LENGTH)))
for spot in [*np.arange(512, LENGTH - 10, 24), *np.arange(12, 97, 24)]:
    x, z, turn = (float(v) for v in beside(spot, -(WALL + 0.21)))
    road = float(road_height(spot % LENGTH))
    things.place(x, road + 0.6, z, turn)
    things.tube([[0, 0, 0], [0, 5.0, 0]], [0.075, 0.05], (0.70, 0.71, 0.72), 6, 7, False)
    lamp(x, road + 5.5, z, turn, 1.3, road)


def line(a, b, sag, steps=7):
    t = np.linspace(0, 1, steps + 1)[:, None]
    path = np.array(a) * (1 - t) + np.array(b) * t - np.array([0, 1, 0]) * sag * 4 * t * (1 - t)
    for p, q in zip(path[:-1], path[1:]):
        wires.extend([*p, *q])


for k in range(POLES):
    for a, b in zip(tops[k], tops[(k + 1) % POLES]):
        line(a, b, 0.8)
    # 집으로 들어가는 줄
    x, y, z = tops[k][3]
    for site in sorted(sites, key=lambda s: (s.x - x) ** 2 + (s.z - z) ** 2)[:3]:
        line([x, y, z], [site.x, site.floor + site.high * 2.8, site.z], 0.35, 4)

# ---- 방파제와 등대
TOP = 0.7  # 방파제 바닥의 높이


def lighthouse(x, z, turn, paint):
    """방파제 끝의 등대. turn은 문이 보는 쪽. 등불의 자리를 돌려준다"""
    paint = np.array(paint)
    pale = (0.80, 0.80, 0.77)
    things.place(x, TOP, z, turn)
    things.lathe([0, 0, 0], [[2.35, 0], [2.35, 0.22], [2.35, 0.22], [2.0, 0.22], [2.0, 0.22], [2.0, 0.44], [2.0, 0.44], [1.2, 0.44]], CEMENT, 5, 28)
    foot, high = 0.44, 8.8
    wide = lambda y: 1.44 - 0.48 * (y / high) ** 0.8  # 위로 갈수록 가늘어지는 몸통
    things.lathe([0, foot, 0], [[wide(y), y] for y in np.linspace(0, high, 9)], paint, 0, 28)
    # 난간을 두른 발코니
    deck = foot + high
    rim = 1.52
    things.lathe([0, deck, 0], [[wide(high), -0.42], [rim - 0.08, 0], [rim - 0.08, 0], [rim, 0], [rim, 0], [rim, 0.16], [rim, 0.16], [0.6, 0.16]], paint, 0, 28)
    floor = deck + 0.16
    for a in np.arange(12) * math.tau / 12:
        things.tube([[math.sin(a) * 1.44, floor, math.cos(a) * 1.44], [math.sin(a) * 1.44, floor + 0.92, math.cos(a) * 1.44]], 0.026, pale, 6, 5, False)
    for up in (0.48, 0.92):
        things.tube([[math.sin(a) * 1.44, floor + up, math.cos(a) * 1.44] for a in np.linspace(0, math.tau, 25)], 0.024, pale, 6, 5, False)
    # 등롱: 낮은 벽, 창살, 등불, 둥근 지붕
    things.lathe([0, floor, 0], [[0.74, 0], [0.74, 0.42], [0.74, 0.42], [0.2, 0.42]], paint, 0, 20)
    things.lathe([0, floor + 0.42, 0], [[0.16, 0], [0.34, 0.16], [0.40, 0.5], [0.34, 0.84], [0.16, 1.0]], (1.0, 0.9, 0.7), 7, 14)
    for a in (np.arange(8) + 0.5) * math.tau / 8:
        things.tube([[math.sin(a) * 0.70, floor + 0.42, math.cos(a) * 0.70], [math.sin(a) * 0.70, floor + 1.46, math.cos(a) * 0.70]], 0.03, pale, 6, 5, False)
    things.lathe([0, floor + 1.46, 0], [[0.2, 0], [0.92, 0], [0.92, 0], [0.92, 0.09], [0.92, 0.09], [0.78, 0.30], [0.52, 0.52], [0.18, 0.64], [0.18, 0.64], [0.10, 0.80], [0, 0.84]], paint, 0, 20)
    things.tube([[0, floor + 2.2, 0], [0, floor + 3.3, 0]], 0.022, FRAME, 6, 5, False)
    # 문이 달린 어귀: 몸통에서 조금 튀어나온 벽과 차양, 계단 한 단
    front = wide(0) + 0.16
    things.box([0, foot, front / 2 + 0.2], [1.24, 2.35, front - 0.4], paint, 0, skip="ub", cut=1.2)
    things.box([0, foot + 2.35, front / 2 + 0.28], [1.46, 0.12, front - 0.1], pale, 0, cut=9)
    things.box([0, foot, front + 0.012], [0.92, 2.08, 0.03], pale, 0, skip="ub", cut=9)
    things.box([0, foot + 0.04, front + 0.035], [0.76, 1.96, 0.03], (0.20, 0.25, 0.27), 6, skip="ub", cut=9)
    things.box([0, 0.2, front + 0.42], [1.3, 0.13, 0.5], CEMENT, 5, skip="u", cut=9)
    # 몸통을 따라 난 작은 창
    for a, up in ((0, 4.2), (0, 6.8), (1.9, 2.8), (-1.9, 5.4), (math.pi, 4.0), (math.pi, 6.6)):
        at = np.array([math.sin(a), 0, math.cos(a)])
        things.place(x + math.sin(turn + a) * (wide(up) - 0.06), TOP + foot + up, z + math.cos(turn + a) * (wide(up) - 0.06), turn + a, tilt=(-0.052, 0))
        things.box([0, 0, 0], [0.56, 0.80, 0.24], pale, 0, skip="b", cut=9)
        things.box([0, 0.09, 0.02], [0.40, 0.62, 0.24], (0.06, 0.09, 0.11), 4, skip="b", cut=9)
    return [x, TOP + floor + 0.92, z]


def jetty(path, seed, paint):
    """콘크리트 덩이를 이어 만든 방파제. 바깥 바다 쪽에는 낮은 벽과 네 발 달린 블록이 있다"""
    r = np.random.default_rng(seed)
    path = np.array(path, float)
    run = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    t = np.linspace(0, run[-1], round(run[-1] / 1.5) + 1)
    x, z = np.interp(t, run, path[:, 0]), np.interp(t, run, path[:, 1])
    for _ in range(16):
        x[1:-1], z[1:-1] = (x[:-2] + x[2:] + 2 * x[1:-1]) / 4, (z[:-2] + z[2:] + 2 * z[1:-1]) / 4
    way = np.stack([np.gradient(x), np.gradient(z)], 1)
    way /= np.linalg.norm(way, axis=1, keepdims=True)
    side = np.stack([way[:, 1], -way[:, 0]], 1)  # 왼쪽
    out = np.sign(side[len(t) // 2] @ np.array([-1.0, 0.0])) or 1  # 바깥 바다 쪽
    row = lambda a, y: np.stack([x + side[:, 0] * a * out, np.full(len(t), float(y)), z + side[:, 1] * a * out], 1)
    last = len(t) - 1 - round(3.2 / 1.5)  # 벽은 등대가 선 둥근 끝에 닿기 전에 멈춘다
    things.place()
    line = [(-3.5, SEA - 4), (-2.7, TOP), (-1.9, TOP), (-0.6, TOP), (0.8, TOP), (1.7, TOP), (1.7, 1.75), (2.35, 1.75), (4.6, SEA - 4)]
    curb = [(-2.7, TOP), (-2.7, TOP + 0.16), (-2.42, TOP + 0.16), (-2.42, TOP)]
    for rows, stop in ((line[:6], len(t)), (line[5:8], last), (line[7:], len(t)), (curb, last)):
        for p, q in zip(rows[:-1], rows[1:]):
            grid = np.stack([row(*p)[:stop], row(*q)[:stop]])
            things.sheet(grid if out > 0 else grid[:, ::-1], CEMENT, 5)
    # 벽이 없는 끝에서는 바깥 비탈이 바닥에서 바로 내려간다
    edge = np.stack([row(1.7, TOP)[last - 1:], row(2.7, TOP)[last - 1:]])
    things.sheet(edge if out > 0 else edge[:, ::-1], CEMENT, 5)
    end = [row(a, y)[last - 1] for a, y in ((1.7, TOP - 0.5), (3.02, TOP - 0.5), (2.35, 1.75), (1.7, 1.75))]
    things.quad(*(end if out < 0 else [end[1], end[0], end[3], end[2]]), CEMENT, 5, 9)
    # 덩이가 만나는 이음매
    skin = [(-3.53, SEA - 3.9), (-2.73, TOP + 0.18), (-2.40, TOP + 0.18), (-2.40, TOP + 0.015), (1.685, TOP + 0.015), (1.685, 1.765), (2.365, 1.765), (4.63, SEA - 3.9)]
    for k in range(4, last - 1, 4):
        for (a, p), (b, q) in zip(skin[:-1], skin[1:]):
            low, up, gap = row(a, p)[k], row(b, q)[k], np.array([way[k, 0], 0, way[k, 1]]) * 0.035
            corner = [low - gap, low + gap, up + gap, up - gap]
            things.quad(*(corner if out > 0 else corner[::-1]), np.array(CEMENT) * 0.30, 5, 9)
    # 배를 묶는 쇠말뚝과 배가 닿는 자리의 고무
    for k in range(6, last - 2, 6):
        post = row(-2.05, TOP)[k]
        things.place(*post)
        things.lathe([0, 0, 0], [[0.20, 0], [0.20, 0.06], [0.12, 0.10], [0.11, 0.34], [0.19, 0.40], [0.19, 0.48], [0, 0.52]], (0.62, 0.42, 0.03), 6, 12)
        rubber = row(-2.86, TOP - 1.15)[k]
        things.place(rubber[0], rubber[1], rubber[2], math.atan2(way[k, 0], way[k, 1]))
        things.tube([[0, 0, -0.5], [0, 0, 0.5]], 0.2, (0.03, 0.03, 0.03), 6, 8)
    # 등대가 선 둥근 끝
    head = np.array([x[-1], z[-1]])
    things.place()
    things.lathe([head[0], SEA - 4, head[1]], [[4.9, 0], [4.25, TOP - SEA + 4], [4.25, TOP - SEA + 4], *([far, TOP - SEA + 4] for far in (3.9, 3.4, 2.9, 2.5, 2.2))], CEMENT, 5, 32)
    things.lathe([head[0], TOP, head[1]], [[4.25, 0], [4.25, 0.16], [4.25, 0.16], [3.97, 0.16], [3.97, 0.16], [3.97, 0]], CEMENT, 5, 32)
    # 네 발 달린 콘크리트 블록. 벽을 뚫고 나오지 않게 바깥 비탈에 기대어 쌓는다
    legs = np.array([[0, 1, 0], [0.943, -0.333, 0], [-0.471, -0.333, 0.816], [-0.471, -0.333, -0.816]])
    spots = [(row(a, y)[k], way[k]) for k in range(3, len(t) - 2, 2) for a, y in ((4.25, -0.35), (5.75, -1.45))]
    face = math.atan2(side[-1, 0] * out, side[-1, 1] * out)
    spots += [(np.array([head[0] + math.sin(face + a) * far, y, head[1] + math.cos(face + a) * far]), way[-1]) for a in np.arange(-0.2, 2.0, 0.32) * np.sign(math.sin(math.atan2(way[-1, 0], way[-1, 1]) - face) or 1) for far, y in ((5.7, -0.7), (7.1, -1.6))]
    for at, along in spots:
        if r.random() < 0.1:
            continue
        slide = r.uniform(-0.5, 0.5)
        things.place(at[0] + along[0] * slide, at[1] + r.uniform(-0.2, 0.2), at[2] + along[1] * slide, r.uniform(0, 6.3), 1, (r.uniform(-1, 1), r.uniform(-1, 1)))
        for leg in legs:
            things.tube([[0, 0, 0], leg * 1.10, leg * 1.18], [0.44, 0.29, 0.10], np.array(CEMENT) * r.uniform(0.88, 1.12), 5, 6, False)
    back = way[-6]
    return lighthouse(head[0], head[1], math.atan2(-back[0], -back[1]), paint)


RED, WHITE = (0.52, 0.03, 0.02), (0.82, 0.82, 0.80)
# 빨간 등대는 길에서 멀리 떨어진 곶 앞바다에 선다. 방파제 길을 달리는 동안 화면 가운데와 오른쪽 위 글자 사이로 보이는 자리다
light = jetty([(-14, 141), (-26, 148), (-38, 155), (-49, 156), (-55, 149)], 5, RED)
other = jetty([(-9, -106), (-32, -106), (-56, -94), (-66, -70), (-64, -44), (-58, -24)], 6, WHITE)
halos.append([*light, 5.0, 1])
halos.append([*other, 4.0, 2])


# ---- 고깃배
def boat(x, z, turn, long, wide, stripe, seed, squid=False):
    r = np.random.default_rng(seed)
    things.place(x, SEA, z, turn)
    SHELL, PALE, RUBBER = (0.82, 0.82, 0.80), (0.75, 0.75, 0.74), (0.03, 0.03, 0.03)
    t = np.linspace(0, 1, 17)
    beam = wide / 2 * np.minimum(1, 0.86 + t * 0.7) * np.sqrt(np.clip(1 - np.clip((t - 0.45) / 0.555, 0, 1) ** 2.4, 0, 1))
    deck = 0.80 + 0.80 * np.clip((t - 0.35) / 0.65, 0, 1) ** 1.8 + 0.10 * (1 - t) ** 2
    zed = (t - 0.5) * long
    # 배의 옆면: 아래에서 위로 갈수록 넓어지고 뱃머리는 앞으로 내민다
    row = lambda k, y, push=0.0: np.stack([beam * k, y, zed + push * np.clip((t - 0.5) * 2, 0, 1) ** 2], 1)
    flat = lambda y: np.full(len(t), y)
    bands = [(row(0.55, flat(-0.5), -0.6), row(0.88, flat(0.05)), (0.30, 0.05, 0.035)), (row(0.88, flat(0.05)), row(0.99, deck - 0.30, 0.26), SHELL),
             (row(0.99, deck - 0.30, 0.26), row(1.01, deck - 0.06, 0.34), stripe), (row(1.01, deck - 0.06, 0.34), row(1.04, deck + 0.30, 0.46), SHELL)]
    for low, high, paint in bands:
        for s in (1, -1):
            grid = np.stack([low, high]) * [s, 1, 1]
            things.sheet(grid[:, ::-1] if s > 0 else grid, paint, 11)
        a, b = low[0], high[0]  # 뒤판도 옆면과 같은 띠로 이어진다
        things.quad(a, a * [-1, 1, 1], b * [-1, 1, 1], b, paint, 11, 9)
    # 뱃전의 두께와 안쪽 면, 갑판
    lip, inner, base_ = row(1.04, deck + 0.30, 0.46), row(0.95, deck + 0.30, 0.30), row(0.93, deck, 0.26)
    inner[0, 2] = base_[0, 2] = zed[0] + 0.10
    for s in (1, -1):
        for low, high, paint in ((lip, inner, SHELL), (inner, base_, (0.66, 0.70, 0.67))):
            grid = np.stack([low, high]) * [s, 1, 1]
            things.sheet(grid[:, ::-1] if s > 0 else grid, paint, 11)
    things.quad(lip[0], lip[0] * [-1, 1, 1], inner[0] * [-1, 1, 1], inner[0], SHELL, 11, 9)
    things.quad(base_[0] * [-1, 1, 1], base_[0], inner[0], inner[0] * [-1, 1, 1], (0.66, 0.70, 0.67), 11, 9)
    things.sheet(np.stack([base_, base_ * [-1, 1, 1]])[:, ::-1], (0.28, 0.44, 0.40), 11)
    # 옆구리를 두르는 고무 띠
    for s in (1, -1):
        things.tube(row(1.03, deck - 0.05, 0.36)[:-1] * [s, 1, 1], 0.045, RUBBER, 11, 5, False)
    things.tube([bands[3][0][0] * [1.02, 1, 1] - [0, 0, 0.02], bands[3][0][0] * [-1.02, 1, 1] - [0, 0, 0.02]], 0.05, RUBBER, 11, 5, False)
    # 조타실: 네 쪽에 창이 있고 지붕이 앞으로 조금 나온다
    c, h, base = -long * 0.17, 1.95, float(np.interp(0.33, t, deck))
    a, b = wide * 0.27, long * 0.115
    things.box([0, base, c], [a * 2, h, b * 2], SHELL, 11, skip="u", cut=1.0)
    things.box([0, base + 0.02, c], [a * 2 + 0.03, 0.20, b * 2 + 0.03], stripe, 11, skip="ut", cut=9)
    things.box([0, base + h, c + 0.12], [a * 2 + 0.34, 0.09, b * 2 + 0.56], stripe, 11, cut=9)
    lit = (0.9, 0.7, 0.4) if squid else (0.03, 0.04, 0.05)
    y0, y1 = base + 0.98, base + 1.66

    def pane(face, u0, u1, low=y0):
        """조타실 벽의 창 한 장. face는 (바깥쪽 x, 바깥쪽 z)"""
        fx, fz = face
        for grow, out, paint, kind in ((0.045, 0.012, PALE, 11), (0, 0.024, lit, 12)):
            q = lambda u, y: [fx * (a + out) + fz * u, y, c + fz * (b + out) - fx * u]
            things.quad(q(u0 - grow, low - grow), q(u1 + grow, low - grow), q(u1 + grow, y1 + grow), q(u0 - grow, y1 + grow), paint, kind, 9)

    third = a * 2 / 3
    for k in range(3):
        pane((0, 1), -a + third * k + 0.07, -a + third * (k + 1) - 0.07)
    for s in (1, -1):
        pane((s, 0), -b + 0.12, -0.06)
        pane((s, 0), 0.06, b - 0.12)
    pane((0, -1), -a + 0.12, -0.12)
    things.box([a * 0.42 * -1, base + 0.06, c - b - 0.015], [a * 0.72, 1.62, 0.03], (0.60, 0.62, 0.61), 11, skip="uf", cut=9)
    for s in (1, -1):  # 지붕 위의 난간
        things.tube([[a * s, base + h + 0.09, c - b], [a * s, base + h + 0.42, c - b], [a * s, base + h + 0.42, c + b], [a * s, base + h + 0.09, c + b]], 0.018, PALE, 11, 4, False)
    things.tube([[a, base + h + 0.42, c - b], [-a, base + h + 0.42, c - b]], 0.018, PALE, 11, 4, False)
    # 벽에 건 구명 튜브
    ring = [[-(a + 0.05), base + 0.62 + 0.24 * math.cos(v), c + 0.24 * math.sin(v)] for v in np.linspace(0, math.tau, 13)]
    things.tube(ring, 0.055, (0.80, 0.20, 0.03), 11, 6, False)
    # 돛대와 줄
    mast = base + h + (2.6 if squid else 1.7)
    things.tube([[0, base + h, c], [0, mast, c]], 0.045, PALE, 11, 6, False)
    things.tube([[-0.5, mast - 0.45, c], [0.5, mast - 0.45, c]], 0.025, PALE, 11, 4, False)
    bow = [0, float(deck[-1]) + 1.05, long * 0.47]
    things.tube([[0, float(deck[-1]), long * 0.47], bow], 0.04, PALE, 11, 5, False)
    for end in (bow, [0, base + 1.4, -long * 0.48]):
        things.tube([[0, mast - 0.1, c], end], 0.012, (0.2, 0.2, 0.2), 11, 3, False)
    things.tube([[0, base, -long * 0.48], [0, base + 1.45, -long * 0.48]], 0.035, PALE, 11, 5, False)
    if squid:  # 집어등을 두 줄로 매단다
        for s in (1, -1):
            rail = [[wide * 0.34 * s, base + 2.75, z_] for z_ in (-long * 0.42, long * 0.36)]
            things.tube(rail, 0.03, (0.7, 0.7, 0.7), 11, 4, False)
            for z_ in (rail[0][2] + 0.1, c, rail[1][2] - 0.1):
                things.tube([[wide * 0.34 * s, base, z_], [wide * 0.34 * s, base + 2.75, z_]], 0.028, PALE, 11, 4, False)
            for z_ in np.linspace(rail[0][2] + 0.3, rail[1][2] - 0.3, 11):
                things.lathe([wide * 0.34 * s, base + 2.36, z_], [[0.0, 0], [0.07, 0.03], [0.10, 0.11], [0.08, 0.20], [0.035, 0.27], [0.035, 0.39]], (0.80, 0.84, 0.86), 13, 10)
        halos.extend([x + math.sin(turn) * u * long, SEA + base + 2.4, z + math.cos(turn) * u * long, 8.5, 3] for u in (-0.32, 0, 0.28))
        lamps.append([x + 3, z, 0.0, 0.7])
    # 뱃전에 매단 타이어와 상자
    for s in (1, -1):
        for u in (-0.3, -0.05, 0.18):
            w = float(np.interp(u + 0.5, t, beam))
            things.tube([[(w * 0.95 + 0.07) * s, 0.42 + 0.26 * math.cos(v), long * u + 0.26 * math.sin(v)] for v in np.linspace(0, math.tau, 11)], 0.09, RUBBER, 11, 5, False)
    for _ in range(4):
        things.box([r.uniform(-0.5, 0.5) * wide * 0.5, float(np.interp(0.72, t, deck)) - 0.02, long * r.uniform(0.08, 0.27)], [0.62, 0.36, 0.44], ((0.05, 0.16, 0.5), (0.62, 0.30, 0.04), (0.55, 0.06, 0.05))[r.integers(3)], 11, cut=9)


BLUE, GREEN, CORAL, SKYBLUE = (0.03, 0.13, 0.42), (0.03, 0.27, 0.19), (0.62, 0.09, 0.05), (0.09, 0.36, 0.52)
FLEET = [(-8.4, -62, 0.0, 9.5, 2.9, BLUE), (-8.7, -48.5, 0.03, 11.5, 3.3, GREEN), (-12.4, -47, 0.05, 9.0, 2.7, CORAL), (-8.3, -20, 3.14, 8.6, 2.7, SKYBLUE), (-8.8, 13, 0.02, 13.0, 3.7, BLUE), (-13.0, 14.5, 0.0, 10.0, 3.0, CORAL),
         (-10.7, 36, 3.1, 9.0, 2.8, GREEN), (-15.8, 57, -0.2, 11.0, 3.2, SKYBLUE), (-31, 41, 0.6, 13.5, 3.8, GREEN), (-44, -14, 2.2, 10.0, 3.0, BLUE), (-20.2, 78, -0.1, 8.6, 2.7, CORAL)]
for i, (x, z, turn, long, wide, stripe) in enumerate(FLEET):
    boat(x, z, turn, long, wide, stripe, 90 + i, squid=i in (4, 8))
# 물에 뜬 선착장
things.place(-8.0, SEA, -34, 0)
things.box([-3.6, -0.3, 0], [9.0, 0.75, 2.6], (0.46, 0.44, 0.40), 11, skip="u")
for a in (-7.4, 0.2):
    things.tube([[a, -3, 1.6], [a, 2.3, 1.6]], 0.16, (0.5, 0.5, 0.5), 5, 8)
# 줄 맞춘 부표
for k in range(26):
    things.place(-34 - (k % 13) * 3.2, SEA - 0.06, -6 - (k // 13) * 9 + rng.normal(0, 0.3), 0)
    things.lathe([0, 0, 0], [[0, -0.2], [0.26, -0.04], [0.3, 0.12], [0.2, 0.32], [0, 0.4]], (0.75, 0.22, 0.03) if k % 4 == 0 else (0.8, 0.8, 0.78), 11, 8)

# ---- 길가의 오징어 덕장과 상자
for start, side in ((26, 1), (548, 1)):
    for row_ in range(2):
        ends = []
        for k in range(3):
            x, z, turn = (float(v) for v in beside(start + k * 3.4, side * (WALL + 1.0 + row_ * 0.9)))
            y = level(x, z)
            things.place(x, y - 0.1, z, turn)
            things.tube([[0, 0, 0], [0, 2.05, 0]], 0.045, WOOD, 0, 5)
            ends.append(np.array([x, y + 1.85, z]))
        for a, b in zip(ends[:-1], ends[1:]):
            line(a, b, 0.05, 2)
            things.place()
            for u in np.linspace(0.08, 0.92, 9):
                p = a + (b - a) * u - [0, 0.05, 0]
                way = (b - a) / np.linalg.norm(b - a)
                paint = np.array([0.66, 0.50, 0.36]) * rng.uniform(0.85, 1.15)
                for w0, w1, h0, h1 in ((0.13, 0.13, 0.0, 0.42), (0.1, 0.03, 0.42, 0.72)):
                    q = [p - way * w1 - [0, h1, 0], p + way * w1 - [0, h1, 0], p + way * w0 - [0, h0, 0], p - way * w0 - [0, h0, 0]]
                    things.quad(*q, paint, 0, 9)
                    things.quad(q[1], q[0], q[3], q[2], paint, 0, 9)

things.close()
land.wall = things


# ---- 나무와 풀
def free(x, z, gap):
    out = x - shore(z) > 2.0
    for site in sites:
        near = (np.abs(x - site.x) < 12) & (np.abs(z - site.z) < 12)
        out[near] &= site.outside(x[near], z[near]) > gap
    return out


def grove(x, z):
    ground, away, across, spot = land.height(x, z)
    n = len(x)
    wood = fbm(x, z, 50, 3)
    town = smooth(away, 44, 22)
    kind = np.where(rng.random(n) < 0.2 + 0.55 * town, TREE, np.where(rng.random(n) < 0.6, PINE, LEAN))
    tall = np.where(kind == TREE, rng.uniform(3.4, 5.6, n), rng.uniform(7.5, 13.5, n))
    keep = (away > WALL + 2.2) & (ground > 0.6) & (rng.random(n) < np.where(town > 0.5, 0.34, 0.45 + smooth(wood, -0.2, 0.3) * 0.55))
    keep &= ~((away < 17) & (kind != TREE)) & free(x, z, 1.9) & (land.normals(x, z)[:, 1] > 0.7)
    return keep, kind, tall


def tufts(x, z):
    ground, away, across, spot = land.height(x, z)
    n = len(x)
    clump = fbm(x + 40, z + 11, 9, 3) + rng.normal(0, 0.08, n)
    beach = ground < 0.5
    kind = np.where(beach, REED, np.where((clump > 0.16) & (away < 30), FLOWER, GRASS))
    tall = np.choose(kind - FLOWER, [rng.uniform(0.75, 1.3, n), rng.uniform(0.4, 0.95, n), rng.uniform(0.9, 1.7, n)])
    keep = (away > WALL + 0.75) & (ground > SEA + 0.9) & (rng.random(n) < smooth(away, 70, 16) * (0.35 + 0.65 * smooth(clump, -0.2, 0.2))) & free(x, z, 0.7)
    keep &= ~(quay(spot) & (across < 0) & (away < 12))
    # 담 앞의 좁은 틈에도 난다
    stray = (away > EDGE + 0.06) & (away < WALL - 0.14) & (rng.random(n) < 0.34 * smooth(clump, -0.05, 0.2))
    return keep | stray, np.where(stray & (kind == REED), GRASS, kind), np.where(stray, tall * 0.52, tall)


land.scatter(7000, 3.6, grove)
land.trees = len(land.plants)
land.scatter(76000, 0.8, tufts, root=0.1)
kinds = [int(p[0]) for p in land.plants]
print("나무", land.trees, "풀", len(kinds) - land.trees, [kinds.count(k) for k in range(6)], "집", len(sites), "길가", beside_road)

land.shadow()
plants = land.rows()
land.terrain([EDGE - 0.05, WALL + 0.1, 5.3, 6.4, 8.0, 10.0, 12.5, 16, 20, 25], SEA - 1.4, 5.0)
things.store(land, bright=0.42)

# 바다의 깊이(1/10m). 얕은 곳의 물빛과 물가의 거품에 쓴다
gx, gz = np.arange(-120, 13, 4.0), np.arange(-164, 193, 4.0)
mx, mz = (m.ravel() for m in np.meshgrid(gx, gz, indexing="ij"))
depth = np.clip((SEA - land.level(mx, mz)) * 10, -20, 60)
plan(plants=plants, wires=np.round(np.array(wires) * 50).astype(int).tolist(), lamps=[[round(v, 2) for v in row] for row in lamps], halos=[[round(float(v), 2) for v in row] for row in halos],
     light=[round(float(v), 3) for v in light], depth=np.round(depth).astype(int).tolist())
land.top()
