"""현대 N 비전 74. 원본: MojoLeeDa, CC BY 4.0"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import adapt
import n74_cabin

src, out = adapt.paths()
car = adapt.Car(src, "+z", 4.952 / 25.176)  # 원본 길이 25.176을 실제 길이 4.952 m로
middle = lambda lo, hi: (lo + hi) / 2

# 제조사 로고와 이름: 앞 그릴의 엠블럼, 뒤 글자, 그림에 인쇄된 것. 차 이름의 숫자 74는 무늬라서 남긴다
car.drop(mat="set3", where=lambda lo, hi: (lo > [0.28, 0.60, 2.35]).all(1) & (hi < [0.35, 0.64, 2.39]).all(1))
car.drop(mat="set3", where=lambda lo, hi: (lo > [-0.44, 0.708, -2.20]).all(1) & (hi < [-0.31, 0.735, -2.15]).all(1) & ((hi - lo)[:, 0] < 0.03))
car.wipe("set1", (0.1400, 0.9711, 0.1663, 0.9838), (0.1442, 0.5209, 0.1647, 0.5249))
car.wipe("set2", (0.666, 0.6387, 0.6903, 0.6791), (0.666, 0.6996, 0.6903, 0.7400), (0.5089, 0.2494, 0.5437, 0.2546))
car.wipe("set3", (0.0392, 0.1887, 0.1357, 0.2369), (0.7201, 0.0335, 0.7587, 0.1050), (0.8064, 0.0335, 0.8449, 0.1050), (0.8900, 0.0598, 0.9740, 0.5802))
car.wipe("set6", (0.4553, 0.2574, 0.4814, 0.2693), (0.4386, 0.3172, 0.4651, 0.3317), (0.4088, 0.6565, 0.4349, 0.6710), (0.3566, 0.6757, 0.3827, 0.6913))
car.patch("set1", "color").update({"paint": [116, 125, 124], "near": 0.1, "even": 0.2})
car.patch("set2", "color").update({"paint": [116, 125, 124], "near": 0.1, "even": 0.12})  # 앞 모서리와 뒤 덮개

car.recast("rim", old="set6", where=lambda lo, hi: np.minimum(np.abs(lo), np.abs(hi))[:, 0] > 0.83)
car.wheels("set6", mat="^(set6|rim)$")
# 옆 거울의 유리판
car.recast("mirror_side", old="set3", where=lambda lo, hi: (np.minimum(abs(lo), abs(hi)) > [0.82, 0.865, 0.51]).all(1) & (np.maximum(abs(lo), abs(hi)) < [1.04, 0.94, 0.60]).all(1))
for side, left in (("l", 1), ("r", -1)):
    door = f"door_{side}"
    here = lambda lo, hi: middle(lo, hi)[:, 0] * left > 0.55
    car.move(door, mat="set1", where=lambda lo, hi: here(lo, hi) & (lo > [-9, 0.28, -0.60]).all(1) & (hi < [9, 1.27, 0.86]).all(1) & ((hi - lo)[:, 2] > 1.2))
    car.move(door, mat="set5", where=lambda lo, hi: here(lo, hi) & (lo[:, 2] > -0.6))
    car.move(door, mat="set3", where=lambda lo, hi: here(lo, hi) & (lo > [-9, 0.85, 0.48]).all(1) & (hi < [9, 0.96, 0.78]).all(1))
    car.move(door, mat="mirror_side", where=here)
    car.pivots[door] = (left * 0.86, 0.5, 0.80)
print("  경계", *(v.round(3) for v in car.bounds()))

yellow = lambda c: (c[:, 0] > 0.8) & (c[:, 1] > 0.5) & (c[:, 2] < 0.3)
car.recast("pixel_front", old="set4", tone=yellow)
car.recast("pixel_rear", old="set4", tone=lambda c: (c[:, 0] > 0.78) & (c[:, 1] < 0.2))
car.recast("pixel_amber", old="set4", tone=lambda c: (c[:, 0] > 0.6) & (c[:, 1] > 0.25) & (c[:, 1] < 0.55) & (c[:, 0] - c[:, 1] > 0.15))
car.recast("pixel_dark", old="set4", tone=lambda c: (c[:, 0] > 0.5) & (c[:, 1] < 0.2))
car.recast("pixel_white", old="set4", tone=lambda c: c.min(1) > 0.85)

sheets = {"color": 2048, "normal": 2048, "rough": 1024}
car.look("set1", "paint_mask", metal=1, rough=1, error=0.1, maps=sheets)
car.look("set2", "paint_mask", metal=1, rough=1, error=0.3, maps={"color": 2048, "normal": 1024, "rough": 1024})
car.look("set3", "details", metal=1, rough=1, error=0.3, maps={"color": 1024, "normal": 1024, "rough": 512})
car.look("set4", "lamp_base", color=[0.13, 0.135, 0.145], rough=0.45, metal=0.6, error=0.4)
car.look("pixel_front", "light_head", color=[0.85, 0.42, 0.02], glow=[0.62, 0.30, 0.015], rough=0.3, metal=0, error=0.6)
car.look("pixel_rear", "light_tail", color=[0.60, 0.010, 0.006], glow=[0.36, 0.006, 0.003], rough=0.3, metal=0, error=0.6)
car.look("pixel_amber", "light_signal", color=[0.75, 0.20, 0.02], glow=[0.30, 0.08, 0.006], rough=0.3, metal=0, error=0.6)
car.look("pixel_dark", "reflector", color=[0.24, 0.004, 0.004], rough=0.25, metal=0, error=0.6)
car.look("pixel_white", "lamp_white", color=[0.75, 0.77, 0.80], glow=[0.12, 0.12, 0.13], rough=0.3, metal=0, error=0.6)
car.look("set5", "glass", alpha=0.42)
car.look("rim", "wheel", metal=1, rough=1, error=0.06, maps={"color": 1024, "normal": 1024, "rough": 512})
car.look("set6", "wheel", metal=1, rough=1, error=0.35, maps={"color": 1024, "normal": 1024, "rough": 512})

car.look("mirror_side", "mirror", color=[0.8, 0.8, 0.82], rough=0.03, metal=1)

n74_cabin.build(car)
car.bake(out, seats=[(0.37, 1.04, -0.15), (-0.37, 1.04, -0.15), (0, 1.0, 0.1)], clear="set5")
car.write(out)
