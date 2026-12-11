import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Check, Copy, FolderOpen, Info, RefreshCw } from "lucide-react";
import { formatBytesScan, formatBytesSI } from "@/utils/format";
import { copyText } from "@/utils/clipboard";
import { isMacPlatform } from "@/react/lib/platform";
import { updateSettings, useSettings, type DiskChart } from "@/react/state/settings";
import { Popup } from "@/react/components/ui/popup";
import { ScanPill } from "./scan-pill";
import { SunburstChart } from "./sunburst-chart";
import { listChildrenForSide } from "./sunburst-layout";
import { TreemapChart } from "./treemap-chart";
import type { SunburstNode } from "./sunburst-types";

/** 右侧信息块统一宽度。不随窗口变宽。 */
export const SIDE_W = 280;

export type SunburstFact = {
  label: string;
  value: string;
  tone?: "warn";
  /** metric：两列数字格。paths：按行折开的路径。缺省是整行说明。 */
  layout?: "metric" | "paths";
};

export type SunburstAlert = {
  message: string;
  tip?: string;
  actionLabel?: string;
  onAction?: () => void;
};

export type SunburstScanBar = {
  summary: string;
  details: SunburstFact[];
  onRefresh?: () => void;
  refreshBusy?: boolean;
  onStop?: () => void;
};

export type SunburstCrumb = { name: string; path: string };

const CHART_MODES: { value: DiskChart; label: string }[] = [
  { value: "sunburst", label: "扇形" },
  { value: "treemap", label: "方格" },
];

function ChartModeSwitch({ value, onChange }: { value: DiskChart; onChange: (value: DiskChart) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div role="radiogroup" aria-label="图表样式" className="grid grid-cols-2 gap-1">
      {CHART_MODES.map((mode, index) => {
        const selected = mode.value === value;
        return (
          <button
            key={mode.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(mode.value)}
            onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
              if (
                event.key !== "ArrowRight" &&
                event.key !== "ArrowLeft" &&
                event.key !== "ArrowDown" &&
                event.key !== "ArrowUp"
              ) {
                return;
              }
              event.preventDefault();
              const next = index === 0 ? 1 : 0;
              onChange(CHART_MODES[next].value);
              refs.current[next]?.focus();
            }}
            className={`no-drag flex h-7 min-w-0 items-center justify-center rounded-control px-2 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-focus ${
              selected ? "bg-item-selected text-item-selected-text" : "text-muted hover:bg-item-hover hover:text-ink"
            }`}
          >
            {mode.label}
          </button>
        );
      })}
    </div>
  );
}

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return !!target.closest("input, textarea, select, [contenteditable='true'], .xterm, .cm-editor");
}

/** 图表上方通栏：逐段可点。放不下时滚到末尾，藏掉前面。 */
function DiskPathBar({
  crumbs,
  onNavigate,
  canGoUp,
  onGoUp,
  enableDrag,
  toolbarLeading,
}: {
  crumbs: SunburstCrumb[];
  onNavigate: (path: string) => void;
  canGoUp: boolean;
  onGoUp: () => void;
  enableDrag: boolean;
  toolbarLeading?: ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const crumbKey = crumbs.map((crumb) => crumb.path).join("\0");

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const pinEnd = () => {
      el.scrollLeft = el.scrollWidth;
    };
    pinEnd();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(pinEnd);
    ro.observe(el);
    return () => ro.disconnect();
  }, [crumbKey]);

  const last = crumbs.length - 1;

  return (
    <header
      className={`disk-space-pathbar shell-toolbar flex min-w-0 items-center gap-1 bg-surface px-3 ${
        enableDrag ? "drag-region" : ""
      }`}
    >
      {canGoUp ? (
        <button
          type="button"
          className="no-drag inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-control text-ink hover:bg-item-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-focus"
          aria-label="返回上级"
          onClick={onGoUp}
        >
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden />
        </button>
      ) : null}
      <div ref={scrollerRef} className="no-drag min-w-0 flex-1 overflow-x-auto">
        <nav className="flex w-max items-center gap-1 text-sm" aria-label="路径">
          {crumbs.map((crumb, index) => {
            const isCurrent = index === last;
            return (
              <span key={`${crumb.path}-${index}`} className="flex shrink-0 items-center gap-1">
                {index > 0 ? <span className="text-muted">›</span> : null}
                {isCurrent ? (
                  <span className="whitespace-nowrap font-semibold" data-tip={crumb.name}>
                    {crumb.name}
                  </span>
                ) : (
                  <button
                    type="button"
                    className="no-drag whitespace-nowrap text-link focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-focus"
                    data-tip={crumb.name}
                    onClick={() => onNavigate(crumb.path)}
                  >
                    {crumb.name}
                  </button>
                )}
              </span>
            );
          })}
        </nav>
      </div>
      {toolbarLeading ? <div className="no-drag w-40 shrink-0">{toolbarLeading}</div> : null}
    </header>
  );
}

function ScanDetailCard({ details }: { details: SunburstFact[] }) {
  const groups: ({ kind: "metrics"; items: SunburstFact[] } | { kind: "paths" | "note"; item: SunburstFact })[] = [];
  for (const fact of details) {
    const last = groups[groups.length - 1];
    if (fact.layout === "metric") {
      if (last?.kind === "metrics") last.items.push(fact);
      else groups.push({ kind: "metrics", items: [fact] });
      continue;
    }
    groups.push({ kind: fact.layout === "paths" ? "paths" : "note", item: fact });
  }

  return (
    <div className="flex max-h-[min(24rem,calc(100vh-80px))] flex-col gap-3 overflow-auto">
      {groups.map((group) => {
        if (group.kind === "metrics") {
          return (
            <dl key={group.items.map((item) => item.label).join("\0")} className="grid grid-cols-2 gap-2">
              {group.items.map((fact) => (
                <div key={fact.label} className="min-w-0 rounded-control bg-raised px-2 py-2">
                  <dt className="truncate text-xs text-muted">{fact.label}</dt>
                  <dd
                    className={`mt-1 truncate text-sm font-semibold tabular-nums ${
                      fact.tone === "warn" ? "text-warn" : "text-ink"
                    }`}
                  >
                    {fact.value}
                  </dd>
                </div>
              ))}
            </dl>
          );
        }
        if (group.kind === "paths") {
          const lines = group.item.value.split("\n").map((line) => line.trim()).filter(Boolean);
          return (
            <div key={group.item.label}>
              <div className={group.item.tone === "warn" ? "text-xs text-warn" : "text-xs text-muted"}>
                {group.item.label}
              </div>
              <ul className="mt-1 max-h-40 overflow-auto">
                {lines.map((line) => (
                  <li
                    key={line}
                    className={`break-all font-mono text-xs leading-5 ${
                      group.item.tone === "warn" ? "text-warn" : "text-ink"
                    }`}
                  >
                    {line}
                  </li>
                ))}
              </ul>
            </div>
          );
        }
        return (
          <div key={group.item.label} className="flex items-baseline justify-between gap-3 text-xs">
            <span className="shrink-0 text-muted">{group.item.label}</span>
            <span
              className={`min-w-0 text-right break-all tabular-nums ${
                group.item.tone === "warn" ? "text-warn" : "text-ink"
              }`}
            >
              {group.item.value}
            </span>
          </div>
        );
      })}
    </div>
  );
}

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

function placePathTip(el: HTMLDivElement | null, x: number, y: number) {
  if (!el || el.hidden || el.classList.contains("hidden")) return;
  const pad = 8;
  const gap = 14;
  let left = x + gap;
  let top = y + 18;
  const rect = el.getBoundingClientRect();
  if (rect.width < 1) return;
  if (left + rect.width > window.innerWidth - pad) left = Math.max(pad, x - rect.width - gap);
  if (top + rect.height > window.innerHeight - pad) top = Math.max(pad, y - rect.height - gap);
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

export function SunburstView({
  root,
  crumbs,
  freeBytes = 0,
  panelSubtitle,
  rootTotalBytes,
  rootScopeLabel,
  rootPathPlaceholder,
  alert,
  scanBar,
  toolbarLeading,
  enableDrag = false,
  scanning = false,
  scanPercent = null,
  scanFiles,
  scanBytes,
  scanPillLabel,
  onNavigate,
  onReveal,
  revealLabel = "显示",
  onOpenInFileManager,
  openInFileManagerLabel = "在文件管理器中显示",
  emptyText = "空",
}: {
  root: SunburstNode | null;
  crumbs: SunburstCrumb[];
  freeBytes?: number;
  /** 右侧块 1 副信息行（项数 / 占比 / 容量概况） */
  panelSubtitle?: string;
  /** 悬停预览子目录时，占比分母（整机已用 / 挂载点已用） */
  rootTotalBytes?: number;
  /** 悬停预览副信息里「占 …」的范围名，如挂载点 */
  rootScopeLabel?: string;
  /** 本机虚拟根无 path 时，块 1 路径槽占位，避免悬停跳动 */
  rootPathPlaceholder?: string;
  alert?: SunburstAlert | null;
  scanBar?: SunburstScanBar | null;
  /** 顶栏最左前置槽（远程多挂载点 Select） */
  toolbarLeading?: ReactNode;
  /** 本机页顶栏可拖窗 */
  enableDrag?: boolean;
  scanning?: boolean;
  scanPercent?: number | null;
  scanFiles?: number;
  scanBytes?: number;
  scanPillLabel?: string;
  onNavigate: (path: string) => void;
  onReveal?: (path: string) => void | Promise<void>;
  revealLabel?: string;
  onOpenInFileManager?: (path: string) => void;
  openInFileManagerLabel?: string;
  emptyText?: string;
}) {
  const [hotKey, setHotKey] = useState<string | null>(null);
  const [panelOverride, setPanelOverride] = useState<SunburstNode | null>(null);
  const [tipText, setTipText] = useState("");
  const [pathCopied, setPathCopied] = useState(false);
  const [rowCopiedKey, setRowCopiedKey] = useState<string | null>(null);
  const [scanDetailOpen, setScanDetailOpen] = useState(false);
  const hotPathRef = useRef<string | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const pointRef = useRef({ x: 0, y: 0 });
  const pathCopyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const rowCopyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scanSummaryRef = useRef<HTMLButtonElement>(null);
  const settings = useSettings();
  const diskChart = settings.diskChart;

  useLayoutEffect(() => {
    if (!tipText) return;
    placePathTip(tipRef.current, pointRef.current.x, pointRef.current.y);
  }, [tipText]);

  const panelRoot = panelOverride || root;
  const currentPath = panelRoot?.path || "";
  const isRootPanel = crumbs.length <= 1 && !panelOverride;
  const side = useMemo(() => (panelRoot ? listChildrenForSide(panelRoot, 0) : []), [panelRoot]);
  const showFreeRow = !!freeBytes && isRootPanel;
  const canGoUp = crumbs.length > 1;

  const displaySubtitle = useMemo(() => {
    if (!panelOverride || !panelRoot) return panelSubtitle;
    const files = panelRoot.children?.filter((c) => !c.isDir).length || 0;
    const total = rootTotalBytes || 0;
    const pct = total > 0 ? (panelRoot.size / total) * 100 : 0;
    const pctText = pct > 0 && pct < 0.01 ? "<0.01" : pct.toFixed(pct >= 10 ? 0 : 2);
    const parts = [`${side.length} 项`];
    if (files) parts.push(`含 ${files} 个文件`);
    if (rootScopeLabel) {
      parts.push(`占 ${rootScopeLabel} ${pctText}%`);
    } else {
      parts.push(`占 ${pctText}%`);
    }
    return parts.join(" · ");
  }, [panelOverride, panelRoot, panelSubtitle, rootTotalBytes, rootScopeLabel, side.length]);

  useEffect(() => {
    setPathCopied(false);
    clearTimeout(pathCopyTimer.current);
  }, [currentPath]);

  useEffect(
    () => () => {
      clearTimeout(pathCopyTimer.current);
      clearTimeout(rowCopyTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!canGoUp) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.repeat || isTypingTarget(event.target)) return;
      const isUpShortcut =
        (event.key === "ArrowUp" || event.code === "ArrowUp") &&
        (isMacPlatform() ? event.metaKey && !event.ctrlKey : event.altKey);
      const isBackspace = event.key === "Backspace" && !event.metaKey && !event.ctrlKey && !event.altKey;
      if (!isUpShortcut && !isBackspace) return;
      event.preventDefault();
      onNavigate(crumbs[crumbs.length - 2].path);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canGoUp, crumbs, onNavigate]);

  async function copyCurrentPath() {
    if (!currentPath) return;
    try {
      await copyText(currentPath);
      setPathCopied(true);
      clearTimeout(pathCopyTimer.current);
      pathCopyTimer.current = setTimeout(() => setPathCopied(false), 1600);
    } catch {
      setPathCopied(false);
    }
  }

  async function copyRowPath(key: string, path: string) {
    try {
      await copyText(path);
      setRowCopiedKey(key);
      clearTimeout(rowCopyTimer.current);
      rowCopyTimer.current = setTimeout(() => setRowCopiedKey(null), 1500);
    } catch {
      setRowCopiedKey(null);
    }
  }

  if (!root) {
    return <p className="py-8 text-sm text-muted">{emptyText}</p>;
  }

  const tree = root;

  function placeTip(x: number, y: number) {
    pointRef.current = { x, y };
    if (!hotPathRef.current) return;
    placePathTip(tipRef.current, x, y);
  }

  function setHover(
    key: string | null,
    path: string | null,
    node?: SunburstNode | null,
    point?: { x: number; y: number },
    previewPanel = true,
  ) {
    setHotKey(key);
    hotPathRef.current = path;
    setTipText(path || "");
    if (path && point) placeTip(point.x, point.y);
    // 图表悬停可预览子目录；列表悬停不能换整表，否则行卸掉→离开→还原→再进入会抖个不停。
    if (!previewPanel) return;
    if (node && node.isDir && !node.isAggregate && node.children?.length) {
      setPanelOverride(node);
    } else {
      setPanelOverride(null);
    }
  }

  function hoverChart(key: string | null) {
    if (!key) {
      setHover(null, null, null);
      return;
    }
    if (key === "free") {
      setHover("free", null, null);
      return;
    }
    const node = key.startsWith("group:") ? null : findNode(tree, key);
    setHover(key, node?.path || null, node);
  }

  function hoverList(key: string | null, path: string | null, point?: { x: number; y: number }) {
    setHover(key, path, null, point, false);
  }

  function drill(node: SunburstNode) {
    if (node.path) onNavigate(node.path);
  }

  function goUp() {
    if (crumbs.length >= 2) onNavigate(crumbs[crumbs.length - 2].path);
  }

  const sideInset = `calc(${SIDE_W}px + var(--gap-card) * 2)`;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
      <DiskPathBar
        crumbs={crumbs}
        onNavigate={onNavigate}
        canGoUp={canGoUp}
        onGoUp={goUp}
        enableDrag={enableDrag}
        toolbarLeading={toolbarLeading}
      />
      <div
        className="relative min-h-0 min-w-0 flex-1 overflow-hidden"
        onMouseMove={(event) => {
          if (hotPathRef.current) placeTip(event.clientX, event.clientY);
        }}
        onMouseLeave={() => {
          hotPathRef.current = null;
          setTipText("");
        }}
      >
      <div className="absolute inset-y-0 left-0 min-h-0 min-w-0" style={{ right: sideInset }}>
        {diskChart === "treemap" ? (
          <TreemapChart root={root} freeBytes={0} hotKey={hotKey} onHotKey={hoverChart} onDrill={drill} />
        ) : (
          <SunburstChart
            root={root}
            freeBytes={0}
            hotKey={hotKey}
            scanning={scanning}
            scanPercent={scanPercent}
            onHotKey={hoverChart}
            canGoUp={canGoUp}
            onCenterClick={goUp}
            onDrill={drill}
          />
        )}
        {scanning ? (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center px-3">
            <ScanPill percent={scanPercent} files={scanFiles} bytes={scanBytes} label={scanPillLabel} />
          </div>
        ) : null}
      </div>

      <aside
        className="absolute inset-y-0 z-10 flex min-h-0 flex-col gap-card overflow-hidden"
        style={{ width: SIDE_W, right: "var(--gap-card)" }}
        onMouseLeave={() => {
          if (!hotKey) setPanelOverride(null);
        }}
      >
        {/* 顶边与左侧方格色块顶边齐平。两钮各占卡片内容宽一半，文字居中。 */}
        <div className="shrink-0 bg-surface px-4">
          <ChartModeSwitch value={diskChart} onChange={(value) => updateSettings({ diskChart: value })} />
        </div>

        {/* 块 1：当前目录头 + 完整路径。 */}
        <div className="shrink-0 bg-surface px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 truncate text-base font-semibold leading-6">{panelRoot?.name}</h2>
            <span className="shrink-0 text-base font-semibold tabular-nums leading-6">
              {formatBytesScan(panelRoot?.size || 0)}
            </span>
          </div>
          {displaySubtitle ? <p className="mt-1 text-xs text-muted">{displaySubtitle}</p> : null}
          {currentPath ? (
            <div className="mt-2 flex items-start gap-1 rounded-control bg-raised px-2 py-1">
              <span className="min-w-0 flex-1 select-text break-all font-mono text-xs leading-5">
                {currentPath}
              </span>
              <button
                type="button"
                className={`inline-flex size-6 shrink-0 items-center justify-center rounded-control hover:bg-item-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-focus ${
                  pathCopied ? "text-success-text" : "text-muted hover:text-ink"
                }`}
                aria-label={pathCopied ? "已复制" : "复制路径"}
                data-tip={pathCopied ? "已复制" : "复制路径"}
                onClick={() => void copyCurrentPath()}
              >
                {pathCopied ? <Check size={14} strokeWidth={1.5} aria-hidden /> : <Copy size={14} strokeWidth={1.5} aria-hidden />}
              </button>
              {onOpenInFileManager ? (
                <button
                  type="button"
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-control text-muted hover:bg-item-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-focus"
                  aria-label={openInFileManagerLabel}
                  data-tip={openInFileManagerLabel}
                  onClick={() => onOpenInFileManager(currentPath)}
                >
                  <FolderOpen size={14} strokeWidth={1.5} aria-hidden />
                </button>
              ) : null}
            </div>
          ) : rootPathPlaceholder ? (
            <div className="mt-2 flex h-7 items-center rounded-control bg-raised px-2">
              <span className="min-w-0 flex-1 truncate text-xs text-muted">{rootPathPlaceholder}</span>
            </div>
          ) : null}
        </div>

        {/* 块 2：子项列表 */}
        <ul className="flex min-h-0 flex-1 flex-col overflow-auto bg-surface px-2 py-1" role="list">
          {side.length === 0 ? (
            <li className="px-2 py-8 text-center text-sm text-muted">{emptyText}</li>
          ) : (
            side.map((row) => {
              const key = row.path || row.name;
              const isHot = !!hotKey && (hotKey === key || hotKey === row.path);
              const isRowCopied = rowCopiedKey === key;
              return (
                <li key={key}>
                  <div
                    className={`grid h-8 grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-1 rounded-control px-2 ${
                      isHot ? "bg-item-selected" : "hover:bg-item-hover"
                    } ${row.canDrill ? "cursor-pointer" : ""}`}
                    onMouseEnter={(event) =>
                      hoverList(row.path || row.name, row.path || null, {
                        x: event.clientX,
                        y: event.clientY,
                      })
                    }
                    onMouseLeave={() => hoverList(null, null)}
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
                          className={`text-link text-xs ${isHot || isRowCopied ? "" : "pointer-events-none opacity-0"}`}
                          tabIndex={isHot || isRowCopied ? 0 : -1}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (revealLabel === "复制") {
                              void copyRowPath(key, row.path);
                              return;
                            }
                            void onReveal(row.path);
                          }}
                        >
                          {revealLabel === "复制" && isRowCopied ? "已复制" : revealLabel}
                        </button>
                      ) : null}
                      <span className="min-w-14 text-right text-xs font-semibold tabular-nums text-ink">
                        {formatBytesSI(row.size)}
                      </span>
                    </span>
                  </div>
                </li>
              );
            })
          )}
        </ul>
        {showFreeRow ? (
          <div className="shrink-0 bg-surface px-2 py-1">
            <div
              className={`grid h-8 grid-cols-[18px_minmax(0,1fr)_auto] items-center gap-1 rounded-control px-2 ${
                hotKey === "free" ? "bg-item-selected" : "hover:bg-item-hover"
              }`}
              onMouseEnter={() => hoverList("free", null)}
              onMouseLeave={() => hoverList(null, null)}
            >
              <span className="mx-auto size-2.5 rounded-full bg-line-strong" aria-hidden />
              <span className="truncate text-sm">可用空间</span>
              <span className="min-w-14 text-right text-xs font-semibold tabular-nums text-ink">
                {formatBytesSI(freeBytes)}
              </span>
            </div>
          </div>
        ) : null}

        {/* 块 3：按需告警条 */}
        {alert ? (
          <div
            className="flex h-8 shrink-0 items-center justify-between gap-2 bg-warn-soft px-3 text-xs text-ink"
            data-tip={alert.tip || undefined}
          >
            <span className="min-w-0 truncate">{alert.message}</span>
            {alert.actionLabel && alert.onAction ? (
              <button type="button" className="shrink-0 text-link font-semibold" onClick={alert.onAction}>
                {alert.actionLabel}
              </button>
            ) : null}
          </div>
        ) : null}

        {/* 块 4：扫描摘要底栏 */}
        {scanBar ? (
          <div className="flex h-9 shrink-0 items-center justify-between gap-2 bg-surface px-2">
            <button
              ref={scanSummaryRef}
              type="button"
              className="inline-flex min-w-0 items-center gap-1.5 rounded-control px-1.5 py-1 text-xs text-muted hover:bg-item-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-focus"
              onClick={() => setScanDetailOpen((v) => !v)}
            >
              <Info size={14} strokeWidth={1.5} className="shrink-0" aria-hidden />
              <span className="truncate tabular-nums">{scanBar.summary}</span>
            </button>
            <Popup
              open={scanDetailOpen}
              anchorRef={scanSummaryRef}
              onClose={() => setScanDetailOpen(false)}
              prefer="top"
              className="w-[280px] p-3"
            >
              <ScanDetailCard details={scanBar.details} />
            </Popup>
            {scanBar.onStop ? (
              <button
                type="button"
                className="inline-flex h-7 shrink-0 items-center rounded-control px-2 text-sm text-ink hover:bg-item-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-focus"
                onClick={scanBar.onStop}
              >
                停止
              </button>
            ) : scanBar.onRefresh ? (
              <button
                type="button"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-control text-ink hover:bg-item-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-focus"
                aria-label="重新扫描"
                disabled={scanBar.refreshBusy}
                onClick={scanBar.onRefresh}
              >
                <RefreshCw
                  size={16}
                  strokeWidth={1.5}
                  className={scanBar.refreshBusy ? "animate-spin" : undefined}
                  aria-hidden
                />
              </button>
            ) : null}
          </div>
        ) : null}
      </aside>

      {createPortal(
        <div
          ref={tipRef}
          role="tooltip"
          className={`pointer-events-none fixed z-[1000] max-w-80 break-all rounded-control bg-tooltip px-2 py-1 text-xs leading-5 text-tooltip-text${tipText ? "" : " hidden"}`}
        >
          {tipText}
        </div>,
        document.body,
      )}
      </div>
    </div>
  );
}
