/**
 * @file 提供 Atelier 插件宿主版本（engines.atelier）Semver 区间兼容校验与声明式 activationEvents 契约工具。
 * @implementation 零外部依赖纯函数，支持精确版本与 >=/>/<=/</^/~ 区间组合校验，以及按需懒激活事件匹配与向后兼容判定。
 * @updated 2026-12-20T01:25:00-08:00
 */
import { z } from 'zod';
import { pluginSlotIds } from './types.js';

export const ATELIER_HOST_VERSION = '0.2.0' as const;

export interface ParsedSemver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly prerelease: readonly (number | string)[];
}

const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/u;
const COMPARATOR_PATTERN = /^(>=|<=|>|<|\^|~|=)?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u;

export function parseSemver(raw: string): ParsedSemver | null {
  const trimmed = raw.trim();
  const match = SEMVER_PATTERN.exec(trimmed);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (
    !Number.isSafeInteger(major) ||
    !Number.isSafeInteger(minor) ||
    !Number.isSafeInteger(patch)
  ) {
    return null;
  }
  const prerelease = match[4]
    ? match[4].split('.').map((part) => (/^\d+$/u.test(part) ? Number(part) : part))
    : [];
  return { major, minor, patch, prerelease };
}

export function compareSemver(a: ParsedSemver, b: ParsedSemver): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  const aPre = a.prerelease;
  const bPre = b.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;
  const maxLen = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < maxLen; i++) {
    const left = aPre[i];
    const right = bPre[i];
    if (left === undefined) return -1;
    if (right === undefined) return 1;
    if (left === right) continue;
    if (typeof left === 'number' && typeof right === 'number') return left - right;
    if (typeof left === 'number') return -1;
    if (typeof right === 'number') return 1;
    return left < right ? -1 : 1;
  }
  return 0;
}

interface ParsedComparator {
  readonly operator: '>=' | '<=' | '>' | '<' | '^' | '~' | '=';
  readonly version: ParsedSemver;
}

function parseRangeComparators(range: string): ParsedComparator[] | null {
  const tokens = range.trim().split(/\s+/u).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 4) return null;
  const comparators: ParsedComparator[] = [];
  for (const token of tokens) {
    const match = COMPARATOR_PATTERN.exec(token);
    if (!match) return null;
    const operator = (match[1] ?? '=') as ParsedComparator['operator'];
    const version = parseSemver(match[2] ?? '');
    if (!version) return null;
    comparators.push({ operator, version });
  }
  return comparators;
}

function satisfiesComparator(host: ParsedSemver, comp: ParsedComparator): boolean {
  const cmp = compareSemver(host, comp.version);
  switch (comp.operator) {
    case '=':
      return cmp === 0;
    case '>=':
      return cmp >= 0;
    case '>':
      return cmp > 0;
    case '<=':
      return cmp <= 0;
    case '<':
      return cmp < 0;
    case '~': {
      if (cmp < 0) return false;
      const upper: ParsedSemver = {
        major: comp.version.major,
        minor: comp.version.minor + 1,
        patch: 0,
        prerelease: [],
      };
      return compareSemver(host, upper) < 0;
    }
    case '^': {
      if (cmp < 0) return false;
      const upper: ParsedSemver =
        comp.version.major > 0
          ? { major: comp.version.major + 1, minor: 0, patch: 0, prerelease: [] }
          : comp.version.minor > 0
            ? { major: 0, minor: comp.version.minor + 1, patch: 0, prerelease: [] }
            : { major: 0, minor: 0, patch: comp.version.patch + 1, prerelease: [] };
      return compareSemver(host, upper) < 0;
    }
  }
}

export function isValidAtelierEngineRange(range: string): boolean {
  return parseRangeComparators(range) !== null;
}

export const atelierEngineRangeSchema = z
  .string()
  .trim()
  .min(5)
  .max(64)
  .refine(
    isValidAtelierEngineRange,
    'engines.atelier must be a valid semver range (e.g. ">=0.2.0", "^0.2.0", ">=0.2.0 <1.0.0").',
  );

export interface AtelierEngineCompatibilityResult {
  readonly compatible: boolean;
  readonly hostVersion: string;
  readonly requiredRange?: string;
  readonly reason?: string;
}

export function checkAtelierEngineCompatibility(
  hostVersion: string,
  requiredRange?: string,
): AtelierEngineCompatibilityResult {
  if (!requiredRange || !requiredRange.trim()) {
    return { compatible: true, hostVersion };
  }
  const parsedHost = parseSemver(hostVersion);
  if (!parsedHost) {
    return {
      compatible: false,
      hostVersion,
      requiredRange,
      reason: `宿主版本号 "${hostVersion}" 非法，无法校验兼容性。`,
    };
  }
  const comparators = parseRangeComparators(requiredRange);
  if (!comparators) {
    return {
      compatible: false,
      hostVersion,
      requiredRange,
      reason: `插件声明的 engines.atelier "${requiredRange}" 格式非法。`,
    };
  }
  const ok = comparators.every((comp) => satisfiesComparator(parsedHost, comp));
  if (ok) {
    return { compatible: true, hostVersion, requiredRange };
  }
  return {
    compatible: false,
    hostVersion,
    requiredRange,
    reason: `插件要求 Atelier 宿主版本 ${requiredRange}，当前宿主版本为 ${hostVersion}。`,
  };
}

const SLOT_ID_SET: ReadonlySet<string> = new Set(pluginSlotIds);
const SURFACE_EVENT_PATTERN = /^onSurface:([a-z][a-z0-9._-]{1,63})$/u;
const SLOT_EVENT_PATTERN = /^onSlot:([a-z][a-z0-9-]{1,63})$/u;
const COMMAND_EVENT_PATTERN = /^onCommand:([a-z][a-z0-9._-]{1,80})$/u;
const SLASH_COMMAND_EVENT_PATTERN = /^onSlashCommand:([a-z][a-z0-9-]{1,31})$/u;

export type ParsedActivationEvent =
  | { readonly kind: 'onStartup' }
  | { readonly kind: 'onSurface'; readonly surfaceId: string }
  | { readonly kind: 'onSlot'; readonly slotId: string }
  | { readonly kind: 'onCommand'; readonly commandId: string }
  | { readonly kind: 'onSlashCommand'; readonly name: string };

export function parsePluginActivationEvent(raw: string): ParsedActivationEvent | null {
  if (raw === 'onStartup') return { kind: 'onStartup' };
  const surfaceMatch = SURFACE_EVENT_PATTERN.exec(raw);
  if (surfaceMatch?.[1]) return { kind: 'onSurface', surfaceId: surfaceMatch[1] };
  const slotMatch = SLOT_EVENT_PATTERN.exec(raw);
  if (slotMatch?.[1] && SLOT_ID_SET.has(slotMatch[1])) {
    return { kind: 'onSlot', slotId: slotMatch[1] };
  }
  const commandMatch = COMMAND_EVENT_PATTERN.exec(raw);
  if (commandMatch?.[1]) return { kind: 'onCommand', commandId: commandMatch[1] };
  const slashMatch = SLASH_COMMAND_EVENT_PATTERN.exec(raw);
  if (slashMatch?.[1]) return { kind: 'onSlashCommand', name: slashMatch[1] };
  return null;
}

export const pluginActivationEventSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine(
    (value) => parsePluginActivationEvent(value) !== null,
    'Invalid activationEvent. Supported: "onStartup", "onSurface:<id>", "onSlot:<slotId>", "onCommand:<id>", "onSlashCommand:<name>".',
  );

/**
 * Legacy manifests that omit activationEvents (or pass an empty array) activate eagerly
 * to preserve backwards compatibility with existing installed plugins.
 */
export function shouldActivatePluginEagerly(activationEvents?: readonly string[]): boolean {
  if (!activationEvents || activationEvents.length === 0) return true;
  return activationEvents.includes('onStartup');
}

export function matchesPluginActivationEvent(
  activationEvents: readonly string[] | undefined,
  event: string,
): boolean {
  if (shouldActivatePluginEagerly(activationEvents)) return true;
  return Boolean(activationEvents?.includes(event));
}
