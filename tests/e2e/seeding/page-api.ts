/**
 * @file 提供宿主页面内同源 /api 请求与 CSRF 令牌读取原语。
 * @implementation 通过 page.evaluate(fetch) 读取 /api/bootstrap csrfToken 并附带 x-atelier-token 发起同源写请求，同时兼容方式 A（Web）与方式 B（Electron 私有配对头自动注入）。
 * @updated 2026-12-30T14:45:00+08:00
 */
import type { Page } from '@playwright/test';

export interface PageApiResponse<T = unknown> {
  readonly status: number;
  readonly ok: boolean;
  readonly text: string;
  readonly json: T | undefined;
}

export async function readBootstrapCsrfToken(page: Page): Promise<string> {
  const response = await pageApiRequest<{ csrfToken?: unknown }>(page, '/api/bootstrap', {
    method: 'GET',
  });
  if (!response.ok || typeof response.json?.csrfToken !== 'string' || !response.json.csrfToken) {
    throw new Error(
      `Failed to read csrfToken from /api/bootstrap (status=${String(response.status)}): ${response.text}`,
    );
  }
  return response.json.csrfToken;
}

export async function pageApiRequest<T = unknown>(
  page: Page,
  pathname: string,
  options: {
    readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    readonly body?: unknown;
    readonly csrfToken?: string;
  } = {},
): Promise<PageApiResponse<T>> {
  const method = options.method ?? 'GET';
  const serializedBody = options.body !== undefined ? JSON.stringify(options.body) : undefined;
  const raw = await page.evaluate(
    async ({
      path,
      reqMethod,
      payload,
      token,
    }: {
      path: string;
      reqMethod: string;
      payload: string | undefined;
      token: string | undefined;
    }) => {
      const headers: Record<string, string> = {};
      if (payload !== undefined) {
        headers['content-type'] = 'application/json';
      }
      if (token) {
        headers['x-atelier-token'] = token;
      }
      const res = await fetch(path, {
        method: reqMethod,
        headers,
        ...(payload !== undefined ? { body: payload } : {}),
      });
      const text = await res.text();
      return {
        status: res.status,
        ok: res.ok,
        text,
      };
    },
    {
      path: pathname,
      reqMethod: method,
      payload: serializedBody,
      token: options.csrfToken,
    },
  );

  let parsed: T | undefined;
  if (raw.text.length > 0) {
    try {
      parsed = JSON.parse(raw.text) as T;
    } catch {
      parsed = undefined;
    }
  }

  return {
    status: raw.status,
    ok: raw.ok,
    text: raw.text,
    json: parsed,
  };
}
