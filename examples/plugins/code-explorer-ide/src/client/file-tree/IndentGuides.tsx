/**
 * @file 文件树缩进参考线纯展示组件。
 * @implementation 按节点层级渲染固定步进的垂直缩进参考线，保持 FileTreeList 职责精简。
 * @updated 2026-12-28T14:07:00-08:00
 */
export function IndentGuides({ depth }: { readonly depth: number }) {
  if (depth <= 0) return null;
  const guides = [];
  for (let i = 0; i < depth; i += 1) {
    guides.push(
      <span
        key={i}
        className="ce-indent-guide"
        style={{ left: `${i * 14 + 13}px` }}
        aria-hidden="true"
      />,
    );
  }
  return <>{guides}</>;
}
