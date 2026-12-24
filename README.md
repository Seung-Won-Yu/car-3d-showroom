# Car 3D Showroom

브라우저에서 차 네 대를 돌려 보고, 문을 열고, 운전석에 앉아 볼 수 있는 3D 쇼룸입니다. 콘셉트카 한 대는 공개 모델을 고쳐 썼고, 나머지 세 대(쿠페, 세단, 핫로드)는 Blender 스크립트로 직접 모델링했습니다.

**[Live Demo](https://seung-won-yu.github.io/car-3d-showroom/)** · **Vanilla JavaScript** · **Three.js** · **Blender** · **Vite**

![핫로드를 보여 주는 쇼룸 화면](docs/preview.png)

## 할 수 있는 일

- 차 네 대를 바꿔 보고, 차마다 다섯 가지 색을 입힙니다.
- 외관, 실내, 휠 시점을 오갑니다. 움직이는 중에 다른 시점을 눌러도 바로 따라갑니다.
- 문을 버튼이나 클릭으로 여닫습니다.
- 드래그로 돌리고, 휠이나 두 손가락으로 확대합니다. 실내에서는 드래그로 둘러봅니다.
- 자동 회전을 켜면 일정한 속도로 돕니다.

## 성능

예전에는 Sketchfab 뷰어를 iframe으로 넣었습니다. 지금은 모델을 압축해 저장소에서 직접 내보내고 Three.js로 그립니다. 아래는 M4 Pro Mac의 Chrome에서 같은 순서로 잰 값입니다.

| 항목 | 예전 | 지금 |
| --- | --- | --- |
| 첫 차까지 받는 용량 | 30.8 MB | 약 3 MB |
| 자동 회전 속도 | 2.3초마다 0~41.6°/초로 요동 | 15.5°/초로 일정 |
| 그리는 해상도(360×780, 3배 화면) | 541×1170 | 1080×2340 |
| 회전·드래그·시점 전환 | 60fps | 60fps |
| 고를 수 있는 차 | 1대 | 4대 |

- 고른 차만 먼저 받고, 나머지는 브라우저가 한가할 때 받습니다.
- 움직임이 없으면 그리기를 멈춥니다.
- 느린 기기에서는 움직이는 동안만 해상도를 낮추고, 멈추면 원래 해상도로 다시 그립니다.
- 조명은 이미지 파일 없이 코드로 만들고, 차의 그늘과 바닥 그림자는 미리 구워 둡니다.

## 로컬 실행

Node.js가 설치된 환경에서 다음 명령을 실행합니다. 기본 포트는 `5173`입니다.

```bash
npm install
npm run dev
```

`npm run build`는 정적 배포 파일을 `dist/`에 만듭니다. `main` 브랜치에 푸시하면 GitHub Actions가 빌드해 GitHub Pages에 배포합니다.

## 차 다시 만들기

직접 모델링한 차는 `tools/cars/`의 스크립트가 원본입니다. 치수나 부품을 고친 뒤 아래 명령을 실행하면 모델링, 그늘 굽기, 압축을 거쳐 `public/cars/`의 파일이 바뀝니다. Blender 5.1 이상과 Metal을 지원하는 Mac이 필요합니다.

```bash
tools/cars/build.sh sedan
```

## 프로젝트 구성

```text
index.html           화면 구조
src/main.js          버튼, 드래그, 키보드 입력
src/stage.js         조명, 재질, 차 불러오기와 그리기
src/rig.js           카메라 움직임
src/cars.js          차마다 다른 이름, 색, 시점
public/cars/         압축한 모델과 그늘 이미지
tools/cars/          직접 만든 차의 모델링 스크립트
```

## 모델 출처

| 차 | 만든 사람 | 라이선스 |
| --- | --- | --- |
| 콘셉트카 | [Car Concept](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept), Eric Chadwick | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 쿠페, 세단, 핫로드 | 이 저장소에서 직접 제작 | |

콘셉트카는 원본에서 로고를 지우고, 부품을 합치고, 색과 유리 재질을 바꾸고, 크기를 줄여 압축했습니다. 직접 만든 세 대는 시대별 분위기만 참고한 새 디자인이며 실제 자동차 회사나 차종과 관련이 없습니다.
