import type { TreemapTile } from "./treemap-layout";

/**
 * 对齐 SquirrelDisk `TreemapState`：
 * 矩形追赶 k = 1 - exp(-dt * 12)，新块从中心 0.6 倍、透明度 0 长出。
 */
export const TREEMAP_CHASE = 12;
export const TREEMAP_HOVER = 18;

export type DrawnTile = TreemapTile & {
  alpha: number;
  hover: number;
};

type Slot = {
  tile: TreemapTile;
  x: number;
  y: number;
  w: number;
  h: number;
  alpha: number;
  hover: number;
  isAlive: boolean;
};

export type TreemapMotion = {
  setTarget: (tiles: TreemapTile[]) => void;
  step: (dt: number, hotKey: string | null, snap: boolean) => { drawn: DrawnTile[]; isMoving: boolean };
};

export function createTreemapMotion(): TreemapMotion {
  const slots = new Map<string, Slot>();
  let order: string[] = [];

  function setTarget(tiles: TreemapTile[]) {
    for (const slot of slots.values()) slot.isAlive = false;
    order = [];
    for (const tile of tiles) {
      order.push(tile.key);
      const prev = slots.get(tile.key);
      if (prev) {
        prev.isAlive = true;
        prev.tile = tile;
        continue;
      }
      const w = tile.w * 0.6;
      const h = tile.h * 0.6;
      slots.set(tile.key, {
        tile,
        x: tile.x + tile.w / 2 - w / 2,
        y: tile.y + tile.h / 2 - h / 2,
        w,
        h,
        alpha: 0,
        hover: 0,
        isAlive: true,
      });
    }
  }

  function step(dt: number, hotKey: string | null, snap: boolean) {
    const k = snap ? 1 : 1 - Math.exp(-dt * TREEMAP_CHASE);
    const kh = snap ? 1 : 1 - Math.exp(-dt * TREEMAP_HOVER);
    let isMoving = false;
    for (const [key, slot] of slots) {
      if (!slot.isAlive && slot.alpha <= 0.01) {
        slots.delete(key);
        continue;
      }
      const targetHover = slot.tile.key === hotKey ? 1 : 0;
      if (snap) {
        if (!slot.isAlive) {
          slots.delete(key);
          continue;
        }
        slot.x = slot.tile.x;
        slot.y = slot.tile.y;
        slot.w = slot.tile.w;
        slot.h = slot.tile.h;
        slot.alpha = 1;
        slot.hover = targetHover;
        continue;
      }
      if (slot.isAlive) {
        slot.x += (slot.tile.x - slot.x) * k;
        slot.y += (slot.tile.y - slot.y) * k;
        slot.w += (slot.tile.w - slot.w) * k;
        slot.h += (slot.tile.h - slot.h) * k;
        slot.alpha += (1 - slot.alpha) * k;
        const left = Math.hypot(slot.tile.x - slot.x, slot.tile.y - slot.y);
        const right = Math.hypot(slot.tile.x + slot.tile.w - (slot.x + slot.w), slot.tile.y + slot.tile.h - (slot.y + slot.h));
        if (left > 0.3 || right > 0.3 || slot.alpha < 0.99) isMoving = true;
      } else {
        slot.alpha = Math.max(0, slot.alpha - slot.alpha * k * 1.5 - dt);
        if (slot.alpha > 0.01) isMoving = true;
      }
      slot.hover += (targetHover - slot.hover) * kh;
      if (Math.abs(slot.hover - targetHover) > 0.01) isMoving = true;
    }

    const drawn: DrawnTile[] = [];
    for (const slot of slots.values()) {
      if (!slot.isAlive && slot.alpha > 0.01) drawn.push(toDrawn(slot));
    }
    for (const key of order) {
      const slot = slots.get(key);
      if (slot?.isAlive) drawn.push(toDrawn(slot));
    }
    return { drawn, isMoving };
  }

  return { setTarget, step };
}

function toDrawn(slot: Slot): DrawnTile {
  return {
    ...slot.tile,
    x: slot.x,
    y: slot.y,
    w: slot.w,
    h: slot.h,
    alpha: slot.alpha,
    hover: slot.hover,
  };
}

export function mixRgb(from: string, to: readonly [number, number, number], amount: number): string {
  const match = from.match(/rgb\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (!match || amount <= 0) return from;
  const k = Math.min(1, amount);
  const mix = (i: number) => Math.round(Number(match[i + 1]) + (to[i] - Number(match[i + 1])) * k);
  return `rgb(${mix(0)}, ${mix(1)}, ${mix(2)})`;
}
