import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatBytesScan, formatBytesSI } from "@/utils/format";
import { arcPath, hitTestSunburst, layoutSunburst, segRadii, sunburstGeometry } from "./sunburst-layout";
import { createSunburstMotion, type DrawnSeg } from "./sunburst-motion";
import { SUNBURST_RINGS, type SunburstGeometry, type SunburstNode } from "./sunburst-types";

const VIEW = 1000;
/** view.rs：a0 = time * 2.2，张角 1.4，32 段，半径 r0-5，线宽 2.5。 */
const SCAN_ARC_SPEED = 2.2;
const SCAN_ARC_SWEEP = 1.4;
const SCAN_ARC_STEPS = 32;

const SlicePath = memo(function SlicePath({
  sliceKey,
  strokeWidth,
  onEl,
}: {
  sliceKey: string;
  strokeWidth: number;
  onEl: (key: string, el: SVGPathElement | null) => void;
}) {
  return (
    <path
      ref={(el) => {
        onEl(sliceKey, el);
        return () => onEl(sliceKey, null);
      }}
      stroke="var(--color-surface)"
      strokeWidth={strokeWidth}
    />
  );
});

function sameKeys(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function visibleKeys(drawn: DrawnSeg[]) {
  const keys: string[] = [];
  for (const s of drawn) {
    if (s.alpha <= 0.02) continue;
    keys.push(s.key);
  }
  return keys;
}

/** 只改属性。React 重绘会把 d 清掉，所以动画帧不走 setState。 */
function paintSlices(
  paths: Map<string, SVGPathElement>,
  drawn: DrawnSeg[],
  geo: SunburstGeometry,
  hotKey: string | null,
) {
  for (const s of drawn) {
    const el = paths.get(s.key);
    if (!el || s.alpha <= 0.02) continue;
    // 可用空间铺满全部环。没有更深子扇区的块也铺到最外缘，轮廓才是正圆。
    const fullRings = s.kind === "free";
    const radii = segRadii(geo, s.depth, {
      grow: fullRings ? undefined : s.grow,
      fullRings,
      toRim: !fullRings && !!s.toRim,
    });
    const d = arcPath(geo, s.depth, s.a0, s.a1, radii);
    if (el.dataset.d !== d) {
      el.setAttribute("d", d);
      el.dataset.d = d;
    }
    if (el.dataset.c !== s.color) {
      el.setAttribute("fill", s.color);
      el.dataset.c = s.color;
    }
    const opacity = ((hotKey != null && hotKey !== s.key ? 0.35 : 1) * s.alpha).toFixed(3);
    if (el.dataset.o !== opacity) {
      el.setAttribute("opacity", opacity);
      el.dataset.o = opacity;
    }
    const cursor = s.drill ? "pointer" : "default";
    if (el.dataset.cur !== cursor) {
      el.style.cursor = cursor;
      el.dataset.cur = cursor;
    }
  }
}

function scanArcPath(cx: number, cy: number, r: number, a0: number, sweep: number) {
  let d = "";
  for (let i = 0; i <= SCAN_ARC_STEPS; i++) {
    const a = a0 + (i / SCAN_ARC_STEPS) * sweep;
    const x = cx + Math.sin(a) * r;
    const y = cy - Math.cos(a) * r;
    d += `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return d;
}

export function SunburstChart({
  root,
  freeBytes = 0,
  hotKey,
  onHotKey,
  onDrill,
  onCenterClick,
  canGoUp,
  scanning = false,
  scanPercent = null,
}: {
  root: SunburstNode;
  freeBytes?: number;
  hotKey: string | null;
  onHotKey: (key: string | null) => void;
  onDrill: (node: SunburstNode) => void;
  onCenterClick: () => void;
  canGoUp: boolean;
  scanning?: boolean;
  /** 0–100。没有进度时只转短弧，不画进度环。 */
  scanPercent?: number | null;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const arcRef = useRef<SVGPathElement | null>(null);
  const [box, setBox] = useState(420);
  const geo = useMemo(() => sunburstGeometry(VIEW, SUNBURST_RINGS), []);
  const segs = useMemo(
    () => layoutSunburst(root, geo, SUNBURST_RINGS, freeBytes),
    [root, geo, freeBytes],
  );
  const motionRef = useRef(createSunburstMotion());
  const drawnRef = useRef<DrawnSeg[]>([]);
  const segsRef = useRef(segs);
  const hotRef = useRef(hotKey);
  const scanningRef = useRef(scanning);
  const pathsRef = useRef(new Map<string, SVGPathElement>());
  const shapeKeysRef = useRef<string[]>([]);
  const wakeRef = useRef<() => void>(() => {});
  const [shapeKeys, setShapeKeys] = useState<string[]>([]);
  segsRef.current = segs;
  hotRef.current = hotKey;
  scanningRef.current = scanning;

  const glowId = useId().replace(/:/g, "");
  const isDark = typeof document !== "undefined" && document.documentElement.classList.contains("dark");
  const onSliceEl = useCallback((key: string, el: SVGPathElement | null) => {
    if (el) pathsRef.current.set(key, el);
    else pathsRef.current.delete(key);
  }, []);

  const hotSeg = useMemo(
    () => (hotKey ? segs.find((s) => s.key === hotKey) || null : null),
    [hotKey, segs],
  );

  useEffect(() => {
    const motion = motionRef.current;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000));
      last = now;
      motion.setTarget(segsRef.current);
      const next = motion.step(dt, mq.matches);
      drawnRef.current = next.drawn;
      paintSlices(pathsRef.current, next.drawn, geo, hotRef.current);
      const keys = visibleKeys(next.drawn);
      if (!sameKeys(shapeKeysRef.current, keys)) {
        shapeKeysRef.current = keys;
        setShapeKeys(keys);
      }
      if (next.moving || scanningRef.current) frame = requestAnimationFrame(tick);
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
  }, [geo]);

  useLayoutEffect(() => {
    wakeRef.current();
  });

  useEffect(() => {
    if (!scanning) return;
    const el = arcRef.current;
    if (!el) return;
    const px = VIEW / box;
    const r = geo.r0 - 5 * px;
    const paint = (angle: number) => {
      el.setAttribute("d", scanArcPath(geo.cx, geo.cy, r, angle, SCAN_ARC_SWEEP));
    };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      paint(0);
      return;
    }
    let frame = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      paint(((now - t0) / 1000) * SCAN_ARC_SPEED);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [scanning, geo, box]);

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
  const px = VIEW / box;
  const sizeText = formatBytesScan(hotSeg?.size ?? root.size ?? 0);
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
      <div className="relative shrink-0" style={{ width: box, height: box }}>
        <svg
          ref={svgRef}
          viewBox={`0 0 ${VIEW} ${VIEW}`}
          width={box}
          height={box}
          preserveAspectRatio="xMidYMid meet"
          className="block"
          role="img"
          aria-label={`${root.name}，${formatBytesSI(root.size || 0)}`}
          onMouseLeave={() => onHotKey(null)}
          onMouseMove={(e) => {
            const pt = clientToLocal(e.clientX, e.clientY);
            if (!pt) return;
            const seg = hitTestSunburst(drawnRef.current, geo, pt.x, pt.y, { freeFullRings: true });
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
            const seg = hitTestSunburst(drawnRef.current, geo, pt.x, pt.y, { freeFullRings: true });
            // 可用空间不可下钻，避免误触
            if (seg?.kind === "free") return;
            if (seg?.drill) onDrill(seg.drill);
          }}
        >
          <defs>
            <radialGradient id={glowId}>
              <stop offset="0%" stopColor="var(--color-accent)" stopOpacity={isDark ? 0.05 : 0.03} />
              <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle
            cx={geo.cx}
            cy={geo.cy}
            r={(geo.r0 + SUNBURST_RINGS * geo.ring) * 1.2}
            fill={`url(#${glowId})`}
            pointerEvents="none"
          />
          <circle
            cx={geo.cx}
            cy={geo.cy}
            r={geo.r0 + SUNBURST_RINGS * geo.ring + 6 * px}
            fill="var(--color-canvas)"
            opacity={0.25}
            pointerEvents="none"
          />
          {shapeKeys.map((key) => (
            <SlicePath
              key={key}
              sliceKey={key}
              strokeWidth={Math.max(1, VIEW / box)}
              onEl={onSliceEl}
            />
          ))}
          <circle
            cx={geo.cx}
            cy={geo.cy}
            r={geo.r0 - 2}
            fill="var(--color-surface)"
            className={canGoUp ? "cursor-pointer" : "cursor-default"}
          />
          {scanning ? (
            <g className="pointer-events-none" aria-hidden>
              {scanPercent != null && scanPercent > 0 ? (
                <circle
                  cx={geo.cx}
                  cy={geo.cy}
                  r={geo.r0 + px}
                  fill="none"
                  stroke="var(--color-accent)"
                  strokeWidth={2 * px}
                  strokeLinecap="round"
                  strokeDasharray={`${2 * Math.PI * (geo.r0 + px) * Math.min(scanPercent, 100) / 100} ${2 * Math.PI * (geo.r0 + px)}`}
                  transform={`rotate(-90 ${geo.cx} ${geo.cy})`}
                />
              ) : null}
              <path
                ref={arcRef}
                fill="none"
                stroke="var(--color-accent)"
                strokeWidth={2.5 * (VIEW / box)}
                strokeLinecap="round"
              />
            </g>
          ) : null}
        </svg>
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
