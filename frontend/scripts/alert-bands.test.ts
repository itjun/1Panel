import { describe, expect, test } from "bun:test";
import {
  BUILTIN_ALERT_BANDS,
  bindAlertBandsSettings,
  normalizeAlertBands,
  resolveAlertBands,
} from "../src/utils/alert-bands";

describe("alert-bands", () => {
  test("内置默认 85/95 与 10GB/5GB", () => {
    expect(BUILTIN_ALERT_BANDS).toEqual({
      warn: 85,
      danger: 95,
      warnGb: 10,
      dangerGb: 5,
    });
  });

  test("非法 warn≥danger 回落内置", () => {
    expect(normalizeAlertBands({ warn: 90, danger: 80 })).toEqual(BUILTIN_ALERT_BANDS);
  });

  test("主机覆盖优先于全局", () => {
    bindAlertBandsSettings(() => ({
      alertWarnPercent: 80,
      alertDangerPercent: 90,
      alertDiskAvailWarnGb: 12,
      alertDiskAvailDangerGb: 6,
      hostResourceAlertBands: {
        alpha: { warn: 70, danger: 88, diskAvailWarnGb: 15, diskAvailDangerGb: 7 },
      },
    }));
    expect(resolveAlertBands()).toMatchObject({ warn: 80, danger: 90, warnGb: 12, dangerGb: 6 });
    expect(resolveAlertBands("alpha")).toMatchObject({
      warn: 70,
      danger: 88,
      warnGb: 15,
      dangerGb: 7,
    });
    expect(resolveAlertBands("beta")).toMatchObject({ warn: 80, danger: 90 });
    bindAlertBandsSettings(() => ({
      alertWarnPercent: BUILTIN_ALERT_BANDS.warn,
      alertDangerPercent: BUILTIN_ALERT_BANDS.danger,
      alertDiskAvailWarnGb: BUILTIN_ALERT_BANDS.warnGb,
      alertDiskAvailDangerGb: BUILTIN_ALERT_BANDS.dangerGb,
      hostResourceAlertBands: {},
    }));
  });
});
