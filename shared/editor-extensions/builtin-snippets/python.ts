/**
 * @file 内置 Python & FastAPI 只读基线片段包。
 * @implementation 提供 FastAPI 异步路由、Pydantic 模型与 @asynccontextmanager 异步资源管理模板，全量带稳定语义 ID 与声明式自动导入。
 * @updated 2026-12-30T05:17:00-08:00
 */
import type { SnippetPackFile } from '../snippet-schema.js';

export const BUILTIN_PYTHON_SNIPPET_PACK: SnippetPackFile = {
  schemaVersion: 2,
  id: 'python-snippets',
  name: 'Python & FastAPI Snippets',
  description: 'Typed Python async context managers, FastAPI endpoints, and Pydantic models.',
  previewLanguage: 'python',
  languages: ['python'],
  tags: ['python', 'fastapi', 'async'],
  enabled: true,
  snippets: [
    {
      id: 'python.fastapi-route',
      prefix: ['pyroute', 'fastapi-route'],
      detail: 'FastAPI Async Route with Response Model',
      category: 'FastAPI',
      whenToUse: 'Define a typed FastAPI async endpoint with an explicit response_model.',
      tags: ['fastapi', 'http', 'async'],
      description: '声明带显式 Pydantic response_model 与文档摘要的 FastAPI 异步接口。',
      notes: ['阻塞型同步 I/O 请改用普通 def 让框架调度至线程池，避免阻塞事件循环。'],
      docsUrl: 'https://fastapi.tiangolo.com/tutorial/response-model/',
      body: [
        '@router.${1|get,post,put,delete|}("${2:/items/{item_id\\}}", response_model=${3:ItemOut})',
        'async def ${4:get_item}(item_id: str) -> ${3:ItemOut}:',
        '    """${5:Fetch a single item by ID.}"""',
        '    ${6:return await service.fetch(item_id)}$0',
      ],
      source: { origin: 'builtin' },
    },
    {
      id: 'python.async-context-manager',
      prefix: ['pyasync', 'actx'],
      detail: 'Python @asynccontextmanager',
      category: 'Async',
      whenToUse: 'Manage async client or connection lifecycles with guaranteed cleanup.',
      tags: ['python', 'async', 'contextlib'],
      description: '基于标准库 contextlib 管理异步客户端生命周期，确保异常路径下资源必定关闭。',
      notes: ['finally 块中的关闭逻辑应保持幂等且可安全取消。'],
      docsUrl: 'https://docs.python.org/3/library/contextlib.html#contextlib.asynccontextmanager',
      imports: [
        { module: 'collections.abc', named: ['AsyncIterator'] },
        { module: 'contextlib', named: ['asynccontextmanager'] },
      ],
      body: [
        '@asynccontextmanager',
        'async def ${1:managed_client}() -> AsyncIterator[${2:Client}]:',
        '    client = ${2:Client}()',
        '    try:',
        '        yield client',
        '    finally:',
        '        await client.aclose()$0',
      ],
      source: { origin: 'builtin' },
    },
  ],
};
