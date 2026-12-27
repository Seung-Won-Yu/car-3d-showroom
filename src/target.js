// 화면 말고 다른 곳에 그려 둘 그림판. 화면에 그릴 때와 같은 색, 같은 셰이더로 그리게 한다.
import { LinearFilter, SRGBColorSpace, WebGLRenderTarget } from "three";

export function screenTarget(width, height, options) {
  const target = new WebGLRenderTarget(width, height, { minFilter: LinearFilter, magFilter: LinearFilter, colorSpace: SRGBColorSpace, internalFormat: "RGBA8", ...options });
  target.isXRRenderTarget = true; // three.js는 이 표시가 있어야 톤 매핑과 색 변환을 화면과 똑같이 한다
  return target;
}
