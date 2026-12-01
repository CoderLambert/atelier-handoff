/**
 * @file 规范化桌面运行时与子进程的代理环境变量，确保 Node fetch 与本地回环流量协同工作。
 * @implementation 解析 Electron 系统代理字符串，补全 ALL_PROXY 与 NODE_USE_ENV_PROXY，并强制将本地回环地址加入 NO_PROXY。
 * @updated 2026-12-01T22:46:00+08:00
 */

const LOOPBACK_NO_PROXY_ENTRIES = ['127.0.0.1', 'localhost', '::1'] as const;

function firstNonEmpty(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

function isValidProxyUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    return (
      ['http:', 'https:', 'socks:', 'socks4:', 'socks5:', 'socks5h:'].includes(parsed.protocol) &&
      Boolean(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export function parseElectronProxyString(proxyResult: string): string | undefined {
  for (const rawDirective of proxyResult.split(';')) {
    const directive = rawDirective.trim();
    if (!directive || /^DIRECT$/iu.test(directive)) continue;
    const match = /^(PROXY|HTTP|HTTPS|SOCKS5|SOCKS4|SOCKS)\s+(\S+)$/iu.exec(directive);
    if (!match) continue;
    const schemeKeyword = match[1]?.toUpperCase();
    const hostPort = match[2];
    if (!schemeKeyword || !hostPort) continue;
    const protocol =
      schemeKeyword === 'HTTPS'
        ? 'https'
        : schemeKeyword === 'SOCKS4'
          ? 'socks4'
          : schemeKeyword === 'SOCKS5' || schemeKeyword === 'SOCKS'
            ? 'socks5'
            : 'http';
    const candidate = `${protocol}://${hostPort}`;
    if (isValidProxyUrl(candidate)) return candidate;
  }
  return undefined;
}

export function mergeNoProxy(
  existing: string | undefined,
  requiredEntries: readonly string[] = LOOPBACK_NO_PROXY_ENTRIES,
): string {
  const entries = (existing ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const seen = new Set(entries.map((entry) => entry.toLowerCase()));
  for (const required of requiredEntries) {
    const normalized = required.toLowerCase();
    if (!seen.has(normalized)) {
      entries.push(required);
      seen.add(normalized);
    }
  }
  return entries.join(',');
}

export function ensureLoopbackNoProxy(env: NodeJS.ProcessEnv): void {
  const hasProxy = Boolean(
    firstNonEmpty(
      env.HTTPS_PROXY,
      env.https_proxy,
      env.HTTP_PROXY,
      env.http_proxy,
      env.ALL_PROXY,
      env.all_proxy,
    ),
  );
  if (!hasProxy) return;
  const merged = mergeNoProxy(firstNonEmpty(env.NO_PROXY, env.no_proxy));
  env.NO_PROXY = merged;
  if (env.no_proxy !== undefined) {
    env.no_proxy = merged;
  }
}

export function applyRuntimeProxyEnvironment(
  env: NodeJS.ProcessEnv,
  systemProxyUrl?: string,
): void {
  const existingHttps = firstNonEmpty(env.HTTPS_PROXY, env.https_proxy);
  const existingHttp = firstNonEmpty(env.HTTP_PROXY, env.http_proxy);
  const fallbackProxy = firstNonEmpty(env.ALL_PROXY, env.all_proxy, systemProxyUrl);

  if (!existingHttps && fallbackProxy) {
    env.HTTPS_PROXY = fallbackProxy;
  }
  if (!existingHttp && fallbackProxy) {
    env.HTTP_PROXY = fallbackProxy;
  }

  const hasHttpOrHttpsProxy = Boolean(
    firstNonEmpty(env.HTTPS_PROXY, env.https_proxy, env.HTTP_PROXY, env.http_proxy),
  );
  if (!hasHttpOrHttpsProxy) return;

  if (env.NODE_USE_ENV_PROXY === undefined) {
    env.NODE_USE_ENV_PROXY = '1';
  }
  ensureLoopbackNoProxy(env);
}
