/**
 * @file examples/plugins/api-studio/src/client/components/try-it/useTryItCookies.ts
 * @implementation 封装 Try-It-Out 抽屉的请求 Cookie 行草稿状态与 Cookie 请求头双向同步 Hook。
 * @updated 2026-12-27T05:25:00-06:00
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  parseRequestCookieHeader,
  serializeRequestCookieHeader,
} from '../../../shared/exporters.js';
import type { ApiEndpoint } from '../../../shared/types.js';
import type { ApiStudioStoreController } from '../../store.js';
import type { TryItKvRow } from './TryItKvSection.js';

function makeCookieRowId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function useTryItCookies(
  ep: ApiEndpoint,
  actions: ApiStudioStoreController['actions'],
): {
  cookieRows: TryItKvRow[];
  updateCookieRows: (updater: (rows: TryItKvRow[]) => TryItKvRow[]) => void;
} {
  const currentCookieHeaderValue = useMemo(
    () => ep.headers.find((h) => h.enabled && h.key.trim().toLowerCase() === 'cookie')?.value ?? '',
    [ep.headers],
  );

  const [cookieRows, setCookieRows] = useState<TryItKvRow[]>(() =>
    parseRequestCookieHeader(currentCookieHeaderValue).map((item, idx) => ({
      id: `ck-init-${idx}`,
      ...item,
    })),
  );
  const cookieRowsRef = useRef<TryItKvRow[]>(cookieRows);
  cookieRowsRef.current = cookieRows;
  const lastSyncedCookieRef = useRef<string>(currentCookieHeaderValue);

  useEffect(() => {
    const parsed = parseRequestCookieHeader(currentCookieHeaderValue).map((item, idx) => ({
      id: `ck-${ep.id}-${idx}`,
      ...item,
    }));
    cookieRowsRef.current = parsed;
    setCookieRows(parsed);
    lastSyncedCookieRef.current = currentCookieHeaderValue;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ep.id]);

  useEffect(() => {
    if (currentCookieHeaderValue === lastSyncedCookieRef.current) return;
    lastSyncedCookieRef.current = currentCookieHeaderValue;
    const preservedDrafts = cookieRowsRef.current.filter((r) => !r.enabled || !r.key.trim());
    const existingActive = cookieRowsRef.current.filter((r) => r.enabled && r.key.trim());
    const parsedActive = parseRequestCookieHeader(currentCookieHeaderValue).map((item, idx) => ({
      id: existingActive[idx]?.id ?? makeCookieRowId('ck'),
      ...item,
    }));
    const merged = [...parsedActive, ...preservedDrafts];
    cookieRowsRef.current = merged;
    setCookieRows(merged);
  }, [currentCookieHeaderValue]);

  const updateCookieRows = (updater: (rows: TryItKvRow[]) => TryItKvRow[]) => {
    const next = updater(cookieRowsRef.current);
    cookieRowsRef.current = next;
    setCookieRows(next);
    const serialized = serializeRequestCookieHeader(next);
    lastSyncedCookieRef.current = serialized;
    actions.updateActiveEndpoint((cur) => {
      const firstCookieIdx = cur.headers.findIndex((h) => h.key.trim().toLowerCase() === 'cookie');
      if (!serialized) {
        if (firstCookieIdx < 0) return cur;
        return {
          ...cur,
          headers: cur.headers.filter((_, i) => i !== firstCookieIdx),
        };
      }
      if (firstCookieIdx >= 0) {
        return {
          ...cur,
          headers: cur.headers.map((h, i) =>
            i === firstCookieIdx
              ? { ...h, key: h.key.trim() || 'Cookie', value: serialized, enabled: true }
              : h,
          ),
        };
      }
      return {
        ...cur,
        headers: [
          ...cur.headers,
          { id: makeCookieRowId('h'), key: 'Cookie', value: serialized, enabled: true },
        ],
      };
    });
  };

  return { cookieRows, updateCookieRows };
}
