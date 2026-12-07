import { describe, expect, test } from "bun:test";
import {
  findSunburstNode,
  graftSunburstNode,
  sunburstChildDepth,
  sunburstCrumbsFromTree,
} from "../src/react/components/storage/sunburst-tree";
import type { SunburstNode } from "../src/react/components/storage/sunburst-types";

const sample: SunburstNode = {
  name: "本机",
  path: "",
  size: 100,
  isDir: true,
  children: [
    {
      name: "Users",
      path: "/Users",
      size: 80,
      isDir: true,
      children: [{ name: "a", path: "/Users/a", size: 50, isDir: true }],
    },
  ],
};

describe("sunburst-tree", () => {
  test("find / graft / depth / crumbs", () => {
    expect(findSunburstNode(sample, "/Users")?.name).toBe("Users");
    expect(sunburstChildDepth(sample)).toBe(2);

    const grafted = graftSunburstNode(sample, "/Users/a", {
      name: "~",
      path: "/Users/a",
      size: 50,
      isDir: true,
      children: [{ name: "Lib", path: "/Users/a/Lib", size: 40, isDir: true }],
    });
    expect(findSunburstNode(grafted, "/Users/a")?.name).toBe("~");
    expect(findSunburstNode(grafted, "/Users/a/Lib")?.size).toBe(40);
    expect(sunburstChildDepth(findSunburstNode(grafted, "/Users/a")!)).toBe(1);

    const crumbs = sunburstCrumbsFromTree(grafted, "/Users/a/Lib");
    expect(crumbs.map((c) => c.name)).toEqual(["本机", "Users", "~", "Lib"]);
  });
});
