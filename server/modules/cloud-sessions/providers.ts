/**
 * @file 定义云端 Web 编程会话适配器契约与 Gemini Web 内置配置。
 * @implementation 通过精确控件名称匹配、输入框与标题模式双重核验定位「任务」模式与输入区，支持多账号会话 URL 提取与登录墙识别。
 * @updated 2026-12-28T09:45:00Z
 */
import { claudeWebProvider } from './providers/claude-web.js';
import type { CloudSessionProvider } from './types.js';

export type { CloudSessionProvider };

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
    { role: 'tab', name: '任务', exact: true },
    { role: 'radio', name: '任务', exact: true },
    { role: 'button', name: '任务', exact: true },
    { role: 'switch', name: '任务', exact: true },
    { role: 'tab', name: 'Task', exact: true },
    { role: 'radio', name: 'Task', exact: true },
    { role: 'button', name: 'Task', exact: true },
    { role: 'switch', name: 'Task', exact: true },
  ],
  taskModeInputPatterns: [
    /来把手头的事情一清吧/u,
    /让我来[！!，,\s]*接下来怎么做/u,
    /需要我为你做些什么/u,
    /描述.*任务/u,
    /输入任务/u,
    /what can i do for you/iu,
    /describe.*task/iu,
    /what.*get done/iu,
  ],
  taskModeHeadingPatterns: [
    /来把手头的事情一清吧/u,
    /让我来[！!，,\s]*接下来怎么做/u,
    /let'?s get.*done/iu,
  ],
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
    const rawSegments = parsed.pathname.split('/').filter(Boolean);
    const segments =
      rawSegments[0] === 'u' && rawSegments[1] && /^\d+$/.test(rawSegments[1])
        ? rawSegments.slice(2)
        : rawSegments;
    const [first, second, third] = segments;
    // https://gemini.google.com/app/<chat_id> (or /u/<idx>/app/<chat_id>)
    if (first === 'app' && second && second.length >= 4) {
      return `${parsed.origin}${parsed.pathname}`;
    }
    // https://gemini.google.com/gem/<gem_id>/<chat_id> (or /u/<idx>/gem/<gem_id>/<chat_id>)
    if (first === 'gem' && second && third && third.length >= 4) {
      return `${parsed.origin}${parsed.pathname}`;
    }
    return undefined;
  },
};

export { claudeWebProvider };

export const cloudSessionProviders: ReadonlyMap<string, CloudSessionProvider> = new Map([
  [geminiWebProvider.id, geminiWebProvider],
  [claudeWebProvider.id, claudeWebProvider],
]);

export function isOriginAllowed(rawUrl: string, allowedOrigins: readonly string[]): boolean {
  const parsed = parseSafeUrl(rawUrl);
  if (!parsed) return false;
  return allowedOrigins.includes(parsed.origin);
}
