import { useEffect, useMemo, useRef, useState } from "react";
import { formatBytesSI } from "@/utils/format";
import { arcPath, hitTestSunburst, layoutSunburst, sunburstGeometry } from "./sunburst-layout";
import { SUNBURST_RINGS, type SunburstNode } from "./sunburst-types";

const VIEW = 1000;

export function SunburstChart({
  root,
  freeBytes = 0,
  hotKey,
  onHotKey,
  onDrill,
  onCenterClick,
  canGoUp,
  scanning = false,
}: {
  root: SunburstNode;
  freeBytes?: number;
  hotKey: string | null;
  onHotKey: (key: string | null) => void;
  onDrill: (node: SunburstNode) => void;
  onCenterClick: () => void;
  canGoUp: boolean;
  scanning?: boolean;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [box, setBox] = useState(420);
  const geo = useMemo(() => sunburstGeometry(VIEW, SUNBURST_RINGS), []);
  const segs = useMemo(
    () => layoutSunburst(root, geo, SUNBURST_RINGS, freeBytes),
    [root, geo, freeBytes],
  );

  const hotSeg = useMemo(
    () => (hotKey ? segs.find((s) => s.key === hotKey) || null : null),
    [hotKey, segs],
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      // 对齐 SquirrelDisk：radius = min(w,h)/2 - 18
      const next = Math.floor(Math.max(120, Math.min(width, height) - 36));
      setBox((prev) => (Math.abs(prev - next) < 2 ? prev : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 与 SquirrelDisk 一致：r0Px = box*0.1；字号 r0*0.42，超宽再缩小，名称截到 r0*1.6
  const r0Px = box * 0.1;
  const baseHub = Math.max(14, Math.min(34, r0Px * 0.42));
  const hubLabelMax = Math.max(48, r0Px * 1.7);
  const sizeText = formatBytesSI(hotSeg?.size ?? root.size ?? 0);
  const approxW = sizeText.length * baseHub * 0.56;
  const hubSize = approxW > hubLabelMax ? Math.max(12, (baseHub * hubLabelMax) / approxW) : baseHub;
  const nameSize = 12;
  const nameMax = Math.max(40, r0Px * 1.6);
  const labelName = hotSeg?.name || root.name;

  function clientToLocal(clientX: number, clientY: number) {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((clientX - rect.left) / rect.width) * VIEW,
      y: ((clientY - rect.top) / rect.height) * VIEW,
    };
  }

  return (
    <div ref={wrapRef} className="relative flex h-full min-h-0 w-full min-w-0 items-center justify-center">
      <div className="relative" style={{ width: box, height: box }}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW} ${VIEW}`}
          width={box}
          height={box}
          className="block"
          role="img"
          aria-label={`${root.name}，${formatBytesSI(root.size || 0)}`}
          onMouseLeave={() => onHotKey(null)}
          onMouseMove={(e) => {
            const pt = clientToLocal(e.clientX, e.clientY);
            if (!pt) return;
            const seg = hitTestSunburst(segs, geo, pt.x, pt.y);
            onHotKey(seg?.key ?? null);
          }}
          onClick={(e) => {
            const pt = clientToLocal(e.clientX, e.clientY);
            if (!pt) return;
            const r = Math.hypot(pt.x - geo.cx, pt.y - geo.cy);
            if (r <= geo.r0) {
              if (canGoUp) onCenterClick();
              return;
            }
            const seg = hitTestSunburst(segs, geo, pt.x, pt.y);
            if (seg?.drill) onDrill(seg.drill);
          }}
        >
          {segs
            .filter((s) => s.depth >= 1)
            .map((s) => {
              const isHot = hotKey === s.key;
              const dim = hotKey != null && !isHot;
              const isFree = s.kind === "free";
              return (
                <path
                  key={s.key}
                  d={arcPath(geo, s.depth, s.a0, s.a1, isFree ? { fullRings: true, rings: SUNBURST_RINGS } : undefined)}
                  fill={s.color}
                  stroke="var(--color-surface)"
                  strokeWidth={Math.max(1, VIEW / box)}
                  opacity={dim ? 0.35 : 1}
                  className={s.drill || isFree ? "cursor-pointer" : "cursor-default"}
                />
              );
            })}
          <circle
            cx={geo.cx}
            cy={geo.cy}
            r={geo.r0 - 2}
            fill="var(--color-surface)"
            className={canGoUp ? "cursor-pointer" : "cursor-default"}
          />
        </svg>
        {scanning ? (
          <div
            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 animate-spin rounded-full border-2 border-accent border-t-transparent"
            style={{ width: box * 0.22, height: box * 0.22 }}
            aria-hidden
          />
        ) : null}
        <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
          <div
            className="mx-auto font-semibold tabular-nums leading-none"
            style={{ fontSize: hubSize, maxWidth: hubLabelMax }}
          >
            {sizeText}
          </div>
          <div
            className="mx-auto mt-1 truncate text-muted leading-tight"
            style={{ fontSize: nameSize, maxWidth: nameMax }}
            title={labelName}
          >
            {labelName}
          </div>
        </div>
      </div>
    </div>
  );
}
