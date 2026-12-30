/**
 * @file 提供数据驱动批量测试所需的 CSV / JSON 数据集解析、环境变量叠加与敏感列脱敏纯函数。
 * @implementation 支持 RFC-4180 CSV（含引号与转义）和 JSON 数组格式，内置 100 行 / 512 KB 上限与原型污染防护，确保数据集变量高优先级注入且不污染持久化环境。
 * @updated 2026-12-20T00:00:00-08:00
 */
import { isSensitiveEnvKey, REDACTED_VALUE } from './redaction.js';
import type { ApiEnvironment, TestDatasetRow } from './types.js';

export const MAX_TEST_DATASET_ROWS = 100;
export const MAX_TEST_DATASET_BYTES = 512 * 1024;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface ParsedTestDataset {
  format: 'csv' | 'json';
  columns: string[];
  rows: TestDatasetRow[];
  truncated: boolean;
}

function safeRecordFromEntries(entries: Array<[string, string]>): TestDatasetRow {
  const out: TestDatasetRow = Object.create(null) as TestDatasetRow;
  for (const [rawKey, val] of entries) {
    const key = rawKey.trim();
    if (!key || FORBIDDEN_KEYS.has(key)) continue;
    Object.defineProperty(out, key, {
      value: val,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}

/**
 * RFC-4180 compliant CSV parser (supports quoted fields, escaped quotes `""`, CRLF/LF).
 */
export function parseCsvRecords(rawCsv: string): string[][] {
  const text = rawCsv.replace(/^\uFEFF/u, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === undefined) continue;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) records.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '')) records.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) records.push(row);
  }
  return records;
}

export function parseTestDataset(rawText: string, formatHint?: 'csv' | 'json'): ParsedTestDataset {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Test dataset is empty.');
  }
  const byteLen = new TextEncoder().encode(trimmed).byteLength;
  if (byteLen > MAX_TEST_DATASET_BYTES) {
    throw new Error(
      `Test dataset exceeds the ${Math.round(MAX_TEST_DATASET_BYTES / 1024)} KB limit.`,
    );
  }

  const looksJson =
    formatHint === 'json' || (!formatHint && (trimmed.startsWith('[') || trimmed.startsWith('{')));
  if (looksJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(`Invalid JSON dataset: ${err instanceof Error ? err.message : String(err)}`);
    }
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { rows?: unknown }).rows)
        ? (parsed as { rows: unknown[] }).rows
        : null;
    if (!rawList || rawList.length === 0) {
      throw new Error('JSON dataset must be a non-empty array of objects.');
    }
    const truncated = rawList.length > MAX_TEST_DATASET_ROWS;
    const sliced = rawList.slice(0, MAX_TEST_DATASET_ROWS);
    const colSet = new Set<string>();
    const rows: TestDatasetRow[] = [];
    for (const item of sliced) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new Error('Each item in a JSON dataset must be a plain object.');
      }
      const entries: Array<[string, string]> = [];
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        const key = k.trim();
        if (!key || FORBIDDEN_KEYS.has(key)) continue;
        colSet.add(key);
        entries.push([
          key,
          v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v),
        ]);
      }
      rows.push(safeRecordFromEntries(entries));
    }
    return {
      format: 'json',
      columns: Array.from(colSet),
      rows,
      truncated,
    };
  }

  // CSV parsing
  const records = parseCsvRecords(trimmed);
  if (records.length < 2) {
    throw new Error('CSV dataset must include a header row and at least one data row.');
  }
  const headerRow = records[0];
  if (!headerRow) {
    throw new Error('CSV dataset must include a header row and at least one data row.');
  }
  const headers = headerRow.map((h) => h.trim()).filter((h) => h && !FORBIDDEN_KEYS.has(h));
  if (headers.length === 0) {
    throw new Error('CSV header row has no valid column names.');
  }
  const dataRecords = records.slice(1);
  const truncated = dataRecords.length > MAX_TEST_DATASET_ROWS;
  const rows: TestDatasetRow[] = dataRecords.slice(0, MAX_TEST_DATASET_ROWS).map((rec) => {
    const entries: Array<[string, string]> = [];
    for (let i = 0; i < headerRow.length; i += 1) {
      const rawCol = headerRow[i];
      if (rawCol === undefined) continue;
      const col = rawCol.trim();
      if (!col || FORBIDDEN_KEYS.has(col)) continue;
      entries.push([col, (rec[i] ?? '').trim()]);
    }
    return safeRecordFromEntries(entries);
  });
  return {
    format: 'csv',
    columns: headers,
    rows,
    truncated,
  };
}

/**
 * Redacts sensitive column values from a dataset row before including in reports or logs.
 */
export function redactDatasetRow(row: TestDatasetRow): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    out[k] = isSensitiveEnvKey(k) ? REDACTED_VALUE : v;
  }
  return out;
}

/**
 * Extracts raw secret values from a dataset row (for sensitive column names) so the executor scrubs them from outputs.
 */
function collectBaseSecretKeys(baseEnv?: ApiEnvironment | null): Set<string> {
  const set = new Set<string>();
  if (!baseEnv) return set;
  for (const v of baseEnv.variables) {
    if (v.secret && v.key.trim()) set.add(v.key.trim());
  }
  return set;
}

export function extractDatasetRowSecretValues(
  row: TestDatasetRow,
  baseEnv?: ApiEnvironment | null,
): string[] {
  const baseSecretKeys = collectBaseSecretKeys(baseEnv);
  const secrets: string[] = [];
  for (const [k, v] of Object.entries(row)) {
    if ((isSensitiveEnvKey(k) || baseSecretKeys.has(k.trim())) && v && v.length >= 4) {
      secrets.push(v);
    }
  }
  return secrets;
}

export function extractDatasetRowSecretKeys(
  row: TestDatasetRow,
  baseEnv?: ApiEnvironment | null,
): string[] {
  const baseSecretKeys = collectBaseSecretKeys(baseEnv);
  const keys: string[] = [];
  for (const k of Object.keys(row)) {
    const trimmed = k.trim();
    if (trimmed && (isSensitiveEnvKey(trimmed) || baseSecretKeys.has(trimmed))) {
      keys.push(trimmed);
    }
  }
  return keys;
}

/**
 * Overlays a test dataset row on top of an active environment (non-mutating) so `{{col}}` resolves with highest precedence.
 */
export function mergeEnvWithDatasetRow(
  baseEnv: ApiEnvironment | null,
  row: TestDatasetRow,
): ApiEnvironment {
  const now = new Date().toISOString();
  const baseVars = baseEnv ? baseEnv.variables.map((v) => ({ ...v })) : [];
  const rowKeys = new Set(Object.keys(row));
  const filteredBase = baseVars.filter((v) => !rowKeys.has(v.key.trim()));
  const injectedVars = Object.entries(row).map(([key, value], idx) => ({
    id: `ds-var-${idx}-${key}`,
    key,
    value,
    enabled: true,
    secret: false,
  }));
  return {
    id: baseEnv?.id ?? 'env-dataset-ephemeral',
    name: baseEnv?.name ?? 'Dataset Iteration',
    baseUrl: baseEnv?.baseUrl ?? '',
    variables: [...filteredBase, ...injectedVars],
    updatedAt: now,
  };
}

export function buildDatasetRowLabel(row: TestDatasetRow, index: number): string {
  const preferred = row['name'] || row['case'] || row['caseName'] || row['label'] || row['id'];
  if (preferred && preferred.trim()) {
    return `#${index + 1} ${preferred.trim().slice(0, 48)}`;
  }
  const firstEntry = Object.entries(row).find(([k, v]) => !isSensitiveEnvKey(k) && v.trim());
  if (firstEntry) {
    return `#${index + 1} ${firstEntry[0]}=${firstEntry[1].slice(0, 32)}`;
  }
  return `#${index + 1}`;
}
