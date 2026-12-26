/**
 * @file 提供面向 AI/MCP 工具调用与 HTTP 执行器的 SSRF 与云元数据端点安全拦截校验。
 * @implementation 对齐 shared/security/url-guard.ts 算法：校验 URL 协议仅限 http/https（或 ws/wss），支持十进制/十六进制/八进制与简写 IPv4 及完整 IPv6（含 IPv4-mapped、IPv4-translated、IPv4-compatible、NAT64、6to4 与链路本地 fe80::/10、AWS fd00:ec2::254），默认阻断云元数据端点并放行本地环回地址。
 * @updated 2026-12-26T00:35:00-06:00
 */

type Ipv4Octets = readonly [number, number, number, number];
type Ipv6Hextets = readonly [number, number, number, number, number, number, number, number];

const CLOUD_METADATA_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  'instance-data',
  'instance-data.ec2.internal',
]);

function normalizeHost(rawHost: string): string {
  const lower = rawHost.trim().toLowerCase();
  if (lower.startsWith('[') && lower.endsWith(']')) {
    return lower.slice(1, -1);
  }
  return lower.replace(/\.+$/u, '');
}

function parseIpv4Part(part: string): number | null {
  if (!part) return null;
  if (/^0x[0-9a-f]+$/iu.test(part)) {
    const value = Number.parseInt(part.slice(2), 16);
    return Number.isSafeInteger(value) ? value : null;
  }
  if (/^0[0-7]+$/u.test(part)) {
    const value = Number.parseInt(part, 8);
    return Number.isSafeInteger(value) ? value : null;
  }
  if (/^\d+$/u.test(part)) {
    const value = Number.parseInt(part, 10);
    return Number.isSafeInteger(value) ? value : null;
  }
  return null;
}

function parseStrictDottedIpv4(host: string): Ipv4Octets | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/u.test(part)) return null;
    const value = Number.parseInt(part, 10);
    if (value < 0 || value > 255) return null;
    nums.push(value);
  }
  const [a, b, c, d] = nums;
  if (a === undefined || b === undefined || c === undefined || d === undefined) return null;
  return [a, b, c, d];
}

function parseIpv4Octets(host: string): Ipv4Octets | null {
  if (!host || host.includes(':')) return null;
  const parts = host.split('.');
  if (parts.length < 1 || parts.length > 4) return null;

  const values: number[] = [];
  for (const part of parts) {
    const parsed = parseIpv4Part(part);
    if (parsed === null || parsed < 0) return null;
    values.push(parsed);
  }

  const last = values[values.length - 1];
  if (last === undefined) return null;

  if (values.length === 1) {
    if (last > 0xffffffff) return null;
    return [(last >>> 24) & 255, (last >>> 16) & 255, (last >>> 8) & 255, last & 255];
  }

  for (let index = 0; index < values.length - 1; index += 1) {
    const octet = values[index];
    if (octet === undefined || octet > 255) return null;
  }

  if (values.length === 2) {
    const a = values[0];
    if (a === undefined || last > 0xffffff) return null;
    return [a, (last >>> 16) & 255, (last >>> 8) & 255, last & 255];
  }

  if (values.length === 3) {
    const a = values[0];
    const b = values[1];
    if (a === undefined || b === undefined || last > 0xffff) return null;
    return [a, b, (last >>> 8) & 255, last & 255];
  }

  const [a, b, c, d] = values;
  if (a === undefined || b === undefined || c === undefined || d === undefined || d > 255) {
    return null;
  }
  return [a, b, c, d];
}

function parseHextetGroups(segment: string): number[] | null {
  if (!segment) return [];
  const rawGroups = segment.split(':');
  const groups: number[] = [];
  for (let index = 0; index < rawGroups.length; index += 1) {
    const group = rawGroups[index];
    if (group === undefined || group === '') return null;
    if (index === rawGroups.length - 1 && group.includes('.')) {
      const ipv4 = parseStrictDottedIpv4(group);
      if (!ipv4) return null;
      groups.push(((ipv4[0] << 8) | ipv4[1]) & 0xffff);
      groups.push(((ipv4[2] << 8) | ipv4[3]) & 0xffff);
    } else {
      if (!/^[0-9a-f]{1,4}$/iu.test(group)) return null;
      groups.push(Number.parseInt(group, 16));
    }
  }
  return groups;
}

function parseIpv6Hextets(host: string): Ipv6Hextets | null {
  const withoutZone = host.split('%')[0] ?? '';
  if (!withoutZone || !withoutZone.includes(':')) return null;

  const halves = withoutZone.split('::');
  if (halves.length > 2) return null;

  let expanded: number[];
  if (halves.length === 2) {
    const left = parseHextetGroups(halves[0] ?? '');
    const right = parseHextetGroups(halves[1] ?? '');
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    expanded = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    const parsed = parseHextetGroups(withoutZone);
    if (!parsed || parsed.length !== 8) return null;
    expanded = parsed;
  }

  const [h0, h1, h2, h3, h4, h5, h6, h7] = expanded;
  if (
    h0 === undefined ||
    h1 === undefined ||
    h2 === undefined ||
    h3 === undefined ||
    h4 === undefined ||
    h5 === undefined ||
    h6 === undefined ||
    h7 === undefined
  ) {
    return null;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7];
}

function hextetsToIpv4(hi: number, lo: number): Ipv4Octets {
  return [(hi >>> 8) & 255, hi & 255, (lo >>> 8) & 255, lo & 255];
}

function extractEmbeddedIpv4(hextets: Ipv6Hextets): Ipv4Octets | null {
  const [h0, h1, h2, h3, h4, h5, h6, h7] = hextets;
  // IPv4-mapped IPv6 ::ffff:0:0/96
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return hextetsToIpv4(h6, h7);
  }
  // IPv4-translated IPv6 ::ffff:0:0:0/96
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0xffff && h5 === 0) {
    return hextetsToIpv4(h6, h7);
  }
  // IPv4-compatible IPv6 ::/96 (excluding :: and ::1)
  if (
    h0 === 0 &&
    h1 === 0 &&
    h2 === 0 &&
    h3 === 0 &&
    h4 === 0 &&
    h5 === 0 &&
    (h6 !== 0 || h7 > 1)
  ) {
    return hextetsToIpv4(h6, h7);
  }
  // NAT64 well-known 64:ff9b::/96 and local-use 64:ff9b:1::/48
  if (
    h0 === 0x0064 &&
    h1 === 0xff9b &&
    (h2 === 0 || h2 === 0x0001) &&
    h3 === 0 &&
    h4 === 0 &&
    h5 === 0
  ) {
    return hextetsToIpv4(h6, h7);
  }
  // 6to4 2002::/16
  if (h0 === 0x2002) {
    return hextetsToIpv4(h1, h2);
  }
  return null;
}

function isBlockedIpv4(octets: Ipv4Octets): boolean {
  const [a, b, c, d] = octets;
  // 169.254.0.0/16 (AWS/GCP/Azure/OpenStack link-local & cloud metadata)
  if (a === 169 && b === 254) return true;
  // Alibaba Cloud metadata 100.100.100.200
  if (a === 100 && b === 100 && c === 100 && d === 200) return true;
  return false;
}

function isCloudMetadataOrLinkLocalIpv6(host: string): boolean {
  const hextets = parseIpv6Hextets(host);
  if (!hextets) return false;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = hextets;
  // AWS EC2 IPv6 IMDS fd00:ec2::254
  if (
    h0 === 0xfd00 &&
    h1 === 0x0ec2 &&
    h2 === 0 &&
    h3 === 0 &&
    h4 === 0 &&
    h5 === 0 &&
    h6 === 0 &&
    h7 === 0x0254
  ) {
    return true;
  }
  // IPv6 link-local fe80::/10
  if ((h0 & 0xffc0) === 0xfe80) return true;

  const embedded = extractEmbeddedIpv4(hextets);
  if (embedded) return isBlockedIpv4(embedded);
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  const host = normalizeHost(ip);
  if (!host) return false;
  const ipv4 = parseIpv4Octets(host);
  if (ipv4) return isBlockedIpv4(ipv4);
  if (host.includes(':')) return isCloudMetadataOrLinkLocalIpv6(host);
  return false;
}

export function isIpLiteralHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  return parseIpv4Octets(host) !== null || parseIpv6Hextets(host) !== null;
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
    if (
      CLOUD_METADATA_HOSTNAMES.has(host) ||
      host.endsWith('.metadata.google.internal') ||
      host.endsWith('.metadata.goog')
    ) {
      return {
        allowed: false,
        reason: `Blocked SSRF target "${parsed.hostname}" (cloud metadata endpoint is restricted).`,
      };
    }

    const ipv4 = parseIpv4Octets(host);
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
