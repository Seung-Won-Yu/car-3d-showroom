"""포드 팰컨 GT (1973). 원본: Tom Zimmermann, CC BY 4.0"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import adapt
from carkit import tube

src, out = adapt.paths()
car = adapt.Car(src, "+z", 1.747)  # 원본은 길이 2.75, 실제 차는 4.81 m
middle = lambda lo, hi: (lo + hi) / 2

# 제조사 이름과 차 이름 글자: 보닛 앞, 트렁크 뒤, 그릴, 뒤 판
body = "FF_exterior"
letters = lambda lo, hi: (hi - lo).max(1) < 0.12
car.drop(mat=body, where=lambda lo, hi: letters(lo, hi) & (lo[:, 2] > 2.34) & (lo[:, 1] > 0.79))
car.drop(mat=body, where=lambda lo, hi: letters(lo, hi) & (hi[:, 2] < -2.29) & (lo[:, 1] > 0.88))
car.drop(mat=body, where=lambda lo, hi: letters(lo, hi) & (hi[:, 2] < -2.31) & (lo[:, 1] > 0.68) & (hi[:, 1] < 0.77) & (abs(middle(lo, hi)[:, 0]) < 0.07))
car.drop(mat=body, where=lambda lo, hi: (lo > [0.32, 0.65, 2.23]).all(1) & (hi < [0.44, 0.7, 2.28]).all(1))
flat, plate = "#8080ff", [0.136, 0.934, 0.098, 0.031]
badge = [v for x, y in [(235, 118), (335, 168), (335, 195), (215, 324), (180, 312), (110, 240), (110, 222)] for v in (0.02 + x * 0.00014, 0.625 + y * 0.00014)]  # 뒤 판 가운데
car.patches[0] = {"paint": [246, 110, 10], "near": 0.22, "fill": [[*plate, "#1b1b1b"]]}
car.patches[1] = {"areas": [["#ff6f00", *badge]]}
car.patches[2] = {"fill": [[*plate, flat]], "areas": [[flat, *badge]]}
car.patches[8] = {"rings": [[0.5, 0.3737, 0.07, 0.036, flat], [0.5, 0.5526, 0.07, 0.036, flat]]}  # 타이어 회사 이름
car.patches[9] = {"rings": [[0.3158, 0.562, 0.0072, 0.0144, "#2a2a2a"]]}  # 핸들 가운데
car.patches[11] = {"rings": [[0.3158, 0.562, 0.0072, 0.0144, flat]]}

axle = {1: 1.51, -1: -1.29}
turning = lambda lo, hi: (abs(middle(lo, hi)[:, 0]) > 0.7) & (np.hypot(middle(lo, hi)[:, 1] - 0.336, abs(middle(lo, hi)[:, 2] - 0.11) - 1.4) < 0.07)
car.wheels("FF_underside_wheels", mat="FF_underside_wheels", where=turning)

# 문 둘레. 옆에서 원근 없이 그린 그림(1픽셀 = 0.0006)에서 틈을 따라 읽은 자리
spot = lambda x, y: ((900 - x) * 0.0006 * 1.747 - 0.0353, (0.45 + (500 - y) * 0.0006) * 1.747 + 0.0063)
trace = lambda points: [spot(*p) for p in points]
skin = [(187, 334), (160, 400), (129, 497), (133, 640), (143, 810), (164, 922), (1330, 922), (1345, 760), (1359, 497), (1300, 312)]
trim = [(296, 318), (285, 380), (276, 470), (271, 640), (266, 800), (290, 838), (1268, 838), (1268, 700), (1270, 497), (1271, 320)]
sill = [(1275, 299), (1245, 303), (970, 322), (465, 318), (300, 312), (262, 331)]
sill_inside = [(1262, 312), (1230, 314), (965, 323), (465, 320), (330, 313), (300, 312)]
rim = lambda lo, hi: (lo > [-0.61, 0.69, 0.36]).all(1) & (hi < [-0.23, 1.06, 0.58]).all(1) & (lo[:, 0] < -0.59)
car.move("steer", mat="FF_interior", where=rim, frm="body")
car.spin("steer")
# 각진 핸들 테두리를 둥글게 나눈다. 살까지 나누면 납작한 판이 부풀어서 테두리만 고른다
car.move("rim", where=lambda lo, hi: hi[:, 1] > 1, frm="steer")
rest = [p for p in car.parts if p.group != "rim"]
car.parts = car.find(group="rim")
car.smooth(least=0.0002)
car.parts += rest
car.move("steer", frm="rim")
# 옆 거울의 유리판. 테두리는 쇼룸이 어둡게 칠한다
car.recast("mirror_side", old=body, where=lambda lo, hi: (np.minimum(abs(lo), abs(hi)) > [0.87, 0.985, 0.43]).all(1) & (np.maximum(abs(lo), abs(hi)) < [1.04, 1.10, 0.49]).all(1))
# 좌석과 계기판은 문 자리와 겹쳐 보여도 차체에 남긴다. 문에 달린 것은 내장재와 손잡이뿐이다
car.move("stay", mat="FF_interior", where=lambda lo, hi: ((hi - lo)[:, 2] < 2.5) & (abs(middle(lo, hi)[:, 0]) < 0.75), frm="body")
for side, left in (("l", 1), ("r", -1)):
    door = f"door_{side}"
    car.move(door, mat=body, where=lambda lo, hi: (lo[:, 0] * left > 0.85) & (hi[:, 0] * left > 0.85) & (lo[:, 1] > 0.9) & (hi[:, 1] < 1.12) & (lo[:, 2] > 0.42) & (hi[:, 2] < 0.6))
    car.move(door, mat="mirror_side", where=lambda lo, hi: lo[:, 0] * left > 0.8)
    car.move(door, mat="FF_windows", where=lambda lo, hi: (middle(lo, hi)[:, 0] * left > 0.6) & (middle(lo, hi)[:, 1] > 1.05) & (hi[:, 2] > 0.5) & (hi[:, 2] < 0.65))
    car.jamb(door, trace(skin), trace(trim), "jamb", skin=body, trim="FF_interior")
    car.jamb(door, trace(sill), trace(sill_inside), "seal", skin=body, trim="FF_interior", both=False)
    car.carve(door, trace(skin + sill), mat=body, near=0.6)
    car.carve(door, trace(trim + sill_inside), mat="FF_interior", near=0.66)
    car.pivots[door] = (left * 0.90, 0.5, spot(129, 0)[0] - 0.03)
car.move("body", frm="stay")
car.origin["jamb"] = car.origin["seal"] = body
print("  경계", *(v.round(3) for v in car.bounds()))

car.recast("lamp", old=body, tone=lambda c: c.min(1) > 0.9, where=lambda lo, hi: lo[:, 2] > 2.1)
car.recast("signal", old=body, where=lambda lo, hi: (lo[:, 1] > 0.44) & (hi[:, 1] < 0.53) & (abs(middle(lo, hi)[:, 0]) > 0.68) & (lo[:, 2] > 2.1))
car.recast("tail", old=body, tone=lambda c: (c[:, 0] > 0.55) & (c[:, 1] < 0.16) & (c[:, 2] < 0.16))
# 룸미러의 거울 면. 실내와 한 덩어리라서 기울어진 평면 위에 있는 면만 고른다
car.recast("mirror", old="FF_interior", faces=lambda c: (abs(c @ [0.36, 0, 0.93] - 0.4) < 0.003) & (abs(c[:, 0]) < 0.13) & (abs(c[:, 1] - 1.225) < 0.05))
# 룸미러가 떠 있지 않게 천장에 매단다. carkit은 (x, -z, y)로 받는다
car.add([tube([(x, -z, y) for x, y, z in ((-0.012, 1.228, 0.448), (-0.010, 1.252, 0.443), (-0.004, 1.276, 0.418), (0, 1.300, 0.380))], 0.0065, "stalk", sides=10)])
car.recast("cover", old="FF_windows", where=lambda lo, hi: (hi - lo).max(1) < 0.5)

car.look(body, "paint_mask", metal=1, rough=1, error=0, maps={"color": 2048, "normal": 2048, "rough": 1024})
car.look("jamb", "paint", error=0)
car.look("seal", "rubber", color=[0.01, 0.01, 0.01], rough=0.7, metal=0)
car.look("FF_windows", "glass", alpha=0.42)
car.look("cover", "lens", alpha=0.18)
car.look("lamp", "light_head", color=[0.8, 0.82, 0.84], glow=[0.3, 0.3, 0.3], rough=0.3, metal=0)
car.look("stalk", "metal", color=[0.05, 0.05, 0.052], rough=0.35, metal=0.6, error=0)
car.look("mirror|mirror_side", "mirror", color=[0.7, 0.7, 0.72], rough=0.03, metal=1)
car.look("signal", "light_signal", color=[0.65, 0.17, 0.01], rough=0.3, metal=0)
car.look("tail", "light_tail", color=[0.4, 0.004, 0.003], glow=[0.14, 0.001, 0], rough=0.35, metal=0)
car.look("FF_underside_wheels", "running_gear", metal=1, rough=1, error=0.2, maps={"color": 1024, "normal": 2048, "rough": 512})
car.look("FF_interior", "cabin", metal=1, rough=1, error=0.2, maps={"color": 2048, "normal": 2048, "rough": 1024})
for mat in (body, "FF_underside_wheels", "FF_interior"):
    car.patch(mat, "color")["steel"] = True
car.patch(body, "rough")["fine"] = car.patch("FF_underside_wheels", "rough")["fine"] = True

car.bake(out, seats=[(-0.36, 1.12, -0.1), (0.36, 1.12, -0.1), (0, 1.08, -0.8)], clear="FF_windows|cover")
car.write(out)
