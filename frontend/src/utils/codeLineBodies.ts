import { highlightFileLines } from "@/utils/codeHighlight";
import { plainCodeLines } from "@/utils/plainCode";
import { splitTextLines } from "@/utils/format";

/** 首屏：纯文本行（快）。 */
export function plainLineBodies(text: string): string[] {
  return plainCodeLines(text);
}

/** 异步高亮后的行；超大文件走 plain。 */
export function highlightLineBodies(text: string, path: string): string[] {
  return highlightFileLines(text, path);
}

/** 估算虚拟列表首屏要挂载的行数（不含高亮）。 */
export function firstPaintLineCount(viewportPx: number, linePx: number, overscan: number): number {
  if (viewportPx <= 0 || linePx <= 0) return overscan * 2;
  return Math.ceil(viewportPx / linePx) + overscan * 2;
}

export function measureFirstPaintBodies(
  text: string,
  path: string,
  visibleLines: number,
): {
  plainMs: number;
  fullHighlightMs: number;
  plainBodies: number;
  fullBodies: number;
} {
  const lines = splitTextLines(text);
  const slice = lines.slice(0, Math.min(visibleLines, lines.length)).join("\n");
  const t0 = performance.now();
  const plainBodies = plainLineBodies(slice);
  const t1 = performance.now();
  const fullBodies = highlightLineBodies(text, path);
  const t2 = performance.now();
  return {
    plainMs: t1 - t0,
    fullHighlightMs: t2 - t1,
    plainBodies: plainBodies.length,
    fullBodies: fullBodies.length,
  };
}
