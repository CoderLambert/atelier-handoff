/**
 * @file 定义 Claude Web 云端编程会话提供方适配器。
 * @implementation 通过无障碍角色语义定位输入区、发送按钮与停止按钮，校验 claude.ai 写操作域白名单，并识别 OAuth 登录墙与 `/chat/<id>` 持久化会话 URL。
 * @updated 2026-12-26T18:10:00-08:00
 */
import type { CloudSessionProvider } from '../types.js';

const CLAUDE_AUTH_HOST_PATTERNS = [/^accounts\.google\.com$/i, /^auth\.anthropic\.com$/i];
const CLAUDE_AUTH_PATH_PATTERNS = [
  /^\/login(?:\/|$)/i,
  /^\/signin(?:\/|$)/i,
  /^\/oauth(?:\/|$)/i,
  /^\/magic-link(?:\/|$)/i,
];

function parseSafeUrl(raw: string): URL | undefined {
  try {
    return new URL(raw);
  } catch {
    return undefined;
  }
}

export const claudeWebProvider: CloudSessionProvider = {
  id: 'claude-web',
  displayName: 'Claude Web',
  entryUrl: 'https://claude.ai/new',
  writeOrigins: ['https://claude.ai'],
  navigationOrigins: [
    'https://claude.ai',
    'https://accounts.google.com',
    'https://auth.anthropic.com',
  ],
  inputFindQueries: [{ role: 'textbox', editable: true }, { editable: true }],
  sendButtonFindQueries: [
    { role: 'button', name: 'Send Message' },
    { role: 'button', name: 'Send' },
    { role: 'button', name: '发送' },
    { role: 'button', name: 'Submit' },
  ],
  stopButtonFindQueries: [
    { role: 'button', name: 'Stop Response' },
    { role: 'button', name: 'Stop' },
    { role: 'button', name: '停止' },
  ],
  submitViaEnterFallback: true,
  isAuthWallUrl(rawUrl: string): boolean {
    const parsed = parseSafeUrl(rawUrl);
    if (!parsed) return false;
    if (CLAUDE_AUTH_HOST_PATTERNS.some((pattern) => pattern.test(parsed.hostname))) {
      return true;
    }
    return CLAUDE_AUTH_PATH_PATTERNS.some((pattern) => pattern.test(parsed.pathname));
  },
  extractSessionUrl(rawUrl: string): string | undefined {
    const parsed = parseSafeUrl(rawUrl);
    if (!parsed) return undefined;
    if (!/^(?:www\.)?claude\.ai$/i.test(parsed.hostname)) return undefined;
    const [first, second] = parsed.pathname.split('/').filter(Boolean);
    // https://claude.ai/chat/<conversation_id>
    if (first === 'chat' && second && second.length >= 4) {
      return `${parsed.origin}/${first}/${second}`;
    }
    return undefined;
  },
};
