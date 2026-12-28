"""쌍용 로디우스 (2010). 원본: arkviz, CC BY 4.0"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import adapt

src, out = adapt.paths()
car = adapt.Car(src, "-z", centred=True)
middle = lambda lo, hi: (lo + hi) / 2
atlas = "SyRo_tex"  # 계기판, 라디오, 번호판이 한 장에 모인 그림. 위아래가 뒤집혀 있다
SHEET = 4096

# 유리는 안팎 두 겹이다. 겹치면 어두워지므로 바깥 것만 남긴다
def inner(lo, hi):
    size = abs(middle(lo, hi)).sum(1) + 2 * (hi - lo).sum(1)
    near = (abs(lo[:, None] - lo).max(2) < 0.014) & (abs(hi[:, None] - hi).max(2) < 0.014)
    return (near & (size[None] > size[:, None])).any(1)


car.drop(mat="Gar_skl", where=inner)

# 제조사 엠블럼: 앞은 무늬 없는 뚜껑으로 두고, 뒤는 뗀다. 핸들 가운데와 라디오에 적힌 이름, 번호판 글자는 덮는다
emblem = lambda lo, hi: (abs(middle(lo, hi)[:, 0]) < 0.001) & (hi[:, 0] < 0.05) & (lo[:, 1] > 0.88) & (abs(lo[:, 2]) > 2.4)
car.drop(node="Kar_tex", where=lambda lo, hi: emblem(lo, hi) & (lo[:, 2] < 0))
box = lambda x0, y0, x1, y1: [x0 / SHEET, y0 / SHEET, (x1 - x0) / SHEET, (y1 - y0) / SHEET]
car.patch(atlas, "color")["fill"] = [[*box(2048, 0, 4096, 436), "#1b1b1b"], [*box(1966, 1984, 2130, 2032), "#020202"]]
car.patch(atlas, "color")["rings"] = [[1792 / SHEET, 3324 / SHEET, 50 / SHEET, 100 / SHEET, "#1d1d1d"]]

for side, front, rear in (("l", "DLP", "DLZ"), ("r", "DPP", "DPZ")):
    left = 1 if side == "l" else -1
    car.move(f"door_{side}", node=f"^{front}_")
    car.move(f"door_{side}_rear", node=f"^{rear}_")
    car.pivots[f"door_{side}"], car.pivots[f"door_{side}_rear"] = (left * 0.93, 0.8, 1.06), (left * 0.93, 0.8, 0.0)
car.wheels("Gar_p5b", node=r"^K[LP][PZ]_")
car.move("steer", node="^Vol_", frm="body")
car.pivots["steer"], car.axes["steer"] = (0.42, 1.1, 0.84), [0, 0.342, -0.9397]  # 원본에서 20도 누워 있다
print("  경계", *(v.round(3) for v in car.bounds()))

# 불빛 자리에 겹쳐 둔 반짝임 판은 쇼룸이 따로 그린다. 후진등 자리만 남긴다
car.move("lamp", node="^RL_", where=lambda lo, hi: (hi - lo)[:, 2] < 0.001, frm="body")
car.parts = [p for p in car.parts if not (p.group == "body" and p.mat in ("Gar_LWh", "Gar_LOr"))]
car.move("body", frm="lamp")

# 한 재질에 섞여 있는 것들을 색과 자리로 나눈다
def cast(name, node, old=None, where=None, tone=None):
    """문과 바퀴에 달린 것까지 새 재질 이름을 붙인다(recast는 차체만 본다)."""
    for g in sorted({p.group for p in car.find(node, old)}):
        car.move("cast", node, old, where, None, g, tone)
        for p in car.find(group="cast"):
            car.origin[name] = car.origin.get(p.mat, p.mat)
            p.mat, p.group = name, g


cast("badge", "^Kar_(tex|chr)", where=emblem)
red = lambda c: (c[:, 0] > 0.9) & (c[:, 1] < 0.45)
amber = lambda c: (c[:, 0] > 0.9) & (c[:, 1] > 0.45) & (c[:, 2] < 0.2)
clear = lambda c: c.min(1) > 0.97
cast("cover_red", "^Kar_skl", tone=red)
cast("cover_amber", "^Kar_skl", tone=amber)
cast("cover", "^Kar_skl", tone=clear)
cast("bowl", "^Kar_cbs", where=lambda lo, hi: (lo[:, 2] > 2) & (lo[:, 1] > 0.6))
cast("tail", "^Kar_cbs", where=lambda lo, hi: hi[:, 1] > 1.6)
cast("tail", "^Kar_sbs", where=lambda lo, hi: (hi[:, 2] < -2) & ((lo[:, 1] > 0.91) | (hi[:, 1] < 0.834)))
cast("frit", "^(Kar|D..)_tex", tone=lambda c: c.max(1) < 0.01)
cast("mirror", "^Int_chr", where=lambda lo, hi: (lo[:, 1] > 1.48) & (lo[:, 2] > 0.66) & (hi[:, 1] < 1.56))
cast("mirror", "^D.P_chr", where=lambda lo, hi: abs(middle(lo, hi)[:, 0]) > 1)
for name, node in (("alloy", "^K[LP]._alu"), ("chrome", "^(Kar|D..)_alu"), ("satin", "^Int_alu"), ("black", "^(Kar|D..|Int)_chr"), ("rubber", "^(Kar)_gum"), ("shell", "^(D..|Int|Vol)_gum"), ("alloy", "^K[LP]._tex")):
    cast(name, node, atlas)

# 작은 가죽 무늬 그림에서 올록볼록한 표면을 만든다
def tyre(sheet):
    """옆면에 적힌 타이어 회사 글자를 지운다."""
    h, w = sheet.shape[:2]
    y, x = np.mgrid[0:h, 0:w]
    r = np.hypot((x + 0.5) / w - 0.5, (y + 0.5) / h - 0.5)
    sheet[(r > 0.402) | (r < 0.232)] = sheet[int(h * 0.12), w // 2]
    return sheet


car.emboss("Gar_p5b", "tyre", 5, 2048, tyre)
car.emboss("Gar_vbl", "vinyl", 7)
car.emboss("Gar_vgr", "leather", 9)
car.emboss("Gar_vvw", "lining", 5)
car.emboss("Gar_cbl", "carpet", 9)

dark = [0.012, 0.012, 0.013]
car.look("SYRo_lak", "paint", error=0, shade=0.55)
car.look("Gar_skl", "glass", alpha=0.42)
car.look("cover", "lens", alpha=0.2)
car.look("cover_red", "lens_red", color=[0.42, 0.006, 0.004], alpha=0.6, rough=0.04, metal=0)
car.look("cover_amber", "lens_amber", color=[0.6, 0.17, 0.01], alpha=0.65, rough=0.04, metal=0)
car.look("bowl", "light_head", color=[0.62, 0.62, 0.62], glow=[0.05, 0.05, 0.05], rough=0.12, metal=1)
car.look("Gar_LWh", "light_head", color=[0.62, 0.62, 0.62], glow=[0.05, 0.05, 0.05], rough=0.2, metal=0)
car.look("tail", "light_tail", color=[0.4, 0.02, 0.01], glow=[0.12, 0.004, 0.002], rough=0.35, metal=0)
car.look("Gar_cbs|Gar_sbs|chrome", "chrome", color=[0.56, 0.56, 0.57], rough=0.16, metal=1)
car.look("alloy", "rim", color=[0.42, 0.42, 0.43], rough=0.27, metal=1, error=0.2)
car.look("badge", "badge", color=[0.42, 0.42, 0.43], rough=0.3, metal=1)
car.look("satin", "metal", color=[0.42, 0.42, 0.43], rough=0.36, metal=1)
car.look("frit", "gloss", color=[0.006, 0.006, 0.007], rough=0.14, metal=0)
car.look("black", "plastic", color=[0.014, 0.014, 0.015], rough=0.5, metal=0)
car.look("rubber", "rubber", color=dark, rough=0.68, metal=0)
car.look("shell", "plastic_inside", color=[0.021, 0.021, 0.022], rough=0.62, metal=0)
car.look("mirror", "mirror", color=[0.7, 0.7, 0.72], rough=0.03, metal=1)
car.look(atlas, "cabin", rough=0.5, metal=0, error=0.2, maps={"color": 2048, "glow": 2048})
car.look("tyre", "tyre", color=[0.32, 0.32, 0.33], rough=0.86, metal=0, error=0.2, maps={"color": 1024, "normal": 2048})
car.look("vinyl", "vinyl", rough=0.62, metal=0, maps={"color": 256, "normal": 256})
car.look("leather", "leather", color=[0.62, 0.6, 0.57], rough=0.6, metal=0, maps={"color": 256, "normal": 256}, error=0.25, shade=0.85)
car.look("lining", "headliner", color=[0.95, 0.92, 0.87], shade=0.6, rough=0.9, metal=0, maps={"color": 256, "normal": 256}, error=0.6)
car.look("carpet", "carpet", rough=1, metal=0, maps={"color": 256, "normal": 256}, error=0.8)

# 바늘과 화면은 둥글게 나눈 면 위에 얹는다
car.smooth(least=0.0003, rounds=3, fine="vinyl|leather|lining|carpet|shell|black|SyRo_tex", longest=0.07)

# 계기판의 바늘은 그림에서 지우고 따로 만든다. 자리는 바로 놓고 본 계기판(1792x512)에서 읽은 점
cross = lambda a, b: a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]


def plane(x, y):
    """그림의 한 점(픽셀)이 놓인 면을 찾는다: 그 면을 넓힌 평면에서 그림의 점 → 차 안의 자리, 운전석을 보는 방향"""
    at = np.array([x, y]) / SHEET
    for p in car.find("^Int_tex"):
        a, b, c = (p.uv[p.tri[:, k]].astype(float) for k in range(3))
        area = cross(b - a, c - a)
        v, w = cross(at - a, c - a) / np.where(area, area, 1), cross(b - a, at - a) / np.where(area, area, 1)
        hit = np.flatnonzero((area != 0) & (v >= 0) & (w >= 0) & (v + w <= 1))
        if len(hit):
            tri = p.tri[hit[0]]
            fit = np.linalg.solve(np.c_[p.uv[tri].astype(float), np.ones(3)], p.pos[tri])
            out = np.cross(fit[1], fit[0])
            return lambda x, y: np.array([x / SHEET, y / SHEET, 1]) @ fit, -out / np.linalg.norm(out) * np.sign(out[2])
    sys.exit(f"그림의 {x},{y} 자리에 면이 없다")


dash, up = plane(2200, 700)
spot = lambda x, y: (1280 + x, 1024 - y)


def flat(name, points, group="body"):
    """그림 위에 살짝 띄운 볼록 다각형"""
    if all(m["name"] != name for m in car.doc["materials"]):
        car.doc["materials"].append({"name": name})
    pos = np.array(points)
    tri = np.array([[0, k, k + 1] for k in range(1, len(pos) - 1)])
    if np.cross(pos[1] - pos[0], pos[2] - pos[0]) @ up < 0:
        tri = tri[:, ::-1]
    car.parts.append(adapt.Part("made", name, pos, np.tile(up, (len(pos), 1)), np.zeros((len(pos), 2), np.float32), tri, group))


erase = []
for name, (x, y), reach, painted, shown in (("needle_rpm", (648, 380), 208, -99.7, -99.7), ("needle_speed", (1144, 380), 208, -99.7, -99.7), ("temp", (332, 251), 122, -135, -92), ("fuel", (1460, 251), 122, 135, 66)):
    def blade(angle, start, end, wide, thin):
        a = np.radians(angle)
        way, side = np.array([np.sin(a), -np.cos(a)]), np.array([np.cos(a), np.sin(a)])
        return [spot(*(np.array([x, y]) + way * r + side * w)) for r, w in ((start, wide), (start, -wide), (end, -thin), (end, thin))]

    erase.append(["#191919", *(v / SHEET for p in blade(painted, 25 if reach < 200 else 37, reach + 6, 9, 8) for v in p)])
    turning = name.startswith("needle")
    flat("needle", [dash(*p) + up * 0.0014 for p in blade(shown, 20 if reach < 200 else 30, reach, 5.5, 1.6)], name if turning else "body")
    if turning:
        car.pivots[name], car.axes[name] = tuple(dash(*spot(x, y))), [round(float(v), 4) for v in up]
car.patch(atlas, "color")["areas"] = erase
car.patch(atlas, "glow")["areas"] = [["#000000", *points] for _, *points in erase]

# 운전대 너머의 표시창과 라디오의 액정. 쇼룸이 기어와 터보 압력과 시간을 그린다. 휜 면을 따라 놓는다
def screen(name, x0, y0, x1, y1, across):
    rows = []
    for y in (y0, y1):
        for x in np.linspace(x0, x1, across):
            face, out = plane(x, y)
            rows.append(face(x, y) + out * 0.0009)
    for k in range(across - 1):
        a, b = k, k + 1
        flat(name, [rows[a], rows[b], rows[b + across], rows[a + across]])


screen("screen_driver", 142, 556, 1132, 730, 5)
screen("screen_radio", 1884, 1962, 2214, 1848, 8)

car.look("needle", "needle", color=[0.55, 0.02, 0.01], glow=[0.3, 0.012, 0.006], rough=0.5, metal=0)
car.look("screen_driver", "screen_driver", color=[0, 0, 0], rough=0.3, metal=0)
car.look("screen_radio", "screen_radio", color=[0, 0, 0], rough=0.3, metal=0)

car.bake(out, seats=[(0.4, 1.38, 0.2), (-0.4, 1.38, 0.2), (0, 1.35, -0.8), (0, 1.35, -1.7)], clear="Gar_skl|cover|cover_red|cover_amber", soft="vinyl|leather|lining|carpet|shell")
car.write(out)
