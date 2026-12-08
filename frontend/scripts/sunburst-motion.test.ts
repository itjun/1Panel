import { describe, expect, test } from "bun:test";
import { createSunburstMotion } from "../src/react/components/storage/sunburst-motion";
import type { SunburstSeg } from "../src/react/components/storage/sunburst-types";

function seg(partial: Partial<SunburstSeg> & Pick<SunburstSeg, "key" | "a0" | "a1">): SunburstSeg {
  return {
    name: partial.key,
    path: partial.key,
    size: 10,
    depth: 1,
    color: "rgb(10, 20, 30)",
    kind: "node",
    ...partial,
  };
}

describe("sunburst motion", () => {
  test("new slice starts inside the ring and eases toward the target angle", () => {
    const motion = createSunburstMotion();
    motion.setTarget([seg({ key: "/a", a0: 0, a1: 1 })]);
    const born = motion.step(0.016, false).drawn[0];
    expect(born.grow).toBeLessThan(0.2);
    expect(born.alpha).toBeLessThan(0.3);

    motion.setTarget([seg({ key: "/a", a0: 0.4, a1: 1.2, color: "rgb(200, 10, 10)" })]);
    const mid = motion.step(0.05, false).drawn[0];
    expect(mid.a0).toBeGreaterThan(0);
    expect(mid.a0).toBeLessThan(0.4);
    expect(mid.grow).toBeGreaterThan(born.grow);
  });

  test("a slice that disappears fades instead of vanishing", () => {
    const motion = createSunburstMotion();
    motion.setTarget([seg({ key: "/a", a0: 0, a1: 1 })]);
    motion.step(1, true);
    motion.setTarget([]);
    const fading = motion.step(0.05, false);
    expect(fading.drawn).toHaveLength(1);
    expect(fading.drawn[0].alpha).toBeLessThan(1);
    expect(fading.moving).toBe(true);
  });

  test("reduced motion snaps to the target", () => {
    const motion = createSunburstMotion();
    motion.setTarget([seg({ key: "/a", a0: 1, a1: 2 })]);
    const drawn = motion.step(0.016, true).drawn[0];
    expect(drawn.a0).toBe(1);
    expect(drawn.a1).toBe(2);
    expect(drawn.grow).toBe(1);
    expect(drawn.alpha).toBe(1);
  });
});
