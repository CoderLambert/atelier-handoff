/**
 * @file 专家顾问前端纯逻辑模型（筛选、斜杠解析、清单项解析、组合审查成员解析与项目级执行专家哈希信任记录）。
 * @implementation 零组件依赖，便于单元测试直接验证过滤、安全门禁、组合维度映射与本地持久化逻辑。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import type { AdvisorCatalogItem, RunAdvisorSnapshot } from '@shared/advisors';

const TRUST_STORAGE_KEY = STORAGE_KEYS.trustedProjectAdvisors;

export function advisorTrustKey(projectId: string, advisorId: string, hash: string): string {
  return `${projectId}:${advisorId}:${hash}`;
}

export function readTrustedAdvisorKeys(storage?: Pick<Storage, 'getItem'>): Set<string> {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return new Set();
  try {
    const raw = store.getItem(TRUST_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((entry): entry is string => typeof entry === 'string'));
  } catch {
    return new Set();
  }
}

export function saveTrustedAdvisorKey(
  key: string,
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): Set<string> {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  const current = readTrustedAdvisorKeys(store);
  current.add(key);
  try {
    store?.setItem(TRUST_STORAGE_KEY, JSON.stringify(Array.from(current)));
  } catch {
    // Ignore storage quota / private mode failures.
  }
  return current;
}

export function requiresProjectAdvisorTrust(
  advisor: AdvisorCatalogItem,
  projectId: string,
  trustedKeys: ReadonlySet<string>,
): boolean {
  if (advisor.source !== 'project' || advisor.mode !== 'execution') return false;
  return !trustedKeys.has(advisorTrustKey(projectId, advisor.id, advisor.hash));
}

export function isAdvisorNativeConflict(
  advisor: Pick<AdvisorCatalogItem, 'mode'> | undefined,
  composerMode: string,
): boolean {
  return Boolean(advisor && advisor.mode === 'advisory' && composerMode === 'native');
}

export function resolveCompositeMemberLabels(
  memberIds: readonly string[] | undefined,
  catalogItems: readonly Pick<AdvisorCatalogItem, 'id' | 'name'>[] = [],
): { id: string; name: string }[] {
  if (!memberIds?.length) return [];
  const byId = new Map(catalogItems.map((item) => [item.id, item.name]));
  return memberIds.map((id) => ({ id, name: byId.get(id) ?? id }));
}

export function formatAdvisorSnapshotTooltip(
  advisor: RunAdvisorSnapshot,
  modeLabel: string,
): string {
  const tracks = advisor.members?.length
    ? ` · ${advisor.members.map((member) => member.name).join(' + ')}`
    : '';
  return `${advisor.name} (${advisor.id}) · ${modeLabel}${tracks} #${advisor.hash}`;
}

export function filterAdvisorItems(
  items: readonly AdvisorCatalogItem[],
  query: string,
  domain: string,
): AdvisorCatalogItem[] {
  const normalized = query.trim().toLowerCase();
  return items.filter((item) => {
    if (domain !== 'all' && item.domain !== domain) return false;
    if (!normalized) return true;
    const haystack = [
      item.id,
      item.name,
      item.domain,
      item.summary,
      ...item.triggers,
      ...(item.members ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function parseAdvisorSlashCommand(text: string): { query: string } | null {
  const match = text.trim().match(/^\/advisor(?:[ \t]+([^\n]*))?$/i);
  if (!match) return null;
  return { query: (match[1] ?? '').trim() };
}

export function parseAdvisorChecklistItem(raw: string): { tag?: string; text: string } {
  const cleaned = raw.trim().replace(/^(?:[•·\-*]\s*)+/, '');
  const tagMatch = cleaned.match(/^(?:\[([^\]]+)\]|【([^】]+)】)\s*(.+)$/);
  if (tagMatch) {
    const tag = (tagMatch[1] ?? tagMatch[2] ?? '').trim();
    const text = (tagMatch[3] ?? '').trim();
    if (tag && text) return { tag, text };
  }
  return { text: cleaned };
}
