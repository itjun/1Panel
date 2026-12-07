import type { SunburstNode } from "./sunburst-types";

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

/** 根据当前 path 从整树拼面包屑（根只出现一次）。 */
export function sunburstCrumbsFromTree(
  root: SunburstNode,
  viewPath: string,
  rootLabel = "本机",
): { name: string; path: string }[] {
  const rootPath = root.path || "";
  const out: { name: string; path: string }[] = [{ name: rootLabel, path: rootPath }];
  if (!viewPath || viewPath === rootPath) return out;
  const parts = viewPath.split("/").filter(Boolean);
  let cur = "";
  for (const part of parts) {
    cur += "/" + part;
    if (rootPath && rootPath !== "/" && (rootPath === cur || cur.length < rootPath.length)) {
      continue;
    }
    if (cur === rootPath) continue;
    const n = findSunburstNode(root, cur);
    out.push({ name: n?.name || part, path: cur });
  }
  return out;
}
