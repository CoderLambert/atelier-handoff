/**
 * @file examples/plugins/project-memory/src/worker/rpc.ts
 * @implementation 串行读写与版本回查，区分学习与召回，向宿主返回有界明细和兼容文本。
 * @updated 2027-01-01T01:03:00+08:00
 */

import { pluginVersion } from '../manifest';
import { parseRememberCommandArgs, renderMarkdownDocument } from './markdown';
import { buildPromptContext, searchMemories } from './search';
import { inspectRevisions } from './recall-report';
import { checkRule } from './rule-advisor';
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

import {
  clearPreferences,
  currentSuggestion,
  finishSuggestion,
  observePreference,
  requireSuggestion,
} from './preferences';

// One Worker per project. Only RPCs queue here; host-result messages still resolve immediately.
let queue = Promise.resolve();
export function handleRpc(method: string, params: unknown): Promise<unknown> {
  // Snapshot records in order, then release the queue before doing project I/O.
  if (method === 'memory.checkRule') {
    const snapshot = queue.then(async () => [...(await ensureLoaded()).items]);
    queue = snapshot.then(
      () => undefined,
      () => undefined,
    );
    return snapshot.then((items) =>
      checkRule(params, items, (op, path) => bridge.hostCall('fs', op, { path })),
    );
  }
  const result = queue.then(() => dispatch(method, params));
  queue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

function studioState(items = getStore().items) {
  return { ...buildStateSummary(items), suggestion: currentSuggestion(getStore().items) };
}

async function dispatch(method: string, params: unknown): Promise<unknown> {
  const input = isRecord(params) ? params : {};

  switch (method) {
    case 'ping':
      await ensureLoaded();
      return { ok: true, pluginId: PLUGIN_ID, version: pluginVersion, ...buildStateSummary() };

    case 'memory.inspect':
      return inspectRevisions((await ensureLoaded()).items, params);

    case 'memory.list': {
      await ensureLoaded();
      const pinnedOnly = Boolean(input.pinnedOnly);
      const items = pinnedOnly ? getStore().items.filter((item) => item.pinned) : getStore().items;
      return studioState(items);
    }
    case 'memory.dismissSuggestion':
    case 'memory.acceptSuggestion': {
      await ensureLoaded();
      if (!getStore().autoInject) throw new Error('Memory paused. / 记忆已暂停。');
      const draft = requireSuggestion(input.id, getStore().items);
      const dismiss = method === 'memory.dismissSuggestion';
      if (!dismiss) {
        upsertMemory(draft, 'confirmation');
        await persistStore();
      }
      finishSuggestion(dismiss);
      if (dismiss) bridge.emitEvent('memory.updated', {});
      return studioState();
    }

    case 'memory.upsert': {
      await ensureLoaded();
      const { item, updated } = upsertMemory(input, 'studio');
      await persistStore();
      return {
        ok: true,
        updated,
        item,
        ...studioState(),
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
        ...studioState(),
      };
    }

    case 'memory.setAutoInject': {
      await ensureLoaded();
      getStore().autoInject = Boolean(input.enabled ?? input.autoInject);
      await persistStore();
      if (!getStore().autoInject) clearPreferences();
      return {
        ok: true,
        ...studioState(),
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
        if (
          getStore().autoInject &&
          (input.learn === undefined || input.learn === true) &&
          observePreference(input, getStore().items)
        )
          bridge.emitEvent('memory.updated', {});
        return buildPromptContext(inputText);
      } catch {
        return { context: '', memory: null };
      }
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}
