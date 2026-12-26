/**
 * @file 递归展开 CSS 文件中的相对路径 @import 语句，返回合并后的完整样式文本。
 * @implementation 供前端静态守卫测试读取拆分后的 styles.css、workbench-shell.css 等入口样式，保留非相对路径（如 tailwindcss）导入原样并通过 visited 集合防止循环导入。
 * @updated 2026-12-26T04:18:00-08:00
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const RELATIVE_CSS_IMPORT_RE = /@import\s+(?:url\(\s*)?['"](\.{1,2}\/[^'"]+)['"]\s*\)?[^;]*;/g;

export function readResolvedCss(entryPath: string, visited: Set<string> = new Set()): string {
  const canonicalPath = resolve(entryPath);
  if (visited.has(canonicalPath)) {
    return '';
  }
  visited.add(canonicalPath);
  const source = readFileSync(canonicalPath, 'utf8');
  const baseDir = dirname(canonicalPath);
  return source.replace(RELATIVE_CSS_IMPORT_RE, (_match, relPath: string) => {
    const childPath = resolve(baseDir, relPath);
    return readResolvedCss(childPath, visited);
  });
}
