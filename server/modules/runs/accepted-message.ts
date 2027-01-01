/**
 * @file 计算一条消息获接收后的会话草稿更新。
 * @implementation 仅清理仍匹配的桌面草稿，保留 Codex 草稿档位及其配对的执行模式。
 * @updated 2027-01-01T20:10:00+08:00
 */
import { codexPreferencesSchema } from '#shared/sessions/interop/codex.js';
import { formatMessageText } from '#shared/sessions/message-quotes.js';
import {
  emptyDraft,
  now,
  retainedSkillSelections,
  type Session,
  type UsedExtension,
} from '#shared/types.js';
import type { SessionMessageInput } from './message-input.js';

export function acceptedMessageChanges(
  latest: Session,
  original: Session,
  request: SessionMessageInput,
  executor: NonNullable<SessionMessageInput['executionPreference']>,
  retryOf: string | null,
  used?: UsedExtension[],
  preserveDraft = false,
  preservePreferences = false,
): Partial<Session> {
  const metadata = {
    title: latest.title === '新会话' ? request.text.slice(0, 40) : latest.title,
    updatedAt: now(),
  };
  if (preserveDraft) return metadata;
  const draftText = formatMessageText(latest.draft.text, latest.draft.messageQuotes).trim();
  const requestSetsMode =
    !preservePreferences &&
    !latest.draft.codexAccess &&
    !retryOf &&
    (request.executionPreference || (!request.approvalMode && !latest.draft.approvalMode));
  return {
    ...metadata,
    ...(JSON.stringify(latest.draft) === JSON.stringify(original.draft) &&
    (!draftText || draftText === request.text)
      ? {
          draft: {
            ...emptyDraft(),
            ...codexPreferencesSchema.parse(latest.draft),
            ...(latest.draft.codexOrigin && { codexOrigin: latest.draft.codexOrigin }),
            ...(!retryOf &&
              !preservePreferences &&
              request.codexMode && { codexMode: request.codexMode }),
            mode: requestSetsMode ? request.mode : latest.draft.mode,
            ...((retryOf ? latest.draft.executionPreference : request.executionPreference)
              ? { executionPreference: retryOf ? latest.draft.executionPreference : executor }
              : {}),
            ...(request.executionPreference && !retryOf
              ? { approvalMode: request.approvalMode }
              : latest.draft.approvalMode
                ? { approvalMode: latest.draft.approvalMode }
                : {}),
            ...(latest.draft.model ? { model: latest.draft.model } : {}),
            ...(latest.draft.effort ? { effort: latest.draft.effort } : {}),
            ...(latest.draft.advisorId ? { advisorId: latest.draft.advisorId } : {}),
            extensionSelections:
              retryOf || preservePreferences
                ? latest.draft.extensionSelections
                : retainedSkillSelections(used),
            ...(preservePreferences && {
              executionPreference: latest.draft.executionPreference,
              approvalMode: latest.draft.approvalMode,
            }),
          },
        }
      : {}),
  };
}
