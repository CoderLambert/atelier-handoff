/**
 * @file 提供轻量 JSONPath 求值引擎、后置变量提取执行器与响应断言评估器。
 * @implementation 支持 $.a.b、$.items[0].id、$['x-key']、$.items[*].name 及 .length 语法；支持状态码、JSONPath 存在/等于/包含与耗时阈值断言。
 * @updated 2026-12-18T12:24:00-08:00
 */
import {
  REDACTED_VALUE,
  type AssertionResult,
  type AssertionRule,
  type ExtractionResult,
  type ExtractionRule,
} from './types.js';

type PathStep =
  | { kind: 'prop'; key: string }
  | { kind: 'index'; index: number }
  | { kind: 'wildcard' };

function parseJsonPath(expression: string): PathStep[] {
  const trimmed = expression.trim();
  if (!trimmed) return [];
  let cursor = 0;
  if (trimmed.startsWith('$')) {
    cursor = 1;
  }
  const steps: PathStep[] = [];

  while (cursor < trimmed.length) {
    const ch = trimmed[cursor];
    if (ch === '.') {
      cursor += 1;
      if (trimmed[cursor] === '*') {
        steps.push({ kind: 'wildcard' });
        cursor += 1;
        continue;
      }
      const start = cursor;
      while (cursor < trimmed.length && trimmed[cursor] !== '.' && trimmed[cursor] !== '[') {
        cursor += 1;
      }
      const key = trimmed.slice(start, cursor).trim();
      if (key) steps.push({ kind: 'prop', key });
      continue;
    }

    if (ch === '[') {
      const closeIdx = trimmed.indexOf(']', cursor + 1);
      if (closeIdx === -1) break;
      const inner = trimmed.slice(cursor + 1, closeIdx).trim();
      cursor = closeIdx + 1;

      if (inner === '*') {
        steps.push({ kind: 'wildcard' });
      } else if (
        (inner.startsWith("'") && inner.endsWith("'")) ||
        (inner.startsWith('"') && inner.endsWith('"'))
      ) {
        steps.push({ kind: 'prop', key: inner.slice(1, -1) });
      } else if (/^-?\d+$/u.test(inner)) {
        steps.push({ kind: 'index', index: Number(inner) });
      } else if (inner) {
        steps.push({ kind: 'prop', key: inner });
      }
      continue;
    }

    // Bare leading property without leading $.
    const start = cursor;
    while (cursor < trimmed.length && trimmed[cursor] !== '.' && trimmed[cursor] !== '[') {
      cursor += 1;
    }
    const key = trimmed.slice(start, cursor).trim();
    if (key) steps.push({ kind: 'prop', key });
  }

  return steps;
}

export function evaluateJsonPath(
  root: unknown,
  expression: string,
): { found: boolean; value: unknown; matches: unknown[] } {
  const steps = parseJsonPath(expression);
  if (steps.length === 0) {
    return { found: root !== undefined, value: root, matches: root !== undefined ? [root] : [] };
  }

  let current: unknown[] = [root];
  let hasWildcard = false;

  for (const step of steps) {
    const next: unknown[] = [];
    for (const node of current) {
      if (node === null || node === undefined) continue;

      if (step.kind === 'wildcard') {
        hasWildcard = true;
        if (Array.isArray(node)) {
          for (const item of node) next.push(item);
        } else if (typeof node === 'object') {
          for (const val of Object.values(node as Record<string, unknown>)) {
            next.push(val);
          }
        }
        continue;
      }

      if (step.kind === 'index') {
        if (Array.isArray(node)) {
          const idx = step.index < 0 ? node.length + step.index : step.index;
          if (idx >= 0 && idx < node.length) {
            next.push(node[idx]);
          }
        }
        continue;
      }

      if (step.kind === 'prop') {
        if (step.key === 'length' && (Array.isArray(node) || typeof node === 'string')) {
          next.push(node.length);
          continue;
        }
        if (typeof node === 'object' && !Array.isArray(node)) {
          const record = node as Record<string, unknown>;
          if (Object.prototype.hasOwnProperty.call(record, step.key)) {
            next.push(record[step.key]);
          }
        }
      }
    }
    current = next;
    if (current.length === 0) break;
  }

  if (current.length === 0) {
    return { found: false, value: undefined, matches: [] };
  }
  return {
    found: true,
    value: hasWildcard ? current : current[0],
    matches: current,
  };
}

function stringifyExtractedValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export interface EvaluatedExtraction {
  result: ExtractionResult;
  rawValue?: string;
}

export function runExtractions(
  rules: readonly ExtractionRule[],
  response: {
    status: number | null;
    headers: Readonly<Record<string, string>>;
    parsedJson: unknown;
    hasJson: boolean;
  },
): EvaluatedExtraction[] {
  const outputs: EvaluatedExtraction[] = [];

  for (const rule of rules) {
    if (!rule.enabled) continue;
    const targetVar = rule.targetVar.trim();
    if (!targetVar) continue;
    const isSecret = Boolean(rule.secret);

    if (rule.source === 'status') {
      if (response.status === null) {
        outputs.push({
          result: {
            ruleId: rule.id,
            targetVar,
            secret: isSecret,
            valuePreview: '',
            ok: false,
            error: 'No HTTP status code available.',
          },
        });
        continue;
      }
      const val = String(response.status);
      outputs.push({
        result: {
          ruleId: rule.id,
          targetVar,
          secret: isSecret,
          valuePreview: isSecret ? REDACTED_VALUE : val,
          ok: true,
        },
        rawValue: val,
      });
      continue;
    }

    if (rule.source === 'header') {
      const targetHeader = rule.expression.trim().toLowerCase();
      const matchedEntry = Object.entries(response.headers).find(
        ([k]) => k.toLowerCase() === targetHeader,
      );
      if (!matchedEntry) {
        outputs.push({
          result: {
            ruleId: rule.id,
            targetVar,
            secret: isSecret,
            valuePreview: '',
            ok: false,
            error: `Header "${rule.expression}" not found.`,
          },
        });
        continue;
      }
      const val = matchedEntry[1];
      outputs.push({
        result: {
          ruleId: rule.id,
          targetVar,
          secret: isSecret,
          valuePreview: isSecret ? REDACTED_VALUE : val.slice(0, 80),
          ok: true,
        },
        rawValue: val,
      });
      continue;
    }

    // JSONPath extraction
    if (!response.hasJson) {
      outputs.push({
        result: {
          ruleId: rule.id,
          targetVar,
          secret: isSecret,
          valuePreview: '',
          ok: false,
          error: 'Response body is not valid JSON.',
        },
      });
      continue;
    }

    const evalResult = evaluateJsonPath(response.parsedJson, rule.expression);
    if (!evalResult.found) {
      outputs.push({
        result: {
          ruleId: rule.id,
          targetVar,
          secret: isSecret,
          valuePreview: '',
          ok: false,
          error: `JSONPath "${rule.expression}" matched nothing.`,
        },
      });
      continue;
    }

    const rawValue = stringifyExtractedValue(evalResult.value);
    outputs.push({
      result: {
        ruleId: rule.id,
        targetVar,
        secret: isSecret,
        valuePreview: isSecret ? REDACTED_VALUE : rawValue.slice(0, 80),
        ok: true,
      },
      rawValue,
    });
  }

  return outputs;
}

export function runAssertions(
  rules: readonly AssertionRule[],
  response: {
    status: number | null;
    durationMs: number;
    parsedJson: unknown;
    hasJson: boolean;
  },
): AssertionResult[] {
  const results: AssertionResult[] = [];

  for (const rule of rules) {
    if (!rule.enabled) continue;

    if (rule.type === 'status') {
      const expected = rule.expected.trim();
      const actual = response.status !== null ? String(response.status) : 'none';
      const passed =
        expected.endsWith('xx') && response.status !== null
          ? String(response.status).startsWith(expected.slice(0, 1))
          : actual === expected;
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expected,
        actual,
        passed,
        message: passed
          ? `Status ${actual} matches ${expected}`
          : `Expected status ${expected}, got ${actual}`,
      });
      continue;
    }

    if (rule.type === 'latency-lt') {
      const threshold = Number(rule.expected.trim());
      const validNum = Number.isFinite(threshold) && threshold > 0;
      const passed = validNum && response.durationMs < threshold;
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expected: `< ${rule.expected}ms`,
        actual: `${response.durationMs}ms`,
        passed,
        message: !validNum
          ? `Invalid latency threshold "${rule.expected}"`
          : passed
            ? `Latency ${response.durationMs}ms < ${threshold}ms`
            : `Latency ${response.durationMs}ms exceeded ${threshold}ms`,
      });
      continue;
    }

    const expr = (rule.expression ?? '').trim();
    if (!response.hasJson) {
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expression: expr,
        expected: rule.expected,
        actual: '(non-JSON body)',
        passed: false,
        message: `${expr}: response body is not valid JSON`,
      });
      continue;
    }

    const evalResult = evaluateJsonPath(response.parsedJson, expr);
    if (rule.type === 'jsonpath-exists') {
      const passed =
        evalResult.found && evalResult.value !== undefined && evalResult.value !== null;
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expression: expr,
        expected: 'exists',
        actual: evalResult.found
          ? stringifyExtractedValue(evalResult.value).slice(0, 120)
          : 'missing',
        passed,
        message: passed ? `${expr} exists` : `${expr} is missing or null`,
      });
      continue;
    }

    const actualStr = evalResult.found ? stringifyExtractedValue(evalResult.value) : '(missing)';
    if (rule.type === 'jsonpath-equals') {
      const passed = evalResult.found && actualStr === rule.expected;
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expression: expr,
        expected: rule.expected,
        actual: actualStr.slice(0, 160),
        passed,
        message: passed
          ? `${expr} == "${rule.expected}"`
          : `${expr}: expected "${rule.expected}", got "${actualStr.slice(0, 80)}"`,
      });
      continue;
    }

    if (rule.type === 'jsonpath-contains') {
      const passed = evalResult.found && actualStr.includes(rule.expected);
      results.push({
        ruleId: rule.id,
        type: rule.type,
        expression: expr,
        expected: rule.expected,
        actual: actualStr.slice(0, 160),
        passed,
        message: passed
          ? `${expr} contains "${rule.expected}"`
          : `${expr}: "${actualStr.slice(0, 80)}" does not contain "${rule.expected}"`,
      });
    }
  }

  return results;
}
