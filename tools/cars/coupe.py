"""보닛이 길고 뒤가 매끈하게 흐르는 60년대풍 GT 쿠페. 실제 차를 본뜨지 않은 새 디자인.
Blender -b --factory-startup --python coupe.py -- <출력 폴더> [미리보기 이름,...]"""
import math
import os
import sys

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bake import publish  # noqa: E402
from carkit import *  # noqa: E402,F403

ARGS = sys.argv[sys.argv.index("--") + 1:]
OUT = ARGS[0]
SHOTS = ARGS[1].split(",") if len(ARGS) > 1 else []
bpy.ops.wm.read_factory_settings(use_empty=True)
MATS["seat"] = ((0.17, 0.020, 0.016), 0.0, 0.5)
MATS["lining"] = ((0.075, 0.066, 0.060), 0.0, 0.85)
MATS["dash"] = ((0.022, 0.020, 0.020), 0.0, 0.6)
MATS["wood"] = ((0.20, 0.075, 0.025), 0.0, 0.22)

FA, RA, WR = -1.30, 1.21, 0.325


def side(y, xs, top, zs=(0.165, 0.245, 0.45, 0.69)):
    return [(x, y, z) for x, z in zip(xs, zs)] + [(top[0], y, top[1])]


rows = [
    [(0.50, -2.02, 0.255), (0.60, -2.045, 0.325), (0.635, -2.06, 0.43), (0.635, -2.045, 0.535), (0.585, -2.005, 0.610), (0.43, -2.085, 0.612), (0.23, -2.125, 0.618), (0, -2.135, 0.622)],
    side(-1.84, (0.67, 0.755, 0.795, 0.790), (0.695, 0.712), (0.19, 0.27, 0.44, 0.595)) + [(0.525, -1.84, 0.682), (0.28, -1.84, 0.692), (0, -1.84, 0.702)],
    side(-1.56, (0.735, 0.825, 0.868, 0.866), (0.755, 0.800), (0.17, 0.25, 0.45, 0.655)) + [(0.565, -1.56, 0.744), (0.30, -1.56, 0.754), (0, -1.56, 0.768)],
    side(-1.22, (0.745, 0.840, 0.886, 0.886), (0.768, 0.842), (0.165, 0.245, 0.45, 0.685)) + [(0.575, -1.22, 0.790), (0.31, -1.22, 0.805), (0, -1.22, 0.822)],
    side(-0.80, (0.740, 0.822, 0.858, 0.858), (0.768, 0.838)) + [(0.605, -0.80, 0.822), (0.335, -0.80, 0.846), (0, -0.80, 0.862)],
    side(-0.42, (0.735, 0.812, 0.840, 0.842), (0.768, 0.843)) + [(0.678, -0.36, 0.862), (0.39, -0.455, 0.888), (0, -0.495, 0.897)],
    side(0.16, (0.735, 0.812, 0.838, 0.842), (0.768, 0.852)) + [(0.550, 0.215, 1.165), (0.325, 0.150, 1.212), (0, 0.120, 1.225)],
    side(0.52, (0.738, 0.816, 0.848, 0.854), (0.773, 0.862), (0.165, 0.245, 0.45, 0.70)) + [(0.548, 0.53, 1.180), (0.325, 0.52, 1.232), (0, 0.52, 1.246)],
    side(0.88, (0.742, 0.828, 0.876, 0.884), (0.790, 0.884), (0.165, 0.245, 0.45, 0.715)) + [(0.515, 0.93, 1.125), (0.305, 0.95, 1.178), (0, 0.96, 1.192)],
    side(1.25, (0.745, 0.842, 0.902, 0.908), (0.800, 0.902), (0.17, 0.25, 0.46, 0.73)) + [(0.485, 1.33, 1.012), (0.285, 1.36, 1.058), (0, 1.37, 1.072)],
    side(1.62, (0.725, 0.812, 0.866, 0.868), (0.765, 0.872), (0.195, 0.275, 0.47, 0.72)) + [(0.505, 1.69, 0.905), (0.285, 1.72, 0.940), (0, 1.73, 0.950)],
    [(0.62, 1.915, 0.275), (0.705, 1.955, 0.345), (0.748, 1.985, 0.50), (0.745, 2.000, 0.685), (0.685, 2.005, 0.815), (0.50, 2.085, 0.850), (0.27, 2.120, 0.862), (0, 2.130, 0.866)],
]
front = [[(0.36, -2.08, 0.255), (0.19, -2.11, 0.255), (0, -2.12, 0.255)], [(0.43, -2.12, 0.325), (0.23, -2.155, 0.325), (0, -2.165, 0.325)],
         [(0.45, -2.135, 0.43), (0.24, -2.175, 0.43), (0, -2.185, 0.43)], [(0.45, -2.12, 0.535), (0.24, -2.16, 0.537), (0, -2.17, 0.538)]]
rear = [[(0.43, 1.97, 0.275), (0.23, 1.995, 0.275), (0, 2.0, 0.275)], [(0.50, 2.02, 0.345), (0.27, 2.045, 0.345), (0, 2.052, 0.345)],
        [(0.52, 2.045, 0.50), (0.28, 2.070, 0.50), (0, 2.078, 0.50)], [(0.52, 2.050, 0.685), (0.28, 2.075, 0.685), (0, 2.083, 0.685)]]
skin = Skin(rows, front=front, rear=rear, levels=4,
            crease_lines={1: 0.3, 3: lambda i: 0.18 if i >= 6 else 0.05, 4: lambda i: 0.42 if 5 <= i < 9 else 0.10, 5: lambda i: 0.30 if 5 <= i < 8 else 0},
            crease_rows={11: lambda j: 0.62 if j >= 4 else 0.35, 5: lambda j: 0.5 if j >= 5 else 0, 6: lambda j: 0.25 if j >= 5 else 0})
body, doors = [], {1: [], -1: []}


def split(o, where):
    a, b = both(o)
    if where == "d":
        doors[1].append(a)
        doors[-1].append(b)
    else:
        body.extend((a, b))


# ---- 유리
skin.fill([(-0.622, 0.910), (0.622, 0.910), (0.512, 1.158), (-0.512, 1.158)], "front", "glass", lambda c: -0.62 < c.y < 0.35 and c.z > 0.88)
skin.fill([(-0.400, 1.045), (0.400, 1.045), (0.385, 1.520), (-0.385, 1.520)], "top", "glass", lambda c: c.z > 0.92)
FW = [(-0.240, 0.876), (0.545, 0.894), (0.545, 1.118), (0.196, 1.118)]
QW = [(0.612, 0.897), (1.080, 0.918), (0.955, 1.030), (0.612, 1.112)]
DOOR = [(-0.350, 0.270), (0.578, 0.270), (0.578, 1.146), (0.180, 1.146), (-0.338, 0.866)]
for w in (FW, QW):
    skin.fill(w, "side", "glass")
seals = skin.border("glass", 0.0062, "chrome")

# ---- 바퀴 자리
for y in (FA, RA):
    skin.remove(skin.cut(circle((y, WR), 0.358, 48), "side"))
    body += both(skin.rail("side", [(y + 0.361 * math.cos(math.radians(a)), WR + 0.361 * math.sin(math.radians(a))) for a in range(-22, 203, 4)], 0.0075, "paint", step=1))
    body += both(skin.well(y, WR, 0.363, 0.42))

# ---- 앞: 타원 흡기구, 덮개 있는 전조등
mouth = [(0.375 * math.copysign(abs(math.cos(a)) ** 0.8, math.cos(a)), 0.425 + 0.083 * math.copysign(abs(math.sin(a)) ** 0.9, math.sin(a))) for a in [2 * math.pi * k / 44 for k in range(44)]]
body += both(skin.recess(skin.cut(mouth, "front"), (0, 0.13, 0), "gap", "gap"))
rim = [q[0] + q[1] * 0.002 for q in [skin.drop("front", *p) for p in mouth] if q]
body.append(tube(rim, 0.0085, "chrome", closed=True, sides=10))
for k in range(-11, 12):
    x = k * 0.031
    h = 0.083 * (1 - (abs(x) / 0.375) ** 2.4) ** 0.5
    y = skin.drop("front", x, 0.425)[0].y + 0.045
    body.append(tube([(x, y, 0.425 - h), (x, y, 0.425 + h)], 0.0028, "chrome", sides=6))
for dz in (-0.050, -0.025, 0, 0.025, 0.050):
    w = 0.375 * (1 - (abs(dz) / 0.083) ** 2.2) ** 0.42
    body.append(tube([(x, skin.drop("front", x, 0.425)[0].y + 0.044, 0.425 + dz) for x in [w * (2 * t / 16 - 1) for t in range(17)]], 0.0028, "chrome", sides=6))
HL = circle((0.600, 0.668), 0.074, 36)
cell = skin.cut(HL, "front", lambda c: c.y < -1.3)
body += both(skin.cover(cell, "lens", 0.0006))
ring = [q[0] + q[1] * 0.001 for q in [skin.drop("front", *p) for p in HL] if q]
body += both(tube(ring, 0.0055, "chrome", closed=True, sides=8))
body += both(skin.recess(cell, (0, 0.13, -0.050), "rim_dark", "rim_dark"))
c = sum((p for p in ring), Vector()) / len(ring)
# 덮개 곡면 아래에 다 들어가는 자리까지 등을 뒤로 물린다
ly = c.y
while min(skin.drop("top", x, ly)[0].z for x in (0.565, 0.600, 0.635)) < 0.652 + 0.058 + 0.012:
    ly += 0.005
for o in (revolve([(0.053, 0.0), (0.048, 0.018), (0.030, 0.034), (0.010, 0.040)], "chrome", 44, at=(0.600, ly, 0.652), axis="y"),
          revolve([(0.052, -0.004), (0.052, 0.006), (0.058, 0.008), (0.058, -0.004)], "chrome", 44, at=(0.600, ly, 0.652), axis="y"),
          revolve([(0.0001, -0.006), (0.030, -0.004), (0.052, 0.0)], "lens", 36, at=(0.600, ly, 0.652), axis="y"),
          revolve([(0.0001, 0.002), (0.010, 0.006), (0.013, 0.017), (0.011, 0.040)], "light_head", 20, at=(0.600, ly, 0.652), axis="y")):
    body += both(o)
q = skin.drop("front", 0.545, 0.440)
body += both(stick(revolve([(0.0001, 0.016), (0.018, 0.014), (0.028, 0.006), (0.030, 0.0)], "light_signal", 28, axis="z"), *q))
body += both(stick(revolve([(0.029, -0.004), (0.029, 0.005), (0.033, 0.006), (0.036, 0.0), (0.036, -0.006)], "chrome", 28, axis="z"), *q))
quarter = lambda pts, prof: body.extend(both(sweep([tuple(p) for p in smooth_path(pts, 8)], prof, "chrome", angle=60)))
blade = [(0.0, -0.018), (0.018, -0.024), (0.028, -0.016), (0.031, 0.0), (0.028, 0.016), (0.018, 0.024), (0.0, 0.018)]
quarter([(0.780, -1.835, 0.345), (0.745, -1.955, 0.345), (0.660, -2.055, 0.345), (0.52, -2.120, 0.345), (0.415, -2.145, 0.345)], blade)

# ---- 뒤
pill = [(0.545 + 0.042 * math.cos(a) + (0.075 if math.cos(a) > 0 else -0.155), 0.655 + 0.042 * math.sin(a)) for a in [2 * math.pi * (k + 0.5) / 32 for k in range(32)]]
cell = skin.cut(pill, "rear")
ring = [q[0] + q[1] * 0.001 for q in [skin.drop("rear", *p) for p in pill] if q]
body += both(tube(ring, 0.0055, "chrome", closed=True, sides=8))
lampx = lambda f: f.calc_center_median().x
body += both(skin.recess([f for f in cell if lampx(f) < 0.440], (0, -0.012, 0), "light_signal", "gap"))
body += both(skin.recess([f for f in skin.pick(pill, "rear") if lampx(f) >= 0.440], (0, -0.012, 0), "light_tail", "gap"))
for x in (0.470, 0.505, 0.540, 0.575, 0.610):
    y = skin.drop("rear", x, 0.655)[0].y - 0.0105
    body += both(tube([(x, y, 0.617), (x, y, 0.693)], 0.0018, "gap", sides=6))
body.append(rbox((0.46, 0.008, 0.11), (0, skin.drop("rear", 0, 0.52)[0].y + 0.004, 0.520), "plate", 0.003))
body += both(tube([(0.245, skin.drop("rear", 0.245, 0.60)[0].y + 0.012, 0.600), (0.0, skin.drop("rear", 0, 0.60)[0].y + 0.014, 0.600)], 0.009, "chrome", sides=10))
quarter([(0.805, 1.745, 0.415), (0.785, 1.875, 0.415), (0.715, 1.990, 0.415), (0.56, 2.045, 0.415), (0.400, 2.070, 0.415)], blade)
for x in (0.36, 0.435):
    body += both(revolve([(0.026, 1.80), (0.026, 2.065), (0.030, 2.075), (0.026, 2.080), (0.022, 2.070), (0.022, 1.86)], "chrome", 32, at=(x, 0, 0.245), axis="y"))
body.append(rbox((0.92, 0.26, 0.07), (0, 1.845, 0.285), "gap", 0.02))

# ---- 문
parts, frame = skin.door(DOOR, gap=0.0042, depth=0.045)
for s in (1, -1):
    doors[s] += parts[s]
body += both(frame)
for o in seals:
    ys = [v.co.y for v in o.data.vertices]
    xs = [v.co.x for v in o.data.vertices]
    split(o, "d" if min(xs) > 0.45 and max(ys) < 0.57 and min(ys) > -0.30 else "b")

# ---- 옆 배출구, 이음새, 손잡이
for k in range(3):
    y = -0.745 + k * 0.075
    slot = [(y, 0.505), (y + 0.030, 0.505), (y + 0.075, 0.665), (y + 0.045, 0.665)]
    body += both(skin.recess(skin.cut(slot, "side"), (-0.035, 0.03, 0), "gap", "paint"))
    body += both(skin.rail("side", [(y - 0.003, 0.503), (y + 0.042, 0.667)], 0.0035, "chrome", step=0.02))
gap = lambda view, path, w=0.005: body.extend(both(skin.ribbon(view, path, w, step=0.012)))
hood = [tuple(p)[:2] for p in smooth_path([(0.0, -1.985, 0), (0.24, -1.965, 0), (0.42, -1.875, 0), (0.515, -1.60, 0), (0.555, -1.20, 0), (0.590, -0.80, 0), (0.615, -0.485, 0)], 8)]
gap("top", hood)
gap("top", [(0.615, -0.485), (0.39, -0.530), (0, -0.565)])
lid = [tuple(p)[:2] for p in smooth_path([(0, 1.585, 0), (0.36, 1.575, 0), (0.440, 1.62, 0), (0.455, 1.80, 0), (0.440, 1.98, 0), (0.36, 2.035, 0), (0, 2.060, 0)], 8)]
gap("top", lid)
for x in (0.20, 0.32):
    for k in range(6):
        q = skin.drop("top", x, -1.16 + k * 0.050)
        body += both(stick(rbox((0.100, 0.026, 0.018), (0, 0, 0.0), "paint", 0.0085, 4), *q))
        body += both(stick(rbox((0.088, 0.004, 0.0055), (0, 0.0135, 0.0028), "gap", 0), *q))
p, n = skin.drop("side", 0.475, 0.775)
split(rbox((0.012, 0.105, 0.030), p + n * 0.001, "gap", 0.005), "d")
split(rbox((0.014, 0.098, 0.016), p + n * 0.014, "chrome", 0.0065, 3), "d")
p, n = skin.drop("side", 1.395, 0.835)
for o in (revolve([(0.0001, 0.013), (0.040, 0.012), (0.047, 0.006), (0.050, -0.006)], "chrome", 36, axis="z"), rbox((0.012, 0.085, 0.012), (0, 0, 0.017), "chrome", 0.005, 3)):
    o = stick(o, p, n)
    body.append(o)
split(skin.rail("side", [(-0.343, 0.300), (0.571, 0.300)], 0.0075, "chrome", step=0.03, flat=0.6), "d")
split(skin.rail("side", [(-0.905, 0.300), (-0.357, 0.300)], 0.0075, "chrome", step=0.03, flat=0.6), "b")
split(skin.rail("side", [(0.585, 0.300), (0.835, 0.300)], 0.0075, "chrome", step=0.03, flat=0.6), "b")
q = skin.drop("side", -0.250, 0.835)[0]
for o in (tube([tuple(p) for p in smooth_path([(q.x - 0.006, -0.235, 0.838), (q.x + 0.045, -0.255, 0.872), (q.x + 0.070, -0.265, 0.905)], 6)], lambda t: 0.012 - 0.004 * t, "chrome", sides=12),
          revolve([(0.0001, -0.095), (0.018, -0.088), (0.034, -0.062), (0.044, -0.025), (0.046, 0.0), (0.043, 0.004)], "chrome", 36, at=(q.x + 0.075, -0.245, 0.940), axis="y"),
          revolve([(0.0001, 0.0035), (0.0425, 0.0035)], "mirror", 36, at=(q.x + 0.075, -0.245, 0.940), axis="y")):
    split(o, "d")
for x in (0.06, -0.44):
    a = skin.drop("front", x, 0.918)[0]
    b = skin.drop("front", x + 0.42, 0.952)[0]
    body.append(tube([a + Vector((0, -0.014, 0.008)), (a + b) / 2 + Vector((0, -0.030, 0.014)), b + Vector((0, -0.012, 0.008))], 0.0038, "chrome"))

# ---- 실내
body += both(skin.shell([f for f in skin.bm.faces if -0.62 < f.calc_center_median().y < 1.60 and f.calc_center_median().z > 0.26], 0.035))
body += [rbox((1.46, 1.65, 0.03), (0, 0.32, 0.215), "lining", 0.005), rbox((1.50, 1.50, 0.05), (0, -0.05, 0.18), "gap", 0.01), rbox((0.95, 3.10, 0.05), (0, 0, 0.20), "gap", 0.01),
         rbox((1.44, 0.03, 0.56), (0, -0.445, 0.52), "lining", 0.005), rbox((0.90, 1.0, 0.20), (0, -1.25, 0.52), "gap", 0.02), rbox((0.24, 1.10, 0.20), (0, 0.14, 0.32), "lining", 0.05, 5),
         rbox((1.40, 0.04, 0.42), (0, 0.745, 0.52), "lining", 0.01, rot=(-0.2, 0, 0)), rbox((1.22, 0.78, 0.03), (0, 1.15, 0.735), "lining", 0.01, rot=(0.0, 0, 0))]
for x in (0.36, -0.36):
    body += seat((x, 0.235, 0.335), 0.50, back=0.52, lean=22, head=False, bolster=0.062)
    body.append(rbox((0.38, 0.40, 0.07), (x, 0.24, 0.255), "gap", 0.02))
    a = math.radians(22)
    body.append(rbox((0.25, 0.085, 0.13), (x, 0.485 + math.sin(a) * 0.585, 0.385 + math.cos(a) * 0.585), "seat", 0.036, 4, rot=(-a, 0, 0)))
body += [rbox((1.16, 0.18, 0.05), (0, -0.395, 0.835), "dash", 0.012), rbox((1.34, 0.26, 0.085), (0, -0.330, 0.812), "dash", 0.034, 5, rot=(0.03, 0, 0)), rbox((1.32, 0.16, 0.14), (0, -0.330, 0.715), "dash", 0.03, 4),
         rbox((1.29, 0.010, 0.072), (0, -0.2475, 0.728), "wood", 0.004), rbox((0.40, 0.20, 0.10), (0.36, -0.275, 0.842), "dash", 0.036, 5, rot=(0.05, 0, 0)),
         rbox((0.335, 0.016, 0.082), (0.36, -0.176, 0.838), "gap", 0.007, rot=(0.12, 0, 0)), rbox((0.22, 0.16, 0.26), (0, -0.265, 0.585), "dash", 0.03, 4, rot=(-0.25, 0, 0))]
for x, r, a in ((0.430, 0.036, 55), (0.290, 0.036, 80)):
    body += dial((x, -0.1645, 0.840), r, 7, needle=a)
for x, a in ((0.075, 120), (0.0, 60), (-0.075, 170)):
    body += dial((x, -0.2385, 0.728), 0.025, 0, needle=a)
for k, x in enumerate((-0.06, -0.02, 0.02, 0.06)):
    body.append(tube([(x, -0.190, 0.640), (x, -0.168, 0.632)], 0.005, "chrome"))
body.append(rbox((0.36, 0.006, 0.055), (-0.38, -0.2415, 0.728), "wood", 0.003))
body.append(rbox((0.045, 0.010, 0.012), (-0.38, -0.236, 0.738), "chrome", 0.004))
body += wheel_steering((0.36, -0.045, 0.775), 0.182, 22, grip="wood", spoke="chrome", n=3, thick=0.0125)
body += [tube([(0, 0.02, 0.42), (0, 0.035, 0.525)], 0.0065, "chrome"), revolve([(0.0001, 0.030), (0.014, 0.027), (0.021, 0.014), (0.015, 0.0), (0.0001, -0.002)], "wood", 24, at=(0, 0.036, 0.525), axis="z"),
         revolve([(0.055, 0.0), (0.035, 0.030), (0.010, 0.045)], "seat", 28, at=(0, 0.02, 0.418), axis="z"), rbox((0.030, 0.19, 0.024), (0.0, 0.30, 0.445), "chrome", 0.010, rot=(0.18, 0, 0)),
         rbox((0.19, 0.022, 0.048), (0, 0.095, 1.108), "trim", 0.010), rbox((0.175, 0.003, 0.037), (0, 0.1075, 1.108), "mirror", 0.001)]
for o in (rbox((0.045, 0.42, 0.045), (0.755, 0.18, 0.560), "seat", 0.017, 4), rbox((0.014, 0.60, 0.20), (0.783, 0.14, 0.430), "seat", 0.006), rbox((0.012, 0.085, 0.017), (0.768, -0.09, 0.70), "chrome", 0.005)):
    split(o, "d")
body.append(skin.done())


def make(tag):
    w = 0.205 if tag == "f" else 0.235
    h = w / 2
    parts = tyre(WR, 0.212, w) + [barrel(0.214, w * 0.92, lip=0.016)]
    face = h * 0.52
    parts += spokes(5, 0.040, 0.186, 0.078, 0.056, face, face - 0.012, 0.030, bevel=0.010)
    parts += [revolve([(0.0001, face + 0.004), (0.045, face + 0.004), (0.060, face - 0.006), (0.066, face - 0.030)], "rim", 48)]
    parts += [revolve([(0.0001, face + 0.052), (0.013, face + 0.050), (0.021, face + 0.038), (0.026, face + 0.018), (0.040, face + 0.010), (0.042, face + 0.002)], "chrome", 40)]
    for k in range(3):
        o = rbox((0.012, 0.018, 0.052), (0, 0, 0.030), "chrome", 0.005, 3, taper=(0.8, 0.65))
        o.data.transform(Matrix.Translation((face + 0.028, 0, 0)) @ Matrix.Rotation(2 * math.pi * k / 3 + 0.3, 4, "X"))
        parts.append(o)
    parts += [revolve([(0.186, face - 0.040), (0.180, face - 0.014), (0.184, face - 0.004), (0.196, face - 0.006), (0.200, face - 0.030)], "rim", 72)]
    parts += brake(0.150, 0.004) + [revolve([(0.0001, -h * 0.35), (0.185, -h * 0.35)], "gap", 48)]
    return parts


wheels = place_wheels(make, (0.742, FA, WR, 1), (0.745, RA, WR, 1))
join(body, "body")
join(doors[1], "door_l", (0.80, -0.340, 0.6))
join(doors[-1], "door_r", (-0.80, -0.340, 0.6))
tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
print("MODEL coupe tris", tris, flush=True)
views = {"front": ((-4.2, -5.0, 1.55), (0, -0.05, 0.52), 57), "rear": ((4.2, 5.0, 1.65), (0, 0.05, 0.52), 57), "side": ((9.0, 0, 0.9), (0, 0, 0.58), 72),
         "nose": ((-1.3, -4.6, 0.95), (0, -1.75, 0.50), 62), "tail": ((1.2, 4.6, 1.0), (0, 1.75, 0.55), 62), "cabin": ((0.28, 0.36, 1.02), (0.12, -0.9, 0.74), 17), "back": ((0.0, -0.18, 1.02), (0, 1.0, 0.62), 17)}
if SHOTS:
    preview(f"{OUT}/coupe", {k: views[k] for k in SHOTS})
else:
    publish(OUT)
