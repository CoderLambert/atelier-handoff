/**
 * @file 内置前端 HTTP 请求与 SSE 模块只读基线片段包。
 * @implementation 提供整文件级业务 API 客户端模块（isFileTemplate）与可取消 SSE 订阅模块，展示跨项目模块级补全模式。
 * @updated 2026-12-30T14:25:00+08:00
 */
import type { SnippetPackFile } from '../snippet-schema.js';

export const BUILTIN_HTTP_CLIENT_SNIPPET_PACK: SnippetPackFile = {
  schemaVersion: 2,
  id: 'http-client-snippets',
  name: 'HTTP & API Module Snippets',
  description: 'Typed frontend API client modules and AbortSignal-aware request scaffolds.',
  previewLanguage: 'typescript',
  languages: ['typescript', 'javascript'],
  tags: ['http', 'api', 'fetch', 'module'],
  enabled: true,
  snippets: [
    {
      id: 'http.resource-api-module',
      prefix: ['apimodule', 'api-client'],
      detail: 'Typed Resource API Client Module (File Template)',
      category: 'API Module',
      whenToUse: 'Scaffold a complete typed CRUD HTTP client module for a domain resource.',
      tags: ['api', 'fetch', 'crud', 'module'],
      isFileTemplate: true,
      description:
        '将某一业务领域的列表、详情与创建请求收敛为独立类型安全 API 模块，支持 AbortSignal 取消。',
      notes: ['避免在模块内部硬编码凭据，应通过拦截器或请求选项注入鉴权头。'],
      docsUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch',
      body: [
        'export interface ${1:Order} {',
        '  readonly id: string;',
        '  readonly name: string;',
        '}',
        '',
        'export function create${1:Order}Api(baseUrl: string) {',
        '  return {',
        '    async list(signal?: AbortSignal): Promise<readonly ${1:Order}[]> {',
        '      const res = await fetch(`\\${baseUrl}/${2:orders}`, { signal });',
        '      if (!res.ok) throw new Error(`HTTP \\${res.status}: \\${res.statusText}`);',
        '      return (await res.json()) as readonly ${1:Order}[];',
        '    },',
        '    async get(id: string, signal?: AbortSignal): Promise<${1:Order}> {',
        '      const res = await fetch(`\\${baseUrl}/${2:orders}/\\${encodeURIComponent(id)}`, { signal });',
        '      if (!res.ok) throw new Error(`HTTP \\${res.status}: \\${res.statusText}`);',
        '      return (await res.json()) as ${1:Order};',
        '    },',
        '  };',
        '}$0',
      ],
      source: { origin: 'builtin' },
    },
    {
      id: 'http.fetch-timeout',
      prefix: ['fetchtimeout', 'req-timeout'],
      detail: 'Fetch JSON with AbortSignal.timeout',
      category: 'API Module',
      whenToUse: 'Issue a JSON request with a bounded timeout and clean abort handling.',
      tags: ['fetch', 'timeout', 'abort'],
      description:
        '使用标准 AbortSignal.timeout 限制单次 HTTP 请求最大等待时长，避免请求长期挂起。',
      docsUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static',
      body: [
        'const response = await fetch(${1:url}, {',
        "  method: '${2|GET,POST,PUT,DELETE|}',",
        '  signal: AbortSignal.timeout(${3:8000}),',
        '});',
        'if (!response.ok) {',
        '  throw new Error(`HTTP \\${response.status}: \\${response.statusText}`);',
        '}',
        'const ${4:data} = (await response.json()) as ${5:unknown};$0',
      ],
      source: { origin: 'builtin' },
    },
  ],
};
