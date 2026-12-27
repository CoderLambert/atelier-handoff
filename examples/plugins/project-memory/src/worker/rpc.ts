/**
 * @file examples/plugins/project-memory/src/worker/rpc.ts
 * @implementation Project Memory Worker RPC、斜杠命令、MCP 工具与提示词注入钩子分发器。
 * @updated 2026-12-26
 */

import { parseRememberCommandArgs, renderMarkdownDocument } from './markdown';
import { buildPromptContext, searchMemories } from './search';
import {
  bridge,
  buildStateSummary,
  ensureLoaded,
  getStorageMode,
  getStore,
  persistStore,
  upsertMemory,
} from './store';
import { EXPORT_DIR, EXPORT_PATH, getErrorMessage, isRecord, PLUGIN_ID } from './types';

export async function handleRpc(method: string, params: unknown): Promise<unknown> {
  const input = isRecord(params) ? params : {};

  switch (method) {
    case 'ping':
      await ensureLoaded();
      return { ok: true, pluginId: PLUGIN_ID, ...buildStateSummary() };

    case 'memory.list': {
      await ensureLoaded();
      const pinnedOnly = Boolean(input.pinnedOnly);
      const items = pinnedOnly ? getStore().items.filter((item) => item.pinned) : getStore().items;
      return buildStateSummary(items);
    }

    case 'memory.upsert': {
      await ensureLoaded();
      const { item, updated } = upsertMemory(input);
      await persistStore();
      return {
        ok: true,
        updated,
        item,
        ...buildStateSummary(),
      };
    }

    case 'memory.delete': {
      await ensureLoaded();
      const id = typeof input.id === 'string' ? input.id.trim() : '';
      if (!id) throw new Error('Parameter "id" is required.');
      const before = getStore().items.length;
      getStore().items = getStore().items.filter((item) => item.id !== id);
      const deleted = getStore().items.length < before;
      if (deleted) {
        await persistStore();
      }
      return {
        ok: true,
        deleted,
        id,
        ...buildStateSummary(),
      };
    }

    case 'memory.setAutoInject': {
      await ensureLoaded();
      getStore().autoInject = Boolean(input.enabled ?? input.autoInject);
      await persistStore();
      return {
        ok: true,
        ...buildStateSummary(),
      };
    }

    case 'memory.exportMarkdown': {
      await ensureLoaded();
      const markdown = renderMarkdownDocument();
      const bytes = Buffer.byteLength(markdown, 'utf8');
      try {
        try {
          await bridge.hostCall('fs', 'mkdir', { path: EXPORT_DIR });
        } catch {
          // docs/ may already exist.
        }
        await bridge.hostCall('fs', 'writeFile', { path: EXPORT_PATH, content: markdown });
        return {
          ok: true,
          written: true,
          path: EXPORT_PATH,
          count: getStore().items.length,
          bytes,
        };
      } catch (err) {
        return {
          ok: false,
          written: false,
          path: EXPORT_PATH,
          count: getStore().items.length,
          bytes,
          error: getErrorMessage(err),
          markdown,
        };
      }
    }

    case 'commands.remember': {
      await ensureLoaded();
      const parsed = parseRememberCommandArgs(input.args);
      if (!parsed) {
        return {
          message: 'Usage: /remember [rule|adr|pitfall|command|note] Title :: Details #tag',
          detail:
            'Examples:\n  /remember [rule] Strict ESM :: Always use .js extensions in relative TypeScript imports #typescript\n  /remember [command] Run tests :: pnpm test -- --run #testing',
        };
      }
      const { item, updated } = upsertMemory(parsed);
      await persistStore();
      return {
        message: `${updated ? 'Updated' : 'Saved'} [${item.category.toUpperCase()}] ${item.title}`,
        detail: `${item.content}${item.tags.length ? `\nTags: ${item.tags.map((t) => `#${t}`).join(' ')}` : ''}`,
        item,
      };
    }

    case 'commands.recall': {
      await ensureLoaded();
      const rawArgs = typeof input.args === 'string' ? input.args.trim() : '';
      let category = '';
      const cleanedQuery = rawArgs
        .replace(/\bcategory:(rule|adr|pitfall|command|note)\b/giu, (_m: string, cat: string) => {
          category = cat.toLowerCase();
          return '';
        })
        .trim();
      const matches = searchMemories(getStore().items, {
        query: cleanedQuery,
        category,
      });
      return {
        message: `Project Memory · ${matches.length} match(es)${cleanedQuery ? ` for "${cleanedQuery}"` : ''}`,
        detail: matches.length
          ? matches
              .slice(0, 15)
              .map(
                (m) =>
                  `${m.pinned ? '★ ' : '  '}[${m.category.toUpperCase()}] ${m.title} (${m.id})\n    ${m.content.replace(/\s+/gu, ' ').slice(0, 180)}`,
              )
              .join('\n')
          : 'No matching project memories found.',
        items: matches,
      };
    }

    case 'tools.remember': {
      await ensureLoaded();
      const { item, updated } = upsertMemory({
        id: input.id,
        title: input.title,
        content: input.content,
        category: input.category ?? 'rule',
        pinned: input.pinned !== undefined ? Boolean(input.pinned) : true,
        tags: input.tags,
      });
      await persistStore();
      return {
        ok: true,
        updated,
        item,
        total: getStore().items.length,
        storageMode: getStorageMode(),
      };
    }

    case 'tools.recall': {
      await ensureLoaded();
      const query = typeof input.query === 'string' ? input.query.trim() : '';
      const category =
        typeof input.category === 'string' ? input.category.trim().toLowerCase() : '';
      const matches = searchMemories(getStore().items, { query, category });
      return {
        query,
        category: category || null,
        matches,
        total: getStore().items.length,
      };
    }

    case 'tools.list': {
      await ensureLoaded();
      const pinnedOnly = Boolean(input.pinnedOnly);
      const items = pinnedOnly ? getStore().items.filter((item) => item.pinned) : getStore().items;
      return buildStateSummary(items);
    }

    case 'tools.forget': {
      await ensureLoaded();
      const id = typeof input.id === 'string' ? input.id.trim() : '';
      if (!id) throw new Error('Parameter "id" is required.');
      const before = getStore().items.length;
      getStore().items = getStore().items.filter((item) => item.id !== id);
      const deleted = getStore().items.length < before;
      if (deleted) {
        await persistStore();
      }
      return {
        ok: true,
        deleted,
        id,
        remaining: getStore().items.length,
      };
    }

    case 'hooks.beforePromptAssemble': {
      try {
        await ensureLoaded();
        const inputText = typeof input.inputText === 'string' ? input.inputText : '';
        const context = buildPromptContext(inputText);
        return { context };
      } catch {
        return { context: '' };
      }
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}
