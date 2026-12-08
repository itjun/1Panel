import { describe, expect, test } from "bun:test";
import { formatScanCount, scanPillLabel } from "../src/react/components/storage/scan-pill";

describe("scanPillLabel", () => {
  test("matches the scanning badge", () => {
    expect(formatScanCount(321_000)).toBe("321k");
    expect(formatScanCount(2_730_000)).toBe("2.73M");
    expect(scanPillLabel({ percent: 42, files: 321_000, bytes: 146_000_000_000 })).toBe(
      "正在扫描 · 42% · 321k 个文件 · 146 GB",
    );
  });

  test("drops missing progress", () => {
    expect(scanPillLabel({})).toBe("正在扫描");
    expect(scanPillLabel({ files: 12, bytes: 0 })).toBe("正在扫描 · 12 个文件");
  });
});
