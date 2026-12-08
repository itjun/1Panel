import { beforeEach, describe, expect, test } from "bun:test";
import {
  hostMotion,
  motionStrip,
  pushHostMotion,
  resetHostMotion,
  stabilizeMotionOrder,
} from "../src/utils/hostMotion";

const minute = 60_000;

beforeEach(() => resetHostMotion());

function pushCpu(host: string, points: readonly (readonly [number, number])[]) {
  for (const [at, cpu] of points) pushHostMotion(host, { at: at * minute, cpu });
}

describe("主机变化这句话", () => {
  test("不足一分钟只说还在看，不进顶部", () => {
    pushCpu("web", [[0, 10], [0.5, 40]]);
    const motion = hostMotion("web", 0.5 * minute);
    expect(motion.sentence).toBe("正在看它怎么变");
    expect(motion.isStrip).toBe(false);
    expect(motion.score).toBe(0);
  });

  test("变化不到 3 个点算平稳", () => {
    pushCpu("web", [[0, 40], [10, 41.2]]);
    const motion = hostMotion("web", 10 * minute);
    expect(motion.sentence).toBe("过去 10 分钟几乎没动");
    expect(motion.isStrip).toBe(false);
    expect(motion.score).toBe(0);
    expect(motion.tone).toBe("muted");
  });

  test("还在涨并且靠近危险档时进顶部", () => {
    pushCpu("web", [[0, 61.4], [8, 70], [10, 79.2]]);
    const motion = hostMotion("web", 10 * minute);
    expect(motion.sentence).toBe("CPU 10 分钟从 61% 到 79%，还在涨");
    expect(motion.isStrip).toBe(true);
    expect(motion.tone).toBe("warn");
    expect(motion.metric).toBe("cpu");
    expect(motion.score).toBeGreaterThan(1000);
  });

  test("涨幅不大且远离危险档时只写在卡片上", () => {
    pushCpu("web", [[0, 20], [8, 23], [10, 25]]);
    const motion = hostMotion("web", 10 * minute);
    expect(motion.sentence).toBe("CPU 10 分钟从 20% 到 25%，还在涨");
    expect(motion.isStrip).toBe(false);
    expect(motion.tone).toBe("ink");
  });

  test("到了 70% 附近还在往上，小涨也进顶部", () => {
    pushCpu("web", [[0, 68], [8, 70], [10, 72]]);
    const motion = hostMotion("web", 10 * minute);
    expect(motion.isStrip).toBe(true);
    expect(motion.sentence).toBe("CPU 10 分钟从 68% 到 72%，还在涨");
    expect(motion.tone).toBe("warn");
  });

  test("四舍五入后的百分点没变，就不改这句话", () => {
    pushCpu("web", [[0, 61.4], [8, 70], [10, 79.2]]);
    const first = hostMotion("web", 10 * minute);
    pushHostMotion("web", { at: 10 * minute + 5000, cpu: 79.4 });
    const second = hostMotion("web", 10 * minute + 5000);
    expect(second.sentence).toBe(first.sentence);
    pushHostMotion("web", { at: 11 * minute, cpu: 80.6 });
    const third = hostMotion("web", 11 * minute);
    expect(third.sentence).not.toBe(first.sentence);
    expect(third.sentence).toContain("81%");
  });

  test("明显回落进顶部，斜率平了就退出", () => {
    pushCpu("db", [[0, 88], [8, 60], [10, 50]]);
    const falling = hostMotion("db", 10 * minute);
    expect(falling.isStrip).toBe(true);
    expect(falling.sentence).toBe("CPU 从 88% 回到 50%，还在掉");
    expect(falling.tone).toBe("ink");
    expect(falling.score).toBeGreaterThanOrEqual(200);
    expect(falling.score).toBeLessThan(500);

    pushCpu("db", [[12, 41], [14, 41]]);
    const settled = hostMotion("db", 14 * minute);
    expect(settled.isStrip).toBe(false);
    expect(settled.sentence).toBe("CPU 从 88% 回到 41%");
  });

  test("只动磁盘时说磁盘", () => {
    pushHostMotion("disk", { at: 0, cpu: 10, disk: 20 });
    pushHostMotion("disk", { at: 8 * minute, cpu: 10, disk: 32 });
    pushHostMotion("disk", { at: 10 * minute, cpu: 11, disk: 44 });
    const motion = hostMotion("disk", 10 * minute);
    expect(motion.metric).toBe("disk");
    expect(motion.sentence).toBe("磁盘 10 分钟从 20% 到 44%，还在涨");
    expect(motion.isStrip).toBe(true);
  });

  test("同一采样时刻不另起一点，后到的磁盘补进原记录", () => {
    pushHostMotion("disk", { at: 0, cpu: 10 });
    pushHostMotion("disk", { at: 0, disk: 20 });
    pushHostMotion("disk", { at: 8 * minute, cpu: 10, disk: 30 });
    pushHostMotion("disk", { at: 10 * minute, cpu: 10, disk: 40 });
    const motion = hostMotion("disk", 10 * minute);
    expect(motion.metric).toBe("disk");
    expect(motion.sentence).toContain("从 20% 到 40%");
  });
});

describe("顶部顺序", () => {
  test("分差不大保持原位，拉开了才往上换", () => {
    const ranked = [
      { name: "a", score: 100 },
      { name: "b", score: 110 },
    ];
    expect(stabilizeMotionOrder(["a", "b"], ranked)).toEqual(["a", "b"]);
    expect(stabilizeMotionOrder(["a", "b"], [
      { name: "a", score: 100 },
      { name: "b", score: 130 },
    ])).toEqual(["b", "a"]);
  });

  test("新出现的主机按分插进去", () => {
    expect(stabilizeMotionOrder(["a"], [
      { name: "a", score: 100 },
      { name: "c", score: 400 },
    ])).toEqual(["c", "a"]);
  });

  test("顶部最多 5 台；都平稳时才说读数平稳", () => {
    for (let i = 0; i < 6; i++) {
      pushCpu(`h${i}`, [[0, 20], [8, 40 + i], [10, 50 + i * 3]]);
    }
    const strip = motionStrip(["h0", "h1", "h2", "h3", "h4", "h5"], 10 * minute, []);
    expect(strip.rows).toHaveLength(5);
    expect(strip.rows[0]?.name).toBe("h5");
    expect(strip.isCalm).toBe(false);

    resetHostMotion();
    pushCpu("quiet", [[0, 20], [10, 21]]);
    const calm = motionStrip(["quiet"], 10 * minute, []);
    expect(calm.rows).toHaveLength(0);
    expect(calm.isCalm).toBe(true);

    resetHostMotion();
    pushCpu("early", [[0, 20]]);
    const pending = motionStrip(["early"], 0, []);
    expect(pending.isCalm).toBe(false);
    expect(pending.rows).toHaveLength(0);
  });
});
