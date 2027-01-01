/**
 * @file 管理会话草稿、运行偏好与消息提交。
 * @implementation 将 Codex 权限与推理强度纳入草稿修订、幂等请求和回执。原生配置不混入通用审批模式。
 * @updated 2027-01-01T19:34:49+08:00
 */
import { codexPreferencesSchema } from '@shared/sessions/interop/codex';
import {
  composerTextLimit,
  formatMessageText,
  messageQuoteLimit,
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
import { appendDraftQuote, appendInlineQuote, parseSearchChargeLimit } from '@features/chat';
import { draftSelectionLimit } from '@features/extensions';
import { getTranslator } from '@/i18n';
import type {
  SendSessionMessage,
  SessionMessageBody,
} from '@/use-query/sessions/use-send-session-message';
import { updateSessionDraft } from '@/use-query/sessions/use-update-session-draft';
import {
  STORAGE_KEYS,
  readLocalStorageItem,
  removeLocalStorageItem,
  storageKeyForDraft,
  storageKeyForNewSessionDraft,
  writeLocalStorageItem,
} from './storage-keys';
import { actions, store } from './store';

type DraftUpdate = Draft | ((previous: Draft) => Draft);
interface PendingLocalDraft {
  draft: Draft;
  revision: number;
}
interface SaveLane {
  timer?: ReturnType<typeof setTimeout>;
  localTimer?: ReturnType<typeof setTimeout>;
  pendingLocal?: PendingLocalDraft;
  revision: number;
  flushedRevision: number;
  inFlightWrites: number;
  write?: Promise<void>;
  attempt?: { fingerprint: string; key: string };
}
const saves = new Map<string, SaveLane>();
const draftRevisions = new Map<string, number>();
const lastSessionKey = STORAGE_KEYS.lastSession;
const key = storageKeyForDraft;

export function getDraftRevision(id: string): number {
  return draftRevisions.get(id) ?? 0;
}

function nextDraftRevision(id: string, save?: SaveLane): number {
  const next = (draftRevisions.get(id) ?? 0) + 1;
  draftRevisions.set(id, next);
  if (save) save.revision = next;
  return next;
}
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
  get: readLocalStorageItem,
  set: writeLocalStorageItem,
  remove: removeLocalStorageItem,
};
export const standaloneDraftKey = 'standalone';
const projectDraftKey = storageKeyForNewSessionDraft;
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
  const currentRev = draftRevisions.get(id) ?? 0;
  const created: SaveLane = {
    revision: currentRev,
    flushedRevision: currentRev,
    inFlightWrites: 0,
  };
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
  const preferences = codexPreferencesSchema.safeParse(draft);
  return {
    ...(preferences.success && preferences.data.codexAccess
      ? { codexAccess: preferences.data.codexAccess }
      : {}),
    ...(preferences.success && preferences.data.codexEffort
      ? { codexEffort: preferences.data.codexEffort }
      : {}),
    text: draft.text,
    ...(draft.memoryPause === 'turn' || draft.memoryPause === 'session'
      ? { memoryPause: draft.memoryPause }
      : {}),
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
          memoryPause: local.memoryPause,
          approvalMode: local.approvalMode,
          executionPreference: local.executionPreference,
          model: local.model,
          effort: local.effort,
          codexAccess: local.codexAccess,
          codexEffort: local.codexEffort,
          advisorId: local.advisorId,
          messageQuotes: local.messageQuotes,
          composerReferences: local.composerReferences,
        }
      : {}),
  });
}
function flushLocalDraft(id: string, save: SaveLane, expectedRevision?: number) {
  clearTimeout(save.localTimer);
  save.localTimer = undefined;
  const pending = save.pendingLocal;
  if (!pending) return;
  if (expectedRevision !== undefined && expectedRevision < save.revision) return;
  if (pending.revision < save.revision || pending.revision < save.flushedRevision) {
    save.pendingLocal = undefined;
    return;
  }
  save.pendingLocal = undefined;
  save.flushedRevision = pending.revision;
  storage.set(
    key(id),
    JSON.stringify(isNewSessionDraft(id) ? { ...pending.draft, attachmentIds: [] } : pending.draft),
  );
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    for (const [id, save] of saves) if (save.pendingLocal) flushLocalDraft(id, save);
  });
}

/**
 * Applies a draft snapshot only if its base revision is still current.
 * Prevents stale async completions or out-of-order writers from overwriting newer local edits.
 */
export function applyDraftIfRevisionCurrent(
  id: string,
  baseRevision: number,
  draft: Draft,
): boolean {
  const currentRev = getDraftRevision(id);
  if (baseRevision < currentRev) return false;
  const save = lane(id);
  const normalized = persistedDraft(draft);
  const nextRev = nextDraftRevision(id, save);
  store.dispatch(actions.setDraft({ id, draft: normalized }));
  save.pendingLocal = { draft: normalized, revision: nextRev };
  flushLocalDraft(id, save, nextRev);
  return true;
}

export function syncServerDraftControls(id: string, server: Draft, baseRevision?: number): boolean {
  if (isNewSessionDraft(id)) return false;
  if (store.getState().workspace.submitting[id]) return false;
  const save = saves.get(id);
  if (save && (save.timer || save.pendingLocal || save.inFlightWrites > 0)) return false;
  const currentRev = getDraftRevision(id);
  if (baseRevision !== undefined && baseRevision < currentRev) return false;
  const current = readDraft(id, server);
  const next = persistedDraft({
    ...current,
    model: server.model,
    effort: server.effort,
    codexAccess: server.codexAccess,
    codexEffort: server.codexEffort,
    mode: server.mode,
    executionPreference: server.executionPreference,
    approvalMode: server.approvalMode,
  });
  if (
    current.model === next.model &&
    current.effort === next.effort &&
    current.codexAccess === next.codexAccess &&
    current.codexEffort === next.codexEffort &&
    current.mode === next.mode &&
    current.executionPreference === next.executionPreference &&
    current.approvalMode === next.approvalMode
  ) {
    return false;
  }
  const targetLane = lane(id);
  const nextRev = nextDraftRevision(id, targetLane);
  store.dispatch(actions.setDraft({ id, draft: next }));
  if (storage.get(key(id))) {
    targetLane.flushedRevision = nextRev;
    storage.set(key(id), JSON.stringify(next));
  }
  return true;
}

export function updateDraft(
  id: string,
  update: DraftUpdate,
  server?: Draft,
  flush: boolean | 'typing' = false,
): number {
  const draft = persistedDraft(
    typeof update === 'function' ? update(readDraft(id, server)) : update,
  );
  const save = lane(id);
  const revision = nextDraftRevision(id, save);
  store.dispatch(actions.setDraft({ id, draft }));
  save.pendingLocal = { draft, revision };
  if (flush === 'typing') {
    clearTimeout(save.localTimer);
    save.localTimer = setTimeout(() => flushLocalDraft(id, save, revision), 120);
  } else {
    flushLocalDraft(id, save, revision);
  }
  if (isNewSessionDraft(id)) return revision;
  clearTimeout(save.timer);
  const enqueue = () => {
    save.timer = undefined;
    save.inFlightWrites += 1;
    save.write = (save.write ?? Promise.resolve()).then(async () => {
      try {
        if (revision !== save.revision) return;
        await updateSessionDraft({ sessionId: id, draft });
        if (revision === save.revision && getDraftRevision(id) === revision) {
          storage.remove(key(id));
        }
      } catch {
        /* Keep the local draft for recovery. */
      } finally {
        save.inFlightWrites = Math.max(0, save.inFlightWrites - 1);
      }
    });
  };
  if (flush === true) enqueue();
  else save.timer = setTimeout(enqueue, 500);
  return revision;
}

// 提交挂在独立的引用区，不重写编辑器正文或移动其选区。
export function appendCommitQuote(id: string, server: Draft, oid: string, text: string) {
  if (store.getState().workspace.submitting[id]) return 'unavailable';
  const draft = readDraft(id, server);
  const quote = { id: `git-commit:${oid}`, text };
  const result = appendDraftQuote(draft, quote);
  if (result.status !== 'added') return result.status;
  const inlineCount = draft.composerReferences?.filter(({ kind }) => kind === 'quote').length ?? 0;
  if (inlineCount + result.messageQuotes.length > messageQuoteLimit) return 'limit';
  updateDraft(id, { ...draft, messageQuotes: result.messageQuotes }, server, true);
  return 'added';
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
  codex = false,
) {
  if (store.getState().workspace.submitting[id]) return;
  const save = lane(id);
  const currentDraft = readDraft(id, server);
  const draft: Draft = codex
    ? {
        ...currentDraft,
        codexAccess:
          readonlyProfile || currentDraft.mode !== 'edit'
            ? 'read-only'
            : (currentDraft.codexAccess ?? 'read-only'),
        mode:
          !readonlyProfile &&
          currentDraft.mode === 'edit' &&
          (currentDraft.codexAccess === 'auto' || currentDraft.codexAccess === 'full-access')
            ? 'edit'
            : 'readonly',
        executionPreference: 'project-v1',
        approvalMode: undefined,
        effort: undefined,
      }
    : currentDraft;
  flushLocalDraft(id, save);
  const searchChargeLimit = store.getState().workspace.searchChargeLimits[id];
  const approvalMode =
    workspaceFree || readonlyProfile || sideChatMode ? undefined : draft.approvalMode;
  const executionPreference =
    workspaceFree ||
    sideChatMode ||
    (draft.executionPreference === 'native-v1' && (!nativeExecution || readonlyProfile))
      ? 'project-v1'
      : draft.executionPreference;
  const { messageQuotes, composerReferences, memoryPause, ...input } = draft;
  const disableSessionMemory = !workspaceFree && isNewSessionDraft(id) && memoryPause === 'session';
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
        ...(memoryPause ? { memoryDisabled: true } : {}),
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
  const fingerprint = JSON.stringify({ payload, disableSessionMemory });
  if (save.attempt?.fingerprint !== fingerprint)
    save.attempt = { fingerprint, key: crypto.randomUUID() };
  const attempt = save.attempt;
  store.dispatch(actions.setSubmitting({ id, pending: true }));
  clearTimeout(save.timer);
  const startRevision = getDraftRevision(id);
  try {
    await save.write;
    const result = await send({
      sessionId: id,
      ...(disableSessionMemory ? { disableSessionMemory: true } : {}),
      body: {
        ...payload,
        ...(plan ? { expectedPlanModeVersion: plan.expectedVersion } : {}),
        idempotencyKey: attempt.key,
      },
    });
    if (saves.get(id) !== save) return result;
    if (!plan?.planning && store.getState().workspace.searchChargeLimits[id] === searchChargeLimit)
      store.dispatch(actions.setSearchChargeLimit({ id }));
    if (getDraftRevision(id) === startRevision) {
      const receipt = result.run ?? result.queuedMessage;
      updateDraft(isNewSessionDraft(id) ? id.slice(newSessionPrefix.length) : id, {
        ...emptyDraft(readonlyProfile ? 'readonly' : draft.mode),
        approvalMode,
        executionPreference,
        model: draft.model,
        effort: draft.effort,
        codexAccess: payload.codexAccess,
        codexEffort: payload.codexEffort,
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
    } else if (memoryPause === 'turn' && readDraft(id, server).memoryPause === 'turn') {
      // Typing may have advanced the revision while this turn was in flight.
      updateDraft(id, (current) => ({ ...current, memoryPause: undefined }), server);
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
  nextDraftRevision(id, save);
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
    nextDraftRevision(id, save);
    saves.delete(id);
  }
  storage.remove(key(id));
  store.dispatch(actions.dropDraft(id));
}
