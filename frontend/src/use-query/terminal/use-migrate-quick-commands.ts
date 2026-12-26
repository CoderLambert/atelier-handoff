/**
 * @file 一次性幂等迁移旧版 localStorage 自定义快捷命令至服务端全局存储。
 * @implementation 仅在首次打开快捷命令面板且本地存在未迁移旧数据时调用 POST /api/terminals/quick-commands/migrate，校验响应后失效全部快捷命令缓存。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  legacyQuickCommandImportItemSchema,
  quickCommandMigrateRequestSchema,
} from '@shared/terminal/quick-commands';
import { api } from '@/api/client';
import { terminalKeys } from './keys';

const LEGACY_STORAGE_KEY = STORAGE_KEYS.terminalQuickCommandsLegacy;
const LEGACY_MIGRATED_KEY = STORAGE_KEYS.terminalQuickCommandsLegacyMigrated;

const legacyListSchema = z.array(legacyQuickCommandImportItemSchema).max(64);
const quickCommandMigrateResponseSchema = z.looseObject({
  imported: z.number().int().nonnegative(),
});

export function useMigrateQuickCommands(projectId: string | null, enabled: boolean) {
  const queryClient = useQueryClient();
  const migratedRef = useRef(false);

  useEffect(() => {
    if (!enabled || migratedRef.current) return;
    migratedRef.current = true;
    try {
      if (localStorage.getItem(LEGACY_MIGRATED_KEY) === '1') return;
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (!raw) {
        localStorage.setItem(LEGACY_MIGRATED_KEY, '1');
        return;
      }
      const parsed = legacyListSchema.safeParse(JSON.parse(raw));
      if (!parsed.success || parsed.data.length === 0) {
        localStorage.setItem(LEGACY_MIGRATED_KEY, '1');
        return;
      }
      const payload = quickCommandMigrateRequestSchema.parse({ commands: parsed.data });
      void api('/api/terminals/quick-commands/migrate', {
        method: 'POST',
        body: payload,
        schema: quickCommandMigrateResponseSchema,
      })
        .then(() => {
          try {
            localStorage.setItem(LEGACY_MIGRATED_KEY, '1');
          } catch {
            /* ignore storage errors */
          }
          void queryClient.invalidateQueries({ queryKey: terminalKeys.quickCommandsAll });
        })
        .catch(() => {
          migratedRef.current = false;
        });
    } catch {
      /* ignore private mode / storage errors */
    }
  }, [enabled, projectId, queryClient]);
}
