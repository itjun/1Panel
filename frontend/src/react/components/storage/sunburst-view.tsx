import type { ReactNode } from "react";
import { useMemo, useState } from "react";
import { formatBytesSI } from "@/utils/format";
import { SunburstChart } from "./sunburst-chart";
import { listChildrenForSide } from "./sunburst-layout";
import type { SunburstNode } from "./sunburst-types";

export type SunburstCrumb = { name: string; path: string };

function findNode(root: SunburstNode, path: string): SunburstNode | null {
  if (!path) return root;
  if (root.path === path) return root;
  const queue = [...(root.children || [])];
  while (queue.length) {
    const n = queue.shift()!;
    if (n.path === path) return n;
    if (n.children?.length) queue.push(...n.children);
  }
  return null;
}

export function SunburstView({
  root,
  crumbs,
  freeBytes = 0,
  statusText,
  scanning = false,
  trail,
  onNavigate,
  onReveal,
  revealLabel = "显示",
  emptyText = "空",
}: {
  root: SunburstNode | null;
  crumbs: SunburstCrumb[];
  freeBytes?: number;
  statusText?: string;
  scanning?: boolean;
  /** 右侧面板底栏操作（授权 / 刷新等） */
  trail?: ReactNode;
  onNavigate: (path: string) => void;
  onReveal?: (path: string) => void;
  revealLabel?: string;
  emptyText?: string;
}) {
  const [hotKey, setHotKey] = useState<string | null>(null);
  const [hotPath, setHotPath] = useState<string | null>(null);
  const [panelOverride, setPanelOverride] = useState<SunburstNode | null>(null);

  const panelRoot = panelOverride || root;
  const side = useMemo(() => (panelRoot ? listChildrenForSide(panelRoot) : []), [panelRoot]);
  const itemCount = side.length;
  const fileHint = panelRoot?.children?.filter((c) => !c.isDir).length || 0;

  if (!root) {
    return <p className="py-8 text-sm text-muted">{emptyText}</p>;
  }

  const canGoUp = crumbs.length > 1;
  const footerPath = hotPath || null;
  const showFree = !!freeBytes && !panelOverride && crumbs.length <= 1;

  function setHover(key: string | null, path: string | null, node?: SunburstNode | null) {
    setHotKey(key);
    setHotPath(path);
    if (node && node.isDir && !node.isAggregate && node.children?.length) {
      setPanelOverride(node);
    } else {
      setPanelOverride(null);
    }
  }

  const panelW = "clamp(260px,36%,440px)";

  return (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      {/* 顶栏只留可点路径（避开右侧面板） */}
      <div
        className="absolute left-0 top-0 z-10 flex h-9 items-center gap-2 px-3"
        style={{ right: panelW }}
      >
        <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-sm" aria-label="路径">
          {crumbs.map((c, i) => (
            <span key={`${c.path}-${i}`} className="flex min-w-0 items-center gap-1">
              {i > 0 ? <span className="shrink-0 text-muted">›</span> : null}
              {i === crumbs.length - 1 ? (
                <span className="truncate font-semibold">{c.name}</span>
              ) : (
                <button type="button" className="truncate text-link" onClick={() => onNavigate(c.path)}>
                  {c.name}
                </button>
              )}
            </span>
          ))}
        </nav>
      </div>

      <div
        className="absolute bottom-14 left-0 top-9 min-h-0 min-w-0"
        style={{ right: panelW }}
      >
        <SunburstChart
          root={root}
          freeBytes={freeBytes}
          hotKey={hotKey}
          scanning={scanning}
          onHotKey={(key) => {
            if (!key) {
              setHover(null, null, null);
              return;
            }
            const node = key === "free" || key.startsWith("group:") ? null : findNode(root, key);
            setHover(key, node?.path || null, node);
          }}
          canGoUp={canGoUp}
          onCenterClick={() => {
            if (crumbs.length >= 2) onNavigate(crumbs[crumbs.length - 2].path);
          }}
          onDrill={(node) => {
            if (node.path) onNavigate(node.path);
          }}
        />
      </div>

      {/* 右侧列表贴顶/底/右，等宽占比、不留白 */}
      <aside
        className="absolute inset-y-0 right-0 z-10 flex flex-col overflow-hidden border-l border-line bg-raised"
        style={{ width: panelW }}
        onMouseLeave={() => {
          if (!hotKey) setPanelOverride(null);
        }}
      >
        <div className="shrink-0 px-4 pb-2 pt-3.5">
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 truncate text-xl font-semibold leading-6">{panelRoot?.name}</h2>
            <span className="shrink-0 text-xl font-semibold tabular-nums leading-6">
              {formatBytesSI(panelRoot?.size || 0)}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted">
            {fileHint ? `${fileHint} 个文件 · ` : null}
            {itemCount} 项
          </p>
        </div>

        <ul className="min-h-0 flex-1 overflow-auto px-2 pb-1" role="list">
          {side.length === 0 ? (
            <li className="px-2 py-8 text-center text-sm text-muted">{emptyText}</li>
          ) : (
            side.map((row) => {
              const key = row.path || row.name;
              const isHot = !!hotKey && (hotKey === key || hotKey === row.path);
              return (
                <li key={key}>
                  <div
                    className={`grid h-[30px] grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-1 rounded-control px-2 ${
                      isHot ? "bg-item-selected" : "hover:bg-item-hover"
                    } ${row.canDrill ? "cursor-pointer" : ""}`}
                    onMouseEnter={() => setHover(row.path || row.name, row.path || null, row.node || null)}
                    onMouseLeave={() => setHover(null, null, null)}
                    onClick={() => {
                      if (row.canDrill && row.path) onNavigate(row.path);
                    }}
                  >
                    <span
                      className={`mx-auto size-2.5 ${
                        row.isAggregate
                          ? "rounded-full outline outline-1.5 outline-offset-[-1px]"
                          : row.isDir
                            ? "rounded-full"
                            : "rounded-[2px]"
                      }`}
                      style={
                        row.isAggregate
                          ? { outlineColor: row.color, background: "transparent" }
                          : { background: row.color }
                      }
                      aria-hidden
                    />
                    <span className="truncate text-sm">{row.name}</span>
                    <span className="flex items-center gap-2">
                      {onReveal && row.path ? (
                        <button
                          type="button"
                          className="text-link text-xs"
                          style={{ opacity: isHot ? 1 : 0 }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onReveal(row.path);
                          }}
                        >
                          {revealLabel}
                        </button>
                      ) : null}
                      <span className="min-w-14 text-right text-xs font-semibold tabular-nums text-muted">
                        {formatBytesSI(row.size)}
                      </span>
                    </span>
                  </div>
                </li>
              );
            })
          )}
        </ul>

        <div className="flex shrink-0 items-center gap-2 border-t border-line px-3 py-2">
          <div className="min-w-0 flex-1">
            {showFree ? (
              <div className="flex items-center justify-between gap-3 text-sm text-muted">
                <span className="inline-flex items-center gap-2">
                  <span className="size-2 rounded-full bg-line-strong" aria-hidden />
                  可用空间
                </span>
                <span className="font-semibold tabular-nums">{formatBytesSI(freeBytes)}</span>
              </div>
            ) : footerPath ? (
              <p className="truncate font-mono text-xs text-muted" title={footerPath}>
                {footerPath}
              </p>
            ) : (
              <p className="text-xs text-muted">&nbsp;</p>
            )}
          </div>
          {trail ? <div className="flex shrink-0 items-center gap-1">{trail}</div> : null}
        </div>
      </aside>

      {statusText ? (
        <div
          className="absolute bottom-3 left-4 z-10 max-w-md truncate rounded-control bg-raised px-3 py-2 text-xs text-muted outline outline-1 outline-line"
          style={{ maxWidth: `min(28rem, calc(100% - ${panelW} - 2rem))` }}
        >
          {statusText}
        </div>
      ) : null}
    </div>
  );
}
