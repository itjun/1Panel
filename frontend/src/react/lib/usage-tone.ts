/** 资源占用三档阈值内置默认（docs/design/specification.md §4.7）：<85 ok，85–95 warn，≥95 danger。
 *  实际判定优先用 settings 全局值 / 主机覆盖，见 utils/alert-bands.ts。 */
export const USAGE_WARN = 85;
export const USAGE_DANGER = 95;

export type UsageTone = "ok" | "warn" | "danger";

/** 分档边界，单位与曲线数值一致（百分比、负载、字节） */
export type UsageBands = { warn: number; danger: number };

/** 百分比分档：可注入 bands，缺省用内置常量 */
export function usageTone(pct: number, bands?: UsageBands): UsageTone {
  const warn = bands?.warn ?? USAGE_WARN;
  const danger = bands?.danger ?? USAGE_DANGER;
  if (pct >= danger) return "danger";
  if (pct >= warn) return "warn";
  return "ok";
}

/** 按「满格」total 换算分档边界：CPU 传 100，负载传核数，内存传总字节；total 无效时不分档 */
export function usageBands(total: number | undefined, bands?: UsageBands): UsageBands | undefined {
  if (typeof total !== "number" || !Number.isFinite(total) || total <= 0) return undefined;
  const warn = bands?.warn ?? USAGE_WARN;
  const danger = bands?.danger ?? USAGE_DANGER;
  return {
    warn: (total * warn) / 100,
    danger: (total * danger) / 100,
  };
}

export function bandTone(value: number, bands: UsageBands): UsageTone {
  if (value >= bands.danger) return "danger";
  if (value >= bands.warn) return "warn";
  return "ok";
}
