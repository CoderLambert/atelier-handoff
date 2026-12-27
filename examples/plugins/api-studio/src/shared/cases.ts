/**
 * @file 提供 API Studio 单接口多测试用例（P3-02）的纯逻辑构造、合并与批量运行展开工具。
 * @implementation 支持从当前调试状态无损快照为命名用例、将用例参数/请求体/断言叠加到基础接口执行而不污染基础规范，以及在 Collection Runner 中展开运行全部已保存用例。
 * @updated 2026-12-19T07:50:00-08:00
 */
import type {
  ApiEndpoint,
  ApiEndpointCase,
  AssertionRule,
  BodyConfig,
  KeyValueRow,
} from './types.js';

function cloneRows(rows: readonly KeyValueRow[] | undefined): KeyValueRow[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({ ...row }));
}

function cloneBody(body: BodyConfig): BodyConfig {
  return {
    ...body,
    ...(body.formRows ? { formRows: body.formRows.map((r) => ({ ...r })) } : {}),
    ...(body.graphql ? { graphql: { ...body.graphql } } : {}),
  };
}

function cloneAssertions(assertions: readonly AssertionRule[] | undefined): AssertionRule[] {
  if (!Array.isArray(assertions)) return [];
  return assertions.map((a) => ({ ...a }));
}

export function createCaseFromEndpoint(
  endpoint: ApiEndpoint,
  name: string,
  options?: { id?: string; description?: string; nowIso?: string },
): ApiEndpointCase {
  const cleanName = name.trim() || 'Untitled Case';
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const id =
    options?.id?.trim() ||
    `case-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    id,
    name: cleanName,
    ...(options?.description?.trim() ? { description: options.description.trim() } : {}),
    ...(endpoint.pathParams ? { pathParams: cloneRows(endpoint.pathParams) } : {}),
    params: cloneRows(endpoint.params),
    headers: cloneRows(endpoint.headers),
    ...(endpoint.cookies ? { cookies: cloneRows(endpoint.cookies) } : {}),
    body: cloneBody(endpoint.body),
    assertions: cloneAssertions(endpoint.assertions),
    ...(endpoint.expectedResponseStatus
      ? { expectedResponseStatus: endpoint.expectedResponseStatus }
      : {}),
    updatedAt: nowIso,
  };
}

export function materializeEndpointForCase(
  baseEndpoint: ApiEndpoint,
  testCase: ApiEndpointCase,
): ApiEndpoint {
  return {
    ...baseEndpoint,
    pathParams: testCase.pathParams
      ? cloneRows(testCase.pathParams)
      : cloneRows(baseEndpoint.pathParams),
    params: cloneRows(testCase.params),
    headers: cloneRows(testCase.headers),
    cookies: testCase.cookies ? cloneRows(testCase.cookies) : cloneRows(baseEndpoint.cookies),
    body: cloneBody(testCase.body),
    assertions: cloneAssertions(testCase.assertions),
    expectedResponseStatus: testCase.expectedResponseStatus ?? baseEndpoint.expectedResponseStatus,
  };
}

export function upsertEndpointCase(
  existing: readonly ApiEndpointCase[] | undefined,
  nextCase: ApiEndpointCase,
): ApiEndpointCase[] {
  const list = Array.isArray(existing) ? [...existing] : [];
  const idx = list.findIndex((c) => c.id === nextCase.id);
  if (idx >= 0) {
    list[idx] = nextCase;
    return list;
  }
  return [...list, nextCase];
}

export function deleteEndpointCase(
  existing: readonly ApiEndpointCase[] | undefined,
  caseId: string,
): ApiEndpointCase[] {
  if (!Array.isArray(existing)) return [];
  return existing.filter((c) => c.id !== caseId);
}

export interface ExpandedRunTarget {
  endpoint: ApiEndpoint;
  caseId?: string;
  caseName?: string;
}

/**
 * Expands a list of endpoints into runnable targets for Collection Runner.
 * Endpoints with saved cases execute each case materialized against the base spec;
 * endpoints without saved cases execute as-is.
 */
export function expandRunTargetsWithCases(
  endpoints: readonly ApiEndpoint[],
  includeCases = true,
): ExpandedRunTarget[] {
  const out: ExpandedRunTarget[] = [];
  for (const ep of endpoints) {
    const cases = includeCases && Array.isArray(ep.cases) ? ep.cases : [];
    if (cases.length === 0) {
      out.push({ endpoint: ep });
      continue;
    }
    for (const tc of cases) {
      out.push({
        endpoint: materializeEndpointForCase(ep, tc),
        caseId: tc.id,
        caseName: tc.name,
      });
    }
  }
  return out;
}
