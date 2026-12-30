/**
 * @file 提供 E2E 运行期静默错误零容忍守卫与作用域级预期错误断言。
 * @implementation 自动监听 console.error、pageerror 与非预期 /api 5xx 响应，过滤页面导航期长连接 SSE/WS 正常取消噪声，并提供 expectErrors() 用于验证刻意触发的失败路径。
 * @updated 2026-12-30T14:45:00+08:00
 */
import type { ConsoleMessage, Page, Request, Response } from '@playwright/test';
import type { ErrorMatcher, RuntimeGuardController } from '#e2e/contracts/evidence.js';

function matchesError(message: string, matcher: ErrorMatcher): boolean {
  if (typeof matcher === 'string') return message.includes(matcher);
  if (matcher instanceof RegExp) return matcher.test(message);
  return matcher(message);
}

function isBenignNavigationAbort(url: string, failureText: string): boolean {
  const isEventStream =
    url.includes('/api/events') || url.includes('/plugin-ws') || url.includes('/lsp/');
  const isAbort =
    failureText.includes('ERR_ABORTED') ||
    failureText.includes('NS_BINDING_ABORTED') ||
    failureText.includes('AbortError');
  return isEventStream && isAbort;
}

export function attachRuntimeGuards(page: Page): RuntimeGuardController {
  const errors: string[] = [];
  let activeMatcher: ErrorMatcher | undefined;
  let matchedCount = 0;

  const recordError = (formatted: string) => {
    if (activeMatcher && matchesError(formatted, activeMatcher)) {
      matchedCount += 1;
      return;
    }
    errors.push(formatted);
  };

  const onConsole = (msg: ConsoleMessage) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (text.includes('net::ERR_ABORTED') && text.includes('/api/events')) return;
    recordError(`[console.error] ${text}`);
  };

  const onPageError = (err: Error) => {
    recordError(`[pageerror] ${err.message}`);
  };

  const onResponse = (res: Response) => {
    const status = res.status();
    const url = res.url();
    if (status >= 500 && url.includes('/api/')) {
      recordError(`[api ${String(status)}] ${res.request().method()} ${url}`);
    }
  };

  const onRequestFailed = (req: Request) => {
    const failureText = req.failure()?.errorText ?? 'unknown';
    const url = req.url();
    if (!url.includes('/api/')) return;
    if (isBenignNavigationAbort(url, failureText)) return;
    recordError(`[requestfailed] ${req.method()} ${url}: ${failureText}`);
  };

  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('response', onResponse);
  page.on('requestfailed', onRequestFailed);

  return {
    assertClean(contextLabel?: string) {
      if (errors.length === 0) return;
      const snapshot = [...errors];
      errors.length = 0;
      const prefix = contextLabel
        ? `Runtime guard violations during "${contextLabel}"`
        : 'Runtime guard violations';
      throw new Error(`${prefix}:\n${snapshot.map((item) => `  - ${item}`).join('\n')}`);
    },

    async expectErrors<T>(action: () => Promise<T>, matcher: ErrorMatcher): Promise<T> {
      const prevMatcher = activeMatcher;
      const prevMatchedCount = matchedCount;
      activeMatcher = matcher;
      matchedCount = 0;
      try {
        const result = await action();
        if (matchedCount === 0) {
          throw new Error(
            `Expected at least one runtime error matching ${String(matcher)}, but none occurred.`,
          );
        }
        return result;
      } finally {
        activeMatcher = prevMatcher;
        matchedCount = prevMatchedCount;
      }
    },

    dispose() {
      page.off('console', onConsole);
      page.off('pageerror', onPageError);
      page.off('response', onResponse);
      page.off('requestfailed', onRequestFailed);
    },
  };
}
