import { describe, expect, test } from "bun:test";
import {
  arcPath,
  hitTestSunburst,
  layoutSunburst,
  listChildrenForSide,
  segRadii,
  sunburstFreeRadii,
  sunburstGeometry,
  sunburstRadii,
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

  test("directory slice stays on its own ring", () => {
    const geo = sunburstGeometry(1000, 4);
    const ring = sunburstRadii(geo, 1);
    expect(ring.inner).toBe(geo.r0);
    expect(ring.outer).toBe(geo.r0 + geo.ring);
    const d = arcPath(geo, 1, 0, Math.PI);
    expect(d.includes(`A${ring.outer} ${ring.outer}`)).toBe(true);
    expect(d.includes(`A${geo.r0 + 4 * geo.ring}`)).toBe(false);
  });

  test("freeFullRings layout spans all rings and hit-tests outer radius", () => {
    const root: SunburstNode = {
      name: "root",
      path: "/",
      size: 20,
      isDir: true,
      children: [{ name: "a", path: "/a", size: 20, isDir: true }],
    };
    const geo = sunburstGeometry(1000, 4);
    const segs = layoutSunburst(root, geo, 4, 80);
    const free = segs.find((s) => s.kind === "free");
    expect(free).toBeTruthy();

    const full = sunburstFreeRadii(geo, 4);
    expect(full.inner).toBe(geo.r0);
    expect(full.outer).toBe(geo.r0 + 4 * geo.ring);

    const midAngle = ((free!.a0 + free!.a1) / 2);
    const outerR = full.outer - 2;
    const x = geo.cx + Math.sin(midAngle) * outerR;
    const y = geo.cy - Math.cos(midAngle) * outerR;

    // 默认命中只看第 1 环，外环点不中
    expect(hitTestSunburst(segs, geo, x, y)?.kind).not.toBe("free");
    // freeFullRings 后外环也能命中可用空间
    expect(hitTestSunburst(segs, geo, x, y, { freeFullRings: true })?.kind).toBe("free");
  });

  test("leaf sectors reach the outer rim so the disk stays round", () => {
    const root: SunburstNode = {
      name: "root",
      path: "/",
      size: 100,
      isDir: true,
      children: [
        {
          name: "a",
          path: "/a",
          size: 60,
          isDir: true,
          children: [{ name: "x", path: "/a/x", size: 60, isDir: false }],
        },
        { name: "b", path: "/b", size: 40, isDir: true },
      ],
    };
    const geo = sunburstGeometry(1000, 4);
    const segs = layoutSunburst(root, geo, 4, 0);
    const a = segs.find((s) => s.path === "/a");
    const b = segs.find((s) => s.path === "/b");
    const x = segs.find((s) => s.path === "/a/x");
    expect(a?.toRim).toBe(false);
    expect(b?.toRim).toBe(true);
    expect(x?.toRim).toBe(true);

    const rim = geo.r0 + 4 * geo.ring;
    expect(segRadii(geo, b!.depth, { toRim: true }).outer).toBe(rim);
    expect(segRadii(geo, a!.depth).outer).toBe(geo.r0 + geo.ring);

    const midB = (b!.a0 + b!.a1) / 2;
    const hitB = hitTestSunburst(
      segs,
      geo,
      geo.cx + Math.sin(midB) * (rim - 2),
      geo.cy - Math.cos(midB) * (rim - 2),
    );
    expect(hitB?.path).toBe("/b");

    const midA = (a!.a0 + a!.a1) / 2;
    const ring1 = (sunburstRadii(geo, 1).inner + sunburstRadii(geo, 1).outer) / 2;
    const hitA = hitTestSunburst(
      segs,
      geo,
      geo.cx + Math.sin(midA) * ring1,
      geo.cy - Math.cos(midA) * ring1,
    );
    expect(hitA?.path).toBe("/a");
  });

  test("zero freeBytes keeps used directories at full circle span", () => {
    const root: SunburstNode = {
      name: "root",
      path: "/",
      size: 100,
      isDir: true,
      children: [
        { name: "a", path: "/a", size: 60, isDir: true },
        { name: "b", path: "/b", size: 40, isDir: true },
      ],
    };
    const geo = sunburstGeometry(1000, 4);
    const segs = layoutSunburst(root, geo, 4, 0);
    expect(segs.some((s) => s.kind === "free")).toBe(false);
    const depth1 = segs.filter((s) => s.depth === 1 && s.kind === "node");
    const span = depth1.reduce((sum, s) => sum + (s.a1 - s.a0), 0);
    expect(span).toBeCloseTo(Math.PI * 2, 5);
  });

  test("explicit zero ignores freeBytes stored on the local root", () => {
    const root: SunburstNode = {
      name: "本机",
      path: "",
      size: 100,
      freeBytes: 80,
      isDir: true,
      children: [
        { name: "a", path: "/a", size: 60, isDir: true },
        { name: "b", path: "/b", size: 40, isDir: true },
      ],
    };
    const geo = sunburstGeometry(1000, 4);
    const off = layoutSunburst(root, geo, 4, 0);
    expect(off.some((s) => s.kind === "free")).toBe(false);
    const on = layoutSunburst(root, geo, 4, 80);
    const free = on.find((s) => s.kind === "free");
    expect(free).toBeTruthy();
    expect(free!.a1 - free!.a0).toBeCloseTo(Math.PI * 2 * (80 / 180), 5);
  });

  test("listChildrenForSide colors align with depth-1 sunburst slices when freeBytes > 0", () => {
    const root: SunburstNode = {
      name: "/",
      path: "/",
      size: 20,
      isDir: true,
      children: [
        { name: "root", path: "/root", size: 15, isDir: true },
        { name: "tmp", path: "/tmp", size: 5, isDir: true },
      ],
    };
    const geo = sunburstGeometry(1000, 4);
    const segs = layoutSunburst(root, geo, 4, 80);
    const side = listChildrenForSide(root, 80);
    for (const row of side) {
      const seg = segs.find((s) => s.path === row.path);
      expect(seg).toBeTruthy();
      expect(row.color).toBe(seg!.color);
    }
  });
});
