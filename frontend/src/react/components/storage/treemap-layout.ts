/**
 * 嵌套方格图。算法对齐 SquirrelDisk `src/ui/treemap.rs` 的 squarify：
 * 面积从大到小排，过小的尾巴收成「其余」，目录够大时把子项画进顶条下面。
 * 第一层色相按子项在兄弟中的占用比例切分，与 listChildrenForSide 一致。
 */

import {
  sunburstAggregateColor,
  sunburstFreeColor,
  sunburstSegmentColor,
} from "./sunburst-colors";
import { SUNBURST_RINGS, type SunburstNode } from "./sunburst-types";

/** 小于这个面积（px²）的块并进「其余」。 */
const MIN_AREA = 90;
const NEST_W = 56;
const NEST_H = 44;
const HEADER = 16;
const PAD = 3;
const MAX_TILES = 9000;

export type TreemapRect = { x: number; y: number; w: number; h: number };

export type TreemapTile = {
  key: string;
  name: string;
  path: string;
  size: number;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  color: string;
  kind: "node" | "group" | "free";
  isNested: boolean;
  drill?: SunburstNode;
};

type Hue = { h0: number; h1: number; mid: number };

/** Squarified treemap。areas 应从大到小，且总和等于 rect 面积。 */
export function squarify(areas: number[], rect: TreemapRect): TreemapRect[] {
  const out: TreemapRect[] = [];
  let x = rect.x;
  let y = rect.y;
  let w = rect.w;
  let h = rect.h;
  let i = 0;
  while (i < areas.length) {
    const short = Math.max(Math.min(w, h), 1e-3);
    const worst = (row: number[]) => {
      let sum = 0;
      let max = 0;
      let min = Infinity;
      for (const value of row) {
        sum += value;
        if (value > max) max = value;
        if (value < min) min = value;
      }
      const wide = (short * short * max) / (sum * sum);
      const tall = (sum * sum) / (short * short * Math.max(min, 1e-6));
      return Math.max(wide, tall);
    };
    let j = i + 1;
    while (j < areas.length && worst(areas.slice(i, j + 1)) <= worst(areas.slice(i, j))) {
      j += 1;
    }
    const row = areas.slice(i, j);
    let sum = 0;
    for (const value of row) sum += value;
    if (w >= h) {
      const rowW = Math.min(sum / Math.max(h, 1e-3), w);
      let rowY = y;
      for (const area of row) {
        const rowH = area / Math.max(rowW, 1e-3);
        out.push({ x, y: rowY, w: rowW, h: rowH });
        rowY += rowH;
      }
      x += rowW;
      w -= rowW;
    } else {
      const rowH = Math.min(sum / Math.max(w, 1e-3), h);
      let rowX = x;
      for (const area of row) {
        const rowW = area / Math.max(rowH, 1e-3);
        out.push({ x: rowX, y, w: rowW, h: rowH });
        rowX += rowW;
      }
      y += rowH;
      h -= rowH;
    }
    i = j;
  }
  return out;
}

function hueSpans(items: SunburstNode[], parentSize: number, h0: number, h1: number): Map<SunburstNode, Hue> {
  const spans = new Map<SunburstNode, Hue>();
  let acc = 0;
  for (const item of items) {
    const frac = (item.size || 0) / parentSize;
    const start = h0 + (h1 - h0) * acc;
    const end = start + (h1 - h0) * frac;
    spans.set(item, { h0: start, h1: end, mid: (start + end) / 2 });
    acc += frac;
  }
  return spans;
}

function bySizeDesc(items: SunburstNode[]): SunburstNode[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (b.item.size || 0) - (a.item.size || 0) || a.index - b.index)
    .map((row) => row.item);
}

function splitFree(rect: TreemapRect, used: number, free: number): { content: TreemapRect; freeRect: TreemapRect } {
  const frac = free / (used + free);
  if (rect.w >= rect.h) {
    const contentW = rect.w * (1 - frac);
    return {
      content: { x: rect.x, y: rect.y, w: contentW, h: rect.h },
      freeRect: { x: rect.x + contentW, y: rect.y, w: rect.w - contentW, h: rect.h },
    };
  }
  const contentH = rect.h * (1 - frac);
  return {
    content: { x: rect.x, y: rect.y, w: rect.w, h: contentH },
    freeRect: { x: rect.x, y: rect.y + contentH, w: rect.w, h: rect.h - contentH },
  };
}

export function layoutTreemap(
  root: SunburstNode,
  width: number,
  height: number,
  rings = SUNBURST_RINGS,
  freeBytes = 0,
): TreemapTile[] {
  if (width < 2 || height < 2) return [];
  const kids = [...(root.children || [])].filter((child) => (child.size || 0) > 0);
  const used = kids.reduce((sum, child) => sum + (child.size || 0), 0) || root.size || 0;
  // 只认调用方传入的可用字节。界面不画可用空间，传入 0 时铺满已用，不回退节点上的 freeBytes。
  const free = Math.max(0, freeBytes);
  const out: TreemapTile[] = [];
  const area: TreemapRect = { x: 0, y: 0, w: width, h: height };

  if (used <= 0 && free <= 0) return out;

  let content = area;
  if (free > 0) {
    const split = splitFree(area, Math.max(used, 0), free);
    content = split.content;
    out.push({
      key: "free",
      name: "可用空间",
      path: "",
      size: free,
      ...split.freeRect,
      depth: 1,
      color: sunburstFreeColor(),
      kind: "free",
      isNested: false,
    });
  }
  if (used <= 0 || kids.length === 0) return out;

  type Frame = {
    items: SunburstNode[];
    parentSize: number;
    rect: TreemapRect;
    h0: number;
    h1: number;
    depth: number;
    parentPath: string;
  };
  const stack: Frame[] = [
    {
      items: kids,
      parentSize: Math.max(used, 1),
      rect: content,
      h0: 0,
      h1: 1,
      depth: 1,
      parentPath: root.path || root.name,
    },
  ];

  while (stack.length) {
    const frame = stack.pop()!;
    if (out.length > MAX_TILES || frame.rect.w < 2 || frame.rect.h < 2) continue;
    const areaTotal = frame.rect.w * frame.rect.h;
    const spans = hueSpans(frame.items, frame.parentSize, frame.h0, frame.h1);
    const ordered = bySizeDesc(frame.items);
    const areas: number[] = [];
    let shown = 0;
    let rest = 0;
    for (let i = 0; i < ordered.length; i++) {
      const child = ordered[i];
      const childArea = areaTotal * ((child.size || 0) / frame.parentSize);
      if (childArea < MIN_AREA && i + 1 < ordered.length) {
        for (let k = i; k < ordered.length; k++) rest += ordered[k].size || 0;
        break;
      }
      if (childArea < MIN_AREA * 0.25) break;
      areas.push(childArea);
      shown = i + 1;
    }
    const groupArea = areaTotal * (rest / frame.parentSize);
    if (rest > 0 && groupArea >= MIN_AREA * 0.5) areas.push(groupArea);
    const sum = areas.reduce((total, value) => total + value, 0);
    if (sum <= 0) continue;
    const scale = areaTotal / sum;
    const rects = squarify(
      areas.map((value) => value * scale),
      frame.rect,
    );
    for (let k = 0; k < rects.length; k++) {
      const rect = rects[k];
      if (rect.w < 1 || rect.h < 1) continue;
      if (k >= shown) {
        const count = ordered.length - shown;
        out.push({
          key: `group:${frame.parentPath}:${frame.depth}`,
          name: `其余 ${count} 项`,
          path: "",
          size: rest,
          ...rect,
          depth: frame.depth,
          color: sunburstAggregateColor(),
          kind: "group",
          isNested: false,
        });
        continue;
      }
      const child = ordered[k];
      const hue = spans.get(child)!;
      const isAggregate = !!child.isAggregate;
      const canDrill =
        !!child.isDir &&
        !isAggregate &&
        !!(child.children && child.children.length) &&
        !!child.path;
      const isNested = canDrill && frame.depth < rings && rect.w >= NEST_W && rect.h >= NEST_H;
      out.push({
        key: child.path || child.name,
        name: child.name,
        path: child.path || "",
        size: child.size || 0,
        ...rect,
        depth: frame.depth,
        color: isAggregate
          ? sunburstAggregateColor()
          : sunburstSegmentColor(hue.mid, frame.depth, !child.isDir),
        kind: isAggregate ? "group" : "node",
        isNested,
        drill: canDrill ? child : undefined,
      });
      if (!isNested) continue;
      const innerW = rect.w - PAD * 2;
      const innerH = rect.h - HEADER - PAD;
      if (innerW < 2 || innerH < 2) continue;
      stack.push({
        items: (child.children || []).filter((item) => (item.size || 0) > 0),
        parentSize: Math.max(child.size || 1, 1),
        rect: { x: rect.x + PAD, y: rect.y + HEADER, w: innerW, h: innerH },
        h0: hue.h0,
        h1: hue.h1,
        depth: frame.depth + 1,
        parentPath: child.path || child.name,
      });
    }
  }
  return out;
}

/** 最深的一块。后画的子块压在父块上面。 */
export function hitTestTreemap(tiles: TreemapTile[], x: number, y: number): TreemapTile | null {
  for (let i = tiles.length - 1; i >= 0; i--) {
    const tile = tiles[i];
    if (x >= tile.x && x < tile.x + tile.w && y >= tile.y && y < tile.y + tile.h) return tile;
  }
  return null;
}
