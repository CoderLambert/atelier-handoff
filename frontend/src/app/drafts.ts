/**
 * @file 管理会话草稿、运行偏好与消息提交。
 * @implementation 持久化行内引用，提交时携带正文、幂等键和精确扩展版本；规划提交另带模式版本。
 * @updated 2026-12-02T23:32:00-06:00
 */
import {
  composerTextLimit,
  formatMessageText,
  messageQuotesSchema,
  type FileQuoteSource,
} from '@shared/sessions/message-quotes';
import {
  reasoningEfforts,
  retainedSkillSelections,
  type Draft,
  type ExtensionSelection,
} from '@shared/types';
import {
  composerReferencesSchema,
  leadingSlashSelection,
  matchComposerReferences,
} from '@shared/sessions/composer-references';
import { appendInlineQuote } from '@features/chat';
import { draftSelectionLimit } from '@features/extensions';
import { parseSearchChargeLimit } from '@features/chat';
import { getTranslator } from '@/i18n';
import type {
  SendSessionMessage,
  SessionMessageBody,
} from '@/use-query/sessions/use-send-session-message';
import { updateSessionDraft } from '@/use-query/sessions/use-update-session-draft';
import { actions, store } from './store';

type DraftUpdate = Draft | ((previous: Draft) => Draft);
interface SaveLane {
  timer?: ReturnType<typeof setTimeout>;
  localTimer?: ReturnType<typeof setTimeout>;
  pendingLocal?: Draft;
  sequence: number;
  write?: Promise<void>;
  attempt?: { fingerprint: string; key: string };
}
const saves = new Map<string, SaveLane>();
const lastSessionKey = 'atelier-last-session';
const key = (id: string) => `atelier-draft:${id}`;
const newSessionPrefix = 'new:';
const isNewSessionDraft = (id: string) => id.startsWith(newSessionPrefix);
export const emptyDraft = (mode: Draft['mode'] = 'readonly'): Draft => ({
  text: '',
  contextPaths: [],
  attachmentIds: [],
  extensionSelections: [],
  mode,
});
export const defaultNewSessionDraft = (nativeExecution: boolean): Draft =>
  nativeExecution ? { ...emptyDraft('edit'), executionPreference: 'native-v1' } : emptyDraft();

export const storage = {
  get(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Keep in-memory draft. */
    }
  },
  remove(key: string) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* Storage is optional. */
    }
  },
};
export const standaloneDraftKey = 'standalone';
const projectDraftKey = (projectId: string) => `atelier-new-session:${projectId}`;
const windowDraftIds = new Map<string, string>();

export function newSessionDraftId(projectId: string) {
  const saved = windowDraftIds.get(projectId) ?? storage.get(projectDraftKey(projectId));
  const id = saved ?? crypto.randomUUID();
  windowDraftIds.set(projectId, id);
  storage.set(projectDraftKey(projectId), id);
  return id;
}

export async function finishNewSessionDraft(projectId: string, id: string) {
  if (windowDraftIds.get(projectId) === id) {
    windowDraftIds.delete(projectId);
    storage.remove(projectDraftKey(projectId));
  }
  await deleteDraft(`new:${id}`, async () => {});
}

export function seedSkillDraft(
  projectId: string,
  selection: ExtensionSelection,
  editable: boolean,
) {
  const id = `new:${newSessionDraftId(projectId)}`;
  if (store.getState().workspace.submitting[id]) return;
  updateDraft(id, (draft) => {
    const others = (draft.extensionSelections ?? []).filter((item) => item.id !== selection.id);
    if (others.length >= draftSelectionLimit)
      throw new Error(
        getTranslator('extensions')('inheritance.selectionLimit', { count: draftSelectionLimit }),
      );
    return {
      ...draft,
      extensionSelections: [...others, selection],
      mode: editable ? 'edit' : 'readonly',
      executionPreference: 'project-v1',
      approvalMode: undefined,
    };
  });
}

export function lastSession() {
  return storage.get(lastSessionKey);
}
export function rememberSession(id?: string) {
  if (id) storage.set(lastSessionKey, id);
  else storage.remove(lastSessionKey);
}

function lane(id: string) {
  const existing = saves.get(id);
  if (existing) return existing;
  const created: SaveLane = { sequence: 0 };
  saves.set(id, created);
  return created;
}
function localDraft(id: string): Partial<Draft> {
  try {
    const draft = JSON.parse(storage.get(key(id)) ?? '{}') as Partial<Draft>;
    if ('messageQuotes' in draft)
      draft.messageQuotes = messageQuotesSchema.safeParse(draft.messageQuotes).data;
    if ('composerReferences' in draft)
      draft.composerReferences = matchComposerReferences(
        draft.text ?? '',
        composerReferencesSchema.safeParse(draft.composerReferences).data,
      );
    return draft;
  } catch {
    return {};
  }
}
function persistedDraft(draft: Draft): Draft {
  return {
    text: draft.text,
    ...(draft.composerReferences?.length ? { composerReferences: draft.composerReferences } : {}),
    ...(draft.messageQuotes?.length ? { messageQuotes: draft.messageQuotes } : {}),
    contextPaths: draft.contextPaths,
    attachmentIds: draft.attachmentIds,
    extensionSelections: draft.extensionSelections,
    mode: draft.mode === 'edit' ? 'edit' : 'readonly',
    ...(typeof draft.model === 'string' && draft.model ? { model: draft.model } : {}),
    ...(typeof draft.advisorId === 'string' && draft.advisorId
      ? { advisorId: draft.advisorId }
      : {}),
    ...(draft.effort && reasoningEfforts.includes(draft.effort) ? { effort: draft.effort } : {}),
    ...(draft.executionPreference === 'project-v1' ||
    (draft.executionPreference === 'native-v1' && draft.mode === 'edit' && !draft.approvalMode)
      ? { executionPreference: draft.executionPreference }
      : {}),
    ...(draft.mode === 'edit' && draft.approvalMode ? { approvalMode: draft.approvalMode } : {}),
  };
}
export function readDraft(id: string, server?: Draft): Draft {
  const current = store.getState().workspace.drafts[id];
  if (current) return current;
  const local = localDraft(id);
  return persistedDraft({
    ...emptyDraft(),
    ...server,
    ...local,
    // A complete local draft can explicitly clear either saved preference.
    ...(local.mode
      ? {
          approvalMode: local.approvalMode,
          executionPreference: local.executionPreference,
          model: local.model,
          effort: local.effort,
          advisorId: local.advisorId,
          messageQuotes: local.messageQuotes,
          composerReferences: local.composerReferences,
        }
      : {}),
  });
}
function flushLocalDraft(id: string, save: SaveLane) {
  clearTimeout(save.localTimer);
  save.localTimer = undefined;
  const draft = save.pendingLocal;
  save.pendingLocal = undefined;
  if (!draft) return;
  storage.set(
    key(id),
    JSON.stringify(isNewSessionDraft(id) ? { ...draft, attachmentIds: [] } : draft),
  );
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    for (const [id, save] of saves) if (save.pendingLocal) flushLocalDraft(id, save);
  });
}

export function syncServerDraftControls(id: string, server: Draft) {
  if (isNewSessionDraft(id)) return;
  if (store.getState().workspace.submitting[id]) return;
  const save = saves.get(id);
  if (save?.timer || save?.pendingLocal) return;
  const current = readDraft(id, server);
  const next = persistedDraft({
    ...current,
    model: server.model,
    effort: server.effort,
    mode: server.mode,
    executionPreference: server.executionPreference,
    approvalMode: server.approvalMode,
  });
  if (
    current.model === next.model &&
    current.effort === next.effort &&
    current.mode === next.mode &&
    current.executionPreference === next.executionPreference &&
    current.approvalMode === next.approvalMode
  ) {
    return;
  }
  store.dispatch(actions.setDraft({ id, draft: next }));
  if (storage.get(key(id))) {
    storage.set(key(id), JSON.stringify(next));
  }
}

export function updateDraft(
  id: string,
  update: DraftUpdate,
  server?: Draft,
  flush: boolean | 'typing' = false,
) {
  const draft = persistedDraft(
    typeof update === 'function' ? update(readDraft(id, server)) : update,
  );
  const save = lane(id);
  const sequence = ++save.sequence;
  store.dispatch(actions.setDraft({ id, draft }));
  save.pendingLocal = draft;
  if (flush === 'typing') save.localTimer ??= setTimeout(() => flushLocalDraft(id, save), 120);
  else flushLocalDraft(id, save);
  if (isNewSessionDraft(id)) return;
  clearTimeout(save.timer);
  const enqueue = () => {
    save.write = (save.write ?? Promise.resolve()).then(async () => {
      if (sequence !== save.sequence) return;
      try {
        await updateSessionDraft({ sessionId: id, draft });
        if (sequence === save.sequence) storage.remove(key(id));
      } catch {
        /* Keep the local draft for recovery. */
      }
    });
  };
  if (flush === true) enqueue();
  else save.timer = setTimeout(enqueue, 500);
}

export function appendFileQuote(id: string, server: Draft, file: FileQuoteSource, text: string) {
  if (store.getState().workspace.submitting[id]) return 'unavailable';
  const draft = readDraft(id, server);
  const result = appendInlineQuote(draft, { id: `quote:${crypto.randomUUID()}`, text, file });
  if (result.status !== 'added') return result.status;
  updateDraft(id, { ...draft, ...result.patch }, server, true);
  return 'added';
}

export async function submitDraft(
  id: string,
  server: Draft,
  send: SendSessionMessage,
  readonlyProfile = false,
  defaultModel?: string,
  nativeExecution = false,
  sideChatMode?: import('@shared/sessions/side-chat').SideChatMode,
  plan?: { expectedVersion: string | null; planning: boolean },
  workspaceFree = false,
) {
  if (store.getState().workspace.submitting[id]) return;
  const save = lane(id);
  const draft = readDraft(id, server);
  flushLocalDraft(id, save);
  const draftFingerprint = JSON.stringify(draft);
  const searchChargeLimit = store.getState().workspace.searchChargeLimits[id];
  const approvalMode =
    workspaceFree || readonlyProfile || sideChatMode ? undefined : draft.approvalMode;
  const executionPreference =
    workspaceFree ||
    sideChatMode ||
    (draft.executionPreference === 'native-v1' && (!nativeExecution || readonlyProfile))
      ? 'project-v1'
      : draft.executionPreference;
  const { messageQuotes, composerReferences, ...input } = draft;
  const slashSelection = leadingSlashSelection(input.text, composerReferences);
  const extensionSelections = slashSelection
    ? [
        ...(input.extensionSelections ?? []).filter(({ id }) => id !== slashSelection.id),
        slashSelection,
      ]
    : input.extensionSelections;
  if (
    sideChatMode !== 'discussion' &&
    extensionSelections &&
    extensionSelections.length > draftSelectionLimit
  )
    throw new Error(
      getTranslator('extensions')('inheritance.selectionLimit', { count: draftSelectionLimit }),
    );
  const text = formatMessageText(input.text, messageQuotes);
  if (text.length > composerTextLimit)
    throw new Error(getTranslator('navigation')('drafts.inputTooLong'));
  const payload: Omit<SessionMessageBody, 'idempotencyKey'> = workspaceFree
    ? {
        text,
        mode: 'readonly',
        model: draft.model ?? defaultModel,
        effort: draft.effort,
        contextPaths: [],
        attachmentIds: [],
        executionPreference: 'project-v1',
        ...(draft.advisorId ? { advisorId: draft.advisorId } : {}),
      }
    : {
        ...input,
        text,
        extensionSelections,
        ...(slashSelection && sideChatMode !== 'discussion'
          ? { slashSelectionId: slashSelection.id }
          : {}),
        ...(sideChatMode === 'discussion'
          ? { contextPaths: [], extensionSelections: undefined }
          : {}),
        mode: readonlyProfile ? 'readonly' : draft.mode,
        model: draft.model ?? defaultModel,
        approvalMode: plan?.planning ? undefined : approvalMode,
        executionPreference,
        ...(approvalMode === 'automatic' && !plan?.planning
          ? { maxSearchChargeFen: parseSearchChargeLimit(searchChargeLimit ?? '0') }
          : {}),
      };
  const fingerprint = JSON.stringify(payload);
  if (save.attempt?.fingerprint !== fingerprint)
    save.attempt = { fingerprint, key: crypto.randomUUID() };
  const attempt = save.attempt;
  store.dispatch(actions.setSubmitting({ id, pending: true }));
  clearTimeout(save.timer);
  try {
    await save.write;
    const result = await send({
      sessionId: id,
      body: {
        ...payload,
        ...(plan ? { expectedPlanModeVersion: plan.expectedVersion } : {}),
        idempotencyKey: attempt.key,
      },
    });
    if (saves.get(id) !== save) return result;
    if (!plan?.planning && store.getState().workspace.searchChargeLimits[id] === searchChargeLimit)
      store.dispatch(actions.setSearchChargeLimit({ id }));
    if (JSON.stringify(readDraft(id, server)) === draftFingerprint) {
      const receipt = result.run ?? result.queuedMessage;
      updateDraft(isNewSessionDraft(id) ? id.slice(newSessionPrefix.length) : id, {
        ...emptyDraft(readonlyProfile ? 'readonly' : draft.mode),
        approvalMode,
        executionPreference,
        model: draft.model,
        effort: draft.effort,
        ...(draft.advisorId ? { advisorId: draft.advisorId } : {}),
        extensionSelections:
          sideChatMode === 'discussion'
            ? draft.extensionSelections
            : retainedSkillSelections(receipt.extensions).filter(
                ({ id }) =>
                  id !== slashSelection?.id ||
                  draft.extensionSelections?.some((selection) => selection.id === id),
              ),
      });
    }
    save.attempt = undefined;
    return result;
  } catch (error) {
    if (saves.get(id) === save) updateDraft(id, readDraft(id, server));
    throw error;
  } finally {
    store.dispatch(actions.setSubmitting({ id, pending: false }));
  }
}

export async function deleteDraft(id: string, remove: () => Promise<unknown>) {
  const save = lane(id);
  save.sequence++;
  clearTimeout(save.timer);
  await save.write;
  try {
    await remove();
  } catch (error) {
    const current = store.getState().workspace.drafts[id];
    if (current) updateDraft(id, current);
    throw error;
  }
  discardDraft(id);
}

// Once deletion is accepted, don't wait for a draft write or let one recreate local state.
export function discardDraft(id: string) {
  const save = saves.get(id);
  if (save) {
    clearTimeout(save.timer);
    clearTimeout(save.localTimer);
    save.pendingLocal = undefined;
    save.sequence++;
    saves.delete(id);
  }
  storage.remove(key(id));
  store.dispatch(actions.dropDraft(id));
}
