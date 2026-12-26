/**
 * @file 定义扩展加载与运行态诊断文案及结构化归类器。
 * @implementation 集中维护 extensionDiagnosticMessages 与 classifyExtensionDiagnostic，供服务端诊断输出和前端展示复用。
 * @updated 2026-12-26T06:15:00-06:00
 */

export const extensionDiagnosticMessages = {
  invalidFrontmatter: 'Markdown frontmatter 格式无效。',
  unclosedFrontmatter: 'Markdown frontmatter 缺少结束标记。',
  emptyBody: '请填写扩展说明正文。',
  unsupportedPackage: '此扩展包含动态命令、钩子、专用权限配置或包中不存在的附属文件。',
  unsupportedMarkdown:
    '此扩展依赖 Claude Code 的动态命令、脚本、附属文件或专用工具配置。当前支持独立 Markdown 说明。',
  manifestEncoding: 'SKILL.md 必须使用 UTF-8 编码。',
  manifestTooLarge: 'SKILL.md 超过读取上限。',
  authRequired: 'MCP 服务要求有效的凭据。',
  connectionFailed: 'MCP 连接或调用失败。请检查地址、进程参数和服务端日志。',
  processLimit: '已打开 8 个常驻 MCP。停用不再使用的服务后重试。',
  sessionClosedRetry: 'MCP 会话已关闭，请重新发起工具调用。',
  sessionClosed: 'MCP 会话已关闭。',
  nativeBrowser: '请使用桌面内置浏览器工具。',
  secretMetadata: 'MCP 工具描述包含配置中的凭据，请修改服务端工具定义。',
} as const;

export type ExtensionDiagnosticCode =
  | 'invalid_frontmatter'
  | 'unclosed_frontmatter'
  | 'empty_body'
  | 'unsupported_package'
  | 'unsupported_markdown'
  | 'manifest_encoding'
  | 'manifest_too_large'
  | 'auth_required'
  | 'connection_failed'
  | 'process_limit'
  | 'session_closed_retry'
  | 'session_closed'
  | 'native_browser'
  | 'secret_metadata'
  | 'discovered_tools'
  | 'environment_required';

const staticDiagnosticMap = new Map<string, ExtensionDiagnosticCode>([
  [extensionDiagnosticMessages.invalidFrontmatter, 'invalid_frontmatter'],
  [extensionDiagnosticMessages.unclosedFrontmatter, 'unclosed_frontmatter'],
  [extensionDiagnosticMessages.emptyBody, 'empty_body'],
  [extensionDiagnosticMessages.unsupportedPackage, 'unsupported_package'],
  [extensionDiagnosticMessages.unsupportedMarkdown, 'unsupported_markdown'],
  [extensionDiagnosticMessages.manifestEncoding, 'manifest_encoding'],
  [extensionDiagnosticMessages.manifestTooLarge, 'manifest_too_large'],
  [extensionDiagnosticMessages.authRequired, 'auth_required'],
  [extensionDiagnosticMessages.connectionFailed, 'connection_failed'],
  [extensionDiagnosticMessages.processLimit, 'process_limit'],
  [extensionDiagnosticMessages.sessionClosedRetry, 'session_closed_retry'],
  [extensionDiagnosticMessages.sessionClosed, 'session_closed'],
  [extensionDiagnosticMessages.nativeBrowser, 'native_browser'],
  [extensionDiagnosticMessages.secretMetadata, 'secret_metadata'],
]);

export type ClassifiedExtensionDiagnostic =
  | { code: Exclude<ExtensionDiagnosticCode, 'discovered_tools' | 'environment_required'> }
  | { code: 'discovered_tools'; count: number }
  | { code: 'environment_required'; name: string };

export function classifyExtensionDiagnostic(
  message: string | undefined,
): ClassifiedExtensionDiagnostic | undefined {
  if (!message) return undefined;
  const staticCode = staticDiagnosticMap.get(message);
  if (staticCode) {
    return {
      code: staticCode as Exclude<
        ExtensionDiagnosticCode,
        'discovered_tools' | 'environment_required'
      >,
    };
  }
  const discovered = /^已发现 (\d+) 项工具。$/.exec(message);
  if (discovered) {
    return { code: 'discovered_tools', count: Number(discovered[1]) };
  }
  const environment = /^请在本机服务环境中设置 ([A-Za-z_][A-Za-z0-9_]*)。$/.exec(message);
  if (environment?.[1]) {
    return { code: 'environment_required', name: environment[1] };
  }
  return undefined;
}
