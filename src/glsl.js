// 여러 화면이 같이 쓰는 셰이더 조각.

// 자리마다 다른 0~1의 값
export const HASH = "float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }";

// 꼭짓점이 이미 제자리에 있는 것
export const STILL_VERTEX = "varying vec3 world; void main() { world = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }";

// 불빛 둘레의 빛무리. 늘 카메라를 보고, 멀어지면 1m에 grow만큼 커져서 먼 불빛도 알아볼 수 있다
export const haloVertex = (grow) => `
  attribute vec3 spot; attribute vec2 trait; varying vec3 world; varying vec2 at; varying float kind;
  void main() {
    vec3 eye = cameraPosition - spot;
    vec3 side = normalize(vec3(eye.z, 0.0, -eye.x)), up = normalize(cross(normalize(eye), side));
    at = position.xy * 2.0;
    kind = trait.y;
    world = spot + normalize(eye) * 0.7 + (side * position.x + up * position.y) * trait.x * (1.0 + ${grow} * length(eye));
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }`;
