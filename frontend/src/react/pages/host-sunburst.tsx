import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/api";
import type { monitor } from "@/api";
import { Notice, Page } from "@/react/components/page";
import { Button } from "@/react/components/ui/button";
import { SunburstView } from "@/react/components/storage/sunburst-view";
import {
  findSunburstNode,
  sunburstCrumbsFromTree,
} from "@/react/components/storage/sunburst-tree";
import type { SunburstNode } from "@/react/components/storage/sunburst-types";
import { mountDisks } from "@/utils/alerts";
import { formatErr } from "@/utils/format";
import { copyText } from "@/utils/clipboard";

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
  const [copyHint, setCopyHint] = useState("");

  const mounts = mountDisks(disks.data);
  const isCancelRequested = useRef(false);
  const scanTask = useRef<ReturnType<typeof api.collectDiskTree> | null>(null);

  useEffect(() => {
    setSelectedMount(null);
    setScanningMount(null);
    setTreeResults({});
    setErrors({});
    setViewPath("");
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

  async function copyPath(path: string) {
    try {
      await copyText(path);
      setCopyHint("已复制");
      window.setTimeout(() => setCopyHint(""), 2000);
    } catch {
      setCopyHint("复制失败");
      window.setTimeout(() => setCopyHint(""), 2000);
    }
  }

  const trail = (
    <>
      {mounts.length > 1 ? (
        <select
          className="motion-field h-7 max-w-40 rounded-control px-2 font-mono text-xs text-ink"
          value={activeMount || ""}
          disabled={!!scanningMount}
          aria-label="挂载点"
          onChange={(e) => {
            const mount = e.target.value;
            setSelectedMount(mount);
            setViewPath(mount);
            if (!treeResults[mount]) void scanTree(mount);
          }}
        >
          {mounts.map((d) => (
            <option key={d.mount} value={d.mount}>
              {d.mount === "/" ? "/" : d.mount}
            </option>
          ))}
        </select>
      ) : null}
      {copyHint ? <span className="text-xs text-accent">{copyHint}</span> : null}
      {isSelectedScanning ? (
        <Button
          size="sm"
          variant="ghost"
          onClick={(event) => {
            if (event.detail > 1 || isCancelRequested.current) return;
            isCancelRequested.current = true;
            scanTask.current?.cancel();
          }}
        >
          停止
        </Button>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          disabled={!activeMount || !!scanningMount}
          aria-label={selectedTree ? "重新扫描" : "扫描"}
          onClick={() => activeMount && void scanTree(activeMount)}
        >
          <RefreshCw className="size-4" aria-hidden />
        </Button>
      )}
    </>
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
          <div className="absolute left-2 right-2 top-10 z-20">
            <Notice text={formatErr(disks.error)} />
          </div>
        ) : null}
        {selectedError && selectedError !== "扫描已取消" ? (
          <div className="absolute left-2 right-2 top-10 z-20">
            <Notice text={selectedError} />
          </div>
        ) : null}

        {viewRoot ? (
          <SunburstView
            root={viewRoot}
            crumbs={crumbs}
            freeBytes={freeBytes}
            scanning={isSelectedScanning}
            facts={
              isSelectedScanning
                ? [{ label: "状态", value: "扫描中" }]
                : selectedTree?.incomplete
                  ? [{ label: "状态", value: selectedTree.message || "部分结果" }]
                  : selectedTree
                    ? [{ label: "状态", value: "已完成" }]
                    : undefined
            }
            trail={trail}
            onNavigate={setViewPath}
            onReveal={(path) => void copyPath(path)}
            revealLabel="复制"
            emptyText={isSelectedScanning ? "扫描中…" : "空"}
          />
        ) : (
          <div className="relative flex flex-1 flex-col">
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted">
              {isSelectedScanning ? (
                <p>扫描中…</p>
              ) : (
                <>
                  <p>{activeMount ? "还没扫过" : "没有分区"}</p>
                  {activeMount ? (
                    <Button size="sm" variant="primary" onClick={() => void scanTree(activeMount)}>
                      扫描
                    </Button>
                  ) : null}
                </>
              )}
            </div>
            <div className="absolute bottom-3 right-3 flex items-center gap-1">{trail}</div>
          </div>
        )}
      </div>
    </Page>
  );
}
