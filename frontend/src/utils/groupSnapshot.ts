import type { main } from "@/api";
import { isCpuAlert, isDiskFull, isLoadAlert, isMemAlert } from "@/utils/alerts";

/** Failed snapshots can contain zero-filled overview structs. Never display them as live readings. */
export function currentGroupSample<T, D>(
  snapshot?: { overview?: T | null; disks?: D; error?: string; notInstalled?: boolean },
  unavailable = false,
) {
  const valid = !unavailable && !snapshot?.error && !snapshot?.notInstalled;
  return {
    overview: valid ? snapshot?.overview ?? null : null,
    disks: valid ? snapshot?.disks : undefined,
  };
}

/** 概览快照危险档标签；放在轻量模块里，避免分组页经 group-trends 拖进 echarts。 */
export function snapshotAlerts(snap?: main.HostOverviewSnapshot) {
  if (!snap?.overview || snap.error || snap.notInstalled) return [];
  return [
    [isCpuAlert(snap.overview), "CPU"],
    [isMemAlert(snap.overview), "内存"],
    [isLoadAlert(snap.overview), "负载"],
    [isDiskFull(snap.disks), "磁盘"],
  ]
    .filter(([active]) => active)
    .map(([, label]) => String(label));
}
