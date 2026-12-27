/**
 * @file 提供 .env 与 Postman Environment JSON 环境变量导入解析器。
 * @implementation 自动识别敏感键名并标记 secret，兼容注释、export 前缀与引号转义。
 * @updated 2026-12-26T19:35:00-08:00
 */
import { isSensitiveEnvKey } from '../redaction.js';
import { REDACTED_VALUE } from '../types.js';

export interface ParsedEnvImportVariable {
  key: string;
  value: string;
  enabled: boolean;
  secret: boolean;
}

export interface ParsedEnvImportResult {
  name?: string;
  format: 'dotenv' | 'postman';
  variables: ParsedEnvImportVariable[];
}

export function parseEnvironmentImport(rawText: string): ParsedEnvImportResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Environment import content is empty.');
  }

  // Try Postman Environment JSON first
  if (trimmed.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('Invalid JSON format for Postman Environment.');
    }
    if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as Record<string, unknown>).values)
    ) {
      const obj = parsed as Record<string, unknown>;
      const rawValues = obj.values as unknown[];
      const variables: ParsedEnvImportVariable[] = [];
      for (const entry of rawValues) {
        if (!entry || typeof entry !== 'object') continue;
        const rec = entry as Record<string, unknown>;
        const key = typeof rec.key === 'string' ? rec.key.trim() : '';
        if (!key) continue;
        const rawVal = rec.value === undefined || rec.value === null ? '' : String(rec.value);
        const isRedactedSentinel = rawVal.trim() === REDACTED_VALUE;
        const isTemplateRef = /^\{\{[^}]+\}\}$/.test(rawVal.trim());
        const secret =
          rec.type === 'secret' || isRedactedSentinel || (isSensitiveEnvKey(key) && !isTemplateRef);
        variables.push({
          key,
          value: isRedactedSentinel ? '' : rawVal,
          enabled: rec.enabled !== false,
          secret,
        });
      }
      if (variables.length === 0) {
        throw new Error('No valid variables found in Postman Environment JSON.');
      }
      return {
        name: typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : undefined,
        format: 'postman',
        variables,
      };
    }
    throw new Error('JSON object is not a valid Postman Environment (missing "values" array).');
  }

  // Parse .env text
  const variables: ParsedEnvImportVariable[] = [];
  const lines = trimmed.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const withoutExport = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = withoutExport.slice(0, eqIdx).trim();
    if (!key) continue;
    let val = withoutExport.slice(eqIdx + 1).trim();

    if (val.startsWith('"')) {
      let endIdx = -1;
      for (let i = 1; i < val.length; i += 1) {
        if (val[i] === '\\') {
          i += 1;
          continue;
        }
        if (val[i] === '"') {
          endIdx = i;
          break;
        }
      }
      if (endIdx > 0) {
        const inner = val.slice(1, endIdx);
        val = inner.replace(/\\([nrt"\\])/g, (_, ch: string) => {
          if (ch === 'n') return '\n';
          if (ch === 'r') return '\r';
          if (ch === 't') return '\t';
          return ch;
        });
      }
    } else if (val.startsWith("'")) {
      const endIdx = val.indexOf("'", 1);
      if (endIdx > 0) {
        val = val.slice(1, endIdx);
      }
    } else {
      const commentIdx = val.indexOf(' #');
      if (commentIdx >= 0) {
        val = val.slice(0, commentIdx).trim();
      }
    }

    const isRedactedSentinel = val.trim() === REDACTED_VALUE;
    const isTemplateRef = /^\{\{[^}]+\}\}$/.test(val.trim());
    const secret = isRedactedSentinel || (isSensitiveEnvKey(key) && !isTemplateRef);
    variables.push({
      key,
      value: isRedactedSentinel ? '' : val,
      enabled: true,
      secret,
    });
  }

  if (variables.length === 0) {
    throw new Error('No valid KEY=VALUE entries found in .env content.');
  }

  return {
    format: 'dotenv',
    variables,
  };
}

/* ── Pre-Merge Spec Diff Preview (Secret-Safe) ── */
