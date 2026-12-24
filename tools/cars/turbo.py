"""포르쉐 911 터보 S. 원본: n.brizitskaya, CC BY 4.0"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import adapt

src, out = adapt.paths()
# 왼쪽 문은 열린 채로 만들어져 있어 빼고, 닫힌 오른쪽 문을 뒤집어 쓴다
car = adapt.Car(src, "+x", skip=r"door_2|body_all_Ext_3", centred=True)

# 제조사 로고와 이름 글자: 보닛, 바퀴 가운데, 캘리퍼, 핸들, 전조등 속, 매트, 엔진 회전계, 뒤
middle = lambda lo, hi: (lo + hi) / 2
car.drop(mat="LOGO1", where=lambda lo, hi: (middle(lo, hi)[:, 2] > 1.6) | (abs(middle(lo, hi)[:, 0]) > 0.8) | (middle(lo, hi)[:, 1] < 0.24))
car.drop(mat="LOGO1", where=lambda lo, hi: (lo > [0.31, 0.76, 0.215]).all(1) & (hi < [0.37, 0.82, 0.235]).all(1))
car.drop(mat="LOGO1", where=lambda lo, hi: (lo > [0.322, 0.855, 0.48]).all(1) & (hi < [0.362, 0.8685, 0.51]).all(1) & ((hi - lo)[:, 0] > 0.0085))
car.drop(node="metal_parts", where=lambda lo, hi: middle(lo, hi)[:, 2] < -2.1)
car.drop(node="glossy_plastic", where=lambda lo, hi: (lo > [-0.47, 0.735, -2.18]).all(1) & (hi < [0.47, 0.775, -2.06]).all(1))  # 글자 받침
car.drop(node="steering_wheel_signs", where=lambda lo, hi: hi[:, 1] < 0.77)

car.move("door_r", node=r"door_1")
car.mirror("door_r", "door_l")
car.pivots["door_l"], car.pivots["door_r"] = (0.80, 0.5, 0.60), (-0.80, 0.5, 0.60)
hub = lambda lo, hi: abs(middle(lo, hi)[:, 0]) > 0.87
car.move("hub", mat="black_metal", where=hub, frm="body")
car.wheels("tires", mat=r"^(tires|rim_black)$")
for g in ("wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"):
    x, y, z = car.pivots[g]
    near = lambda lo, hi: (middle(lo, hi)[:, 0] * x > 0) & (np.hypot(middle(lo, hi)[:, 1] - y, middle(lo, hi)[:, 2] - z) < 0.045)
    car.move(g, mat="black_metal", where=near, frm="hub")
    car.move(g, node="wheel_rim", mat="rim_chrome", where=near, frm="body")
    # 브레이크 원판과 구멍은 바퀴와 돌고, 캘리퍼 볼트(바깥쪽 가장자리)는 남는다
    car.move(g, mat="Discs", where=lambda lo, hi: (middle(lo, hi)[:, 0] * x > 0) & (np.hypot(middle(lo, hi)[:, 1] - y, middle(lo, hi)[:, 2] - z) < 0.155) & (abs(middle(lo, hi)[:, 0]) < 0.825), frm="body")
wheel = lambda lo, hi: (lo > [0.15, 0.62, 0.18]).all(1) & (hi < [0.54, 1.0, 0.33]).all(1)
car.move("steer", where=wheel, frm="body")
car.spin("steer", mat="^leather_int$")
car.move("needle_rpm", mat="chrom_int", where=lambda lo, hi: (lo > [0.32, 0.82, 0.48]).all(1) & (hi < [0.39, 0.87, 0.495]).all(1), frm="body")
car.pivots["needle_rpm"], car.axes["needle_rpm"] = (0.3402, 0.8522, 0.4875), [0, 0.107, -0.9943]
print("  경계", *(v.round(3) for v in car.bounds()))
# 꺼져 있던 화면. 쇼룸이 속도와 지도를 그린다
for name, x0, x1, z in (("left", 0.37, 0.57, 0.43), ("right", 0.11, 0.31, 0.43), ("mini", 0.31, 0.37, 0.49), ("middle", -0.23, 0.13, 0.45)):
    car.recast(f"screen_{name}", old="monitor", where=lambda lo, hi: (lo > [x0, 0.7, z]).all(1) & (hi < [x1, 0.92, 0.51]).all(1))
car.recast("led", node="headlights_flash", old="lights")

dark = [0.012, 0.012, 0.013]
hide = [0.022, 0.021, 0.02]
car.look("body_main", "paint", error=0, shade=0.5)
car.look("windows", "glass", alpha=0.42)
car.look("lights|monitor|headlights_pattern", "lens", alpha=0.2)
car.look("screen_left", "screen_left", color=[0, 0, 0], rough=0.3, metal=0)
car.look("screen_right", "screen_right", color=[0, 0, 0], rough=0.3, metal=0)
car.look("screen_mini", "screen_mini", color=[0, 0, 0], rough=0.3, metal=0)
car.look("screen_middle", "screen_middle", color=[0, 0, 0], rough=0.3, metal=0)
car.look("led", "light_head", color=[0.8, 0.82, 0.84], glow=[0.35, 0.35, 0.35], rough=0.3, metal=0)
car.look("red_light_main", "light_tail", color=[0.4, 0.004, 0.003], glow=[0.14, 0.001, 0.0], rough=0.4, metal=0)
car.look("reflectors", "reflector", color=[0.3, 0.006, 0.006], rough=0.15, metal=0.2, maps={"normal": 256})
car.look("windows_dots", "frit", color=dark, rough=0.9, metal=0, blend=True, maps={"color": 256})
car.look("reisin|windows_edge|headlights_plastic_ring|hedlights_grid", "rubber", color=[0.01, 0.01, 0.01], rough=0.62, metal=0)
car.look("bl_pl_M_ext|invisible_all", "plastic", color=[0.018, 0.018, 0.019], rough=0.66, metal=0)
car.look("bl_pl_M_int|interior_grid", "plastic_inside", color=dark, rough=0.6, metal=0)
car.look("bl_pl__GL_int_ext|number_plate1", "gloss", color=[0.008, 0.008, 0.009], rough=0.12, metal=0)
car.look("black_metal", "steel_dark", color=[0.03, 0.03, 0.032], rough=0.42, metal=0.8)
car.look("rim_black", "rim", color=[0.02, 0.02, 0.022], rough=0.14, metal=0.6)
car.look("rim_chrome|chrom_int", "chrome", color=[0.56, 0.56, 0.57], rough=0.2, metal=1)
car.look("pipes_chrom", "exhaust", color=[0.3, 0.3, 0.31], rough=0.22, metal=1)
car.look("Mirror", "mirror", color=[0.7, 0.7, 0.72], rough=0.03, metal=1)
car.look("Discs", "disc", color=[0.3, 0.3, 0.31], rough=0.42, metal=1)
car.look("brakes", "caliper", color=[0.36, 0.012, 0.01], rough=0.35, metal=0)
car.look("tires", "tyre", color=[0.018, 0.018, 0.019], rough=0.82, metal=0, maps={"normal": 1024})
car.look("carbon_int", "carbon", rough=0.25, metal=0, maps={"color": 256})
car.look("pl_leather_int|leather_int", "leather", color=hide, rough=0.62, metal=0, bump=0.6, maps={"normal": 512})
car.look("leather_seam", "leather_seam", color=hide, rough=0.62, metal=0, maps={"normal": 512})
car.look("leather_perforated", "leather_holes", color=hide, rough=0.66, metal=0, maps={"normal": 1024})
car.look("upholstery", "headliner", rough=0.95, metal=0, maps={"color": 256, "normal": 256})
car.look("dynamics", "speaker", rough=0.8, metal=0, maps={"color": 256, "normal": 256})
car.look("rug_interior", "carpet", rough=1, metal=0, maps={"color": 256, "normal": 256})
car.look("belts", "belt", color=dark, rough=0.8, metal=0, maps={"normal": 512})
car.look("LOGO1", "print", rough=0.5, metal=0, maps={"color": 128})
car.patches[27] = {"rings": [[0.499, 0.5, 0.4715, 0.034, "#8080ff"]]}  # 타이어 옆면의 타이어 회사 이름

car.bake(out, seats=[(0.36, 1.05, -0.15), (-0.36, 1.05, -0.15), (0, 1.0, -0.4)], clear=r"windows|lights|monitor|headlights_pattern|windows_dots")
car.write(out)
