import { expect, test } from "bun:test";
import {
  firstPaintLineCount,
  measureFirstPaintBodies,
  plainLineBodies,
} from "../src/utils/codeLineBodies";
import { plainCodeLines } from "../src/utils/plainCode";

function makeTs(lines: number, cols = 80): string {
  const row = `const x = 1; // ${"a".repeat(Math.max(0, cols - 20))}\n`;
  return row.repeat(lines);
}

test("plainCodeLines marks hash comments", () => {
  const bodies = plainCodeLines("a\nb\n# c");
  expect(bodies.length).toBe(3);
  expect(bodies[0]).toContain("a");
  expect(bodies[2]).toContain("raw-comment");
});

test("first-paint path is ≫10× faster than full highlight for 5000 lines", () => {
  const text = makeTs(5000);
  const visible = firstPaintLineCount(480, 14 * 1.55, 20);
  const sample = measureFirstPaintBodies(text, "bench.ts", visible);
  expect(sample.plainBodies).toBeGreaterThan(0);
  expect(sample.fullBodies).toBeGreaterThanOrEqual(5000);
  expect(sample.fullHighlightMs).toBeGreaterThan(sample.plainMs * 10);
  expect(sample.plainMs).toBeLessThan(50);
});

test("plainLineBodies length matches lines", () => {
  const text = makeTs(100);
  expect(plainLineBodies(text).length).toBeGreaterThanOrEqual(100);
});
