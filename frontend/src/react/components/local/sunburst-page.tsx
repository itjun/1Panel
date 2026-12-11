import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { detectAppOs, isMacPlatform } from "@/react/lib/platform";
import { Button } from "@/react/components/ui/button";
import { Notice, Page } from "@/react/components/page";
import {
  SunburstView,
  type SunburstAlert,
  type SunburstFact,
  type SunburstScanBar,
} from "@/react/components/storage/sunburst-view";
import {
  findSunburstNode,
  graftSunburstNode,
  sunburstChildDepth,
  sunburstCrumbsFromTree,
} from "@/react/components/storage/sunburst-tree";
import type { SunburstNode } from "@/react/components/storage/sunburst-types";
import { SUNBURST_RINGS } from "@/react/components/storage/sunburst-types";
import { formatBytesSI, formatErr } from "@/utils/format";

/** 根先拉 2 层秒开，再补到 4 环；点击只改内存视图。 */
const ROOT_BOOT_DEPTH = 2;
const ROOT_FETCH_DEPTH = SUNBURST_RINGS;
const FILL_DEPTH = SUNBURST_RINGS;

function formatScanTime(sec: number) {
  if (!sec) return "";
  return new Date(sec * 1000).toLocaleString();
}

function openInLabelForOs() {
  const os = detectAppOs();
  if (os === "mac") return "在访达中显示";
  if (os === "win") return "在资源管理器中显示";
  return "在文件管理器中显示";
}

function toSunburst(n: {
  name: string;
  path: string;
  size: number;
  isDir?: boolean;
  isAggregate?: boolean;
  freeBytes?: number;
  children?: typeof n[] | null;
}): SunburstNode {
  return {
    name: n.name,
    path: n.path,
    size: n.size || 0,
    isDir: n.isDir,
    isAggregate: n.isAggregate,
    freeBytes: n.freeBytes,
    children: (n.children || []).map(toSunburst),
  };
}

export function LocalSunburstPage() {
  const isScanPending = useRef(false);
  const fillPathRef = useRef<string | null>(null);
  /** 同一次扫描结果只铺一次。窗口重新聚焦再拉到的浅树不能盖掉已经补深的树，否则扇区会重新从中心长出来。 */
  const appliedDone = useRef(0);
  const rootFilled = useRef(false);
  const filledPaths = useRef(new Set<string>());
  const [isStarting, setIsStarting] = useState(false);
  const [scanError, setScanError] = useState("");
  const [viewPath, setViewPath] = useState("");
  const [tree, setTree] = useState<SunburstNode | null>(null);
  const [bootError, setBootError] = useState("");

  const statusQuery = useQuery({
    queryKey: ["local-storage"],
    queryFn: () => api.localSysStorageStatus(),
    refetchInterval: (q) => (q.state.data?.state === "running" ? 1000 : false),
  });
  const status = statusQuery.data;
  const done = status?.state === "done";
  const scanning = status?.state === "running";
  const hasRecord = (status?.finishedAt || 0) > 0 || done || scanning;

  // 扫描中直接要 4 环。160ms 换一次目标，角度还没追完下一帧就到了，和 SquirrelDisk 的布局节流一致。
  const rootDepth = scanning ? ROOT_FETCH_DEPTH : ROOT_BOOT_DEPTH;
  const rootQuery = useQuery({
    queryKey: ["local-storage-sunburst-root", status?.state, rootDepth],
    queryFn: ({ queryKey }) => api.localSysStorageSunburst("", Number(queryKey[2]) || ROOT_BOOT_DEPTH),
    enabled: done || scanning,
    refetchInterval: scanning ? 160 : false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  useEffect(() => {
    if (!rootQuery.data) return;
    const finishedAt = status?.finishedAt || 0;
    if (!scanning && appliedDone.current === finishedAt && finishedAt !== 0) return;
    if (!scanning) {
      appliedDone.current = finishedAt;
      rootFilled.current = false;
      filledPaths.current.clear();
    }
    setTree(toSunburst(rootQuery.data));
    setBootError("");
  }, [rootQuery.data, scanning, status?.finishedAt]);

  useEffect(() => {
    if (rootQuery.error) setBootError(formatErr(rootQuery.error));
  }, [rootQuery.error]);

  // 浅层上屏后再补满 4 环。扫描中轮询已经要满深度，这里再补会和轮询抢树。
  useEffect(() => {
    if (!tree || !done || scanning) return;
    if (rootFilled.current || sunburstChildDepth(tree) >= ROOT_FETCH_DEPTH) return;
    let cancelled = false;
    void (async () => {
      try {
        const deep = await api.localSysStorageSunburst("", ROOT_FETCH_DEPTH);
        if (cancelled || !deep) return;
        rootFilled.current = true;
        setTree(toSunburst(deep));
      } catch {
        /* 保留浅树 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tree, done, scanning]);

  const viewRoot = useMemo(() => {
    if (!tree) return null;
    if (!viewPath) return tree;
    return findSunburstNode(tree, viewPath) || tree;
  }, [tree, viewPath]);

  // 当前视图环数不够时，后台按 path 补 4 层，点进目录不卡「加载中」。
  useEffect(() => {
    if (!tree || !(done || scanning)) return;
    const node = viewPath ? findSunburstNode(tree, viewPath) : tree;
    if (!node) return;
    if (sunburstChildDepth(node) >= FILL_DEPTH) return;
    if (!node.isDir || node.isAggregate) return;
    const path = viewPath;
    if (filledPaths.current.has(path) || fillPathRef.current === path) return;
    fillPathRef.current = path;
    let cancelled = false;
    void (async () => {
      try {
        const sub = await api.localSysStorageSunburst(path, FILL_DEPTH);
        if (cancelled || !sub) return;
        // 目录本身不够 4 层也记一笔，否则每次接上树都会再请求，扇区跟着反复重排。
        filledPaths.current.add(path);
        setTree((prev) => (prev ? graftSunburstNode(prev, path, toSunburst(sub)) : toSunburst(sub)));
      } catch {
        /* 保留已有树 */
      } finally {
        if (fillPathRef.current === path) fillPathRef.current = null;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tree, viewPath, done, scanning]);

  const crumbs = useMemo(() => {
    if (!tree) return [{ name: "本机", path: "" }];
    return sunburstCrumbsFromTree(tree, viewPath, "本机");
  }, [tree, viewPath]);

  const coverage = useMemo(() => {
    const used = status?.containerUsed || 0;
    const scanned = status?.scannedBytes || 0;
    if (!used) return null;
    return Math.min(100, Math.round((scanned / used) * 100));
  }, [status]);

  const panelSubtitle = useMemo(() => {
    if (!viewRoot) return "";
    if (!viewPath) {
      const used = status?.containerUsed || viewRoot.size || 0;
      const total = status?.containerTotal || 0;
      if (total > 0) return `已用 ${formatBytesSI(used)} / 共 ${formatBytesSI(total)}`;
      const kids = viewRoot.children?.length || 0;
      return `${kids} 项 · 已用 ${formatBytesSI(viewRoot.size || 0)}`;
    }
    const kids = viewRoot.children?.length || 0;
    const files = viewRoot.children?.filter((c) => !c.isDir).length || 0;
    const parent = tree;
    const total = parent?.size || status?.containerUsed || 0;
    const pct = total > 0 ? (viewRoot.size / total) * 100 : 0;
    const pctText = pct > 0 && pct < 0.01 ? "<0.01" : pct.toFixed(pct >= 10 ? 0 : 2);
    const parts = [`${kids} 项`];
    if (files) parts.push(`含 ${files} 个文件`);
    parts.push(`占 ${pctText}%`);
    return parts.join(" · ");
  }, [viewRoot, viewPath, tree, status]);

  async function startScan() {
    if (isScanPending.current || status?.state === "running") return;
    isScanPending.current = true;
    setIsStarting(true);
    setScanError("");
    try {
      await api.localSysStorageScanStart();
      await statusQuery.refetch({ throwOnError: true });
    } catch (error) {
      setScanError(formatErr(error));
    } finally {
      isScanPending.current = false;
      setIsStarting(false);
    }
  }

  async function reveal(path: string) {
    try {
      await api.localSysStorageReveal(path);
    } catch {
      /* ignore */
    }
  }

  const alert: SunburstAlert | null = useMemo(() => {
    const denied = status?.deniedDirs || 0;
    if (denied <= 0) return null;
    if (isMacPlatform()) {
      return {
        message: `跳过 ${denied} 个目录`,
        tip: (status?.deniedPaths || []).slice(0, 8).join("\n") || undefined,
        actionLabel: "授权",
        onAction: () => void api.localSysStorageOpenPrivacy(),
      };
    }
    return {
      message: `跳过 ${denied} 个无权限目录`,
      tip: (status?.deniedPaths || []).slice(0, 8).join("\n") || undefined,
    };
  }, [status]);

  const scanBar: SunburstScanBar | null = useMemo(() => {
    if (!hasRecord) return null;
    const summary = scanning
      ? `扫描中${coverage != null ? ` · ${coverage}%` : ""}`
      : `已扫 ${formatBytesSI(status?.scannedBytes || 0)}${coverage != null ? ` · ${coverage}%` : ""}`;
    const count = (n: number) => n.toLocaleString("zh-CN");
    const details: SunburstFact[] = [
      {
        label: "扫描时间",
        value: scanning ? "扫描中" : status?.finishedAt ? formatScanTime(status.finishedAt) : "—",
      },
      { label: "已扫描大小", value: formatBytesSI(status?.scannedBytes || 0), layout: "metric" as const },
      { label: "覆盖率", value: coverage != null ? `${coverage}%` : "—", layout: "metric" as const },
      { label: "文件数", value: count(status?.scannedFiles || 0), layout: "metric" as const },
      { label: "目录数", value: count(status?.scannedDirs || 0), layout: "metric" as const },
      {
        label: "扫描范围",
        value: (status?.roots || []).length ? (status?.roots || []).join("\n") : "—",
        layout: "paths" as const,
      },
    ];
    if ((status?.deniedDirs || 0) > 0) {
      const samples = (status?.deniedPaths || []).slice(0, 6);
      details.push({
        label: "跳过目录样本",
        value: samples.length ? samples.join("\n") : `${status?.deniedDirs} 个`,
        layout: "paths" as const,
        tone: "warn" as const,
      });
    }
    return {
      summary,
      details,
      onRefresh: () => void startScan(),
      refreshBusy: isStarting || scanning,
    };
  }, [hasRecord, scanning, coverage, status, isStarting]);

  return (
    <Page heading={false} flush>
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {scanError ? (
          <div className="absolute left-2 right-2 top-2 z-20">
            <Notice text={scanError} />
          </div>
        ) : null}
        {status?.error ? (
          <div className="absolute left-2 right-2 top-2 z-20">
            <Notice text={status.error} />
          </div>
        ) : null}
        {bootError ? (
          <div className="absolute left-2 right-2 top-2 z-20">
            <Notice text={bootError} />
          </div>
        ) : null}

        {!hasRecord ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted">
            <p>还没扫过</p>
            <Button size="sm" variant="primary" disabled={isStarting} onClick={() => void startScan()}>
              {isStarting ? "开始中…" : "扫描"}
            </Button>
          </div>
        ) : !tree && rootQuery.isLoading ? (
          <p className="py-8 text-center text-sm text-muted">加载中…</p>
        ) : (
          <SunburstView
            root={viewRoot}
            crumbs={crumbs}
            freeBytes={viewPath ? 0 : tree?.freeBytes || status?.containerAvail || 0}
            panelSubtitle={panelSubtitle}
            rootTotalBytes={status?.containerUsed || tree?.size || 0}
            rootPathPlaceholder={`本机 · ${(status?.roots || []).length} 个扫描目录`}
            alert={alert}
            scanBar={scanBar}
            enableDrag
            scanning={scanning}
            scanPercent={scanning ? coverage : null}
            scanFiles={status?.scannedFiles}
            scanBytes={status?.scannedBytes}
            onNavigate={setViewPath}
            onReveal={(path) => void reveal(path)}
            revealLabel="显示"
            onOpenInFileManager={(path) => void reveal(path)}
            openInFileManagerLabel={openInLabelForOs()}
            emptyText={scanning ? "扫描中…" : "空"}
          />
        )}
      </div>
    </Page>
  );
}
