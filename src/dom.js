// 화면 요소를 찾고 바꿀 때 같이 쓰는 함수.
export const $ = (selector) => document.querySelector(selector);

// 글자가 달라졌을 때만 쓴다. 매 프레임 불러도 화면을 다시 짜지 않는다
export const put = (node, text) => node.textContent === text || (node.textContent = text);

// data-key. 매 프레임 부르는 곳에서 쓰므로 달라졌을 때만 바꾼다
export const flag = (node, key, value) => {
  if (node.dataset[key] !== String(value)) node.dataset[key] = String(value);
};

export const press = (button, on) => button.setAttribute("aria-pressed", String(on));

// 캔버스에 쓰는 글꼴. styles.css와 같다
export const FONT = 'Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Segoe UI", sans-serif';

// 손가락으로 쓰는 기기
export const handheld = window.matchMedia("(pointer: coarse)");
