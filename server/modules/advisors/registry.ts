/**
 * @file 聚合 builtin / user / project 三层专家目录并按会话范围过滤。
 * @implementation 同 ID 按 project > user > builtin 覆盖；无项目模式自动排除 project 来源与 execution 模式专家。
 * @updated 2026-12-11T04:42:00-08:00
 */
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  builtinAdvisorDomains,
  type AdvisorCatalogResponse,
  type AdvisorDefinition,
  type AdvisorDomainMeta,
  type AdvisorLoadIssue,
} from '#shared/advisors/index.js';
import { loadAdvisorsFromDir } from './loader.js';

const defaultBuiltinsDir = join(dirname(fileURLToPath(import.meta.url)), 'builtins');
const defaultUserDir = join(homedir(), '.atelier', 'advisors');

export interface AdvisorDirectoryOptions {
  builtinsDir?: string;
  userDir?: string;
}

export interface AdvisorCatalogScope {
  workspaceFree?: boolean;
  projectPath?: string | null;
}

function buildDomainMetaList(items: readonly AdvisorDefinition[]): AdvisorDomainMeta[] {
  const known = new Map<string, AdvisorDomainMeta>(
    builtinAdvisorDomains.map((entry) => [entry.id, entry]),
  );
  const seen = new Set<string>();
  const domains: AdvisorDomainMeta[] = [];

  for (const builtin of builtinAdvisorDomains) {
    if (items.some((item) => item.domain === builtin.id)) {
      seen.add(builtin.id);
      domains.push(builtin);
    }
  }
  for (const item of items) {
    if (seen.has(item.domain)) continue;
    seen.add(item.domain);
    const meta = known.get(item.domain) ?? {
      id: item.domain,
      label: item.domain,
      labelEn: item.domain,
    };
    domains.push(meta);
  }
  return domains;
}

export function loadAdvisorCatalog(
  scope: AdvisorCatalogScope,
  options: AdvisorDirectoryOptions = {},
): AdvisorCatalogResponse {
  const builtinsDir = options.builtinsDir ?? defaultBuiltinsDir;
  const userDir = options.userDir ?? defaultUserDir;
  const projectDir =
    !scope.workspaceFree && scope.projectPath
      ? join(scope.projectPath, '.atelier', 'advisors')
      : null;

  const layers = [
    loadAdvisorsFromDir(builtinsDir, 'builtin'),
    loadAdvisorsFromDir(userDir, 'user'),
    ...(projectDir
      ? [loadAdvisorsFromDir(projectDir, 'project', scope.projectPath ?? undefined)]
      : []),
  ];

  const byId = new Map<string, AdvisorDefinition>();
  const issues: AdvisorLoadIssue[] = [];

  for (const layer of layers) {
    issues.push(...layer.issues);
    for (const item of layer.items) {
      byId.set(item.id, item);
    }
  }

  let items = Array.from(byId.values());
  if (scope.workspaceFree) {
    items = items.filter((item) => item.source !== 'project' && item.mode === 'advisory');
  }

  items.sort((a, b) => a.domain.localeCompare(b.domain) || a.name.localeCompare(b.name, 'zh-CN'));
  return {
    items,
    domains: buildDomainMetaList(items),
    issues,
  };
}
