/**
 * @file 管理 MCP 连接、工具发现和调用。
 * @implementation 以服务和工作目录隔离连接，让本地进程在该目录启动，并在调用前复核授权。
 * @updated 2026-12-28T13:02:00-08:00
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import { AppError, type DiscoveredTool } from '#shared/types.js';
import type { EnabledMcp } from './extensions.js';
import { launchPreviewBrowser, readBrowserFrame } from '../desktop/browser-preview.js';

export const MCP_CONNECT_TIMEOUT = 8_000;
const MCP_CALL_TIMEOUT = 30_000;

function configurationError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (
    error instanceof UnauthorizedError ||
    /\b(?:401|403)\b/.test(error instanceof Error ? error.message : '')
  ) {
    return new AppError('MCP_AUTH_REQUIRED', 'MCP 服务要求有效的凭据。', 401);
  }
  return new AppError(
    'MCP_CONNECTION_FAILED',
    'MCP 连接或调用失败。请检查地址、进程参数和服务端日志。',
    502,
  );
}

function recordInlineSecret(key: string, value: string, secrets: string[]) {
  const trimmed = value.trim();
  if (
    trimmed.length >= 6 &&
    /(?:auth|token|secret|pass|pwd|key|cookie|credential|bearer|private)/iu.test(key)
  ) {
    secrets.push(trimmed);
  }
}

export function resolveRemoteHeaders(
  remote: Extract<EnabledMcp['transport'], { type: 'http' | 'sse' }>,
  readEnv: (key: string) => string,
  secrets: string[] = [],
) {
  const headers: Record<string, string> = {};
  let hasAuthorization = false;
  for (const [k, v] of Object.entries(remote.headers ?? {})) {
    headers[k] = v;
    if (v) {
      recordInlineSecret(k, v, secrets);
      if (k.toLowerCase() === 'authorization') hasAuthorization = true;
    }
  }
  if (remote.tokenEnv && !hasAuthorization) {
    headers.Authorization = `Bearer ${readEnv(remote.tokenEnv)}`;
  }
  return headers;
}

export function resolveStdioEnv(
  stdio: Extract<EnabledMcp['transport'], { type: 'stdio' }>,
  readEnv: (key: string) => string,
  secrets: string[] = [],
) {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(stdio.env ?? {})) {
    env[k] = v;
    if (v) recordInlineSecret(k, v, secrets);
  }
  for (const key of stdio.envNames) {
    if (env[key]) continue;
    env[key] = readEnv(key);
  }
  return env;
}

function createConnection(server: EnabledMcp, cwd: string) {
  const config = server.transport;
  const client = new Client({ name: 'atelier', version: '0.2.0' });
  const secrets: string[] = [];
  const readEnv = (key: string) => {
    const value = process.env[key];
    if (!value) throw new AppError('MCP_AUTH_REQUIRED', `请在本机服务环境中设置 ${key}。`, 401);
    secrets.push(value);
    return value;
  };
  const buildRemoteHeaders = (remote: Extract<EnabledMcp['transport'], { type: 'http' | 'sse' }>) =>
    resolveRemoteHeaders(remote, readEnv, secrets);
  const buildStdioEnv = (stdio: Extract<EnabledMcp['transport'], { type: 'stdio' }>) =>
    resolveStdioEnv(stdio, readEnv, secrets);
  const transport =
    config.type === 'http'
      ? new StreamableHTTPClientTransport(new URL(config.url), {
          requestInit: {
            headers: buildRemoteHeaders(config),
          },
          fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }),
          reconnectionOptions: {
            maxReconnectionDelay: 0,
            initialReconnectionDelay: 0,
            reconnectionDelayGrowFactor: 1,
            maxRetries: 0,
          },
        })
      : config.type === 'sse'
        ? new SSEClientTransport(new URL(config.url), {
            requestInit: {
              headers: buildRemoteHeaders(config),
            },
            fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }),
          })
        : new StdioClientTransport({
            command: config.command,
            args: config.args,
            env: buildStdioEnv(config),
            cwd,
            stderr: 'ignore',
            maxBufferSize: 1024 * 1024,
          });
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= client.close().catch(() => {}));
  return { client, transport, secrets, close };
}

type Connection = ReturnType<typeof createConnection>;
type Session = {
  transportKey: string;
  id: string;
  cwd: string;
  projectId: string;
  browser?: Promise<Awaited<ReturnType<typeof launchPreviewBrowser>> | undefined>;
  frame?: ReturnType<typeof readBrowserFrame>;
  pageUrl?: string;
  connection?: Connection;
  tail: Promise<unknown>;
};

export class McpSessions {
  private readonly sessions = new Map<string, Session>();

  async close(id: string) {
    await Promise.all(
      [...this.sessions.entries()]
        .filter(([, session]) => session.id === id)
        .map(([key]) => this.closeEntry(key)),
    );
  }

  async closeDirectory(cwd: string) {
    await Promise.all(
      [...this.sessions.entries()]
        .filter(([, session]) => session.cwd === cwd)
        .map(([key]) => this.closeEntry(key)),
    );
  }

  private async closeEntry(key: string) {
    const session = this.sessions.get(key);
    this.sessions.delete(key);
    await session?.connection?.close();
    await (await session?.browser)?.close();
  }

  async preview(projectId: string, enabledServerIds: Set<string>, includeImage: boolean) {
    const entry = [...this.sessions.entries()]
      .reverse()
      .find(
        ([, session]) =>
          session.projectId === projectId &&
          enabledServerIds.has(session.id) &&
          Boolean(session.browser),
      )?.[1];
    const browser = await entry?.browser;
    if (!browser || !entry) return null;
    if (!includeImage)
      return readBrowserFrame(browser.endpoint, false, entry.pageUrl).catch(() => null);
    entry.frame ??= readBrowserFrame(browser.endpoint, true, entry.pageUrl)
      .catch(() => null)
      .finally(() => {
        entry.frame = undefined;
      });
    return entry.frame;
  }

  noteBrowserPage(id: string, projectId: string, cwd: string, text: string) {
    const entry = this.sessions.get(JSON.stringify([id, projectId, cwd]));
    const url = /^- Page URL: (https?:\/\/[^\r\n]+)$/m.exec(text)?.[1];
    if (entry?.browser && url) entry.pageUrl = url.trim();
  }

  async shutdown() {
    await Promise.all([...this.sessions.keys()].map((key) => this.closeEntry(key)));
  }

  async use<T>(
    server: EnabledMcp,
    cwd: string,
    signal: AbortSignal,
    work: (client: Client, secrets: string[]) => Promise<T>,
    verify?: () => void | Promise<void>,
    projectId = server.projectId,
  ): Promise<T> {
    signal.throwIfAborted();
    await verify?.();
    signal.throwIfAborted();
    const key = JSON.stringify([server.id, projectId, cwd]);
    const transportKey = JSON.stringify(server.transport);
    let session = this.sessions.get(key);
    if (session && session.transportKey !== transportKey) {
      await this.closeEntry(key);
      return this.use(server, cwd, signal, work, verify, projectId);
    }
    if (!session) {
      if (this.sessions.size >= 8)
        throw new AppError(
          'MCP_SESSION_LIMIT',
          '已打开 8 个常驻 MCP。停用不再使用的服务后重试。',
          409,
        );
      session = {
        transportKey,
        id: server.id,
        cwd,
        projectId,
        tail: Promise.resolve(),
      };
      this.sessions.set(key, session);
    }
    const entry = session;
    const execute = entry.tail
      .catch(() => undefined)
      .then(async () => {
        signal.throwIfAborted();
        await verify?.();
        signal.throwIfAborted();
        if (this.sessions.get(key) !== entry)
          throw new AppError('MCP_SESSION_CLOSED', 'MCP 会话已关闭，请重新发起工具调用。', 409);
        try {
          if (!entry.connection) {
            let configured = server;
            const config = server.transport;
            if (
              config.type === 'stdio' &&
              config.args.some((arg) => arg.endsWith('/@playwright/mcp/cli.js')) &&
              config.args.includes('--headless') &&
              config.args.includes('--isolated') &&
              config.args[config.args.indexOf('--executable-path') + 1] === '/usr/bin/chromium' &&
              !config.args.some((arg) =>
                /^--(?:cdp-endpoint|browser|user-data-dir|extension|config|no-sandbox)(?:=|$)/.test(
                  arg,
                ),
              )
            ) {
              entry.browser = launchPreviewBrowser(signal).catch(() => undefined);
              const browser = await entry.browser;
              signal.throwIfAborted();
              if (this.sessions.get(key) !== entry)
                throw new AppError('MCP_SESSION_CLOSED', 'MCP 会话已关闭。', 409);
              if (browser)
                configured = {
                  ...server,
                  transport: {
                    ...config,
                    args: [...config.args, '--cdp-endpoint', browser.endpoint],
                  },
                };
            }
            const connection = createConnection(configured, cwd);
            entry.connection = connection;
            connection.client.onclose = () => {
              if (this.sessions.get(key) === entry) void this.closeEntry(key).catch(() => {});
            };
            await connection.client.connect(connection.transport, {
              timeout: MCP_CONNECT_TIMEOUT,
              signal,
            });
          }
          signal.throwIfAborted();
          return await work(entry.connection.client, entry.connection.secrets);
        } catch (error) {
          if (!(error instanceof AppError) && this.sessions.get(key) === entry)
            await this.closeEntry(key);
          signal.throwIfAborted();
          throw configurationError(error);
        }
      });
    entry.tail = execute;
    return execute;
  }
}

async function useClient<T>(
  server: EnabledMcp,
  cwd: string,
  signal: AbortSignal,
  work: (client: Client, secrets: string[]) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted();
  const { client, transport, secrets, close } = createConnection(server, cwd);
  const abort = () => {
    void close();
  };
  signal.addEventListener('abort', abort, { once: true });
  try {
    await client.connect(transport, { timeout: MCP_CONNECT_TIMEOUT, signal });
    signal.throwIfAborted();
    return await work(client, secrets);
  } catch (error) {
    signal.throwIfAborted();
    throw configurationError(error);
  } finally {
    signal.removeEventListener('abort', abort);
    await close();
  }
}

async function discover(client: Client, signal: AbortSignal): Promise<DiscoveredTool[]> {
  const tools = new Map<string, DiscoveredTool>();
  let cursor: string | undefined;
  const visited = new Set<string>();
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined, {
      timeout: MCP_CONNECT_TIMEOUT,
      signal,
    });
    for (const tool of page.tools) {
      if (tools.size >= 100) break;
      if (!/^[A-Za-z0-9_.-]{1,128}$/.test(tool.name)) continue;
      const schema = JSON.stringify(tool.inputSchema);
      tools.set(tool.name, {
        name: tool.name,
        description: (tool.description ?? '').slice(0, 500),
        ...(schema.length <= 8000 ? { inputSchema: tool.inputSchema } : {}),
      });
    }
    cursor = page.nextCursor;
    if (!cursor || visited.has(cursor)) break;
    visited.add(cursor);
  } while (visited.size < 8 && tools.size < 100);
  return [...tools.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function isLegacyDesktopPlaywright(server: EnabledMcp): boolean {
  return server.provider === 'playwright-browser' && process.env.ATELIER_DESKTOP_BROWSER === '1';
}

export async function testMcp(
  server: EnabledMcp,
  cwd: string,
  signal: AbortSignal,
): Promise<Pick<EnabledMcp, 'status' | 'statusMessage' | 'tools'>> {
  try {
    if (isLegacyDesktopPlaywright(server))
      throw new AppError('LEGACY_BROWSER_UNAVAILABLE', '请使用桌面内置浏览器工具。', 409);
    const tools = await useClient(server, cwd, signal, async (client, secrets) => {
      const definitions = await discover(client, signal);
      // Remote tool metadata is displayable data. Never echo configured secret values.
      const encoded = JSON.stringify(definitions);
      if (secrets.some((secret) => encoded.includes(JSON.stringify(secret).slice(1, -1)))) {
        throw new AppError(
          'MCP_TOOL_METADATA_INVALID',
          'MCP 工具描述包含配置中的凭据，请修改服务端工具定义。',
          502,
        );
      }
      return definitions;
    });
    return { status: 'connected', tools, statusMessage: `已发现 ${tools.length} 项工具。` };
  } catch (error) {
    const e = configurationError(error);
    return {
      status: e.code === 'MCP_AUTH_REQUIRED' ? 'needs-auth' : 'failed',
      tools: [],
      statusMessage: e.message,
    };
  }
}

export async function callMcp(
  server: EnabledMcp,
  cwd: string,
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
  beforeCall?: () => void | Promise<void>,
  sessions?: McpSessions,
  publishScreenshot?: (data: string) => Promise<string>,
  projectId = server.projectId,
): Promise<string> {
  if (!server.allowedTools.some((tool) => tool.name === name))
    throw new AppError('MCP_TOOL_NOT_ALLOWED', '当前运行未选择此工具。', 403);
  if (isLegacyDesktopPlaywright(server))
    throw new AppError('LEGACY_BROWSER_UNAVAILABLE', '请使用桌面内置浏览器工具。', 409);
  const work = async (client: Client, secrets: string[]) => {
    const discovered = await discover(client, signal);
    const current = discovered.find((tool) => tool.name === name);
    const expected = server.tools.find((tool) => tool.name === name);
    if (
      !current ||
      !expected ||
      JSON.stringify(current.inputSchema) !== JSON.stringify(expected.inputSchema)
    ) {
      throw new AppError('MCP_TOOL_CHANGED', '工具定义已变化。请重新测试连接并检查工具权限。', 409);
    }
    await beforeCall?.();
    signal.throwIfAborted();
    const screenshot = name === 'browser_take_screenshot' && publishScreenshot;
    const input = screenshot ? { ...args, filename: undefined, type: 'png' } : args;
    const response = await client.callTool({ name, arguments: input }, CallToolResultSchema, {
      timeout: MCP_CALL_TIMEOUT,
      signal,
    });
    const result = CallToolResultSchema.parse(response);
    signal.throwIfAborted();
    if (screenshot && !result.isError) {
      const image = result.content.find(
        (block) => block.type === 'image' && block.mimeType === 'image/png',
      );
      if (!image || image.type !== 'image')
        throw new AppError('MCP_SCREENSHOT_MISSING', '浏览器没有返回 PNG 截图。', 502);
      await beforeCall?.();
      signal.throwIfAborted();
      const artifactId = await screenshot(image.data);
      return `已保存网页截图到本轮交付物（ID ${artifactId}）。请提示用户点击下方卡片查看。`;
    }
    const blocks = result.content.map((block) =>
      block.type === 'text' ? block.text : `[MCP ${block.type}]`,
    );
    if (result.structuredContent && !result.content.some((block) => block.type === 'text')) {
      blocks.push(JSON.stringify(result.structuredContent));
    }
    let text = blocks.join('\n');
    if (!result.isError && name.startsWith('browser_'))
      sessions?.noteBrowserPage(server.id, projectId, cwd, text);
    for (const secret of secrets) text = text.replaceAll(secret, '[已隐藏]');
    if (result.isError)
      throw new AppError(
        'MCP_TOOL_FAILED',
        `MCP 服务报告工具执行失败。${text ? '\n' + text.slice(0, 1500) : ''}`,
        502,
      );
    return text.length > 32000 ? text.slice(0, 32000) + '\n[结果已截断]' : text || '工具执行完成。';
  };
  return sessions && server.transport.type === 'stdio' && server.transport.keepAlive
    ? sessions.use(server, cwd, signal, work, beforeCall, projectId)
    : useClient(server, cwd, signal, work);
}
