// 차가 서 있는 길. 둘러볼 때는 배경이 되고, 달려 보기를 누르면 그 자리가 출발선이 된다.
import { City } from "./city.js";
import { Coast } from "./coast.js";
import { Dust } from "./dust.js";
import { smooth } from "./motion.js";
import { Pass } from "./pass.js";

const ROADS = { pass: Pass, dust: Dust, city: City, coast: Coast };

export class Site {
  constructor(stage, calm) {
    this.stage = stage;
    this.calm = calm;
    this.courses = {};
    this.course = null; // 지금 차의 길
  }

  // 그 차의 길. 받기 전에도 하늘과 바닥 색(place)은 알 수 있다
  of({ road }) {
    return (this.courses[road] ??= new ROADS[road](this.stage));
  }

  // 파일만 먼저 받아 둔다. 못 받으면 load가 다시 받는다
  fetch(spec) {
    const course = this.of(spec);
    if (!course.loading) course.bring().catch(() => {});
  }

  // 길을 받고 셰이더까지 만든다. 그사이 차가 바뀌지 않았으면 차 둘레부터 펼친다.
  async load(spec) {
    const course = this.of(spec);
    await course.load();
    await (course.ready ??= this.stage.prepare(course.root));
    course.done = true;
    if (course === this.course && !this.open) this.unfold(this.calm.matches ? 1 : 0);
  }

  // 남길 차의 길만 두고 나머지는 메모리에서 내린다.
  keep(specs) {
    for (const [road, course] of Object.entries(this.courses)) {
      if (specs.some((spec) => spec.road === road)) continue;
      delete this.courses[road];
      if (!course.loading) continue; // 받은 적이 없으면 내릴 것도 없다
      const done = () => {
        this.stage.release(course);
        course.glass?.target.dispose();
      };
      Promise.resolve(course.ready ?? course.loading).then(done, () => {});
    }
  }

  // 새 차를 그 차의 길에 세운다. 미리 받아 둔 길은 처음부터 다 펼쳐져 있다.
  show(spec) {
    const { stage } = this;
    const course = this.of(spec);
    if (course !== this.course) {
      if (this.course) stage.scene.remove(this.course.root);
      this.course = course;
    }
    course.wear(spec);
    course.rest();
    if (course.done) this.unfold(1);
    else this.settle(false);
  }

  unfold(level) {
    this.course.level = level;
    this.stage.scene.add(this.course.root);
    this.settle(true);
    this.stage.wake();
  }

  // 길이 있고 없고에 따라 달라지는 것: 보이는 거리와, 바닥에 비친 전조등을 누가 그리는지
  settle(open) {
    this.stage.reach(open ? 900 : 240);
    this.stage.car.setAloft(open);
  }

  get open() {
    return Boolean(this.course?.root.parent);
  }

  // 차와 카메라가 멈춰도 저 혼자 움직이는 것이 있는지
  get drifting() {
    return this.open && Boolean(this.course.drifting);
  }

  // 풍경이 화면을 다 덮었는지. 그 뒤로는 캔버스 뒤의 하늘이 필요 없다
  get covered() {
    return this.open && this.course.level >= 1;
  }

  // 전시하는 동안. 차는 출발선에 서 있다
  step(dt) {
    if (!this.open) return false;
    const { course, stage, calm } = this;
    const { x, z } = stage.car.root.position;
    return course.step(dt, { x, z, heading: 0, ahead: stage.car.vel.roll, across: 0, on: course.route.find(x, z), dark: smooth(stage.now.dark, 0.3, 1), calm: calm.matches });
  }
}
