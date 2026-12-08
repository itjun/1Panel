import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import { isMacPlatform } from "@/react/lib/platform";
import { Button } from "@/react/components/ui/button";
import { Notice, Page } from "@/react/components/page";
import { SunburstView, type SunburstFact } from "@/react/components/storage/sunburst-view";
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

  const facts: SunburstFact[] = [];
  if (hasRecord) {
    if (scanning) facts.push({ label: "状态", value: `扫描中 · ${status?.scannedFiles || 0} 个文件` });
    else if (status?.finishedAt) facts.push({ label: "扫描时间", value: formatScanTime(status.finishedAt) });
    facts.push({ label: "已扫描", value: formatBytesSI(status?.scannedBytes || 0) });
    if (coverage != null) facts.push({ label: "覆盖", value: `${coverage}%` });
    if ((status?.deniedDirs || 0) > 0) {
      facts.push({ label: "跳过", value: `${status?.deniedDirs} 个目录` });
      if (isMacPlatform()) facts.push({ label: "权限", value: "需完全磁盘访问", tone: "warn" });
    }
  }

  const trail = (
    <>
      {isMacPlatform() && (status?.deniedDirs || 0) > 0 ? (
        <Button size="sm" variant="ghost" onClick={() => void api.localSysStorageOpenPrivacy()}>
          授权
        </Button>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        disabled={isStarting || scanning}
        aria-label={hasRecord ? "重新扫描" : "扫描"}
        onClick={() => void startScan()}
      >
        <RefreshCw className={`size-4 ${scanning || isStarting ? "animate-spin" : ""}`} aria-hidden />
      </Button>
    </>
  );

  return (
    <Page heading={false} flush>
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {scanError ? (
          <div className="absolute left-2 right-2 top-10 z-20">
            <Notice text={scanError} />
          </div>
        ) : null}
        {status?.error ? (
          <div className="absolute left-2 right-2 top-10 z-20">
            <Notice text={status.error} />
          </div>
        ) : null}
        {bootError ? (
          <div className="absolute left-2 right-2 top-10 z-20">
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
            facts={facts}
            scanning={scanning}
            scanPercent={scanning ? coverage : null}
            scanFiles={status?.scannedFiles}
            scanBytes={status?.scannedBytes}
            trail={trail}
            onNavigate={setViewPath}
            onReveal={(path) => void reveal(path)}
            emptyText={scanning ? "扫描中…" : "空"}
          />
        )}
      </div>
    </Page>
  );
}
