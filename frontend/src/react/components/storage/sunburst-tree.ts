import type { SunburstNode } from "./sunburst-types";

export type SunburstCrumb = { name: string; path: string };

/** 按 path 在已加载树里找节点（空 path 或与根相同则返回根）。 */
export function findSunburstNode(root: SunburstNode, path: string): SunburstNode | null {
  if (!path || path === root.path) return root;
  const queue = [...(root.children || [])];
  while (queue.length) {
    const n = queue.shift()!;
    if (n.path === path) return n;
    if (n.children?.length) queue.push(...n.children);
  }
  return null;
}

/** 从 node 向下已展开的最大层数（无 children 为 0）。 */
export function sunburstChildDepth(node: SunburstNode | null | undefined): number {
  if (!node?.children?.length) return 0;
  let max = 0;
  for (const c of node.children) {
    max = Math.max(max, sunburstChildDepth(c));
  }
  return 1 + max;
}

/** 把 subtree 接到 root 的 path 处；path 空则整体替换。返回新根。 */
export function graftSunburstNode(root: SunburstNode, path: string, subtree: SunburstNode): SunburstNode {
  if (!path || path === root.path) {
    return {
      ...subtree,
      freeBytes: subtree.freeBytes ?? root.freeBytes,
      children: subtree.children ?? root.children,
    };
  }
  return mapSunburstNode(root, (n) => {
    if (n.path !== path) return n;
    return {
      ...n,
      name: subtree.name || n.name,
      size: subtree.size || n.size,
      isDir: subtree.isDir ?? n.isDir,
      isAggregate: subtree.isAggregate,
      freeBytes: subtree.freeBytes,
      children: subtree.children ?? n.children,
    };
  });
}

function mapSunburstNode(node: SunburstNode, map: (n: SunburstNode) => SunburstNode): SunburstNode {
  const next = map(node);
  if (!next.children?.length) return next;
  let changed = next !== node;
  const kids = next.children.map((c) => {
    const mapped = mapSunburstNode(c, map);
    if (mapped !== c) changed = true;
    return mapped;
  });
  if (!changed && next === node) return node;
  return { ...next, children: kids };
}

/** 识别路径分隔符：Windows 盘符或含 `\` 时用反斜杠。 */
export function pathSeparator(path: string): "/" | "\\" {
  if (/^[A-Za-z]:/.test(path) || path.includes("\\")) return "\\";
  return "/";
}

/**
 * 拆分跨平台路径：保留 Windows 盘符根（`C:\`）与 Unix 根（`/`）。
 * 返回 rootPrefix（可为空）与后续段。
 */
export function splitStoragePath(path: string): { rootPrefix: string; parts: string[]; sep: "/" | "\\" } {
  if (!path) return { rootPrefix: "", parts: [], sep: "/" };
  const sep = pathSeparator(path);
  const win = path.match(/^([A-Za-z]:)([\\/]*)(.*)$/);
  if (win) {
    const rootPrefix = `${win[1].toUpperCase()}\\`;
    const parts = (win[3] || "").split(/[\\/]/).filter(Boolean);
    return { rootPrefix, parts, sep: "\\" };
  }
  if (path.startsWith("/")) {
    return { rootPrefix: "/", parts: path.split("/").filter(Boolean), sep: "/" };
  }
  return { rootPrefix: "", parts: path.split(/[\\/]/).filter(Boolean), sep };
}

/** 路径段的展示名：盘符根保留 `C:\`，其余取最后一段。 */
export function storagePathBaseName(path: string): string {
  if (!path) return "";
  const { rootPrefix, parts } = splitStoragePath(path);
  if (parts.length === 0) return rootPrefix || path;
  return parts[parts.length - 1];
}

/**
 * 中间省略路径：优先保留开头盘符/首段与末尾目录。
 * 同时支持 `/` 与 `\`。
 */
export function middleTruncatePath(path: string, maxChars = 42): string {
  if (!path || path.length <= maxChars) return path;
  const { rootPrefix, parts, sep } = splitStoragePath(path);
  if (parts.length === 0) {
    if (path.length <= maxChars) return path;
    return `${path.slice(0, Math.max(1, maxChars - 1))}…`;
  }

  const ellipsis = "…";
  const join = (head: string[], tail: string[]) => {
    const body = [...head, ...(tail.length ? [ellipsis, ...tail] : head.length < parts.length ? [ellipsis] : [])];
    if (rootPrefix === "/") return `/${body.join("/")}`;
    if (rootPrefix) return rootPrefix + body.join(sep);
    return body.join(sep);
  };

  // 尽量保留首段 + 末段，再往中间加
  let headCount = Math.min(1, parts.length);
  let tailCount = Math.min(1, parts.length - headCount);
  let best = join(parts.slice(0, headCount), parts.slice(parts.length - tailCount));

  const fits = (s: string) => s.length <= maxChars;
  if (!fits(best)) {
    // 极窄：只留末段
    const onlyLast = join([], [parts[parts.length - 1]]);
    if (fits(onlyLast)) return onlyLast;
    const last = parts[parts.length - 1];
    const budget = Math.max(4, maxChars - (rootPrefix === "/" ? 1 : rootPrefix.length) - 1);
    return `${rootPrefix === "/" ? "/" : rootPrefix}${ellipsis}${last.slice(-Math.max(1, budget - 1))}`;
  }

  // 在长度允许时多留几段
  while (headCount + tailCount < parts.length) {
    const tryHead = headCount + 1;
    if (tryHead + tailCount <= parts.length) {
      const candidate = join(parts.slice(0, tryHead), parts.slice(parts.length - tailCount));
      if (!fits(candidate)) break;
      headCount = tryHead;
      best = candidate;
      continue;
    }
    break;
  }
  while (headCount + tailCount < parts.length) {
    const tryTail = tailCount + 1;
    if (headCount + tryTail <= parts.length) {
      const candidate = join(parts.slice(0, headCount), parts.slice(parts.length - tryTail));
      if (!fits(candidate)) break;
      tailCount = tryTail;
      best = candidate;
      continue;
    }
    break;
  }
  return best;
}

function buildCumulativePaths(viewPath: string): string[] {
  const { rootPrefix, parts, sep } = splitStoragePath(viewPath);
  if (!rootPrefix && parts.length === 0) return [];
  const out: string[] = [];
  if (rootPrefix && rootPrefix !== "/") {
    out.push(rootPrefix);
  }
  let cur = rootPrefix === "/" ? "" : rootPrefix.replace(/[\\/]+$/, "");
  for (const part of parts) {
    if (rootPrefix === "/") {
      cur = `${cur}/${part}`;
      out.push(cur);
    } else if (rootPrefix) {
      cur = cur ? `${cur}${sep}${part}` : `${rootPrefix}${part}`;
      // 统一盘符根后的路径用反斜杠
      out.push(cur.includes("/") && sep === "\\" ? cur.replace(/\//g, "\\") : cur);
    } else {
      cur = cur ? `${cur}${sep}${part}` : part;
      out.push(cur);
    }
  }
  return out;
}

/** 沿树真实父子关系回溯面包屑；找不到时再按路径拆分兜底。 */
export function sunburstCrumbsFromTree(
  root: SunburstNode,
  viewPath: string,
  rootLabel = "本机",
): SunburstCrumb[] {
  const rootPath = root.path || "";
  const out: SunburstCrumb[] = [{ name: rootLabel, path: rootPath }];
  if (!viewPath || viewPath === rootPath) return out;

  const chain: SunburstNode[] = [];
  const walk = (node: SunburstNode, trail: SunburstNode[]): boolean => {
    const next = [...trail, node];
    if (node.path === viewPath) {
      chain.push(...next);
      return true;
    }
    for (const child of node.children || []) {
      if (walk(child, next)) return true;
    }
    return false;
  };

  if (walk(root, [])) {
    return chain.map((n, i) => ({
      name: i === 0 ? rootLabel : n.name || storagePathBaseName(n.path) || n.path,
      path: n.path || "",
    }));
  }

  // 兜底：按 / 与 \ 拆分，能在树里命中的段用真实节点名
  for (const cur of buildCumulativePaths(viewPath)) {
    if (rootPath && (cur === rootPath || (rootPath !== "/" && cur.length < rootPath.length))) continue;
    if (cur === rootPath) continue;
    const n = findSunburstNode(root, cur);
    out.push({ name: n?.name || storagePathBaseName(cur) || cur, path: cur });
  }
  return out;
}
