# Car 3D Showroom

실제 차 네 대를 브라우저에서 돌려 보고, 문을 열고, 직접 몰아 보고, 친구와 기록을 겨루는 3D 쇼룸입니다. 설치할 것 없이 휴대폰과 PC에서 바로 열립니다.

**[쇼룸 열기](https://seung-won-yu.github.io/car-3d-showroom/)**

![단풍 든 산길에 포르쉐 911 터보 S를 세워 둔 첫 화면](docs/preview.jpg)

전시장이 따로 없습니다. 차는 처음부터 자기 길 위에 서 있고, "달려 보기"를 누르면 그 자리에서 바로 출발합니다.

| 보기 | 만들기 |
| --- | --- |
| [차 네 대와 네 길](#차-네-대와-네-길) | [끊기지 않게 한 방법](#끊기지-않게-한-방법) |
| [둘러보기](#둘러보기) | [로컬에서 열기](#로컬에서-열기) |
| [달려 보기](#달려-보기) | [고치고 추가하기](#고치고-추가하기) |
| [겨루고, 다시 보고, 남기기](#겨루고-다시-보고-남기기) | [모델 출처](#모델-출처) |

## 차 네 대와 네 길

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/pass.jpg" alt="단풍 든 산길을 달리는 포르쉐 911 터보 S"><br><b>포르쉐 911 터보 S</b><br>단풍 든 산길 776m. 출발선보다 35m 높은 곳까지 오릅니다. 세게 튀어 나가고 단단히 붙습니다.</td>
    <td width="50%" valign="top"><img src="docs/dust.jpg" alt="붉은 바위산 사이를 달리는 포드 팰컨 GT"><br><b>포드 팰컨 GT (1973)</b><br>해 질 녘 붉은 황무지 850m. 길 밖으로 나가면 흙먼지가 일고 느려집니다. 묵직하고 뒤가 잘 흐릅니다.</td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/city.jpg" alt="젖은 도심의 굽은 길을 도는 현대 N 비전 74"><br><b>현대 N 비전 74</b><br>비 갠 저녁의 도심 833m. 젖은 노면에 간판과 창이 비칩니다. 밟는 대로 나가고 뒤가 살짝 흐릅니다.</td>
    <td width="50%" valign="top"><img src="docs/coast.jpg" alt="등대가 보이는 방파제 옆을 달리는 혼다 e"><br><b>혼다 e</b><br>바닷가 마을 585m. 방파제를 따라가다 좁은 골목으로 14m 언덕을 오릅니다. 가볍고 작게 돕니다.</td>
  </tr>
</table>

공개된 정밀 모델을 받아 웹에서 끊기지 않게 고쳤습니다. N 비전 74는 받은 모델의 속이 비어 있어서 공개된 실내 사진을 보고 실내를 새로 만들었습니다. 네 길은 모두 지어낸 곳입니다. 달리는 느낌도 성격이 드러나도록 정한 값이라 실제 성능과 다릅니다.

## 둘러보기

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/cabin.jpg" alt="황무지가 내다보이는 포드 팰컨 GT의 운전석"></td>
    <td width="50%" valign="top"><img src="docs/spot.jpg" alt="밤에 현대 N 비전 74의 픽셀 전조등을 가까이 본 화면"></td>
  </tr>
</table>

- **돌리기**: 드래그로 돌리고, 마우스 휠이나 두 손가락으로 확대합니다. 외관, 실내, 휠 시점은 움직이는 중에도 바꿀 수 있습니다.
- **누르기**: 문을 누르면 열리고, 바퀴를 누르면 다가가고, 전조등을 누르면 밤이 됩니다. 차에 찍힌 점 열다섯 곳은 그 차만의 특징을 한 문장으로 알려 줍니다.
- **색**: 차마다 다섯 가지 색을 입힐 수 있습니다.
- **공유**: 보고 있는 차와 색, 시점이 주소에 담깁니다. `#n74/white/interior`가 붙은 주소를 보내면 받은 사람도 같은 화면에서 시작합니다.

## 달려 보기

멈춘 자리에서 출발해 게이트 여덟 개를 차례로 지나 한 바퀴를 돕니다. 고깔을 치면 1초, 게이트를 지나치면 3초가 더해집니다. 고른 상대가 푸른 유령차가 되어 함께 달립니다.

![밤의 도심에서 푸른 유령차를 쫓는 현대 N 비전 74](docs/drive.jpg)

| 조작 | 키보드 | 휴대폰 |
| --- | --- | --- |
| 가속 | ↑ 또는 W | 오른쪽 버튼 |
| 멈춤, 서 있으면 후진 | ↓ 또는 S | 오른쪽 버튼 |
| 방향 | ← → 또는 A D | 왼쪽 손잡이 |
| 손브레이크(뒤가 미끄러짐) | 스페이스 | 드리프트 버튼 |
| 운전석, 소리, 처음부터, 나가기 | C, M, R, Esc | 위쪽 버튼 |

오르막에서는 속도가 덜 붙고 내리막에서는 더 붙습니다. 난간이나 담에 부딪히면 튕겨 나옵니다. 운전석에 앉으면 계기판과 핸들이 달리는 대로 움직이고 거울에 지나온 길이 비칩니다. 소리는 녹음이 아니라 코드로 만들었습니다.

## 겨루고, 다시 보고, 남기기

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/rank.jpg" alt="한 바퀴를 마친 911 터보 S와 친구들의 순위"><br><b>순위</b><br>친구의 기록과 연습 차 세 대가 한 표에 모입니다. 이름을 누르면 그 기록과 함께 달립니다.</td>
    <td width="50%" valign="top"><img src="docs/replay.jpg" alt="젖은 도심에서 유령차를 쫓는 N 비전 74를 길가에서 다시 보는 화면"><br><b>다시 보기</b><br>길가와 앞, 바퀴 옆, 하늘에서 찍은 중계처럼 한 바퀴를 다시 봅니다. 느리게 보거나 운전석으로 옮길 수도 있습니다.</td>
  </tr>
</table>

- **겨루기 링크**: "내 기록 보내기"를 누르면 한 바퀴의 움직임이 통째로 담긴 주소가 나옵니다. 받은 사람이 열면 내 유령차와 바로 겨룹니다. 서버가 없어서 순위표에는 링크로 주고받은 기록만 오릅니다.
- **사진**: 렌즈, 흐림, 속도감을 고르고 초점 맞출 곳을 눌러 찍습니다. 달리던 순간에 멈춰 찍으면 바퀴와 길이 흐릅니다.
- **영상**: 다시 보기를 mp4로 저장합니다. 세로, 정사각형, 가로 가운데 고르고, 볼만한 장면만 이은 약 19초짜리나 한 바퀴 전체로 만듭니다.

![달리는 현대 N 비전 74를 쇼룸의 사진 기능으로 찍은 사진](docs/photo.jpg)

위 사진은 쇼룸에서 찍은 그대로입니다. 기록은 그 브라우저에만 저장하고, 사진과 영상도 기기 안에서 만들어 어디에도 보내지 않습니다.

## 끊기지 않게 한 방법

처음에는 Sketchfab 뷰어를 iframe으로 넣은 페이지였습니다. 지금은 압축한 모델을 Three.js로 직접 그립니다. 두 화면을 M4 Pro Mac의 Chrome에서 같은 순서로 쟀습니다.

| 항목 | 예전 | 지금 |
| --- | --- | --- |
| 첫 화면까지 받는 용량 | 30.8 MB | 4.3 MB(차와 길) |
| 자동 회전 속도 | 2.3초마다 0~41.6°/초로 요동 | 15.5°/초로 일정 |
| 그리는 해상도(360×780, 3배 화면) | 541×1170 | 1080×2340 |
| 회전·드래그·시점 전환·차 바꾸기 | 60fps(차 바꾸기 없음) | 60fps |

- **모델**: 원본 네 개를 합쳐 364 MB이던 것을 18 MB로 줄였습니다. 밖에서도 실내에서도 보이지 않는 면을 버리고, 그림은 화면에 보이는 크기에 맞췄습니다.
- **받기**: 고른 차와 그 차의 길(0.9~2.0 MB)만 먼저 받습니다. 차가 먼저 뜨고, 길은 준비되는 대로 차 둘레부터 펼쳐집니다. 옆 차 두 대는 브라우저가 한가할 때 받아 둡니다.
- **그리기**: 움직이는 것이 없으면 그리기를 멈춥니다. 파도가 이는 바닷가만 초당 30장으로 계속 그립니다. 느린 기기에서는 움직이는 동안만 해상도를 낮춥니다.
- **메모리**: 휴대폰에서는 지금 차와 바로 옆 차만 남기고, 먼 차와 그 길은 메모리에서 내립니다.

<details>
<summary><b>길, 물리, 사진과 영상은 이렇게 만듭니다</b></summary>

- **준비**: 압축은 다른 스레드에서 풀고, 차 조립은 여러 프레임에 나눠 합니다. 다음 차의 조명은 화면이 어두워지는 동안 만듭니다.
- **길**: 산길의 나무와 풀 4,243포기는 그림 한 장을 나눠 쓰고 한 번에 그립니다. 햇빛과 그늘은 미리 구워 두었습니다. 젖은 노면과 바다에 비치는 모습은 가로세로 30% 크기로 따로 그리고, 거울 속 길은 실내에서 거울이 보일 때만 그립니다.
- **물리**: 화면 주사율과 상관없이 1초에 120번 계산해서 어느 화면에서나 똑같이 달립니다.
- **사진**: 렌즈 위의 서로 다른 자리와 셔터가 열린 동안의 서로 다른 순간을 320장(휴대폰은 144장) 그려 겹칩니다. 그래서 흐림이 번짐 효과가 아니라 실제 렌즈처럼 거리에 따라 달라집니다.
- **영상**: 화면을 녹화하지 않고 한 장씩 그려 압축합니다. 느린 기기에서도 PC는 60fps, 휴대폰은 30fps로 고른 1080p 영상이 나오고, 1080p를 압축하지 못하는 기기에서는 720p로 만듭니다.

</details>

## 로컬에서 열기

Node.js 20.19 이상(22 버전은 22.12 이상)이 필요합니다.

```bash
npm install
npm run dev
```

브라우저에서 `http://localhost:5173`을 엽니다. `npm run build`는 배포 파일을 `dist/`에 만듭니다. `main` 브랜치에 푸시하면 GitHub Actions가 빌드해서 GitHub Pages에 배포합니다.

## 고치고 추가하기

화면은 Vanilla JavaScript와 Three.js로 그리고, 차와 길은 Blender 스크립트로 만들고, Vite로 묶습니다. 아래에서 `<car>`는 `turbo`, `falcon`, `n74`, `hondae`이고 `<road>`는 `pass`(산길), `dust`(황무지), `city`(도심), `coast`(바닷가)입니다.

<details>
<summary><b>차 고치고 추가하기</b></summary>

원본을 어떻게 고치는지는 차마다 `tools/cars/<car>.py`에 적혀 있습니다. 받은 원본은 저장소에 없으니 [모델 출처](#모델-출처)에서 glb 파일을 받은 뒤 실행합니다. Blender 5.1 이상과 Metal을 지원하는 Mac이 필요합니다.

```bash
tools/cars/adapt.sh falcon ~/Downloads/ford_falcon_gt_1973.glb
```

고치기, 그늘 굽기, 압축을 거쳐 `public/cars/falcon/`의 파일이 바뀝니다. 새 차는 이 순서로 넣습니다.

1. `tools/cars/`에서 비슷한 차의 스크립트를 복사해 고칩니다. 문이 차체와 한 덩어리면 `falcon.py`, 따로 떨어져 있으면 `n74.py`가 가깝습니다.
2. `tools/cars/adapt.sh <car> <원본.glb>`로 파일을 만듭니다.
3. `src/cars.js`에 차를 적습니다. 항목은 이미 있는 차를 따라 하면 되고, 목록 맨 앞의 차가 처음 뜹니다. 움직이는 계기판은 `src/gauges.js`에 더합니다. 서 있고 달릴 길은 `road`에, 처음 보이는 각도는 `views`의 첫 값에 적습니다.
4. `npm run dev`로 연 화면에서 그 차를 고르고 콘솔에서 `showroomDebug.side()`를 부릅니다. 내려받은 옆모습을 `public/cars/<car>/side.webp`로 저장하면 차 고르는 줄에 나옵니다.
5. 링크 미리보기를 바꾸려면 보여 줄 차를 고르고 `showroomDebug.poster()`를 부른 뒤, 내려받은 그림을 `public/og.jpg`로 저장합니다. `poster({ az: 40, far: 11 })`처럼 각도와 거리를 정할 수 있습니다.

</details>

<details>
<summary><b>길 고치고 추가하기</b></summary>

길의 모양은 `src/route.js`에 적힌 점들이 정합니다. 점을 옮긴 뒤 아래 명령을 실행하면 길에 맞춰 땅, 그늘, 나무와 길가의 물건을 다시 만듭니다. 나무 그림까지 새로 만들려면 끝에 `trees`를 붙입니다. 내려받을 파일은 없고 Blender 5.1 이상이 필요합니다.

```bash
tools/places/land.sh coast
```

출발선은 차를 세워 두고 둘러보는 자리이기도 합니다. 카메라가 도는 자리에는 차를 가릴 만큼 높은 것을 두지 않습니다. 산길은 갓길을 넓히고(`BAY`), 도심은 가로등과 가로수를 비우고(`STAND`), 바닷가는 집을 뒤로 물렸습니다.

길이나 차의 `drive` 값을 고치면 연습 차의 기록도 다시 만듭니다. "달려 보기"를 누른 뒤 콘솔에서 `showroomDebug.pace()`를 부르고, 나온 것을 `src/pacers.js`에 넣습니다.

길을 새로 더할 때는 `src/route.js`에 점을, `tools/places/<road>.py`에 땅과 물건을, `src/<road>.js`에 재질과 하늘을 적습니다. 그런 다음 `src/site.js`의 `ROADS`와, 차가 받을 빛을 적는 `src/studio.js`의 `DAY`에 이름을 올립니다.

</details>

<details>
<summary><b>파일 구성</b></summary>

```text
index.html               화면 구조
src/
  main.js                화면 상태, 버튼, 주소
  styles.css             글자와 버튼 배치
  cars.js                차마다 다른 값: 이름, 출처, 색, 빛, 시점, 특징, 주행 성격

  stage.js               차 불러오기, 낮과 밤, 해상도, 그리기
  site.js                차가 서 있는 길 받기, 펼치기, 바꾸기
  studio.js              길마다 다른 빛과 차의 불빛
  car.js                 재질, 문, 바퀴, 등, 차체 움직임
  gauges.js              계기판 화면과 바늘
  mirror.js              거울과 거울에 비치는 길
  spots.js               눌러 보는 특징
  rig.js                 둘러보는 카메라
  pointer.js             드래그, 확대, 누르기
  motion.js              스프링 같은 움직임 계산
  dom.js                 화면 요소를 찾고 바꾸는 함수

  cockpit.js             시승 조작, 시간과 기록, 작은 지도
  drive.js               시승 물리와 따라가는 카메라
  engine.js              기어와 회전수
  sound.js               엔진, 모터, 타이어, 바람 소리
  lap.js                 한 바퀴의 움직임을 짧은 글자로 줄이고 펴기
  records.js             내 기록과 친구 기록
  autopilot.js           스스로 길을 따라가는 운전
  pacers.js              연습 차 세 대의 기록
  board.js               순위표와 겨루기 링크
  route.js               길의 모양과 높이, 길 위의 위치 찾기
  course.js              모든 길에 함께 쓰는 게이트, 고깔, 타이어 자국
  land.js                네 길의 바탕: 땅과 나무 읽기, 안개와 빛
  pass.js                산길
  dust.js                황무지
  city.js                도심
  coast.js               바닷가
  glsl.js                여러 길이 같이 쓰는 셰이더 조각
  glass.js               젖은 노면과 바다에 비치는 모습
  plume.js               흙먼지
  ghost.js               유령차

  replay.js              다시 보기
  shots.js               중계 카메라가 설 자리와 순서
  player.js              다시 보기 화면
  lens.js                여러 장을 겹쳐 렌즈처럼 흐리기
  target.js              화면 대신 그려 두는 그림판(거울, 비친 모습, 사진)
  photo.js               사진 화면
  film.js                영상 만들기
  mp4.js                 그림과 소리를 mp4로 묶기
  finder.js              사진과 영상이 같이 쓰는 틀과 저장

  debug.js               개발 서버에서만 쓰는 도구

public/cars/<car>/       압축한 모델, 바닥 그림자, 옆모습
public/places/<road>/    땅과 물건, 그늘, 나무 그림과 심은 자리
public/og.jpg            링크 미리보기 그림

tools/cars/
  adapt.sh               원본을 쇼룸 파일로 바꾸는 명령
  adapt.py               문·바퀴 나누기, 로고 지우기, 재질, 그늘 굽기
  bake.py                바닥 그림자 굽기
  slim.mjs               면과 그림 줄이기
  <car>.py               차마다 다른 고치는 방법
  n74_cabin.py           N 비전 74의 실내
  carkit.py              실내 부품을 만드는 도형

tools/places/
  land.sh                길 하나를 다시 만드는 명령
  <road>.py              길마다 다른 땅과 길가의 물건
  ground.py              함께 쓰는 땅 만들기, 햇빛과 그늘 굽기, 나무 심기
  solid.py               길가의 물건을 만드는 도형
  trees.py               나무와 풀 그림
```

</details>

## 모델 출처

| 차 | 원본과 만든 사람 | 라이선스 |
| --- | --- | --- |
| 포르쉐 911 터보 S | [Porsche 911 with interior](https://sketchfab.com/3d-models/porsche-911-with-interior-877b1bc1739f4a2bb65d62fd7ffd9f75), n.brizitskaya | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 포드 팰컨 GT | [Ford Falcon GT 1973](https://sketchfab.com/3d-models/ford-falcon-gt-1973-13d628c752db4ae0acb755e3ba927aa0), Tom Zimmermann | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 현대 N 비전 74 | [HYUNDAI CAR N74 (N Vision74)](https://sketchfab.com/3d-models/hyundai-car-n74-n-vision74-3666c797cf9c44089fbc5f791e65b033), MojoLeeDa | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 혼다 e | [FREE // Honda E (Detailed Interior) 2021](https://sketchfab.com/3d-models/free-honda-e-detailed-interior-2021-814cf3f8cfd64594b1c4f96e873c3cef), Alex Murias | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

네 대 모두 원본에서 로고와 글자를 지우고, 문과 바퀴를 움직일 수 있게 나누고, 재질과 크기를 바꾸고, 면과 그림을 줄였습니다. 팰컨은 붙어 있던 문을 잘라 냈고, N 비전 74는 실내를 새로 만들어 넣었습니다.

이 프로젝트는 어떤 자동차 회사와도 관련이 없습니다. 차 이름과 상표의 권리는 각 회사에 있고, 세부는 실제 차와 다를 수 있습니다.
