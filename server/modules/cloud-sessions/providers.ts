/**
 * @file 定义云端 Web 编程会话适配器契约与 Gemini Web 内置配置。
 * @implementation 通过无障碍角色语义定位输入区与发送按钮，避免依赖脆弱的混淆 CSS 选择器，并识别登录重定向与会话持久化 URL。
 * @updated 2026-12-25T18:35:00-08:00
 */
import type { DesktopBrowserSnapshotFind } from '#shared/desktop/browser.js';

export interface CloudSessionProvider {
  readonly id: string;
  readonly displayName: string;
  readonly entryUrl: string;
  readonly writeOrigins: readonly string[];
  readonly navigationOrigins: readonly string[];
  readonly taskModeFindQueries?: readonly DesktopBrowserSnapshotFind[];
  readonly taskModeInputPatterns?: readonly RegExp[];
  readonly chatModeInputPatterns?: readonly RegExp[];
  readonly inputFindQueries: readonly DesktopBrowserSnapshotFind[];
  readonly sendButtonFindQueries: readonly DesktopBrowserSnapshotFind[];
  readonly stopButtonFindQueries?: readonly DesktopBrowserSnapshotFind[];
  readonly submitViaEnterFallback: boolean;
  isAuthWallUrl(url: string): boolean;
  extractSessionUrl(url: string): string | undefined;
}

const GEMINI_AUTH_HOST_PATTERNS = [/^accounts\.google\.com$/i, /^myaccount\.google\.com$/i];
const GEMINI_AUTH_PATH_PATTERNS = [/\/signin\b/i, /\/ServiceLogin\b/i, /\/challenge\b/i];

function parseSafeUrl(raw: string): URL | undefined {
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

export const geminiWebProvider: CloudSessionProvider = {
  id: 'gemini-web',
  displayName: 'Gemini Web',
  entryUrl: 'https://gemini.google.com/app',
  writeOrigins: ['https://gemini.google.com'],
  navigationOrigins: [
    'https://gemini.google.com',
    'https://accounts.google.com',
    'https://myaccount.google.com',
  ],
  taskModeFindQueries: [
    { role: 'tab', name: '任务' },
    { role: 'button', name: '任务' },
    { role: 'radio', name: '任务' },
    { role: 'switch', name: '任务' },
    { role: 'tab', name: 'Task' },
    { role: 'button', name: 'Task' },
    { role: 'radio', name: 'Task' },
    { role: 'switch', name: 'Task' },
  ],
  taskModeInputPatterns: [/需要我为你做些什么/u, /what can i do for you/iu, /describe.*task/iu],
  chatModeInputPatterns: [/问问\s*Gemini/iu, /ask\s*Gemini/iu],
  inputFindQueries: [{ role: 'textbox', editable: true }, { editable: true }],
  sendButtonFindQueries: [
    { role: 'button', name: '提交' },
    { role: 'button', name: '发送' },
    { role: 'button', name: 'Send' },
    { role: 'button', name: 'Submit' },
    { role: 'button', name: '提问' },
  ],
  stopButtonFindQueries: [
    { role: 'button', name: '停止' },
    { role: 'button', name: 'Stop' },
  ],
  submitViaEnterFallback: true,
  isAuthWallUrl(rawUrl: string): boolean {
    const parsed = parseSafeUrl(rawUrl);
    if (!parsed) return false;
    if (GEMINI_AUTH_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname))) {
      return true;
    }
    return GEMINI_AUTH_PATH_PATTERNS.some((pattern) => pattern.test(parsed.pathname));
  },
  extractSessionUrl(rawUrl: string): string | undefined {
    const parsed = parseSafeUrl(rawUrl);
    if (!parsed) return undefined;
    if (!/^(?:www\.)?gemini\.google\.com$/i.test(parsed.hostname)) return undefined;
    const [first, second, third] = parsed.pathname.split('/').filter(Boolean);
    // https://gemini.google.com/app/<chat_id>
    if (first === 'app' && second && second.length >= 4) {
      return `${parsed.origin}${parsed.pathname}`;
    }
    // https://gemini.google.com/gem/<gem_id>/<chat_id>
    if (first === 'gem' && second && third && third.length >= 4) {
      return `${parsed.origin}${parsed.pathname}`;
    }
    return undefined;
  },
};

export const cloudSessionProviders: ReadonlyMap<string, CloudSessionProvider> = new Map([
  [geminiWebProvider.id, geminiWebProvider],
]);

export function isOriginAllowed(rawUrl: string, allowedOrigins: readonly string[]): boolean {
  const parsed = parseSafeUrl(rawUrl);
  if (!parsed) return false;
  return allowedOrigins.includes(parsed.origin);
}
