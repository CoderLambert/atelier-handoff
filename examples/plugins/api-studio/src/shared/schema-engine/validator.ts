/**
 * @file 提供 OpenAPI / JSON Schema 响应契约自动校验引擎。
 * @implementation 支持 ReDoS 安全正则检测、format/enum/边界约束、组合 schema 及可选严格 `additionalProperties` 检查。
 * @updated 2026-12-29T23:25:00-08:00
 */
import type { SchemaValidationResult, SchemaViolation } from '../types.js';
import { EMAIL_RE, ISO_DATETIME_RE, ISO_DATE_RE, URI_RE, UUID_RE } from './infer.js';
import { asSchemaObject, mergeAllOf, resolveSchemaRef } from './ref-resolver.js';

function getRuntimeType(val: unknown): string {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  return typeof val;
}

function matchesSchemaType(val: unknown, expectedType: string): boolean {
  const actual = getRuntimeType(val);
  if (expectedType === 'integer') {
    return typeof val === 'number' && Number.isInteger(val);
  }
  if (expectedType === 'number') {
    return typeof val === 'number' && Number.isFinite(val);
  }
  return actual === expectedType;
}

export interface SchemaValidationOptions {
  /** When true, flags undeclared keys on object schemas that define `properties` unless `additionalProperties: true`. */
  strictAdditionalProperties?: boolean;
}

const MAX_REGEX_PATTERN_LENGTH = 256;
const MAX_REGEX_INPUT_LENGTH = 4096;

function isSafeRegexPattern(pattern: string): boolean {
  if (pattern.length === 0 || pattern.length > MAX_REGEX_PATTERN_LENGTH) return false;
  // Disallow numeric or named backreferences
  if (/\\(?:[1-9]|k<[^>]+>)/u.test(pattern)) return false;

  // Paren-depth scanner to detect nested quantifiers, quantified alternations, and excessive unbounded quantifiers
  const stack: Array<{ hasQuantifier: boolean; hasAlternation: boolean }> = [];
  let inCharClass = false;
  let unboundedCount = 0;

  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === undefined) continue;
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (inCharClass) {
      if (ch === ']') inCharClass = false;
      continue;
    }
    if (ch === '[') {
      inCharClass = true;
      continue;
    }
    if (ch === '(') {
      stack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }
    if (ch === '|') {
      const top = stack[stack.length - 1];
      if (top) top.hasAlternation = true;
      continue;
    }
    if (ch === ')') {
      const frame = stack.pop();
      if (!frame) continue;
      const nextCh = pattern[i + 1];
      const groupQuantified = nextCh === '+' || nextCh === '*' || nextCh === '?' || nextCh === '{';
      if (groupQuantified && (frame.hasQuantifier || frame.hasAlternation)) {
        return false;
      }
      const top = stack[stack.length - 1];
      if (top) {
        if (frame.hasQuantifier || groupQuantified) top.hasQuantifier = true;
        if (frame.hasAlternation) top.hasAlternation = true;
      }
      continue;
    }
    if (ch === '+' || ch === '*' || ch === '{') {
      const prevCh = i > 0 ? pattern[i - 1] : '';
      if (prevCh === '+' || prevCh === '*' || prevCh === '?' || prevCh === '}') {
        return false;
      }
      if (ch === '+' || ch === '*' || (ch === '{' && /^\{\d+,\s*\}/u.test(pattern.slice(i)))) {
        unboundedCount += 1;
        if (unboundedCount >= 4) return false;
      }
      const top = stack[stack.length - 1];
      if (top) {
        top.hasQuantifier = true;
      }
    }
  }
  return true;
}

function isValidIpv4(val: string): boolean {
  const parts = val.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^(?:0|[1-9]\d{0,2})$/u.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function matchesStringFormat(val: string, format: string): boolean {
  switch (format) {
    case 'email':
      return EMAIL_RE.test(val);
    case 'uuid':
    case 'guid':
      return UUID_RE.test(val);
    case 'date-time':
      return ISO_DATETIME_RE.test(val);
    case 'date':
      return ISO_DATE_RE.test(val);
    case 'uri':
    case 'url':
      return URI_RE.test(val);
    case 'ipv4':
      return isValidIpv4(val);
    default:
      return true;
  }
}

export function validateResponseAgainstSchema(
  data: unknown,
  rawSchema: Record<string, unknown> | undefined,
  rootDoc?: Record<string, unknown>,
  options?: SchemaValidationOptions,
): SchemaValidationResult {
  const checkedAt = new Date().toISOString();
  if (!rawSchema) {
    return { checked: false, valid: true, violations: [], checkedAt };
  }

  const violations: SchemaViolation[] = [];
  const MAX_VIOLATIONS = 40;
  const strictAdditional = Boolean(options?.strictAdditionalProperties);

  function walkInto(
    val: unknown,
    nodeSchema: unknown,
    path: string,
    depth: number,
    outViolations: SchemaViolation[],
  ): void {
    if (outViolations.length >= MAX_VIOLATIONS || depth > 10) return;
    const schema = resolveSchemaRef(nodeSchema, rootDoc);
    if (!schema) return;

    if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
      const merged = mergeAllOf(schema.allOf, rootDoc, depth + 1);
      walkInto(val, merged, path, depth + 1, outViolations);
      return;
    }

    if (val === null && schema.nullable === true) {
      return;
    }

    const matchesSubSchema = (sub: unknown, nextDepth: number): boolean => {
      const subViolations: SchemaViolation[] = [];
      walkInto(val, sub, path, nextDepth, subViolations);
      return subViolations.length === 0;
    };

    if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
      if (depth >= 10) return;
      const anyMatch = schema.anyOf.some((sub) => matchesSubSchema(sub, depth + 1));
      if (!anyMatch) {
        outViolations.push({
          path,
          kind: 'type-mismatch',
          expected: 'anyOf schema match',
          actual: getRuntimeType(val),
          message: `Value at "${path}" did not satisfy anyOf schemas`,
        });
      }
      return;
    }

    if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
      if (depth >= 10) return;
      const matchCount = schema.oneOf.filter((sub) => matchesSubSchema(sub, depth + 1)).length;
      if (matchCount !== 1) {
        outViolations.push({
          path,
          kind: 'constraint-mismatch',
          expected: 'exactly 1 oneOf match',
          actual: `${matchCount} matches`,
          message: `Value at "${path}" matched ${matchCount} oneOf schemas (expected exactly 1)`,
        });
      }
      return;
    }

    const expectedTypes: string[] = Array.isArray(schema.type)
      ? schema.type.filter((t): t is string => typeof t === 'string')
      : typeof schema.type === 'string'
        ? [schema.type]
        : schema.properties
          ? ['object']
          : schema.items
            ? ['array']
            : [];

    if (expectedTypes.length > 0) {
      const matched = expectedTypes.some((t) => matchesSchemaType(val, t));
      if (!matched) {
        outViolations.push({
          path,
          kind: 'type-mismatch',
          expected: expectedTypes.join(' | '),
          actual: getRuntimeType(val),
          message: `Expected ${expectedTypes.join(' | ')}, got ${getRuntimeType(val)}`,
        });
        return;
      }
    }

    if (Array.isArray(schema.enum) && schema.enum.length > 0) {
      const enumHit = schema.enum.some((candidate) => candidate === val);
      if (!enumHit) {
        outViolations.push({
          path,
          kind: 'enum-mismatch',
          expected: schema.enum.map((v) => JSON.stringify(v)).join(', '),
          actual: JSON.stringify(val),
          message: `Value ${JSON.stringify(val)} is not in enum [${schema.enum.map((v) => JSON.stringify(v)).join(', ')}]`,
        });
      }
    }

    // String rules: minLength, maxLength, format, ReDoS-safe pattern
    if (typeof val === 'string') {
      if (
        typeof schema.minLength === 'number' &&
        Number.isFinite(schema.minLength) &&
        val.length < schema.minLength
      ) {
        outViolations.push({
          path,
          kind: 'constraint-mismatch',
          expected: `minLength ${schema.minLength}`,
          actual: `length ${val.length}`,
          message: `String length ${val.length} is less than minLength ${schema.minLength}`,
        });
      }
      if (
        typeof schema.maxLength === 'number' &&
        Number.isFinite(schema.maxLength) &&
        val.length > schema.maxLength
      ) {
        outViolations.push({
          path,
          kind: 'constraint-mismatch',
          expected: `maxLength ${schema.maxLength}`,
          actual: `length ${val.length}`,
          message: `String length ${val.length} exceeds maxLength ${schema.maxLength}`,
        });
      }
      if (
        typeof schema.format === 'string' &&
        schema.format.trim() &&
        !matchesStringFormat(val, schema.format.trim())
      ) {
        outViolations.push({
          path,
          kind: 'format-mismatch',
          expected: schema.format.trim(),
          actual: val.slice(0, 60),
          message: `String does not match format "${schema.format.trim()}"`,
        });
      }
      if (
        typeof schema.pattern === 'string' &&
        schema.pattern.length > 0 &&
        val.length <= MAX_REGEX_INPUT_LENGTH
      ) {
        if (isSafeRegexPattern(schema.pattern)) {
          try {
            const re = new RegExp(schema.pattern, 'u');
            if (!re.test(val)) {
              outViolations.push({
                path,
                kind: 'constraint-mismatch',
                expected: `pattern /${schema.pattern}/`,
                actual: val.slice(0, 60),
                message: `String does not match pattern /${schema.pattern}/`,
              });
            }
          } catch {
            /* Ignore invalid regex pattern in external spec */
          }
        }
      }
    }

    // Number / integer rules: minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf
    if (typeof val === 'number' && Number.isFinite(val)) {
      if (typeof schema.minimum === 'number' && Number.isFinite(schema.minimum)) {
        const isExcl = schema.exclusiveMinimum === true;
        if (isExcl ? val <= schema.minimum : val < schema.minimum) {
          outViolations.push({
            path,
            kind: 'constraint-mismatch',
            expected: `${isExcl ? '>' : '>='} ${schema.minimum}`,
            actual: String(val),
            message: `Number ${val} must be ${isExcl ? '>' : '>='} ${schema.minimum}`,
          });
        }
      }
      if (
        typeof schema.exclusiveMinimum === 'number' &&
        Number.isFinite(schema.exclusiveMinimum) &&
        val <= schema.exclusiveMinimum
      ) {
        outViolations.push({
          path,
          kind: 'constraint-mismatch',
          expected: `> ${schema.exclusiveMinimum}`,
          actual: String(val),
          message: `Number ${val} must be > ${schema.exclusiveMinimum}`,
        });
      }
      if (typeof schema.maximum === 'number' && Number.isFinite(schema.maximum)) {
        const isExcl = schema.exclusiveMaximum === true;
        if (isExcl ? val >= schema.maximum : val > schema.maximum) {
          outViolations.push({
            path,
            kind: 'constraint-mismatch',
            expected: `${isExcl ? '<' : '<='} ${schema.maximum}`,
            actual: String(val),
            message: `Number ${val} must be ${isExcl ? '<' : '<='} ${schema.maximum}`,
          });
        }
      }
      if (
        typeof schema.exclusiveMaximum === 'number' &&
        Number.isFinite(schema.exclusiveMaximum) &&
        val >= schema.exclusiveMaximum
      ) {
        outViolations.push({
          path,
          kind: 'constraint-mismatch',
          expected: `< ${schema.exclusiveMaximum}`,
          actual: String(val),
          message: `Number ${val} must be < ${schema.exclusiveMaximum}`,
        });
      }
      if (
        typeof schema.multipleOf === 'number' &&
        Number.isFinite(schema.multipleOf) &&
        schema.multipleOf > 0
      ) {
        const quotient = val / schema.multipleOf;
        const remainder = Math.abs(val - Math.round(quotient) * schema.multipleOf);
        const tolerance = Math.max(1e-9 * Math.abs(schema.multipleOf), 1e-12);
        const isTooSmallNonZero = val !== 0 && Math.abs(val) < schema.multipleOf - tolerance;
        if (isTooSmallNonZero || remainder > tolerance) {
          outViolations.push({
            path,
            kind: 'constraint-mismatch',
            expected: `multipleOf ${schema.multipleOf}`,
            actual: String(val),
            message: `Number ${val} is not a multiple of ${schema.multipleOf}`,
          });
        }
      }
    }

    // Object rules: required, properties, additionalProperties, minProperties, maxProperties
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      const objVal = val as Record<string, unknown>;
      const ownKeys = Object.keys(objVal);
      if (typeof schema.minProperties === 'number' && ownKeys.length < schema.minProperties) {
        outViolations.push({
          path,
          kind: 'constraint-mismatch',
          expected: `minProperties ${schema.minProperties}`,
          actual: `${ownKeys.length} properties`,
          message: `Object has ${ownKeys.length} properties (minimum ${schema.minProperties})`,
        });
      }
      if (typeof schema.maxProperties === 'number' && ownKeys.length > schema.maxProperties) {
        outViolations.push({
          path,
          kind: 'constraint-mismatch',
          expected: `maxProperties ${schema.maxProperties}`,
          actual: `${ownKeys.length} properties`,
          message: `Object has ${ownKeys.length} properties (maximum ${schema.maxProperties})`,
        });
      }

      const required = Array.isArray(schema.required)
        ? schema.required.filter((r): r is string => typeof r === 'string')
        : [];
      for (const reqKey of required) {
        if (!Object.prototype.hasOwnProperty.call(objVal, reqKey) || objVal[reqKey] === undefined) {
          outViolations.push({
            path: `${path}.${reqKey}`,
            kind: 'missing-required',
            expected: 'required field',
            actual: 'missing',
            message: `Missing required field "${reqKey}"`,
          });
        }
      }

      const props = asSchemaObject(schema.properties);
      const disallowExtra =
        schema.additionalProperties === false ||
        (strictAdditional && schema.additionalProperties !== true && props !== null);
      if (disallowExtra) {
        for (const k of ownKeys) {
          if (outViolations.length >= MAX_VIOLATIONS) break;
          if (!props || !Object.prototype.hasOwnProperty.call(props, k)) {
            outViolations.push({
              path: `${path}.${k}`,
              kind: 'additional-property',
              expected: 'declared property',
              actual: k,
              message: `Unexpected additional property "${k}"`,
            });
          }
        }
      }

      if (props) {
        for (const [key, propSchema] of Object.entries(props)) {
          if (Object.prototype.hasOwnProperty.call(objVal, key) && objVal[key] !== undefined) {
            walkInto(objVal[key], propSchema, `${path}.${key}`, depth + 1, outViolations);
          }
        }
      }
    } else if (Array.isArray(val)) {
      if (
        typeof schema.minItems === 'number' &&
        Number.isFinite(schema.minItems) &&
        val.length < schema.minItems
      ) {
        outViolations.push({
          path,
          kind: 'constraint-mismatch',
          expected: `minItems ${schema.minItems}`,
          actual: `${val.length} items`,
          message: `Array has ${val.length} items (minimum ${schema.minItems})`,
        });
      }
      if (
        typeof schema.maxItems === 'number' &&
        Number.isFinite(schema.maxItems) &&
        val.length > schema.maxItems
      ) {
        outViolations.push({
          path,
          kind: 'constraint-mismatch',
          expected: `maxItems ${schema.maxItems}`,
          actual: `${val.length} items`,
          message: `Array has ${val.length} items (maximum ${schema.maxItems})`,
        });
      }
      if (schema.uniqueItems === true && val.length <= 500) {
        const canonicalSerialize = (item: unknown, d = 0): string => {
          if (d > 8) return '"[DepthCap]"';
          if (item === null || typeof item !== 'object') return JSON.stringify(item);
          if (Array.isArray(item)) {
            return `[${item.map((el) => canonicalSerialize(el, d + 1)).join(',')}]`;
          }
          const rec = item as Record<string, unknown>;
          const sortedKeys = Object.keys(rec).sort();
          return `{${sortedKeys.map((k) => `${JSON.stringify(k)}:${canonicalSerialize(rec[k], d + 1)}`).join(',')}}`;
        };
        const seen = new Set<string>();
        for (let i = 0; i < val.length; i++) {
          const serialized = canonicalSerialize(val[i]);
          if (seen.has(serialized)) {
            outViolations.push({
              path: `${path}[${i}]`,
              kind: 'constraint-mismatch',
              expected: 'unique items',
              actual: `duplicate at index ${i}`,
              message: `Duplicate array item at index ${i}`,
            });
            break;
          }
          seen.add(serialized);
        }
      }
      if (schema.items) {
        const sampleCount = Math.min(val.length, 20);
        for (let i = 0; i < sampleCount; i++) {
          walkInto(val[i], schema.items, `${path}[${i}]`, depth + 1, outViolations);
        }
      }
    }
  }

  walkInto(data, rawSchema, '$', 0, violations);
  return {
    checked: true,
    valid: violations.length === 0,
    violations,
    checkedAt,
  };
}
