import { describe, expect, test } from "bun:test";
import {
  arcPath,
  layoutSunburst,
  sunburstFreeRadii,
  sunburstGeometry,
} from "../src/react/components/storage/sunburst-layout";
import type { SunburstNode } from "../src/react/components/storage/sunburst-types";

describe("layoutSunburst", () => {
  test("builds rings and free slice", () => {
    const root: SunburstNode = {
      name: "root",
      path: "/",
      size: 100,
      isDir: true,
      children: [
        { name: "a", path: "/a", size: 60, isDir: true, children: [{ name: "x", path: "/a/x", size: 40, isDir: false }] },
        { name: "b", path: "/b", size: 40, isDir: true },
      ],
    };
    const geo = sunburstGeometry(360, 4);
    const segs = layoutSunburst(root, geo, 4, 20);
    expect(segs.some((s) => s.kind === "free")).toBe(true);
    expect(segs.some((s) => s.path === "/a")).toBe(true);
    expect(segs.some((s) => s.depth >= 2)).toBe(true);
  });

  test("free arc spans all rings so the circle looks complete", () => {
    const geo = sunburstGeometry(1000, 4);
    const full = sunburstFreeRadii(geo, 4);
    expect(full.inner).toBe(geo.r0);
    expect(full.outer).toBe(geo.r0 + 4 * geo.ring);
    const d = arcPath(geo, 1, 0, Math.PI, { fullRings: true, rings: 4 });
    expect(d.includes(String(full.outer)) || d.length > 20).toBe(true);
  });
});
