/**
 * @file 对运行诊断和恢复上下文中的凭据统一脱敏。
 * @implementation 清理环境及 Provider 密钥、GitLab 令牌和跨协议 URL 用户信息，按诊断与恢复边界处理 HTTP 查询参数。
 * @updated 2027-01-01T00:34:00+08:00
 */
const tokenEnvironmentKeys = [
  'ATELIER_GATEWAY_TOKEN',
  'ATELIER_MAGPIE_TOKEN',
  'ATELIER_MANAGED_GATEWAY_TOKEN',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_API_KEY',
] as const;

const dynamicSecretSources = new Set<() => readonly string[]>();

export function registerSecretSource(getter: () => readonly string[]): () => void {
  dynamicSecretSources.add(getter);
  return () => {
    dynamicSecretSources.delete(getter);
  };
}

function checkpointUrl(raw: string): string {
  try {
    const url = new URL(raw);
    url.username = '';
    url.password = '';
    url.search = '';
    url.hash = '';
    return url.href;
  } catch {
    return '[redacted URL]';
  }
}

export function redactSecrets(
  value: string,
  mode: 'diagnostic' | 'checkpoint',
  env: Readonly<NodeJS.ProcessEnv> = process.env,
): string {
  const checkpoint = mode === 'checkpoint';
  const hidden = checkpoint ? '[redacted]' : '[已隐藏]';
  const key = checkpoint ? '[redacted key]' : hidden;
  const token = checkpoint ? '[redacted token]' : hidden;
  // Scrub multiline secrets before parsing URL-shaped text inside them.
  let safe = value.replace(
    /-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,
    key,
  );
  // Read values at call time and match longer overlapping values first.
  const configuredTokens = [
    ...tokenEnvironmentKeys.map((name) => env[name]),
    ...Array.from(dynamicSecretSources, (source) => source()).flat(),
  ]
    .filter((entry): entry is string => Boolean(entry))
    .sort((left, right) => right.length - left.length);
  for (const secret of configuredTokens) safe = safe.replaceAll(secret, () => hidden);
  if (checkpoint) safe = safe.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  // Scan the scheme backwards from :// to avoid rescanning long runs of plain text.
  // Userinfo ends at the last @ in the authority, never in a path, query or fragment.
  safe = safe.replace(/(?<=[a-z][a-z\d+.-]*:\/\/)[^\s/?#<>"]+@/gi, checkpoint ? '' : `${hidden}@`);
  if (checkpoint) {
    safe = safe.replace(/https?:\/\/[^\s<>"']+/gi, checkpointUrl);
  } else {
    safe = safe.replace(/([?&](?:token|key|api_key|access_token)=)[^&\s]+/gi, `$1${hidden}`);
  }
  safe = safe
    .replace(
      /((?:api[_-]?key|access[_-]?token|auth[_-]?token|password|passwd|secret|authorization)\s*["']?\s*[:=]\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|(?:Bearer|Basic)\s+[^\s,"';]+|["']?[^\s,"';<>&]+)/gi,
      `$1${hidden}`,
    )
    .replace(/\b(Bearer|Basic)\s+[^\s"',;]+/gi, `$1 ${hidden}`)
    .replace(/\b(?:sk-|sk_ant_)[A-Za-z0-9_-]{8,}/g, token)
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, token)
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, key)
    .replace(/\b(?:gh[pousr]_|github_pat_|glpat-|xox[baprs]-)[A-Za-z0-9_-]{12,}/gi, token);

  return safe;
}
