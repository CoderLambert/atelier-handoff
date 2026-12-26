/**
 * @file 提供分支编排共用的 Git 引用名称校验与 POSIX Shell 参数转义工具。
 * @implementation 按 git-check-ref-format 规则离线校验分支/远端名称，并在生成可复制终端命令时对含元字符的参数执行单引号转义，防止复制粘贴命令注入。
 * @updated 2026-12-23T01:55:00+08:00
 */

const safeShellArgPattern = /^[A-Za-z0-9_./:@%+=,-]+$/;

export function isValidGitRefName(value: string): boolean {
  if (!value || value === 'HEAD' || value === '@' || value.startsWith('-')) return false;
  if (value.startsWith('/') || value.endsWith('/') || value.endsWith('.')) return false;
  if (value.includes('..') || value.includes('@{') || value.includes('//')) return false;

  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    // Reject ASCII control characters, DEL, whitespace, and git-check-ref-format forbidden chars.
    if (code <= 0x20 || code === 0x7f) return false;
    const ch = value[i];
    if (
      ch === '~' ||
      ch === '^' ||
      ch === ':' ||
      ch === '?' ||
      ch === '*' ||
      ch === '[' ||
      ch === '\\'
    ) {
      return false;
    }
  }

  for (const segment of value.split('/')) {
    if (!segment || segment.startsWith('.') || segment.endsWith('.lock')) return false;
  }

  return true;
}

export function quoteShellArg(value: string): string {
  if (value.length > 0 && safeShellArgPattern.test(value)) {
    return value;
  }
  return `'${value.replaceAll("'", "'\\''")}'`;
}
