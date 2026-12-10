import { formatBytesSI } from "@/utils/format";

/** 对齐 SquirrelDisk fmt_count_compact：321k、2.73M。 */
export function formatScanCount(n: number): string {
  const count = Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
  if (count < 1000) return String(count);
  if (count < 1_000_000) return `${Math.floor(count / 1000)}k`;
  return `${(Math.floor(count / 10_000) / 100).toFixed(2)}M`;
}

export function scanPillLabel(input: {
  percent?: number | null;
  files?: number;
  bytes?: number;
}): string {
  const parts = ["正在扫描"];
  if (input.percent != null && Number.isFinite(input.percent)) {
    parts.push(`${Math.round(input.percent)}%`);
  }
  if (input.files && input.files > 0) {
    parts.push(`${formatScanCount(input.files)} 个文件`);
  }
  if (input.bytes && input.bytes > 0) {
    parts.push(formatBytesSI(input.bytes));
  }
  return parts.join(" · ");
}

export function ScanPill({
  percent,
  files,
  bytes,
  label,
}: {
  percent?: number | null;
  files?: number;
  bytes?: number;
  /** 覆盖默认文案（远程挂载点扫描等） */
  label?: string;
}) {
  return (
    <div className="pointer-events-none inline-flex h-[30px] max-w-full items-center gap-2 rounded-full bg-surface px-3 outline outline-1 outline-line">
      <span className="scan-dot size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
      <span className="truncate text-xs font-semibold tabular-nums">
        {label || scanPillLabel({ percent, files, bytes })}
      </span>
    </div>
  );
}
