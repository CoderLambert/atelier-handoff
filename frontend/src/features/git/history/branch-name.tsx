/**
 * @file 为工作树选择器和分支列表保留长分支名称的首尾。
 * @implementation 末尾十个字符单独排版，空间不足时由 CSS 从中间截断，不改动完整名称和引用值。
 * @updated 2027-01-01T01:00:00+08:00
 */
export function GitBranchName({ name }: { name: string }) {
  if (name.length <= 14) return <span className="truncate">{name}</span>;
  const chars = Array.from(name);
  const split = Math.max(5, chars.length - 10);
  return (
    <span className="git-branch-name">
      <span className="git-branch-prefix">{chars.slice(0, split).join('')}</span>
      <span className="git-branch-suffix">
        <bdi dir="ltr">{chars.slice(split).join('')}</bdi>
      </span>
    </span>
  );
}
