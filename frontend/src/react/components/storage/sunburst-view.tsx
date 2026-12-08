import type { KeyboardEvent, ReactNode } from "react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChartPie, LayoutGrid, type LucideIcon } from "lucide-react";
import { formatBytesScan, formatBytesSI } from "@/utils/format";
import { updateSettings, useSettings, type DiskChart } from "@/react/state/settings";
import { ScanPill } from "./scan-pill";
import { SunburstChart } from "./sunburst-chart";
import { listChildrenForSide } from "./sunburst-layout";
import { TreemapChart } from "./treemap-chart";
import type { SunburstNode } from "./sunburst-types";

/** 右侧信息块统一宽度。不随窗口变宽。 */
const SIDE_W = 280;

export type SunburstFact = { label: string; value: string; tone?: "warn" };

const CHART_MODES: { value: DiskChart; label: string; icon: LucideIcon }[] = [
  { value: "sunburst", label: "扇形", icon: ChartPie },
  { value: "treemap", label: "方格", icon: LayoutGrid },
];

function ChartModeSwitch({ value, onChange }: { value: DiskChart; onChange: (value: DiskChart) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div role="radiogroup" aria-label="图表样式" className="flex items-center gap-1">
      {CHART_MODES.map((mode, index) => {
        const selected = mode.value === value;
        const Icon = mode.icon;
        return (
          <button
            key={mode.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={mode.label}
            data-tip={mode.label}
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
            className={`inline-flex size-7 items-center justify-center rounded-control focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent-focus ${
              selected ? "bg-item-selected text-item-selected-text" : "text-muted hover:bg-item-hover hover:text-ink"
            }`}
          >
            <Icon size={16} strokeWidth={1.5} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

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
  facts,
  scanning = false,
  scanPercent = null,
  scanFiles,
  scanBytes,
  trail,
  onNavigate,
  onReveal,
  revealLabel = "显示",
  emptyText = "空",
}: {
  root: SunburstNode | null;
  crumbs: SunburstCrumb[];
  freeBytes?: number;
  /** 右侧扫描信息块。每项一行，不跟目录悬停走。 */
  facts?: SunburstFact[];
  scanning?: boolean;
  /** 0–100。扫描中才用。 */
  scanPercent?: number | null;
  scanFiles?: number;
  scanBytes?: number;
  /** 右侧面板底栏操作（授权 / 刷新等） */
  trail?: ReactNode;
  onNavigate: (path: string) => void;
  onReveal?: (path: string) => void;
  revealLabel?: string;
  emptyText?: string;
}) {
  const [hotKey, setHotKey] = useState<string | null>(null);
  const [panelOverride, setPanelOverride] = useState<SunburstNode | null>(null);
  const [tipText, setTipText] = useState("");
  const hotPathRef = useRef<string | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const pointRef = useRef({ x: 0, y: 0 });
  const diskChart = useSettings().diskChart;

  useLayoutEffect(() => {
    if (!tipText) return;
    placePathTip(tipRef.current, pointRef.current.x, pointRef.current.y);
  }, [tipText]);

  const panelRoot = panelOverride || root;
  const side = useMemo(() => (panelRoot ? listChildrenForSide(panelRoot) : []), [panelRoot]);
  const itemCount = side.length;
  const fileHint = panelRoot?.children?.filter((c) => !c.isDir).length || 0;

  if (!root) {
    return <p className="py-8 text-sm text-muted">{emptyText}</p>;
  }

  const tree = root;
  const canGoUp = crumbs.length > 1;
  const showFree = !!freeBytes && !panelOverride && crumbs.length <= 1;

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
  ) {
    setHotKey(key);
    hotPathRef.current = path;
    setTipText(path || "");
    if (path && point) placeTip(point.x, point.y);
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
    const node = key === "free" || key.startsWith("group:") ? null : findNode(tree, key);
    setHover(key, node?.path || null, node);
  }

  function drill(node: SunburstNode) {
    if (node.path) onNavigate(node.path);
  }

  const sideInset = `calc(${SIDE_W}px + var(--gap-card) * 2)`;

  return (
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
      {/* 通栏：路径在左，授权 / 刷新和两个视图图标在右 */}
      <div
        className="absolute inset-x-0 top-0 z-20 flex h-7 items-center gap-2 pl-3"
        style={{ paddingRight: "max(12px, var(--window-controls-inset, 0px))" }}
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
        {trail ? <div className="flex shrink-0 items-center gap-1">{trail}</div> : null}
        <ChartModeSwitch value={diskChart} onChange={(value) => updateSettings({ diskChart: value })} />
      </div>

      <div
        className="absolute bottom-0 left-0 top-7 min-h-0 min-w-0"
        style={{ right: sideInset }}
      >
        {diskChart === "treemap" ? (
          <TreemapChart
            root={root}
            freeBytes={freeBytes}
            hotKey={hotKey}
            onHotKey={hoverChart}
            onDrill={drill}
          />
        ) : (
          <SunburstChart
            root={root}
            freeBytes={freeBytes}
            hotKey={hotKey}
            scanning={scanning}
            scanPercent={scanPercent}
            onHotKey={hoverChart}
            canGoUp={canGoUp}
            onCenterClick={() => {
              if (crumbs.length >= 2) onNavigate(crumbs[crumbs.length - 2].path);
            }}
            onDrill={drill}
          />
        )}
        {scanning ? (
          <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex justify-center px-3">
            <ScanPill percent={scanPercent} files={scanFiles} bytes={scanBytes} />
          </div>
        ) : null}
      </div>

      {/* 右侧同宽信息块：摘要、扫描、列表、底栏分开，不画分隔线 */}
      <aside
        className="absolute bottom-0 top-7 z-10 flex min-h-0 flex-col gap-card overflow-hidden"
        style={{ width: SIDE_W, right: "var(--gap-card)" }}
        onMouseLeave={() => {
          if (!hotKey) setPanelOverride(null);
        }}
      >
        <div className="shrink-0 bg-surface px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 truncate text-xl font-semibold leading-6">{panelRoot?.name}</h2>
            <span className="shrink-0 text-xl font-semibold tabular-nums leading-6">
              {formatBytesScan(panelRoot?.size || 0)}
            </span>
          </div>
          <p className="mt-1 text-xs text-ink">
            {fileHint ? `${fileHint} 个文件 · ` : null}
            {itemCount} 项
          </p>
        </div>

        {facts && facts.length > 0 ? (
          <dl className="flex shrink-0 flex-col gap-2 bg-surface px-4 py-3">
            {facts.map((fact) => (
              <div key={fact.label} className="flex items-start justify-between gap-3 text-xs leading-5">
                <dt className="shrink-0 text-ink">{fact.label}</dt>
                <dd
                  className={`min-w-0 text-right font-semibold tabular-nums ${fact.tone === "warn" ? "text-warn" : ""}`}
                >
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}

        <ul className="min-h-0 flex-1 overflow-auto bg-surface px-2 py-1" role="list">
          {side.length === 0 ? (
            <li className="px-2 py-8 text-center text-sm text-ink">{emptyText}</li>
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
                    onMouseEnter={(event) =>
                      setHover(row.path || row.name, row.path || null, row.node || null, {
                        x: event.clientX,
                        y: event.clientY,
                      })
                    }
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

        {showFree ? (
          <div className="flex shrink-0 items-center justify-between gap-3 bg-surface px-4 py-2 text-sm text-ink">
            <span className="inline-flex items-center gap-2">
              <span className="size-2 rounded-full bg-line-strong" aria-hidden />
              可用空间
            </span>
            <span className="font-semibold tabular-nums">{formatBytesSI(freeBytes)}</span>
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
  );
}
