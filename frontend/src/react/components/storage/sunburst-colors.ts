/**
 * 扇区色直接移植 SquirrelDisk `src/ui/theme.rs`：
 * 亮色 = Paper wheel，暗色 = Hazelnut wheel；
 * 按扇区角中点在色轮上插值，再按环深微调明度/饱和度（segment_color）。
 */

import { readThemeColor } from "../../lib/utils";

type RGB = readonly [number, number, number];

/** SquirrelDisk Theme "Paper".wheel */
export const SUNBURST_WHEEL_LIGHT: readonly RGB[] = [
  [0x3f, 0x7c, 0xac],
  [0x6a, 0x5a, 0xcd],
  [0xb0, 0x4f, 0xb6],
  [0xe0, 0x5a, 0x7a],
  [0xe8, 0x7a, 0x3c],
  [0xe8, 0xb4, 0x2c],
  [0x9c, 0xc0, 0x3a],
  [0x3f, 0xad, 0x6a],
  [0x2a, 0xa8, 0xa8],
];

/** SquirrelDisk Theme "Hazelnut".wheel */
export const SUNBURST_WHEEL_DARK: readonly RGB[] = [
  [0x39, 0x6b, 0xff],
  [0x8b, 0x4d, 0xff],
  [0xd9, 0x46, 0xef],
  [0xff, 0x4f, 0x9a],
  [0xff, 0x70, 0x5a],
  [0xff, 0xb3, 0x47],
  [0xff, 0xe4, 0x5c],
  [0xb8, 0xf0, 0x4a],
  [0x4c, 0xe0, 0x6a],
  [0x2f, 0xd8, 0xc0],
  [0x3a, 0xc8, 0xff],
];

function isDarkTheme(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("dark");
}

function wheel(): readonly RGB[] {
  return isDarkTheme() ? SUNBURST_WHEEL_DARK : SUNBURST_WHEEL_LIGHT;
}

function depthLight(): number {
  // Paper -0.02；Hazelnut +0.03
  return isDarkTheme() ? 0.03 : -0.02;
}

function rgbCss(r: number, g: number, b: number): string {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}

function lerpRgb(a: RGB, b: RGB, t: number): RGB {
  const u = Math.min(1, Math.max(0, t));
  return [
    a[0] + (b[0] - a[0]) * u,
    a[1] + (b[1] - a[1]) * u,
    a[2] + (b[2] - a[2]) * u,
  ];
}

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (Math.abs(max - min) < 1e-6) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === R) h = (G - B) / d + (G < B ? 6 : 0);
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): RGB {
  const S = Math.min(1, Math.max(0, s));
  const L = Math.min(1, Math.max(0, l));
  if (S === 0) {
    const v = L * 255;
    return [v, v, v];
  }
  const hue = (p: number, q: number, t0: number) => {
    let t = t0;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 0.5) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = L < 0.5 ? L * (1 + S) : L + S - L * S;
  const p = 2 * L - q;
  return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
}

/** 色轮循环插值，t ∈ [0,1)。对齐 Theme::wheel_at */
export function sunburstWheelAt(t: number): string {
  const w = wheel();
  const n = w.length;
  const x = ((t % 1) + 1) % 1 * n;
  const i = Math.floor(x) % n;
  const j = (i + 1) % n;
  const [r, g, b] = lerpRgb(w[i], w[j], x - Math.floor(x));
  return rgbCss(r, g, b);
}

/** 扇区最终色：角中点 + 环深。对齐 Theme::segment_color */
export function sunburstSegmentColor(mid: number, depth: number, isFile: boolean): string {
  const w = wheel();
  const n = w.length;
  const x = ((mid % 1) + 1) % 1 * n;
  const i = Math.floor(x) % n;
  const j = (i + 1) % n;
  const base = lerpRgb(w[i], w[j], x - Math.floor(x));
  const [h, s, l] = toHsl(base[0], base[1], base[2]);
  const d = Math.max(0, depth - 1);
  const dl = depthLight();
  let l2 = l + d * dl;
  let s2 = s * (1 - d * 0.025);
  if (isFile) {
    l2 += 0.04 * Math.sign(dl || 1);
    s2 *= 0.85;
  }
  const [r, g, b] = fromHsl(h, s2, Math.min(0.88, Math.max(0.12, l2)));
  return rgbCss(r, g, b);
}

/** 「其余项」聚合色。对齐 Theme::aggregate_color 的观感 */
export function sunburstAggregateColor(): string {
  return isDarkTheme() ? "rgb(72, 64, 86)" : "rgb(196, 188, 176)";
}

function cssToRgb(value: string, fallback: RGB): RGB {
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (!hex) return fallback;
  const n = Number.parseInt(hex[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 可用空间：lerp(canvas, line-strong, 0.32)，对齐 SquirrelDisk lerp(bg_top, text_faint, 0.32)。 */
export function sunburstFreeColor(): string {
  const dark = isDarkTheme();
  const bg = cssToRgb(readThemeColor("--color-canvas", dark ? "#181818" : "#f7f8fc"), dark ? [24, 24, 24] : [247, 248, 252]);
  const faint = cssToRgb(readThemeColor("--color-line-strong", dark ? "#5e5e5e" : "#d5dde6"), dark ? [94, 94, 94] : [213, 221, 230]);
  const [r, g, b] = lerpRgb(bg, faint, 0.32);
  return rgbCss(r, g, b);
}

/** @deprecated 保留给旧调用；新布局请用 sunburstSegmentColor(mid, …) */
export function sunburstWheelColor(index: number): string {
  const w = wheel();
  const rgb = w[((index % w.length) + w.length) % w.length];
  return rgbCss(rgb[0], rgb[1], rgb[2]);
}

export const SUNBURST_FREE_COLOR = "var(--color-line-strong)";
export const SUNBURST_AGGREGATE_COLOR = "var(--color-muted)";
