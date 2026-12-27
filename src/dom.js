// 화면 요소를 찾고 바꿀 때 같이 쓰는 함수.
export const $ = (selector) => document.querySelector(selector);

// 글자가 달라졌을 때만 쓴다. 매 프레임 불러도 화면을 다시 짜지 않는다
export const put = (node, text) => node.textContent === text || (node.textContent = text);

export const press = (button, on) => button.setAttribute("aria-pressed", String(on));

// 캔버스에 쓰는 글꼴. styles.css와 같다
export const FONT = 'Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Noto Sans KR", "Segoe UI", sans-serif';

// 손가락으로 쓰는 기기
export const handheld = window.matchMedia("(pointer: coarse)");
