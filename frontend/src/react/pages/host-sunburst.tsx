import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import type { monitor } from "@/api";
import { Notice, Page } from "@/react/components/page";
import { Button } from "@/react/components/ui/button";
import { Select } from "@/react/components/ui/select";
import {
  SIDE_W,
  SunburstView,
  type SunburstAlert,
  type SunburstScanBar,
} from "@/react/components/storage/sunburst-view";
import { ScanPill } from "@/react/components/storage/scan-pill";
import { SunburstChart } from "@/react/components/storage/sunburst-chart";
import {
  findSunburstNode,
  sunburstCrumbsFromTree,
} from "@/react/components/storage/sunburst-tree";
import type { SunburstNode } from "@/react/components/storage/sunburst-types";
import { mountDisks } from "@/utils/alerts";
import { copyText } from "@/utils/clipboard";
import { formatBytesSI, formatErr } from "@/utils/format";

function toSunburstNode(n: monitor.DiskTreeNode): SunburstNode {
  return {
    name: n.name,
    path: n.path,
    size: n.size || 0,
    isDir: n.isDir,
    isAggregate: n.isAggregate,
    children: (n.children || []).map(toSunburstNode),
  };
}

function formatDuration(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function SunburstPage({ host }: { host: string }) {
  return <HostSunburstPage key={host} host={host} />;
}

function HostSunburstPage({ host }: { host: string }) {
  const disks = useQuery({
    queryKey: ["disks", host],
    queryFn: () => api.collectDisks(host),
    refetchInterval: 15000,
  });
  const [selectedMount, setSelectedMount] = useState<string | null>(null);
  const [scanningMount, setScanningMount] = useState<string | null>(null);
  const [treeResults, setTreeResults] = useState<Record<string, monitor.DiskTreeResult>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [viewPath, setViewPath] = useState("");
  const [scanElapsedMs, setScanElapsedMs] = useState<Record<string, number>>({});

  const mounts = mountDisks(disks.data);
  const isCancelRequested = useRef(false);
  const scanTask = useRef<ReturnType<typeof api.collectDiskTree> | null>(null);

  useEffect(() => {
    setSelectedMount(null);
    setScanningMount(null);
    setTreeResults({});
    setErrors({});
    setViewPath("");
    setScanElapsedMs({});
    return () => {
      const task = scanTask.current;
      scanTask.current = null;
      task?.cancel();
    };
  }, [host]);

  // 有分区时默认选第一块，并自动扫一次（若尚无结果）
  useEffect(() => {
    if (!mounts.length) return;
    if (selectedMount) return;
    const first = mounts[0].mount;
    setSelectedMount(first);
    setViewPath(first);
  }, [mounts, selectedMount]);

  const activeMount =
    mounts.find((d) => d.mount === selectedMount)?.mount || mounts[0]?.mount || null;

  async function scanTree(mount: string) {
    if (scanTask.current) return;
    isCancelRequested.current = false;
    const task = api.collectDiskTree(host, mount, 6, 48);
    scanTask.current = task;
    const started = Date.now();
    setTreeResults((prev) => {
      const next = { ...prev };
      delete next[mount];
      return next;
    });
    setSelectedMount(mount);
    setScanningMount(mount);
    setViewPath(mount);
    setErrors((prev) => {
      const next = { ...prev };
      delete next[mount];
      return next;
    });
    try {
      const result = await task;
      if (scanTask.current !== task) return;
      if (!result) throw new Error("扫描未返回结果");
      setTreeResults((prev) => ({ ...prev, [mount]: result }));
      setViewPath(result.root?.path || mount);
      setScanElapsedMs((prev) => ({ ...prev, [mount]: Date.now() - started }));
    } catch (err) {
      if (scanTask.current !== task) return;
      setErrors((prev) => ({
        ...prev,
        [mount]: isCancelRequested.current ? "扫描已取消" : `扫描失败：${formatErr(err)}`,
      }));
    } finally {
      if (scanTask.current === task) {
        scanTask.current = null;
        setScanningMount(null);
      }
    }
  }

  const selectedTree = activeMount ? treeResults[activeMount] : undefined;
  const selectedError = activeMount ? errors[activeMount] : undefined;
  const isSelectedScanning = !!activeMount && scanningMount === activeMount;

  const treeRoot = useMemo(() => {
    if (!selectedTree?.root) return null;
    return toSunburstNode(selectedTree.root);
  }, [selectedTree]);

  const viewRoot = useMemo(() => {
    if (!treeRoot) return null;
    if (!viewPath || viewPath === treeRoot.path) return treeRoot;
    return findSunburstNode(treeRoot, viewPath) || treeRoot;
  }, [treeRoot, viewPath]);

  const crumbs = useMemo(() => {
    if (!treeRoot) {
      if (!activeMount) return [] as { name: string; path: string }[];
      return [{ name: activeMount === "/" ? "/" : activeMount, path: activeMount }];
    }
    return sunburstCrumbsFromTree(treeRoot, viewRoot?.path || treeRoot.path, treeRoot.name || treeRoot.path || "/");
  }, [treeRoot, viewRoot, activeMount]);

  const freeBytes = useMemo(() => {
    if (!activeMount || !viewRoot || viewRoot.path !== treeRoot?.path) return 0;
    const m = mounts.find((d) => d.mount === activeMount);
    if (!m?.total) return 0;
    const used = m.used || 0;
    return m.total > used ? m.total - used : 0;
  }, [activeMount, mounts, viewRoot, treeRoot]);

  const panelSubtitle = useMemo(() => {
    if (!viewRoot || !treeRoot) return "";
    const kids = viewRoot.children?.length || 0;
    if (viewRoot.path === treeRoot.path) {
      return `${kids} 项 · 已用 ${formatBytesSI(viewRoot.size || 0)}`;
    }
    const files = viewRoot.children?.filter((c) => !c.isDir).length || 0;
    const total = treeRoot.size || 0;
    const pct = total > 0 ? (viewRoot.size / total) * 100 : 0;
    const pctText = pct > 0 && pct < 0.01 ? "<0.01" : pct.toFixed(pct >= 10 ? 0 : 2);
    const parts = [`${kids} 项`];
    if (files) parts.push(`含 ${files} 个文件`);
    parts.push(`占 ${activeMount || "/"} ${pctText}%`);
    return parts.join(" · ");
  }, [viewRoot, treeRoot, activeMount]);

  const alert: SunburstAlert | null = useMemo(() => {
    if (!selectedTree?.incomplete) return null;
    return {
      message: `部分结果：${selectedTree.message || "已达扫描深度上限"}`,
      tip: selectedTree.message || undefined,
    };
  }, [selectedTree]);

  const scanBar: SunburstScanBar | null = useMemo(() => {
    if (!activeMount) return null;
    const mountInfo = mounts.find((d) => d.mount === activeMount);
    const elapsed = scanElapsedMs[activeMount];
    const summary = isSelectedScanning
      ? "扫描中…"
      : selectedTree
        ? `已完成${elapsed ? ` · ${formatDuration(elapsed)}` : ""}`
        : "未扫描";
    const details = [
      { label: "挂载点", value: activeMount },
      {
        label: "容量",
        value: mountInfo?.total
          ? `${formatBytesSI(mountInfo.used || 0)} / ${formatBytesSI(mountInfo.total)}`
          : "—",
      },
      {
        label: "状态",
        value: isSelectedScanning ? "扫描中" : selectedTree?.incomplete ? "部分结果" : selectedTree ? "已完成" : "未扫描",
      },
      { label: "耗时", value: elapsed ? formatDuration(elapsed) : isSelectedScanning ? "…" : "—" },
      { label: "已用大小", value: formatBytesSI(treeRoot?.size || mountInfo?.used || 0) },
    ];
    if (selectedTree?.message) {
      details.push({ label: "说明", value: selectedTree.message });
    }
    return {
      summary,
      details,
      onRefresh: isSelectedScanning ? undefined : () => activeMount && void scanTree(activeMount),
      onStop: isSelectedScanning
        ? () => {
            if (isCancelRequested.current) return;
            isCancelRequested.current = true;
            scanTask.current?.cancel();
          }
        : undefined,
      refreshBusy: !!scanningMount,
    };
  }, [
    activeMount,
    mounts,
    scanElapsedMs,
    isSelectedScanning,
    selectedTree,
    treeRoot,
    scanningMount,
  ]);

  const mountSelect =
    mounts.length > 1 ? (
      <Select
        size="sm"
        aria-label="挂载点"
        className="w-full"
        value={activeMount || ""}
        disabled={!!scanningMount}
        onChange={(mount) => {
          setSelectedMount(mount);
          setViewPath(mount);
          if (!treeResults[mount]) void scanTree(mount);
        }}
        options={mounts.map((d) => ({
          value: d.mount,
          label: `${d.mount === "/" ? "/" : d.mount} · ${formatBytesSI(d.used || 0)} / ${formatBytesSI(d.total || 0)}`,
        }))}
      />
    ) : null;

  const sideInset = `calc(${SIDE_W}px + var(--gap-card) * 2)`;
  const scanningCanvas = (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      <div className="absolute inset-y-0 left-0 min-h-0" style={{ right: sideInset }}>
        <SunburstChart
          root={{ name: activeMount || "/", path: activeMount || "/", size: 0, isDir: true, children: [] }}
          freeBytes={0}
          hotKey={null}
          onHotKey={() => {}}
          onDrill={() => {}}
          onCenterClick={() => {}}
          canGoUp={false}
          scanning
        />
        <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center px-3">
          <ScanPill label={`正在扫描 · ${activeMount || "/"}`} />
        </div>
      </div>
      <aside
        className="absolute inset-y-0 z-10 flex min-h-0 flex-col"
        style={{ width: SIDE_W, right: "var(--gap-card)" }}
      >
        {mountSelect ? <div className="disk-space-toolbar flex min-h-10 shrink-0 items-center bg-surface px-3">{mountSelect}</div> : null}
        <div className="mt-auto flex h-9 items-center justify-end bg-surface px-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (isCancelRequested.current) return;
              isCancelRequested.current = true;
              scanTask.current?.cancel();
            }}
          >
            停止
          </Button>
        </div>
      </aside>
    </div>
  );

  return (
    <Page
      heading={false}
      flush
      onRefresh={async () => {
        await disks.refetch({ throwOnError: true });
        return true;
      }}
    >
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {disks.error ? (
          <div className="absolute left-2 right-2 top-2 z-20">
            <Notice text={formatErr(disks.error)} />
          </div>
        ) : null}
        {selectedError && selectedError !== "扫描已取消" ? (
          <div className="absolute left-2 right-2 top-2 z-20">
            <Notice text={selectedError} />
          </div>
        ) : null}

        {viewRoot ? (
          <SunburstView
            root={viewRoot}
            crumbs={crumbs}
            freeBytes={freeBytes}
            panelSubtitle={panelSubtitle}
            rootTotalBytes={treeRoot?.size || 0}
            rootScopeLabel={activeMount || "/"}
            alert={alert}
            scanBar={scanBar}
            toolbarLeading={mountSelect}
            scanning={isSelectedScanning}
            scanPillLabel={isSelectedScanning ? `正在扫描 · ${activeMount || "/"}` : undefined}
            onNavigate={setViewPath}
            onReveal={(path) => void copyText(path)}
            revealLabel="复制"
            emptyText={isSelectedScanning ? "扫描中…" : "空"}
          />
        ) : isSelectedScanning ? (
          scanningCanvas
        ) : (
          <div className="relative flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 text-sm text-muted">
              <p>{activeMount ? "还没扫过" : "没有分区"}</p>
              {activeMount ? (
                <Button size="sm" variant="primary" onClick={() => void scanTree(activeMount)}>
                  扫描
                </Button>
              ) : null}
            </div>
            {mountSelect ? (
              <div
                className="disk-space-toolbar flex min-h-10 shrink-0 items-center bg-surface px-3"
                style={{ width: SIDE_W, marginRight: "var(--gap-card)" }}
              >
                {mountSelect}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </Page>
  );
}
