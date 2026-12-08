import { describe, expect, test } from "bun:test";
import { createTreemapMotion } from "../src/react/components/storage/treemap-motion";
import type { TreemapTile } from "../src/react/components/storage/treemap-layout";

function tile(key: string, x: number, y: number, w: number, h: number): TreemapTile {
  return {
    key,
    name: key,
    path: key,
    size: 10,
    x,
    y,
    w,
    h,
    depth: 1,
    color: "rgb(40, 80, 160)",
    kind: "node",
    isNested: false,
  };
}

describe("treemap motion", () => {
  test("a new tile starts small and faded, then approaches its rect", () => {
    const motion = createTreemapMotion();
    motion.setTarget([tile("a", 0, 0, 100, 80)]);
    const born = motion.step(1 / 60, null, false).drawn[0];
    expect(born.w).toBeLessThan(80);
    expect(born.alpha).toBeLessThan(0.3);
    let drawn = born;
    for (let i = 0; i < 20; i++) drawn = motion.step(1 / 30, null, false).drawn[0];
    expect(drawn.w).toBeGreaterThan(90);
    expect(drawn.alpha).toBeGreaterThan(0.9);
  });

  test("reduced motion snaps to the target", () => {
    const motion = createTreemapMotion();
    motion.setTarget([tile("a", 10, 20, 100, 40)]);
    const drawn = motion.step(1 / 60, null, true).drawn[0];
    expect(drawn.x).toBe(10);
    expect(drawn.y).toBe(20);
    expect(drawn.w).toBe(100);
    expect(drawn.alpha).toBe(1);
  });
});
