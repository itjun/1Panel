import { memo, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { cn, readThemeColor } from "@/react/lib/utils";
import { formatBytesScan } from "@/utils/format";
import { layoutTreemap, type TreemapTile } from "./treemap-layout";
import { createTreemapMotion, mixRgb, type DrawnTile } from "./treemap-motion";
import { SUNBURST_RINGS, type SunburstNode } from "./sunburst-types";

const GAP = 0.5;
const WHITE: readonly [number, number, number] = [255, 255, 255];

/**
 * 方格图。布局在 React 里算，位置和颜色在动画帧里直接写到块上，
 * 对齐 SquirrelDisk：追赶、从中心淡入、悬停变亮加白描边，不把别的块压暗。
 */
export function TreemapChart({
  root,
  freeBytes,
  hotKey,
  onHotKey,
  onDrill,
  className,
}: {
  root: SunburstNode;
  freeBytes: number;
  hotKey: string | null;
  onHotKey: (key: string | null) => void;
  onDrill: (node: SunburstNode) => void;
  className?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [keys, setKeys] = useState<string[]>([]);
  const faces = useRef(new Map<string, HTMLDivElement>());
  const motion = useRef(createTreemapMotion());
  const drawn = useRef<DrawnTile[]>([]);
  const hotRef = useRef(hotKey);
  const wakeRef = useRef<() => void>(() => {});
  hotRef.current = hotKey;

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const apply = () => {
      const rect = el.getBoundingClientRect();
      setSize((prev) =>
        Math.abs(prev.w - rect.width) < 1 && Math.abs(prev.h - rect.height) < 1
          ? prev
          : { w: rect.width, h: rect.height },
      );
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const tiles = useMemo(
    () => (size.w < 8 || size.h < 8 ? [] : layoutTreemap(root, size.w, size.h, SUNBURST_RINGS, freeBytes)),
    [root, size.w, size.h, freeBytes],
  );
  const byKey = useMemo(() => new Map(tiles.map((tile) => [tile.key, tile])), [tiles]);

  useLayoutEffect(() => {
    motion.current.setTarget(tiles);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = motion.current.step(1 / 60, hotRef.current, reduce);
    drawn.current = next.drawn;
    setKeys((prev) => (sameKeys(prev, next.drawn) ? prev : next.drawn.map((tile) => tile.key)));
    wakeRef.current();
  }, [tiles]);

  useLayoutEffect(() => {
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
      last = now;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const next = motion.current.step(dt, hotRef.current, reduce);
      drawn.current = next.drawn;
      paint(faces.current, next.drawn);
      setKeys((prev) => (sameKeys(prev, next.drawn) ? prev : next.drawn.map((tile) => tile.key)));
      if (next.isMoving) frame = requestAnimationFrame(tick);
      else frame = 0;
    };
    const wake = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    wakeRef.current = wake;
    wake();
    return () => {
      cancelAnimationFrame(frame);
      frame = 0;
      wakeRef.current = () => {};
    };
  }, []);

  useLayoutEffect(() => {
    paint(faces.current, drawn.current);
    wakeRef.current();
  });

  const hit = (event: MouseEvent) => {
    const el = wrapRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    for (let i = drawn.current.length - 1; i >= 0; i--) {
      const tile = drawn.current[i];
      if (tile.alpha < 0.4) continue;
      if (x >= tile.x && x < tile.x + tile.w && y >= tile.y && y < tile.y + tile.h) return tile;
    }
    return null;
  };

  return (
    <div className={cn("h-full p-2", className)}>
      <div
        ref={wrapRef}
        className="relative h-full w-full"
        onMouseMove={(event) => onHotKey(hit(event)?.key ?? null)}
        onMouseLeave={() => onHotKey(null)}
        onClick={(event) => {
          const tile = hit(event);
          if (tile?.drill) onDrill(tile.drill);
        }}
      >
        {keys.map((key) => (
          <Tile key={key} tileKey={key} tile={byKey.get(key)} faces={faces.current} />
        ))}
      </div>
    </div>
  );
}

function sameKeys(prev: string[], tiles: DrawnTile[]) {
  if (prev.length !== tiles.length) return false;
  for (let i = 0; i < prev.length; i++) if (prev[i] !== tiles[i].key) return false;
  return true;
}

function paint(faces: Map<string, HTMLDivElement>, tiles: DrawnTile[]) {
  const canvas = parseColor(readThemeColor("--color-canvas", "#181818"));
  for (const tile of tiles) {
    const el = faces.get(tile.key);
    if (!el) continue;
    const w = Math.max(0, tile.w - GAP * 2);
    const h = Math.max(0, tile.h - GAP * 2);
    let color = tile.color;
    if (tile.isNested) color = mixRgb(color, canvas, 0.55);
    if (tile.hover > 0.01) color = mixRgb(color, WHITE, 0.14 * tile.hover);
    el.style.left = `${tile.x + GAP}px`;
    el.style.top = `${tile.y + GAP}px`;
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    el.style.opacity = String(tile.alpha);
    el.style.background = color;
    el.style.borderRadius = w > 12 && h > 12 ? "var(--radius-tag)" : "1px";
    el.style.outline =
      tile.hover > 0.01 ? `1.5px solid rgba(255, 255, 255, ${(0.6 * tile.hover * tile.alpha).toFixed(3)})` : "none";
    el.style.outlineOffset = "-1.5px";
  }
}

function parseColor(color: string): [number, number, number] {
  const rgb = color.match(/rgb\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!hex) return [24, 24, 24];
  const n = Number.parseInt(hex[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const Tile = memo(function Tile({
  tileKey,
  tile,
  faces,
}: {
  tileKey: string;
  tile: TreemapTile | undefined;
  faces: Map<string, HTMLDivElement>;
}) {
  return (
    <div
      ref={(el) => {
        if (el) faces.set(tileKey, el);
        else faces.delete(tileKey);
      }}
      className="absolute overflow-hidden"
      style={{ left: 0, top: 0, width: 0, height: 0 }}
    >
      {tile ? <TileFace tile={tile} /> : null}
    </div>
  );
});

function TileFace({ tile }: { tile: TreemapTile }) {
  const text = tile.isNested ? "var(--color-ink)" : labelColor(tile.color);
  if (tile.isNested) {
    return (
      <div className="flex h-4 items-center justify-between gap-1 px-1.5 text-[11px] font-semibold leading-none" style={{ color: text }}>
        <span className="min-w-0 truncate">{tile.name}</span>
        {tile.w > 40 ? <span className="shrink-0 text-[10.5px] font-normal">{formatBytesScan(tile.size)}</span> : null}
      </div>
    );
  }
  if (tile.w < 46 || tile.h < 22) return null;
  return (
    <div className="px-[5px] pt-[5px] text-[11.5px] font-semibold leading-none" style={{ color: text }}>
      <div className="truncate">{tile.name}</div>
      {tile.h > 38 ? <div className="mt-1.5 text-[10.5px] font-normal">{formatBytesScan(tile.size)}</div> : null}
    </div>
  );
}

function labelColor(color: string) {
  const match = color.match(/rgb\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (!match) return "#ffffff";
  const luma = 0.299 * Number(match[1]) + 0.587 * Number(match[2]) + 0.114 * Number(match[3]);
  return luma > 150 ? "#1a1227" : "#ffffff";
}
