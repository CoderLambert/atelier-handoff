/**
 * @file 提供全仓单源 URL 解析、环回地址、云元数据与工作台管理端口安全判定原语。
 * @implementation 纯 TypeScript 实现（兼容 Node/Electron/浏览器），统一解析 IPv4（含十进制/十六进制/八进制与简写）与 IPv6（含 IPv4-mapped、IPv4-translated、IPv4-compatible、NAT64、6to4 与链路本地地址）。
 * @updated 2026-12-26T03:30:00-06:00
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

const WORKBENCH_NETWORK_PROTOCOLS = new Set(['http:', 'https:', 'ws:', 'wss:']);

export function tryParseUrl(raw: string): URL | null {
  if (!raw || !raw.trim()) return null;
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function normalizeHost(rawHost: string): string {
  const trimmed = rawHost.trim().toLowerCase();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed.slice(1, -1);
  }
  return trimmed.replace(/\.+$/u, '');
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

  for (let index = 0; index < values.length - 1; index++) {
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
  for (let index = 0; index < rawGroups.length; index++) {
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

function extractEmbeddedIpv4(
  hextets: Ipv6Hextets,
  options: { includeTransitionPrefixes: boolean },
): Ipv4Octets | null {
  const [h0, h1, h2, h3, h4, h5, h6, h7] = hextets;
  // IPv4-mapped IPv6 ::ffff:0:0/96
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0xffff) {
    return hextetsToIpv4(h6, h7);
  }
  // IPv4-translated IPv6 ::ffff:0:0:0/96
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0xffff && h5 === 0) {
    return hextetsToIpv4(h6, h7);
  }
  // IPv4-compatible IPv6 ::/96 (require non-zero upper 16 bits so ::2..::ffff stay non-IPv4)
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0 && h6 !== 0) {
    return hextetsToIpv4(h6, h7);
  }
  if (!options.includeTransitionPrefixes) return null;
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

function isLoopbackIpv4(octets: Ipv4Octets): boolean {
  const [a] = octets;
  return a === 127 || a === 0;
}

function isCloudMetadataIpv4(octets: Ipv4Octets): boolean {
  const [a, b, c, d] = octets;
  // 169.254.0.0/16 (AWS/GCP/Azure/OpenStack link-local & cloud metadata)
  if (a === 169 && b === 254) return true;
  // Alibaba Cloud metadata 100.100.100.200
  if (a === 100 && b === 100 && c === 100 && d === 200) return true;
  return false;
}

export function isLoopbackOrLocalhostHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (!host) return false;
  if (host === 'localhost' || host.endsWith('.localhost')) return true;

  const ipv4 = parseIpv4Octets(host);
  if (ipv4) return isLoopbackIpv4(ipv4);

  if (host.includes(':')) {
    const hextets = parseIpv6Hextets(host);
    if (!hextets) return false;
    const [h0, h1, h2, h3, h4, h5, h6, h7] = hextets;
    const allZeroPrefix =
      h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0 && h6 === 0;
    if (allZeroPrefix && (h7 === 0 || h7 === 1)) return true;

    const embedded = extractEmbeddedIpv4(hextets, { includeTransitionPrefixes: false });
    if (embedded) return isLoopbackIpv4(embedded);
  }

  return false;
}

export function isCloudMetadataIpOrHost(hostOrIp: string): boolean {
  const host = normalizeHost(hostOrIp);
  if (!host) return false;

  if (
    CLOUD_METADATA_HOSTNAMES.has(host) ||
    host.endsWith('.metadata.google.internal') ||
    host.endsWith('.metadata.goog')
  ) {
    return true;
  }

  const ipv4 = parseIpv4Octets(host);
  if (ipv4) return isCloudMetadataIpv4(ipv4);

  if (host.includes(':')) {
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

    const embedded = extractEmbeddedIpv4(hextets, { includeTransitionPrefixes: true });
    if (embedded) return isCloudMetadataIpv4(embedded);
  }

  return false;
}

function effectivePort(url: URL): string {
  if (url.port) return url.port;
  if (url.protocol === 'http:' || url.protocol === 'ws:') return '80';
  if (url.protocol === 'https:' || url.protocol === 'wss:') return '443';
  return '';
}

export function isWorkbenchAdminTarget(
  rawUrl: string,
  workbenchOrigin: string | undefined,
): boolean {
  if (!workbenchOrigin) return false;
  const target = tryParseUrl(rawUrl);
  const origin = tryParseUrl(workbenchOrigin);
  if (!target || !origin) return false;
  if (!WORKBENCH_NETWORK_PROTOCOLS.has(target.protocol)) return false;

  const targetPort = effectivePort(target);
  const originPort = effectivePort(origin);
  if (!targetPort || targetPort !== originPort) return false;

  return isLoopbackOrLocalhostHost(target.hostname) || target.origin === origin.origin;
}

export function isIpLiteralHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  return parseIpv4Octets(host) !== null || parseIpv6Hextets(host) !== null;
}
