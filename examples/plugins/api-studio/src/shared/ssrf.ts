/**
 * @file 提供面向 AI/MCP 工具调用的 SSRF 与云元数据端点安全拦截校验。
 * @implementation 校验 URL 协议仅限 http/https，并在 AI 调用场景下默认阻断 AWS/GCP/Azure/Alibaba Cloud 等云元数据地址及链路本地 169.254.0.0/16、fe80::/10、fd00:ec2::254 与完整 IPv4-mapped IPv6（含 DNS 解析结果 IP 校验），同时放行 localhost/127.0.0.1 以便本地联调。
 * @updated 2026-12-18T12:41:00-08:00
 */

const BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  'instance-data.ec2.internal',
  '169.254.169.254',
  '169.254.170.2',
  '100.100.100.200',
  'fd00:ec2::254',
  '[fd00:ec2::254]',
]);

function normalizeHost(rawHost: string): string {
  const lower = rawHost.trim().toLowerCase();
  if (lower.startsWith('[') && lower.endsWith(']')) {
    return lower.slice(1, -1);
  }
  return lower.replace(/\.+$/u, '');
}

function parseIpv4(host: string): [number, number, number, number] | null {
  const parts = host.split('.');
  if (parts.length === 4 && parts.every((p) => /^\d{1,3}$/u.test(p))) {
    const nums = parts.map((p) => Number(p));
    if (nums.every((n) => n >= 0 && n <= 255)) {
      return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
    }
  }
  if (/^(?:0x[0-9a-f]+|\d+)$/iu.test(host)) {
    const n = Number(host);
    if (Number.isInteger(n) && n >= 0 && n <= 0xffffffff) {
      return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    }
  }
  return null;
}

function parseIpv4MappedHex(mapped: string): [number, number, number, number] | null {
  // Handle two 16-bit hex groups like a9fe:a9fe or a9fe:101
  const match = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/iu.exec(mapped);
  if (!match) return null;
  const hi = Number.parseInt(match[1]!, 16);
  const lo = Number.parseInt(match[2]!, 16);
  if (Number.isNaN(hi) || Number.isNaN(lo)) return null;
  return [(hi >>> 8) & 255, hi & 255, (lo >>> 8) & 255, lo & 255];
}

function isBlockedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b, c, d] = octets;
  // 169.254.0.0/16 (AWS/GCP/Azure link-local & cloud metadata)
  if (a === 169 && b === 254) return true;
  // Alibaba Cloud metadata 100.100.100.200
  if (a === 100 && b === 100 && c === 100 && d === 200) return true;
  return false;
}

function isCloudMetadataOrLinkLocalIpv6(host: string): boolean {
  // Strip optional zone id (e.g. fe80::1%eth0)
  const clean = host.toLowerCase().split('%')[0] ?? '';
  if (clean === 'fd00:ec2::254') return true;
  // fe80::/10 covers fe80: through febf:
  if (/^fe[89ab][0-9a-f]:/u.test(clean)) {
    return true;
  }
  // IPv4-mapped IPv6 like ::ffff:169.254.1.1 or ::ffff:a9fe:101 or 0:0:0:0:0:ffff:...
  const ffffIdx = clean.lastIndexOf(':ffff:');
  if (clean.startsWith('::ffff:') || ffffIdx !== -1) {
    const mapped = clean.startsWith('::ffff:')
      ? clean.slice('::ffff:'.length)
      : clean.slice(ffffIdx + ':ffff:'.length);
    const v4 = parseIpv4(mapped) ?? parseIpv4MappedHex(mapped);
    if (v4 && isBlockedIpv4(v4)) return true;
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const host = normalizeHost(ip);
  const ipv4 = parseIpv4(host);
  if (ipv4) return isBlockedIpv4(ipv4);
  if (host.includes(':')) return isCloudMetadataOrLinkLocalIpv6(host);
  return false;
}

export function isIpLiteralHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  return parseIpv4(host) !== null || host.includes(':');
}

export interface UrlSafetyResult {
  allowed: boolean;
  reason?: string;
  parsed?: URL;
}

export function validateRequestUrlSafety(
  rawUrl: string,
  options?: { blockCloudMetadata?: boolean; allowedProtocols?: readonly string[] },
): UrlSafetyResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Request URL is required.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { allowed: false, reason: `Invalid URL format: ${trimmed}` };
  }

  const allowedProtocols = options?.allowedProtocols ?? ['http:', 'https:'];
  if (!allowedProtocols.includes(parsed.protocol)) {
    const label = allowedProtocols.map((p) => `${p}//`).join(' and ');
    return {
      allowed: false,
      reason: `Unsupported URL protocol "${parsed.protocol}". Only ${label} are allowed.`,
    };
  }

  if (options?.blockCloudMetadata !== false) {
    const host = normalizeHost(parsed.hostname);
    if (BLOCKED_HOSTNAMES.has(host) || host.endsWith('.metadata.google.internal')) {
      return {
        allowed: false,
        reason: `Blocked SSRF target "${parsed.hostname}" (cloud metadata endpoint is restricted).`,
      };
    }

    const ipv4 = parseIpv4(host);
    if (ipv4 && isBlockedIpv4(ipv4)) {
      return {
        allowed: false,
        reason: `Blocked SSRF target "${parsed.hostname}" (link-local / cloud metadata IP is restricted).`,
      };
    }

    if (host.includes(':') && isCloudMetadataOrLinkLocalIpv6(host)) {
      return {
        allowed: false,
        reason: `Blocked SSRF target "${parsed.hostname}" (link-local / cloud metadata IPv6 is restricted).`,
      };
    }
  }

  return { allowed: true, parsed };
}

export function validateWebSocketUrlSafety(
  rawUrl: string,
  options?: { blockCloudMetadata?: boolean },
): UrlSafetyResult {
  return validateRequestUrlSafety(rawUrl, {
    blockCloudMetadata: options?.blockCloudMetadata,
    allowedProtocols: ['ws:', 'wss:'],
  });
}
