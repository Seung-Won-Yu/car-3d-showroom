"""80년대풍 각진 세단. 실제 차를 본뜨지 않은 새 디자인.
Blender -b --factory-startup --python sedan.py -- <출력 폴더> [미리보기 이름,...]"""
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

MATS["seat"] = ((0.27, 0.145, 0.07), 0.0, 0.55)
MATS["lining"] = ((0.16, 0.135, 0.105), 0.0, 0.85)
MATS["dash"] = ((0.040, 0.032, 0.026), 0.0, 0.6)
MATS["wood"] = ((0.16, 0.06, 0.02), 0.0, 0.25)

FA, RA, WR = -1.36, 1.29, 0.31  # 앞축, 뒤축, 바퀴 반지름


def side(y, x=0.0, z=0.0, belt=0.925, w=0.815):
    """옆면 다섯 점: 문턱 안쪽, 문턱, 가운데, 어깨선, 창 아래."""
    return [(0.735 + x, y, 0.19), (0.84 + x, y, 0.265), (0.868 + x, y, 0.50), (0.872 + x, y, 0.775 + z), (w + x, y, belt)]


rows = [
    [(0.70, -2.08, 0.25), (0.785, -2.11, 0.31), (0.805, -2.125, 0.48), (0.81, -2.135, 0.645), (0.785, -2.125, 0.755), (0.60, -2.185, 0.772), (0.32, -2.215, 0.782), (0, -2.225, 0.786)],
    side(-1.93, -0.02, -0.055, 0.815, 0.80) + [(0.60, -1.93, 0.832), (0.32, -1.93, 0.846), (0, -1.93, 0.85)],
    side(-1.36, 0, -0.02, 0.868) + [(0.61, -1.36, 0.882), (0.33, -1.36, 0.900), (0, -1.36, 0.905)],
    side(-0.88, 0, 0, 0.905) + [(0.645, -0.86, 0.915), (0.35, -0.90, 0.935), (0, -0.92, 0.940)],
    side(-0.70, 0, 0, 0.920) + [(0.715, -0.66, 0.935), (0.39, -0.74, 0.958), (0, -0.77, 0.965)],
    side(-0.10) + [(0.625, -0.07, 1.345), (0.37, -0.125, 1.398), (0, -0.145, 1.412)],
    side(0.38) + [(0.635, 0.38, 1.372), (0.38, 0.38, 1.425), (0, 0.38, 1.440)],
    side(0.92) + [(0.620, 0.90, 1.345), (0.365, 0.955, 1.398), (0, 0.975, 1.412)],
    side(1.40, 0, 0, 0.930, 0.81) + [(0.690, 1.39, 0.955), (0.38, 1.465, 0.968), (0, 1.49, 0.972)],
    side(1.80, -0.012, 0.005, 0.928, 0.80) + [(0.61, 1.80, 0.940), (0.33, 1.80, 0.950), (0, 1.80, 0.953)],
    [(0.70, 2.06, 0.27), (0.785, 2.10, 0.33), (0.805, 2.125, 0.50), (0.81, 2.14, 0.76), (0.78, 2.13, 0.898), (0.60, 2.18, 0.910), (0.32, 2.205, 0.918), (0, 2.212, 0.920)],
]
front = [[(0.56, -2.15, 0.25), (0.30, -2.18, 0.25), (0, -2.19, 0.25)], [(0.60, -2.175, 0.31), (0.32, -2.205, 0.31), (0, -2.215, 0.31)],
         [(0.61, -2.19, 0.48), (0.33, -2.22, 0.48), (0, -2.23, 0.48)], [(0.61, -2.205, 0.645), (0.33, -2.235, 0.645), (0, -2.245, 0.645)]]
rear = [[(0.56, 2.12, 0.27), (0.30, 2.145, 0.27), (0, 2.155, 0.27)], [(0.60, 2.16, 0.33), (0.32, 2.185, 0.33), (0, 2.195, 0.33)],
        [(0.61, 2.185, 0.50), (0.33, 2.21, 0.50), (0, 2.22, 0.50)], [(0.61, 2.20, 0.76), (0.33, 2.225, 0.76), (0, 2.235, 0.76)]]
cabin = lambda a, b: (lambda i: a if 4 <= i < 8 else b)
skin = Skin(rows, front=front, rear=rear, levels=4,
            crease_lines={1: 0.35, 3: 0.60, 4: cabin(0.55, 0.52), 5: cabin(0.42, 0.0)},
            crease_rows={0: lambda j: 0.42 if j >= 4 else 0.38, 10: lambda j: 0.45 if j >= 4 else 0.38,
                         4: lambda j: 0.6 if j >= 5 else 0, 5: lambda j: 0.4 if j >= 5 else 0, 7: lambda j: 0.4 if j >= 5 else 0, 8: lambda j: 0.6 if j >= 5 else 0})

body, doors = [], {1: [], -1: []}

# ---- 유리
ws = [(-0.645, 0.985), (0.645, 0.985), (0.575, 1.325), (-0.575, 1.325)]
rs = [(-0.61, 1.0), (0.61, 1.0), (0.55, 1.318), (-0.55, 1.318)]
skin.fill(ws, "front", "glass", lambda c: -0.9 < c.y < 0.1)
skin.fill(rs, "rear", "glass", lambda c: 0.8 < c.y < 1.6)
FW = [(-0.515, 0.96), (0.262, 0.965), (0.262, 1.292), (-0.075, 1.292)]
RW = [(0.352, 0.965), (0.935, 0.968), (0.885, 1.292), (0.352, 1.292)]
QW = [(0.985, 0.968), (1.235, 0.968), (0.985, 1.215), (0.95, 1.225)]
DOOR = [(-0.655, 0.275), (0.305, 0.275), (0.305, 1.328), (-0.092, 1.328), (-0.640, 0.948)]
skin.fill([(0.262, 0.965), (0.352, 0.965), (0.352, 1.292), (0.262, 1.292)], "side", "trim")
for w in (FW, RW, QW):
    skin.fill(w, "side", "glass")
seals = skin.border("glass", 0.0065, "trim")
front_seal = [o for o in seals if any(abs(v.co.y - FW[0][0]) < 0.03 and v.co.x > 0.5 for v in o.data.vertices) and min(v.co.y for v in o.data.vertices) > -0.56]

# ---- 바퀴 자리
for y in (FA, RA):
    skin.remove(skin.cut(circle((y, WR), 0.352, 44), "side"))
    lip = skin.rail("side", [(y + 0.356 * math.cos(math.radians(a)), WR + 0.356 * math.sin(math.radians(a))) for a in range(-16, 197, 4)], 0.009, "paint", step=1)
    body += both(lip)
    body += both(skin.well(y, WR, 0.358, 0.42))

# ---- 앞: 그릴과 네모난 전조등 네 개
front_z = (0.545, 0.705)
grille = skin.cut([(-0.415, front_z[0]), (0.415, front_z[0]), (0.415, front_z[1]), (-0.415, front_z[1])], "front")
body += both(skin.recess(grille, (0, 0.06, 0), "gap", "trim"))
for a, b in ((0.435, 0.578), (0.594, 0.742)):
    cell = skin.cut([(a, front_z[0]), (b, front_z[0]), (b, front_z[1]), (a, front_z[1])], "front")
    pan = skin.recess(cell, (0, 0.055, 0), "rim_dark", "chrome")
    body += both(pan)
    cx, cz = (a + b) / 2, sum(front_z) / 2
    y = skin.drop("front", cx, cz)[0].y
    yo = skin.drop("front", b - 0.004, cz)[0].y
    bowl = revolve([(0.066, 0.0), (0.058, 0.022), (0.036, 0.040), (0.012, 0.046)], "chrome", 40, at=(cx, y + 0.008, cz), axis="y")
    bulb = revolve([(0.0001, 0.006), (0.010, 0.010), (0.013, 0.022), (0.012, 0.045)], "light_head", 20, at=(cx, y + 0.008, cz), axis="y")
    lens = rbox((b - a - 0.006, 0.006, front_z[1] - front_z[0] - 0.006), (cx, (y + yo) / 2 + 0.004, cz), "lens", 0.0025, 2, rot=(0, 0, math.atan2(yo - y, (b - a) / 2)))
    body += both(bowl) + both(bulb) + both(lens)
for k in range(7):
    z = front_z[0] + 0.0125 + k * 0.0225
    pts = [(x, skin.drop("front", x, z)[0].y + 0.012, z) for x in [0.412 - 0.0412 * i for i in range(11)]]
    body.append(sweep(wrap(pts), [(0, -0.003), (0.010, -0.0035), (0.010, 0.0035), (0, 0.003)], "trim"))
pts = [(x, skin.drop("front", x, front_z[1])[0].y, 0) for x in [0.75 - 0.05 * i for i in range(16)]]
for z in (front_z[1] + 0.004, front_z[0] - 0.004):
    body.append(sweep(wrap([(x, y, z) for x, y, _ in pts]), [(-0.004, -0.005), (0.003, -0.004), (0.003, 0.004), (-0.004, 0.005)], "chrome"))

# ---- 뒤: 가로로 긴 등
RZ = (0.595, 0.745)
for a, b, m in ((0.315, 0.415, "light_head"), (0.42, 0.555, "light_signal"), (0.56, 0.748, "light_tail")):
    cell = skin.cut([(a, RZ[0]), (b, RZ[0]), (b, RZ[1]), (a, RZ[1])], "rear")
    body += both(skin.recess(cell, (0, -0.012, 0), m, "gap"))
    for k in range(1, 5):
        z = RZ[0] + (RZ[1] - RZ[0]) * k / 5
        ps = [(x, skin.drop("rear", x, z)[0].y - 0.010, z) for x in (b - 0.004, (a + b) / 2, a + 0.004)]
        body += both(tube(ps, 0.0022, "gap", sides=6))
panel = skin.cut([(-0.31, RZ[0]), (0.31, RZ[0]), (0.31, RZ[1]), (-0.31, RZ[1])], "rear")
body += both(skin.recess(panel, (0, -0.022, 0), "trim", "gap"))
body.append(rbox((0.46, 0.006, 0.105), (0, skin.drop("rear", 0, 0.66)[0].y - 0.012, 0.662), "plate", 0.003))
pts = [(x, skin.drop("rear", x, RZ[1])[0].y, 0) for x in [0.752 - 0.047 * i for i in range(17)]]
for z in (RZ[1] + 0.004, RZ[0] - 0.004):
    body.append(sweep(wrap([(x, y, z) for x, y, _ in pts]), [(-0.004, -0.005), (0.003, -0.004), (0.003, 0.004), (-0.004, 0.005)], "chrome"))

# ---- 범퍼
prof = [(0.0, -0.085), (0.052, -0.080), (0.066, -0.066), (0.070, 0.012), (0.075, 0.016), (0.075, 0.034), (0.070, 0.038), (0.066, 0.062), (0.054, 0.074), (0.0, 0.078)]
mats = ["trim"] * 4 + ["chrome"] + ["trim"] * 5
fp = smooth_path([(0.862, -1.735, 0.43), (0.852, -1.95, 0.43), (0.826, -2.075, 0.43), (0.755, -2.150, 0.43), (0.56, -2.190, 0.43), (0.30, -2.220, 0.43), (0, -2.230, 0.43)], 7)
rp = smooth_path([(0.862, 1.665, 0.44), (0.850, 1.93, 0.44), (0.826, 2.065, 0.44), (0.755, 2.140, 0.44), (0.56, 2.180, 0.44), (0.30, 2.210, 0.44), (0, 2.220, 0.44)], 7)
for path in (fp, rp):
    body.append(sweep(wrap([tuple(p) for p in path]), prof, mats))
for x in (0.60,):
    y = -2.262
    body += both(rbox((0.17, 0.02, 0.048), (x, y, 0.402), "light_signal", 0.006, rot=(0, 0, 0.13)))
body.append(rbox((0.46, 0.006, 0.105), (0, -2.308, 0.415), "plate", 0.003))
body.append(sweep(wrap([tuple(p) for p in smooth_path([(0.775, -1.80, 0.262), (0.765, -2.02, 0.262), (0.68, -2.115, 0.262), (0.45, -2.165, 0.262), (0, -2.190, 0.262)], 6)]), [(-0.03, 0.03), (0.004, 0.028), (0.020, -0.040), (0.014, -0.046), (-0.03, -0.03)], "trim"))

# ---- 문
parts, frame = skin.door(DOOR)
for s in (1, -1):
    doors[s] += parts[s]
body += both(frame)
for o in seals:
    pair = both(o)
    if o in front_seal:
        doors[1].append(pair[0])
        doors[-1].append(pair[1])
    else:
        body += pair

# ---- 판 이음새와 몰딩
gap = lambda view, path, w=0.0055: body.extend(both(skin.ribbon(view, path, w, step=0.015)))
arch = [(RA + 0.372 * math.cos(math.radians(a)), WR + 0.372 * math.sin(math.radians(a))) for a in range(176, 128, -4)]
gap("side", [(0.312, 0.275), (0.90, 0.275)])
gap("side", arch + [(1.03, 0.66), (1.055, 0.945)])
gap("side", [(0.312, 1.328), (0.885, 1.328)])
gap("top", [(0.765, -2.02), (0.775, -1.5), (0.772, -0.80), (0.70, -0.755)])
gap("front", [(0.77, 0.742), (0.5, 0.752), (0, 0.76)])
gap("top", [(0.735, 1.44), (0.742, 1.8), (0.735, 2.09)])
gap("top", [(0.735, 1.44), (0.5, 1.515), (0, 1.545)])
gap("rear", [(0.742, 0.882), (0.5, 0.886), (0, 0.89)])
gap("side", [(1.60, 0.70), (1.74, 0.70), (1.74, 0.83), (1.60, 0.83), (1.60, 0.70)], 0.004)
strip = lambda a, b: skin.rail("side", [(a, 0.535), (b, 0.535)], 0.017, "trim", step=0.04, flat=0.55)
line = lambda a, b: skin.rail("side", [(a, 0.535), (b, 0.535)], 0.0055, "chrome", step=0.04, out=0.0085)
for a, b, where in ((-0.985, -0.668, "b"), (-0.645, 0.295, "d"), (0.32, 0.905, "b")):
    for o in (strip(a, b), line(a, b)):
        pair = both(o)
        if where == "d":
            doors[1].append(pair[0])
            doors[-1].append(pair[1])
        else:
            body += pair
for a, b, where in ((-0.62, 0.297, "d"), (0.312, 1.25, "b")):
    pair = both(skin.rail("side", [(a, 0.948), (b, 0.951)], 0.0065, "chrome", step=0.04))
    if where == "d":
        doors[1].append(pair[0])
        doors[-1].append(pair[1])
    else:
        body += pair


def handle(y):
    p, n = skin.drop("side", y, 0.845)
    return [rbox((0.012, 0.155, 0.040), p + n * 0.002, "gap", 0.005), rbox((0.016, 0.135, 0.020), p + n * 0.018, "chrome", 0.007, 3)]


for o in handle(0.205):
    a, b = both(o)
    doors[1].append(a)
    doors[-1].append(b)
for o in handle(0.93):
    body += both(o)
# 거울
p, n = skin.drop("side", -0.505, 0.955)
for o in (rbox((0.17, 0.085, 0.115), (p.x + 0.125, -0.52, 1.02), "trim", 0.024, 4, rot=(0, 0, -0.12), taper=(0.94, 0.9)),
          rbox((0.142, 0.004, 0.088), (p.x + 0.128, -0.4755, 1.022), "mirror", 0.0015, 2, rot=(0, 0, -0.12)),
          rbox((0.075, 0.06, 0.045), (p.x + 0.025, -0.515, 0.985), "trim", 0.014)):
    a, b = both(o)
    doors[1].append(a)
    doors[-1].append(b)
# 와이퍼, 배기구, 안테나
for x in (0.10, -0.42):
    a = skin.drop("front", x, 0.990)[0]
    b = skin.drop("front", x + 0.42, 1.045)[0]
    body.append(tube([a + Vector((0, -0.01, 0.006)), (a + b) / 2 + Vector((0, -0.020, 0.012)), b + Vector((0, -0.010, 0.006))], 0.0045, "trim"))
body += [revolve([(0.021, 2.02), (0.021, 2.245), (0.017, 2.245), (0.017, 2.05)], "chrome", 28, at=(x, 0, 0.232), axis="y") for x in (-0.50, -0.445)]

# ---- 실내
body += both(skin.shell([f for f in skin.bm.faces if -0.90 < f.calc_center_median().y < 1.56 and f.calc_center_median().z > 0.28], 0.045))
body.append(rbox((1.50, 2.35, 0.03), (0, 0.32, 0.27), "lining", 0.005))
body.append(rbox((1.40, 0.95, 0.24), (0, -1.36, 0.60), "gap", 0.02))
body.append(rbox((1.58, 1.80, 0.05), (0, -0.03, 0.225), "gap", 0.01))
body.append(rbox((1.10, 3.80, 0.05), (0, 0.0, 0.235), "gap", 0.01))
body.append(rbox((1.50, 0.03, 0.62), (0, -0.755, 0.58), "lining", 0.005))
body.append(rbox((0.26, 1.65, 0.17), (0, 0.10, 0.345), "lining", 0.05))
for x in (0.37, -0.37):
    body += seat((x, 0.10, 0.455), 0.50, back=0.58, lean=17)
    body.append(rbox((0.40, 0.44, 0.12), (x, 0.10, 0.34), "gap", 0.02))
for x in (0.34, -0.34):
    body += seat((x, 0.90, 0.455), 0.60, back=0.47, lean=22, head=False, bolster=0.03)
body.append(rbox((0.14, 0.50, 0.12), (0, 0.90, 0.46), "seat", 0.035))
body.append(rbox((0.16, 0.10, 0.50), (0, 1.25, 0.72), "seat", 0.035, 4, rot=(-0.38, 0, 0)))
body.append(rbox((1.34, 0.28, 0.03), (0, 1.35, 0.935), "lining", 0.01))
body += [rbox((1.42, 0.34, 0.085), (0, -0.565, 0.885), "dash", 0.032, 5, rot=(0.05, 0, 0)),
         rbox((1.40, 0.24, 0.17), (0, -0.54, 0.775), "dash", 0.03, 4),
         rbox((1.36, 0.012, 0.055), (0, -0.415, 0.785), "wood", 0.004),
         rbox((0.47, 0.26, 0.115), (0.37, -0.475, 0.945), "dash", 0.034, 5, rot=(0.06, 0, 0)),
         rbox((0.415, 0.02, 0.105), (0.37, -0.349, 0.935), "gap", 0.008, rot=(0.12, 0, 0)),
         rbox((0.27, 0.20, 0.31), (0, -0.475, 0.645), "dash", 0.03, 4, rot=(-0.20, 0, 0)),
         rbox((0.24, 0.62, 0.085), (0, -0.09, 0.455), "dash", 0.028, 4)]
for x, r, a in ((0.455, 0.040, 60), (0.352, 0.040, 95), (0.272, 0.025, 150)):
    body += dial((x, -0.336, 0.937), r, 7, needle=a)
for k, x in enumerate((-0.075, 0.0, 0.075)):
    body.append(revolve([(0.0001, 0.016), (0.014, 0.016), (0.017, 0.010), (0.018, 0.0)], "trim", 24, at=(x, -0.395, 0.665), axis="y"))
for z in (0.735, 0.70):
    body.append(rbox((0.19, 0.012, 0.026), (0, -0.385 - (0.735 - z) * 0.2, z + 0.01), "gap", 0.004))
for x in (-0.60, -0.42, 0.60):
    body.append(rbox((0.13, 0.012, 0.050), (x, -0.412, 0.842), "gap", 0.005))
body += wheel_steering((0.37, -0.215, 0.880), 0.188, 24, n=4)
body.append(tube([(0, -0.10, 0.49), (0, -0.085, 0.60)], 0.007, "chrome"))
body.append(revolve([(0.0001, 0.036), (0.016, 0.032), (0.022, 0.016), (0.016, 0.0), (0.0001, -0.002)], "trim", 24, at=(0, -0.084, 0.60), axis="z"))
body.append(rbox((0.032, 0.21, 0.026), (0.0, 0.12, 0.525), "trim", 0.010, rot=(0.16, 0, 0)))
body.append(rbox((0.21, 0.03, 0.055), (0, -0.155, 1.285), "trim", 0.012))
body.append(rbox((0.19, 0.003, 0.042), (0, -0.139, 1.285), "mirror", 0.001))
for o in (rbox((0.045, 0.52, 0.05), (0.775, -0.10, 0.665), "seat", 0.018, 4), rbox((0.02, 0.62, 0.17), (0.800, -0.14, 0.50), "lining", 0.01), rbox((0.012, 0.10, 0.020), (0.778, -0.34, 0.80), "chrome", 0.005)):
    a, b = both(o)
    doors[1].append(a)
    doors[-1].append(b)

body.append(skin.done())


def make(tag):
    parts = tyre(WR, 0.198, 0.195) + [barrel(0.200, 0.180)]
    parts += spokes(18, 0.074, 0.180, 0.017, 0.040, 0.062, 0.064, 0.026, bevel=0.004)
    parts += [revolve([(0.172, 0.052), (0.174, 0.066), (0.188, 0.068), (0.193, 0.058)], "rim", 72)]
    parts += hub(0.066, 0.078, bolts=5, bolt_r=0.056, cap=0.033)
    parts += [revolve([(0.0001, 0.020), (0.176, 0.020)], "gap", 48)] + brake(0.135, 0.018)
    return parts


wheels = place_wheels(make, (0.728, FA, WR, 1), (0.728, RA, WR, 1), same=True)
join(body, "body")
join(doors[1], "door_l", (0.82, -0.645, 0.6))
join(doors[-1], "door_r", (-0.82, -0.645, 0.6))
tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
print("MODEL sedan tris", tris, flush=True)
views = {"front": ((-4.6, -5.6, 1.7), (0, -0.05, 0.62), 56), "rear": ((4.6, 5.6, 1.7), (0, 0.05, 0.62), 56), "side": ((9.5, 0, 0.95), (0, 0, 0.66), 70),
         "nose": ((-0.9, -4.6, 0.85), (0, -1.9, 0.60), 60), "tail": ((0.9, 4.6, 0.95), (0, 1.9, 0.62), 60), "cabin": ((0.30, 0.34, 1.17), (0.16, -0.9, 0.86), 17), "back": ((0.0, -0.42, 1.18), (0, 1.0, 0.75), 17), "open": ((4.6, -3.6, 1.5), (0.2, 0.0, 0.62), 60), "wheel": ((3.2, -2.4, 0.5), (0.8, -1.3, 0.42), 70)}
if SHOTS:
    preview(f"{OUT}/sedan", {k: views[k] for k in SHOTS})
else:
    publish(OUT)
