/**
 * @file 提供内置离线 JSON Schema Catalog 扩展（builtin.json-schemas）。
 * @implementation 向 Monaco jsonDefaults 注入 package.json、tsconfig.json/jsconfig.json 与 atelier-plugin.json 离线校验/补全 Schema，保留既有 Schema 并在停用时精准还原。
 * @updated 2026-12-21T06:31:00-08:00
 */
import type * as Monaco from 'monaco-editor';
import type { MonacoClientExtension, MonacoExtensionActivationContext } from './types';

interface JsonSchemaEntry {
  readonly uri: string;
  readonly fileMatch: readonly string[];
  readonly schema: Readonly<Record<string, unknown>>;
}

interface JsonDiagnosticsOptionsLike {
  readonly validate?: boolean;
  readonly allowComments?: boolean;
  readonly schemas?: readonly JsonSchemaEntry[];
}

interface JsonDefaultsLike {
  readonly diagnosticsOptions?: JsonDiagnosticsOptionsLike;
  readonly setDiagnosticsOptions?: (options: JsonDiagnosticsOptionsLike) => void;
}

const SCHEMA_URI_PREFIX = 'https://atelier.local/schemas/';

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
    fileMatch: ['**/tsconfig.json', 'tsconfig.json', '**/tsconfig.*.json', '**/jsconfig.json'],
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
            target: {
              type: 'string',
              enum: [
                'ES2020',
                'ES2021',
                'ES2022',
                'ES2023',
                'ES2024',
                'ESNext',
              ],
            },
            module: {
              type: 'string',
              enum: ['ESNext', 'NodeNext', 'Node16', 'CommonJS', 'Preserve'],
            },
            moduleResolution: {
              type: 'string',
              enum: ['bundler', 'nodenext', 'node16', 'node'],
            },
            strict: { type: 'boolean' },
            noEmit: { type: 'boolean' },
            skipLibCheck: { type: 'boolean' },
            isolatedModules: { type: 'boolean' },
            resolveJsonModule: { type: 'boolean' },
            jsx: {
              type: 'string',
              enum: ['react-jsx', 'react-jsxdev', 'react', 'preserve'],
            },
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

function getJsonDefaults(monaco: typeof Monaco): JsonDefaultsLike | undefined {
  const languages = monaco.languages as { readonly json?: { readonly jsonDefaults?: JsonDefaultsLike } };
  return languages.json?.jsonDefaults;
}

export const jsonSchemasExtension: MonacoClientExtension = {
  id: 'builtin.json-schemas',
  activate(ctx: MonacoExtensionActivationContext): Monaco.IDisposable {
    const jsonDefaults = getJsonDefaults(ctx.monaco);
    if (!jsonDefaults || typeof jsonDefaults.setDiagnosticsOptions !== 'function') {
      return { dispose() {} };
    }

    const prevOptions = jsonDefaults.diagnosticsOptions ?? {};
    const prevSchemas = prevOptions.schemas ?? [];
    const filteredPrev = prevSchemas.filter((item) => !item.uri.startsWith(SCHEMA_URI_PREFIX));

    jsonDefaults.setDiagnosticsOptions({
      ...prevOptions,
      validate: prevOptions.validate ?? true,
      allowComments: prevOptions.allowComments ?? true,
      schemas: [...filteredPrev, ...BUILTIN_OFFLINE_JSON_SCHEMAS],
    });

    return {
      dispose() {
        const current = jsonDefaults.diagnosticsOptions ?? {};
        const remaining = (current.schemas ?? []).filter(
          (item) => !item.uri.startsWith(SCHEMA_URI_PREFIX),
        );
        jsonDefaults.setDiagnosticsOptions?.({
          ...current,
          schemas: remaining,
        });
      },
    };
  },
};
