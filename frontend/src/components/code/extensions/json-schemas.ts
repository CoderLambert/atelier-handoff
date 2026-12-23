/**
 * @file 提供内置离线 JSON Schema Catalog 与快速修复（Quick Fix）扩展（builtin.json-schemas）。
 * @implementation 通过 Monaco 0.58 顶层 monaco.json.jsonDefaults 注入 package.json、tsconfig.json/jsconfig.json（大小写不敏感枚举）与 atelier-plugin.json 离线校验/补全 Schema，并注册 json/jsonc CodeActionProvider 为枚举值不匹配提供一键替换 Quick Fix。
 * @updated 2026-12-21T09:56:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { MonacoClientExtension, MonacoExtensionActivationContext } from './types';

interface JsonSchemaEntry {
  readonly uri: string;
  readonly fileMatch: readonly string[];
  readonly schema: Readonly<Record<string, unknown>>;
}

const SCHEMA_URI_PREFIX = 'https://atelier.local/schemas/';

function escapeCaseInsensitivePattern(value: string): string {
  let pattern = '';
  for (const ch of value) {
    if (/[a-zA-Z]/u.test(ch)) {
      pattern += `[${ch.toLowerCase()}${ch.toUpperCase()}]`;
    } else if (/[.*+?^${}()|[\]\\]/u.test(ch)) {
      pattern += `\\${ch}`;
    } else {
      pattern += ch;
    }
  }
  return pattern;
}

/**
 * Builds a JSON Schema fragment that suggests canonical `values` in completion
 * while accepting case-insensitive variants (matching TypeScript's tsconfig parser).
 */
export function buildCaseInsensitiveEnumSchema(
  values: readonly string[],
): Readonly<Record<string, unknown>> {
  return {
    anyOf: [
      { type: 'string', enum: [...values] },
      {
        type: 'string',
        pattern: `^(?:${values.map(escapeCaseInsensitivePattern).join('|')})$`,
      },
    ],
  };
}

export const BUILTIN_OFFLINE_JSON_SCHEMAS: readonly JsonSchemaEntry[] = [
  {
    uri: `${SCHEMA_URI_PREFIX}package.json`,
    fileMatch: ['**/package.json', 'package.json'],
    schema: {
      type: 'object',
      additionalProperties: true,
      properties: {
        name: { type: 'string', description: 'Package name.' },
        version: { type: 'string', description: 'Semantic version string.' },
        description: { type: 'string' },
        private: { type: 'boolean' },
        type: { type: 'string', enum: ['module', 'commonjs'] },
        main: { type: 'string' },
        module: { type: 'string' },
        types: { type: 'string' },
        bin: { type: ['string', 'object'] },
        scripts: {
          type: 'object',
          additionalProperties: { type: 'string' },
          description: 'Lifecycle and custom npm scripts.',
        },
        dependencies: {
          type: 'object',
          additionalProperties: { type: 'string' },
        },
        devDependencies: {
          type: 'object',
          additionalProperties: { type: 'string' },
        },
        peerDependencies: {
          type: 'object',
          additionalProperties: { type: 'string' },
        },
        engines: {
          type: 'object',
          additionalProperties: { type: 'string' },
        },
      },
    },
  },
  {
    uri: `${SCHEMA_URI_PREFIX}tsconfig.json`,
    fileMatch: [
      '**/tsconfig.json',
      'tsconfig.json',
      '**/tsconfig.*.json',
      'tsconfig.*.json',
      '**/jsconfig.json',
      'jsconfig.json',
    ],
    schema: {
      type: 'object',
      additionalProperties: true,
      properties: {
        extends: { type: ['string', 'array'] },
        include: { type: 'array', items: { type: 'string' } },
        exclude: { type: 'array', items: { type: 'string' } },
        files: { type: 'array', items: { type: 'string' } },
        compilerOptions: {
          type: 'object',
          additionalProperties: true,
          properties: {
            target: buildCaseInsensitiveEnumSchema([
              'ES2020',
              'ES2021',
              'ES2022',
              'ES2023',
              'ES2024',
              'ESNext',
            ]),
            module: buildCaseInsensitiveEnumSchema([
              'ESNext',
              'ES2022',
              'ES2020',
              'NodeNext',
              'Node16',
              'Node18',
              'Node20',
              'CommonJS',
              'Preserve',
            ]),
            moduleResolution: buildCaseInsensitiveEnumSchema([
              'bundler',
              'nodenext',
              'node16',
              'node',
              'classic',
            ]),
            strict: { type: 'boolean' },
            noEmit: { type: 'boolean' },
            skipLibCheck: { type: 'boolean' },
            isolatedModules: { type: 'boolean' },
            resolveJsonModule: { type: 'boolean' },
            jsx: buildCaseInsensitiveEnumSchema([
              'react-jsx',
              'react-jsxdev',
              'react',
              'react-native',
              'preserve',
            ]),
            baseUrl: { type: 'string' },
            outDir: { type: 'string' },
            rootDir: { type: 'string' },
            paths: {
              type: 'object',
              additionalProperties: { type: 'array', items: { type: 'string' } },
            },
          },
        },
      },
    },
  },
  {
    uri: `${SCHEMA_URI_PREFIX}atelier-plugin.json`,
    fileMatch: ['**/atelier-plugin.json', 'atelier-plugin.json'],
    schema: {
      type: 'object',
      required: ['id', 'name', 'version'],
      additionalProperties: true,
      properties: {
        id: { type: 'string', description: 'Unique reverse-DNS plugin identifier.' },
        name: { type: 'string', description: 'Display name of the plugin.' },
        version: { type: 'string', description: 'Plugin semantic version.' },
        description: { type: 'string' },
        trust: { type: 'string', enum: ['sandboxed', 'trusted-host'] },
        contributes: {
          type: 'object',
          additionalProperties: true,
          properties: {
            views: { type: 'array', items: { type: 'object' } },
            commands: { type: 'array', items: { type: 'object' } },
            slots: { type: 'array', items: { type: 'object' } },
          },
        },
      },
    },
  },
];

const VALID_VALUES_PATTERN = /Value is not accepted\.\s*Valid values:\s*(.+?)\.\s*(?:\(\d+\))?$/u;
const JSON_LITERAL_TOKEN_PATTERN = /"(?:\\.|[^"\\])*"|\b(?:true|false|null|-?\d+(?:\.\d+)?)\b/gu;

export function parseValidValuesFromDiagnosticMessage(message: string): readonly string[] {
  const match = VALID_VALUES_PATTERN.exec(message.trim());
  if (!match?.[1]) return [];
  const tokens = match[1].match(JSON_LITERAL_TOKEN_PATTERN) ?? [];
  return [...new Set(tokens)];
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function rankQuickFixCandidates(
  candidates: readonly string[],
  currentText: string,
): readonly string[] {
  const currentUnquoted = unquote(currentText).toLowerCase();
  if (!currentUnquoted) return candidates;
  return [...candidates].sort((a, b) => {
    const aVal = unquote(a).toLowerCase();
    const bVal = unquote(b).toLowerCase();
    const aExact = aVal === currentUnquoted ? 0 : 1;
    const bExact = bVal === currentUnquoted ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    const aPrefix = aVal.startsWith(currentUnquoted) || currentUnquoted.startsWith(aVal) ? 0 : 1;
    const bPrefix = bVal.startsWith(currentUnquoted) || currentUnquoted.startsWith(bVal) ? 0 : 1;
    if (aPrefix !== bPrefix) return aPrefix - bPrefix;
    return 0;
  });
}

export function buildJsonSchemaQuickFixes(
  model: Pick<Monaco.editor.ITextModel, 'uri' | 'getValueInRange'>,
  markers: readonly Monaco.editor.IMarkerData[],
): Monaco.languages.CodeAction[] {
  const actions: Monaco.languages.CodeAction[] = [];
  for (const marker of markers) {
    const validValues = parseValidValuesFromDiagnosticMessage(marker.message);
    if (validValues.length === 0) continue;
    const markerRange: Monaco.IRange = {
      startLineNumber: marker.startLineNumber,
      startColumn: marker.startColumn,
      endLineNumber: marker.endLineNumber,
      endColumn: marker.endColumn,
    };
    const currentText = model.getValueInRange(markerRange);
    const ranked = rankQuickFixCandidates(validValues, currentText);
    const currentLower = unquote(currentText).toLowerCase();
    const topLower = ranked[0] ? unquote(ranked[0]).toLowerCase() : '';
    const hasTopSimilarity =
      Boolean(currentLower) &&
      (topLower === currentLower ||
        topLower.startsWith(currentLower) ||
        currentLower.startsWith(topLower));
    ranked.forEach((candidate, index) => {
      actions.push({
        title: `Replace with ${candidate}`,
        kind: 'quickfix',
        diagnostics: [marker],
        isPreferred: index === 0 && hasTopSimilarity,
        edit: {
          edits: [
            {
              resource: model.uri,
              versionId: undefined,
              textEdit: {
                range: markerRange,
                text: candidate,
              },
            },
          ],
        },
      });
    });
  }
  return actions;
}

export const jsonSchemasExtension: MonacoClientExtension = {
  id: 'builtin.json-schemas',
  activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
    const jsonDefaults = ctx.monaco.json?.jsonDefaults;
    if (!jsonDefaults || typeof jsonDefaults.setDiagnosticsOptions !== 'function') {
      return { dispose() {} };
    }

    const prevOptions = jsonDefaults.diagnosticsOptions ?? {};
    const hadValidate = prevOptions.validate !== undefined;
    const hadAllowComments = prevOptions.allowComments !== undefined;
    const prevSchemas = prevOptions.schemas ?? [];
    const filteredPrev = prevSchemas.filter((item) => !item.uri.startsWith(SCHEMA_URI_PREFIX));

    jsonDefaults.setDiagnosticsOptions({
      ...prevOptions,
      validate: prevOptions.validate ?? true,
      allowComments: prevOptions.allowComments ?? true,
      schemas: [
        ...filteredPrev,
        ...BUILTIN_OFFLINE_JSON_SCHEMAS.map((entry) => ({
          uri: entry.uri,
          fileMatch: [...entry.fileMatch],
          schema: { ...entry.schema },
        })),
      ],
    });

    const codeActionDisposables: Monaco.IDisposable[] = [];
    if (typeof ctx.monaco.languages?.registerCodeActionProvider === 'function') {
      for (const lang of ['json', 'jsonc'] as const) {
        codeActionDisposables.push(
          ctx.monaco.languages.registerCodeActionProvider(lang, {
            provideCodeActions(model, _range, context) {
              const actions = buildJsonSchemaQuickFixes(model, context.markers);
              return { actions, dispose() {} };
            },
          }),
        );
      }
    }

    return {
      dispose() {
        for (const d of codeActionDisposables) {
          try {
            d.dispose();
          } catch {
            // Isolate provider disposal failures.
          }
        }
        const current = jsonDefaults.diagnosticsOptions ?? {};
        const remaining = (current.schemas ?? []).filter(
          (item) => !item.uri.startsWith(SCHEMA_URI_PREFIX),
        );
        const { validate, allowComments, ...rest } = current;
        const next: Monaco.json.DiagnosticsOptions = {
          ...rest,
          ...(hadValidate && validate !== undefined ? { validate } : {}),
          ...(hadAllowComments && allowComments !== undefined ? { allowComments } : {}),
          schemas: remaining,
        };
        jsonDefaults.setDiagnosticsOptions(next);
      },
    };
  },
};
