"""혼다 e (2021). 원본: Alex Murias(Xlay3D), CC BY 4.0"""
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import adapt

src, out = adapt.paths()
car = adapt.Car(src, "-x", 0.01, skip=r"SombraSuelo|Xlay3d")  # 바닥 그림자와 만든 사람 표지판

# 제조사 로고, 차 이름 글자, 유리 뒤에 숨은 카메라 속
car.drop(mat=r"^(FullChrome|BlueDetailLogos|CamerasCristal|CenterBigScreen)$")

car.wheels("Pneumatic", node=r"^(Llanta|TaponLlanta|TornillosLlanta|Pneumatico)")
for side, left in (("l", 1), ("r", -1)):
    here = lambda lo, hi: (lo + hi)[:, 0] * left > 0
    car.move(f"door_{side}", node=r"^(?!Barra)(.*(Puertas?|Puertras)Delantera|Chasis_Manetas|Cube\.14|BottonsPuertas|ExteriorRetrovisor|PiezaInetermitente|IntermitenteRetrovisorL|TapaBajosRetro|Camera\.00[34])", where=here, frm="body")
    car.move(f"door_{side}", node=r"^CristalLateral_", mat=r"^Cristal$", where=here)
    car.move(f"door_{side}_rear", node=r"^(?!Barra)(.*Puertas?Trasera|TrianguloTrasero|GomaInteriorCristalesTraserosTriangulo|GomaCristalTrasero|ManetaPuertasTraseras)", where=here, frm="body")
    car.move(f"door_{side}_rear", node=r"^CristalLateral_", mat=r"^CristalTintado$", where=here)
    # 창문 아래 띠는 앞뒤 문에 걸쳐 한 줄로 되어 있어서 문이 갈리는 자리에서 나눈다
    belt = lambda c: (c[:, 0] * left > 0) & (c[:, 2] > -0.352)
    car.move(f"door_{side}", node=r"^(MarcoCristalesLateralesLateral|BlackVentanillasGoma_)", faces=belt, frm="body")
    car.move(f"door_{side}_rear", node=r"^(MarcoCristalesLaterales|BlackVentanillasGoma_)", faces=lambda c: (c[:, 0] * left > 0) & (c[:, 2] <= -0.352), frm="body")
    car.pivots[f"door_{side}"] = (left * 0.80, 0.6, 0.86)
    car.pivots[f"door_{side}_rear"] = (left * 0.82, 0.6, -0.28)
car.move("steer", node=r"^(?!BaseTraseraVolante_)(?!.*Intermitentes).*Volante", frm="body")
car.spin("steer", node="^BaseCueroVolante")
car.recast("mirror", node=r"^CristalRetrovisorCentral_")
# 이 차는 옆 거울 대신 카메라가 있다. 대시보드 양 끝 화면에 뒤쪽을 비춘다
car.recast("mirror", node=r"^PantallasRetrovisores", faces=lambda c: abs(np.abs(c) @ [0.5559, -0.001, 0.8312] - 0.7990) < 0.001)
car.recast("driver", node=r"^Plane\.040_")  # 핸들 뒤 화면. 쇼룸이 속도를 그린다
print("  경계", *(v.round(3) for v in car.bounds()))

car.recast("cover", r"^(CristalFaros|CristalLuces|FrontBajos|CristalPlastico|LucesTecho)", r"^Cristal$")

black = [0.012, 0.012, 0.013]
car.look("CarPaintWhite", "paint", error=0, shade=0.6)
car.look("CarPaintBlack", "gloss", color=black, rough=0.12, metal=0, error=0.3)
car.look("WindowsBlackSticker|BlackPlasticShiny|CameraLens_BlackShiny|RetroScreens|CameraPlasticMaterial[12]", "gloss", color=black, rough=0.12, metal=0, error=0.3)
car.look("Cristal|CristalTintado", "glass", alpha=0.42)
car.look("cover", "lens", alpha=0.24)
car.look("HeadLampGlasses|RearLampGlasses", "lens_dark", color=[0.03, 0.032, 0.035], alpha=0.16, rough=0.04, metal=0)  # 여러 겹이라 밝은 색이면 뿌옇게 쌓인다
car.look("LedFrontLight", "light_head", color=[0.8, 0.82, 0.84], glow=[0.35, 0.35, 0.35], rough=0.3, metal=0)
car.look("LedRearLight", "light_tail", color=[0.4, 0.02, 0.01], glow=[0.3, 0.02, 0.005], rough=0.3, metal=0)
car.look("BackRedReflectors", "reflector", color=[0.35, 0.005, 0.005], rough=0.1, metal=0, maps={"normal": 256})
car.look("ChromedReflectors|RetroGlass|Chrome15", "chrome", color=[0.6, 0.6, 0.6], rough=0.12, metal=1)
car.look("mirror", "mirror", color=[0.7, 0.7, 0.72], rough=0.03, metal=1)
car.look("WhiteMetalShiny", "metal", color=[0.75, 0.75, 0.75], rough=0.2, metal=0)
car.look("Pneumatic", "tyre", color=[0.02, 0.02, 0.021], rough=0.86, metal=0, maps={"normal": 1024})
car.look("Rubber|BlackNoSplecular|CarUnderBlack|Matricula", "rubber", color=[0.01, 0.01, 0.01], rough=0.75, metal=0)
car.look("Plastic25", "grain_fine", color=[0.022, 0.022, 0.024], rough=0.62, metal=0, maps={"normal": 512})
car.look("Plastic45", "grain", color=[0.02, 0.02, 0.022], rough=0.6, metal=0, maps={"normal": 512})
car.look("DashPatternPlastic|SpeakerRack|Pedales", "plastic", color=[0.02, 0.02, 0.022], rough=0.55, metal=0)
car.look("WhitePlastic", "trim_light", color=[0.5, 0.49, 0.47], rough=0.7, metal=0, maps={"normal": 256})
car.look("WhiteClothCouches", "cloth", rough=0.95, metal=0, maps={"color": 512, "normal": 512}, error=0.6)
car.look("GrayClothCouches", "cloth_dark", rough=0.95, metal=0, maps={"color": 512, "normal": 512}, error=0.6)
car.look("RoofCloth", "headliner", rough=0.95, metal=0, maps={"color": 256, "normal": 256}, error=0.6)
car.look("InteriorFloor", "carpet", rough=1, metal=0, maps={"color": 256, "normal": 512}, error=0.8)
car.look("InteriorWood", "wood", rough=0.55, metal=0, maps={"color": 1024, "normal": 256}, error=0.3)
car.look("SeatBelt", "belt", rough=0.7, metal=0, maps={"color": 256})
car.look("Sews", "stitch", rough=0.75, metal=0, blend=True, maps={"color": 256})
car.look("SteeringWheel", "steering", rough=1, metal=1, maps={"color": 512, "rough": 512, "normal": 1024}, error=0.3)
car.look("Buttons-Detailtext", "buttons", rough=1, metal=1, maps={"color": 1024, "rough": 512, "glow": 1024}, error=0.3)
car.look("ScreenTexture", "screen_ui", rough=0.3, metal=0, maps={"color": 1024, "glow": 1024})
car.look("driver", "screen_drive", color=[0, 0, 0], rough=0.3, metal=0)
car.look("RoofLights", "lamp_cabin", color=[0.8, 0.8, 0.78], rough=0.3, metal=0)

car.bake(out, seats=[(0.36, 1.15, -0.1), (-0.36, 1.15, -0.1), (0, 1.1, -0.9)], clear=r"Cristal|CristalTintado|cover|HeadLampGlasses|RearLampGlasses")
car.write(out)
