"""산길의 땅을 만든다: 지형, 길에 드리운 그림자, 나무와 가드레일 자리.
사용: Blender -b --factory-startup --python tools/places/pass.py -- 길.json 저장할폴더 (land.sh가 부른다)"""
import math
import os
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np

from ground import ALONG, BEND, COS, COUNT, EDGE, LENGTH, RX, RY, RZ, SIN, Ground, plan, road_height, smooth

FIR, PINE, LARCH, MAPLE, REED, SCRUB = range(6)
LOW = -46  # 이보다 낮은 땅은 구름에 묻혀 보이지 않는다
# 내려다보이는 구간 [시작, 끝](m). 바깥쪽 나무가 시야를 가리지 않게 한다
VIEWS = [(-60, 74), (150, 218), (330, 505), (585, 640)]
# 차를 세워 두고 둘러보는 자리. 출발선에서 앞뒤로 13m까지 산 쪽 갓길을 6m 넓히고 27m까지 좁힌다
BAY = [13, 27, 6]
SUN = [-0.77, math.tan(math.radians(26)), 0.64]
land = Ground(74, SUN, (-110, 245, -235, 240), {FIR: ("cone", 0.17), PINE: ("cone", 0.15), LARCH: ("cone", 0.15), MAPLE: ("round", 0.21)})
rng, fbm = land.rng, land.fbm


def bay(spot, across):
    away = np.abs((spot + LENGTH / 2) % LENGTH - LENGTH / 2)
    return BAY[2] * (1 - smooth(away, BAY[0], BAY[1])) * (across > 0)


land.room = bay


def shape(x, z, away, across, spot, other, base):
    road = road_height(spot)
    away = np.maximum(away - bay(spot, across), np.minimum(away, EDGE))
    base = road + (base - road) * smooth(away, 5, 17)
    inside = across > 0
    open_side = smooth(other, 21, 46)  # 굽이와 굽이 사이에서는 두 길을 곧게 잇는다
    past = np.maximum(0, away - EDGE)
    steep = 0.75 + 0.75 * np.clip(fbm(spot, across * 0, 34, 2) * 2 + 0.5, 0, 1)
    rise = 3.6 * steep * smooth(past, 0.4, 5) + 0.38 * np.maximum(0, past - 4)
    fall = 0.3 * past + 0.24 * np.maximum(0, past - 3) + 0.0016 * past ** 2
    shape = np.where(inside, rise, -fall) * open_side
    rough = fbm(x, z, 46) * 12 * smooth(away, 9, 34) + fbm(x + 90, z, 9, 3) * 1.5 * smooth(away, EDGE + 0.6, EDGE + 5)
    ditch = -0.2 * np.exp(-((past - 0.55) / 0.35) ** 2) * inside
    return base + shape + rough + ditch


land.lay(shape)


# ---- 가드레일: 산 쪽 비탈이 막아 주지 않는 곳에 세운다
def rails(side):
    at = (9.5 + bay(ALONG, np.full(COUNT, side))) * side
    bank = land.level(RX + COS * at, RZ - SIN * at) - RY
    need = bank < 1.3
    # 짧게 끊긴 곳은 잇고, 짧은 토막은 없앤다
    for keep, span in ((True, 26), (False, 16)):
        runs = np.flatnonzero(need != np.roll(need, 1))
        for a, b in zip(runs, np.append(runs[1:], runs[0] + COUNT) if len(runs) else []):
            if need[a] != keep and b - a < span:
                need[np.arange(a, b) % COUNT] = keep
    runs = np.flatnonzero(need != np.roll(need, 1))
    if not len(runs):
        return [[0, COUNT]] if need[0] else []
    ends = np.append(runs[1:], runs[0] + COUNT)
    return [[int(a), int(b)] for a, b in zip(runs, ends) if need[a]]


RAILS = {"left": rails(1), "right": rails(-1)}

def in_view(spot):
    spot = (spot + LENGTH / 2) % LENGTH - LENGTH / 2
    return np.any([(spot > a) & (spot < b) | (spot + LENGTH > a) & (spot + LENGTH < b) for a, b in VIEWS], axis=0)


def forest(x, z):
    ground, away, across, spot = land.height(x, z)
    away = away - bay(spot, across)
    n = len(x)
    patch = fbm(x, z, 60, 3)
    kind = np.where(patch + rng.normal(0, 0.12, n) > 0.13, LARCH, np.where(rng.random(n) < 0.6, FIR, PINE))
    kind = np.where((rng.random(n) < 0.34) & (away < 30), MAPLE, kind)
    tall = np.where(kind == MAPLE, rng.uniform(5.5, 9.5, n), rng.uniform(9, 17, n))
    # 길에 가까울수록 작은 나무가 선다. 내려다보이는 곳에서는 꼭대기가 길보다 낮은 나무만 남긴다
    tall *= 0.7 + 0.3 * smooth(away, 8, 22)
    clear = ~in_view(spot) | (across > 0) | (ground + tall < road_height(spot) + 0.2) | (rng.random(n) < 0.07)
    keep = (away > 6.6 + tall * 0.08) & (ground > LOW + 12) & clear & (rng.random(n) < 0.35 + 0.65 * smooth(away, 60, 24))
    return keep, kind, tall


def verge(x, z):
    ground, away, across, spot = land.height(x, z)
    away = away - bay(spot, across)
    n = len(x)
    reeds = fbm(x + 40, z + 11, 22, 2) + 0.12 * in_view(spot) + rng.normal(0, 0.07, n) > 0.04
    kind = np.where(reeds, REED, SCRUB)
    tall = np.where(reeds, rng.uniform(1.25, 2.1, n), rng.uniform(0.7, 1.35, n))
    # 가파른 바위에는 드문드문 난다
    room = 0.25 + 0.75 * smooth(land.normals(x, z)[:, 1], 0.68, 0.86)
    keep = (away > EDGE + 0.6 + 0.2 * tall) & (rng.random(n) < smooth(away, 17, 7) * room) & (away < 17)
    return keep, kind, tall


land.scatter(15000, 4.1, forest)
land.trees = len(land.plants)
land.scatter(60000, 1.15, verge)
kinds = [int(p[0]) for p in land.plants]
print("나무", land.trees, "풀", len(kinds) - land.trees, [kinds.count(k) for k in range(6)])

light = land.shadow()
plants = land.rows()
land.terrain([EDGE - 0.05, 4.95, 5.4, 6.0, 6.9, 8.1, 9.7, 12, 15, 19], LOW)
plan(rails=RAILS, bay=BAY, plants=plants)
print("땅 가드레일", RAILS, "그늘", round(float(light[24:40].mean()), 2))
land.top()
