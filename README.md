# Car 3D Showroom

브라우저에서 실제 차 네 대를 돌려 보고, 문을 열고, 운전석에 앉아 직접 몰아 볼 수 있는 3D 쇼룸입니다. 공개된 정밀 모델을 받아 웹에서 끊기지 않게 고쳤고, 실내가 없던 현대 N 비전 74는 공개된 사진을 보고 실내를 새로 만들었습니다.

**[Live Demo](https://seung-won-yu.github.io/car-3d-showroom/)** · **Vanilla JavaScript** · **Three.js** · **Blender** · **Vite**

![포르쉐 911 터보 S를 보여 주는 쇼룸 화면](docs/preview.png)

![포드 팰컨 GT의 운전석](docs/cabin.png)

![불을 끄고 현대 N 비전 74의 픽셀 전조등을 가까이 본 화면](docs/spot.png)

![현대 N 비전 74로 앞서 가는 유령차를 쫓는 시승 화면](docs/drive.png)

## 할 수 있는 일

- 포르쉐 911 터보 S, 포드 팰컨 GT, 현대 N 비전 74, 혼다 e를 바꿔 보고, 차마다 다섯 가지 색을 입힙니다.
- 외관, 실내, 휠 시점을 오갑니다. 움직이는 중에 다른 시점을 눌러도 바로 따라갑니다.
- 차에 찍힌 점을 누르면 그 차만의 특징으로 다가가 한 문장으로 알려 줍니다. 911의 옆 흡기구, 팰컨의 보닛 흡기구, N 비전 74의 픽셀 전조등, 혼다 e의 숨은 손잡이처럼 네 대에 열다섯 곳이 있습니다.
- 차를 직접 누를 수도 있습니다. 문은 열리고, 바퀴는 가까이 보이고, 전조등은 밤 조명을 켭니다.
- 색을 바꾸면 앞에서 뒤로 칠해지듯 넘어갑니다.
- 드래그로 돌리고, 휠이나 두 손가락으로 확대합니다. 실내에서는 드래그로 둘러봅니다.
- 주소에 차, 색, 시점이 담깁니다. `#n74/white/interior`처럼 보내면 받은 사람도 같은 화면을 봅니다.

## 달려 보기

"달려 보기"를 누르면 전시된 자리가 출발선이 됩니다. 게이트 여덟 개를 차례로 지나 250m 코스를 한 바퀴 돌고, 고깔을 치면 하나에 1초, 게이트를 지나치면 하나에 3초를 더합니다. 한 바퀴를 돌면 그 기록으로 달리는 유령차가 나타나서 내 최고 기록과 겨룰 수 있습니다. 최고 기록은 차마다 그 브라우저에만 저장합니다.

길을 벗어나면 속도가 줄고 화살표가 길 쪽을 가리킵니다. 아주 멀어지면 마지막으로 지난 게이트로 데려옵니다. 운전석에 앉으면 계기판과 핸들이 달리는 대로 움직입니다.

| 조작 | 키보드 | 휴대폰 |
| --- | --- | --- |
| 가속, 멈춤(서 있으면 후진) | ↑ ↓ 또는 W S | 오른쪽 버튼 |
| 방향 | ← → 또는 A D | 왼쪽 손잡이 |
| 손브레이크(뒤가 미끄러짐) | 스페이스 | 드리프트 버튼 |
| 운전석, 소리, 처음부터, 나가기 | C, M, R, Esc | 위쪽 버튼 |

네 대는 서로 다르게 달립니다. 911은 세게 튀어 나가고 단단히 붙고, 팰컨은 묵직하고 뒤가 잘 흐르고, N 비전 74는 밟는 대로 바로 나가고, 혼다 e는 가볍고 작게 돕니다. 성격이 느껴지도록 정한 값이라 실제 제원이나 성능과는 다릅니다. 엔진, 모터, 타이어 소리도 녹음이 아니라 코드로 만든 소리입니다.

## 성능

예전에는 Sketchfab 뷰어를 iframe으로 넣었습니다. 지금은 모델을 압축해 저장소에서 직접 내보내고 Three.js로 그립니다. 아래는 M4 Pro Mac의 Chrome에서 같은 순서로 잰 값입니다.

| 항목 | 예전 | 지금 |
| --- | --- | --- |
| 첫 차까지 받는 용량 | 30.8 MB | 3.2 MB |
| 자동 회전 속도 | 2.3초마다 0~41.6°/초로 요동 | 15.5°/초로 일정 |
| 그리는 해상도(360×780, 3배 화면) | 541×1170 | 1080×2340 |
| 회전·드래그·시점 전환·차 바꾸기 | 60fps(차 바꾸기 없음) | 60fps |
| 고를 수 있는 차 | 1대 | 4대 |

- 고른 차만 먼저 받습니다. 바로 옆 차 두 대는 브라우저가 한가할 때 미리 받고, 나머지는 이름에 마우스를 올리거나 누를 때 받습니다.
- 차를 조립하는 일은 화면을 한 장 그릴 때마다 조금씩 나눠 하고, 이미지와 모델의 압축은 다른 스레드에서 풉니다.
- 움직임이 없으면 그리기를 멈춥니다. 시승 중에도 출발 전이면 쉽니다.
- 시승의 물리는 화면 주사율과 상관없이 1초에 120번 계산합니다.
- 느린 기기에서는 움직이는 동안만 해상도를 낮추고, 멈추면 원래 해상도로 다시 그립니다.
- 조명은 이미지 파일 없이 코드로 만들고, 차의 그늘은 꼭짓점에, 바닥 그림자는 작은 이미지에 미리 구워 둡니다.
- 휴대폰에서 다른 앱에 다녀오느라 그래픽 메모리가 비워져도, 돌아오면 조명을 다시 만들어 보던 화면을 이어서 보여 줍니다.

받은 모델은 웹에서 바로 쓰기에는 너무 무거웠습니다. 밖에서도 실내에서도 보이지 않는 면을 버리고, 남은 면은 모양이 달라 보이지 않는 만큼만 줄이고, 그림은 화면에 보이는 크기에 맞췄습니다.

| 차 | 받은 파일 | 쇼룸 파일 |
| --- | --- | --- |
| 포르쉐 911 터보 S | 40.7 MB | 2.9 MB |
| 포드 팰컨 GT | 88.1 MB | 4.1 MB |
| 현대 N 비전 74 | 129.1 MB | 4.7 MB |
| 혼다 e | 105.7 MB | 5.8 MB |

## 로컬 실행

Node.js가 설치된 환경에서 다음 명령을 실행합니다. 기본 포트는 `5173`입니다.

```bash
npm install
npm run dev
```

`npm run build`는 정적 배포 파일을 `dist/`에 만듭니다. `main` 브랜치에 푸시하면 GitHub Actions가 빌드해 GitHub Pages에 배포합니다.

## 차 고치고 추가하기

차마다 `tools/cars/<이름>.py`에 원본을 어떻게 고치는지 적혀 있습니다. 문과 바퀴 나누기, 로고 지우기, 재질 정하기가 여기에 있고, N 비전 74의 실내는 `n74_cabin.py`가 만듭니다. Blender 5.1 이상과 Metal을 지원하는 Mac이 필요합니다.

받은 원본은 저장소에 넣지 않았습니다. 아래 모델 출처에서 glb 파일을 받은 뒤 명령을 실행하면 고치기, 그늘 굽기, 압축을 거쳐 `public/cars/falcon/`의 파일이 바뀝니다.

```bash
tools/cars/adapt.sh falcon ~/Downloads/ford_falcon_gt_1973.glb
```

새 차를 넣는 순서는 이렇습니다.

1. `tools/cars/`에서 비슷한 차의 스크립트를 복사해 고칩니다. 문이 차체와 한 덩어리면 `falcon.py`, 따로 떨어져 있으면 `n74.py`가 가깝습니다.
2. `tools/cars/adapt.sh <이름> <원본.glb>`로 파일을 만듭니다.
3. `src/cars.js`의 목록에 이름, 출처, 크기, 색, 시점, 눌러 보는 특징, 주행 성격을 적습니다. 목록 맨 앞의 차가 처음 뜹니다. 계기판을 움직이려면 `src/gauges.js`에 그리는 법을 더합니다.
4. `npm run dev`로 연 화면에서 그 차를 고르고 콘솔에서 `showroomDebug.side()`를 부릅니다. 내려받은 옆모습을 `public/cars/<이름>/side.webp`로 저장합니다. 차 고르는 줄에 쓰는 그림입니다.
5. 같은 콘솔에서 `showroomDebug.poster()`를 부르면 모든 차를 한자리에 세운 그림을 내려받습니다. `public/og.jpg`로 저장하면 링크를 보낼 때 미리보기로 나옵니다. 새 차가 설 자리는 `src/debug.js`의 `STAND`에 적습니다.

## 프로젝트 구성

```text
index.html             화면 구조
src/main.js            화면 상태, 버튼, 주소
src/pointer.js         전시장의 드래그, 확대, 누르기
src/stage.js           차 불러오기, 낮과 밤, 해상도, 그리기
src/studio.js          스튜디오 조명과 불빛
src/car.js             차 한 대의 재질, 문, 바퀴, 등, 차체 움직임
src/gauges.js          계기판 화면과 바늘
src/spots.js           차에 찍힌 점과 눌러 보는 특징
src/rig.js             전시장 카메라
src/cockpit.js         시승 조작, 시간과 기록, 작은 지도
src/drive.js           시승 물리와 따라가는 카메라
src/engine.js          기어와 회전수
src/sound.js           엔진, 모터, 타이어, 바람 소리
src/ghost.js           최고 기록을 따라 달리는 유령차
src/course.js          코스, 고깔, 타이어 자국
src/motion.js          스프링 같은 움직임 계산
src/debug.js           개발 서버에서만 쓰는 도구
src/cars.js            차마다 다른 이름, 출처, 크기, 색, 시점, 특징, 주행 성격
src/styles.css         글자와 버튼 배치
public/cars/           압축한 모델, 바닥 그림자, 옆모습
public/og.jpg          링크 미리보기 그림
tools/cars/adapt.sh    원본을 쇼룸 파일로 바꾸는 명령
tools/cars/adapt.py    문·바퀴 나누기, 로고 지우기, 재질, 그늘 굽기
tools/cars/slim.mjs    면과 그림 줄이기
tools/cars/<이름>.py   차마다 다른 고치는 방법
tools/cars/n74_cabin.py  N 비전 74의 실내
tools/cars/carkit.py   실내 부품을 만드는 공용 도구
tools/cars/bake.py     그늘과 바닥 그림자 굽기
```

## 모델 출처

| 차 | 원본과 만든 사람 | 라이선스 |
| --- | --- | --- |
| 포르쉐 911 터보 S | [Porsche 911 with interior](https://sketchfab.com/3d-models/porsche-911-with-interior-877b1bc1739f4a2bb65d62fd7ffd9f75), n.brizitskaya | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 포드 팰컨 GT | [Ford Falcon GT 1973](https://sketchfab.com/3d-models/ford-falcon-gt-1973-13d628c752db4ae0acb755e3ba927aa0), Tom Zimmermann | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 현대 N 비전 74 | [HYUNDAI CAR N74 (N Vision74)](https://sketchfab.com/3d-models/hyundai-car-n74-n-vision74-3666c797cf9c44089fbc5f791e65b033), MojoLeeDa | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 혼다 e | [FREE // Honda E (Detailed Interior) 2021](https://sketchfab.com/3d-models/free-honda-e-detailed-interior-2021-814cf3f8cfd64594b1c4f96e873c3cef), Alex Murias | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

네 대 모두 원본에서 로고와 글자를 지우고, 문과 바퀴를 움직일 수 있게 나누고, 재질과 크기를 바꾸고, 면과 그림을 줄였습니다. 팰컨은 붙어 있던 문을 잘라 냈고, N 비전 74는 실내를 새로 만들어 넣었습니다.

이 프로젝트는 어떤 자동차 회사와도 관련이 없습니다. 차 이름과 상표의 권리는 각 회사에 있고, 세부는 실제 차와 다를 수 있습니다.
