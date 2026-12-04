/** HTML 转义：纯文本内容只需这三个字符 */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * 纯文本（无语法高亮配置）→ 每行一段 HTML（不含 .ng-line 包装）：
 * 每行转义，# 开头的注释行整行再包 .raw-comment 弱化显示。
 * 空文本返回空数组，面板显示「暂无内容」。
 */
export function plainCodeLines(text: string): string[] {
  if (!text) return [];
  return text.split("\n").map((line) => {
    const escaped = escapeHtml(line);
    return escaped.trimStart().startsWith("#") ? `<span class="raw-comment">${escaped}</span>` : escaped;
  });
}
